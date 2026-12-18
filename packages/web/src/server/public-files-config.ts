/**
 * The `web.publicFiles` config key: the `Cache-Control` lifetime of the files
 * copied from `public/`, and per-path rules that override it. Validated once
 * per process, the first time it is read.
 */
import { config } from "@warlock.js/core";
import { assertConfigObject, describeConfigValue, resolveConfigInteger } from "./config-number";

/**
 * Seconds, not milliseconds: `Router.file`'s cache time is the response's own
 * `Cache-Control: max-age` value.
 *
 * Public files are copied verbatim at build time: the URL is the developer's
 * chosen filename, not a content hash, so a rebuild can change a file's bytes
 * without changing its URL. A plain five-minute `max-age` bounds staleness
 * after a deploy without paying a revalidation round trip on every load. Give
 * files that never change under one name a longer lifetime with
 * `web.publicFiles.cache`.
 */
export const DEFAULT_PUBLIC_FILE_CACHE_MAX_AGE_SECONDS = 300;

/** One `web.publicFiles.cache` rule. */
export type PublicFileCacheRule = {
  /**
   * Glob relative to `public/`, in forward slashes: `*` (within one folder),
   * `**` (across folders), `?` and `{a,b}`. `images/**` matches every file
   * under `public/images/`; `**\/*.woff2` every `.woff2` file anywhere.
   */
  match: string;
  /** Seconds the browser may keep a matching file. */
  maxAge: number;
  /** Add `immutable` to `Cache-Control`: only for files whose URL changes when their bytes change. */
  immutable?: boolean;
};

/** `web.publicFiles`: caching of the files served from `public/` in production. */
export type WebPublicFilesConfig = {
  /** Seconds a public file may be kept when no rule matches. Defaults to 300. `0` sends no `max-age`. */
  maxAge?: number;
  /** Rules tried in order; the first whose `match` fits a file decides its `Cache-Control`. */
  cache?: readonly PublicFileCacheRule[];
};

/** A rule with its glob compiled. */
export type ResolvedPublicFileCacheRule = {
  match: string;
  matcher: RegExp;
  maxAge: number;
  immutable: boolean;
};

/** `web.publicFiles` with every default filled in. */
export type ResolvedPublicFilesConfig = {
  /** Seconds. */
  maxAge: number;
  rules: readonly ResolvedPublicFileCacheRule[];
};

/** The cache lifetime decided for one file. */
export type PublicFileCachePolicy = {
  /** Seconds. */
  maxAge: number;
  immutable: boolean;
};

/** Compile a `public/`-relative glob (`*`, `**`, `?`, `{a,b}`) to a RegExp over a POSIX path. */
function compilePublicFileGlob(glob: string): RegExp {
  let source = "";
  let braceDepth = 0;

  for (let index = 0; index < glob.length; index++) {
    const char = glob[index]!;

    if (char === "*") {
      if (glob[index + 1] === "*") {
        index++;

        if (glob[index + 1] === "/") {
          index++;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else if (char === "{") {
      braceDepth++;
      source += "(?:";
    } else if (char === "}" && braceDepth > 0) {
      braceDepth--;
      source += ")";
    } else if (char === "," && braceDepth > 0) {
      source += "|";
    } else {
      source += /[.+^$()|[\]\\{}]/.test(char) ? `\\${char}` : char;
    }
  }

  return new RegExp(`^${source}$`);
}

function resolveRule(rule: unknown, index: number): ResolvedPublicFileCacheRule {
  const key = `web.publicFiles.cache[${index}]`;

  if (typeof rule !== "object" || rule === null || Array.isArray(rule)) {
    throw new TypeError(
      `Invalid ${key}: expected an object. Received ${describeConfigValue(rule)}.`,
    );
  }

  const { match, maxAge, immutable } = rule as Partial<PublicFileCacheRule>;

  if (typeof match !== "string" || match.length === 0 || match.startsWith("/")) {
    throw new TypeError(
      `Invalid ${key}.match: expected a non-empty glob relative to public/ (no leading slash). ` +
        `Received ${describeConfigValue(match)}.`,
    );
  }

  if (maxAge === undefined) {
    throw new TypeError(
      `Invalid ${key}.maxAge: expected an integer number of seconds (0 or more). Received undefined.`,
    );
  }

  const resolvedMaxAge = resolveConfigInteger(`${key}.maxAge`, maxAge, {
    min: 0,
    unit: "seconds",
    fallback: 0,
  });

  if (immutable !== undefined && typeof immutable !== "boolean") {
    throw new TypeError(
      `Invalid ${key}.immutable: expected true or false. Received ${describeConfigValue(immutable)}.`,
    );
  }

  return {
    match,
    matcher: compilePublicFileGlob(match),
    maxAge: resolvedMaxAge,
    immutable: immutable === true,
  };
}

/**
 * Validate a `web.publicFiles` value and fill in the defaults.
 *
 * @throws TypeError naming the key (for example `web.publicFiles.cache[0].maxAge`)
 * and the value received.
 */
export function resolvePublicFilesConfig(value: unknown): ResolvedPublicFilesConfig {
  assertConfigObject("web.publicFiles", value);

  const { maxAge, cache } = (value ?? {}) as WebPublicFilesConfig;

  if (cache !== undefined && !Array.isArray(cache)) {
    throw new TypeError(
      `Invalid web.publicFiles.cache: expected an array of rules. Received ${describeConfigValue(cache)}.`,
    );
  }

  return {
    maxAge: resolveConfigInteger("web.publicFiles.maxAge", maxAge, {
      min: 0,
      unit: "seconds",
      fallback: DEFAULT_PUBLIC_FILE_CACHE_MAX_AGE_SECONDS,
    }),
    rules: (cache ?? []).map(resolveRule),
  };
}

/** The lifetime for `file` (a POSIX path relative to `public/`): the first matching rule, else the default. */
export function publicFileCachePolicy(
  resolved: ResolvedPublicFilesConfig,
  file: string,
): PublicFileCachePolicy {
  const rule = resolved.rules.find((candidate) => candidate.matcher.test(file));

  if (rule === undefined) return { maxAge: resolved.maxAge, immutable: false };

  return { maxAge: rule.maxAge, immutable: rule.immutable };
}

let cached: ResolvedPublicFilesConfig | undefined;

/** Read `web.publicFiles` once per process; later calls return the first result. */
export function readPublicFilesConfig(): ResolvedPublicFilesConfig {
  cached ??= resolvePublicFilesConfig(config.get("web", {}).publicFiles);

  return cached;
}

/** Test-only: forget the cached `web.publicFiles` so the next read parses the config again. */
export function resetPublicFilesConfigForTests(): void {
  cached = undefined;
}
