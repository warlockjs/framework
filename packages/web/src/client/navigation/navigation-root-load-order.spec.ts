// @vitest-environment jsdom
import { act, createElement } from "react";
import { stringify } from "devalue";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HydrationDocumentPayloadSource } from "../../hydration-payload";
import { currentNavigator } from "../../routing/navigator";
import type { ClientPageEntry, ClientRouteComposition } from "../runtime";
import { NavigationRoot } from "./navigation-root";
import { resetPrefetchCache } from "./prefetch";
import { resetScrollPositions } from "./scroll-positions";
import { resetManualScrollRestorationInstalled } from "./scroll-restoration";

/**
 * A navigation fetches the page data first and loads only the page the
 * response names. No page module is imported on a guess, because importing one
 * evaluates its code and applies its stylesheets.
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
function stubDeferredFetch(
  payload: HydrationDocumentPayloadSource,
  finalPath?: string,
): {
  release: () => void;
  fetchMock: ReturnType<typeof vi.fn>;
} {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetchMock = vi.fn(async (input: string | URL) => {
    await released;

    const requested = new URL(String(input), window.location.href);
    // A followed redirect: the response reports where the request ended up.
    const url = finalPath === undefined ? requested : new URL(finalPath, requested);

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

describe("NavigationRoot — the order of a navigation's loads", () => {
  it("loads no page between the start of a navigation and its data response", async () => {
    const { release } = stubDeferredFetch(payloadOf("b"));
    const loadB = vi.fn(async () => composition);

    await mount([
      entryOf(
        "a",
        vi.fn(async () => composition),
      ),
      entryOf("b", loadB),
    ]);
    // Mounting loads the page on screen once to resolve its error page; only
    // what the navigation starts counts here.
    loadB.mockClear();

    act(() => {
      currentNavigator()?.("/b");
    });
    await flush();

    expect(loadB).not.toHaveBeenCalled();

    release();
    await flush();
  });

  it("loads the page the response names once the response arrives", async () => {
    const { release } = stubDeferredFetch(payloadOf("c"));
    const loadB = vi.fn(async () => composition);
    const loadC = vi.fn(async () => composition);

    await mount([entryOf("b", loadB), entryOf("c", loadC)]);
    loadB.mockClear();
    loadC.mockClear();

    act(() => {
      currentNavigator()?.("/b");
    });
    await flush();
    release();
    await flush();

    expect(loadC).toHaveBeenCalled();
    expect(loadB).not.toHaveBeenCalled();
    expect(pageText()).toBe("c");
  });

  it("never loads the first URL's page when the response is a redirect to another page", async () => {
    const { release } = stubDeferredFetch(payloadOf("destination"), "/destination");
    const loadOther = vi.fn(async () => composition);
    const loadDestination = vi.fn(async () => composition);

    await mount([entryOf("other", loadOther), entryOf("destination", loadDestination)]);
    loadOther.mockClear();
    loadDestination.mockClear();

    act(() => {
      currentNavigator()?.("/other");
    });
    await flush();
    release();
    await flush();

    expect(loadOther).not.toHaveBeenCalled();
    expect(loadDestination).toHaveBeenCalled();
    expect(pageText()).toBe("destination");
  });
});
