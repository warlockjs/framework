/**
 * The `web.prefetch` config key: the four numbers behind hover prefetch.
 *
 * The values are applied in the browser, so the server resolves them once per
 * process (`server/client-runtime-config.ts`) and embeds only the fields that
 * differ from these defaults in the document (`client/runtime-config.ts`). A
 * page rendered without that data, a test, or a browser that fails to read it
 * all use the defaults.
 *
 * Browser-safe: no imports from the server or from `@warlock.js/core`.
 */

/** Default for {@link WebPrefetchConfig.cacheLimit}: how many prefetched pages are held at once. */
export const DEFAULT_PREFETCH_CACHE_LIMIT = 10;

/** Default for {@link WebPrefetchConfig.ttl}, in milliseconds. */
export const DEFAULT_PREFETCH_TTL_MS = 30_000;

/** Default for {@link WebPrefetchConfig.hoverDelay}, in milliseconds. */
export const DEFAULT_PREFETCH_HOVER_DELAY_MS = 65;

/** Default for {@link WebPrefetchConfig.maxInFlight}: speculative requests open at once. */
export const DEFAULT_PREFETCH_MAX_IN_FLIGHT = 2;

/**
 * `web.prefetch`: how `<Link>` hover prefetch behaves in the browser. Every
 * field is optional and falls back to its default.
 */
export type WebPrefetchConfig = {
  /**
   * How many prefetched pages are held at once; the oldest is dropped past it.
   * A positive integer. Default `10`.
   */
  cacheLimit?: number;

  /**
   * How long a prefetched page may be served, in milliseconds. A safety bound
   * against stale data, not a speed knob. A positive integer. Default `30000`.
   */
  ttl?: number;

  /**
   * How long the pointer must rest on a link before its prefetch starts, in
   * milliseconds. `0` starts at once. A non-negative integer. Default `65`.
   */
  hoverDelay?: number;

  /**
   * How many speculative requests may be open at the same time; the rest wait
   * in a queue. A positive integer. Default `2`.
   */
  maxInFlight?: number;
};

/** {@link WebPrefetchConfig} with every field filled in. */
export type ResolvedPrefetchConfig = Required<WebPrefetchConfig>;

/** The defaults, as one object. */
export const DEFAULT_PREFETCH_CONFIG: ResolvedPrefetchConfig = Object.freeze({
  cacheLimit: DEFAULT_PREFETCH_CACHE_LIMIT,
  ttl: DEFAULT_PREFETCH_TTL_MS,
  hoverDelay: DEFAULT_PREFETCH_HOVER_DELAY_MS,
  maxInFlight: DEFAULT_PREFETCH_MAX_IN_FLIGHT,
});

const FIELDS = ["cacheLimit", "ttl", "hoverDelay", "maxInFlight"] as const;

/** Smallest accepted value of each field. */
const MINIMUM: Record<(typeof FIELDS)[number], number> = {
  cacheLimit: 1,
  ttl: 1,
  hoverDelay: 0,
  maxInFlight: 1,
};

/**
 * Validate a `web.prefetch` value and fill the defaults in.
 *
 * @throws TypeError naming `web.prefetch.<field>` and the value received.
 */
export function resolvePrefetchConfig(value: unknown): ResolvedPrefetchConfig {
  if (value === undefined || value === null) return DEFAULT_PREFETCH_CONFIG;

  if (typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(
      "Invalid web.prefetch: expected an object like { cacheLimit?, ttl?, hoverDelay?, " +
        `maxInFlight? }. Received ${Array.isArray(value) ? "array" : typeof value}.`,
    );
  }

  const given = value as Record<string, unknown>;
  const resolved: ResolvedPrefetchConfig = { ...DEFAULT_PREFETCH_CONFIG };

  for (const field of FIELDS) {
    const entry = given[field];

    if (entry === undefined) continue;

    if (typeof entry !== "number" || !Number.isInteger(entry) || entry < MINIMUM[field]) {
      throw new TypeError(
        `Invalid web.prefetch.${field}: expected an integer of ${MINIMUM[field]} or more` +
          `${field === "ttl" || field === "hoverDelay" ? " (milliseconds)" : ""}. ` +
          `Received ${JSON.stringify(entry) ?? String(entry)}.`,
      );
    }

    resolved[field] = entry;
  }

  return resolved;
}

/** The config the prefetch cache runs on; replaced by {@link applyPrefetchConfig}. */
let active: ResolvedPrefetchConfig = DEFAULT_PREFETCH_CONFIG;

/** The prefetch settings in effect. */
export function getPrefetchConfig(): ResolvedPrefetchConfig {
  return active;
}

/**
 * Put a resolved config into effect. Called once at hydration with what the
 * document carried; `undefined` restores the defaults.
 */
export function applyPrefetchConfig(config: ResolvedPrefetchConfig | undefined): void {
  active = config ?? DEFAULT_PREFETCH_CONFIG;
}
