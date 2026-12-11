// @ts-check
/**
 * Request every page of the deployed site and report any that does not answer
 * 200.
 *
 * A green build says nothing about whether the host will serve what we built.
 * Twice now the site has gone partly dark with no test noticing: the one-page
 * changelog grew past the host's 1 MiB response limit (500), and the host's
 * ModSecurity rule 951240 ("postgres SQL Information Leakage") answers 403 for
 * any page whose body mentions PostgreSQL and, later, the word "error" — which
 * on a documentation site means the installation guides and the query-builder
 * reference. Both were found by hand, long after deploying.
 *
 * So deploying ends with a crawl of what is actually being served. Reads the
 * built sitemap (every page Astro emitted), GETs each URL (not HEAD: the rules
 * that bite inspect the response BODY), and fails when any page is not 200.
 *
 * Run: `node scripts/check-live-pages.mjs [base-url] [--dist=dist] [--concurrency=6]`
 */
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DOCS_ROOT = resolve(here, "..");

const DEFAULT_BASE = "https://warlockjs.dev";
const DEFAULT_CONCURRENCY = 6;
const REQUEST_TIMEOUT_MS = 20_000;

/**
 * Every page URL in the built sitemap, as paths.
 *
 * @param {string} distDir
 * @returns {Promise<string[]>}
 */
export async function sitemapPaths(distDir) {
  /** @type {string[]} */
  const paths = [];

  for (let index = 0; ; index++) {
    let xml;

    try {
      xml = await readFile(resolve(distDir, `sitemap-${index}.xml`), "utf8");
    } catch {
      break;
    }

    for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const location = match[1];
      if (location !== undefined) paths.push(new URL(location).pathname);
    }
  }

  return [...new Set(paths)].sort();
}

/**
 * GET every path and return the ones that did not answer 200.
 *
 * @param {string} base
 * @param {string[]} paths
 * @param {{ concurrency?: number, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<{ path: string, status: number | string }[]>}
 */
export async function failingPages(base, paths, options = {}) {
  const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
  const get = options.fetchImpl ?? fetch;
  /** @type {{ path: string, status: number | string }[]} */
  const failures = [];
  let next = 0;

  async function worker() {
    while (next < paths.length) {
      const path = paths[next++];
      if (path === undefined) break;

      try {
        const response = await get(new URL(path, base), {
          redirect: "follow",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          headers: { "user-agent": "warlockjs-docs-live-check" },
        });
        // The body matters: the rules that bite inspect the response body, so a
        // HEAD, or leaving the body unread, can pass where a reader gets an error.
        await response.arrayBuffer();
        if (response.status !== 200) failures.push({ path, status: response.status });
      } catch (error) {
        failures.push({ path, status: error instanceof Error ? error.message : "failed" });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, paths.length) }, worker));

  return failures.sort((a, b) => a.path.localeCompare(b.path));
}

/** @param {string[]} argv */
function parseArgs(argv) {
  const flag = (/** @type {string} */ name) =>
    argv.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1];
  const base = argv.find((arg) => !arg.startsWith("--")) ?? DEFAULT_BASE;
  const dist = flag("dist") ?? "dist";
  const concurrency = Number(flag("concurrency") ?? DEFAULT_CONCURRENCY);

  return { base, dist, concurrency };
}

async function main() {
  const { base, dist, concurrency } = parseArgs(process.argv.slice(2));
  const distDir = resolve(DOCS_ROOT, dist);
  const paths = await sitemapPaths(distDir);

  if (paths.length === 0) {
    console.error(
      `check-live-pages: no sitemap found in ${distDir} — run the build before checking.`,
    );
    process.exit(1);
  }

  console.log(`check-live-pages: requesting ${paths.length} page(s) from ${base}…`);
  const failures = await failingPages(base, paths, { concurrency });

  if (failures.length > 0) {
    console.error(`check-live-pages: ${failures.length} of ${paths.length} page(s) not served:`);
    for (const { path, status } of failures)
      console.error(`  ${String(status).padStart(7)}  ${path}`);
    console.error(
      "A 500 is usually the host's 1 MiB response limit; a 403 is usually a ModSecurity " +
        "false positive (check the site's error log for the rule id).",
    );
    process.exit(1);
  }

  console.log(`check-live-pages: all ${paths.length} page(s) answered 200.`);
}

const isDirectExecution =
  process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isDirectExecution) {
  main().catch((err) => {
    console.error("check-live-pages failed:", err);
    process.exit(1);
  });
}
