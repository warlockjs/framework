import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryCacheDriver } from "./memory-cache-driver";
import { parseCacheKey } from "../utils";

describe("MemoryCacheDriver.getSync", () => {
  let driver: MemoryCacheDriver;

  beforeEach(() => {
    driver = new MemoryCacheDriver();
    driver.setOptions({});
    driver.setLoggingState(false);
  });

  afterEach(async () => {
    await driver.disconnect();
  });

  it("answers a stored object as stored when the read opts out of cloning", async () => {
    const value = { body: "page" };

    await driver.set("page.one", value);

    const first = driver.getSync("page.one", { clone: false });

    expect(first).toEqual(value);
    expect(driver.getSync("page.one", { clone: false })).toBe(first);
    await expect(driver.get("page.one", { clone: false })).resolves.toBe(first);
  });

  it("answers a primitive without a promise, and null for a miss", async () => {
    await driver.set("name", "John");

    expect(driver.getSync("name")).toBe("John");
    expect(driver.getSync("missing")).toBeNull();
  });

  it("declines (undefined) a read that needs a clone, so get() keeps its copy semantics", async () => {
    await driver.set("obj", { a: 1 });

    expect(driver.getSync("obj")).toBeUndefined();
    expect(driver.getSync("obj", { clone: true })).toBeUndefined();
  });

  it("declines while a hit or miss listener is registered", async () => {
    await driver.set("name", "John");
    driver.on("hit", () => {});

    expect(driver.getSync("name")).toBeUndefined();

    driver.on("miss", () => {});

    expect(driver.getSync("missing")).toBeUndefined();
  });

  it("declines on a subclass that replaces get() or how a stored entry is parsed", async () => {
    class OwnGet extends MemoryCacheDriver {
      public override async get(key: string) {
        return `own:${key}`;
      }
    }

    class OwnParse extends MemoryCacheDriver {
      protected override async parseCachedData() {
        return "parsed";
      }
    }

    for (const Driver of [OwnGet, OwnParse]) {
      const subclass = new Driver();
      subclass.setOptions({});
      subclass.setLoggingState(false);
      await subclass.set("name", "John");

      expect(subclass.getSync("name")).toBeUndefined();

      await subclass.disconnect();
    }
  });

  it("treats an expired entry as missing through get(), never as a hit", async () => {
    await driver.set("short", "value", 1);

    const entries = (driver as unknown as { entries: Map<string, { expiresAt?: number }> }).entries;
    entries.get("short")!.expiresAt = Date.now() - 10;

    expect(driver.getSync("short")).toBeNull();
    await expect(driver.get("short")).resolves.toBeNull();
  });
});

describe("parseCacheKey", () => {
  it("leaves a key without syntax characters unchanged and trims trailing dots", () => {
    expect(parseCacheKey("warlock.page.host/path?|en|html")).toBe(
      "warlock.page.host/path?|en|html",
    );
    expect(parseCacheKey("a.b..")).toBe("a.b");
  });

  it("still turns colons and commas into dots and drops braces, quotes and brackets", () => {
    expect(parseCacheKey("a:b,c")).toBe("a.b.c");
    expect(parseCacheKey('{"a"}[1]')).toBe("a1");
  });
});
