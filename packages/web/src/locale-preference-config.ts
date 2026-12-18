/**
 * The `web.localePreference` config key: how long the browser keeps the
 * language the visitor picked with `changeLocaleCode()`.
 *
 * Applied in the browser when it writes the preference cookie, so the server
 * resolves it once per process and embeds it only when it differs from the
 * default (`server/client-runtime-config.ts`, `client/runtime-config.ts`).
 *
 * Browser-safe: no imports from the server or from `@warlock.js/core`.
 */

/** Default for {@link WebLocalePreferenceConfig.maxAge}: one year, in seconds. */
export const DEFAULT_LOCALE_PREFERENCE_MAX_AGE_SECONDS = 31_536_000;

/** `web.localePreference`: the locale preference cookie. */
export type WebLocalePreferenceConfig = {
  /**
   * How long the preference cookie lives, in seconds (its `Max-Age`). A
   * positive integer. Default `31536000` (one year).
   */
  maxAge?: number;
};

/** {@link WebLocalePreferenceConfig} with every field filled in. */
export type ResolvedLocalePreferenceConfig = Required<WebLocalePreferenceConfig>;

/** The defaults, as one object. */
export const DEFAULT_LOCALE_PREFERENCE_CONFIG: ResolvedLocalePreferenceConfig = Object.freeze({
  maxAge: DEFAULT_LOCALE_PREFERENCE_MAX_AGE_SECONDS,
});

/**
 * Validate a `web.localePreference` value and fill the defaults in.
 *
 * @throws TypeError naming `web.localePreference.maxAge` and the value received.
 */
export function resolveLocalePreferenceConfig(value: unknown): ResolvedLocalePreferenceConfig {
  if (value === undefined || value === null) return DEFAULT_LOCALE_PREFERENCE_CONFIG;

  if (typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(
      "Invalid web.localePreference: expected an object like { maxAge?: number }. " +
        `Received ${Array.isArray(value) ? "array" : typeof value}.`,
    );
  }

  const { maxAge } = value as WebLocalePreferenceConfig;

  if (maxAge === undefined) return DEFAULT_LOCALE_PREFERENCE_CONFIG;

  if (typeof maxAge !== "number" || !Number.isInteger(maxAge) || maxAge < 1) {
    throw new TypeError(
      "Invalid web.localePreference.maxAge: expected an integer number of seconds (1 or more). " +
        `Received ${JSON.stringify(maxAge) ?? String(maxAge)}.`,
    );
  }

  return { maxAge };
}

/** The lifetime the cookie is written with; replaced by {@link applyLocalePreferenceConfig}. */
let active: ResolvedLocalePreferenceConfig = DEFAULT_LOCALE_PREFERENCE_CONFIG;

/** The locale preference settings in effect. */
export function getLocalePreferenceConfig(): ResolvedLocalePreferenceConfig {
  return active;
}

/** Put a resolved config into effect; `undefined` restores the defaults. */
export function applyLocalePreferenceConfig(
  config: ResolvedLocalePreferenceConfig | undefined,
): void {
  active = config ?? DEFAULT_LOCALE_PREFERENCE_CONFIG;
}
