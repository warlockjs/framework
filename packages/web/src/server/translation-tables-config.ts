/**
 * The `web.translations.recentTables` config key: how many translation tables each locale keeps
 * servable, so a client that loaded a page before the table changed can still fetch the table its
 * payload names.
 *
 * ```ts
 * // src/config/web.ts
 * export default {
 *   translations: {
 *     // Tables kept per locale, newest last. A positive integer, default 8.
 *     recentTables: 8,
 *   },
 * };
 * ```
 *
 * Validated, and read once per process, the first time a table is published.
 */
import { config } from "@warlock.js/core";
import { resolveConfigInteger } from "./config-number";

/** Tables per locale that stay servable, newest last. */
export const DEFAULT_RECENT_TRANSLATION_TABLES = 8;

/** The `web.translations` config namespace. */
export type WebTranslationsConfig = {
  /** Tables kept servable per locale, newest last. A positive integer, default 8; read once per process. */
  recentTables?: number;
};

/**
 * Validate a `web.translations.recentTables` value and fall back to
 * {@link DEFAULT_RECENT_TRANSLATION_TABLES}.
 *
 * @throws TypeError naming the key and the value received.
 */
export function resolveRecentTranslationTables(value: unknown): number {
  return resolveConfigInteger("web.translations.recentTables", value, {
    min: 1,
    unit: "tables",
    fallback: DEFAULT_RECENT_TRANSLATION_TABLES,
  });
}

let cached: number | undefined;

/** Read `web.translations.recentTables` once per process; later calls return the first result. */
export function readRecentTranslationTables(): number {
  cached ??= resolveRecentTranslationTables(config.get("web", {}).translations?.recentTables);

  return cached;
}

/** Test-only: forget the cached value so the next read parses the config again. */
export function resetTranslationTablesConfigForTests(): void {
  cached = undefined;
}
