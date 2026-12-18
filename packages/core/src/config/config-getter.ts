import baseConfig from "@mongez/config";
import type { ConfigKey, ConfigRegistry } from "./types";

/**
 * Config accessor interface with typed overloads
 */
interface ConfigAccessor {
  /**
   * Get a config value by dot-notation key path.
   */
  key<T = any>(key: ConfigKey | (string & {}), defaultValue?: T): T;

  /**
   * Get an entire config group by name with type inference.
   * Returns the typed config object for known config names.
   */
  get<K extends keyof ConfigRegistry>(name: K, defaultValue?: ConfigRegistry[K]): ConfigRegistry[K];

  /**
   * Get an entire config group by name (dynamic string).
   */
  get<T = any>(name: string, defaultValue?: T): T;
}

/**
 * Config accessor with typed autocomplete and return type inference.
 *
 * @example
 * ```typescript
 * // Get entire config group - returns the actual config type
 * const db = config.get("database"); // → DatabaseConfigurations
 *
 * // Get specific key with dot notation
 * const host = config.key("database.host");
 * const port = config.key<number>("database.port", 27017);
 * ```
 */
export const config: ConfigAccessor = {
  key(key: ConfigKey | (string & {}), defaultValue?: any): any {
    return baseConfig.get(key, defaultValue);
  },

  get(name: string, defaultValue?: any): any {
    return baseConfig.get(name, defaultValue);
  },
};

/**
 * Counts every write to the configuration store, so a module that derives a
 * value from config can keep it until the config changes instead of walking a
 * dot path on every request.
 *
 * `@mongez/config` has no change event, so the three documented mutators
 * (`set`, `unset`, `remove`) are wrapped once, on first use. A swapped `get`
 * (a spec's `vi.spyOn(config, "get")`) counts as a change too. Writing
 * through `list()` is not a documented way to change config and is not seen.
 */
let configVersion = 0;
let observedGet: unknown;
let mutatorsWrapped = false;

function wrapMutators(): void {
  mutatorsWrapped = true;

  const store = baseConfig as unknown as Record<string, unknown>;

  for (const name of ["set", "unset", "remove"]) {
    const original = store[name];

    if (typeof original !== "function") continue;

    store[name] = function (this: unknown, ...args: unknown[]) {
      configVersion++;

      return (original as (...rest: unknown[]) => unknown).apply(this, args);
    };
  }
}

/**
 * A number that changes whenever the configuration may have changed. Cheap
 * enough to compare on every request.
 */
export function getConfigVersion(): number {
  if (!mutatorsWrapped) wrapMutators();

  const currentGet = (baseConfig as { get?: unknown }).get;

  if (currentGet !== observedGet) {
    observedGet = currentGet;
    configVersion++;
  }

  return configVersion;
}

/** Test-only: make every module that caches config re-read it. */
export function invalidateConfigReads(): void {
  configVersion++;
}
