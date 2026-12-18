/**
 * The numeric `web.sitemap` limits that used to be fixed values. Each key is validated once, when
 * it is first read, and read once per process (a bad value throws a `TypeError` naming the full
 * key and the value received).
 *
 * ```ts
 * // src/config/web.ts
 * export default {
 *   sitemap: {
 *     supplierConcurrency: 4,
 *     notGeneratedRetryAfter: 30,
 *     unknownGenerationRelistMs: 1_000,
 *     retentionCount: 2,
 *     retentionGraceMs: 3_600_000,
 *     maxFenceClaimAttempts: 32,
 *   },
 * };
 * ```
 */
import { config } from "@warlock.js/core";
import { resolveConfigInteger } from "../server/config-number";

/** Page sitemap suppliers that run at the same time while a sitemap is built. */
export const DEFAULT_SITEMAP_SUPPLIER_CONCURRENCY = 4;
/** Seconds in the `Retry-After` header of the 503 served before the first generation completes. */
export const DEFAULT_SITEMAP_NOT_GENERATED_RETRY_AFTER_SECONDS = 30;
/** Milliseconds between storage listings an unknown generation id may trigger. */
export const DEFAULT_SITEMAP_UNKNOWN_GENERATION_RELIST_MS = 1_000;
/** Newest generations kept in storage whatever their age. */
export const DEFAULT_SITEMAP_RETENTION_COUNT = 2;
/** Milliseconds an older generation stays in storage before cleanup may delete it. */
export const DEFAULT_SITEMAP_RETENTION_GRACE_MS = 60 * 60 * 1000;
/** Tries to claim a shared generation fence before giving up. */
export const DEFAULT_SITEMAP_MAX_FENCE_CLAIM_ATTEMPTS = 32;

type SitemapLimits = {
  supplierConcurrency: number;
  notGeneratedRetryAfter: number;
  unknownGenerationRelistMs: number;
  retentionCount: number;
  retentionGraceMs: number;
  maxFenceClaimAttempts: number;
};

/**
 * Validate the raw `web.sitemap` limit keys and fill in the defaults.
 *
 * @throws TypeError naming the full key and the value received.
 */
export function resolveSitemapLimits(raw: Record<string, unknown> | undefined): SitemapLimits {
  const read = (name: keyof SitemapLimits, min: number, unit: string, fallback: number) =>
    resolveConfigInteger(`web.sitemap.${name}`, raw?.[name], { min, unit, fallback });

  return {
    supplierConcurrency: read(
      "supplierConcurrency",
      1,
      "suppliers",
      DEFAULT_SITEMAP_SUPPLIER_CONCURRENCY,
    ),
    notGeneratedRetryAfter: read(
      "notGeneratedRetryAfter",
      1,
      "seconds",
      DEFAULT_SITEMAP_NOT_GENERATED_RETRY_AFTER_SECONDS,
    ),
    unknownGenerationRelistMs: read(
      "unknownGenerationRelistMs",
      1,
      "milliseconds",
      DEFAULT_SITEMAP_UNKNOWN_GENERATION_RELIST_MS,
    ),
    retentionCount: read("retentionCount", 1, "generations", DEFAULT_SITEMAP_RETENTION_COUNT),
    retentionGraceMs: read(
      "retentionGraceMs",
      0,
      "milliseconds",
      DEFAULT_SITEMAP_RETENTION_GRACE_MS,
    ),
    maxFenceClaimAttempts: read(
      "maxFenceClaimAttempts",
      1,
      "attempts",
      DEFAULT_SITEMAP_MAX_FENCE_CLAIM_ATTEMPTS,
    ),
  };
}

let cached: SitemapLimits | undefined;

/** The `web.sitemap` limits, parsed on first use and kept for the life of the process. */
export function readSitemapLimits(): SitemapLimits {
  cached ??= resolveSitemapLimits(
    config.get("web", {}).sitemap as unknown as Record<string, unknown> | undefined,
  );

  return cached;
}

/** Test-only: forget the cached limits so the next read parses the config again. */
export function resetSitemapLimitsForTests(): void {
  cached = undefined;
}
