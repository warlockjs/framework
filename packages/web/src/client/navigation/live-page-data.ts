import { PAGE_INVALIDATED_EVENT, type LivePageOptions } from "../../live-page-data";
import { hasDirtyForms, subscribeDirtyForms } from "./dirty-form-store";
import { readNavigationPending, subscribeNavigationPending } from "./navigation-pending-store";
import type { Refresher } from "./refresh";
import { invalidatePrefetchTags } from "./prefetch";

/** Structural subset of a Socket.IO client; the application owns its lifecycle. */
export type LivePageSocket = {
  readonly connected: boolean;
  on(event: string, listener: (payload?: unknown) => void): unknown;
  off(event: string, listener: (payload?: unknown) => void): unknown;
};

let configuredSocket: LivePageSocket | undefined;
const configurationListeners = new Set<() => void>();

/** Reuse the app's default-namespace Socket.IO client; omit socket for polling. */
export function configureLivePageData(options: { socket?: LivePageSocket }): void {
  configuredSocket = options.socket;
  for (const listener of configurationListeners) listener();
}

function isDocumentHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

/** One controller per mounted navigation runtime, across page swaps. */
export function startLivePageData(runtime: {
  readOptions: () => LivePageOptions | undefined;
  refresh: Refresher;
}): () => void {
  let disposed = false;
  let running = false;
  const queuedTags = new Set<string>();
  let pollQueued = false;
  let focusQueued = false;
  // A poll skipped because the tab was hidden; one refresh catches up when it
  // is visible again.
  let missedPoll = false;
  // A visible-again catch-up is queued or running, so the `focus` event that
  // usually follows it must not send a second refresh.
  let catchingUp = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let detachSocket: (() => void) | undefined;

  const drain = async (): Promise<void> => {
    if (disposed || running || readNavigationPending() || hasDirtyForms()) return;
    const options = runtime.readOptions();
    const tags = [...queuedTags];
    const shouldRefresh =
      options && (pollQueued || focusQueued || tags.some((tag) => options.tags.includes(tag)));
    queuedTags.clear();
    const polled = pollQueued;
    const focused = focusQueued;
    pollQueued = false;
    focusQueued = false;
    if (!shouldRefresh) {
      if (focused) catchingUp = false;
      return;
    }

    running = true;
    let applied = false;
    try {
      applied = await runtime.refresh({
        reason: tags.length > 0 ? "live" : focused ? "focus" : "poll",
      });
    } catch {
      // A failed background refresh keeps the current page and retries later.
    } finally {
      running = false;
      if (focused) catchingUp = false;
      if (!disposed) {
        if (!applied) {
          for (const tag of tags) queuedTags.add(tag);
          pollQueued ||= polled;
          focusQueued ||= focused;
        }
        // Events received during the request need another pass, but failures
        // must wait for a new event, an idle/clean transition, or the next tick.
        if (applied) void drain();
      }
    }
  };

  const schedulePoll = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    if (disposed) return;
    timer = setTimeout(() => {
      if (!configuredSocket?.connected) {
        if (isDocumentHidden()) {
          // Nobody is looking: a background tab must not refresh forever.
          missedPoll = true;
        } else {
          pollQueued = true;
          void drain();
        }
      }
      schedulePoll();
    }, runtime.readOptions()?.pollInterval ?? 30_000);
  };

  const wake = (): void => {
    void drain();
    schedulePoll();
  };

  const onInvalidation = (payload?: unknown): void => {
    if (typeof payload !== "object" || payload === null) return;
    const tags = (payload as Record<string, unknown>).tags;
    if (!Array.isArray(tags) || !tags.every((tag: unknown) => typeof tag === "string")) return;
    invalidatePrefetchTags(tags);
    // Ignore unrelated tags immediately; only dependencies of the page on
    // screen can be deferred while a navigation or form holds the guard.
    const options = runtime.readOptions();
    for (const tag of tags) if (options?.tags.includes(tag)) queuedTags.add(tag);
    void drain();
  };

  const onConnect = (): void => {
    // Socket.IO broadcasts are not durable. Catch up after an offline gap.
    pollQueued = true;
    wake();
  };

  const bindSocket = (): void => {
    detachSocket?.();
    const socket = configuredSocket;
    socket?.on(PAGE_INVALIDATED_EVENT, onInvalidation);
    socket?.on("connect", onConnect);
    socket?.on("disconnect", wake);
    detachSocket = () => {
      socket?.off(PAGE_INVALIDATED_EVENT, onInvalidation);
      socket?.off("connect", onConnect);
      socket?.off("disconnect", wake);
    };
    wake();
  };

  const queueFocus = (): void => {
    missedPoll = false;
    focusQueued = true;
    wake();
  };
  const onFocus = (): void => {
    if (catchingUp) return;
    queueFocus();
  };
  const onVisibilityChange = (): void => {
    if (isDocumentHidden() || !missedPoll) return;
    catchingUp = true;
    queueFocus();
  };
  if (typeof window !== "undefined") window.addEventListener("focus", onFocus);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  const unsubscribeNavigation = subscribeNavigationPending(wake);
  const unsubscribeDirty = subscribeDirtyForms(wake);
  configurationListeners.add(bindSocket);
  bindSocket();

  return () => {
    disposed = true;
    if (timer !== undefined) clearTimeout(timer);
    detachSocket?.();
    if (typeof window !== "undefined") window.removeEventListener("focus", onFocus);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    configurationListeners.delete(bindSocket);
    unsubscribeNavigation();
    unsubscribeDirty();
  };
}
