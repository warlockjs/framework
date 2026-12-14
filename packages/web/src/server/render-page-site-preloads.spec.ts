import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Response, type Request } from "@warlock.js/core";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectCurrentSite } from "../routing/site-url";
import type { RequestSite } from "./site-dispatch";

vi.mock("../shared", () => ({
  enterSharedScope: vi.fn(),
  sealShared: vi.fn(async () => Object.freeze({})),
}));

import { connectPageContext, type PageRouteEntry } from "./execute-page-request";
import {
  connectSiteHydrationPreloadUrls,
  connectSiteHydrationUrls,
  resolveSiteHydrationClientModulePreloadUrls,
  resolveSiteHydrationClientUrls,
} from "./hydration-client-url";
import { renderPageRequest } from "./render-page";

/**
 * T-283: a multi-site production document preloads its own entry and static
 * imports, read from a real two-site client manifest and rendered end to end
 * through `renderPageRequest`, and nothing from the other site's entry. A
 * single-site document keeps exactly the list it was given.
 */

const TWO_SITE_MANIFEST = {
  "src/entry/index.ts?warlock-site=a": {
    file: "assets/hydration-a-1.js",
    name: "hydration-a",
    isEntry: true,
    imports: ["_vendor-react.js", "_only-a.js"],
  },
  "src/entry/index.ts?warlock-site=b": {
    file: "assets/hydration-b-1.js",
    name: "hydration-b",
    isEntry: true,
    imports: ["_vendor-react.js", "_only-b.js"],
  },
  "_vendor-react.js": { file: "assets/vendor-react-1.js" },
  "_only-a.js": { file: "assets/only-a-1.js" },
  "_only-b.js": { file: "assets/only-b-1.js" },
};

const temporaryDirectories: string[] = [];

function makeClientDir(manifest: Record<string, unknown>): string {
  const clientDir = fs.mkdtempSync(path.join(os.tmpdir(), "warlock-site-preloads-"));
  temporaryDirectories.push(clientDir);
  fs.mkdirSync(path.join(clientDir, ".vite"), { recursive: true });
  fs.writeFileSync(path.join(clientDir, ".vite", "manifest.json"), JSON.stringify(manifest));

  return clientDir;
}

/** What the production connector does at boot for a multi-site build. */
function connectTwoSites(): void {
  const clientDir = makeClientDir(TWO_SITE_MANIFEST);
  const sites = ["a", "b"];

  connectSiteHydrationUrls(resolveSiteHydrationClientUrls({ clientDir, sites }));
  connectSiteHydrationPreloadUrls(
    resolveSiteHydrationClientModulePreloadUrls({ clientDir, sites }),
  );
}

function homePageEntry(): PageRouteEntry {
  return {
    path: "/",
    name: "home",
    triple: {
      app: {},
      layout: {},
      page: { default: () => createElement("main", null, "home") },
    },
  };
}

async function render(site: RequestSite | undefined, routePreloads: readonly string[]) {
  const response = new Response();
  const request = { nonce: undefined, locale: "en", path: "/", site } as unknown as Request;

  const rendered = await renderPageRequest("/", {
    routes: [homePageEntry()],
    createHttp: () => ({ request, response }),
    hydrationClientModuleUrl: "/assets/hydration-a-1.js",
    hydrationClientModulePreloadUrls: routePreloads,
  });

  if (rendered instanceof Response) throw new Error("unexpected terminal Response");

  return rendered.html;
}

/** Every `href` on a rendered `rel="modulepreload"` link, in document order. */
function modulePreloadHrefs(html: string): string[] {
  return [...html.matchAll(/<link rel="modulepreload" href="([^"]*)"/g)].map((match) => match[1]!);
}

beforeEach(() => {
  connectPageContext({
    buildStore: (payload) => payload as never,
    getStore: () => undefined,
    run: async (_store, callback) => callback(),
  });
});

afterEach(() => {
  connectSiteHydrationPreloadUrls(undefined);
  connectSiteHydrationUrls(undefined);
  connectCurrentSite(undefined);

  while (temporaryDirectories.length > 0) {
    fs.rmSync(temporaryDirectories.pop() as string, { recursive: true, force: true });
  }
});

describe("render-page — per-site hydration entry preloads (T-283)", () => {
  it("preloads each site's own entry and imports, then the route's chunks, and none of the other site's", async () => {
    connectTwoSites();

    const routePreloads = ["/assets/home.page-1.js"];

    const siteA = await render({ key: "a", host: "a.test", basePath: "" }, routePreloads);
    const siteB = await render({ key: "b", host: "b.test", basePath: "" }, routePreloads);

    expect(modulePreloadHrefs(siteA)).toEqual([
      "/assets/hydration-a-1.js",
      "/assets/vendor-react-1.js",
      "/assets/only-a-1.js",
      "/assets/home.page-1.js",
    ]);
    expect(modulePreloadHrefs(siteB)).toEqual([
      "/assets/hydration-b-1.js",
      "/assets/vendor-react-1.js",
      "/assets/only-b-1.js",
      "/assets/home.page-1.js",
    ]);
    expect(siteA).not.toContain("hydration-b-1.js");
    expect(siteB).not.toContain("hydration-a-1.js");
    expect(siteA).not.toContain("only-b-1.js");
    expect(siteB).not.toContain("only-a-1.js");
  });

  it("does not repeat a chunk the route list already carries", async () => {
    connectTwoSites();

    const html = await render({ key: "b", host: "b.test", basePath: "" }, [
      "/assets/vendor-react-1.js",
      "/assets/home.page-1.js",
    ]);

    expect(modulePreloadHrefs(html)).toEqual([
      "/assets/hydration-b-1.js",
      "/assets/vendor-react-1.js",
      "/assets/only-b-1.js",
      "/assets/home.page-1.js",
    ]);
  });

  it("leaves a single-site document's preloads exactly as given", async () => {
    const routePreloads = ["/assets/vendor-react-1.js", "/assets/home.page-1.js"];

    expect(modulePreloadHrefs(await render(undefined, routePreloads))).toEqual(routePreloads);
  });
});
