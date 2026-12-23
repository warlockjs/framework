import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DiscoveredPage } from "../build/discover-pages";
import type { ClientChunksOption, MergedChunkPage } from "./client-chunk-mode";
import { buildWarlockHydrationClient } from "./index";
import { classifyPages, mergedClassGroups, type ChunkingContext } from "./merged-chunk-classes";

const WEB_ROOT = path.resolve(__dirname, "../..");

const routable = (name: string, extra: Partial<DiscoveredPage> = {}): DiscoveredPage =>
  ({
    type: "page",
    routeName: name,
    routePath: `/${name}`,
    pageFile: `/app/src/web/${name}.page.tsx`,
    webRoot: "/app/src/web",
    layouts: [],
    middlewareLayouts: [],
    ...extra,
  }) as DiscoveredPage;

describe("classifyPages", () => {
  it("describes each page to pageClass and joins the classes of a layout two pages share", () => {
    const seen: MergedChunkPage[] = [];
    const layouts = ["/app/src/web/layout.tsx"];
    const classes = classifyPages(
      [
        routable("home", { layouts }),
        routable("profile", { layouts, guard: "user", site: "main" }),
        { type: "error", pageFile: "/app/src/web/error.page.tsx", webRoot: "/app/src/web" },
        routable("not-found", { pageFile: "/app/src/web/404.page.tsx" }),
      ],
      "/app",
      (page) => {
        seen.push(page);
        return page.guard === "user" ? "member" : "public";
      },
    );
    const classesOf = (module: string) =>
      classes.roots.find((root) => root.module === module)?.classes;

    expect(seen).toEqual([
      { name: "home", path: "/home", file: "src/web/home.page.tsx" },
      {
        name: "profile",
        path: "/profile",
        file: "src/web/profile.page.tsx",
        guard: "user",
        site: "main",
      },
    ]);
    expect(classes.names).toEqual(["member", "public"]);
    expect(classesOf("/app/src/web/home.page.tsx")).toEqual(["public"]);
    expect(classesOf("/app/src/web/layout.tsx")).toEqual(["public", "member"]);
    expect(classesOf("/app/src/web/error.page.tsx")).toEqual(["member", "public"]);
    expect(classesOf("/app/src/web/404.page.tsx")).toEqual(["member", "public"]);
  });

  it.each([undefined, "", "a/b", 3])("rejects the class name %j and names the page", (name) => {
    expect(() => classifyPages([routable("home")], "/app", () => name as string)).toThrow(
      /chunks\.pageClass.*"home" \(src\/web\/home\.page\.tsx\)/,
    );
  });
});

describe("mergedClassGroups", () => {
  const graph: Record<string, { static?: string[]; dynamic?: string[] }> = {
    entry: { static: ["registry", "runtime"] },
    registry: { static: ["preload-helper"], dynamic: ["public", "member", "admin"] },
    public: { static: ["everywhere"] },
    member: { static: ["account", "preload-helper"], dynamic: ["account-chart"] },
    admin: { static: ["account"] },
    account: { static: ["everywhere"] },
    runtime: { static: ["runtime-helper"] },
  };
  const context: ChunkingContext = {
    getModuleInfo: (id) => ({
      importedIds: graph[id]?.static ?? [],
      dynamicallyImportedIds: graph[id]?.dynamic ?? [],
    }),
  };
  const merged = { minSize: 20, maxSize: 300, minShareCount: 2 };
  const groups = mergedClassGroups({
    classes: {
      names: ["admin", "member", "public"],
      roots: ["admin", "member", "public"].map((name) => ({ module: name, classes: [name] })),
    },
    merged,
    entryModules: ["entry"],
    everyClassModules: ["runtime"],
  });
  const groupOf = (id: string) => {
    const names = groups.map(({ name }) => name(id, context));
    const index = names.findIndex((name) => name !== undefined);
    return { index, name: names[index] };
  };

  it("names a module after the set of classes that reach it, widest set first", () => {
    expect(groupOf("everywhere")).toEqual({ index: 0, name: "shared" });
    expect(groupOf("account")).toEqual({ index: 1, name: "shared-admin-member" });
    expect(groupOf("account-chart")).toEqual({ index: 2, name: "shared-member" });
  });

  it("gives every class what the entry loads statically, not the pages it names", () => {
    expect(groupOf("preload-helper").name).toBe("shared");
    expect(groupOf("runtime-helper").name).toBe("shared");
    expect(groupOf("member").name).toBe("shared-member");
  });

  it("lets every class load a module no page reaches", () => {
    expect(groupOf("plugin-module").name).toBe("shared");
  });

  it("drops the minimum size of sets that narrower ones depend on", () => {
    expect(groups.map(({ minSize }) => minSize)).toEqual([0, 0, 20]);
    expect(
      groups.every(({ maxSize, minShareCount }) => maxSize === 300 && minShareCount === 2),
    ).toBe(true);
  });
});

describe("a merged client build with page classes", () => {
  const apps: string[] = [];
  const ROOT = "export default function Root({ children }) { return children; }";
  const MARKERS = { member: "member-only-module", every: "every-class-module" };
  // Long enough for the merged group's minimum size to be met by the member module alone.
  const filler = (marker: string, length: number) =>
    JSON.stringify(
      Array.from({ length }, (_, index) => `${marker}-${(index * 7919).toString(36)}`).join(" "),
    );
  const page = (title: string, imports: string) => `${imports}
    export default function Page() { return <p>${title}{use()}</p>; }`;
  const FILES = {
    "src/web/root.tsx": ROOT,
    "src/web/home.page.tsx": page("home", 'import { every as use } from "../shared/every";'),
    "src/web/about.page.tsx": page("about", 'import { every as use } from "../shared/every";'),
    "src/web/account/layout.tsx": ROOT,
    "src/web/account/profile.page.tsx": page(
      "profile",
      'import { member as use } from "../../shared/member";',
    ),
    "src/web/account/orders.page.tsx": page(
      "orders",
      'import { member as use } from "../../shared/member";',
    ),
    "src/shared/every.ts": `const text = ${filler(MARKERS.every, 40)};
      export const every = () => text.length + text;`,
    "src/shared/member.ts": `import { every } from "./every";
      const text = ${filler(MARKERS.member, 2000)};
      export const member = () => every() + text;`,
  };

  function makeApp(): string {
    const appRoot = mkdtempSync(path.join(tmpdir(), "warlock-page-classes-"));
    apps.push(appRoot);
    for (const [file, contents] of Object.entries(FILES)) {
      const fullPath = path.join(appRoot, file);
      mkdirSync(path.dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, contents);
    }
    return appRoot;
  }

  async function filesOfPages(chunks: ClientChunksOption) {
    const appRoot = makeApp();
    const outDir = path.join(appRoot, "dist", "client");
    const { manifestPath } = await buildWarlockHydrationClient({
      appRoot,
      webRoot: WEB_ROOT,
      outDir,
      chunks,
      resolveAliases: [
        { find: "web", replacement: WEB_ROOT },
        {
          find: "@warlock.js/web/client/runtime",
          replacement: path.join(WEB_ROOT, "src/client/runtime"),
        },
        { find: /^@warlock\.js\/web$/, replacement: path.join(WEB_ROOT, "src/index.ts") },
      ],
    });
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<
      string,
      { file: string; imports?: string[]; isEntry?: boolean }
    >;

    /** Everything a document of `pageFile` downloads: the entry, root, layouts, page and their static imports. */
    return (pageFile: string, modules: string[] = []) => {
      const files = new Set<string>();
      const visit = (key: string) => {
        const chunk = manifest[key]!;
        if (files.has(chunk.file)) return;
        files.add(chunk.file);
        for (const imported of chunk.imports ?? []) visit(imported);
      };
      const wanted = [pageFile, "src/web/root.tsx", ...modules];
      for (const [key, chunk] of Object.entries(manifest)) {
        if (chunk.isEntry === true || wanted.some((file) => key.endsWith(file))) visit(key);
      }
      return [...files].map((file) => readFileSync(path.join(outDir, file), "utf8")).join("\n");
    };
  }

  let plain: Awaited<ReturnType<typeof filesOfPages>>;
  let classed: Awaited<ReturnType<typeof filesOfPages>>;

  beforeAll(async () => {
    plain = await filesOfPages("merged");
    classed = await filesOfPages({
      mode: "merged",
      pageClass: ({ path: route }) => (route.startsWith("/account") ? "member" : "public"),
    });
  }, 60_000);

  afterAll(() => {
    for (const appRoot of apps) rmSync(appRoot, { recursive: true, force: true });
  });

  it("packs a member-only module into a public page's chunk without classes", () => {
    expect(plain("home.page.tsx")).toContain(MARKERS.member);
  });

  it("keeps a member-only module out of everything a public page loads", () => {
    for (const file of ["home.page.tsx", "about.page.tsx"]) {
      expect(classed(file)).not.toContain(MARKERS.member);
      expect(classed(file)).toContain(MARKERS.every);
    }
  });

  it("still gives member pages both modules", () => {
    for (const file of ["account/profile.page.tsx", "account/orders.page.tsx"]) {
      const source = classed(file, ["account/layout.tsx"]);
      expect(source).toContain(MARKERS.member);
      expect(source).toContain(MARKERS.every);
    }
  });
});
