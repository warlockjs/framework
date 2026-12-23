import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createStructures } from "../structures";
import { RedisCacheDriver } from "./redis-cache-driver";

const enabled = process.env.WARLOCK_REDIS_INTEGRATION === "1";
const host = process.env.QUEUE_REDIS_HOST ?? "127.0.0.1";
const port = Number(process.env.QUEUE_REDIS_PORT ?? 6390);
const prefix = `integration.cache.${randomUUID()}`;
const observer = createClient({
  socket: { host, port, connectTimeout: 1000, reconnectStrategy: false },
});
observer.on("error", () => {});
const drivers = [new RedisCacheDriver(), new RedisCacheDriver()];

if (!enabled)
  console.info(
    "Redis counter integration skipped; set WARLOCK_REDIS_INTEGRATION=1 to run against Redis.",
  );

describe.skipIf(!enabled)("real Redis expiring counters", () => {
  beforeAll(async () => {
    try {
      await observer.connect();
    } catch (error) {
      throw new Error(`Redis integration requires a reachable server at ${host}:${port}.`, {
        cause: error,
      });
    }
    for (const driver of drivers) {
      driver.setOptions({
        host,
        port,
        globalPrefix: prefix,
        ttl: 0,
        clientOptions: { socket: { connectTimeout: 1000, reconnectStrategy: false } },
      });
      driver.setLoggingState(false);
      await driver.connect();
    }
  });
  afterEach(async () => {
    if (observer.isOpen) {
      const keys = await observer.keys(`${prefix}.*`);
      if (keys.length) await observer.del(keys);
    }
  });
  afterAll(async () => {
    await Promise.all(drivers.map((driver) => driver.disconnect()));
    if (observer.isOpen) await observer.quit();
  });

  it("atomically counts across separate clients and preserves an established deadline", async () => {
    const first = drivers[0]!;
    const key = first.parseKey("shared");
    const values = await Promise.all(
      Array.from({ length: 80 }, (_, index) =>
        drivers[index % 2]!.increment("shared", 1, { ttl: "1m" }),
      ),
    );
    expect(new Set(values).size).toBe(80);
    expect(await observer.get(key)).toBe("80");
    await observer.pExpire(key, 5000);
    const before = await observer.pTTL(key);
    await drivers[1]!.increment("shared", 1, { ttl: "1d" });
    expect(await observer.pTTL(key)).toBeLessThanOrEqual(before);
    expect(await observer.pTTL(key)).toBeGreaterThan(0);
  });

  it("recreates expired seeds and repairs permanent counters without a driver default TTL", async () => {
    const driver = drivers[0]!;
    const key = driver.parseKey("window");
    await driver.set("window", 0, 60);
    await observer.pExpire(key, 1);
    await expect.poll(() => observer.exists(key), { interval: 5 }).toBe(0);
    expect(await driver.increment("window", 1, { ttl: "1m" })).toBe(1);
    expect(await observer.pTTL(key)).toBeGreaterThan(59_000);
    await observer.persist(key);
    expect(await observer.pTTL(key)).toBe(-1);
    expect(await drivers[1]!.increment("window", 1, { ttl: "1m" })).toBe(2);
    expect(await observer.pTTL(key)).toBeGreaterThan(59_000);
  });
  it("pull hands a value out once", async () => {
    const driver = drivers[0]!;

    await driver.set("token", { id: 1 }, "1m");

    const values = await Promise.all([drivers[0]!.pull("token"), drivers[1]!.pull("token")]);

    expect(values.filter((value) => value !== null)).toEqual([{ id: 1 }]);
    expect(await observer.exists(driver.parseKey("token"))).toBe(0);
  });

  it("update keeps the remaining expiry, and leaves a permanent key permanent", async () => {
    const driver = drivers[0]!;

    await driver.set("timed", 1, "1m");
    await observer.pExpire(driver.parseKey("timed"), 5000);
    await driver.update<number>("timed", (value) => (value ?? 0) + 1);

    const remaining = await observer.pTTL(driver.parseKey("timed"));
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(5000);

    await driver.set("permanent", 1, Infinity);

    expect(await driver.update<number>("permanent", (value) => (value ?? 0) + 1)).toBe(2);
    expect(await observer.pTTL(driver.parseKey("permanent"))).toBe(-1);
  });

  it("extend resets the deadline to ttl from now and keeps the value", async () => {
    const driver = drivers[0]!;
    const key = driver.parseKey("session");

    await driver.set("session", { user: 1 }, "10s");
    await observer.pExpire(key, 2000);

    expect(await drivers[1]!.extend("session", "5m")).toBe(true);

    const remaining = await observer.pTTL(key);
    expect(remaining).toBeGreaterThan(299_000);
    expect(remaining).toBeLessThanOrEqual(300_000);
    expect(await driver.get("session")).toEqual({ user: 1 });
  });

  it("extend reports false for a missing key and creates nothing", async () => {
    const driver = drivers[0]!;

    expect(await driver.extend("nothing", 60)).toBe(false);
    expect(await observer.exists(driver.parseKey("nothing"))).toBe(0);
  });

  it("extend with Infinity removes the expiry", async () => {
    const driver = drivers[0]!;
    const key = driver.parseKey("persisted");

    await driver.set("persisted", "v", 30);

    expect(await driver.extend("persisted", Infinity)).toBe(true);
    expect(await observer.pTTL(key)).toBe(-1);
  });

  it("structures share state between clients, whichever path the server supports", async () => {
    const [first, second] = drivers as [RedisCacheDriver, RedisCacheDriver];
    const build = (driver: RedisCacheDriver) => createStructures(() => driver.structuresBackend());
    const a = build(first);
    const b = build(second);

    await a.bloom("names", { expectedItems: 1000, ttl: "1m" }).add("hasan");
    expect(await b.bloom("names", { expectedItems: 1000 }).mightContain("hasan")).toBe(true);
    expect(await b.bloom("names", { expectedItems: 1000 }).mightContain("nobody")).toBe(false);

    const banned = a.cuckoo("banned", { expectedItems: 1000 });
    await banned.add("u1");
    await banned.remove("u1");
    expect(await b.cuckoo("banned", { expectedItems: 1000 }).mightContain("u1")).toBe(false);

    await a.uniqueCounter("dau.1").add("x", "y");
    await b.uniqueCounter("dau.2").add("y", "z");
    expect(await a.uniqueCounter.merge(["dau.1", "dau.2"]).count()).toBe(3);

    const terms = a.frequency("terms", { topK: 2, ttl: "1m" });
    await terms.add("laptop", 5);
    await terms.add("phone", 2);
    expect(await b.frequency("terms", { topK: 2 }).estimate("laptop")).toBeGreaterThanOrEqual(5);
    expect((await b.frequency("terms", { topK: 2 }).top())[0]!.value).toBe("laptop");

    const keys = await observer.keys(`${prefix}.structures.*`);
    expect(keys.length).toBeGreaterThan(0);

    for (const key of keys) {
      const ttl = await observer.ttl(key);
      if (key.includes("bloom") || key.includes("frequency")) {
        expect(ttl).toBeGreaterThan(0);
      }
    }
  });
});
