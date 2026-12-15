import { routeEntryOf } from "../../routing/route-table";
import { CLIENT_ASSET_URL_PREFIX } from "../../server/client-asset-url-prefix";

export const PREFETCH_MODULES_ATTRIBUTE = "data-warlock-prefetch-modules";
export type PrefetchModuleHint = readonly [name: string, ...urls: string[]];

const documentHints = new Map<string, PrefetchModuleHint>();
const warmedUrls = new Set<string>();

function isClientModuleUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.startsWith(`${CLIENT_ASSET_URL_PREFIX}/`)) return false;
  const { pathname, search, hash } = new URL(value, "https://localhost");
  return (
    pathname.startsWith(`${CLIENT_ASSET_URL_PREFIX}/`) &&
    /\.m?js$/i.test(pathname) &&
    !search &&
    !hash
  );
}

/** Restore only the named links that actually rendered in this document. */
export function readDocumentPrefetchModuleHints(documentNode: Document): void {
  documentHints.clear();
  for (const element of documentNode.querySelectorAll(`[${PREFETCH_MODULES_ATTRIBUTE}]`)) {
    try {
      const value: unknown = JSON.parse(element.getAttribute(PREFETCH_MODULES_ATTRIBUTE)!);
      if (!Array.isArray(value)) continue;
      const [name, ...urls] = value;
      if (typeof name === "string" && urls.length > 0 && urls.every(isClientModuleUrl)) {
        documentHints.set(name, [name, ...urls]);
      }
    } catch {
      // An unusable hint leaves data prefetch and the confirmed warmer available.
    }
  }
}

export function prefetchModuleHint(name: string | undefined): PrefetchModuleHint | undefined {
  if (name === undefined) return undefined;

  const urls = routeEntryOf(name)?.prefetchModuleUrls;
  return urls?.length && urls.every(isClientModuleUrl) ? [name, ...urls] : documentHints.get(name);
}

/** Warm the browser's module map without evaluating modules or applying CSS. */
export function preloadPrefetchModules(hint: PrefetchModuleHint | undefined): boolean {
  if (hint === undefined || hint.length < 2 || typeof document === "undefined") return false;
  if (document.createElement("link").relList.supports?.("modulepreload") !== true) return false;

  const existing = new Set(
    [...document.querySelectorAll('link[rel="modulepreload"]')].map((link) =>
      link.getAttribute("href"),
    ),
  );
  for (const url of hint.slice(1)) {
    if (!isClientModuleUrl(url) || warmedUrls.has(url) || existing.has(url)) continue;

    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.href = url;
    link.addEventListener("load", () => link.remove(), { once: true });
    link.addEventListener(
      "error",
      () => {
        warmedUrls.delete(url);
        link.remove();
      },
      { once: true },
    );
    warmedUrls.add(url);
    document.head.append(link);
  }
  return true;
}
