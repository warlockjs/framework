import { config, type FastifyInstance, type Request, type Response } from "@warlock.js/core";
import { LIVE_PAGE_REQUEST_HEADER } from "../../live-page-data";

import type { PageCacheOptIn } from "../../routing/route-identity";
import {
  computePageCacheKey,
  hasUnkeyedQueryParams,
  type PageCacheVariant,
} from "../page-cache-key";
import {
  claimPageRender,
  refreshStalePage,
  trackPageRefreshRender,
  type PageCacheRefresh,
} from "../page-cache-flight";
import {
  readPageCacheEntry,
  matchesPageRefresh,
  pageCacheInvalidationGeneration,
  type StoredPageCacheEntry,
} from "../page-cache-store";
import { prerenderWorker } from "../prerender-store";
import { markPageResponse } from "../set-cookie-cache-floor-hook";
import { pageVaryHeader } from "../page-vary-header";
import {
  isNoncedDocumentCache,
  PAGE_CACHE_REPLAY_SKIPPED_HEADERS,
  reportPageCacheFailure,
} from "./store-page-cache-after-render";
import { ifNoneMatchSatisfied, pageCacheEtag, pickStoredEncoding } from "../page-cache-encoding";
import { persistRequestedLocale } from "./persist-requested-locale";

type SelectedPageSite = {
  key: string;
  /** The host site selection chose, the same one the render builds its URLs from. */
  host?: string;
  tenantKey?: string;
};

/**
 * The selected site's host plus the port the request's `Host` header names.
 * Site selection (and every origin URL the render writes) follows the
 * proxy-forwarded host when `http.trustProxy` trusts it, so the key must too:
 * keying on the raw `Host` header would file a render made for a forwarded
 * host under the key every ordinary visitor of the `Host` computes.
 */
function selectedSiteCacheHost(requestHost: string, site: SelectedPageSite): string {
  if (site.host === undefined) return requestHost.toLowerCase();

  const port = requestHost.trim().match(/:(\d+)$/)?.[1];

  return port === undefined ? site.host.toLowerCase() : `${site.host.toLowerCase()}:${port}`;
}

/** The last `app.url` parsed: the string rarely changes, `new URL` is not free per request. */
let lastConfiguredUrl: string | undefined;
let lastConfiguredHost: string | undefined;

function configuredAppHost(configured: string): string | undefined {
  if (configured === lastConfiguredUrl) return lastConfiguredHost;

  let host: string | undefined;

  try {
    host = new URL(configured).host.toLowerCase();
  } catch {
    host = undefined;
  }

  lastConfiguredUrl = configured;
  lastConfiguredHost = host;

  return host;
}

/**
 * Decides the host a page cache entry is keyed under. For a selected site, the
 * key uses the host site selection chose (lowercased, with the request's port)
 * and never bypasses because of `app.url`. Without a selected site, `app.url`
 * permits only its configured host (case-insensitive, port-aware); a foreign
 * request host returns `"bypass"` — no lookup and no store. Without `app.url`
 * (or if it is unparsable), the request host is used.
 */
export function resolvePageCacheHost(
  requestHost: string,
  site?: SelectedPageSite,
): string | "bypass" {
  if (site !== undefined) return selectedSiteCacheHost(requestHost, site);

  const configured = config.get("app.url") as string | undefined;

  if (!configured) return requestHost;

  const configuredHost = configuredAppHost(configured);

  if (configuredHost === undefined) return requestHost;

  return requestHost.toLowerCase() === configuredHost ? requestHost : "bypass";
}

export type PageCacheLookupOutcome =
  | { served: true; cacheHeaderValue?: "stale" | "bypass" }
  | {
      served: false;
      cacheHeaderValue: "hit" | "miss" | "bypass" | undefined;
      cacheKey: string | undefined;
      attemptStorageAfterRender: boolean;
      finishRender?: (stored: boolean) => void;
    };

async function cancelRefresh(response: Response): Promise<PageCacheLookupOutcome> {
  response.header("Cache-Control", "private, no-store");
  await response.send(undefined, 204);
  return { served: true, cacheHeaderValue: "bypass" };
}

/**
 * Server-side page cache (`route.cache.serverCache`,
 * `../../routing/route-identity.ts`'s `PageCacheOptIn`) lookup: computes the
 * cache key, serves a HIT in full (buffered, straight from the store, no
 * loader and no render), or reports back what the caller needs to attempt
 * storage after it renders a MISS itself.
 *
 * Called only when `cache?.serverCache === true` — every other route is
 * completely untouched by this module.
 */
export async function resolvePageCacheHitOrMiss(options: {
  request: Request;
  response: Response;
  cache: PageCacheOptIn;
  credentialedRequest: boolean;
  pageCacheVariant: PageCacheVariant;
  htmlOnly?: boolean;
  httpServer?: FastifyInstance;
  crawler?: boolean;
  refresh?: PageCacheRefresh;
  translationsRevision?: string;
  /** Identity of the client build, absent in development. */
  clientBuildId?: string;
  /** Runs app, layout and page middleware; called only when a HIT was found. */
  middlewareGate?: () => Promise<"passed" | "sent" | "blocked">;
}): Promise<PageCacheLookupOutcome> {
  const { request, response, cache, credentialedRequest, pageCacheVariant, refresh } = options;
  const liveRequest = request.header(LIVE_PAGE_REQUEST_HEADER, undefined) === "1";
  const noncedDocument = isNoncedDocumentCache(pageCacheVariant);
  if (
    refresh !== undefined &&
    (refresh.cache !== cache ||
      refresh.signal.aborted ||
      request.method !== "GET" ||
      credentialedRequest ||
      liveRequest ||
      noncedDocument ||
      options.crawler ||
      request.protocol !== refresh.protocol ||
      request.baseRequest.host !== refresh.host ||
      request.ip !== refresh.ip ||
      request.detectIp() !== refresh.clientIp)
  ) {
    return cancelRefresh(response);
  }

  // Live requests must run loaders even when polling an otherwise cached page.
  if (liveRequest) {
    response.header("Cache-Control", "private, no-store");
    return {
      served: false,
      cacheHeaderValue: "bypass",
      cacheKey: undefined,
      attemptStorageAfterRender: false,
    };
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    // Any other method ("GET and HEAD only"): never looked up and never
    // stored. It flows through the ordinary pipeline untouched, just reporting
    // a miss-shaped header since nothing was ever cached for it either way.
    return {
      served: false,
      cacheHeaderValue: "miss",
      cacheKey: undefined,
      attemptStorageAfterRender: false,
    };
  }

  // HEAD is answered from the entry a GET stored (same key, same eligibility
  // checks below, the HTTP layer drops the body), but it never writes one.
  const isHead = request.method === "HEAD";

  if (credentialedRequest) {
    return {
      served: false,
      cacheHeaderValue: "bypass",
      cacheKey: undefined,
      attemptStorageAfterRender: false,
    };
  }

  // A nonce'd HTML document is never stored or replayed — see
  // `isNoncedDocumentCache`. The JSON variant carries no nonce and still caches.
  if (noncedDocument) {
    return {
      served: false,
      cacheHeaderValue: "bypass",
      cacheKey: undefined,
      attemptStorageAfterRender: false,
    };
  }

  const site = (request as { site?: SelectedPageSite }).site;
  const cacheHost = resolvePageCacheHost(String(request.header("host", "") ?? ""), site);

  if (cacheHost === "bypass") {
    if (refresh !== undefined) return cancelRefresh(response);
    return {
      served: false,
      cacheHeaderValue: "bypass",
      cacheKey: undefined,
      attemptStorageAfterRender: false,
    };
  }

  const cacheKey = computePageCacheKey({
    host: cacheHost,
    vary: cache.varyBy?.(request),
    path: request.url,
    query: request.query as Record<string, unknown>,
    queryAllowlist: cache.query,
    locale: request.locale,
    variant: pageCacheVariant,
    htmlOnly: options.htmlOnly,
    translationsRevision: options.translationsRevision,
    buildId: options.clientBuildId,
    site: site?.key,
    tenantKey: site?.tenantKey,
  });

  const canWrite =
    !isHead &&
    !options.crawler &&
    !hasUnkeyedQueryParams(request.query as Record<string, unknown>, cache.query);
  const staleWindow = cache.staleWhileRevalidate ?? 0;
  const generation = staleWindow > 0 ? pageCacheInvalidationGeneration() : 0;
  let hit: Readonly<StoredPageCacheEntry> | undefined;
  let finishRender: ((stored: boolean) => void) | undefined;
  const usableEntry = (entry: Readonly<StoredPageCacheEntry> | undefined) =>
    entry?.freshUntil !== undefined && Date.now() >= entry.freshUntil + staleWindow * 1000
      ? undefined
      : entry;
  // The in-memory read answers without a promise, so a warm hit awaits nothing here.
  const readUsableEntry = ():
    | Readonly<StoredPageCacheEntry>
    | undefined
    | Promise<Readonly<StoredPageCacheEntry> | undefined> => {
    const entry = readPageCacheEntry(cacheKey);

    return entry instanceof Promise ? entry.then(usableEntry) : usableEntry(entry);
  };

  try {
    if (refresh !== undefined) {
      // Recheck identity after routing, locale and site resolution. Invalidation
      // and replacement of the original entry cancel the queued refresh.
      if (
        !canWrite ||
        refresh.key !== cacheKey ||
        !matchesPageRefresh(refresh, await readUsableEntry())
      ) {
        return cancelRefresh(response);
      }
      return {
        served: false,
        cacheHeaderValue: "miss",
        cacheKey,
        attemptStorageAfterRender: true,
        finishRender: trackPageRefreshRender(refresh),
      };
    }
    const found = readUsableEntry();

    hit = found instanceof Promise ? await found : found;
    if (
      hit === undefined &&
      canWrite &&
      cache.coalesce !== false &&
      (cache.ttl ?? cache.maxAge) > 0 &&
      !prerenderWorker()
    ) {
      const flight = claimPageRender(cache, cacheKey);
      if (flight.wait !== undefined) {
        if (await flight.wait) hit = await readUsableEntry();
      } else {
        finishRender = flight.finish;
      }
    }
  } catch (error) {
    // Backend down: render uncached, and skip a store that would fail the same way.
    reportPageCacheFailure("lookup", error);
    if (refresh !== undefined) return cancelRefresh(response);

    return { served: false, cacheHeaderValue: "miss", cacheKey, attemptStorageAfterRender: false };
  }

  if (hit === undefined) {
    // A parameter left out of the key still reaches the loaders and the page,
    // so this render may reflect it: serve it, but never store it for others.
    return {
      served: false,
      cacheHeaderValue: "miss",
      cacheKey,
      attemptStorageAfterRender: canWrite,
      finishRender,
    };
  }

  // Middleware is the gate; the cache sits behind it. An allowlist, geo-block
  // or maintenance middleware must stop a HIT exactly as it stops a render.
  if (options.middlewareGate !== undefined) {
    const gate = await options.middlewareGate();

    // The middleware wrote the whole reply itself.
    if (gate === "sent") return { served: true, cacheHeaderValue: "bypass" };

    // It halted without replying: the full pipeline renders that outcome, and
    // nothing rendered for a blocked visitor is ever stored under this key.
    if (gate === "blocked") {
      return {
        served: false,
        cacheHeaderValue: "bypass",
        cacheKey: undefined,
        attemptStorageAfterRender: false,
      };
    }
  }

  // A HIT is always served buffered, straight from the store, with no loader
  // and no render — see `render-page.ts`'s await-and-inline path, reused only
  // on the MISS side.
  markPageResponse(request);

  // BEFORE the early return, and before the `Cache-Control` below: a
  // navigation data request's `?locale=` switch must persist even when served
  // from the cache — see `persistRequestedLocale`. When it does write a
  // cookie, the `Set-Cookie` cache-floor `onSend` hook
  // (`set-cookie-cache-floor-hook.ts`) then downgrades the `Cache-Control`
  // this seam is about to set to `private, no-store` at send time — the same
  // floor a MISS gets from `applyResponseCacheFloor`, just applied one hook
  // later.
  if (pageCacheVariant === "json") {
    persistRequestedLocale(request, response);
  }

  // Replays exactly what a MISS on this same route would emit: the opt-in
  // already requires `public: true`, so this is the same `Cache-Control`
  // `applyResponseCacheFloor` would compute for a store-eligible response
  // (`authDerived === false`, no cookie — both already proven true of
  // whatever got stored).
  const stale = hit.freshUntil !== undefined && Date.now() >= hit.freshUntil;
  if (stale && canWrite && options.httpServer !== undefined) {
    refreshStalePage({
      server: options.httpServer,
      request,
      cache,
      key: cacheKey,
      variant: pageCacheVariant,
      entry: hit,
      generation,
    });
  }
  response.header(
    "Cache-Control",
    stale ? "public, max-age=0, must-revalidate" : `public, max-age=${cache.maxAge}`,
  );
  response.header("x-warlock-cache", stale ? "stale" : "hit");
  const outcome: PageCacheLookupOutcome = stale
    ? { served: true, cacheHeaderValue: "stale" }
    : { served: true };

  // Headers the MISS committed (robots, preload links, content-language...).
  // Those set explicitly here and per-response framing headers win.
  for (const [name, value] of Object.entries(hit.headers ?? {})) {
    if (PAGE_CACHE_REPLAY_SKIPPED_HEADERS.has(name.toLowerCase())) continue;

    response.header(name, value);
  }

  // ONE `header()` call for the whole response — see `pageVaryHeader`'s doc
  // comment on why a second call would silently overwrite this one instead of
  // combining with it. A HIT is only ever reached for a
  // `cache.serverCache === true` route, so `cache` is always defined here.
  const vary = pageVaryHeader({
    dataRepresentation: pageCacheVariant === "json",
    cacheOptedIn: true,
    deferred: hit.usesDefer,
    request,
    varyHeaders: cache.varyHeaders,
  });
  // Entries stored with compressed forms answer by `Accept-Encoding`, and the
  // response layer leaves an already-encoded body alone, so the header is set here.
  const encoding = pickStoredEncoding(request.header("accept-encoding"), hit.encoded);

  response.header(
    "Vary",
    hit.encoded === undefined ||
      (vary !== undefined && /(^|,\s*)accept-encoding\s*(,|$)/i.test(vary))
      ? vary
      : vary === undefined
        ? "Accept-Encoding"
        : `${vary}, Accept-Encoding`,
  );

  // The tag names the body, not its coding, so a revalidation answers 304
  // whichever coding the client accepts.
  const etag = hit.etag ?? pageCacheEtag(hit.body);

  response.header("ETag", etag);

  if (hit.status === 200 && ifNoneMatchSatisfied(request.header("if-none-match"), etag)) {
    await response.send("", 304);

    return outcome;
  }

  if (encoding !== undefined && hit.encoded?.[encoding] !== undefined) {
    response.header("Content-Encoding", encoding);
    response.setContentType(
      pageCacheVariant === "json" ? hit.contentType : "text/html; charset=utf-8",
    );
    await response.send(Buffer.from(hit.encoded[encoding]!, "base64"), hit.status);
  } else if (pageCacheVariant === "json") {
    response.setContentType(hit.contentType);
    await response.send(hit.body, hit.status);
  } else {
    await response.html(hit.body, hit.status);
  }

  return outcome;
}
