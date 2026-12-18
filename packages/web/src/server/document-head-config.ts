/**
 * The document-level config keys `renderPage` applies to every page:
 * `web.fontStylesheet` (inline the generated `@font-face` CSS) and
 * `web.scripts` (the hydration `modulepreload` priority).
 *
 * With `http.csp` on and a `style-src` that does not allow inline styles,
 * the font stylesheet is never inlined (an inline `<style>` would be blocked).
 *
 * Validated and read once per process, the first time a page renders; a
 * running server never re-reads them. An invalid value throws a `TypeError`
 * naming the key, and nothing is cached on failure, so every render keeps
 * failing loudly until the config is fixed.
 */
import { config } from "@warlock.js/core";
import {
  resolveScriptsPreloadPriority,
  type ModulePreloadPriority,
} from "../components/scripts-config";
import {
  cspAllowsInlineStyle,
  resolveFontStylesheetInlineMaxBytes,
  type InlineStyleCspConfig,
} from "../fonts/stylesheet-config";
import type { WebFontStylesheetConfig } from "../fonts/types";

export type DocumentHeadConfig = {
  /** `web.fontStylesheet` as configured (validated); `inlineMaxBytes: 0` when `http.csp` blocks inline styles. */
  fontStylesheet: WebFontStylesheetConfig | undefined;
  /** `web.scripts.preloadPriority`, or `undefined` when unset (no attribute). */
  modulePreloadPriority: ModulePreloadPriority | undefined;
};

let cached: DocumentHeadConfig | undefined;

/** Read `web.fontStylesheet` and `web.scripts` once per process. */
export function readDocumentHeadConfig(): DocumentHeadConfig {
  if (cached !== undefined) return cached;

  // An unset key reads as `null`: normalise it to `undefined`.
  const fontStylesheet =
    (config.get("web.fontStylesheet") as WebFontStylesheetConfig | null | undefined) ?? undefined;

  // Validate up front so a bad value fails the first render, font set or not.
  resolveFontStylesheetInlineMaxBytes(fontStylesheet);

  // An `http.csp` policy whose style-src blocks inline styles would drop the
  // inlined @font-face rules: keep the linked file then.
  const inlineAllowed = cspAllowsInlineStyle(
    (config.get("http.csp") as InlineStyleCspConfig | null | undefined) ?? undefined,
  );

  cached = {
    fontStylesheet: inlineAllowed ? fontStylesheet : { ...fontStylesheet, inlineMaxBytes: 0 },
    modulePreloadPriority: resolveScriptsPreloadPriority(config.get("web.scripts") ?? undefined),
  };

  return cached;
}

/** Test-only: forget the cached values so the next render reads the config again. */
export function resetDocumentHeadConfigForTests(): void {
  cached = undefined;
}
