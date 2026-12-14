// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HydrationDocumentPayloadSource } from "../hydration-payload";
import { buildHydratedTree } from "./build-hydrated-tree";
import type { ClientPageEntry, ClientRouteComposition } from "./runtime";
import {
  loadTranslationAssets,
  resetTranslationStoreForTests,
  translationDictionaryFor,
  translationStateForTests,
} from "./translation-store";

/**
 * Pages B and C hold different values for the same keys, and the REAL
 * translation store and installer are used (nothing is mocked), so a write by
 * a superseded build shows up in the dictionary a later lookup reads.
 */

const LOCALE = "superseded-test";

type Tables = Record<string, unknown>;

const TABLES: Record<string, Tables> = {
  b: { ui: { shared: "shared-b" } },
  c: { ui: { shared: "shared-c" } },
};

function payloadOf(name: "b" | "c"): HydrationDocumentPayloadSource {
  return {
    appData: {},
    layoutData: {},
    pageData: {},
    shared: {},
    name,
    locale: LOCALE,
    translations: { ui: { title: `title-${name}` } },
    translationAssets: {
      url: `/translations/${name}.json`,
      hash: name,
      groups: ["ui"],
      development: true,
    },
  } as unknown as HydrationDocumentPayloadSource;
}

function compositionOf(): ClientRouteComposition {
  return { Page: { default: () => null }, layouts: [] } as unknown as ClientRouteComposition;
}

function entryOf(name: string, load: () => Promise<ClientRouteComposition>): ClientPageEntry {
  return { type: "page", name, path: `/${name}`, load } as ClientPageEntry;
}

type Gate = { promise: Promise<void>; open: () => void };

function gate(): Gate {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { promise, open };
}

/** Table responses by URL; a gated URL answers only once its gate opens. */
function stubTables(gates: Record<string, Gate> = {}): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = String(input);
      const name = url.split("/").pop()!.replace(".json", "");

      await gates[name]?.promise;

      return new Response(JSON.stringify(TABLES[name]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
}

const titleOf = () => (translationDictionaryFor(LOCALE) as { ui?: { title?: string } }).ui?.title;
const sharedOf = () =>
  (translationDictionaryFor(LOCALE) as { ui?: { shared?: string } }).ui?.shared;

/** The page name the store holds: what a pruning miss is reported against. */
const pageNameOf = () => translationStateForTests(LOCALE).pageName;

async function settle(): Promise<void> {
  for (let index = 0; index < 20; index++) await Promise.resolve();
}

beforeEach(() => {
  resetTranslationStoreForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("buildHydratedTree — a superseded build writes no translations", () => {
  it("starts the translation request while the confirmed page chunk is pending", async () => {
    stubTables();
    const chunk = gate();
    const pages = [
      entryOf("b", async () => {
        await chunk.promise;
        return compositionOf();
      }),
    ];

    const build = buildHydratedTree(pages, payloadOf("b"));
    await settle();
    expect(fetch).toHaveBeenCalledOnce();
    expect(titleOf()).toBeUndefined();
    expect(sharedOf()).toBeUndefined();
    chunk.open();
    await build;
    expect(sharedOf()).toBe("shared-b");
  });

  it("keeps C's dictionary, page name and shared table when B's module arrives after C is shown", async () => {
    stubTables();
    const moduleB = gate();
    const pages = [
      entryOf("b", async () => {
        await moduleB.promise;

        return compositionOf();
      }),
      entryOf("c", async () => compositionOf()),
    ];
    let current = "b";

    const buildB = buildHydratedTree(pages, payloadOf("b"), undefined, {
      isCurrent: () => current === "b",
    });

    current = "c";
    await buildHydratedTree(pages, payloadOf("c"), undefined, { isCurrent: () => current === "c" });

    expect(titleOf()).toBe("title-c");
    expect(sharedOf()).toBe("shared-c");
    expect(pageNameOf()).toBe("c");

    moduleB.open();

    await expect(buildB).resolves.toBeNull();
    expect(titleOf()).toBe("title-c");
    expect(sharedOf()).toBe("shared-c");
    expect(pageNameOf()).toBe("c");
  });

  it("keeps C's dictionary, page name and shared table when B's shared table arrives after C is shown", async () => {
    const tableB = gate();
    stubTables({ b: tableB });
    const pages = [
      entryOf("b", async () => compositionOf()),
      entryOf("c", async () => compositionOf()),
    ];
    let current = "b";

    const buildB = buildHydratedTree(pages, payloadOf("b"), undefined, {
      isCurrent: () => current === "b",
    });

    await settle();
    current = "c";
    await buildHydratedTree(pages, payloadOf("c"), undefined, { isCurrent: () => current === "c" });

    expect(titleOf()).toBe("title-c");

    tableB.open();

    await expect(buildB).resolves.toBeNull();
    expect(titleOf()).toBe("title-c");
    expect(sharedOf()).toBe("shared-c");
    expect(pageNameOf()).toBe("c");
  });

  it("writes nothing while the table is still in the air", async () => {
    const tableB = gate();
    stubTables({ b: tableB });
    const pages = [entryOf("b", async () => compositionOf())];

    const buildB = buildHydratedTree(pages, payloadOf("b"), undefined, { isCurrent: () => true });

    await settle();

    expect(titleOf()).toBeUndefined();
    expect(sharedOf()).toBeUndefined();
    expect(translationStateForTests(LOCALE)).toEqual({ pageName: "", pruned: false });

    tableB.open();
    await buildB;
  });

  it("applies a current navigation's translations, and a later lookup reads them", async () => {
    stubTables();
    const pages = [entryOf("b", async () => compositionOf())];

    const tree = await buildHydratedTree(pages, payloadOf("b"), undefined, {
      isCurrent: () => true,
    });

    expect(tree).not.toBeNull();
    expect(titleOf()).toBe("title-b");
    expect(sharedOf()).toBe("shared-b");
    expect(pageNameOf()).toBe("b");
    expect(translationDictionaryFor(LOCALE)).toBe(translationDictionaryFor(LOCALE));
  });

  it("hydrates without a ticket exactly as before", async () => {
    stubTables();
    const pages = [entryOf("c", async () => compositionOf())];

    await buildHydratedTree(pages, payloadOf("c"));

    expect(titleOf()).toBe("title-c");
    expect(sharedOf()).toBe("shared-c");
    expect(pageNameOf()).toBe("c");
  });

  it("keeps loadTranslationAssets working for callers without a ticket", async () => {
    stubTables();

    await loadTranslationAssets(payloadOf("b"));

    expect(titleOf()).toBe("title-b");
    expect(sharedOf()).toBe("shared-b");
    expect(pageNameOf()).toBe("b");
  });
});
