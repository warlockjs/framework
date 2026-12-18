import { ImageVariantsConfigError } from "./image-variants-config-error";

/** Default `uploads.images.maxVariantDimension`: largest variant width or height, in pixels. */
export const DEFAULT_MAX_VARIANT_DIMENSION = 8192;

/** Default `uploads.images.overlapChecksLimit`: remembered cache/disk-root overlap checks. */
export const DEFAULT_OVERLAP_CHECKS_LIMIT = 64;

/** Default `uploads.images.orphanTempAge`: seconds before a writer's temporary file counts as orphaned (1 hour). */
export const DEFAULT_ORPHAN_TEMP_AGE_SECONDS = 60 * 60;

/** Default `uploads.images.emptyGenerationGrace`: seconds an empty generation directory is kept (5 minutes). */
export const DEFAULT_EMPTY_GENERATION_GRACE_SECONDS = 5 * 60;

/**
 * Validate a positive-integer `uploads.images.<name>` value; `undefined` gives the fallback.
 *
 * @throws ImageVariantsConfigError (a `TypeError`) naming the full key and the value received
 */
export function resolveImageLimit(name: string, raw: unknown, fallback: number): number {
  if (raw === undefined) return fallback;

  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) {
    throw new ImageVariantsConfigError(
      `uploads.images.${name} must be a positive integer, got ${JSON.stringify(raw)}.`,
    );
  }

  return raw;
}
