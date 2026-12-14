// @vitest-environment jsdom
import { act, createElement } from "react";
import { stringify } from "devalue";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HydrationDocumentPayloadSource } from "../../hydration-payload";
import { currentNavigator } from "../../routing/navigator";
import { publishNamedApiRoutes, readNamedApiRoutes } from "../../routing/named-api-routes";
import { routerEvents } from "../../routing/router-events";
import { buildHydratedTree } from "../build-hydrated-tree";
import { resetTranslationStoreForTests, translationDictionaryFor } from "../translation-store";
import type { ClientPageEntry, ClientRouteComposition } from "../runtime";
import { NavigationRoot } from "./navigation-root";
import { resetScrollPositions } from "./scroll-positions";
import { resetManualScrollRestorationInstalled } from "./scroll-restoration";

const installed = vi.hoisted(() => ({ names: [] as string[] }));

vi.mock("../install-payload-translations", async (importOriginal) => {
  const original = await importOriginal<typeof import("../install-payload-translations")>();

  return {
    ...original,
    installPayloadTranslations: (payload: HydrationDocumentPayloadSource) => {
      installed.names.push(payload.name);
      original.installPayloadTranslations(payload);
    },
  };
});

/**
 * Click B (its chunk is slow), then C. Whatever B's chunk does afterwards —
 * arrive or fail — the shared state is C's alone: the API route table, the
 * installed translations and the `register()` calls; and B raises no
 * navigation error (which is what precedes the full-load fallback).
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
    // One key, a different value per page: the real dictionary shows whose
    // translations were merged last.
    translations: { ui: { title: `title-${name}` } },
    document: { namedApiRoutes: { [`${name}.save`]: { path: `/api/${name}`, method: "POST" } } },
  } as unknown as HydrationDocumentPayloadSource;
}

function stubFetchByPath(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = new URL(String(input), window.location.href);
      const name = url.pathname.slice(1);

      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json; charset=utf-8" }),
        url: url.href,
        text: async () => stringify(payloadOf(name)),
      };
    }),
  );
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let index = 0; index < 10; index++) await Promise.resolve();
  });
}

let container: HTMLDivElement;
let root: Root;
let registered: string[];
let errors: { url: string }[];
let stopListening: () => void;

function pageModule(name: string) {
  return {
    default: () => createElement("div", { "data-testid": "page" }, name),
    register() {
      registered.push(name);
    },
  };
}

beforeEach(() => {
  resetScrollPositions();
  resetManualScrollRestorationInstalled();
  window.history.replaceState(null, "", "/a");
  vi.stubGlobal("scrollTo", vi.fn());
  vi.spyOn(console, "warn").mockImplementation(() => undefined);

  registered = [];
  errors = [];
  installed.names.length = 0;
  resetTranslationStoreForTests();
  publishNamedApiRoutes({ "a.save": { path: "/api/a", method: "POST" } });
  stopListening = routerEvents.onNavigationError((event) => errors.push(event as { url: string }));

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  stopListening();
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetScrollPositions();
  resetManualScrollRestorationInstalled();
});

async function mountWithSlowB(): Promise<{
  resolveB: () => void;
  rejectB: (error: Error) => void;
}> {
  stubFetchByPath();

  let resolveB!: (composition: ClientRouteComposition) => void;
  let rejectB!: (error: Error) => void;
  const slowB = new Promise<ClientRouteComposition>((resolve, reject) => {
    resolveB = resolve;
    rejectB = reject;
  });
  const pages: ClientPageEntry[] = [
    { type: "page", name: "b", path: "/b", load: () => slowB },
    {
      type: "page",
      name: "c",
      path: "/c",
      load: () => ({ Page: pageModule("c"), layouts: [] }) as unknown as ClientRouteComposition,
    },
  ];

  await act(async () => {
    root.render(
      createElement(NavigationRoot, {
        pages,
        initialPayload: payloadOf("a"),
        initialTree: createElement("div", { "data-testid": "page" }, "a"),
        buildTree: buildHydratedTree,
      }),
    );
  });

  act(() => {
    currentNavigator()?.("/b");
  });
  await flush();
  act(() => {
    currentNavigator()?.("/c");
  });
  await flush();

  return {
    resolveB: () => resolveB({ Page: pageModule("b"), layouts: [] } as never),
    rejectB,
  };
}

const tableKeys = () => Object.keys(readNamedApiRoutes() ?? {});
const titleOf = () => (translationDictionaryFor("en") as { ui?: { title?: string } }).ui?.title;
const pageText = () => container.querySelector('[data-testid="page"]')?.textContent;

describe("NavigationRoot — a navigation overtaken while its page chunk loads", () => {
  it("leaves C's routes, translations and register() calls alone when B's chunk arrives late", async () => {
    const { resolveB } = await mountWithSlowB();

    expect(pageText()).toBe("c");
    expect(tableKeys()).toEqual(["c.save"]);
    expect(titleOf()).toBe("title-c");

    resolveB();
    await flush();

    expect(pageText()).toBe("c");
    expect(tableKeys()).toEqual(["c.save"]);
    expect(registered).toEqual(["c"]);
    expect(installed.names).toEqual(["c"]);
    expect(titleOf()).toBe("title-c");
    expect(errors).toEqual([]);
    expect(window.location.pathname).toBe("/c");
  });

  it("raises no navigation error and no full load when B's chunk fails after C is shown", async () => {
    const { rejectB } = await mountWithSlowB();

    rejectB(new Error("chunk b failed"));
    await flush();

    expect(errors).toEqual([]);
    expect(pageText()).toBe("c");
    expect(tableKeys()).toEqual(["c.save"]);
    expect(registered).toEqual(["c"]);
    expect(installed.names).toEqual(["c"]);
    expect(titleOf()).toBe("title-c");
  });

  it("still falls back to a full load when the CURRENT navigation's chunk fails", async () => {
    stubFetchByPath();
    const pages: ClientPageEntry[] = [
      {
        type: "page",
        name: "b",
        path: "/b",
        load: () => Promise.reject(new Error("chunk b failed")),
      },
    ];

    await act(async () => {
      root.render(
        createElement(NavigationRoot, {
          pages,
          initialPayload: payloadOf("a"),
          initialTree: createElement("div", { "data-testid": "page" }, "a"),
          buildTree: buildHydratedTree,
        }),
      );
    });
    act(() => {
      currentNavigator()?.("/b");
    });
    await flush();

    expect(errors).toHaveLength(1);
    expect(errors[0]!.url).toBe("/b");
    expect(tableKeys()).toEqual(["a.save"]);
    expect(registered).toEqual([]);
  });
});
