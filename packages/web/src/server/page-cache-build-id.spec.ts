import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

/** The one store both builds read, as two deployments sharing a redis would. */
const { store } = vi.hoisted(() => ({ store: new Map<string, unknown>() }));

vi.mock("./page-cache-store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readPageCacheEntry: (key: string) => store.get(key),
}));

import type { PageCacheOptIn } from "../routing/route-identity";
import type { PageRouteHandlerOptions } from "./create-page-route-handler";
import {
  installPageRoutesFromManifest,
  type InstallPageRoutesFromManifestOptions,
} from "./install-page-routes-from-manifest";
import { computePageCacheKey } from "./page-cache-key";
import type { PageManifest } from "./page-manifest";
import { resolvePageCacheHitOrMiss } from "./page-route-handler/serve-page-cache-hit";

const cache: PageCacheOptIn = {
  serverCache: true,
  public: true,
  maxAge: 60,
  coalesce: false,
  tags: ["posts"],
};

const directories: string[] = [];

/** A client build output whose entry script has the given hashed name. */
function clientBuild(entryFile: string): string {
  const clientDir = fs.mkdtempSync(path.join(os.tmpdir(), "warlock-page-cache-build-"));
  directories.push(clientDir);
  fs.mkdirSync(path.join(clientDir, ".vite"));
  fs.writeFileSync(
    path.join(clientDir, ".vite", "manifest.json"),
    JSON.stringify({ "src/web/root.tsx": { file: entryFile, isEntry: true } }),
  );

  return clientDir;
}

afterAll(() => {
  for (const directory of directories) fs.rmSync(directory, { recursive: true, force: true });
});

/** The options a production start of `clientDir` builds the cached page's handler with. */
function startBuild(clientDir: string): PageRouteHandlerOptions {
  const built: PageRouteHandlerOptions[] = [];
  const manifest: PageManifest = {
    app: { module: { default: (): null => null }, sourceFile: "src/web/root.tsx" },
    pages: [
      {
        module: { config: { route: "/posts", cache }, default: (): null => null },
        sourceFile: "src/web/posts.page.tsx",
        layouts: [],
      },
    ],
  };

  installPageRoutesFromManifest({
    manifest,
    clientDir,
    hydrationClientModuleUrl: "/assets/entry.js",
    router: {
      get: vi.fn(),
      list: () => [],
    } as unknown as InstallPageRoutesFromManifestOptions["router"],
    createHandler: (options) => {
      built.push(options);
      return async () => undefined;
    },
  });

  return built.find((options) => options.pageFile === "src/web/posts.page.tsx")!;
}

function lookup(handler: PageRouteHandlerOptions & { clientBuildId?: string }) {
  return resolvePageCacheHitOrMiss({
    request: {
      method: "GET",
      path: "/posts",
      url: "/posts",
      query: {},
      locale: "en",
      header: (name: string) => (name === "host" ? "a.test" : undefined),
    } as never,
    response: {
      header: vi.fn(),
      html: vi.fn(),
      send: vi.fn(),
      setContentType: vi.fn(),
    } as never,
    cache,
    credentialedRequest: false,
    pageCacheVariant: "html",
    clientBuildId: handler.clientBuildId,
  });
}

/** Renders nothing: stores a page under the key this build missed on. */
async function cachePage(handler: PageRouteHandlerOptions) {
  const outcome = await lookup(handler);
  if (outcome.served) throw new Error("Expected a miss before storing.");
  store.set(outcome.cacheKey!, {
    body: "<html></html>",
    status: 200,
    contentType: "text/html",
    usesDefer: false,
  });
}

describe("page cache across client builds", () => {
  it("misses in build B for a page build A cached on the same store", async () => {
    store.clear();
    await cachePage(startBuild(clientBuild("assets/entry-aaaa.js")));

    const buildB = startBuild(clientBuild("assets/entry-bbbb.js"));

    await expect(lookup(buildB)).resolves.toMatchObject({
      served: false,
      cacheHeaderValue: "miss",
    });
  });

  it("hits for another process or host running the same build", async () => {
    store.clear();
    await cachePage(startBuild(clientBuild("assets/entry-aaaa.js")));

    const sameBuild = startBuild(clientBuild("assets/entry-aaaa.js"));

    await expect(lookup(sameBuild)).resolves.toMatchObject({ served: true });
  });

  it("leaves the key unchanged without a build id, as in development", () => {
    const input = {
      host: "a.test",
      path: "/posts",
      query: {},
      locale: "en",
      variant: "html",
    } as const;

    expect(computePageCacheKey(input)).toBe("a.test/posts?|en|html");
    expect(computePageCacheKey({ ...input, buildId: "abc" })).toBe(
      "a.test/posts?|en|html|build=abc",
    );
  });
});
