import { AsyncLocalStorage } from "node:async_hooks";
import { registerHttpPlugins, router, type HttpContext } from "@warlock.js/core";
import { parse } from "devalue";
import Fastify from "fastify";
import { createElement } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PAYLOAD_SCRIPT_ID } from "../components/document-context";
import type { HydrationDocumentPayloadSource } from "../hydration-payload";
import { LIVE_PAGE_REQUEST_HEADER } from "../live-page-data";
import { defer } from "../loaders/defer";
import {
  PAGE_REFRESH_HEADER,
  PAGE_REFRESH_BASE_HEADER,
  PAGE_REFRESH_PARTIAL,
  PAGE_REFRESH_REVISION_HEADER,
  PAGE_REFRESH_UNCHANGED,
  isPageRefreshRevision,
  pageRefreshSignature,
} from "../page-refresh";
import { WARLOCK_DATA_REQUEST_HEADER, WARLOCK_DATA_REQUEST_VALUE } from "../routing/data-request";
import { createPageRouteHandler } from "./create-page-route-handler";
import type { PipelineStore } from "./execute-page-request.types";
import { connectPageContext } from "./page-context";

const PATH = "/__refresh_dashboard";
const HOST = "dashboard.test";

const server = Fastify();
const app = {};
const layout = { loader: () => ({ nav: "dashboard" }) };

let count: number;
let orders: number[];
let title: string;
let locale: string | undefined;
let linked: boolean;
let deferred: boolean;
let rotate: boolean;
let deny: boolean;
let loaderCalls: number;
let guardCalls: number;

const page = {
  default: () => createElement("main", null, "Dashboard"),
  config: {
    live: { tags: ["dashboard"] },
    refresh: { keys: ["count", "orders"], unchanged: true },
    middleware: [
      ({ request, response }: HttpContext) => {
        guardCalls++;
        if (locale !== undefined) request.locale = locale;
        if (rotate) response.cookie("session", "rotated");
        if (deny) return response.send("denied", 403);
      },
    ],
    metadata: () => ({ title }),
  },
  loader: () => {
    loaderCalls++;
    const data = { count, orders, chart: linked ? orders : { points: [1, 2, 3] } };
    return deferred ? defer({ ...data, count: Promise.resolve(count) }) : data;
  },
};

let pageModule = page;

function documentRequest() {
  return server.inject({ method: "GET", url: PATH, headers: { host: HOST } });
}

function dataRequest(url = PATH, headers: Record<string, string> = {}) {
  return server.inject({
    method: "GET",
    url,
    headers: {
      host: HOST,
      [WARLOCK_DATA_REQUEST_HEADER]: WARLOCK_DATA_REQUEST_VALUE,
      ...headers,
    },
  });
}

function refreshRequest(revision: string, operation = PAGE_REFRESH_UNCHANGED) {
  return {
    [LIVE_PAGE_REQUEST_HEADER]: "1",
    [PAGE_REFRESH_HEADER]: operation,
    [PAGE_REFRESH_REVISION_HEADER]: revision,
  };
}

async function baseline(): Promise<string> {
  const document = await documentRequest();
  expect(document.statusCode).toBe(200);
  const script = document.body.match(
    new RegExp(`<script id="${PAYLOAD_SCRIPT_ID}"[^>]*>(.*?)<\\/script>`),
  )?.[1];
  if (script === undefined) throw new Error("Missing document payload");
  const payload = parse(script) as HydrationDocumentPayloadSource;
  expect(isPageRefreshRevision(payload.refreshRevision)).toBe(true);
  return payload.refreshRevision!;
}

describe("page refresh over the real page pipeline", () => {
  let previousContext: ReturnType<typeof connectPageContext>;

  beforeAll(async () => {
    const storage = new AsyncLocalStorage<PipelineStore>();
    previousContext = connectPageContext({
      getStore: () => storage.getStore(),
      run: (store, run) => storage.run(store, run),
    });
    await registerHttpPlugins(server);
    router.get(
      PATH,
      createPageRouteHandler({
        path: PATH,
        name: "refresh.dashboard",
        appFile: "root",
        layoutFile: "layout",
        pageFile: "dashboard",
        hydrationClientModuleUrl: "/build/app-123.js",
        cache: { public: true, serverCache: true, maxAge: 60, tags: ["dashboard"] },
        loadModule: async (id) =>
          id === "dashboard" ? pageModule : id === "layout" ? layout : app,
        httpServer: server,
      }),
    );
    router.scan(server);
  });

  beforeEach(() => {
    pageModule = page;
    count = 7;
    orders = [1, 2, 3];
    title = "Dashboard";
    locale = undefined;
    linked = false;
    deferred = false;
    rotate = false;
    deny = false;
    loaderCalls = 0;
    guardCalls = 0;
  });

  afterAll(async () => {
    connectPageContext(previousContext);
    await server.close();
  });

  it("uses the document baseline after running middleware and loaders, with a private empty response", async () => {
    const revision = await baseline();
    const result = await dataRequest(PATH, refreshRequest(revision));
    expect(result.statusCode).toBe(204);
    expect(result.body).toBe("");
    expect(result.headers[PAGE_REFRESH_HEADER]).toBe(PAGE_REFRESH_UNCHANGED);
    expect(result.headers[PAGE_REFRESH_REVISION_HEADER]).toBe(revision);
    expect(result.headers["cache-control"]).toBe("private, no-store");
    expect(result.headers["x-warlock-cache"]).toBe("bypass");
    expect(loaderCalls).toBe(2);
    expect(guardCalls).toBe(2);
  });

  it("sends approved page fields and issues a new complete baseline", async () => {
    const revision = await baseline();
    count = 8;
    const partial = await dataRequest(PATH, refreshRequest(revision, "keys=count"));
    expect(partial.statusCode).toBe(200);
    expect(partial.headers[PAGE_REFRESH_HEADER]).toBe(PAGE_REFRESH_PARTIAL);
    expect(partial.headers[PAGE_REFRESH_BASE_HEADER]).toBe(pageRefreshSignature(revision));
    expect(partial.headers["cache-control"]).toBe("private, no-store");
    expect(partial.headers["x-warlock-cache"]).toBe("bypass");
    expect(parse(partial.body)).toEqual({ count: 8 });

    const next = partial.headers[PAGE_REFRESH_REVISION_HEADER];
    expect(isPageRefreshRevision(next)).toBe(true);
    expect(next).not.toBe(revision);
    expect((await dataRequest(PATH, refreshRequest(next as string))).statusCode).toBe(204);
  });

  it.each([
    [
      "unrequested data",
      () => {
        orders = [9];
      },
    ],
    [
      "metadata",
      () => {
        title = "New title";
      },
    ],
    [
      "locale",
      () => {
        locale = "ar";
      },
    ],
    [
      "shared references between fields",
      () => {
        linked = true;
      },
    ],
    [
      "an updated page module",
      () => {
        pageModule = { ...page };
      },
    ],
  ])("returns full data when %s changes", async (_detail, change) => {
    const revision = await baseline();
    count = 8;
    change();
    const response = await dataRequest(PATH, refreshRequest(revision, "keys=count"));
    expect(response.statusCode).toBe(200);
    expect(response.headers[PAGE_REFRESH_HEADER]).toBeUndefined();
    expect(parse(response.body)).toMatchObject({
      name: "refresh.dashboard",
      pageData: { count: 8 },
    });
  });

  it("cannot reuse a baseline across query, host or cookie changes", async () => {
    const revision = await baseline();
    const changed = await Promise.all([
      dataRequest(`${PATH}?filter=other`, refreshRequest(revision)),
      dataRequest(PATH, { ...refreshRequest(revision), host: "other.test" }),
      dataRequest(PATH, { ...refreshRequest(revision), cookie: "session=new" }),
    ]);

    for (const response of changed) {
      expect(response.statusCode).toBe(200);
      expect(response.headers[PAGE_REFRESH_HEADER]).toBeUndefined();
      expect(parse(response.body)).toMatchObject({ name: "refresh.dashboard" });
    }
  });

  it("honors permission failures and cookie writes", async () => {
    const revision = await baseline();
    rotate = true;
    const rotated = await dataRequest(PATH, refreshRequest(revision));
    expect(rotated.statusCode).toBe(200);
    expect(rotated.headers["set-cookie"]).toBeDefined();
    expect(rotated.headers[PAGE_REFRESH_HEADER]).toBeUndefined();

    deny = true;
    const denied = await dataRequest(PATH, refreshRequest(revision));
    expect(denied.statusCode).toBe(403);
    expect(denied.headers[PAGE_REFRESH_HEADER]).toBeUndefined();
  });

  it("falls back for deferred data, unapproved keys, and clients without negotiation", async () => {
    const revision = await baseline();
    const old = await dataRequest(PATH, { [LIVE_PAGE_REQUEST_HEADER]: "1" });
    const unapproved = await dataRequest(PATH, refreshRequest(revision, "keys=chart"));
    expect(old.statusCode).toBe(200);
    expect(unapproved.statusCode).toBe(200);
    expect(old.headers[PAGE_REFRESH_HEADER]).toBeUndefined();
    expect(unapproved.headers[PAGE_REFRESH_HEADER]).toBeUndefined();

    deferred = true;
    const result = await dataRequest(PATH, refreshRequest(revision));
    expect(result.statusCode).toBe(200);
    expect(result.headers[PAGE_REFRESH_REVISION_HEADER]).toBeUndefined();
    expect(parse(result.body)).toMatchObject({ deferred: ["count"], pageData: { count: 7 } });
  });
});
