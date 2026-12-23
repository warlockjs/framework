import config from "@mongez/config";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  installPageRoutesFromManifest,
  type InstallPageRoutesFromManifestOptions,
} from "./install-page-routes-from-manifest";

/**
 * Each site's install reads the whole manifest's dictionaries, so every file
 * has to be held to the languages of the site that owns it.
 */

/** Starts a build of one site per name, each serving `en` and `ar` with a dictionary in both. */
function start(sites: string[]) {
  const manifest = {
    pages: [],
    localeFiles: sites.map((site) => ({
      sourceFile: `src/web/$sites/${site}/locales.json`,
      webRoot: `src/web/$sites/${site}`,
      source: JSON.stringify({ [site]: { title: { en: "Hello", ar: "x" } } }),
    })),
    sites: Object.fromEntries(
      sites.map((site) => [
        site,
        { app: { module: {}, sourceFile: `src/web/$sites/${site}/root.tsx` } },
      ]),
    ),
  };

  return installPageRoutesFromManifest({
    router: { get: vi.fn() },
    hydrationClientModuleUrl: "/assets/entry.js",
    manifest,
    siteDispatch: {
      sites: Object.fromEntries(
        sites.map((site) => [
          site,
          { hosts: [`${site}.test`], localeRouting: { strategy: "none", locales: ["en", "ar"] } },
        ]),
      ),
      dispatch: { add: vi.fn(), setNotFound: vi.fn(), register: vi.fn() },
    },
  } as unknown as InstallPageRoutesFromManifestOptions);
}

afterEach(() => config.unset(["app"]));

describe("installPageRoutesFromManifest: site locales", () => {
  it("starts two sites that each serve fewer languages than the app", () => {
    config.set("app", { localeCode: "en", localeCodes: ["en", "ar", "de"] });

    expect(() => start(["shop", "docs"])).not.toThrow();
  });
});
