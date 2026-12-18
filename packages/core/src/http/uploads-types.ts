import type { Image, ImageFormat, ImageTransformOptions } from "../image";
import type { StorageDriverName } from "../storage";
import type { FileValidationOptions } from "./uploaded-file";

/**
 * Prefix options for file path generation
 *
 * Controls how prefixes are applied to filenames or directories.
 * Can generate date-based prefixes, random strings, or custom static prefixes.
 *
 * @example
 * ```typescript
 * // Date prefix on filename
 * { format: "dd-mm-yyyy", as: "file" }
 * // → 21-12-2025-image.png
 *
 * // Date as directory
 * { format: "yyyy/mm/dd", as: "directory" }
 * // → 2025/12/21/image.png
 *
 * // Random subdirectory (great for sharding)
 * { randomLength: 4, as: "directory" }
 * // → a7x9/image.png
 * ```
 */
export type PrefixOptions = {
  /**
   * Date format string using tokens:
   * - `dd`: Day (01-31)
   * - `mm`: Month (01-12)
   * - `yyyy`: Full year (2025)
   * - `yy`: Short year (25)
   * - `HH`: Hours 24h (00-23)
   * - `ii`: Minutes (00-59)
   * - `ss`: Seconds (00-59)
   *
   * @example "dd-mm-yyyy" → "21-12-2025"
   * @example "yyyy/mm/dd" → "2025/12/21"
   */
  format?: string;

  /**
   * Random string length to generate
   *
   * Generates an alphanumeric string of the specified length.
   * Useful for sharding large file volumes or ensuring uniqueness.
   *
   * @example 8 → "a7x9m2k1"
   */
  randomLength?: number;

  /**
   * How to apply the prefix
   * - `"file"`: Prepend to filename (default)
   * - `"directory"`: Create as subdirectory
   *
   * @default "file"
   */
  as?: "directory" | "file";
};

/**
 * Prefix configuration for file saving
 *
 * Can be specified as:
 * - `true`: Use default datetime format from config
 * - `string`: Static prefix string (e.g., "avatar-", "user-123-")
 * - `PrefixOptions`: Full control over format, randomness, and output mode
 */
export type PrefixConfig = boolean | string | PrefixOptions;

/**
 * File naming strategy
 *
 * - `"random"`: Generate a random alphanumeric filename
 * - `"original"`: Use the original uploaded filename (sanitized)
 * - `string`: Custom filename (extension auto-appended from original file)
 */
export type FileNamingStrategy = "random" | "original" | (string & {});

/**
 * Options for saving uploaded files
 *
 * @example
 * ```typescript
 * // Random name with date directory
 * await file.save("avatars", {
 *   name: "random",
 *   prefix: { format: "yyyy/mm/dd", as: "directory" }
 * });
 *
 * // Original name with datetime prefix
 * await file.save("avatars", {
 *   name: "original",
 *   prefix: true
 * });
 * ```
 */
export type SaveOptions = {
  /**
   * Filename strategy
   *
   * - `"random"`: Generate random string (uses config randomLength)
   * - `"original"`: Use uploaded filename (sanitized)
   * - `string`: Custom filename (no extension needed, auto-appended)
   *
   * @default Uses config default (typically "random")
   */
  name?: FileNamingStrategy;

  /**
   * Prefix to prepend to filename or use as directory
   *
   * - `true`: Use default datetime format from config
   * - `string`: Static prefix (e.g., "avatar-", "user-123-")
   * - `PrefixOptions`: Full control with format/randomLength/as
   *
   * @default false (no prefix)
   */
  prefix?: PrefixConfig;

  /**
   * Override storage driver for this upload
   *
   * Must match a configured driver name from storage config.
   *
   * @example "s3", "local", "r2"
   */
  driver?: StorageDriverName;

  /**
   * Validation rules to apply before saving
   *
   * If validation fails, an error is thrown.
   */
  validate?: FileValidationOptions;
};

/**
 * Options for saveAs (explicit path)
 *
 * Same as SaveOptions but without name/prefix since the full path is explicit.
 */
export type SaveAsOptions = Omit<SaveOptions, "name" | "prefix">;

/**
 * Image transformation callback function
 *
 * Receives an Image instance and should return the modified Image.
 * Used for advanced transformations that require chained operations.
 *
 * @example
 * ```typescript
 * file.transform(img =>
 *   img.resize({ width: 800, fit: "inside" })
 *      .watermark("logo.png", { gravity: "southeast" })
 *      .sharpen()
 * );
 * ```
 */
export type ImageTransformCallback = (img: Image) => Image;

/**
 * Image transformation configuration
 *
 * Can be either:
 * - An options object with predefined transforms
 * - A callback function for full control
 */
export type ImageTransformConfig = ImageTransformOptions | ImageTransformCallback;

/**
 * Uploads configuration for app config
 *
 * @example
 * ```typescript
 * // In app config
 * uploads: {
 *   name: "random",
 *   randomLength: 64,
 *   prefix: false,
 *   defaultPrefixFormat: "DD-MM-YYYY-HH-mm-ss"
 * }
 * ```
 */
export type UploadsConfigurations = {
  /**
   * Default naming strategy for uploaded files
   *
   * @default "random"
   */
  name?: "random" | "original";

  /**
   * Length of random string when using random naming
   *
   * @default 64
   */
  randomLength?: number;

  /**
   * Default prefix configuration
   *
   * Applied when `save()` is called without prefix option,
   * or when prefix option is `true`.
   *
   * @default { as: "directory", format: "DD-MM-YYYY" }
   */
  prefix?: PrefixConfig;

  /**
   * Default datetime format when prefix is `true`
   *
   * @default "DD-MM-YYYY-HH-mm-ss" (dayjs format tokens)
   */
  defaultPrefixFormat?: string;

  /**
   * Store uploads with the content type the client declared. By default the
   * stored type comes from the file's bytes for raster images, and markup
   * (svg, html, xml, script) is stored as `application/octet-stream`, so a
   * bucket or CDN serving the object downloads it instead of rendering it on
   * your domain. Set `true` only when every upload comes from a trusted source.
   *
   * @default false
   */
  trustClientContentType?: boolean;

  /**
   * Bounded on-demand image variants for local `/uploads` images, served by
   * `uploadedFileController`.
   *
   * Only the named variants below can be requested (`?variant=thumb`), so the
   * set of derivatives a client can make the server compute is fixed by the
   * app, not by the query string.
   *
   * When omitted, every `?variant=` request is refused with 400. Originals are
   * still served.
   */
  images?: UploadsImagesConfigurations;
};

/**
 * Output formats a client may request with `&format=` on an image variant
 */
export type ImageVariantOutputFormat = "avif" | "webp";

/**
 * How an image variant fits into its box, see sharp's `fit` resize option
 */
export type ImageVariantFit = "cover" | "contain" | "inside";

/**
 * One named image variant
 *
 * @example
 * ```typescript
 * { width: 640, height: 480, fit: "cover", quality: 80 }
 * ```
 */
export type ImageVariantDefinition = {
  /**
   * Target width in pixels, a positive integer up to 8192
   */
  width: number;

  /**
   * Target height in pixels, a positive integer up to 8192
   */
  height?: number;

  /**
   * Resize fit mode
   *
   * @default sharp's default ("cover")
   */
  fit?: ImageVariantFit;

  /**
   * Output quality, 1-100
   */
  quality?: number;

  /**
   * Allow this variant to upscale a source narrower or shorter than the
   * target dimensions. By default a variant never enlarges: a source smaller
   * than the target is served at its own size.
   *
   * @default false
   */
  enlarge?: boolean;
};

/**
 * The `uploads.images` configuration section
 *
 * @example
 * ```typescript
 * images: {
 *   variants: {
 *     thumb: { width: 320 },
 *     card: { width: 640 },
 *     hero: { width: 1280 },
 *   },
 *   formats: ["webp"],
 * }
 * ```
 */
export type UploadsImagesConfigurations = {
  /**
   * The named variants a client may request with `?variant=<name>`
   */
  variants: Readonly<Record<string, ImageVariantDefinition>>;

  /**
   * Formats a client may request with `&format=`. Anything else is refused.
   *
   * @default [] (a variant keeps its source format)
   */
  formats?: readonly ImageVariantOutputFormat[];

  /**
   * Largest source file, in bytes, a variant may be generated from
   *
   * @default 25 MB
   */
  maxSourceBytes?: number;

  /**
   * Largest source image, in pixels (width x height), a variant may be generated from
   *
   * @default 40_000_000
   */
  maxSourcePixels?: number;

  /**
   * Absolute directory dedicated to generated variants. Keep originals and
   * other application files elsewhere; purge removes recognized cache files
   * without deleting this directory.
   *
   * @default storage.root(".cache/image-variants")
   */
  cacheDirectory?: string;

  /** Maximum total cached derivative bytes. Default 512 MiB. */
  maxCacheBytes?: number;

  /** Maximum derivative age in seconds, measured from generation. Default 7 days. */
  maxCacheAge?: number;

  /**
   * Minimum seconds between background cache checks after derivative writes.
   * A positive integer; anything else throws `ImageVariantsConfigError`
   * naming `uploads.images.sweepInterval`. Default 60.
   */
  sweepInterval?: number;

  /**
   * Largest width or height a variant may declare, in pixels. A positive
   * integer; anything else throws an `ImageVariantsConfigError` (a `TypeError`)
   * naming the key. Default 8192.
   */
  maxVariantDimension?: number;

  /**
   * Seconds after which a writer's temporary file left by a crashed write is
   * removed by the sweep; younger ones may still be renamed into place.
   * Positive integer. Default 3600 (1 hour).
   */
  orphanTempAge?: number;

  /**
   * Seconds an emptied generation directory is kept, so a directory a writer
   * has just created for its first derivative survives. Positive integer.
   * Default 300 (5 minutes).
   */
  emptyGenerationGrace?: number;

  /**
   * How many cache/disk-root overlap check results are remembered before the
   * oldest is dropped. Positive integer. Default 64.
   */
  overlapChecksLimit?: number;
};

/**
 * High-level image options that can be chained on UploadedFile
 *
 * These are stored internally and applied before saving.
 */
export type UploadedFileImageOptions = {
  /**
   * Resize dimensions
   */
  resize?: { width: number; height?: number };

  /**
   * Output quality (1-100)
   */
  quality?: number;

  /**
   * Output format
   */
  format?: ImageFormat;

  /**
   * Rotation angle in degrees
   */
  rotate?: number;

  /**
   * Blur sigma value
   */
  blur?: number;

  /**
   * Convert to grayscale
   */
  grayscale?: boolean;
};
