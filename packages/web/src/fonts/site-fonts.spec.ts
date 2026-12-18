import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { SitesConfig } from "../sites/site-config.types";
import { DEV_FONT_CSS, prepareFonts } from "./prepare-fonts";
import {
  devFontStylesheetUrl,
  distinctFontLists,
  prepareFontManifest,
  resolveSiteFonts,
  siteDeclaresFonts,
} from "./site-fonts";
import type { WebFont } from "./types";

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function app() {
  const root = mkdtempSync(path.join(os.tmpdir(), "web-site-fonts-"));
  directories.push(root);
  mkdirSync(path.join(root, "src/fonts"), { recursive: true });
  for (const name of ["public", "admin", "shared"])
    copyFileSync(
      new URL("./fixtures/web-font-fixture.woff2", import.meta.url),
      path.join(root, `src/fonts/${name}.woff2`),
    );
  return root;
}

const family = (name: string, files: WebFont["files"]): WebFont => ({
  family: name,
  variable: `--font-${name.toLowerCase()}`,
  fallback: "Arial",
  files,
});
const publicFonts = [family("Public", [{ path: "src/fonts/public.woff2", preload: true }])];
const adminFonts = [
  family("Admin", [
    { path: "src/fonts/admin.woff2", weight: 400 },
    { path: "src/fonts/admin.woff2", weight: 700 },
  ]),
];
const sites: SitesConfig = {
  public: { hosts: ["a.test"], fonts: publicFonts },
  admin: { hosts: ["b.test"], basePath: "/admin", fonts: adminFonts },
  plain: { hosts: ["c.test"] },
};

describe("per-site fonts", () => {
  it("a site's own list replaces web.fonts; a site without one keeps it", () => {
    const appFonts = [family("App", [{ path: "src/fonts/shared.woff2" }])];

    expect(resolveSiteFonts(appFonts, sites, "public")).toBe(publicFonts);
    expect(resolveSiteFonts(appFonts, sites, "plain")).toBe(appFonts);
    expect(resolveSiteFonts(appFonts, sites, undefined)).toBe(appFonts);
    expect(resolveSiteFonts(appFonts, sites, "unknown")).toBe(appFonts);
    expect(resolveSiteFonts(appFonts, undefined, "public")).toBe(appFonts);
    // `[]` declares "no fonts" and still replaces the app-wide list.
    expect(resolveSiteFonts(appFonts, { bare: { hosts: ["d.test"], fonts: [] } }, "bare")).toEqual(
      [],
    );
    expect(siteDeclaresFonts(sites, "plain")).toBe(false);
    expect(siteDeclaresFonts(sites, "admin")).toBe(true);
  });

  it("lists each distinct non-empty font list once, the app-wide list first", () => {
    const appFonts = [family("App", [{ path: "src/fonts/shared.woff2" }])];
    const lists = distinctFontLists(appFonts, {
      ...sites,
      twin: { hosts: ["e.test"], fonts: structuredClone(publicFonts) },
      bare: { hosts: ["f.test"], fonts: [] },
    });

    expect(lists.map((list) => list.fonts)).toEqual([appFonts, publicFonts, adminFonts]);
    expect(new Set(lists.map((list) => list.id)).size).toBe(3);
    expect(distinctFontLists(undefined, { plain: sites.plain! })).toEqual([]);
  });

  it("keeps the fixed development URL for the app-wide list and a hashed one per site list", () => {
    const appFonts = [family("App", [{ path: "src/fonts/shared.woff2" }])];

    expect(devFontStylesheetUrl(appFonts, appFonts)).toBe(DEV_FONT_CSS);
    expect(devFontStylesheetUrl(structuredClone(appFonts), appFonts)).toBe(DEV_FONT_CSS);
    expect(devFontStylesheetUrl(publicFonts, appFonts)).toMatch(
      /^\/@warlock\/fonts-[a-f0-9]{12}\.css$/,
    );
    expect(devFontStylesheetUrl(publicFonts, appFonts)).not.toBe(
      devFontStylesheetUrl(adminFonts, appFonts),
    );
    expect(devFontStylesheetUrl(publicFonts, undefined)).not.toBe(DEV_FONT_CSS);
  });

  it("builds one document per site holding only that site's faces, the smaller inlinable", () => {
    const root = app();
    const { manifest } = prepareFontManifest(root, undefined, sites);
    const publicDocument = manifest.sites?.public;
    const adminDocument = manifest.sites?.admin;

    expect(manifest.stylesheetUrl).toBeUndefined();
    expect(Object.keys(manifest.sites ?? {})).toEqual(["public", "admin"]);
    expect(publicDocument?.css).toContain('font-family:"Public"');
    expect(publicDocument?.css).not.toContain('"Admin"');
    expect(adminDocument?.css).toContain('font-family:"Admin"');
    expect(adminDocument?.css).not.toContain('"Public"');
    expect(publicDocument?.preloads).toHaveLength(1);
    expect(adminDocument?.preloads).toEqual([]);
    expect(Buffer.byteLength(publicDocument!.css!)).toBeLessThan(
      Buffer.byteLength(adminDocument!.css!),
    );
    expect(publicDocument).toEqual(prepareFonts(root, publicFonts).document);
  });

  it("shares one prepared stylesheet between sites with identical lists, and one file between lists", () => {
    const root = app();
    const sharedFace = { path: "src/fonts/shared.woff2" };
    const first = [family("One", [sharedFace])];
    const second = [family("Two", [sharedFace])];
    const prepared = prepareFontManifest(root, first, {
      a: { hosts: ["a.test"], fonts: structuredClone(first) },
      b: { hosts: ["b.test"], fonts: structuredClone(first) },
      c: { hosts: ["c.test"], fonts: second },
    });
    const { manifest } = prepared;

    expect(manifest.sites?.a).toBe(manifest.sites?.b);
    expect(manifest.sites?.a?.stylesheetUrl).toBe(manifest.stylesheetUrl);
    expect(manifest.sites?.c?.stylesheetUrl).not.toBe(manifest.stylesheetUrl);
    // Two stylesheets, one font file: the same bytes are emitted under one name.
    const names = [...prepared.assets.keys()];
    expect(names.filter((name) => name.endsWith(".woff2"))).toHaveLength(1);
    expect(names.filter((name) => name.endsWith(".css"))).toHaveLength(2);
  });

  it("writes exactly the app-wide document when no site declares fonts", () => {
    const root = app();
    const appFonts = [family("App", [{ path: "src/fonts/shared.woff2", preload: true }])];
    const { manifest } = prepareFontManifest(root, appFonts, { plain: sites.plain! });

    expect(manifest).toEqual(prepareFonts(root, appFonts).document);
    expect("sites" in manifest).toBe(false);
  });

  it("records `fonts: []` as null so the site renders without fonts", () => {
    const root = app();
    const appFonts = [family("App", [{ path: "src/fonts/shared.woff2" }])];
    const { manifest } = prepareFontManifest(root, appFonts, {
      bare: { hosts: ["a.test"], fonts: [] },
    });

    expect(manifest.stylesheetUrl).toBeDefined();
    expect(manifest.sites).toEqual({ bare: null });
  });
});
