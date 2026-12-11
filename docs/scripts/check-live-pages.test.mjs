// @ts-check
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { failingPages, sitemapPaths } from "./check-live-pages.mjs";

const sitemap = (/** @type {string[]} */ urls) =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset>${urls
    .map((url) => `<url><loc>${url}</loc></url>`)
    .join("")}</urlset>`;

test("reads paths from every sitemap part, deduplicated and sorted", async () => {
  const dir = await mkdtemp(join(tmpdir(), "live-pages-"));
  await writeFile(
    join(dir, "sitemap-0.xml"),
    sitemap(["https://warlockjs.dev/changelog/", "https://warlockjs.dev/"]),
  );
  await writeFile(
    join(dir, "sitemap-1.xml"),
    sitemap(["https://warlockjs.dev/changelog/", "https://warlockjs.dev/v/latest/"]),
  );

  assert.deepEqual(await sitemapPaths(dir), ["/", "/changelog/", "/v/latest/"]);
});

test("no sitemap means no paths", async () => {
  const dir = await mkdtemp(join(tmpdir(), "live-pages-"));
  assert.deepEqual(await sitemapPaths(dir), []);
});

test("reports non-200 pages and reads each body", async () => {
  /** @type {string[]} */
  const read = [];
  const fetchImpl = async (/** @type {any} */ url) => {
    const path = new URL(url).pathname;
    const status = path === "/broken/" ? 403 : path === "/gone/" ? 500 : 200;
    return {
      status,
      async arrayBuffer() {
        read.push(path);
        return new ArrayBuffer(0);
      },
    };
  };

  const failures = await failingPages("https://example.com", ["/", "/broken/", "/gone/"], {
    // @ts-expect-error — a stub standing in for fetch
    fetchImpl,
    concurrency: 2,
  });

  assert.deepEqual(failures, [
    { path: "/broken/", status: 403 },
    { path: "/gone/", status: 500 },
  ]);
  assert.deepEqual(read.sort(), ["/", "/broken/", "/gone/"]);
});

test("a thrown request is a failure, not a crash", async () => {
  const failures = await failingPages("https://example.com", ["/"], {
    // @ts-expect-error — a stub standing in for fetch
    fetchImpl: async () => {
      throw new Error("timed out");
    },
  });

  assert.deepEqual(failures, [{ path: "/", status: "timed out" }]);
});

test("an all-200 site reports no failures", async () => {
  const failures = await failingPages("https://example.com", ["/", "/v/latest/"], {
    // @ts-expect-error — a stub standing in for fetch
    fetchImpl: async () => ({
      status: 200,
      async arrayBuffer() {
        return new ArrayBuffer(0);
      },
    }),
  });

  assert.deepEqual(failures, []);
});
