import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import type { Manifest } from "vite";
import { describe, expect, it, vi } from "vitest";
import { measureClientBudgets } from "./client-budget-report";

async function fixture(): Promise<Manifest> {
  return JSON.parse(
    await readFile(new URL("./fixtures/budget-manifest.json", import.meta.url), "utf8"),
  );
}
const asset = (file: string) => Buffer.from(`${file}\n${"export const value = 42;".repeat(100)}`);
const bytes = (files: string[]) =>
  files.reduce((sum, file) => sum + gzipSync(asset(file)).length, 0);
const pages = [
  { page: "/", source: "page.tsx", entry: "hydration", modules: ["page.tsx", "layout.tsx"] },
];
const chunks = {
  "assets/page.js": [
    { id: "page.tsx", bytes: 200 },
    { id: "feature.ts", bytes: 600 },
  ],
  "assets/layout.js": [{ id: "layout.tsx", bytes: 100 }],
};

describe("client budget manifest traversal", () => {
  it("includes hydration, page and layouts; deduplicates static diamonds, CSS and cycles", async () => {
    const readAsset = vi.fn(async (file: string) => asset(file));
    const report = await measureClientBudgets({
      manifest: await fixture(),
      chunks,
      pages,
      readAsset,
    });
    const page = report.pages[0];
    expect(page?.js).toBe(
      bytes([
        "assets/entry.js",
        "assets/vendor.js",
        "assets/shared.js",
        "assets/page.js",
        "assets/layout.js",
      ]),
    );
    expect(page?.css).toBe(bytes(["assets/page.css", "assets/shared.css"]));
    expect(page?.dynamic).toEqual({
      js: bytes(["assets/other.js", "assets/chart.js"]),
      css: bytes(["assets/other.css", "assets/chart.css"]),
    });
    expect(page?.modules[0]).toEqual({ id: "feature.ts", bytes: 600 });
    // Module bytes are gzip, the same unit as the page totals; the report says so.
    expect(report.compression).toBe("gzip");
    expect(report.moduleCompression).toBe("gzip");
    expect(readAsset.mock.calls.filter(([file]) => file === "assets/shared.css")).toHaveLength(1);
    expect(page?.js).toBeLessThan(asset("assets/entry.js").length);
  });

  it("fails closed on missing imports, hydration entries and page modules", async () => {
    const manifest = await fixture();
    delete manifest["_vendor.js"];
    await expect(
      measureClientBudgets({ manifest, chunks, pages, readAsset: async (file) => asset(file) }),
    ).rejects.toThrow("missing chunk");
    await expect(
      measureClientBudgets({ manifest: {}, chunks, pages, readAsset: async (file) => asset(file) }),
    ).rejects.toThrow("hydration entry");
    await expect(
      measureClientBudgets({
        manifest: await fixture(),
        chunks: {},
        pages,
        readAsset: async (file) => asset(file),
      }),
    ).rejects.toThrow("locate module");
  });

  it("counts setup register projections when bundled and skips empty ones the bundler dropped", async () => {
    const setup = "page.setup.ts?warlock-setup-register";
    const withRegister = await measureClientBudgets({
      manifest: await fixture(),
      chunks: {
        ...chunks,
        "assets/page.js": [...(chunks["assets/page.js"] ?? []), { id: setup, bytes: 50 }],
      },
      pages: [
        {
          page: "/",
          source: "page.tsx",
          entry: "hydration",
          modules: ["page.tsx", "layout.tsx"],
          optionalModules: [setup],
        },
      ],
      readAsset: async (file) => asset(file),
    });
    expect(withRegister.pages[0]?.modules).toContainEqual({ id: setup, bytes: 50 });
    const dropped = await measureClientBudgets({
      manifest: await fixture(),
      chunks,
      pages: [
        {
          page: "/",
          source: "page.tsx",
          entry: "hydration",
          modules: ["page.tsx", "layout.tsx"],
          optionalModules: [setup],
        },
      ],
      readAsset: async (file) => asset(file),
    });
    expect(dropped.pages[0]?.js).toBe(withRegister.pages[0]?.js);
  });

  it("counts direct CSS at exact and suffixed source keys when their JS placeholders were removed", async () => {
    const setup = "src/web/guide.setup.ts?warlock-setup-register";
    const manifest: Manifest = {
      ...(await fixture()),
      "root.tsx": { file: "assets/root.css" },
      [`../app/${setup}`]: { file: "assets/setup.css", imports: ["_setup-dependency.css"] },
      "_setup-dependency.css": { file: "assets/setup-dependency.css" },
      "../app/src/web/style.css": { file: "assets/unrelated.css" },
    };
    const readAsset = vi.fn(async (file: string) => asset(file));
    const report = await measureClientBudgets({
      manifest,
      chunks: { ...chunks, "assets/removed-root.js": [{ id: "root.tsx", bytes: 0 }] },
      pages: [
        {
          ...pages[0]!,
          hydrate: false,
          modules: [...pages[0]!.modules, "root.tsx"],
          optionalModules: [setup, "empty.setup.ts?warlock-setup-register"],
        },
      ],
      readAsset,
    });
    const styles = [
      "assets/page.css",
      "assets/root.css",
      "assets/setup-dependency.css",
      "assets/setup.css",
      "assets/shared.css",
    ];
    expect(report.pages[0]).toMatchObject({
      files: styles,
      css: bytes(styles),
      js: 0,
      performance: { visit: { css: bytes(styles), js: 0 }, entryJs: 0 },
    });
    expect(readAsset).not.toHaveBeenCalledWith("assets/unrelated.css");
  });

  it("uses only the selected site's hydration entry", async () => {
    const manifest = await fixture();
    manifest["site.ts"] = { name: "hydration-shop", isEntry: true, file: "assets/site.js" };
    const report = await measureClientBudgets({
      manifest,
      chunks: {},
      pages: [{ page: "/shop", source: "shop.tsx", entry: "hydration-shop", modules: [] }],
      readAsset: async (file) => asset(file),
    });
    expect(report.pages[0]?.files).toEqual(["assets/site.js"]);
  });
});

it("separates fallback JS and deduplicates common entry assets in a successful visit", async () => {
  const report = await measureClientBudgets({
    manifest: await fixture(),
    chunks: { ...chunks, "assets/other.js": [{ id: "error.tsx", bytes: 900 }] },
    pages: [
      {
        ...pages[0]!,
        fallbackModules: ["error.tsx"],
        loaderLevels: ["app", "page"],
        estimate: {
          source: "page.tsx",
          path: "/",
          route: "home",
          locale: "en",
          sections: { routes: 14, translations: 123 },
          total: 137,
        },
      },
    ],
    readAsset: async (file) => asset(file),
  });
  const result = report.pages[0]!;
  expect(result.performance.visit.js).toBe(result.js - bytes(["assets/other.js"]));
  expect(result.performance.entryJs).toBe(
    bytes(["assets/entry.js", "assets/vendor.js", "assets/shared.js"]),
  );
  expect(result.modules[0]?.id).toBe("error.tsx");
  expect(result.performance.modules[0]?.id).toBe("feature.ts");
  expect(result.performance.payload).toEqual({ locale: "en", routes: 14, translations: 123 });
});

it("counts page CSS without a hydration entry, dynamic assets or JS for HTML-only pages", async () => {
  const manifest = await fixture();
  delete manifest["entry.ts"];
  const report = await measureClientBudgets({
    manifest,
    chunks,
    pages: [{ ...pages[0]!, hydrate: false }],
    readAsset: async (file) => asset(file),
  });
  expect(report.pages[0]).toMatchObject({
    js: 0,
    files: ["assets/page.css", "assets/shared.css"],
    dynamic: { js: 0, css: 0 },
    modules: [],
    performance: { hydration: "html-only", entryJs: 0 },
  });
});
