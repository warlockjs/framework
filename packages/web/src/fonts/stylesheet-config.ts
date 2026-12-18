import type { WebFontStylesheetConfig } from "./types";

/**
 * Largest generated `@font-face` stylesheet, in bytes, still written into the
 * document as an inline `<style>`. About a dozen faces with their metric-matched
 * fallbacks fit; a family-heavy set keeps the cacheable file.
 */
export const DEFAULT_FONT_STYLESHEET_INLINE_MAX_BYTES = 4096;

let resolvedFor: unknown;
let resolved = DEFAULT_FONT_STYLESHEET_INLINE_MAX_BYTES;

/**
 * Reads `web.fontStylesheet.inlineMaxBytes`, validated once per configuration
 * object (the value is not re-checked on every request).
 */
export function resolveFontStylesheetInlineMaxBytes(
  config: WebFontStylesheetConfig | undefined,
): number {
  if (config === resolvedFor && resolvedFor !== undefined) return resolved;

  const value = config?.inlineMaxBytes ?? DEFAULT_FONT_STYLESHEET_INLINE_MAX_BYTES;

  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new TypeError(
      `web.fontStylesheet.inlineMaxBytes must be a non-negative integer (bytes, 0 never inlines); received ${JSON.stringify(value)}.`,
    );
  }

  resolvedFor = config;
  resolved = value;

  return value;
}

/**
 * The stylesheet as an inline `<style>` body, or `undefined` when it is empty,
 * larger than `inlineMaxBytes` or inlining is off. A `<` becomes the CSS escape
 * `\3c `, which every place it can appear (a quoted family name) reads back as
 * `<`, so a name can never close the element.
 */
export function inlineFontStylesheet(
  css: string | undefined,
  config: WebFontStylesheetConfig | undefined,
): string | undefined {
  if (!css) return undefined;

  const limit = resolveFontStylesheetInlineMaxBytes(config);

  // A string has at least one byte per UTF-16 unit, so a longer one never fits,
  // and one of at most a third of the limit always does: no encoding needed.
  if (css.length > limit) return undefined;
  if (css.length * 3 > limit && Buffer.byteLength(css, "utf8") > limit) return undefined;

  return css.includes("<") ? css.replace(/</g, "\\3c ") : css;
}

/** The part of `http.csp` that decides whether an inline `<style>` may run. */
export type InlineStyleCspConfig = {
  enabled?: boolean;
  directives?: Record<string, string[]>;
};

/**
 * Whether the app's `http.csp` lets an inline `<style>` element apply. The
 * framework adds the request nonce to `script-src` only, so with a policy on
 * (enforced or report-only) a `<style>` applies only when the directive that
 * governs style elements (`style-src-elem`, else `style-src`, else the
 * default `'self'`) allows `'unsafe-inline'` and lists no nonce or hash, which
 * would switch `'unsafe-inline'` off.
 */
export function cspAllowsInlineStyle(csp: InlineStyleCspConfig | undefined): boolean {
  if (!csp?.enabled) return true;

  const sources = csp.directives?.["style-src-elem"] ?? csp.directives?.["style-src"] ?? [];

  return (
    sources.includes("'unsafe-inline'") &&
    !sources.some((source) => /^'(?:nonce-|sha256-|sha384-|sha512-)/.test(source))
  );
}
