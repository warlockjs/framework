import { transform } from "esbuild";
import { describe, expect, it } from "vitest";
import { installHydrationSite } from "../client/hydrate-site";
import {
  href,
  isHtmlOnlyRoute,
  knownRouteNames,
  publishRouteTable,
  resetRouteTable,
} from "../routing/route-table";
import type { ClientPageEntry, ClientRouteComposition } from "../client/runtime/types";
import { validateClientRouteManifest } from "../client/runtime/manifest";
import type { DiscoveredPage, DiscoveredRoutablePage } from "./discover-pages";
import {
  CLIENT_REGISTRY_EXPORT_NAME,
  CLIENT_ROUTE_TABLE_EXPORT_NAME,
  DuplicateClientPageNameError,
  generateClientRegistry,
} from "./generate-client-registry";

/**
 * The emitted module is EXECUTED, not grepped: a generator test that only
 * string-matches its own output proves the generator agrees with itself and
 * nothing more. Every specifier the generator emits is a `data:` URL stub
 * module, so `import()` inside the emitted source resolves for real — which
 * makes a syntax error a failed test rather than a bundle-time surprise
 * somebody else discovers.
 */
function toDataUrl(source: string): string {
  return `data:text/javascript;base64,${Buffer.from(source, "utf-8").toString("base64")}`;
}

/** An identity-ish mapper: the specifier is a module that reports its own source file. */
function stubSpecifier(absoluteFilePath: string): string {
  return toDataUrl(
    `export const sourceFile = ${JSON.stringify(absoluteFilePath)};\n` +
      "export function register() {}\n" +
      "export default function Component() {}",
  );
}

async function importModule(specifier: string): Promise<Record<string, unknown>> {
  return import(/* @vite-ignore */ specifier);
}

async function evaluate(contents: string): Promise<readonly ClientPageEntry[]> {
  const { code } = await transform(contents, { loader: "ts", format: "esm" });
  const namespace = await importModule(toDataUrl(code));

  return validateClientRouteManifest(namespace[CLIENT_REGISTRY_EXPORT_NAME]);
}

function sourceFilesOf(composition: ClientRouteComposition) {
  return {
    Page: composition.Page.sourceFile,
    layouts: composition.layouts.map((layout) => layout.sourceFile),
    ...(Object.prototype.hasOwnProperty.call(composition, "App")
      ? { App: composition.App?.sourceFile }
      : {}),
  };
}

function aPage(overrides: Partial<DiscoveredRoutablePage> = {}): DiscoveredRoutablePage {
  return {
    type: "page",
    routeName: "main.home",
    routePath: "/",
    pageFile: "C:/app/src/web/main/home.page.tsx",
    webRoot: "C:/app/src/web",
    layouts: [],
    middlewareLayouts: [],
    ...overrides,
  };
}

const generate = (pages: readonly DiscoveredPage[]) =>
  generateClientRegistry({ pages, toImportSpecifier: stubSpecifier });

describe("generateClientRegistry", () => {
  it("emits a page with one layout, carrying discovery's name and path verbatim", async () => {
    const contents = generate([
      aPage({
        routeName: "products.list",
        routePath: "/products",
        pageFile: "C:/app/src/web/products/products.page.tsx",
        layouts: ["C:/app/src/web/products/layout.tsx"],
      }),
    ]);

    const [entry] = await evaluate(contents);

    expect(entry.type).toBe("page");
    expect(entry.name).toBe("products.list");
    expect(entry.path).toBe("/products");
    expect(sourceFilesOf(await entry.load())).toEqual({
      Page: "C:/app/src/web/products/products.page.tsx",
      layouts: ["C:/app/src/web/products/layout.tsx"],
    });
  });

  it("emits an empty layout chain for a page with no layouts", async () => {
    const [entry] = await evaluate(generate([aPage({ layouts: [] })]));
    const composition = await entry.load();

    expect(composition.layouts).toEqual([]);
    expect(composition.Page.sourceFile).toBe("C:/app/src/web/main/home.page.tsx");
  });

  it("includes App only when the page has an appFile", async () => {
    const withApp = await evaluate(generate([aPage({ appFile: "C:/app/src/web/root.tsx" })]));
    const withoutApp = await evaluate(generate([aPage()]));

    const composedWithApp = await withApp[0].load();
    const composedWithoutApp = await withoutApp[0].load();

    expect(composedWithApp.App?.sourceFile).toBe("C:/app/src/web/root.tsx");
    // Own key ABSENT, not `App: undefined` — the runtime validator rejects an
    // `App` key whose value is not a module namespace.
    expect(Object.prototype.hasOwnProperty.call(composedWithoutApp, "App")).toBe(false);
  });

  it("keeps `load` re-invocable: a second call yields an equivalent composition", async () => {
    const [entry] = await evaluate(
      generate([
        aPage({
          layouts: ["C:/app/src/web/main/layout.tsx"],
          appFile: "C:/app/src/web/root.tsx",
        }),
      ]),
    );

    const first = await entry.load();
    const second = await entry.load();

    expect(sourceFilesOf(second)).toEqual(sourceFilesOf(first));
    // The bundler/loader module cache is what makes memoisation unnecessary —
    // and memoisation is what would make the second call return undefined.
    expect(second.Page).toBe(first.Page);
    expect(second.layouts[0]).toBe(first.layouts[0]);
  });

  it("preserves the layout chain order, outermost first", async () => {
    const [entry] = await evaluate(
      generate([
        aPage({
          pageFile: "C:/app/src/web/users/account/settings.page.tsx",
          layouts: ["C:/app/src/web/users/layout.tsx", "C:/app/src/web/users/account/layout.tsx"],
        }),
      ]),
    );

    expect((await entry.load()).layouts.map((layout) => layout.sourceFile)).toEqual([
      "C:/app/src/web/users/layout.tsx",
      "C:/app/src/web/users/account/layout.tsx",
    ]);
  });

  it("retains real namespaces in registration order alongside default components", async () => {
    const [entry] = await evaluate(
      generate([
        aPage({
          pageFile: "C:/app/src/web/account.page.tsx",
          layouts: ["C:/app/src/web/layout.tsx", "C:/app/src/web/account/layout.tsx"],
          appFile: "C:/app/src/web/root.tsx",
        }),
      ]),
    );

    const composition = await entry.load();
    const modules = [composition.App!, ...composition.layouts, composition.Page];

    expect(modules.map((module) => module.sourceFile)).toEqual([
      "C:/app/src/web/root.tsx",
      "C:/app/src/web/layout.tsx",
      "C:/app/src/web/account/layout.tsx",
      "C:/app/src/web/account.page.tsx",
    ]);
    expect(modules.every((module) => typeof module.default === "function")).toBe(true);
    expect(modules.every((module) => typeof module.register === "function")).toBe(true);
    expect(
      modules.every((module) => Object.prototype.toString.call(module) === "[object Module]"),
    ).toBe(true);
  });

  it("preserves 404 and error entries on the ordinary client registry path", async () => {
    const entries = await evaluate(
      generate([
        aPage({
          routeName: "404",
          routePath: "/__warlock/not-found",
          pageFile: "C:/app/src/web/404.page.tsx",
        }),
        aPage({
          routeName: "error",
          routePath: "/__warlock/error",
          pageFile: "C:/app/src/web/error.page.tsx",
        }),
      ]),
    );

    expect(entries.map(({ name, path }) => ({ name, path }))).toEqual([
      { name: "404", path: "/__warlock/not-found" },
      { name: "error", path: "/__warlock/error" },
    ]);
  });

  it("preserves the order discovery gave, entry for entry", async () => {
    const entries = await evaluate(
      generate([
        aPage({ routeName: "b", routePath: "/b", pageFile: "C:/app/src/web/b.page.tsx" }),
        aPage({ routeName: "a", routePath: "/a", pageFile: "C:/app/src/web/a.page.tsx" }),
      ]),
    );

    expect(entries.map((entry) => entry.name)).toEqual(["b", "a"]);
  });

  it("throws a named error naming BOTH pages when two claim one route name", () => {
    const duplicate = () =>
      generate([
        aPage({ routeName: "main.home", pageFile: "C:/app/src/web/home.page.tsx" }),
        aPage({ routeName: "main.home", pageFile: "C:/app/src/web/index.page.tsx" }),
      ]);

    expect(duplicate).toThrow(DuplicateClientPageNameError);
    expect(duplicate).toThrow(/C:\/app\/src\/web\/home\.page\.tsx/);
    expect(duplicate).toThrow(/C:\/app\/src\/web\/index\.page\.tsx/);
    expect(duplicate).toThrow(/rename/i);
  });

  it("survives Windows backslashes and quotes in every emitted literal", async () => {
    const pageFile = 'D:\\app\\src\\web\\odd "name"\\home.page.tsx';
    const contents = generateClientRegistry({
      pages: [
        aPage({
          routeName: 'odd "name".home',
          routePath: '/odd "name"\\home',
          pageFile,
          layouts: ['D:\\app\\src\\web\\odd "name"\\layout.tsx'],
        }),
      ],
      toImportSpecifier: stubSpecifier,
    });

    const [entry] = await evaluate(contents);

    expect(entry.name).toBe('odd "name".home');
    expect(entry.path).toBe('/odd "name"\\home');
    expect((await entry.load()).Page.sourceFile).toBe(pageFile);
  });

  it("emits exactly the four contract keys per entry and nothing else", async () => {
    const [entry] = await evaluate(
      generate([aPage({ appFile: "C:/app/src/web/root.tsx", layouts: ["C:/app/l.tsx"] })]),
    );

    expect(Reflect.ownKeys(entry)).toEqual(["type", "name", "path", "load"]);
    expect(Reflect.ownKeys(await entry.load())).toEqual(["Page", "layouts", "App"]);
  });

  it("emits dynamic imports only — never a static import of a page", () => {
    const contents = generate([
      aPage({ layouts: ["C:/app/l.tsx"], appFile: "C:/app/src/web/root.tsx" }),
    ]);

    // The one static import the module is allowed is the type-only one, which
    // ships no code. Anything else would put every page in every download.
    // A STATIC import is `import` followed by anything but `(` — the dynamic
    // form is the only one allowed to name a page, a layout or the app root.
    for (const line of contents.split("\n")) {
      if (/^\s*import\s*[^(\s]/.test(line) || /^\s*import\s+/.test(line)) {
        expect(line).toMatch(/^import type /);
      }
    }

    expect(contents).toContain("import(");
  });

  it("emits a do-not-edit header with no reference that resolves outside this repo", async () => {
    const contents = generate([aPage()]);

    expect(contents.startsWith("//")).toBe(true);
    expect(contents.toLowerCase()).toMatch(/do not edit/);
    expect(contents.toLowerCase()).not.toMatch(/private-fixture|worker|room|@[a-z]+ said/);
    await expect(evaluate(contents)).resolves.toHaveLength(1);
  });

  it("publishes HTML-only named routes while retaining their build-time CSS imports", async () => {
    const contents = generate([
      aPage({ routeName: "article", routePath: "/article", hydrate: false }),
    ]);
    const { code } = await transform(contents, { loader: "ts", format: "esm" });
    const namespace = await importModule(toDataUrl(code));

    expect(namespace[CLIENT_ROUTE_TABLE_EXPORT_NAME]).toMatchObject({
      entries: [{ name: "article", path: "/article", hydrate: false }],
    });
    const pages = validateClientRouteManifest(namespace[CLIENT_REGISTRY_EXPORT_NAME]);
    await expect(pages[0]?.load()).resolves.toMatchObject({
      Page: { sourceFile: aPage().pageFile },
    });

    // The bootstrap publishes loader entries, then hydratePage installs the
    // generated descriptors before the first React render.
    publishRouteTable(pages, "hydration client entry");
    try {
      installHydrationSite({} as Document);
      expect(isHtmlOnlyRoute("article")).toBe(true);
    } finally {
      resetRouteTable();
    }
  });

  it("writes each route once when the registry already says everything", async () => {
    const contents = generate([
      aPage({ routeName: "main.pricing", routePath: "/plans-and-pricing" }),
      aPage({ routeName: "main.about", routePath: "/about" }),
    ]);

    expect(contents.split("/plans-and-pricing")).toHaveLength(2);

    const { code } = await transform(contents, { loader: "ts", format: "esm" });
    const namespace = await importModule(toDataUrl(code));
    const pages = validateClientRouteManifest(namespace[CLIENT_REGISTRY_EXPORT_NAME]);

    // The table published from the registry stays in place.
    publishRouteTable(pages, "hydration client entry");
    try {
      installHydrationSite({} as Document);
      expect(href("main.pricing")).toBe("/plans-and-pricing");
      expect(knownRouteNames()).toEqual(["main.pricing", "main.about"]);
    } finally {
      resetRouteTable();
    }
  });

  it("adds the site and HTML-only pages to one site's rows and writes out only other sites' rows", async () => {
    const landing = [
      aPage({ routeName: "landing.home", routePath: "/landing-home", site: "landing" }),
      aPage({ routeName: "landing.guide", routePath: "/guide", site: "landing", hydrate: false }),
    ];
    const contents = generateClientRegistry({
      pages: landing,
      routeTablePages: [
        ...landing,
        aPage({ routeName: "platform.home", routePath: "/dashboard", site: "platform" }),
      ],
      sites: { landing: { hosts: ["landing.test"] }, platform: { hosts: ["app.test"] } },
      toImportSpecifier: stubSpecifier,
    });
    const { code } = await transform(contents, { loader: "ts", format: "esm" });
    const namespace = await importModule(toDataUrl(code));

    expect(contents.split("/landing-home")).toHaveLength(2);
    expect(namespace[CLIENT_ROUTE_TABLE_EXPORT_NAME]).toEqual({
      entries: [
        { name: "landing.home", path: "/landing-home", site: "landing" },
        { name: "landing.guide", path: "/guide", hydrate: false, site: "landing" },
        { name: "platform.home", path: "/dashboard", site: "platform" },
      ],
      sites: { landing: { hosts: ["landing.test"] }, platform: { hosts: ["app.test"] } },
    });
  });

  it("emits a valid, empty registry for zero pages", async () => {
    expect(await evaluate(generate([]))).toEqual([]);
  });

  it("ships compact cross-site route names and fixed hosts without importing other-site pages", () => {
    const contents = generateClientRegistry({
      pages: [aPage({ routeName: "landing.home", site: "landing" })],
      routeTablePages: [
        aPage({ routeName: "landing.home", site: "landing" }),
        aPage({ routeName: "platform.home", routePath: "/dashboard", site: "platform" }),
      ],
      sites: { landing: { hosts: ["landing.test"] }, platform: { hosts: ["app.test"] } },
      toImportSpecifier: stubSpecifier,
    });

    expect(contents).toContain(CLIENT_ROUTE_TABLE_EXPORT_NAME);
    expect(contents).toContain('"name":"platform.home","path":"/dashboard","site":"platform"');
    expect(contents).not.toContain('C:/app/src/web/main/home.page.tsx"),\n        import');
  });

  describe("shared load factory", () => {
    /** A stub whose url survives the `?warlock-setup-register` suffix: the suffix lands in a trailing comment. */
    function commentTerminatedBody(body: string): string {
      return "data:text/javascript," + encodeURIComponent(`${body}\n//`);
    }

    function commentTerminatedSpecifier(absoluteFilePath: string): string {
      return commentTerminatedBody(
        `export const sourceFile = ${JSON.stringify(absoluteFilePath)};\n` +
          "export default function Component() {}",
      );
    }

    function manyPages(count: number): DiscoveredRoutablePage[] {
      return Array.from({ length: count }, (_, index) =>
        aPage({
          routeName: `main.page${index}`,
          routePath: `/page-${index}`,
          pageFile: `C:/app/src/web/main/page${index}/index.page.tsx`,
          setupFile: `C:/app/src/web/main/page${index}/index.setup.ts`,
          layouts: [
            "C:/app/src/web/main/layout.tsx",
            "C:/app/src/web/main/section/layout.tsx",
            `C:/app/src/web/main/page${index}/layout.tsx`,
          ],
          layoutSetupFiles: [undefined, "C:/app/src/web/main/section/layout.setup.ts", undefined],
          appFile: index % 2 === 0 ? "C:/app/src/web/root.tsx" : undefined,
        }),
      );
    }

    it("emits the load body once, not once per page", () => {
      const contents = generate(manyPages(12));

      expect(contents.match(/load: async/g)).toHaveLength(1);
      expect(contents.match(/const loadModule/g)).toHaveLength(1);
      expect(contents.match(/createEntry\(/g)).toHaveLength(12);
    });

    it("grows by little more than each page's own literals", () => {
      // The specifier mapper is the IDENTITY here on purpose: `stubSpecifier`
      // emits a whole base64 module per specifier, which would swamp the very
      // thing being measured.
      const sizeOf = (count: number) =>
        generateClientRegistry({ pages: manyPages(count), toImportSpecifier: (file) => file })
          .length;
      // A page's marginal cost is its name, path and import literals plus a
      // short call; a repeated closure body (~300 bytes of boilerplate) fails.
      const perPage = (sizeOf(40) - sizeOf(20)) / 20;
      const page = manyPages(1)[0]!;
      const literals = [
        page.routeName,
        page.routePath,
        page.pageFile,
        page.setupFile!,
        ...page.layouts,
        ...page.layoutSetupFiles!.filter((file) => file !== undefined),
      ].join("").length;

      expect(perPage).toBeLessThan(literals + 400);
      expect(sizeOf(40)).toBeLessThan(sizeOf(20) * 2);
    });

    it("keeps every import() specifier a string literal", () => {
      const contents = generateClientRegistry({
        pages: manyPages(6),
        toImportSpecifier: (file) => `/@fs/${file}`,
      });
      // Comment lines are not code: the header's own prose names `import()`.
      const code = contents
        .split("\n")
        .filter((line) => !line.trimStart().startsWith("//"))
        .join("\n");
      const calls = code.match(/import\(/g) ?? [];
      const literalCalls = code.match(/import\("(?:[^"\\]|\\.)*"\)/g) ?? [];

      // Every dynamic import (the type-only static one has no `(`) is `import("…")`.
      expect(calls.length).toBeGreaterThan(0);
      expect(literalCalls).toHaveLength(calls.length);
    });

    it("resolves every entry to the modules, layout order and App its page asked for", async () => {
      const pages = manyPages(8);
      const contents = generateClientRegistry({
        pages,
        toImportSpecifier: commentTerminatedSpecifier,
      });
      const entries = await evaluate(contents);

      expect(entries.map(({ name, path }) => ({ name, path }))).toEqual(
        pages.map((page) => ({ name: page.routeName, path: page.routePath })),
      );

      for (const [index, entry] of entries.entries()) {
        const composition = await entry.load();
        const page = pages[index]!;

        expect(composition.Page.sourceFile).toBe(page.pageFile);
        expect(composition.layouts.map((layout) => layout.sourceFile)).toEqual(page.layouts);
        expect(Object.prototype.hasOwnProperty.call(composition, "App")).toBe(
          page.appFile !== undefined,
        );
        expect(composition.App?.sourceFile).toBe(page.appFile);
      }
    });

    it("takes only `register` from a setup module, and nothing when it exports none", async () => {
      const bodies: Record<string, string> = {
        "C:/app/src/web/account.page.tsx":
          'export const sourceFile = "page";\nexport const register = "page register";\nexport default function P() {}',
        "C:/app/src/web/account.setup.ts":
          'export const register = "setup register";\nexport const sourceFile = "setup";',
        "C:/app/src/web/layout.tsx":
          'export const sourceFile = "layout";\nexport const register = "layout register";\nexport default function L() {}',
        "C:/app/src/web/layout.setup.ts": 'export const sourceFile = "layout setup";',
      };
      const [entry] = await evaluate(
        generateClientRegistry({
          pages: [
            aPage({
              pageFile: "C:/app/src/web/account.page.tsx",
              setupFile: "C:/app/src/web/account.setup.ts",
              layouts: ["C:/app/src/web/layout.tsx"],
              layoutSetupFiles: ["C:/app/src/web/layout.setup.ts"],
            }),
          ],
          toImportSpecifier: (file) => commentTerminatedBody(bodies[file]!),
        }),
      );
      const composition = await entry!.load();

      // `register` is the ONLY export the setup module contributes.
      expect(composition.Page.register).toBe("setup register");
      expect(composition.Page.sourceFile).toBe("page");
      // A setup module without `register` leaves the module's own in place.
      expect(composition.layouts[0]!.register).toBe("layout register");
      expect(composition.layouts[0]!.sourceFile).toBe("layout");
    });

    it("stays non-memoising across the shared factory", async () => {
      const [entry] = await evaluate(
        generate(
          manyPages(1).map((page) => ({
            ...page,
            setupFile: undefined,
            layoutSetupFiles: undefined,
          })),
        ),
      );

      expect(sourceFilesOf(await entry!.load())).toEqual(sourceFilesOf(await entry!.load()));
    });
  });
});
