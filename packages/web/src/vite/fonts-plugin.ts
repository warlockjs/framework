import type { Plugin } from "vite";
import { DEV_FONT_CSS, FONT_MANIFEST, prepareDevFonts } from "../fonts/prepare-fonts";
import {
  DEV_SITE_FONT_CSS_PREFIX,
  devFontStylesheetUrl,
  distinctFontLists,
  prepareFontManifest,
} from "../fonts/site-fonts";
import type { WebFont } from "../fonts/types";
import type { SitesConfig } from "../sites/site-config.types";

/**
 * Emits declared files through Vite, independently of JS imports and asset
 * inlining. `fonts` is `web.fonts`; `sites` adds each site's own `fonts`, which
 * are prepared once per distinct list.
 */
export function webFontsPlugin(options: {
  appRoot: string;
  fonts?: readonly WebFont[];
  sites?: SitesConfig;
}): Plugin {
  return {
    name: "warlock:fonts",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.method !== "GET" && request.method !== "HEAD") return next();
        const url = request.url?.split("?")[0];
        if (
          url !== DEV_FONT_CSS &&
          !url?.startsWith(DEV_SITE_FONT_CSS_PREFIX) &&
          !url?.startsWith("/assets/font-")
        )
          return next();
        try {
          const isCss = url === DEV_FONT_CSS || url.startsWith(DEV_SITE_FONT_CSS_PREFIX);
          let source: Buffer | string | undefined;
          for (const list of distinctFontLists(options.fonts, options.sites)) {
            const prepared = prepareDevFonts(options.appRoot, list.fonts);
            source = isCss
              ? devFontStylesheetUrl(list.fonts, options.fonts) === url
                ? prepared.css
                : undefined
              : prepared.assets.get(url.slice(1));
            if (source !== undefined) break;
          }
          if (source === undefined) return next();
          response.setHeader(
            "Content-Type",
            url === DEV_FONT_CSS || url.endsWith(".css")
              ? "text/css; charset=utf-8"
              : `font/${url.split(".").pop()}`,
          );
          response.setHeader("Cache-Control", "no-cache");
          response.end(request.method === "HEAD" ? undefined : source);
        } catch (error) {
          next(error);
        }
      });
    },
    generateBundle() {
      const prepared = prepareFontManifest(options.appRoot, options.fonts, options.sites);
      for (const [fileName, source] of prepared.assets)
        this.emitFile({ type: "asset", fileName, source });
      this.emitFile({
        type: "asset",
        fileName: FONT_MANIFEST,
        source: JSON.stringify(prepared.manifest),
      });
    },
  };
}
