import { MemoryCacheDriver } from "@warlock.js/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ driver: undefined as unknown, peekable: false }));

vi.mock("./prerender-store", () => ({ prerenderWorker: () => false }));
vi.mock("./page-cache-store-driver", () => ({
  resolvePageCacheStoreDriver: async () => ({ driver: store.driver, namespace: "pc" }),
  peekPageCacheStore: () =>
    store.peekable ? { driver: store.driver, namespace: "pc" } : undefined,
}));

import {
  getPageCacheEntry,
  readPageCacheEntry,
  type StoredPageCacheEntry,
} from "./page-cache-store";

const entry: StoredPageCacheEntry = {
  body: "<!doctype html><p>hi</p>",
  status: 200,
  contentType: "text/html",
  usesDefer: false,
  headers: { "x-robots-tag": "noindex" },
};

let driver: MemoryCacheDriver;

beforeEach(async () => {
  driver = new MemoryCacheDriver();
  driver.setOptions({});
  driver.setLoggingState(false);
  store.driver = driver;
  store.peekable = false;
  await driver.set("pc.home", entry);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await driver.disconnect();
});

describe("getPageCacheEntry", () => {
  it("reads the stored entry without cloning it (the HIT path only reads it)", async () => {
    const get = vi.spyOn(driver, "get");
    const clone = vi.spyOn(globalThis, "structuredClone");

    const first = await getPageCacheEntry("home");
    const second = await getPageCacheEntry("home");

    expect(get).toHaveBeenCalledWith("pc.home", { clone: false });
    expect(clone).not.toHaveBeenCalled();
    expect(second).toBe(first);
    expect(first).toEqual(entry);
  });

  it("answers a miss with undefined", async () => {
    await expect(getPageCacheEntry("missing")).resolves.toBeUndefined();
  });
});

describe("readPageCacheEntry", () => {
  it("answers from the in-memory driver without a promise once the store is built", () => {
    store.peekable = true;

    const first = readPageCacheEntry("home");

    expect(first).not.toBeInstanceOf(Promise);
    expect(first).toEqual(entry);
    expect(readPageCacheEntry("home")).toBe(first);
    expect(readPageCacheEntry("missing")).toBeUndefined();
  });

  it("returns the promise of getPageCacheEntry while the store is not built yet", async () => {
    const pending = readPageCacheEntry("home");

    expect(pending).toBeInstanceOf(Promise);
    await expect(pending).resolves.toEqual(entry);
  });

  it("falls back to the asynchronous read when the driver cannot answer synchronously", async () => {
    store.peekable = true;
    driver.on("hit", () => {});

    const pending = readPageCacheEntry("home");

    expect(pending).toBeInstanceOf(Promise);
    await expect(pending).resolves.toEqual(entry);
  });
});
