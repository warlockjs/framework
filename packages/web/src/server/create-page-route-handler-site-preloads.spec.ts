import config from "@mongez/config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { renderPageRequest, renderPageFailure } = vi.hoisted(() => ({
  renderPageRequest: vi.fn(),
  renderPageFailure: vi.fn(),
}));

vi.mock("./render-page", () => ({ renderPageRequest, renderPageFailure }));

import { createPageRouteHandler } from "./create-page-route-handler";
import { connectSiteHydrationPreloadUrls, connectSiteHydrationUrls } from "./hydration-client-url";

/**
 * T-283: the Early Hints a multi-site document request sends carry its own
 * site entry's static imports and the route's chunks, never the other site's.
 */

function context(site: string | undefined) {
  const writeEarlyHints = vi.fn();

  return {
    writeEarlyHints,
    context: {
      request: {
        path: "/",
        url: "/",
        params: {},
        query: {},
        locale: "en",
        method: "GET",
        site: site === undefined ? undefined : { key: site, host: `${site}.test`, basePath: "" },
        baseRequest: { raw: { httpVersion: "1.1" } },
        header: vi.fn(() => undefined),
      },
      response: {
        raw: { headersSent: false, writeEarlyHints },
        headers: vi.fn(),
        header: vi.fn(),
        html: vi.fn(async () => undefined),
        send: vi.fn(async () => undefined),
        setContentType: vi.fn(),
        setStatusCode: vi.fn(),
        streamReact: vi.fn(async () => undefined),
        setLocale: vi.fn(),
      },
    },
  };
}

function handler(hydrate?: false) {
  return createPageRouteHandler({
    path: "/",
    name: "home",
    appFile: "app.tsx",
    layoutFile: "composed-layout.tsx",
    pageFile: "home.page.tsx",
    loadModule: async () => ({ default: () => null }),
    httpServer: undefined,
    hydrate,
    stylesheetUrls: ["/assets/page.css"],
    hydrationClientModuleUrl: "/assets/hydration-a-1.js",
    hydrationClientModulePreloadUrls: ["/assets/home.page-1.js"],
  });
}

/** The `Link` values of the one 103 the handler sent. */
function hintedUrls(writeEarlyHints: ReturnType<typeof vi.fn>): string[] {
  expect(writeEarlyHints).toHaveBeenCalledTimes(1);
  const [hints] = writeEarlyHints.mock.calls[0] as [{ link: string[] }];

  return hints.link.map((link) => /^<([^>]*)>/.exec(link)![1]!);
}

beforeEach(() => {
  config.set("web", { earlyHints: true });
  renderPageRequest.mockReset();
  renderPageRequest.mockResolvedValue({
    html: "",
    status: 200,
    headers: {},
    data: undefined,
    bundle: undefined,
  });
  renderPageFailure.mockReset();
});

afterEach(() => {
  config.set("web", {});
  connectSiteHydrationPreloadUrls(undefined);
  connectSiteHydrationUrls(undefined);
});

describe("createPageRouteHandler — per-site Early Hints preloads (T-283)", () => {
  it("hints each site's own entry imports and the route's chunks, never the other site's", async () => {
    connectSiteHydrationUrls({ a: "/assets/hydration-a-1.js", b: "/assets/hydration-b-1.js" });
    connectSiteHydrationPreloadUrls({
      a: ["/assets/vendor-react-1.js", "/assets/only-a-1.js"],
      b: ["/assets/vendor-react-1.js", "/assets/only-b-1.js"],
    });

    const a = context("a");
    await handler()(a.context as never);
    const b = context("b");
    await handler()(b.context as never);

    expect(hintedUrls(a.writeEarlyHints)).toEqual([
      "/assets/hydration-a-1.js",
      "/assets/vendor-react-1.js",
      "/assets/only-a-1.js",
      "/assets/home.page-1.js",
      "/assets/page.css",
    ]);
    expect(hintedUrls(b.writeEarlyHints)).toEqual([
      "/assets/hydration-b-1.js",
      "/assets/vendor-react-1.js",
      "/assets/only-b-1.js",
      "/assets/home.page-1.js",
      "/assets/page.css",
    ]);
  });

  it("keeps stylesheet hints and suppresses hydration hints on an HTML-only route", async () => {
    connectSiteHydrationUrls({ a: "/assets/hydration-a-1.js" });
    connectSiteHydrationPreloadUrls({ a: ["/assets/vendor-react-1.js"] });
    const { context: request, writeEarlyHints } = context("a");
    await handler(false)(request as never);

    expect(hintedUrls(writeEarlyHints)).toEqual(["/assets/page.css"]);
  });

  it("hints a single-site document's list unchanged", async () => {
    const single = context(undefined);
    await handler()(single.context as never);

    expect(hintedUrls(single.writeEarlyHints)).toEqual([
      "/assets/hydration-a-1.js",
      "/assets/home.page-1.js",
      "/assets/page.css",
    ]);
  });
});
