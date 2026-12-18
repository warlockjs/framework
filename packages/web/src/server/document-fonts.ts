import { config } from "@warlock.js/core";
import { readFileSync } from "node:fs";
import path from "node:path";
import { FONT_MANIFEST, prepareDevFonts } from "../fonts/prepare-fonts";
import { devFontStylesheetUrl, resolveSiteFonts, siteDeclaresFonts } from "../fonts/site-fonts";
import type { FontDocument, FontManifest } from "../fonts/types";
import { consumePageManifest } from "./page-manifest";

const manifests = new Map<string, FontManifest>();
/** `<manifest file>\0<site key>` pairs already warned about, so a stale build logs once per site. */
const warnedMissingSites = new Set<string>();

function assertDocument(document: unknown): asserts document is FontDocument {
  const value = document as Partial<FontDocument> | null;
  if (
    typeof value !== "object" ||
    value === null ||
    typeof value.stylesheetUrl !== "string" ||
    !/^\/assets\/font-[a-f0-9]+\.css$/.test(value.stylesheetUrl) ||
    (value.css !== undefined && typeof value.css !== "string") ||
    !Array.isArray(value.preloads) ||
    value.preloads.some(
      (preload) =>
        !/^\/assets\/font-[a-f0-9]+\.(woff2?|ttf|otf)$/.test(preload.href) ||
        !/^font\/(woff2?|ttf|otf)$/.test(preload.type),
    )
  )
    throw new Error("Malformed web font manifest; rebuild the application");
}

function readManifest(file: string): FontManifest {
  const previous = manifests.get(file);
  if (previous) return previous;
  const manifest = JSON.parse(readFileSync(file, "utf8")) as FontManifest;
  // Checked through a copy of the reference: asserting `manifest` itself would narrow it to a bare document.
  const appWide: unknown = manifest;
  if (manifest.stylesheetUrl !== undefined) assertDocument(appWide);
  for (const document of Object.values(manifest.sites ?? {}))
    if (document !== null) assertDocument(document);
  manifests.set(file, manifest);
  return manifest;
}

/**
 * Resolve document slots after the pipeline selects a page, for either
 * representation. A site that declares its own `fonts` (`web.sites.<key>.fonts`)
 * gets that list's stylesheet and preloads; every other request gets the
 * app-wide `web.fonts`.
 */
export function documentFonts(appRoot = process.cwd(), siteKey?: string): FontDocument | undefined {
  const web = config.get("web", {});
  const fonts = resolveSiteFonts(web.fonts, web.sites, siteKey);
  if (!fonts?.length) return undefined;
  const clientDir = consumePageManifest()?.clientDir;
  if (clientDir !== undefined) {
    const file = path.resolve(appRoot, clientDir, FONT_MANIFEST);
    const manifest = readManifest(file);
    if (siteDeclaresFonts(web.sites, siteKey)) {
      const document = manifest.sites?.[siteKey!];
      if (document) return document;
      // A build made before the site declared `fonts` (or before 5.76.0) has no
      // entry for it: serve the app-wide fonts rather than fail the page.
      const warned = `${file}\0${siteKey}`;
      if (!warnedMissingSites.has(warned)) {
        warnedMissingSites.add(warned);
        console.warn(
          `[warlock:web] Site ${JSON.stringify(siteKey)} declares its own fonts, but the font manifest (${file}) has no entry for it: serving the app-wide web.fonts instead. Rebuild the application with warlock build.`,
        );
      }
      if (manifest.stylesheetUrl === undefined) return undefined;
    }
    assertDocument(manifest);
    return manifest;
  }
  const prepared = prepareDevFonts(appRoot, fonts);
  return { ...prepared.document, stylesheetUrl: devFontStylesheetUrl(fonts, web.fonts) };
}
