import { AsyncLocalStorage } from "node:async_hooks";
import { isIP } from "node:net";
import type { FastifyInstance, Request } from "@warlock.js/core";
import { WARLOCK_DATA_REQUEST_HEADER, WARLOCK_DATA_REQUEST_VALUE } from "../routing/data-request";
import type { PageCacheOptIn } from "../routing/route-identity";
import type { PageCacheVariant } from "./page-cache-key";
import { readPageCacheRenderWaitTimeout } from "./page-cache-config";
import { pageCacheInvalidationGeneration, type StoredPageCacheEntry } from "./page-cache-store";

// fixed: bounds the memory of the in-flight map; a cap this size is never reached by honest traffic
const MAX_FLIGHTS = 1_000;
// fixed: background refreshes re-run whole page renders, so their count is bounded by design
const MAX_REFRESHES = 16;

type FinishRender = (stored: boolean) => void;
type RenderFlight =
  | { wait: Promise<boolean>; finish?: never }
  | { wait?: never; finish?: FinishRender };
const active = new WeakMap<PageCacheOptIn, Map<string, Promise<boolean>>>();
let flightCount = 0;

// A follower can re-read the cache after a successful write. It never uses the
// producer's response or request state, and it still runs its own middleware.
export function claimPageRender(cache: PageCacheOptIn, key: string): RenderFlight {
  const map = active.get(cache) ?? new Map<string, Promise<boolean>>();
  const running = map.get(key);
  if (running !== undefined) return { wait: running };
  if (flightCount >= MAX_FLIGHTS) return {};

  let resolve!: FinishRender;
  const done = new Promise<boolean>((complete) => {
    resolve = complete;
  });
  const timer = setTimeout(() => finish(false), readPageCacheRenderWaitTimeout());
  timer.unref();
  function finish(stored: boolean) {
    if (map.get(key) !== done) return;

    clearTimeout(timer);
    map.delete(key);
    flightCount--;
    resolve(stored);
  }
  active.set(cache, map);
  map.set(key, done);
  flightCount++;
  return { finish };
}

export type PageCacheRefresh = {
  cache: PageCacheOptIn;
  key: string;
  entry: StoredPageCacheEntry;
  generation: number;
  signal: AbortSignal;
  protocol: string;
  host: string;
  ip: string;
  clientIp: string;
  request?: Request;
  pendingRender?: Promise<void>;
};

// Only a locally initiated refresh has this context. Nested requests issued
// by its middleware or loaders cannot take ownership of the refresh.
const refreshContext = new AsyncLocalStorage<PageCacheRefresh>();
const refreshing = new WeakMap<FastifyInstance, Set<string>>();
let refreshCount = 0;

export function currentPageRefresh(request: Request): PageCacheRefresh | undefined {
  const refresh = refreshContext.getStore();
  if (refresh === undefined) return undefined;
  refresh.request ??= request;
  return refresh.request === request ? refresh : undefined;
}

export function trackPageRefreshRender(refresh: PageCacheRefresh): FinishRender {
  let finish!: () => void;
  refresh.pendingRender = new Promise<void>((complete) => {
    finish = complete;
  });
  return finish;
}

export function refreshStalePage(options: {
  server: FastifyInstance;
  request: Request;
  cache: PageCacheOptIn;
  key: string;
  variant: PageCacheVariant;
  entry: StoredPageCacheEntry;
  generation: number;
}): void {
  const { server, request, cache, key, variant, entry, generation } = options;
  const activeKeys = refreshing.get(server) ?? new Set<string>();
  if (activeKeys.has(key) || refreshCount >= MAX_REFRESHES || refreshContext.getStore()) return;
  if (generation !== pageCacheInvalidationGeneration()) return;

  const url = request.baseRequest.raw.url;
  if (!url || !/^\/(?!\/)/.test(url) || url.includes("\\")) return;
  // Injection normalizes URLs. Skip a target that would dispatch at a
  // different pathname or with different query bytes.
  const parsed = new URL(url, "http://localhost");
  if (parsed.pathname + parsed.search !== url) return;

  const remoteAddress = request.baseRequest.raw.socket?.remoteAddress;
  const { host } = request.baseRequest;
  const { ip, protocol } = request;
  const clientIp = request.detectIp();
  if (!remoteAddress || !isIP(remoteAddress) || !isIP(ip) || !isIP(clientIp)) return;
  if (!host || /[\s,/\\@?#]/.test(host) || (protocol !== "http" && protocol !== "https")) return;

  // Carry resolved public request information. Build any proxy metadata
  // from these values, using the original socket peer for trustProxy checks.
  const headers: Record<string, string> = { host, locale: request.locale };
  if (protocol === "https") headers["x-forwarded-proto"] = protocol;
  if (ip !== remoteAddress) headers["x-forwarded-for"] = ip;
  if (variant === "json") headers[WARLOCK_DATA_REQUEST_HEADER] = WARLOCK_DATA_REQUEST_VALUE;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), readPageCacheRenderWaitTimeout());
  timer.unref();
  activeKeys.add(key);
  refreshing.set(server, activeKeys);
  refreshCount++;

  const refresh: PageCacheRefresh = {
    cache,
    key,
    entry,
    generation,
    signal: controller.signal,
    protocol,
    host,
    ip,
    clientIp,
  };
  void refreshContext.run(refresh, async () => {
    try {
      await server.inject({
        method: "GET",
        url,
        headers,
        remoteAddress,
        signal: controller.signal,
      });
    } catch {
      // A later stale request can retry. The hard TTL still applies.
    } finally {
      await refresh.pendingRender;
      clearTimeout(timer);
      activeKeys.delete(key);
      refreshCount--;
    }
  });
}
