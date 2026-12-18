import { config } from "@warlock.js/core";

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
 * Read once per process (the first call), like the other per-request
 * settings: a request never re-reads config for a value that is fixed at boot.
 * Specs that change `auth.cookie.name` call {@link resetAuthCookieNameForTests}.
 */
let resolvedAuthCookieName: string | undefined;

export function resolveAuthCookieName(): string {
  return (resolvedAuthCookieName ??= config.key("auth.cookie.name", "access_token"));
}

/** Test-only: forget the cached `auth.cookie.name`. */
export function resetAuthCookieNameForTests(): void {
  resolvedAuthCookieName = undefined;
}
