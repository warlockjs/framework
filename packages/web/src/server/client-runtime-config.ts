import { config } from "@warlock.js/core";
import { buildClientRuntimeConfig, type ClientRuntimeConfig } from "../client/runtime-config";
import { resolvePrefetchConfig } from "../client/navigation/prefetch-config";
import { resolveLocalePreferenceConfig } from "../locale-preference-config";

let resolved: { value: ClientRuntimeConfig | undefined } | undefined;

/**
 * The browser-applied config values for every document this process renders:
 * `web.prefetch` and `web.localePreference`, validated on first use and cached
 * for the life of the process (the config does not change under a running
 * server). `undefined` when both are at their defaults, so such pages embed
 * nothing.
 *
 * @throws TypeError naming the invalid key; nothing is cached on failure, so
 * every render keeps failing loudly until the config is fixed.
 */
export function resolveClientRuntimeConfig(): ClientRuntimeConfig | undefined {
  if (resolved !== undefined) return resolved.value;

  const web = config.get("web", {}) as {
    prefetch?: unknown;
    localePreference?: unknown;
  };

  resolved = {
    value: buildClientRuntimeConfig(
      resolvePrefetchConfig(web.prefetch),
      resolveLocalePreferenceConfig(web.localePreference),
    ),
  };

  return resolved.value;
}

/** Forget the cached value; for tests and config reloads. */
export function resetClientRuntimeConfig(): void {
  resolved = undefined;
}
