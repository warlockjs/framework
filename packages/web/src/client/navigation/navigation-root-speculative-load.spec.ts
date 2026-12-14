// @vitest-environment jsdom
import { act, createElement } from "react";
import { stringify } from "devalue";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HydrationDocumentPayloadSource } from "../../hydration-payload";
import { currentNavigator } from "../../routing/navigator";
import { routerEvents } from "../../routing/router-events";
import type { ClientPageEntry, ClientRouteComposition } from "../runtime";
import { NavigationRoot } from "./navigation-root";
import { resetPrefetchCache } from "./prefetch";
import { resetScrollPositions } from "./scroll-positions";
import { resetManualScrollRestorationInstalled } from "./scroll-restoration";

/**
 * The route table names the likely page when the click happens, so its chunk
 * request starts before the page-data response arrives. The response still
 * decides which page renders.
 */

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function payloadOf(name: string): HydrationDocumentPayloadSource {
  return {
    appData: {},
    layoutData: {},
    pageData: {},
    shared: {},
    name,
    locale: "en",
    translations: {},
  };
}

/** A `fetch` whose single response (naming `payload`) is released by the test. */
function stubDeferredFetch(payload: HydrationDocumentPayloadSource): {
  release: () => void;
  fetchMock: ReturnType<typeof vi.fn>;
} {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetchMock = vi.fn(async (input: string | URL) => {
    await released;

    const url = new URL(String(input), window.location.href);

    return {
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/json; charset=utf-8" }),
      url: url.href,
      text: async () => stringify(payload),
    };
  });

  vi.stubGlobal("fetch", fetchMock);

  return { release, fetchMock };
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let index = 0; index < 10; index++) await Promise.resolve();
  });
}

const composition = {} as unknown as ClientRouteComposition;
const entryOf = (name: string, load: ClientPageEntry["load"]): ClientPageEntry => ({
  type: "page",
  name,
  path: `/${name}`,
  load,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  resetScrollPositions();
  resetManualScrollRestorationInstalled();
  resetPrefetchCache();
  window.history.replaceState(null, "", "/a");
  vi.stubGlobal("scrollTo", vi.fn());
  vi.spyOn(console, "warn").mockImplementation(() => undefined);

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetPrefetchCache();
  resetScrollPositions();
  resetManualScrollRestorationInstalled();
});

async function mount(pages: readonly ClientPageEntry[]): Promise<void> {
  await act(async () => {
    root.render(
      createElement(NavigationRoot, {
        pages,
        initialPayload: payloadOf("a"),
        initialTree: createElement("div", { "data-testid": "page" }, "a"),
        buildTree: async (_pages, payload) =>
          createElement("div", { "data-testid": "page" }, payload.name),
      }),
    );
  });
}

const pageText = () => container.querySelector('[data-testid="page"]')?.textContent;

describe("NavigationRoot — the speculative page load", () => {
  it("calls the matched page's load() before the data response resolves", async () => {
    const { release } = stubDeferredFetch(payloadOf("b"));
    const load = vi.fn(async () => composition);

    await mount([entryOf("b", load)]);

    act(() => {
      currentNavigator()?.("/b");
    });
    await flush();

    expect(load).toHaveBeenCalledOnce();

    release();
    await flush();

    expect(pageText()).toBe("b");
  });

  it("renders the page the response names when it differs from the guess", async () => {
    const { release } = stubDeferredFetch(payloadOf("c"));
    const loadB = vi.fn(async () => composition);
    const loadC = vi.fn(async () => composition);

    await mount([entryOf("b", loadB), entryOf("c", loadC)]);

    act(() => {
      currentNavigator()?.("/b");
    });
    await flush();
    release();
    await flush();

    expect(loadB).toHaveBeenCalledOnce();
    expect(pageText()).toBe("c");
    expect(window.location.pathname).toBe("/b");
  });

  it("swallows a rejected speculative load: no error event, no unhandled rejection", async () => {
    const { release } = stubDeferredFetch(payloadOf("b"));
    const load = vi.fn(() => Promise.reject(new Error("chunk b failed")));
    const errors: unknown[] = [];
    const stop = routerEvents.onNavigationError((event) => errors.push(event));
    const unhandled = vi.fn();

    process.on("unhandledRejection", unhandled);
    await mount([entryOf("b", load)]);

    act(() => {
      currentNavigator()?.("/b");
    });
    await flush();

    expect(load).toHaveBeenCalledOnce();
    expect(errors).toEqual([]);

    release();
    await flush();
    stop();
    process.off("unhandledRejection", unhandled);

    expect(unhandled).not.toHaveBeenCalled();
  });

  it("starts nothing for an unmatched URL or the page already on screen", async () => {
    // The responses are never released, so page "a" stays on screen throughout.
    stubDeferredFetch(payloadOf("x"));
    const loadA = vi.fn(async () => composition);
    const loadB = vi.fn(async () => composition);

    await mount([entryOf("a", loadA), entryOf("b", loadB)]);
    // Mounting loads the page on screen once to resolve its error page; only
    // what the navigations start counts here.
    loadA.mockClear();
    loadB.mockClear();

    act(() => {
      currentNavigator()?.("/nowhere");
    });
    await flush();

    act(() => {
      currentNavigator()?.("/a");
    });
    await flush();

    expect(loadA).not.toHaveBeenCalled();
    expect(loadB).not.toHaveBeenCalled();
  });

  it("starts nothing for a URL on another origin", async () => {
    stubDeferredFetch(payloadOf("b"));
    const load = vi.fn(async () => composition);

    await mount([entryOf("b", load)]);

    act(() => {
      currentNavigator()?.("http://other.example/b");
    });
    await flush();

    expect(load).not.toHaveBeenCalled();
  });
});
