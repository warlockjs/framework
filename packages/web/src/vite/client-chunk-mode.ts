/**
 * How the client bundle is split into files.
 *
 * - `"split"` — the default: a `vendor-react` chunk, the hydration entry, and
 *   one lazy chunk per page plus whatever pages share.
 * - `"merged"` — the same lazy page loading, with the many small shared chunks
 *   packed together (Rolldown group `minSize` / `maxSize`), so there are far
 *   fewer files.
 * - `"single"` — one JavaScript entry and one stylesheet; dynamic imports are
 *   inlined. For a desktop or offline app that serves from local disk.
 */
export type ClientChunkMode = "split" | "merged" | "single";

export const CLIENT_CHUNK_MODES: readonly ClientChunkMode[] = ["split", "merged", "single"];

/** Smallest a merged shared chunk grows to before a new one starts, in bytes. */
export const MERGED_CHUNK_MIN_SIZE = 20 * 1024;

/** Largest a merged shared chunk grows to, in bytes. */
export const MERGED_CHUNK_MAX_SIZE = 300 * 1024;

/** A module must be shared by at least this many chunks to be packed into a merged chunk. */
export const MERGED_CHUNK_MIN_SHARE_COUNT = 2;

/** What the build knows about a page when it asks for its class. */
export type MergedChunkPage = {
  /** Route name, such as `"account.profile"`. */
  name: string;
  /** Route path, such as `"/account/profile"`. */
  path: string;
  /** Page file relative to the application root, with forward slashes. */
  file: string;
  /**
   * `"user"` when the page, one of its layouts or the root lists `requireUser(...)`
   * in a literal `config.middleware` array. Middleware added any other way is not seen.
   */
  guard?: "user";
  /** Site key in a multi-site app. */
  site?: string;
};

/** Tuning of the `"merged"` shared-chunk group. The size and count fields default to their `MERGED_CHUNK_*` constant. */
export type MergedChunkOptions = {
  mode: "merged";
  /** Smallest a merged chunk grows to before a new one starts, in bytes. */
  minSize?: number;
  /** Largest a merged chunk grows to, in bytes. Lower it to keep rarely used modules out of big shared chunks. */
  maxSize?: number;
  /** Fewest chunks that must import a module before it is packed into a merged chunk. */
  minShareCount?: number;
  /**
   * The class of a page, such as `"public"` or `"member"`. When set, a shared
   * module is packed only with modules the same classes use, so a public page
   * never downloads a merged module that only member pages need. Called once per
   * page at build time. Unset: all pages share one merged group.
   */
  pageClass?: (page: MergedChunkPage) => string;
};

/** The `build.chunks` option: a mode name, or the object form that tunes `"merged"`. */
export type ClientChunksOption = ClientChunkMode | MergedChunkOptions;

export type ResolvedClientChunks = {
  mode: ClientChunkMode;
  merged: {
    minSize: number;
    maxSize: number;
    minShareCount: number;
    pageClass?: (page: MergedChunkPage) => string;
  };
};

const invalid = (value: unknown, detail?: string) =>
  new TypeError(
    `Invalid web build option chunks: ${JSON.stringify(value)}. Use "split", "merged", "single" or { mode: "merged", minSize?, maxSize?, minShareCount?, pageClass? }${detail ? `: ${detail}` : ""}.`,
  );

function positive(value: unknown, name: string, whole: boolean, fallback: number): number {
  if (value === undefined) return fallback;

  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value <= 0 ||
    (whole && !Number.isInteger(value))
  ) {
    throw invalid(value, `${name} must be a positive ${whole ? "integer" : "number"}`);
  }

  return value;
}

/** Validate a configured `chunks` value and fill the merged defaults; `undefined` means `"split"`. */
export function resolveClientChunks(value: unknown): ResolvedClientChunks {
  const defaults = {
    minSize: MERGED_CHUNK_MIN_SIZE,
    maxSize: MERGED_CHUNK_MAX_SIZE,
    minShareCount: MERGED_CHUNK_MIN_SHARE_COUNT,
  };

  if (value === undefined) return { mode: "split", merged: defaults };

  if (typeof value === "string" && (CLIENT_CHUNK_MODES as readonly string[]).includes(value)) {
    return { mode: value as ClientChunkMode, merged: defaults };
  }

  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const input = value as Record<string, unknown>;

    if (input.mode !== "merged") throw invalid(value, 'the object form needs mode: "merged"');

    const merged = {
      minSize: positive(input.minSize, "minSize", false, defaults.minSize),
      maxSize: positive(input.maxSize, "maxSize", false, defaults.maxSize),
      minShareCount: positive(input.minShareCount, "minShareCount", true, defaults.minShareCount),
    };

    if (merged.minSize > merged.maxSize) throw invalid(value, "minSize must not exceed maxSize");

    if (input.pageClass === undefined) return { mode: "merged", merged };

    if (typeof input.pageClass !== "function") {
      throw invalid(value, "pageClass must be a function that returns the class name of a page");
    }

    return {
      mode: "merged",
      merged: { ...merged, pageClass: input.pageClass as MergedChunkOptions["pageClass"] },
    };
  }

  throw invalid(value);
}

/** Validate a configured chunk option and return its mode; `undefined` means `"split"`. */
export function resolveClientChunkMode(value: unknown): ClientChunkMode {
  return resolveClientChunks(value).mode;
}
