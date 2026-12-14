import type { Request } from "@warlock.js/core";
import { afterEach, describe, expect, it } from "vitest";
import { connectSiteHydrationPreloadUrls } from "./hydration-client-url";
import { hydrationClientModulePreloadUrlsForRequest } from "./request-hydration-client-url";
import { earlyHintLinks } from "./early-hints";

const requestFor = (site?: string) =>
  ({ site: site === undefined ? undefined : { key: site } }) as unknown as Request;

afterEach(() => connectSiteHydrationPreloadUrls(undefined));

describe("hydrationClientModulePreloadUrlsForRequest", () => {
  it("hands each request its own site's list and none of the other's", () => {
    connectSiteHydrationPreloadUrls({
      a: ["/assets/shared-1.js", "/assets/only-a-1.js"],
      b: ["/assets/shared-1.js"],
    });

    expect(hydrationClientModulePreloadUrlsForRequest(undefined, requestFor("a"))).toEqual([
      "/assets/shared-1.js",
      "/assets/only-a-1.js",
    ]);
    expect(hydrationClientModulePreloadUrlsForRequest(undefined, requestFor("b"))).toEqual([
      "/assets/shared-1.js",
    ]);
  });

  it("feeds the Early Hints links from the site's list only", () => {
    connectSiteHydrationPreloadUrls({ a: ["/assets/only-a-1.js"], b: ["/assets/only-b-1.js"] });

    const links = earlyHintLinks({
      hydrationClientModuleUrl: "/assets/hydration-b-1.js",
      hydrationClientModulePreloadUrls: hydrationClientModulePreloadUrlsForRequest(
        undefined,
        requestFor("b"),
      ),
    });

    expect(links).toEqual([
      "</assets/hydration-b-1.js>; rel=modulepreload",
      "</assets/only-b-1.js>; rel=modulepreload",
    ]);
  });

  it("appends the route's own chunks without repeating a URL", () => {
    connectSiteHydrationPreloadUrls({ a: ["/assets/shared-1.js"] });

    expect(
      hydrationClientModulePreloadUrlsForRequest(
        ["/assets/shared-1.js", "/assets/page-1.js"],
        requestFor("a"),
      ),
    ).toEqual(["/assets/shared-1.js", "/assets/page-1.js"]);
  });

  it("returns the given list untouched without a connected list or a site", () => {
    const urls = ["/assets/vendor-1.js"];

    expect(hydrationClientModulePreloadUrlsForRequest(urls, requestFor("a"))).toBe(urls);

    connectSiteHydrationPreloadUrls({ a: ["/assets/x.js"] });

    expect(hydrationClientModulePreloadUrlsForRequest(urls, requestFor())).toBe(urls);
    expect(hydrationClientModulePreloadUrlsForRequest(urls, requestFor("zzz"))).toBe(urls);
  });
});
