import config from "@mongez/config";
import { Response, type Request } from "@warlock.js/core";
import { createElement } from "react";
import { PassThrough } from "node:stream";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DefaultApp from "../components/default-app";
import { connectPageContext, type PageRouteEntry } from "./execute-page-request";
import { normalizePageModule } from "./normalize-page-module";
import { composeLayoutModules } from "./compose-layout-modules";
import { documentFonts } from "./document-fonts";
import { renderPageRequest } from "./render-page";
import { resetDocumentHeadConfigForTests } from "./document-head-config";
import { FONT_MANIFEST, prepareFonts } from "../fonts/prepare-fonts";
import { prepareFontManifest } from "../fonts/site-fonts";
import type { WebFont } from "../fonts/types";

const manifest = vi.hoisted(() => ({ value: undefined as { clientDir: string } | undefined }));
vi.mock("./page-manifest", () => ({ consumePageManifest: () => manifest.value }));
const fonts: WebFont[] = [
  {
    family: "Display",
    variable: "--font-display",
    fallback: "Arial",
    files: [
      { path: "src/fonts/fixtures/web-font-fixture.woff2", preload: true },
      { path: "src/fonts/fixtures/web-font-fixture.woff2", weight: 700, preload: true },
    ],
  },
];
const directories: string[] = [];
let previousWeb: unknown;
beforeEach(() => {
  // `web.fontStylesheet` is read once per process; each test sets its own.
  resetDocumentHeadConfigForTests();
  previousWeb = config.get("web");
  config.set("web", { fonts });
  connectPageContext({
    buildStore: (payload) => payload as never,
    getStore: () => undefined,
    run: async (_store, callback) => callback(),
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  manifest.value = undefined;
  config.set("web", previousWeb);
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function entry(): PageRouteEntry {
  return {
    path: "/",
    name: "home",
    triple: {
      app: { default: DefaultApp },
      layout: {},
      page: { default: () => createElement("h1", null, "Condensed display heading") },
    },
  };
}
async function render(
  route = entry(),
  dataRequest = false,
  appRoot?: string,
  nonce?: string,
  siteKey?: string,
) {
  const rendered = await renderPageRequest("/", {
    routes: [route],
    appRoot,
    dataRequest,
    createHttp: () => {
      const response = new Response();
      // Redirect settlement replays committed headers; no live HTTP reply is
      // attached in this renderer harness.
      vi.spyOn(response, "header").mockReturnValue(response);
      return {
        request: {
          locale: "en",
          path: "/",
          method: "GET",
          nonce,
          ...(siteKey === undefined
            ? {}
            : { site: { key: siteKey, host: `${siteKey}.test`, basePath: "" } }),
        } as unknown as Request,
        response,
      };
    },
  });
  if (rendered instanceof Response) throw new Error("unexpected terminal response");
  let streamed = "";
  if (rendered.pipeableStream) {
    const output = new PassThrough();
    output.on("data", (chunk: Buffer) => {
      streamed += chunk.toString();
    });
    const ended = new Promise<void>((resolve, reject) => {
      output.on("end", resolve);
      output.on("error", reject);
    });
    rendered.pipeableStream.pipe(output);
    await ended;
  }
  return { ...rendered, streamed };
}

describe("fonts in rendered documents", () => {
  // `inlineMaxBytes: 0` keeps the linked stylesheet, the case these tests pin.
  const linked = { fontStylesheet: { inlineMaxBytes: 0 } };
  it.each(["development", "production"])(
    "links CSS and preloads once in %s HTML and the streamed head",
    async (mode) => {
      config.set("web", { fonts, ...linked });
      const prepared = prepareFonts(process.cwd(), fonts);
      const preload = prepared.document.preloads[0];
      if (!preload) throw new Error("missing font preload");
      if (mode === "production") {
        const clientDir = mkdtempSync(path.join(os.tmpdir(), "warlock-font-manifest-"));
        directories.push(clientDir);
        mkdirSync(path.join(clientDir, ".vite"));
        writeFileSync(path.join(clientDir, FONT_MANIFEST), JSON.stringify(prepared.document));
        manifest.value = { clientDir };
        config.set("web", {
          fonts: [{ ...fonts[0], files: [{ path: "missing-in-production.woff2" }] }],
          ...linked,
        });
      }
      const rendered = await render();
      for (const html of [rendered.html, rendered.streamed]) {
        expect(html.match(/rel="preload" as="font"/g)).toHaveLength(1);
        expect(html).toContain(`type="font/woff2" href="${preload.href}" crossorigin="anonymous"`);
        expect(html).toContain(
          `rel="stylesheet" href="${mode === "production" ? prepared.document.stylesheetUrl : "/@warlock/fonts.css"}"`,
        );
        expect(html.indexOf('as="font"')).toBeLessThan(html.indexOf("</head>"));
      }
    },
  );
  it.each(["app", "layout", "page"] as const)(
    "respects the %s preload opt-out while retaining CSS",
    async (level) => {
      const route = entry();
      route.triple[level].fontPreload = false;
      const rendered = await render(route);
      expect(rendered.streamed).not.toContain('as="font"');
      expect(rendered.streamed).toContain("@font-face{");
    },
  );
  describe("inline @font-face stylesheet", () => {
    it.each(["development", "production"])(
      "writes a small set as a nonced <style> in %s, with no second request",
      async (mode) => {
        const prepared = prepareFonts(process.cwd(), fonts);
        if (mode === "production") {
          const clientDir = mkdtempSync(path.join(os.tmpdir(), "warlock-font-manifest-"));
          directories.push(clientDir);
          mkdirSync(path.join(clientDir, ".vite"));
          writeFileSync(path.join(clientDir, FONT_MANIFEST), JSON.stringify(prepared.document));
          manifest.value = { clientDir };
          config.set("web", {
            fonts: [{ ...fonts[0], files: [{ path: "missing-in-production.woff2" }] }],
          });
        }
        const rendered = await render(entry(), false, undefined, "abc123");
        for (const html of [rendered.html, rendered.streamed]) {
          expect(html).toContain('nonce="abc123"');
          expect(html).toContain('data-wl="font-css"');
          expect(html).toContain('@font-face{font-family:"Display"');
          expect(html).not.toContain('rel="stylesheet"');
          expect(html).not.toContain("/@warlock/fonts.css");
          expect(html).not.toContain(prepared.document.stylesheetUrl);
          // The preloads still start the file downloads from the head.
          expect(html.match(/rel="preload" as="font"/g)).toHaveLength(1);
        }
        expect(rendered.bundle?.document?.fontStylesheetCss).toBe(prepared.css);
        expect(rendered.bundle?.document?.stylesheetUrls ?? []).not.toContain(
          prepared.document.stylesheetUrl,
        );
      },
    );
    it("keeps the linked file for a set above web.fontStylesheet.inlineMaxBytes", async () => {
      config.set("web", { fonts, fontStylesheet: { inlineMaxBytes: 64 } });
      const rendered = await render();
      expect(rendered.streamed).toContain('rel="stylesheet" href="/@warlock/fonts.css"');
      expect(rendered.streamed).not.toContain('data-wl="font-css"');
      expect(rendered.bundle?.document?.fontStylesheetCss).toBeUndefined();
    });
    it("keeps the linked file when http.csp blocks inline styles", async () => {
      const previousHttp = config.get("http");
      config.set("http", { ...(previousHttp ?? {}), csp: { enabled: true } });
      try {
        const rendered = await render();
        expect(rendered.streamed).toContain('rel="stylesheet" href="/@warlock/fonts.css"');
        expect(rendered.streamed).not.toContain('data-wl="font-css"');
      } finally {
        config.set("http", previousHttp);
      }
    });
    it("inlines when the set fits an overridden limit", async () => {
      const css = prepareFonts(process.cwd(), fonts).css;
      config.set("web", {
        fonts,
        fontStylesheet: { inlineMaxBytes: Buffer.byteLength(css) },
      });
      expect((await render()).streamed).toContain('data-wl="font-css"');
    });
    it("links a production manifest written before the CSS was recorded in it", async () => {
      const prepared = prepareFonts(process.cwd(), fonts);
      const clientDir = mkdtempSync(path.join(os.tmpdir(), "warlock-font-manifest-"));
      directories.push(clientDir);
      mkdirSync(path.join(clientDir, ".vite"));
      const { css: _css, ...older } = prepared.document;
      writeFileSync(path.join(clientDir, FONT_MANIFEST), JSON.stringify(older));
      manifest.value = { clientDir };
      const rendered = await render();
      expect(rendered.streamed).toContain(`href="${prepared.document.stylesheetUrl}"`);
      expect(rendered.streamed).not.toContain('data-wl="font-css"');
    });
  });
  it("resolves development fonts against the configured application root", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "warlock-font-root-"));
    directories.push(root);
    copyFileSync(
      new URL("../fonts/fixtures/web-font-fixture.woff2", import.meta.url),
      path.join(root, "display.woff2"),
    );
    config.set("web", {
      fonts: [{ ...fonts[0], files: [{ path: "display.woff2", preload: true }] }],
    });
    expect((await render(entry(), false, root)).streamed).toContain('as="font"');
  });
  it("does not read font files or emit a head when a loader redirects", async () => {
    config.set("web", { fonts: [{ ...fonts[0], files: [{ path: "missing.woff2" }] }] });
    const route = entry();
    route.triple.page.loader = ({ response }) => response.redirect("/next");
    const rendered = await render(route);
    expect(rendered.status).toBe(302);
    expect(rendered.html).toBe("");
    expect(rendered.streamed).toBe("");
  });
  it("normalizes config and preserves an ancestor layout opt-out", () => {
    const outer = normalizePageModule({ config: { fontPreload: false } }, "layout", "layout.tsx");
    const inner = normalizePageModule(
      { config: { fontPreload: true } },
      "layout",
      "nested/layout.tsx",
    );
    expect(composeLayoutModules([outer, inner], 1).fontPreload).toBe(false);
    expect(() =>
      normalizePageModule({ config: { fontPreload: "false" } }, "root", "root.tsx"),
    ).toThrow("fontPreload must be a boolean");
  });
  it("does not add fonts for applications without declarations", async () => {
    config.set("web", {});
    const rendered = await render();
    expect(rendered.html).not.toContain("font-");
    expect(rendered.html).not.toContain("/@warlock/fonts");
  });
  it("carries identical font slots when rendering either page representation", async () => {
    const document = await render();
    const data = await render(entry(), true);
    expect(data.bundle?.document?.fontPreloads).toEqual(document.bundle?.document?.fontPreloads);
    expect(data.bundle?.document?.fontPreloads).toHaveLength(1);
    expect(data.bundle?.document?.stylesheetUrls).toEqual(
      document.bundle?.document?.stylesheetUrls,
    );
    expect(document.html).toContain('as="font"');
  });
  describe("per-site fonts", () => {
    const face = { path: "src/fonts/fixtures/web-font-fixture.woff2" };
    const family = (name: string, files: WebFont["files"], preload = false): WebFont => ({
      family: name,
      variable: `--font-${name.toLowerCase()}`,
      fallback: "Arial",
      files: files.map((file) => ({ ...file, preload })),
    });
    const appWide = [family("Everyone", [face])];
    const publicFonts = [family("Reader", [face], true)];
    const adminFonts = [
      family("Console", [
        { ...face, weight: 400 },
        { ...face, weight: 600 },
        { ...face, weight: 700 },
      ]),
    ];
    const sites = {
      public: { hosts: ["public.test"], fonts: publicFonts },
      admin: { hosts: ["admin.test"], fonts: adminFonts },
      plain: { hosts: ["plain.test"] },
      bare: { hosts: ["bare.test"], fonts: [] },
    };
    // Between the two sizes: the small set is inlined, the larger one stays linked.
    const inlineMaxBytes = Buffer.byteLength(prepareFonts(process.cwd(), publicFonts).css);
    const sizes = [publicFonts, adminFonts].map((list) =>
      Buffer.byteLength(prepareFonts(process.cwd(), list).css),
    );

    function production() {
      const clientDir = mkdtempSync(path.join(os.tmpdir(), "warlock-font-manifest-"));
      directories.push(clientDir);
      mkdirSync(path.join(clientDir, ".vite"));
      writeFileSync(
        path.join(clientDir, FONT_MANIFEST),
        JSON.stringify(prepareFontManifest(process.cwd(), appWide, sites).manifest),
      );
      manifest.value = { clientDir };
      // The server must read the build's manifest, never the (now missing) files.
      const missing = (list: WebFont[]) =>
        list.map((font) => ({ ...font, files: [{ path: "missing-in-production.woff2" }] }));
      config.set("web", {
        fonts: missing(appWide),
        fontStylesheet: { inlineMaxBytes },
        sites: {
          ...sites,
          public: { ...sites.public, fonts: missing(publicFonts) },
          admin: { ...sites.admin, fonts: missing(adminFonts) },
        },
      });
    }

    beforeEach(() => {
      expect(sizes[0]!).toBeLessThan(sizes[1]!);
      config.set("web", { fonts: appWide, sites, fontStylesheet: { inlineMaxBytes } });
    });

    it.each(["development", "production"])(
      "gives each site only its own faces, the smaller one inlined, in %s",
      async (mode) => {
        if (mode === "production") production();
        const reader = await render(entry(), false, undefined, undefined, "public");
        const console_ = await render(entry(), false, undefined, undefined, "admin");

        for (const html of [reader.html, reader.streamed]) {
          expect(html).toContain('data-wl="font-css"');
          expect(html).toContain('font-family:"Reader"');
          expect(html).not.toContain('"Console"');
          expect(html).not.toContain('"Everyone"');
          expect(html.match(/rel="preload" as="font"/g)).toHaveLength(1);
          expect(html).not.toContain('rel="stylesheet"');
        }
        for (const html of [console_.html, console_.streamed]) {
          expect(html).not.toContain('data-wl="font-css"');
          expect(html).not.toContain('"Reader"');
          expect(html).not.toContain('"Everyone"');
          expect(html).not.toContain('as="font"');
          expect(html).toContain(
            mode === "production"
              ? `rel="stylesheet" href="${prepareFonts(process.cwd(), adminFonts).document.stylesheetUrl}"`
              : 'rel="stylesheet" href="/@warlock/fonts-',
          );
        }
        // The data response for client navigation carries the same site's slots.
        const data = await render(entry(), true, undefined, undefined, "admin");
        expect(data.bundle?.document?.fontPreloads).toEqual(
          console_.bundle?.document?.fontPreloads,
        );
        expect(data.bundle?.document?.stylesheetUrls).toEqual(
          console_.bundle?.document?.stylesheetUrls,
        );
      },
    );

    it.each(["development", "production"])(
      "keeps the app-wide list for a site without fonts and for a request outside any site in %s",
      async (mode) => {
        if (mode === "production") production();
        // The app-wide set is a little larger than the inline limit here, so it stays linked.
        const appWideLink =
          mode === "production"
            ? `rel="stylesheet" href="${prepareFonts(process.cwd(), appWide).document.stylesheetUrl}"`
            : 'rel="stylesheet" href="/@warlock/fonts.css"';
        for (const siteKey of ["plain", undefined, "unknown"]) {
          const rendered = await render(entry(), false, undefined, undefined, siteKey);
          expect(rendered.streamed).toContain(appWideLink);
          expect(rendered.streamed).not.toContain('"Reader"');
          expect(rendered.streamed).not.toContain('"Console"');
        }
      },
    );

    it.each(["development", "production"])(
      "gives a site with `fonts: []` no font links in %s",
      async (mode) => {
        if (mode === "production") production();
        const rendered = await render(entry(), false, undefined, undefined, "bare");
        expect(rendered.streamed).not.toContain("@font-face");
        expect(rendered.streamed).not.toContain('as="font"');
        expect(rendered.streamed).not.toContain("/@warlock/fonts");
        expect(rendered.streamed).not.toContain("/assets/font-");
      },
    );

    it("applies web.fontStylesheet.inlineMaxBytes to each site's own set", async () => {
      config.set("web", { fonts: appWide, sites, fontStylesheet: { inlineMaxBytes: sizes[1]! } });
      const rendered = await render(entry(), false, undefined, undefined, "admin");
      expect(rendered.streamed).toContain('data-wl="font-css"');
      // The limit is read once per process; read it again for the second value.
      resetDocumentHeadConfigForTests();
      config.set("web", { fonts: appWide, sites, fontStylesheet: { inlineMaxBytes: 0 } });
      expect((await render(entry(), false, undefined, undefined, "public")).streamed).toContain(
        'rel="stylesheet" href="/@warlock/fonts-',
      );
    });

    it("serves the app-wide fonts to a site a stale production build has no entry for, warning once", async () => {
      production();
      const { manifest: written } = prepareFontManifest(process.cwd(), appWide, {
        public: sites.public,
      });
      writeFileSync(path.join(manifest.value!.clientDir, FONT_MANIFEST), JSON.stringify(written));
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      try {
        expect(documentFonts(process.cwd(), "admin")?.css).toContain("Everyone");
        expect(documentFonts(process.cwd(), "admin")?.css).toContain("Everyone");
        const lines = warn.mock.calls.map((call) => String(call[0]));
        expect(lines.filter((line) => line.includes('Site "admin"'))).toHaveLength(1);
        expect(lines.join("\n")).toContain("Rebuild the application");
        expect(documentFonts(process.cwd(), "public")?.css).toContain("Reader");
      } finally {
        warn.mockRestore();
      }
    });
  });
});
