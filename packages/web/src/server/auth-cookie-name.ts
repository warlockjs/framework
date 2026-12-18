import { config, getConfigVersion } from "@warlock.js/core";

/**
 * Resolves the auth cookie name the server-side page cache's HIT bypass check
 * (`page-cache-eligibility.ts`'s `looksAuthenticated`) treats as a
 * credential — `auth.cookie.name`, default `"access_token"`.
 *
 * `web` cannot depend on `@warlock.js/auth` (it is not on `web`'s dependency
 * graph at all), but a request carrying that cookie must still be recognized
 * as "looks authenticated" before any loader runs. This reads the SAME
 * config key `@warlock.js/auth`'s own `authConfig.cookie.name()`
 * (`auth/src/services/auth-config.ts`) reads, by convention rather than by
 * import — the two packages agree on the key name, not on any shared code.
 *
 * Read once and kept until config changes (`getConfigVersion()` from core):
 * a request never re-walks the dot path, and a config write (a spec, a dev
 * config reload) is still seen on the next call.
 */
let resolvedAuthCookieName: string | undefined;
let resolvedAtVersion = -1;

export function resolveAuthCookieName(): string {
  const version = getConfigVersion();

  if (resolvedAuthCookieName === undefined || version !== resolvedAtVersion) {
    resolvedAuthCookieName = config.key("auth.cookie.name", "access_token");
    resolvedAtVersion = version;
  }

  return resolvedAuthCookieName;
}

/** Test-only: forget the cached `auth.cookie.name`. */
export function resetAuthCookieNameForTests(): void {
  resolvedAuthCookieName = undefined;
}
