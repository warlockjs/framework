import { config } from "@warlock.js/core";
import { readFileSync } from "node:fs";
import path from "node:path";
import { FONT_MANIFEST, prepareDevFonts } from "../fonts/prepare-fonts";
import { devFontStylesheetUrl, resolveSiteFonts, siteDeclaresFonts } from "../fonts/site-fonts";
import type { FontDocument, FontManifest } from "../fonts/types";
import { consumePageManifest } from "./page-manifest";

const manifests = new Map<string, FontManifest>();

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
  if (manifest.stylesheetUrl !== undefined) assertDocument(manifest);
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
    const manifest = readManifest(path.resolve(appRoot, clientDir, FONT_MANIFEST));
    if (siteDeclaresFonts(web.sites, siteKey)) {
      const document = manifest.sites?.[siteKey!];
      if (!document) throw new Error("Malformed web font manifest; rebuild the application");
      return document;
    }
    assertDocument(manifest);
    return manifest;
  }
  const prepared = prepareDevFonts(appRoot, fonts);
  return { ...prepared.document, stylesheetUrl: devFontStylesheetUrl(fonts, web.fonts) };
}
