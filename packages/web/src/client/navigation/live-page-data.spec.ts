import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stringify } from "devalue";
import { prefetchPageData, resetPrefetchCache, takePrefetchedPageData } from "./prefetch";
import type { Refresher } from "./refresh";
import type { LivePageOptions } from "../../live-page-data";
import { configureLivePageData, startLivePageData, type LivePageSocket } from "./live-page-data";
import { beginNavigationPending } from "./navigation-pending-store";
import { setFormDirty } from "./dirty-form-store";

class Socket implements LivePageSocket {
  connected = true;
  listeners = new Map<string, Set<(payload?: unknown) => void>>();
  on(event: string, listener: (payload?: unknown) => void) {
    let listeners = this.listeners.get(event);
    if (!listeners) {
      listeners = new Set();
      this.listeners.set(event, listeners);
    }
    listeners.add(listener);
  }
  off(event: string, listener: (payload?: unknown) => void) {
    this.listeners.get(event)?.delete(listener);
  }
  emit(event: string, payload?: unknown) {
    for (const listener of this.listeners.get(event) ?? []) listener(payload);
  }
  invalidate(tags = ["products"]) {
    this.emit("warlock:page-invalidated", { tags });
  }
}

const form = {};
let stop: (() => void) | undefined;
let completeNavigation: (() => void) | undefined;
let options: LivePageOptions | undefined;
let socket: Socket;
let refresh: ReturnType<typeof vi.fn<Refresher>>;

beforeEach(() => {
  vi.useFakeTimers();
  options = { tags: ["products"], pollInterval: 1000 };
  socket = new Socket();
  refresh = vi.fn(async () => true);
  configureLivePageData({ socket });
});

afterEach(() => {
  stop?.();
  resetPrefetchCache();
  completeNavigation?.();
  completeNavigation = undefined;
  setFormDirty(form, false);
  configureLivePageData({});
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function start() {
  stop = startLivePageData({ readOptions: () => options, refresh });
}

describe("live page scheduling", () => {
  it("invalidates prefetched destinations independently of the visible page", async () => {
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal(
      "fetch",
      async (url: string) =>
        new Response(
          stringify({
            appData: {},
            layoutData: {},
            pageData: {},
            shared: {},
            name: "dest",
            locale: "en",
            translations: {},
            live: { tags: [url === "/news" ? "news" : "jobs"] },
          }),
          { headers: { "content-type": "application/json" } },
        ),
    );
    start();
    await prefetchPageData("/news");
    await prefetchPageData("/jobs");
    socket.invalidate(["news"]);
    expect(refresh).not.toHaveBeenCalled();
    expect(takePrefetchedPageData("/news")).toBeUndefined();
    expect(takePrefetchedPageData("/jobs")).toBeDefined();
  });

  it("refreshes matching tags, ignoring unrelated or malformed events", async () => {
    start();
    socket.invalidate(["other"]);
    socket.emit("warlock:page-invalidated", { tags: [null] });
    expect(refresh).not.toHaveBeenCalled();
    socket.invalidate();
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenLastCalledWith({ reason: "live" });
  });

  it("coalesces notifications during navigation and rechecks the committed page", () => {
    start();
    completeNavigation = beginNavigationPending();
    socket.invalidate();
    socket.invalidate();
    expect(refresh).not.toHaveBeenCalled();
    options = { tags: ["other"] };
    completeNavigation();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("waits for navigation to finish before refreshing a still-matching page", () => {
    start();
    completeNavigation = beginNavigationPending();
    socket.invalidate();
    expect(refresh).not.toHaveBeenCalled();
    completeNavigation();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("coalesces invalidations until every dirty form clears", () => {
    const secondForm = {};
    start();
    setFormDirty(form, true);
    setFormDirty(secondForm, true);
    socket.invalidate();
    socket.invalidate();
    setFormDirty(form, false);
    expect(refresh).not.toHaveBeenCalled();
    setFormDirty(secondForm, false);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("polls without a socket, pauses for edits, and catches up when clean", async () => {
    configureLivePageData({});
    start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(refresh).toHaveBeenCalledTimes(1);
    setFormDirty(form, true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(refresh).toHaveBeenCalledTimes(1);
    setFormDirty(form, false);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("stops polling while connected and catches up on reconnect", async () => {
    start();
    await vi.advanceTimersByTimeAsync(2000);
    expect(refresh).not.toHaveBeenCalled();
    socket.connected = false;
    socket.emit("disconnect");
    await vi.advanceTimersByTimeAsync(1000);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenLastCalledWith({ reason: "poll" });
    socket.connected = true;
    socket.emit("connect");
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("retains invalidations if editing begins during a refresh", async () => {
    let resolveRefresh: (applied: boolean) => void = () => {};
    refresh.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveRefresh = resolve;
      }),
    );
    start();
    socket.invalidate();
    setFormDirty(form, true);
    resolveRefresh(false);
    await Promise.resolve();
    refresh.mockResolvedValue(true);
    setFormDirty(form, false);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("removes listeners and timers on disposal or socket replacement", async () => {
    start();
    const replacement = new Socket();
    configureLivePageData({ socket: replacement });
    socket.invalidate();
    expect(refresh).not.toHaveBeenCalled();
    stop?.();
    replacement.invalidate();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refresh).not.toHaveBeenCalled();
    expect([...replacement.listeners.values()].every((listeners) => listeners.size === 0)).toBe(
      true,
    );
  });
});

it("marks focus catch-up and removes the listener on disposal", async () => {
  const browser = new EventTarget();
  vi.stubGlobal("window", browser);
  start();
  browser.dispatchEvent(new Event("focus"));
  await Promise.resolve();
  expect(refresh).toHaveBeenLastCalledWith({ reason: "focus" });
  stop?.();
  refresh.mockClear();
  browser.dispatchEvent(new Event("focus"));
  expect(refresh).not.toHaveBeenCalled();
});

describe("live page polling in a hidden tab", () => {
  function stubDocument(state: "hidden" | "visible") {
    const target = new EventTarget() as EventTarget & { visibilityState: string };
    target.visibilityState = state;
    vi.stubGlobal("document", target);
    return {
      show() {
        target.visibilityState = "visible";
        target.dispatchEvent(new Event("visibilitychange"));
      },
      hide() {
        target.visibilityState = "hidden";
        target.dispatchEvent(new Event("visibilitychange"));
      },
    };
  }

  it("does not poll while the tab is hidden, and refreshes once when it is visible again", async () => {
    const browser = new EventTarget();
    vi.stubGlobal("window", browser);
    const page = stubDocument("hidden");
    configureLivePageData({});
    start();

    await vi.advanceTimersByTimeAsync(5000);
    expect(refresh).not.toHaveBeenCalled();

    page.show();
    // The window focus that follows a tab switch is covered by the catch-up.
    browser.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenLastCalledWith({ reason: "focus" });

    await vi.advanceTimersByTimeAsync(1000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("sends no catch-up when no poll was skipped", async () => {
    const page = stubDocument("visible");
    configureLivePageData({});
    start();

    page.hide();
    page.show();
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("removes the visibility listener on disposal", async () => {
    const page = stubDocument("hidden");
    configureLivePageData({});
    start();
    await vi.advanceTimersByTimeAsync(1000);
    stop?.();
    page.show();
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).not.toHaveBeenCalled();
  });
});
