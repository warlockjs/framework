import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryCacheDriver } from "./memory-cache-driver";

describe("MemoryCacheDriver", () => {
  let driver: MemoryCacheDriver;

  beforeEach(() => {
    driver = new MemoryCacheDriver();
    driver.setOptions({});
    driver.setLoggingState(false);
  });

  afterEach(async () => {
    await driver.disconnect();
  });

  describe("basic set/get", () => {
    it("stores and retrieves a string", async () => {
      await driver.set("name", "John");
      await expect(driver.get("name")).resolves.toBe("John");
    });

    it("stores and retrieves a number", async () => {
      await driver.set("count", 42);
      await expect(driver.get("count")).resolves.toBe(42);
    });

    it("stores and retrieves a boolean", async () => {
      await driver.set("flag", true);
      await expect(driver.get("flag")).resolves.toBe(true);
    });

    it("deep-clones objects to prevent outside mutation", async () => {
      const original = { nested: { value: 1 } };
      await driver.set("obj", original);

      const fetched = await driver.get("obj");
      fetched.nested.value = 999;

      const again = await driver.get("obj");
      expect(again.nested.value).toBe(1);
    });

    it("returns null for missing keys", async () => {
      await expect(driver.get("missing")).resolves.toBeNull();
    });

    it("supports object keys", async () => {
      await driver.set({ id: 1 }, "value");
      await expect(driver.get({ id: 1 })).resolves.toBe("value");
    });

    it("preserves null and undefined values", async () => {
      await driver.set("n", null);
      await expect(driver.get("n")).resolves.toBeNull();
    });
  });

  describe("TTL and expiration", () => {
    it("expires entries on get after TTL window passes", async () => {
      await driver.set("temp", "v", 1);

      const now = Date.now();
      vi.spyOn(Date, "now").mockReturnValue(now + 2000);

      await expect(driver.get("temp")).resolves.toBeNull();
      vi.restoreAllMocks();
    });

    it("uses default ttl from options when omitted", async () => {
      driver.setOptions({ ttl: 60 });
      await driver.set("name", "John");
      await expect(driver.get("name")).resolves.toBe("John");
    });
  });

  describe("remove and flush", () => {
    it("removes a key", async () => {
      await driver.set("k", "v");
      await driver.remove("k");
      await expect(driver.get("k")).resolves.toBeNull();
    });

    it("flushes all entries", async () => {
      await driver.set("a", 1);
      await driver.set("b", 2);

      await driver.flush();

      await expect(driver.get("a")).resolves.toBeNull();
      await expect(driver.get("b")).resolves.toBeNull();
    });

    it("flushes within a namespace when globalPrefix is set", async () => {
      driver.setOptions({ globalPrefix: "tenant" });
      await driver.set("a", 1);
      await driver.flush();
      await expect(driver.get("a")).resolves.toBeNull();
    });
  });

  describe("removeNamespace", () => {
    it("clears all keys under a namespace", async () => {
      await driver.set("user.profile", { name: "John" });
      await driver.set("user.totals", { posts: 1 });
      await driver.set("other", "x");

      await driver.removeNamespace("user");

      await expect(driver.get("user.profile")).resolves.toBeNull();
      await expect(driver.get("user.totals")).resolves.toBeNull();
      await expect(driver.get("other")).resolves.toBe("x");
    });
  });

  describe("has/remember/pull/forever", () => {
    it("has returns true when key is present", async () => {
      await driver.set("a", 1);
      await expect(driver.has("a")).resolves.toBe(true);
    });

    it("has returns false for a missing key", async () => {
      await expect(driver.has("missing")).resolves.toBe(false);
    });

    it("remember caches callback result on miss", async () => {
      const callback = vi.fn().mockResolvedValue("computed");
      const first = await driver.remember("rk", 60, callback);
      const second = await driver.remember("rk", 60, callback);

      expect(first).toBe("computed");
      expect(second).toBe("computed");
      expect(callback).toHaveBeenCalledTimes(1);
    });

    it("remember shares an inflight promise to prevent stampede", async () => {
      let resolveInner: (v: string) => void = () => {};
      const callback = vi
        .fn()
        .mockReturnValue(new Promise<string>((resolve) => (resolveInner = resolve)));

      const p1 = driver.remember("sk", 60, callback);
      const p2 = driver.remember("sk", 60, callback);

      resolveInner("once");

      await expect(p1).resolves.toBe("once");
      await expect(p2).resolves.toBe("once");
      expect(callback).toHaveBeenCalledTimes(1);
    });

    it("remember releases the lock on callback error", async () => {
      const failing = vi.fn().mockRejectedValue(new Error("nope"));

      await expect(driver.remember("fk", 60, failing)).rejects.toThrow("nope");

      const ok = vi.fn().mockResolvedValue("ok");
      await expect(driver.remember("fk", 60, ok)).resolves.toBe("ok");
    });

    it("pull returns the value and removes it", async () => {
      await driver.set("a", 1);
      await expect(driver.pull("a")).resolves.toBe(1);
      await expect(driver.get("a")).resolves.toBeNull();
    });

    it("pull returns null when key is missing", async () => {
      await expect(driver.pull("nope")).resolves.toBeNull();
    });

    it("forever stores the value without expiration", async () => {
      await driver.forever("ever", "value");
      await expect(driver.get("ever")).resolves.toBe("value");
    });
  });

  describe("increment/decrement", () => {
    it("increments from zero when key missing", async () => {
      await expect(driver.increment("counter")).resolves.toBe(1);
    });

    it("increments an existing numeric value", async () => {
      await driver.set("counter", 10);
      await expect(driver.increment("counter", 5)).resolves.toBe(15);
    });

    it("decrements a numeric value", async () => {
      await driver.set("counter", 10);
      await expect(driver.decrement("counter", 3)).resolves.toBe(7);
    });

    it("throws when incrementing a non-numeric value", async () => {
      await driver.set("label", "abc");
      await expect(driver.increment("label")).rejects.toThrow(/Cannot increment/);
    });
  });

  describe("many/setMany", () => {
    it("gets many values in one call", async () => {
      await driver.set("a", 1);
      await driver.set("b", 2);

      await expect(driver.many(["a", "b", "c"])).resolves.toEqual([1, 2, null]);
    });

    it("sets many values in one call", async () => {
      await driver.setMany({ a: 1, b: 2 });

      await expect(driver.get("a")).resolves.toBe(1);
      await expect(driver.get("b")).resolves.toBe(2);
    });
  });

  describe("maxSize LRU eviction", () => {
    it("bounds the store at 10,000 entries when maxSize is not set", async () => {
      driver.setOptions({});

      for (let index = 0; index <= 10_000; index++) {
        await driver.set(`k.${index}`, index);
      }

      await expect(driver.get("k.0")).resolves.toBeNull();
      await expect(driver.get("k.1")).resolves.toBe(1);
      await expect(driver.get("k.10000")).resolves.toBe(10_000);
    });

    it("keeps everything with maxSize: Infinity", async () => {
      driver.setOptions({ maxSize: Infinity });

      for (let index = 0; index <= 10_000; index++) {
        await driver.set(`k.${index}`, index);
      }

      await expect(driver.get("k.0")).resolves.toBe(0);
    });

    it("evicts only the oldest key per overflowing write", async () => {
      driver.setOptions({ maxSize: 1000 });

      for (let index = 0; index < 1000; index++) {
        await driver.set(`k.${index}`, index);
      }

      const drop = vi.spyOn(driver as unknown as { dropEntry: (key: string) => void }, "dropEntry");

      await driver.set("k.new", 1);

      expect(drop).toHaveBeenCalledTimes(1);
      expect(drop).toHaveBeenCalledWith("k.0");
    });

    it("does not evict while under the configured max", async () => {
      driver.setOptions({ maxSize: 2 });
      await driver.set("a", 1);
      await driver.set("b", 2);

      await expect(driver.get("a")).resolves.toBe(1);
      await expect(driver.get("b")).resolves.toBe(2);
    });

    it("evicts the least-recently-used entry when a new key pushes past maxSize", async () => {
      driver.setOptions({ maxSize: 2 });
      await driver.set("a", 1);
      await driver.set("b", 2);
      await driver.get("a");
      await driver.set("c", 3);

      await expect(driver.get("b")).resolves.toBeNull();
      await expect(driver.get("a")).resolves.toBe(1);
      await expect(driver.get("c")).resolves.toBe(3);
    });

    it("stops evicting once the store is back under the limit", async () => {
      driver.setOptions({ maxSize: 3 });
      await driver.set("a", 1);
      await driver.set("b", 2);
      await driver.set("c", 3);
      await driver.set("d", 4);

      const remaining = ["a", "b", "c", "d"].filter(
        (k) => (driver.data as Record<string, unknown>)[k] !== undefined,
      );

      expect(remaining.length).toBe(3);
      expect(remaining).toContain("d");
    });
  });

  describe("events", () => {
    it("emits hit, miss, set, and removed events", async () => {
      const events: string[] = [];
      driver.on("set", () => {
        events.push("set");
      });
      driver.on("hit", () => {
        events.push("hit");
      });
      driver.on("miss", () => {
        events.push("miss");
      });
      driver.on("removed", () => {
        events.push("removed");
      });

      await driver.set("k", "v");
      await driver.get("k");
      await driver.get("missing");
      await driver.remove("k");

      expect(events).toEqual(["set", "hit", "miss", "removed"]);
    });

    it("off removes a listener", async () => {
      const handler = vi.fn();
      driver.on("set", handler);
      driver.off("set", handler);

      await driver.set("k", "v");
      expect(handler).not.toHaveBeenCalled();
    });

    it("once fires only once", async () => {
      const handler = vi.fn();
      driver.once("set", handler);

      await driver.set("k", "1");
      await driver.set("k", "2");

      expect(handler).toHaveBeenCalledTimes(1);
    });

    it("continues when a sync handler throws", async () => {
      const sink = vi.fn();
      driver.on("set", () => {
        throw new Error("bad");
      });
      driver.on("set", sink);

      await driver.set("k", "v");
      expect(sink).toHaveBeenCalled();
    });

    it("awaits async handlers", async () => {
      const order: number[] = [];
      driver.on("set", async () => {
        await new Promise((r) => setTimeout(r, 5));
        order.push(1);
      });

      await driver.set("k", "v");
      order.push(2);

      expect(order).toEqual([1, 2]);
    });
  });

  describe("cleanup interval", () => {
    it("expires temporary data through the cleanup loop", async () => {
      vi.useFakeTimers();
      const temp = new MemoryCacheDriver();
      temp.setOptions({});
      temp.setLoggingState(false);

      await temp.set("short", "v", 1);

      vi.advanceTimersByTime(500);
      await Promise.resolve();
      expect(temp.data).toHaveProperty("short");

      const now = Date.now();
      vi.setSystemTime(now + 2000);
      await vi.advanceTimersByTimeAsync(1000);

      expect(temp.data).not.toHaveProperty("short");

      await temp.disconnect();
      vi.useRealTimers();
    });
  });

  describe("flat storage, atomic conditional set, clone", () => {
    it("Promise.all of two lock() calls acquires exactly one", async () => {
      const gate = new Promise((r) => setTimeout(r, 20));
      const results = await Promise.all([
        driver.lock("job", 5, async () => gate),
        driver.lock("job", 5, async () => gate),
      ]);

      expect(results.filter((r) => r.acquired)).toHaveLength(1);
    });

    it("maxSize: 2 with dotted keys evicts exactly one", async () => {
      driver.setOptions({ maxSize: 2 });
      await driver.set("users.1", 1);
      await driver.set("users.2", 2);
      await driver.set("users.3", 3);

      const present: string[] = [];
      for (const k of ["users.1", "users.2", "users.3"]) {
        if ((await driver.get(k)) !== null) present.push(k);
      }

      expect(present).toEqual(["users.2", "users.3"]);
    });

    it("get of a parent key after setting a child is a miss", async () => {
      await driver.set("users.1", "a");
      await expect(driver.get("users")).resolves.toBeNull();
    });

    it("mutating the object after set does not change the cache", async () => {
      const obj = { n: 1 };
      await driver.set("o", obj);
      obj.n = 2;

      await expect(driver.get("o")).resolves.toEqual({ n: 1 });
    });

    it("an Infinity write after a ttl write is not swept", async () => {
      vi.useFakeTimers();
      const temp = new MemoryCacheDriver();
      temp.setOptions({});
      temp.setLoggingState(false);

      await temp.set("k", "v", 1);
      await temp.set("k", "v2", Infinity);

      await vi.advanceTimersByTimeAsync(5000);

      await expect(temp.get("k")).resolves.toBe("v2");

      await temp.disconnect();
      vi.useRealTimers();
    });
  });

  describe("tags", () => {
    it("returns a tagged cache instance", () => {
      const tagged = driver.tags(["users"]);
      expect(tagged).toBeDefined();
      expect(typeof tagged.set).toBe("function");
    });
  });
});

describe("MemoryCacheDriver — extend", () => {
  let driver: MemoryCacheDriver;

  beforeEach(async () => {
    vi.useFakeTimers();
    driver = new MemoryCacheDriver();
    driver.setOptions({});
    driver.setLoggingState(false);
  });

  afterEach(async () => {
    await driver.disconnect();
    vi.useRealTimers();
  });

  it("resets the expiry to ttl from now instead of adding to the time left", async () => {
    await driver.set("k", "v", 10);
    vi.advanceTimersByTime(6000);

    await expect(driver.extend("k", 10)).resolves.toBe(true);

    vi.advanceTimersByTime(9000); // 15s after the write: would be gone without extend
    await expect(driver.get("k")).resolves.toBe("v");

    vi.advanceTimersByTime(2000); // 11s after extend: past the new deadline, so it is not 10 + 4
    await expect(driver.get("k")).resolves.toBeNull();
  });

  it("accepts duration strings", async () => {
    await driver.set("k", "v", 5);

    await expect(driver.extend("k", "1m")).resolves.toBe(true);

    vi.advanceTimersByTime(59_000);
    await expect(driver.get("k")).resolves.toBe("v");

    vi.advanceTimersByTime(2000);
    await expect(driver.get("k")).resolves.toBeNull();
  });

  it("returns false and creates nothing for a missing key", async () => {
    await expect(driver.extend("missing", 60)).resolves.toBe(false);
    await expect(driver.get("missing")).resolves.toBeNull();
  });

  it("returns false for an expired key", async () => {
    await driver.set("k", "v", 1);
    vi.advanceTimersByTime(2000);

    await expect(driver.extend("k", 60)).resolves.toBe(false);
    await expect(driver.get("k")).resolves.toBeNull();
  });

  it("removes the expiry when ttl is Infinity", async () => {
    await driver.set("k", "v", 5);

    await expect(driver.extend("k", Infinity)).resolves.toBe(true);

    vi.advanceTimersByTime(3_600_000);
    await expect(driver.get("k")).resolves.toBe("v");
  });

  it("keeps the stored value", async () => {
    await driver.set("k", { nested: [1, 2, 3] }, 5);
    await driver.extend("k", 60);

    await expect(driver.get("k")).resolves.toEqual({ nested: [1, 2, 3] });
  });

  it("rejects a negative ttl", async () => {
    await driver.set("k", "v", 5);

    await expect(driver.extend("k", -1)).rejects.toThrow();
  });

  it("keeps the new deadline in the sweep so the entry still expires on time", async () => {
    await driver.set("k", "v", 100);
    await driver.extend("k", 2);

    vi.advanceTimersByTime(3500);
    await Promise.resolve();

    await expect(driver.get("k")).resolves.toBeNull();
  });
});

describe("MemoryCacheDriver clone count", () => {
  let driver: MemoryCacheDriver;

  beforeEach(() => {
    driver = new MemoryCacheDriver();
    driver.setOptions({});
    driver.setLoggingState(false);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await driver.disconnect();
  });

  it("clones an object entry exactly once per get", async () => {
    await driver.set("page", { html: "<p>hi</p>", headers: { a: "b" } });

    const spy = vi.spyOn(globalThis, "structuredClone");

    await driver.get("page");
    expect(spy).toHaveBeenCalledTimes(1);

    await driver.get("page");
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("clones an object entry exactly once per pull", async () => {
    await driver.set("page", { html: "<p>hi</p>" });

    const spy = vi.spyOn(globalThis, "structuredClone");

    await driver.pull("page");

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("clones an object entry exactly once per set", async () => {
    const spy = vi.spyOn(globalThis, "structuredClone");

    await driver.set("page", { html: "<p>hi</p>" });

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("does not clone a primitive or a miss", async () => {
    await driver.set("name", "John");

    const spy = vi.spyOn(globalThis, "structuredClone");

    await driver.get("name");
    await driver.get("missing");

    expect(spy).not.toHaveBeenCalled();
  });

  it("keeps the stored entry isolated from a mutated read, with the single clone", async () => {
    await driver.set("page", { body: { parts: ["a"] } });

    const first = await driver.get("page");
    first.body.parts.push("mutated");
    first.extra = true;

    await expect(driver.get("page")).resolves.toEqual({ body: { parts: ["a"] } });
  });
});

describe("MemoryCacheDriver get({ clone: false })", () => {
  let driver: MemoryCacheDriver;

  beforeEach(() => {
    driver = new MemoryCacheDriver();
    driver.setOptions({});
    driver.setLoggingState(false);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await driver.disconnect();
  });

  it("returns the stored value without cloning it", async () => {
    await driver.set("page", { body: "<p>hi</p>", headers: { a: "b" } });

    const spy = vi.spyOn(globalThis, "structuredClone");

    const first = await driver.get("page", { clone: false });
    const second = await driver.get("page", { clone: false });

    expect(spy).not.toHaveBeenCalled();
    expect(second).toBe(first);
    expect(first).toEqual({ body: "<p>hi</p>", headers: { a: "b" } });
  });

  it("still clones by default, so a plain read stays isolated", async () => {
    await driver.set("page", { body: { parts: ["a"] } });

    const shared = await driver.get("page", { clone: false });
    const copy = await driver.get("page");

    expect(copy).not.toBe(shared);
    copy.body.parts.push("mutated");

    await expect(driver.get("page", { clone: false })).resolves.toEqual({
      body: { parts: ["a"] },
    });
  });

  it("is honoured through the cache manager", async () => {
    const { CacheManager } = await import("../cache-manager");
    const manager = new CacheManager();
    await manager.use(driver);
    await manager.set("page", { body: "x" });

    const spy = vi.spyOn(globalThis, "structuredClone");

    await manager.get("page", { clone: false });

    expect(spy).not.toHaveBeenCalled();
  });
});
