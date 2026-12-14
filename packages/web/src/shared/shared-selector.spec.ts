import { JSDOM } from "jsdom";
import { act, createElement, memo } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  connectSharedStore,
  enterSharedScope,
  hydrateShared,
  sealShared,
  useShared,
  useSharedSelector,
} from "../shared";
import { reuseSharedValues } from "./reuse-shared-values";

let dom: JSDOM | undefined;
let root: Root | undefined;

afterEach(async () => {
  if (root !== undefined) await act(async () => root?.unmount());
  root = undefined;
  dom?.window.close();
  dom = undefined;
  vi.unstubAllGlobals();
});

function freeze<T extends object>(value: T): Readonly<T> {
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === "object" && !Object.isFrozen(child)) freeze(child);
  }
  return Object.freeze(value);
}

const initial = { cart: { prices: { currency: "EUR" }, quantity: 1 }, theme: "light" };
type Snapshot = typeof initial;
const typed = (snapshot: object) => snapshot as Snapshot;

function Probe({ field }: { field: "theme" | "currency" }) {
  const selection = useSharedSelector((snapshot) => ({
    value: field === "theme" ? typed(snapshot).theme : typed(snapshot).cart.prices.currency,
  }));
  return createElement("output", null, selection.value);
}

describe("useSharedSelector", () => {
  it("hydrates SSR markup and re-renders 300 memoized readers only when their selected branch changes", async () => {
    let cellRenders = 0;
    let projectionRenders = 0;
    const fullSnapshots: Readonly<object>[] = [];
    const selected: Readonly<Snapshot["cart"]["prices"]>[] = [];

    const Cell = memo(function Cell() {
      const prices = useSharedSelector((snapshot) => typed(snapshot).cart.prices);
      cellRenders++;
      selected.push(prices);
      return createElement("span", null, prices.currency);
    });
    const Projection = memo(function Projection() {
      const { currency } = useSharedSelector(
        (snapshot) => ({ currency: typed(snapshot).cart.prices.currency }),
        (previous, next) => previous.currency === next.currency,
      );
      projectionRenders++;
      return createElement("output", null, currency);
    });
    const Whole = memo(function Whole() {
      const snapshot = useShared();
      fullSnapshots.push(snapshot);
      return createElement("label", null, typed(snapshot).theme);
    });
    const tree = createElement("main", null, [
      ...Array.from({ length: 300 }, (_, index) => createElement(Cell, { key: index })),
      createElement(Projection, { key: "projection" }),
      createElement(Whole, { key: "whole" }),
    ]);
    const store = { response: { parse: async (value: unknown) => value } };
    const previous = connectSharedStore(() => store);
    let html: string;
    try {
      Object.assign(enterSharedScope(store), initial);
      await sealShared(store);
      html = renderToString(tree);
    } finally {
      connectSharedStore(previous);
    }

    dom = new JSDOM(`<div id="root">${html}</div>`);
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

    const host = dom.window.document.getElementById("root")!;
    const firstCell = host.querySelector("span");
    const error = vi.fn();
    const browserInitial = structuredClone(initial);
    hydrateShared(browserInitial);
    await act(async () => {
      root = hydrateRoot(host, tree, { onRecoverableError: error });
    });
    expect(error).not.toHaveBeenCalled();
    expect(host.querySelector("span")).toBe(firstCell);
    expect(fullSnapshots.at(-1)).toBe(browserInitial);
    expect(selected.at(-1)).toBe(browserInitial.cart.prices);
    expect(cellRenders).toBe(600);
    expect(projectionRenders).toBe(2);

    const equal = structuredClone(initial);
    await act(async () => hydrateShared(equal));
    const unrelated = { cart: { prices: { currency: "EUR" }, quantity: 2 }, theme: "dark" };
    await act(async () => hydrateShared(unrelated));

    expect(fullSnapshots.slice(1)).toEqual([browserInitial, equal, unrelated]);
    expect(fullSnapshots.at(-1)).toBe(unrelated);
    expect(host.querySelector("label")?.textContent).toBe("dark");
    expect(cellRenders).toBe(600);
    expect(projectionRenders).toBe(2);
    expect(unrelated.cart.prices).not.toBe(browserInitial.cart.prices);

    await act(async () => {
      hydrateShared({ cart: { prices: { currency: "USD" }, quantity: 2 }, theme: "dark" });
    });
    expect(cellRenders).toBe(900);
    expect(projectionRenders).toBe(3);
    expect(host.querySelector("span")?.textContent).toBe("USD");
    expect(host.querySelector("output")?.textContent).toBe("USD");
    expect(Object.isFrozen(selected.at(-1))).toBe(true);
  });

  it("caches an allocated selection and recomputes when a new selector closes over new props", async () => {
    dom = new JSDOM('<div id="root"><output>light</output></div>');
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = dom.window.document.getElementById("root")!;
    const error = vi.fn();
    hydrateShared(structuredClone(initial));
    await act(async () => {
      root = hydrateRoot(host, createElement(Probe, { field: "theme" }), {
        onRecoverableError: error,
      });
    });
    expect(error).not.toHaveBeenCalled();
    expect(host.textContent).toBe("light");
    await act(async () => root?.render(createElement(Probe, { field: "currency" })));
    expect(host.textContent).toBe("EUR");
    await act(async () =>
      hydrateShared({ ...initial, cart: { prices: { currency: "USD" }, quantity: 1 } }),
    );
    expect(host.textContent).toBe("USD");
  });
});

describe("shared selector snapshot reference reuse", () => {
  it("keeps unchanged nested arrays and objects and preserves reordered keys and holes", () => {
    const previousTags = Object.assign(new Array<string>(3), { 0: "a", 2: "b" });
    const nextTags = previousTags.slice();
    const previous = freeze({
      settings: { tags: previousTags, mode: "light" },
      sort: { a: 1, b: 2 },
    });
    const next = freeze({ settings: { tags: nextTags, mode: "dark" }, sort: { b: 2, a: 1 } });

    const { snapshot, reusable } = reuseSharedValues(previous, next);
    expect(reusable).toBe(true);
    expect(snapshot.settings.tags).toBe(previous.settings.tags);
    expect(1 in snapshot.settings.tags).toBe(false);
    expect(Object.keys(snapshot.sort)).toEqual(["b", "a"]);
    expect(snapshot.sort).toBe(next.sort);
    expect(snapshot.settings.mode).toBe("dark");
    expect(Object.isFrozen(snapshot.settings)).toBe(true);
    expect(next.settings.tags).not.toBe(previous.settings.tags);
  });

  it("keeps an incoming reference moved to a different property without creating an alias", () => {
    const oldBranch = Object.freeze({
      nested: Object.freeze<{ property: number }>({ property: 1 }),
    });
    const previous = freeze({ left: oldBranch, right: { nested: { property: 1 } } });
    const next = freeze({ left: { nested: { property: 1 } }, right: oldBranch });
    const { snapshot } = reuseSharedValues(previous, next);
    expect(snapshot.right).toBe(oldBranch);
    expect(snapshot.left).not.toBe(snapshot.right);
    expect(snapshot.left.nested).not.toBe(snapshot.right.nested);
  });

  it("keeps cycles, aliases, prototypes, accessors and mutable nested values intact", () => {
    const child = Object.freeze({ name: "same" });
    const cyclic: { self?: object } = {};
    cyclic.self = cyclic;
    Object.freeze(cyclic);
    const getter = vi.fn(() => "getter");
    const accessor = Object.freeze(
      Object.defineProperty({}, "get", { get: getter, enumerable: true }),
    );
    const shapes = [
      cyclic,
      Object.freeze({ a: child, b: child }),
      Object.freeze({ value: Object.freeze(new Date()) }),
      Object.freeze({ value: new Map() }),
      Object.freeze({ value: { mutable: true } }),
      accessor,
      Object.freeze({ [Symbol("key")]: 0 }),
    ];
    for (const shape of shapes) {
      expect(reuseSharedValues(undefined, shape)).toEqual({ snapshot: shape, reusable: false });
    }
    expect(getter).not.toHaveBeenCalled();
  });
});
