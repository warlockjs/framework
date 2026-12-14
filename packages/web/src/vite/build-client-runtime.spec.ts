import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { setupRegistrationModuleId } from "../build/page-setup-file";
import { earlyHintLinks } from "../server/early-hints";
import {
  resolveHydrationClientModulePreloadUrls,
  resolveSiteHydrationClientModulePreloadUrls,
  routeModulePreloadUrls,
} from "../server/hydration-client-url";
import { VENDOR_REACT_CHUNK_NAME, WARLOCK_RUNTIME_CHUNK_NAME } from "./build-client";
import { buildWarlockHydrationClient } from "./index";

const WEB_ROOT = path.resolve(__dirname, "../..");
const ROOT = "export default function Root({ children }) { return children; }";
const PAGE = `import { useState } from "react";
  export default function Page() {
    const [count, setCount] = useState(0);
    return <button onClick={() => setCount(count + 1)}>Count {count}</button>;
  }`;
const SETUPS = [
  "src/web/root.setup.ts",
  "src/web/catalog/layout.setup.ts",
  "src/web/catalog/home.setup.ts",
];
const SINGLE_SITE_FILES = {
  "src/web/root.tsx": ROOT,
  "src/web/catalog/layout.tsx": ROOT,
  "src/web/catalog/home.page.tsx": PAGE,
  "src/web/catalog/other.page.tsx": PAGE.replace("Count {", "Other {"),
  ...Object.fromEntries(
    [...SETUPS, "src/web/catalog/other.setup.ts"].map((file) => [
      file,
      `export function register() { console.log(${JSON.stringify(file)}); }`,
    ]),
  ),
};

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const dir of temporaryDirectories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeApp(files: Record<string, string>): string {
  const appRoot = mkdtempSync(path.join(tmpdir(), "warlock-runtime-chunks-"));
  temporaryDirectories.push(appRoot);
  for (const [file, contents] of Object.entries(files)) {
    const fullPath = path.join(appRoot, file);
    mkdirSync(path.dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, contents);
  }
  return appRoot;
}

async function buildApp(
  appRoot: string,
  options: Pick<Parameters<typeof buildWarlockHydrationClient>[0], "chunks" | "sites"> = {},
) {
  const outDir = path.join(appRoot, "dist", "client");
  const build = await buildWarlockHydrationClient({
    appRoot,
    webRoot: WEB_ROOT,
    outDir,
    resolveAliases: [
      { find: "web", replacement: WEB_ROOT },
      {
        find: "@warlock.js/web/client/runtime",
        replacement: path.join(WEB_ROOT, "src/client/runtime"),
      },
    ],
    ...options,
  });
  const outputs = Array.isArray(build.output) ? build.output : [build.output];
  const chunks = outputs.flatMap(({ output }) => output).filter((file) => file.type === "chunk");
  const manifest = JSON.parse(readFileSync(build.manifestPath, "utf8")) as Record<
    string,
    { file: string; imports?: string[]; dynamicImports?: string[] }
  >;
  const asset = (name: string) => {
    const entry = Object.values(manifest).find((item) => item.file.startsWith(`assets/${name}-`));
    if (entry === undefined) throw new Error(`Missing emitted ${name} chunk`);
    return entry;
  };
  const source = (file: string) => readFileSync(path.join(outDir, file), "utf8");
  return { outDir, chunks, manifest, asset, source };
}

function expectAcyclicStaticImports(manifest: Awaited<ReturnType<typeof buildApp>>["manifest"]) {
  const visited = new Set<string>();
  const active = new Set<string>();
  const visit = (key: string) => {
    expect(active.has(key), `circular static import at ${key}`).toBe(false);
    if (visited.has(key)) return;
    visited.add(key);
    active.add(key);
    for (const imported of manifest[key]?.imports ?? []) visit(imported);
    active.delete(key);
  };
  for (const key of Object.keys(manifest)) visit(key);
}

function expectReactInVendorOnly(chunks: Awaited<ReturnType<typeof buildApp>>["chunks"]) {
  const reactChunks = chunks.filter(({ moduleIds }) =>
    moduleIds.some((id) => /[\\/]node_modules[\\/]react[\\/]/.test(id)),
  );
  expect(reactChunks.map(({ name }) => name)).toEqual([VENDOR_REACT_CHUNK_NAME]);
}

describe("the production hydration runtime", () => {
  it.each([undefined, "merged"] as const)(
    "keeps React and runtime files stable after a page edit (%s)",
    async (chunks) => {
      const app = makeApp(SINGLE_SITE_FILES);
      const first = await buildApp(app, { chunks });
      const runtime = first.asset(WARLOCK_RUNTIME_CHUNK_NAME);
      const vendor = first.asset(VENDOR_REACT_CHUNK_NAME);
      const registry = first.asset("hydration");
      const runtimeSource = first.source(runtime.file);
      const vendorSource = first.source(vendor.file);
      const home = first.asset("home.page").file;

      expectAcyclicStaticImports(first.manifest);
      expectReactInVendorOnly(first.chunks);
      expect(runtime.dynamicImports ?? []).toEqual([]);
      expect(registry.dynamicImports?.length).toBeGreaterThan(0);
      expect(runtimeSource.length).toBeGreaterThan(first.source(registry.file).length * 5);

      const entryPreloadUrls = resolveHydrationClientModulePreloadUrls({ clientDir: first.outDir });
      expect(entryPreloadUrls).toEqual(
        expect.arrayContaining([`/${registry.file}`, `/${runtime.file}`, `/${vendor.file}`]),
      );
      expect(entryPreloadUrls[0]).toBe(`/${registry.file}`);
      const setupIds = SETUPS.map(setupRegistrationModuleId);
      const routePreloadUrls = routeModulePreloadUrls({
        clientDir: first.outDir,
        sourceFiles: [
          "src/web/root.tsx",
          "src/web/catalog/layout.tsx",
          "src/web/catalog/home.page.tsx",
          ...setupIds,
        ],
        entryPreloadUrls,
        hydrationClientModuleUrl: `/${registry.file}`,
      });
      const setupFiles = setupIds.map((id) => {
        const entry = Object.entries(first.manifest).find(([key]) => key.endsWith(`/${id}`));
        expect(entry, `Vite's projected module for ${id}`).toBeDefined();
        return entry![1].file;
      });
      expect(routePreloadUrls).toEqual(
        expect.arrayContaining([`/${home}`, ...setupFiles.map((file) => `/${file}`)]),
      );
      expect(routePreloadUrls?.some((url) => url.includes("other"))).toBe(false);
      const hints = earlyHintLinks({
        hydrationClientModuleUrl: `/${registry.file}`,
        hydrationClientModulePreloadUrls: routePreloadUrls,
      });
      expect(hints.filter((link) => link.startsWith(`</${registry.file}>`))).toHaveLength(1);
      expect(hints).toEqual(
        expect.arrayContaining(setupFiles.map((file) => `</${file}>; rel=modulepreload`)),
      );

      writeFileSync(
        path.join(app, "src/web/catalog/other.page.tsx"),
        PAGE.replace("Count {", "Changed page {"),
      );
      const second = await buildApp(app, { chunks });
      expect(second.source(runtime.file)).toBe(runtimeSource);
      expect(second.source(vendor.file)).toBe(vendorSource);
      expect(second.asset("home.page").file).toBe(home);
      expect(second.asset("hydration").file).not.toBe(registry.file);
    },
    30_000,
  );

  it("keeps single mode in one JavaScript file with dynamic imports inlined", async () => {
    const result = await buildApp(makeApp(SINGLE_SITE_FILES), { chunks: "single" });
    expect(result.chunks.map(({ name }) => name)).toEqual(["hydration"]);
    expect(resolveHydrationClientModulePreloadUrls({ clientDir: result.outDir })).toEqual([
      `/${result.asset("hydration").file}`,
    ]);
  }, 30_000);

  it("shares the runtime across sites and preloads only the selected entry", async () => {
    const app = makeApp({
      "src/web/$sites/shop/root.tsx": ROOT,
      "src/web/$sites/shop/cart.page.tsx": PAGE,
      "src/web/$sites/admin/root.tsx": ROOT,
      "src/web/$sites/admin/reports.page.tsx": PAGE.replace("Count {", "Reports {"),
    });
    const sites = { shop: { hosts: ["shop.test"] }, admin: { hosts: ["admin.test"] } };
    const result = await buildApp(app, { sites });
    expectAcyclicStaticImports(result.manifest);
    expectReactInVendorOnly(result.chunks);
    const { admin, shop } = resolveSiteHydrationClientModulePreloadUrls({
      clientDir: result.outDir,
      sites: Object.keys(sites),
    });
    const runtime = result.asset(WARLOCK_RUNTIME_CHUNK_NAME).file;
    expect(admin).toContain(`/${runtime}`);
    expect(shop).toContain(`/${runtime}`);
    expect(admin?.[0]).toBe(`/${result.asset("hydration-admin").file}`);
    expect(shop?.[0]).toBe(`/${result.asset("hydration-shop").file}`);
    expect(admin?.some((url) => /shop|cart\.page|reports\.page/.test(url))).toBe(false);
    expect(shop?.some((url) => /admin|cart\.page|reports\.page/.test(url))).toBe(false);
  }, 30_000);
});
