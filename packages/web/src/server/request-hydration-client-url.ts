import type { Request } from "@warlock.js/core";
import { HYDRATION_SITE_QUERY } from "../vite/hydration-entries";
import { siteHydrationPreloads, siteHydrationUrl } from "./hydration-client-url";
import { consumePageManifest } from "./page-manifest";

/**
 * Select the entry built for this request's site without changing the
 * single-site document. Production barrels record the emitted asset per site;
 * Vite development reuses the source entry and selects its virtual registry
 * through the same query the page-registry plugin consumes.
 */
export function hydrationClientUrlForRequest(
  url: string | undefined,
  request: Request,
): string | undefined {
  const site = request.site?.key;

  if (site === undefined || url === undefined) return url;

  const resolved = siteHydrationUrl(site);

  if (resolved !== undefined) return resolved;

  const emitted = consumePageManifest()?.sites?.[site]?.hydrationEntry;

  if (emitted !== undefined) return emitted.startsWith("/") ? emitted : `/${emitted}`;

  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}${HYDRATION_SITE_QUERY}=${encodeURIComponent(site)}`;
}

/**
 * The `modulepreload` list for this request: in a production multi-site build
 * the request's own site entry's static imports come first, followed by
 * `urls` (the route's own chunks), without repeats. Without a connected
 * per-site list, `urls` is returned untouched, so a single-site document is
 * unchanged.
 */
export function hydrationClientModulePreloadUrlsForRequest(
  urls: readonly string[] | undefined,
  request: Request,
): readonly string[] | undefined {
  const site = request.site?.key;

  if (site === undefined) return urls;

  const own = siteHydrationPreloads(site);

  if (own === undefined) return urls;

  return [...new Set([...own, ...(urls ?? [])])];
}
