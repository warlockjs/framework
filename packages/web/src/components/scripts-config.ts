/** The `fetchpriority` values a `<link rel="modulepreload">` accepts. */
export type ModulePreloadPriority = "auto" | "high" | "low";

/**
 * `web.scripts`: how the document's script tags are emitted.
 */
export type WebScriptsConfig = {
  /**
   * `fetchpriority` written on the hydration entry's `<link rel="modulepreload">`
   * tags that `<Head />` renders (the entry, its static imports and the route's
   * modules). `"high"` or `"low"` hints the browser's scheduler, `"auto"` writes
   * the default explicitly. A `<Head preloadPriority>` prop overrides it for one
   * page.
   *
   * @default undefined (no attribute, the browser's own priority)
   */
  preloadPriority?: ModulePreloadPriority;
};

const PRIORITIES: readonly string[] = ["auto", "high", "low"];

/**
 * Checks a `preloadPriority` value (config key `web.scripts.preloadPriority` or
 * the `<Head preloadPriority>` prop). `source` names where it came from.
 */
export function assertModulePreloadPriority(
  value: unknown,
  source: string,
): ModulePreloadPriority | undefined {
  if (value === undefined) return undefined;

  if (typeof value !== "string" || !PRIORITIES.includes(value)) {
    throw new TypeError(
      `${source} must be "auto", "high" or "low"; received ${JSON.stringify(value)}.`,
    );
  }

  return value as ModulePreloadPriority;
}

let resolvedFor: unknown;
let resolved: ModulePreloadPriority | undefined;

/**
 * Reads `web.scripts.preloadPriority`, validated once per configuration object
 * (not on every request). `undefined` when unset: no attribute is rendered.
 */
export function resolveScriptsPreloadPriority(
  config: WebScriptsConfig | null | undefined,
): ModulePreloadPriority | undefined {
  // An unset key reads as `null` or `undefined` depending on the config store.
  if (config === undefined || config === null) return undefined;
  if (config === resolvedFor) return resolved;

  resolved = assertModulePreloadPriority(config.preloadPriority, "web.scripts.preloadPriority");
  resolvedFor = config;

  return resolved;
}
