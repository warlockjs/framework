/**
 * The config values the browser applies, and how they travel.
 *
 * Prefetch timing and the locale preference lifetime are used in the browser,
 * but their config keys live in the app's server config. The server resolves
 * them once per process and `<Scripts/>` embeds the result in its own
 * `<script id="__WARLOCK_CLIENT_CONFIG__">`, next to the payload the server
 * already sends. Only the fields that differ from the defaults are sent, and
 * nothing at all when none does, so an app that configures nothing ships no
 * extra bytes.
 *
 * Browser-safe: no imports from the server or from `@warlock.js/core`.
 */
import {
  applyLocalePreferenceConfig,
  DEFAULT_LOCALE_PREFERENCE_CONFIG,
  resolveLocalePreferenceConfig,
  type ResolvedLocalePreferenceConfig,
} from "../locale-preference-config";
import {
  applyPrefetchConfig,
  DEFAULT_PREFETCH_CONFIG,
  resolvePrefetchConfig,
  type ResolvedPrefetchConfig,
} from "./navigation/prefetch-config";

/** Id of the script element that carries {@link ClientRuntimeConfig}. */
export const CLIENT_CONFIG_SCRIPT_ID = "__WARLOCK_CLIENT_CONFIG__";

/** What the server embeds: only the fields that differ from the defaults. */
export type ClientRuntimeConfig = {
  prefetch?: Partial<ResolvedPrefetchConfig>;
  localePreference?: Partial<ResolvedLocalePreferenceConfig>;
};

/**
 * The embeddable form of two resolved configs: the changed fields only, or
 * `undefined` when everything is at its default.
 */
export function buildClientRuntimeConfig(
  prefetch: ResolvedPrefetchConfig,
  localePreference: ResolvedLocalePreferenceConfig,
): ClientRuntimeConfig | undefined {
  const prefetchDiff: Partial<ResolvedPrefetchConfig> = {};

  for (const field of Object.keys(DEFAULT_PREFETCH_CONFIG) as (keyof ResolvedPrefetchConfig)[]) {
    if (prefetch[field] !== DEFAULT_PREFETCH_CONFIG[field]) prefetchDiff[field] = prefetch[field];
  }

  const hasPrefetch = Object.keys(prefetchDiff).length > 0;
  const hasLocalePreference = localePreference.maxAge !== DEFAULT_LOCALE_PREFERENCE_CONFIG.maxAge;

  if (!hasPrefetch && !hasLocalePreference) return undefined;

  return {
    ...(hasPrefetch ? { prefetch: prefetchDiff } : {}),
    ...(hasLocalePreference ? { localePreference: { maxAge: localePreference.maxAge } } : {}),
  };
}

/**
 * Read the embedded config text and put it into effect. A missing, malformed
 * or invalid value leaves the defaults in place: the browser never fails a page
 * over a tuning value.
 */
export function applyClientRuntimeConfig(value: unknown): void {
  const given = typeof value === "object" && value !== null ? (value as ClientRuntimeConfig) : {};

  try {
    applyPrefetchConfig(resolvePrefetchConfig(given.prefetch));
  } catch {
    applyPrefetchConfig(undefined);
  }

  try {
    applyLocalePreferenceConfig(resolveLocalePreferenceConfig(given.localePreference));
  } catch {
    applyLocalePreferenceConfig(undefined);
  }
}

/** The embedded config as the document carries it, or `undefined` when there is none. */
export function readClientConfigScript(
  documentNode: Document = document,
): ClientRuntimeConfig | undefined {
  const node = documentNode.getElementById(CLIENT_CONFIG_SCRIPT_ID);

  if (node === null) return undefined;

  try {
    const parsed: unknown = JSON.parse(node.textContent ?? "");

    return typeof parsed === "object" && parsed !== null
      ? (parsed as ClientRuntimeConfig)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads the document's client config script, if any, and applies it. Runs once
 * before hydration; a document without the script uses the defaults.
 */
export function readDocumentClientConfig(
  documentNode: Document = document,
): ClientRuntimeConfig | undefined {
  const config = readClientConfigScript(documentNode);

  applyClientRuntimeConfig(config);

  return config;
}
