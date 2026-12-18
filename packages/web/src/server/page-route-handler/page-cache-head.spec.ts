import { beforeEach, describe, expect, it, vi } from "vitest";

const { getPageCacheEntry } = vi.hoisted(() => ({ getPageCacheEntry: vi.fn() }));

vi.mock("../page-cache-store", () => ({
  getPageCacheEntry,
  readPageCacheEntry: (key: string) => getPageCacheEntry(key),
  setPageCacheEntry: vi.fn(),
}));
vi.mock("@warlock.js/core", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  config: { get: () => undefined },
}));

import { resolvePageCacheHitOrMiss } from "./serve-page-cache-hit";

const cache = { public: true, maxAge: 60, serverCache: true } as never;
const BODY = "<!doctype html><html><body>cached</body></html>";

function reply() {
  const headers = new Map<string, string>();

  return {
    headers,
    header: vi.fn((name: string, value: string) => void headers.set(name, value)),
    html: vi.fn(async () => undefined),
    send: vi.fn(async () => undefined),
    setContentType: vi.fn(),
  };
}

async function lookup(method: string, credentialedRequest = false) {
  const response = reply();
  const outcome = await resolvePageCacheHitOrMiss({
    request: {
      method,
      path: "/landing",
      url: "/landing",
      query: {},
      locale: "en",
      header: (name: string) => (name === "host" ? "shop.test" : undefined),
    } as never,
    response: response as never,
    cache,
    credentialedRequest,
    pageCacheVariant: "html",
  });

  return { outcome, response };
}

beforeEach(() => {
  getPageCacheEntry.mockReset();
  getPageCacheEntry.mockResolvedValue({ body: BODY, status: 200, contentType: "text/html" });
});

describe("page cache and HEAD", () => {
  it("serves HEAD from the entry a GET stored, reporting a hit", async () => {
    const { outcome, response } = await lookup("HEAD");

    expect(outcome).toEqual({ served: true });
    expect(response.headers.get("x-warlock-cache")).toBe("hit");
    expect(response.html).toHaveBeenCalledWith(BODY, 200);
  });

  it("looks HEAD up under the same key as GET", async () => {
    await lookup("GET");
    await lookup("HEAD");

    expect(getPageCacheEntry).toHaveBeenCalledTimes(2);
    expect(getPageCacheEntry.mock.calls[0]?.[0]).toBe(getPageCacheEntry.mock.calls[1]?.[0]);
  });

  it("never stores after a HEAD miss", async () => {
    getPageCacheEntry.mockResolvedValue(undefined);

    const { outcome } = await lookup("HEAD");

    expect(outcome).toMatchObject({
      served: false,
      cacheHeaderValue: "miss",
      attemptStorageAfterRender: false,
    });
    expect((outcome as { cacheKey?: string }).cacheKey).toBeDefined();
  });

  it("refuses a HEAD from a credentialed request exactly as it refuses a GET", async () => {
    const { outcome } = await lookup("HEAD", true);

    expect(getPageCacheEntry).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ served: false, cacheHeaderValue: "bypass" });
  });

  it("leaves other methods unlooked-up", async () => {
    const { outcome } = await lookup("POST");

    expect(getPageCacheEntry).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ served: false, cacheHeaderValue: "miss", cacheKey: undefined });
  });
});
