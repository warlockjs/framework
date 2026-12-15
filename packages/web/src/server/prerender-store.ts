import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import type { StoredPageCacheEntry } from "./page-cache-store";
import { encodeForStore } from "./page-cache-encoding";
import { namespacePageCacheKey, namespacePageCacheTags } from "./page-cache-namespace";
import { resolvePageCacheStoreDriver } from "./page-cache-store-driver";

export type PrerenderRecord = {
  key: string;
  path: string;
  entry: StoredPageCacheEntry;
  tags: string[];
  expiresAt: number;
  htmlOnly: boolean;
};
const slot = Symbol.for("warlock.web.prerender");
export function prerenderWorker() {
  return (
    globalThis as typeof globalThis & { [slot]?: { record?: Omit<PrerenderRecord, "path"> } }
  )[slot];
}

/** Seed the normal tagged cache once per build. A restart cannot extend the snapshot lifetime. */
export async function installPrerenderedPages(clientDir: string) {
  if (prerenderWorker()) return;
  const source = await readFile(path.resolve(clientDir, "../prerender.json"), "utf8");
  const records: PrerenderRecord[] = JSON.parse(source);
  if (!Array.isArray(records)) throw new Error("Invalid Web prerender manifest. Rebuild the app.");
  try {
    await seedPages(records, source);
  } catch (error) {
    // Match normal page cache failure handling. A backend outage must not prevent HTTP boot.
    console.warn("[warlock:web] Could not seed the page cache. Serving pages on demand.", error);
  }
}

async function seedPages(records: PrerenderRecord[], source: string) {
  const { driver, namespace } = await resolvePageCacheStoreDriver();
  const build = createHash("sha256").update(source).digest("hex");
  for (const [index, record] of records.entries()) {
    const ttl = Math.floor((record.expiresAt - Date.now()) / 1000);
    if (ttl <= 0) continue;
    await driver.remember(namespace + ".seed." + build + "." + index, ttl, async () => {
      const key = namespacePageCacheKey(namespace, record.key);
      // A live request or an earlier worker may already have populated this key.
      if ((await driver.get(key)) != null) return true;
      const entry = { ...record.entry, ...(await encodeForStore(record.entry.body)) };
      const remaining = Math.floor((record.expiresAt - Date.now()) / 1000);
      if (remaining > 0)
        await driver
          .tags(namespacePageCacheTags(namespace, record.tags))
          .set(key, entry, remaining);
      return true;
    });
  }
}
