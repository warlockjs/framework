import { requestContext } from "@warlock.js/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PageSite } from "../context";
import { defineLayoutData, type LayoutDataOptions, type LayoutDataScope } from "../layout-data";
import { LIVE_PAGE_REQUEST_HEADER } from "../live-page-data";
import { defer } from "../loaders/defer";
import { PageRedirectSignal } from "../session/page-redirect-signal";
import { createCoreHttp } from "./__fixtures__/core-http";
import type { PipelineLoaderContext } from "./execute-page-request.types";
import { foldLayoutLoaders } from "./fold-layout-loaders";
import { invalidatePageCache } from "./invalidate-page-cache";
import { beginLayoutLoaderCapture, endLayoutLoaderCapture } from "./layout-loader-capture";
import { loadPageCacheDriver } from "./page-cache-driver";
import {
  resetPageCacheStoreStateForTests,
  resolvePageCacheStoreDriver,
} from "./page-cache-store-driver";
import { createBufferedResponse, createLevelBuffer } from "./settle-page-response";

function context(
  options: {
    host?: string;
    locale?: string;
    path?: string;
    headers?: Record<string, string>;
    site?: PageSite;
    signal?: AbortSignal;
  } = {},
): PipelineLoaderContext {
  const path = options.path ?? "/articles";
  const { request } = createCoreHttp({
    url: path,
    headers: { host: options.host ?? "example.org", ...options.headers },
  });
  request.locale = options.locale ?? "en";

  return {
    request,
    response: createBufferedResponse(createLevelBuffer()),
    shared: {},
    route: { path, name: undefined, params: {} },
    signal: options.signal ?? new AbortController().signal,
    site: options.site,
  };
}

const cached = { cache: { key: "nav", tags: ["navigation"], ttl: 30 } } as const;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((pass, fail) => {
    resolve = pass;
    reject = fail;
  });
  return { promise, resolve, reject };
}

let closeStore: (() => Promise<void>) | undefined;

async function installCache() {
  const { cache, MemoryCacheDriver } = await loadPageCacheDriver();
  const driver = new MemoryCacheDriver();
  driver.setOptions({ ttl: 60 });
  await driver.connect();
  await cache.use(driver);
  const store = await resolvePageCacheStoreDriver();
  closeStore = async () => {
    resetPageCacheStoreStateForTests();
    await store.driver.disconnect();
    await cache.disconnect();
  };
  return store.driver;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await closeStore?.();
  closeStore = undefined;
});

describe("defineLayoutData", () => {
  it.each([
    null,
    { group: " " },
    { groups: "navigation" },
    { cache: null },
    { cache: { key: 42, ttl: 5, tags: ["nav"] } },
    { cache: { key: "nav", ttl: 0, tags: ["nav"] } },
    { cache: { key: "nav", ttl: 0.3, tags: ["nav"] } },
    { cache: { key: "nav", ttl: 30, tags: [] } },
    { cache: { key: "nav", ttl: 30, tags: new Array(1) } },
  ])("rejects invalid options %j", (options) => {
    expect(() => defineLayoutData(options as LayoutDataOptions, async () => 1)).toThrow(TypeError);
  });

  it("overlaps adjacent members, preserves data order and respects serial barriers", async () => {
    const order: string[] = [];
    const data = (name: string, group: string) =>
      defineLayoutData({ group }, async () => {
        order.push(name);
        await Promise.resolve();
        order.push(`${name} done`);
        return name;
      });
    const loader = foldLayoutLoaders(
      [
        data("a", "navigation"),
        data("b", "navigation"),
        () => order.push("ordinary"),
        data("c", "navigation"),
        data("d", "footer"),
      ],
      1,
    );
    const ctx = context();
    const values = new Array<unknown>(5);
    beginLayoutLoaderCapture(ctx, values);

    try {
      expect(await loader(ctx)).toBe("b");
      expect(values).toEqual(["a", "b", 5, "c", "d"]);
      expect(order).toEqual([
        "a",
        "b",
        "a done",
        "b done",
        "ordinary",
        "c",
        "c done",
        "d",
        "d done",
      ]);
    } finally {
      endLayoutLoaderCapture(ctx);
    }
  });

  it("preserves the earliest layout failure and skips later groups", async () => {
    const wait = deferred<string>();
    const later = vi.fn(() => "later");
    const loader = foldLayoutLoaders(
      [
        defineLayoutData({ group: "same" }, () => wait.promise),
        defineLayoutData({ group: "same" }, () => {
          throw new Error("inner");
        }),
        defineLayoutData({ group: "later" }, later),
      ],
      0,
    );
    const result = loader(context());

    wait.reject(new Error("outer"));
    await expect(result).rejects.toThrow("outer");
    expect(later).not.toHaveBeenCalled();
  });

  it("exposes only the selected site axes and hides ambient request state", async () => {
    const ctx = context({
      site: { key: "shop", host: "SHOP.example.org", tenantKey: "a", basePath: "/store" },
    });
    const { request, response } = createCoreHttp({ url: "/personal" });
    const loader = foldLayoutLoaders(
      [
        defineLayoutData({}, async (scope) => {
          await Promise.resolve();
          expect(requestContext.getRequest()).toBeUndefined();
          expect(requestContext.getResponse()).toBeUndefined();
          return scope;
        }),
      ],
      0,
    );

    await requestContext.run({ request, response }, async () => {
      expect(await loader(ctx)).toEqual({
        locale: "en",
        host: "shop.example.org",
        site: "shop",
        tenantKey: "a",
      });
      expect(requestContext.getRequest()).toBe(request);
    });
  });

  it("reuses data across routes and partitions keys by locale, host, site and tenant", async () => {
    await installCache();
    const read = vi.fn((scope: LayoutDataScope) => ({
      scope,
      date: new Date(0),
      absent: undefined,
    }));
    const loader = foldLayoutLoaders([defineLayoutData(cached, read)], 0);
    const site = { key: "shop", host: "example.org", tenantKey: "a", basePath: "/store" };
    const first = await loader(context());
    expect(await loader(context({ path: "/products" }))).toStrictEqual(first);
    expect(await loader(context({ host: "Example.ORG" }))).toStrictEqual(first);
    expect(read).toHaveBeenCalledTimes(1);

    await loader(context({ locale: "ar" }));
    await loader(context({ host: "other.example.org" }));
    await loader(context({ site }));
    await loader(context({ site: { ...site, key: "other" } }));
    await loader(context({ site: { ...site, tenantKey: "b" } }));
    expect(read).toHaveBeenCalledTimes(6);

    await invalidatePageCache(["navigation"]);
    await loader(context());
    await loader(context({ site }));
    expect(read).toHaveBeenCalledTimes(8);
  });

  it("bypasses credentials, auth-derived state and live refreshes without overwriting public data", async () => {
    await installCache();
    let value = 0;
    const read = vi.fn(() => value++);
    const loader = foldLayoutLoaders([defineLayoutData(cached, read)], 0);
    const authDerived = context();
    authDerived.request.locals.authDerived = true;
    const session = {
      ...context(),
      session: { user: { id: 1 }, model: null },
    } as PipelineLoaderContext;

    expect(await loader(context())).toBe(0);
    expect(await loader(context({ headers: { cookie: "locale=en" } }))).toBe(0);
    expect(await loader(context({ headers: { cookie: "sid=abc" } }))).toBe(1);
    expect(await loader(context({ headers: { cookie: "broken" } }))).toBe(2);
    expect(await loader(context({ headers: { authorization: "Bearer token" } }))).toBe(3);
    expect(await loader(context({ headers: { [LIVE_PAGE_REQUEST_HEADER]: "1" } }))).toBe(4);
    expect(await loader(authDerived)).toBe(5);
    expect(await loader(session)).toBe(6);
    expect(await loader(context())).toBe(0);
  });

  it("rechecks auth state before serving a hit when another loader resolves identity during lookup", async () => {
    const driver = await installCache();
    const loader = foldLayoutLoaders(
      [defineLayoutData(cached, vi.fn().mockReturnValueOnce("cached").mockReturnValue("fresh"))],
      0,
    );
    await expect(loader(context())).resolves.toBe("cached");

    const current = context();
    const get = driver.get.bind(driver);
    vi.spyOn(driver, "get").mockImplementationOnce(async (key) => {
      current.request.locals.authDerived = true;
      return get(key);
    });

    await expect(loader(current)).resolves.toBe("fresh");
    await expect(loader(context())).resolves.toBe("cached");
  });

  it.each([undefined, null, false, 0, ""])("reuses the cached %s result", async (value) => {
    await installCache();
    const read = vi.fn(() => value);
    const loader = foldLayoutLoaders([defineLayoutData(cached, read)], 0);

    expect(await loader(context())).toBe(value);
    expect(await loader(context())).toBe(value);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("does not cache deferred, response or failed callback results", async () => {
    await installCache();
    const ctx = context();
    const read = vi
      .fn<() => unknown>()
      .mockReturnValueOnce(defer({ title: "no" }))
      .mockReturnValueOnce(ctx.response.redirect("/login"))
      .mockRejectedValueOnce(new PageRedirectSignal("/login"))
      .mockRejectedValueOnce(new Error("load failed"))
      .mockReturnValue("ready");
    const loader = foldLayoutLoaders([defineLayoutData(cached, read)], 0);

    await expect(loader(ctx)).rejects.toThrow("callbacks must return data");
    await expect(loader(ctx)).rejects.toThrow("callbacks must return data");
    await expect(loader(ctx)).rejects.toThrow("Use layout middleware to redirect");
    await expect(loader(ctx)).rejects.toThrow("load failed");
    await expect(loader(ctx)).resolves.toBe("ready");
    await expect(loader(ctx)).resolves.toBe("ready");
    expect(read).toHaveBeenCalledTimes(5);
  });

  it("recovers from cache failures without calling the application twice", async () => {
    const driver = await installCache();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(driver, "get").mockRejectedValueOnce(new Error("read failure"));
    vi.spyOn(driver, "set").mockRejectedValueOnce(new Error("write failure"));
    const read = vi.fn(() => "value");
    const loader = foldLayoutLoaders([defineLayoutData(cached, read)], 0);

    await expect(loader(context())).resolves.toBe("value");
    expect(read).toHaveBeenCalledTimes(1);
    await expect(loader(context())).resolves.toBe("value");
    expect(read).toHaveBeenCalledTimes(2);
    await expect(loader(context())).resolves.toBe("value");
    await expect(loader(context())).resolves.toBe("value");
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("skips later groups and cache writes when the request aborts during a load", async () => {
    await installCache();
    const controller = new AbortController();
    const started = deferred<void>();
    const ready = deferred<string>();
    const read = vi.fn(() => {
      started.resolve();
      return ready.promise;
    });
    const later = vi.fn(() => "later");
    const loader = foldLayoutLoaders(
      [
        defineLayoutData({ ...cached, group: "first" }, read),
        defineLayoutData({ group: "later" }, later),
      ],
      0,
    );
    const result = loader(context({ signal: controller.signal }));
    await started.promise;
    controller.abort();
    ready.resolve("ready");

    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(later).not.toHaveBeenCalled();
    await expect(loader(context())).resolves.toBe("ready");
    expect(read).toHaveBeenCalledTimes(2);
  });
});
