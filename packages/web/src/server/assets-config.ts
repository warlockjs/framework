/**
 * The `web.assets` config key: how the hashed client bundle under `/assets/`
 * is cached and precompressed. Validated once per process, the first time it
 * is read; the type lives here and is surfaced through `WebConfigurations`.
 */
import { config } from "@warlock.js/core";
import { assertConfigObject, resolveConfigInteger } from "./config-number";

/** One year, in seconds: the hashed-asset `Cache-Control` lifetime. */
export const DEFAULT_HASHED_ASSET_MAX_AGE_SECONDS = 31_536_000;

/** Below this many bytes, brotli/gzip framing outweighs the saving. */
export const DEFAULT_PRECOMPRESS_MIN_BYTES = 1024;

/** `web.assets`: caching and precompression of the content-hashed client bundle. */
export type WebAssetsConfig = {
  /**
   * Seconds the browser may keep a content-hashed file under `/assets/`
   * (sent as `Cache-Control: public, max-age=<n>, immutable`). Defaults to
   * 31536000 (one year). A positive integer.
   */
  hashedMaxAge?: number;
  /**
   * Smallest file, in bytes, `warlock build` writes `.br` and `.gz` siblings
   * for. Defaults to 1024. `0` precompresses every eligible file.
   */
  precompressMinBytes?: number;
};

/** `web.assets` with every default filled in. */
export type ResolvedAssetsConfig = {
  /** Seconds. */
  hashedMaxAge: number;
  /** Bytes. */
  precompressMinBytes: number;
};

/**
 * Validate a `web.assets` value and fill in the defaults.
 *
 * @throws TypeError naming the key and the value received.
 */
export function resolveAssetsConfig(value: unknown): ResolvedAssetsConfig {
  assertConfigObject("web.assets", value);

  const { hashedMaxAge, precompressMinBytes } = (value ?? {}) as WebAssetsConfig;

  return {
    hashedMaxAge: resolveConfigInteger("web.assets.hashedMaxAge", hashedMaxAge, {
      min: 1,
      unit: "seconds",
      fallback: DEFAULT_HASHED_ASSET_MAX_AGE_SECONDS,
    }),
    precompressMinBytes: resolveConfigInteger(
      "web.assets.precompressMinBytes",
      precompressMinBytes,
      { min: 0, unit: "bytes", fallback: DEFAULT_PRECOMPRESS_MIN_BYTES },
    ),
  };
}

let cached: ResolvedAssetsConfig | undefined;

/** Read `web.assets` once per process; later calls return the first result. */
export function readAssetsConfig(): ResolvedAssetsConfig {
  cached ??= resolveAssetsConfig(config.get("web", {}).assets);

  return cached;
}

/** Test-only: forget the cached `web.assets` so the next read parses the config again. */
export function resetAssetsConfigForTests(): void {
  cached = undefined;
}
