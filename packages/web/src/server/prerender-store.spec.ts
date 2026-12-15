import { it, expect, vi } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { installPrerenderedPages } from "./prerender-store";
import { getPageCacheEntry, setPageCacheEntry } from "./page-cache-store";
import { invalidatePageCache } from "./invalidate-page-cache";
import { loadPageCacheDriver } from "./page-cache-driver";
import { resetPageCacheStoreStateForTests } from "./page-cache-store-driver";

it("seeds fresh tagged snapshots once and keeps expiry and invalidation effective", async () => {
  const { cache, MemoryCacheDriver } = await loadPageCacheDriver();
  const driver = new MemoryCacheDriver();
  driver.setOptions({ ttl: 60 });
  await driver.connect();
  await cache.use(driver);
  const root = await mkdtemp(path.join(tmpdir(), "prerender-"));
  const file = path.join(root, "prerender.json");
  const boot = () => installPrerenderedPages(path.join(root, "client"));
  const entry = { body: "hello", contentType: "text/html", status: 200, usesDefer: false };
  const source = { key: "home", entry, tags: ["prerender-home"], expiresAt: Date.now() + 60_000 };
  try {
    await setPageCacheEntry("live", { ...entry, body: "fresher" }, 60, source.tags);
    await writeFile(
      file,
      JSON.stringify([
        source,
        { ...source, key: "live" },
        { ...source, key: "expired", expiresAt: Date.now() - 1 },
      ]),
    );
    await boot();
    expect(await getPageCacheEntry("home")).toMatchObject({
      body: "hello",
      etag: expect.any(String),
    });
    expect(await getPageCacheEntry("live")).toMatchObject({ body: "fresher" });
    expect(await getPageCacheEntry("expired")).toBeUndefined();
    await invalidatePageCache(["prerender-home"]);
    await boot();
    expect(await getPageCacheEntry("home")).toBeUndefined();
  } finally {
    await cache.disconnect();
    resetPageCacheStoreStateForTests();
    await rm(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  }
});
