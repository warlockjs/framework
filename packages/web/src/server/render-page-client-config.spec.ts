import config from "@mongez/config";
import { Response, type Request } from "@warlock.js/core";
import { createElement } from "react";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DefaultApp from "../components/default-app";
import { CLIENT_CONFIG_SCRIPT_ID } from "../client/runtime-config";
import { serializeHydrationPayload } from "./build-hydration-payload";
import { resetClientRuntimeConfig } from "./client-runtime-config";
import { resetDocumentHeadConfigForTests } from "./document-head-config";
import { connectPageContext, type PageRouteEntry } from "./execute-page-request";
import { renderPageRequest } from "./render-page";

let previousWeb: unknown;

beforeEach(() => {
  resetClientRuntimeConfig();
  resetDocumentHeadConfigForTests();
  previousWeb = config.get("web");
  connectPageContext({
    buildStore: (payload) => payload as never,
    getStore: () => undefined,
    run: async (_store, callback) => callback(),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  config.set("web", previousWeb);
  resetClientRuntimeConfig();
  resetDocumentHeadConfigForTests();
});

function entry(): PageRouteEntry {
  return {
    path: "/",
    name: "home",
    triple: {
      app: { default: DefaultApp },
      layout: {},
      page: { default: () => createElement("h1", null, "Hello") },
    },
  };
}

async function render(nonce?: string) {
  const rendered = await renderPageRequest("/", {
    routes: [entry()],
    createHttp: () => {
      const response = new Response();
      vi.spyOn(response, "header").mockReturnValue(response);
      return {
        request: { locale: "en", path: "/", method: "GET", nonce } as unknown as Request,
        response,
      };
    },
  });
  if (rendered instanceof Response) throw new Error("unexpected terminal response");
  let streamed = "";
  if (rendered.pipeableStream) {
    const output = new PassThrough();
    output.on("data", (chunk: Buffer) => {
      streamed += chunk.toString();
    });
    const ended = new Promise<void>((resolve, reject) => {
      output.on("end", resolve);
      output.on("error", reject);
    });
    rendered.pipeableStream.pipe(output);
    await ended;
  }
  return { ...rendered, streamed };
}

describe("renderPage: browser-applied config (web.prefetch, web.localePreference)", () => {
  it("embeds no client config script when every value is at its default", async () => {
    config.set("web", {});
    const rendered = await render();

    expect(rendered.streamed).not.toContain(CLIENT_CONFIG_SCRIPT_ID);
    expect(rendered.bundle?.document?.clientConfig).toBeUndefined();
  });

  it("embeds the values that differ from the defaults in a nonced JSON script", async () => {
    config.set("web", { prefetch: { hoverDelay: 10 }, localePreference: { maxAge: 600 } });
    const rendered = await render("n0nce");

    const script = rendered.streamed.match(
      new RegExp(`<script id="${CLIENT_CONFIG_SCRIPT_ID}"[^>]*>([^<]*)</script>`),
    );

    expect(script?.[0]).toContain('type="application/json"');
    expect(script?.[0]).toContain('nonce="n0nce"');
    expect(JSON.parse(script?.[1] ?? "")).toEqual({
      prefetch: { hoverDelay: 10 },
      localePreference: { maxAge: 600 },
    });
  });

  it("leaves the config out of client navigation data", async () => {
    config.set("web", { prefetch: { hoverDelay: 10 } });
    const rendered = await render();
    const bundle = rendered.bundle;

    if (bundle === undefined) throw new Error("missing bundle");
    expect(bundle.document?.clientConfig).toEqual({ prefetch: { hoverDelay: 10 } });
    expect(serializeHydrationPayload(bundle, "en")).not.toContain("hoverDelay");
  });

  it("fails the render with a TypeError naming an invalid key", async () => {
    config.set("web", { prefetch: { hoverDelay: -1 } });

    await expect(render()).rejects.toThrow(/web\.prefetch\.hoverDelay/);
  });
});

describe("renderPage: web.scripts and web.fontStylesheet", () => {
  it("reads them once per process", async () => {
    const get = vi.spyOn(config, "get");
    config.set("web", { scripts: { preloadPriority: "low" } });

    await render();
    await render();

    const reads = get.mock.calls.filter(
      ([key]) => key === "web.scripts" || key === "web.fontStylesheet",
    );
    expect(reads).toHaveLength(2);
  });

  it("rejects an invalid web.scripts.preloadPriority", async () => {
    config.set("web", { scripts: { preloadPriority: "urgent" } });

    await expect(render()).rejects.toThrow(/web\.scripts\.preloadPriority/);
  });
});
