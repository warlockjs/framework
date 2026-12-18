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
 * Change tracking for config, so a module that derives a value from config
 * can keep it until the config changes instead of walking a dot path on
 * every request.
 *
 * `@mongez/config` has no change event, so its three documented mutators
 * (`set`, `unset`, `remove`) are wrapped, and every call through them bumps a
 * counter. The wrap is checked on every read of the version and re-applied
 * when something replaced a mutator (a spec's `vi.spyOn(config, "set")` that
 * was later restored), and the re-wrap itself counts as a change. Replacing
 * the store's `data` object, or a getter (`config.get`, or `key`/`get` on the
 * typed accessor above, as a spec's spy does), counts as a change too.
 *
 * The counter and the marker live on `globalThis` under `Symbol.for` keys, so
 * two copies of this module in one process (a dev module graph, a spec's
 * `vi.resetModules()`) share one counter and never wrap each other's
 * wrappers in a loop.
 *
 * Writing into the object `list()` returns is not a documented way to change
 * config (`@mongez/config` says so) and is not seen.
 */
const CONFIG_VERSION_SLOT = Symbol.for("warlock.core.configVersion");
const WRAPPED_MUTATOR = Symbol.for("warlock.core.configMutator");
const MUTATOR_NAMES = ["set", "unset", "remove"] as const;

type ConfigVersionState = { version: number };

const versionState: ConfigVersionState = ((globalThis as Record<symbol, unknown>)[
  CONFIG_VERSION_SLOT
] ??= { version: 0 }) as ConfigVersionState;

type ConfigStore = Record<string, unknown> & { data?: unknown };

const store = baseConfig as unknown as ConfigStore;

let observedGet: unknown;
let observedKey: unknown;
let observedAccessorGet: unknown;
let observedData: unknown;

function isWrapped(mutator: unknown): boolean {
  return (
    typeof mutator === "function" &&
    (mutator as unknown as Record<symbol, unknown>)[WRAPPED_MUTATOR] === true
  );
}

/** Wrap every mutator that is not wrapped yet; a mutator that is already wrapped is left alone. */
function wrapMutators(): void {
  for (const name of MUTATOR_NAMES) {
    const original = store[name];

    if (typeof original !== "function" || isWrapped(original)) continue;

    const wrapped = function (this: unknown, ...args: unknown[]) {
      versionState.version++;

      return (original as (...rest: unknown[]) => unknown).apply(this, args);
    };

    (wrapped as unknown as Record<symbol, unknown>)[WRAPPED_MUTATOR] = true;
    store[name] = wrapped;
  }

  versionState.version++;
}

/**
 * A number that changes whenever the configuration may have changed. A few
 * identity compares: cheap enough to call on every request.
 */
export function getConfigVersion(): number {
  if (!isWrapped(store.set) || !isWrapped(store.unset) || !isWrapped(store.remove)) {
    wrapMutators();
  }

  if (
    store.get !== observedGet ||
    store.data !== observedData ||
    config.key !== observedKey ||
    config.get !== observedAccessorGet
  ) {
    observedGet = store.get;
    observedData = store.data;
    observedKey = config.key;
    observedAccessorGet = config.get;
    versionState.version++;
  }

  return versionState.version;
}

/**
 * Make every module that caches config re-read it on its next use. For a
 * change made outside `set`/`unset`/`remove` (writing into `list()`).
 */
export function invalidateConfigReads(): void {
  versionState.version++;
}
