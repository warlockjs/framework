// @ts-check
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { HOST_LIMIT_BYTES, MAX_PAGE_BYTES, oversizedPages } from "./check-page-size.mjs";

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "page-size-"));
  await mkdir(join(dir, "nested", "deep"), { recursive: true });
  return dir;
}

test("our own limit stays below the host's, with room to spare", () => {
  assert.ok(MAX_PAGE_BYTES < HOST_LIMIT_BYTES);
});

test("passes when every page is small", async () => {
  const dir = await fixture();
  await writeFile(join(dir, "index.html"), "<p>small</p>");
  await writeFile(join(dir, "nested", "deep", "index.html"), "<p>also small</p>");

  assert.deepEqual(await oversizedPages(dir), []);
});

test("reports an oversized page, nested, largest first, and ignores non-HTML", async () => {
  const dir = await fixture();
  await writeFile(join(dir, "index.html"), "<p>small</p>");
  await writeFile(join(dir, "llms-full.txt"), "x".repeat(MAX_PAGE_BYTES + 10));
  await writeFile(join(dir, "nested", "index.html"), "x".repeat(MAX_PAGE_BYTES + 1));
  await writeFile(join(dir, "nested", "deep", "index.html"), "x".repeat(MAX_PAGE_BYTES + 500));

  const over = await oversizedPages(dir);

  assert.deepEqual(
    over.map((entry) => entry.path),
    [join("nested", "deep", "index.html"), join("nested", "index.html")],
  );
  assert.ok((over[0]?.bytes ?? 0) > (over[1]?.bytes ?? 0));
});

test("a page exactly at the limit counts as oversized", async () => {
  const dir = await fixture();
  await writeFile(join(dir, "index.html"), "x".repeat(MAX_PAGE_BYTES));

  assert.equal((await oversizedPages(dir)).length, 1);
});
