// @ts-check
/**
 * Fail the build when a built page is too large for the web host to serve.
 *
 * warlockjs.dev runs behind a ModSecurity output filter that refuses any
 * response body over 1 MiB with a 500. The one-page changelog crossed that
 * line in December 2026 (2.4 MB) and the page simply stopped answering, which
 * no test caught — the site built fine, it just could not be served.
 *
 * So the build checks the size of every page it just wrote. The limit here is
 * deliberately below the host's, to leave room for a page to grow between
 * releases without going dark.
 *
 * Run: `node scripts/check-page-size.mjs [dist-dir]` (part of `pnpm build`).
 */
import { readdir, stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DOCS_ROOT = resolve(here, "..");

/** The host refuses a response body over this. */
export const HOST_LIMIT_BYTES = 1024 * 1024;
/** What we allow ourselves, so a page cannot creep up to the host's limit. */
export const MAX_PAGE_BYTES = 900 * 1024;

/** @param {string} dir */
async function htmlFiles(dir) {
  /** @type {string[]} */
  const found = [];
  /** @type {string[]} */
  const queue = [dir];

  while (queue.length > 0) {
    const current = /** @type {string} */ (queue.pop());
    let entries;

    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) queue.push(path);
      else if (entry.isFile() && entry.name.endsWith(".html")) found.push(path);
    }
  }

  return found;
}

/**
 * Every page at or over `max`, largest first.
 *
 * @param {string} distDir
 * @param {number} [max]
 * @returns {Promise<{ path: string, bytes: number }[]>}
 */
export async function oversizedPages(distDir, max = MAX_PAGE_BYTES) {
  const files = await htmlFiles(distDir);
  /** @type {{ path: string, bytes: number }[]} */
  const over = [];

  for (const file of files) {
    const { size } = await stat(file);
    if (size >= max) over.push({ path: relative(distDir, file), bytes: size });
  }

  return over.sort((a, b) => b.bytes - a.bytes);
}

const kib = (/** @type {number} */ bytes) => `${(bytes / 1024).toFixed(0)} KiB`;

async function main() {
  const distDir = resolve(DOCS_ROOT, process.argv[2] ?? "dist");
  const files = await htmlFiles(distDir);

  if (files.length === 0) {
    console.error(`check-page-size: no built pages found in ${distDir} — run the build first.`);
    process.exit(1);
  }

  const over = await oversizedPages(distDir);

  if (over.length > 0) {
    console.error(
      `check-page-size: ${over.length} page(s) at or over ${kib(MAX_PAGE_BYTES)}; ` +
        `the web host refuses a response body over ${kib(HOST_LIMIT_BYTES)} with a 500:`,
    );
    for (const { path, bytes } of over) console.error(`  ${kib(bytes).padStart(9)}  ${path}`);
    console.error(
      "Split the page (one page per item, pagination) or move the bulk of its content behind a link.",
    );
    process.exit(1);
  }

  const sizes = await Promise.all(
    files.map(async (file) => ({ file, bytes: (await stat(file)).size })),
  );
  const [largest] = sizes.sort((a, b) => b.bytes - a.bytes);
  const biggest = largest
    ? `(largest ${relative(distDir, largest.file)} at ${kib(largest.bytes)})`
    : "(no pages)";

  console.log(
    `check-page-size: ${files.length} page(s), all under ${kib(MAX_PAGE_BYTES)} ${biggest}.`,
  );
}

const isDirectExecution =
  process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isDirectExecution) {
  main().catch((err) => {
    console.error("check-page-size failed:", err);
    process.exit(1);
  });
}
