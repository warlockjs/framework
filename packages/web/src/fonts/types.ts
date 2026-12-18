/** Recorded local faces (Windows, macOS, iOS, Android and Linux), including regular, italic, bold and bold italic metrics. */
export type SystemFont =
  | "Arial"
  | "Helvetica"
  | "Times New Roman"
  | "Segoe UI"
  | "Roboto"
  | "Liberation Sans";

export type WebFontFace = {
  /** App-root-relative file, including `src/` or `public/`. */
  path: string;
  weight?: number | `${number} ${number}`;
  style?: "normal" | "italic" | "oblique";
  /**
   * The width this file covers, written as the `font-stretch` descriptor
   * spells it: one percentage (`"125%"`) or a range (`"75% 125%"`). Each value
   * is a number above `0` and at most `1000`, and a range lists the narrower
   * width first. Omitted: no `font-stretch` descriptor is written (the
   * browser's default, `100%`).
   *
   * The generated fallback face carries the same descriptor, and its
   * `size-adjust` and line metrics are measured at this width when the file is
   * a variable font with a `wdth` axis: a single value is measured as declared,
   * a range at `100%` held inside the range (the width a page that does not
   * set `font-stretch` asks for), and either one is held inside the axis's own
   * minimum and maximum. A static file has one width, so the descriptor never
   * changes its metrics.
   */
  stretch?: string;
  preload?: boolean;
  /** Enables development diagnostics for a critical face. */
  aboveFold?: boolean;
  unicodeRange?: string;
  /** Optional equivalent TTF/OTF for containers whose metrics cannot be decoded. */
  metricsPath?: string;
};

export type WebFont = {
  family: string;
  files: readonly WebFontFace[];
  display?: "auto" | "block" | "swap" | "fallback" | "optional";
  fallback?: SystemFont | readonly SystemFont[];
  /** Custom property, e.g. `--font-display`. */
  variable: `--${string}`;
};

export type FontPreload = { href: string; type: string };
export type FontDocument = {
  stylesheetUrl: string;
  preloads: readonly FontPreload[];
  /**
   * The generated `@font-face` rules, the same text the file at
   * {@link stylesheetUrl} holds. The server writes them into the document as a
   * `<style>` instead of linking the file when they fit
   * `web.fontStylesheet.inlineMaxBytes`.
   */
  css?: string;
};

/**
 * The production font manifest (`.vite/warlock-fonts.json`). The top-level
 * fields are the app-wide document (`web.fonts`), absent when `web.fonts` is
 * empty. `sites` holds one document per site that declares its own `fonts`,
 * keyed by site key; `null` is a site declared with `fonts: []`.
 */
export type FontManifest = Partial<FontDocument> & {
  sites?: Readonly<Record<string, FontDocument | null>>;
};

/**
 * `web.fontStylesheet`: how the generated `@font-face` stylesheet reaches the
 * document.
 */
export type WebFontStylesheetConfig = {
  /**
   * Largest generated `@font-face` stylesheet, in bytes (UTF-8), that is written
   * into the document as an inline `<style>` (carrying the request's CSP nonce)
   * instead of a render-blocking `<link rel="stylesheet">` to the hashed file.
   * A larger set keeps the linked file. `0` never inlines. Must be a
   * non-negative integer.
   *
   * @default 4096 (`DEFAULT_FONT_STYLESHEET_INLINE_MAX_BYTES`)
   */
  inlineMaxBytes?: number;
};
