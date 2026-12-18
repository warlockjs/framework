/**
 * Writes `.br` and `.gz` precompressed siblings for the client build's
 * hashed assets (card `011315ae`) — so production can serve a precompressed
 * body instead of compressing every response on the fly.
 *
 * Called from `contribution.ts`'s `emit()` hook, right after
 * `buildWarlockHydrationClient` produces `<clientOutDir>/assets`. Kept as its
 * own module — a single-responsibility file, not folded into
 * `contribution.ts` or `public-files.ts` — because it is a pure filesystem
 * transform with no knowledge of the build context or the page graph.
 *
 * `@fastify/static`'s `preCompressed` option (see `../server/web-connector.ts`,
 * `productionAssetsDirectoryOptions`) is the consumer: it looks for exactly
 * this `<file>.br` / `<file>.gz` sibling layout next to the original.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { resolveAssetsConfig } from "../server/assets-config";

/**
 * Extensions worth precompressing. Deliberately text/text-like formats only —
 * already-compressed binary formats (images, fonts, wasm, …) gain nothing
 * from a second compression pass and would just waste build time and disk.
 */
const PRECOMPRESSIBLE_EXTENSIONS = new Set([
  "js",
  "mjs",
  "css",
  "svg",
  "json",
  "html",
  "txt",
  "xml",
]);

function isPrecompressedSibling(filename: string): boolean {
  return filename.endsWith(".br") || filename.endsWith(".gz");
}

function isEligibleAsset(filename: string, sizeInBytes: number, minSizeInBytes: number): boolean {
  if (isPrecompressedSibling(filename)) return false;

  const extension = path.extname(filename).slice(1).toLowerCase();

  if (!PRECOMPRESSIBLE_EXTENSIONS.has(extension)) return false;

  return sizeInBytes >= minSizeInBytes;
}

async function precompressFile(absolutePath: string): Promise<void> {
  const contents = await fs.promises.readFile(absolutePath);

  const brotli = zlib.brotliCompressSync(contents, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
      [zlib.constants.BROTLI_PARAM_SIZE_HINT]: contents.byteLength,
    },
  });
  await fs.promises.writeFile(`${absolutePath}.br`, brotli);

  const gzip = zlib.gzipSync(contents, { level: zlib.constants.Z_BEST_COMPRESSION });
  await fs.promises.writeFile(`${absolutePath}.gz`, gzip);
}

/** Options of {@link precompressAssets}. */
export type PrecompressAssetsOptions = {
  /**
   * Smallest file, in bytes, that gets `.br` and `.gz` siblings: the build's
   * `web.assets.precompressMinBytes`. Defaults to 1024. The build process does
   * not load the app config, so the caller passes the value it read from
   * `src/config/web.ts`.
   */
  minBytes?: number;
};

/**
 * Walks `directory` recursively and writes `.br`/`.gz` siblings for every
 * eligible asset (see {@link PRECOMPRESSIBLE_EXTENSIONS}; files smaller than
 * `options.minBytes`, default 1024, are skipped). A missing directory is a no-op —
 * a zero-page build produces no `assets/` directory at all, and this must
 * not fail that build.
 */
export async function precompressAssets(
  directory: string,
  options: PrecompressAssetsOptions = {},
): Promise<void> {
  const minBytes = resolveAssetsConfig({
    precompressMinBytes: options.minBytes,
  }).precompressMinBytes;
  let root: fs.Stats;

  try {
    root = await fs.promises.stat(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }

  if (!root.isDirectory()) return;

  async function visit(currentDirectory: string): Promise<void> {
    const entries = await fs.promises.readdir(currentDirectory, { withFileTypes: true });

    for (const entry of entries) {
      const absolute = path.join(currentDirectory, entry.name);

      if (entry.isDirectory()) {
        await visit(absolute);
        continue;
      }

      if (!entry.isFile()) continue;

      const stat = await fs.promises.stat(absolute);

      if (!isEligibleAsset(entry.name, stat.size, minBytes)) continue;

      await precompressFile(absolute);
    }
  }

  await visit(directory);
}
