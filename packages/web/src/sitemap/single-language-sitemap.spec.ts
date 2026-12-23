/**
 * A site that serves one language has nothing to choose between: its sitemap
 * carries no `?locale=` URL and no `hreflang` alternate.
 */
import config from "@mongez/config";
import { afterEach, describe, expect, it } from "vitest";
import { publishLocaleRouting } from "../routing/locale-routing";
import { collectSitemapEntries } from "./collect-sitemap-entries";
import { resolveSitemapConfig } from "./resolve-sitemap-config";
import { collectSiteSitemapEntries, type SelectedSitemapSite } from "./site-sitemap";
import type { SitemapPageSource } from "./sitemap-page-source";

afterEach(() => {
  config.set("web", {});
  config.set("app", {});
  publishLocaleRouting({ strategy: "none", codes: [], defaultLocale: "" });
});

const pages =
  (site?: string): SitemapPageSource =>
  async () => [{ routePath: "/about", ...(site === undefined ? {} : { site }) } as never];

async function appEntries() {
  const { items } = await collectSitemapEntries({
    appRoot: process.cwd(),
    locales: resolveSitemapConfig().locales,
    pageSource: pages(),
  });

  return items.map((item) => item.entry);
}

async function siteEntries(site: string) {
  const { items } = await collectSiteSitemapEntries({
    site: { kind: "site", site, host: `${site}.test`, basePath: "" } as SelectedSitemapSite,
    pageSource: pages(site),
  });

  return items.map((item) => item.entry);
}

describe("sitemap of a single-language app", () => {
  it.each([
    ["localeCodes and localeCode", { localeCodes: ["en"], localeCode: "en" }],
    ["localeCodes only", { localeCodes: ["en"] }],
    ["a default locale outside the one code", { localeCodes: ["ar"], localeCode: "en" }],
    ["localeCode only", { localeCode: "en" }],
  ])("emits one bare URL with %s", async (_name, app) => {
    config.set("app", app);

    expect(await appEntries()).toEqual([{ path: "/about" }]);
  });

  it("keeps the prefix the routing strategy requires, without alternates", async () => {
    config.set("app", { localeCodes: ["en"], localeCode: "en" });
    publishLocaleRouting({ strategy: "prefix", codes: ["en"], defaultLocale: "en" });

    expect(await appEntries()).toEqual([{ path: "/en/about" }]);
  });

  it("still names the locale when the sitemap is narrowed to a non-default one", async () => {
    config.set("app", { localeCodes: ["en", "ar"], localeCode: "en" });
    config.set("web", { sitemap: { locales: { codes: ["ar"] } } });

    expect((await appEntries())[0]?.path).toBe("/about?locale=ar");
  });
});

describe("per-site sitemap", () => {
  const sites = (localeRouting?: object) => ({
    solo: { hosts: ["solo.test"], localeRouting: { locales: ["ar"], ...localeRouting } },
    duo: { hosts: ["duo.test"] },
  });

  it("emits one bare URL for a site with one locale among several", async () => {
    config.set("app", { localeCodes: ["en", "ar"], localeCode: "en" });
    config.set("web", { sites: sites() });

    expect(await siteEntries("solo")).toEqual([{ path: "/about" }]);
    expect((await siteEntries("duo"))[0]?.alternates?.map((item) => item.hreflang)).toEqual([
      "en",
      "ar",
      "x-default",
    ]);
  });

  it("follows the site's own routing strategy", async () => {
    config.set("app", { localeCodes: ["en", "ar"], localeCode: "en" });
    config.set("web", { sites: sites({ strategy: "prefix" }) });

    expect(await siteEntries("solo")).toEqual([{ path: "/ar/about" }]);
  });
});
