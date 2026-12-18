import { createHash } from "node:crypto";
import type { SitesConfig } from "../sites/site-config.types";
import { DEV_FONT_CSS, prepareFonts, type FontDiagnostic } from "./prepare-fonts";
import type { FontDocument, FontManifest, WebFont } from "./types";

/** Development stylesheet URL of a site's own font list: `/@warlock/fonts-<id>.css`. */
export const DEV_SITE_FONT_CSS_PREFIX = "/@warlock/fonts-";

/** One distinct font list and the stylesheet identity it is served under. */
export type FontList = { id: string; fonts: readonly WebFont[] };

/** Two sites that declare the same list (deeply equal) share one prepared stylesheet. */
function fontListKey(fonts: readonly WebFont[]): string {
  return JSON.stringify(fonts);
}

/** Short stable identity of a font list, used in development stylesheet URLs. */
export function fontListId(fonts: readonly WebFont[]): string {
  return createHash("sha256").update(fontListKey(fonts)).digest("hex").slice(0, 12);
}

/** Whether `sites[siteKey]` declares its own `fonts` (an empty list counts: it removes the fonts). */
export function siteDeclaresFonts(sites: SitesConfig | undefined, siteKey: string | undefined) {
  return (
    siteKey !== undefined &&
    sites !== undefined &&
    Object.hasOwn(sites, siteKey) &&
    sites[siteKey]!.fonts !== undefined
  );
}

/**
 * The fonts one site uses: its own `fonts` when declared (replacing `web.fonts`,
 * never merged with it), otherwise the app-wide list.
 */
export function resolveSiteFonts(
  appFonts: readonly WebFont[] | undefined,
  sites: SitesConfig | undefined,
  siteKey: string | undefined,
): readonly WebFont[] | undefined {
  return siteDeclaresFonts(sites, siteKey) ? sites![siteKey!]!.fonts : appFonts;
}

/**
 * Every distinct non-empty font list of the app, the app-wide list first.
 * Identical lists collapse to one entry.
 */
export function distinctFontLists(
  appFonts: readonly WebFont[] | undefined,
  sites: SitesConfig | undefined,
): FontList[] {
  const lists = new Map<string, FontList>();
  const add = (fonts: readonly WebFont[] | undefined) => {
    if (!fonts?.length) return;
    const key = fontListKey(fonts);
    if (!lists.has(key)) lists.set(key, { id: fontListId(fonts), fonts });
  };

  add(appFonts);
  for (const site of Object.values(sites ?? {})) add(site.fonts);

  return [...lists.values()];
}

/** The development stylesheet URL for `fonts`: the app-wide list keeps the one fixed URL. */
export function devFontStylesheetUrl(
  fonts: readonly WebFont[],
  appFonts: readonly WebFont[] | undefined,
): string {
  return appFonts?.length && fontListKey(fonts) === fontListKey(appFonts)
    ? DEV_FONT_CSS
    : `${DEV_SITE_FONT_CSS_PREFIX}${fontListId(fonts)}.css`;
}

export type PreparedFontManifest = {
  manifest: FontManifest;
  /** Every emitted file by output name; a file two lists share appears once. */
  assets: Map<string, Buffer | string>;
  diagnostics: FontDiagnostic[];
};

/**
 * The production build step: `prepareFonts()` once per distinct list, one
 * document for the app-wide list and one for each site that declares `fonts`.
 * Without any site `fonts` the manifest is exactly the app-wide document.
 */
export function prepareFontManifest(
  root: string,
  appFonts: readonly WebFont[] | undefined,
  sites: SitesConfig | undefined,
): PreparedFontManifest {
  const documents = new Map<string, FontDocument>();
  const assets = new Map<string, Buffer | string>();
  const diagnostics: FontDiagnostic[] = [];
  const documentOf = (fonts: readonly WebFont[]): FontDocument => {
    const key = fontListKey(fonts);
    const known = documents.get(key);
    if (known) return known;
    const prepared = prepareFonts(root, fonts);
    for (const [name, source] of prepared.assets) assets.set(name, source);
    diagnostics.push(...prepared.diagnostics);
    documents.set(key, prepared.document);
    return prepared.document;
  };

  const app = appFonts?.length ? documentOf(appFonts) : undefined;
  const bySite: Record<string, FontDocument | null> = {};
  for (const [key, site] of Object.entries(sites ?? {})) {
    if (site.fonts === undefined) continue;
    bySite[key] = site.fonts.length ? documentOf(site.fonts) : null;
  }

  return {
    manifest: { ...app, ...(Object.keys(bySite).length ? { sites: bySite } : {}) },
    assets,
    diagnostics,
  };
}
