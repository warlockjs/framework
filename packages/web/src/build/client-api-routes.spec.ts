import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appConventionAliases } from "../vite/app-convention-aliases";
import {
  analyzeClientApiRoutes,
  createClientApiRouteResolver,
  resetClientApiRouteScanCache,
  resolveApplicationImport,
  resolveClientApiRouteNames,
} from "./client-api-routes";
import { fileStamp } from "./file-stamp";
import { readModuleConfig } from "./read-module-config";

let appRoot: string;
let src: string;

function write(relative: string, source: string): string {
  const file = path.join(appRoot, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source);
  return file;
}

beforeEach(() => {
  resetClientApiRouteScanCache();
  appRoot = fs.mkdtempSync(path.join(os.tmpdir(), "warlock-client-api-routes-"));
  src = path.join(appRoot, "src");
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(appRoot, { recursive: true, force: true });
});

/**
 * A page whose client code names routes by literal, by template prefix and
 * through a declaration, plus a server-only loader naming a route the browser
 * never receives.
 */
function orderFixture() {
  const rootFile = write("src/web/root.tsx", "export default function App() { return null; }\n");
  const page = write(
    "src/web/orders/orders.page.tsx",
    [
      'import { apiHref, useSubmitForm } from "@warlock.js/web";',
      'import OrderRow from "web/components/order-row";',
      'import { helper } from "./helper";',
      'export const loader = async () => apiHref("admin.secret");',
      "export default function Page() {",
      '  const href = apiHref("orders.show", { params: { id: 1 } });',
      '  const submit = useSubmitForm({ route: "orders.create" });',
      "  const extra = [helper, OrderRow];",
      "  return null;",
      "}",
      "",
    ].join("\n"),
  );
  const setup = write(
    "src/web/orders/orders.setup.ts",
    'export const config = { apiRoutes: ["reports.*", "exports.daily"] };\nexport const loader = async () => null;\nexport function register() {}\n',
  );
  write(
    "src/web/components/order-row.tsx",
    'import { apiHref } from "@warlock.js/web";\nexport default function OrderRow() { return apiHref("orders.list"); }\n',
  );
  write(
    "src/web/orders/helper.ts",
    'export const helper = `orders.${"x"}`;\nexport const other = `reports.${1}`;\n',
  );
  write("src/web/orders/unreached.ts", 'export const hidden = "admin.hidden";\n');

  return {
    modules: [{ file: rootFile }, { file: page, setupFile: setup }],
    aliases: appConventionAliases(src),
  };
}

describe("analyzeClientApiRoutes", () => {
  it("collects names from the client graph, declarations and template prefixes, not server exports or unreached modules", () => {
    const sources = orderFixture();
    const analysis = analyzeClientApiRoutes(sources);

    expect(analysis.literals.has("orders.show")).toBe(true);
    expect(analysis.literals.has("orders.create")).toBe(true);
    expect(analysis.literals.has("orders.list")).toBe(true);
    expect(analysis.literals.has("admin.secret")).toBe(false);
    expect(analysis.literals.has("admin.hidden")).toBe(false);
    expect(analysis.prefixes.has("orders.")).toBe(true);
    expect(analysis.prefixes.has("reports.")).toBe(true);
    expect(analysis.declared).toEqual(["reports.*", "exports.daily"]);
    expect(analysis.files).toContain(path.join(src, "web/components/order-row.tsx"));
    expect(analysis.files).not.toContain(path.join(src, "web/orders/unreached.ts"));
  });
});

describe("resolveClientApiRouteNames", () => {
  it("keeps the registered names the client reaches, by literal, template prefix or declaration", () => {
    const analysis = analyzeClientApiRoutes(orderFixture());

    expect(
      resolveClientApiRouteNames(analysis, [
        "admin.secret",
        "admin.hidden",
        "orders.show",
        "reports.daily",
        "exports.daily",
        "exports.weekly",
        "other.route",
      ]),
    ).toEqual(["exports.daily", "orders.show", "reports.daily"]);
  });

  it("returns nothing for a graph that reaches no name", () => {
    const analysis = {
      literals: new Set<string>(),
      prefixes: new Set<string>(),
      declared: [],
      files: [],
    };

    expect(resolveClientApiRouteNames(analysis, ["orders.show"])).toEqual([]);
  });
});

describe("resolveApplicationImport", () => {
  it("resolves relative and convention-alias imports to application files, and leaves packages alone", () => {
    const sources = orderFixture();
    const importer = path.join(src, "web/orders/orders.page.tsx");

    expect(resolveApplicationImport("./helper", importer, sources.aliases)).toBe(
      path.join(src, "web/orders/helper.ts"),
    );
    expect(resolveApplicationImport("web/components/order-row", importer, sources.aliases)).toBe(
      path.join(src, "web/components/order-row.tsx"),
    );
    expect(resolveApplicationImport("@warlock.js/web", importer, sources.aliases)).toBeUndefined();
    expect(resolveApplicationImport("./missing", importer, sources.aliases)).toBeUndefined();
  });
});

describe("createClientApiRouteResolver", () => {
  it("answers from the current sources and walks again when a file the walk read has changed", () => {
    const sources = orderFixture();
    write(
      "src/web/components/order-row.tsx",
      'import { apiHref } from "@warlock.js/web";\nexport default function OrderRow() { return apiHref("shop.list"); }\n',
    );
    const resolve = createClientApiRouteResolver(sources, () => ["shop.list", "shop.newest"]);

    expect(resolve()).toEqual(["shop.list"]);

    write(
      "src/web/components/order-row.tsx",
      'import { apiHref } from "@warlock.js/web";\nexport default function OrderRow() { return apiHref("shop.newest"); }\n',
    );

    expect(resolve()).toEqual(["shop.newest"]);
  });
});

describe("config.apiRoutes reading", () => {
  it("reads literal names and prefix patterns, unique and in source order", () => {
    const read = readModuleConfig(
      "orders.setup.ts",
      'export const config = { apiRoutes: ["orders.show", "reports.*", "orders.show"] };',
      "page",
      { allowMissingDefault: true },
    );

    expect(read.apiRoutes).toEqual(["orders.show", "reports.*"]);
  });

  it.each([
    ["a non-array value", 'export const config = { apiRoutes: "orders.show" };'],
    ["a computed entry", "export const config = { apiRoutes: [name] };"],
    ["a bare wildcard", 'export const config = { apiRoutes: ["*"] };'],
    ["a name with a space", 'export const config = { apiRoutes: ["orders show"] };'],
  ])("refuses %s", (_label, source) => {
    expect(() =>
      readModuleConfig("orders.setup.ts", source, "page", { allowMissingDefault: true }),
    ).toThrow("config.apiRoutes");
  });

  it("accepts the key on a layout and on the root", () => {
    expect(
      readModuleConfig("layout.tsx", 'export const config = { apiRoutes: ["nav.*"] };', "layout", {
        allowMissingDefault: true,
      }).apiRoutes,
    ).toEqual(["nav.*"]);
    expect(
      readModuleConfig("root.tsx", 'export const config = { apiRoutes: ["auth.me"] };', "root", {
        allowMissingDefault: true,
      }).apiRoutes,
    ).toEqual(["auth.me"]);
  });
});

describe("shared per-file scan cache", () => {
  const COMPONENTS = 12;

  /** A root, a layout and shared components, with two pages that import the layout. */
  function sharedFixture() {
    const rootFile = write("src/web/root.tsx", "export default function App() { return null; }\n");
    // Named imports the default export uses: projection refuses a bare side-effect import.
    const indexes = Array.from({ length: COMPONENTS }, (_, index) => index);
    const imports = indexes.map((index) => `import { c${index} } from "web/shared/c${index}";`);
    const layout = write(
      "src/web/layout.tsx",
      `${imports.join("\n")}\nexport default function Layout() { return [${indexes.map((index) => `c${index}`).join(", ")}]; }\n`,
    );
    for (let index = 0; index < COMPONENTS; index++) {
      write(`src/web/shared/c${index}.ts`, `export const c${index} = "shared.c${index}";\n`);
    }
    const pageA = write(
      "src/web/a/a.page.tsx",
      'export default function A() { return "page.a"; }\n',
    );
    const pageB = write(
      "src/web/b/b.page.tsx",
      'export default function B() { return "page.b"; }\n',
    );
    const aliases = appConventionAliases(src);
    const sourcesOf = (page: string) => ({
      modules: [{ file: rootFile }, { file: layout }, { file: page }],
      aliases,
    });

    return { rootFile, layout, pageA, pageB, sourcesOf };
  }

  /** Counts reads of files under the fixture, the way the module reads them. */
  function countReads() {
    const original = fs.readFileSync;
    const reads: string[] = [];
    vi.spyOn(fs, "readFileSync").mockImplementation(((file: fs.PathOrFileDescriptor, ...rest) => {
      if (typeof file === "string" && file.startsWith(appRoot)) reads.push(file);
      return (original as (...args: unknown[]) => unknown)(file, ...rest);
    }) as typeof fs.readFileSync);
    return reads;
  }

  it("reads only the second page's own file after the first page was resolved", () => {
    const fixture = sharedFixture();
    const reads = countReads();
    const names = () => ["page.a", "page.b", "shared.c3"];

    expect(createClientApiRouteResolver(fixture.sourcesOf(fixture.pageA), names)()).toEqual([
      "page.a",
      "shared.c3",
    ]);
    reads.length = 0;

    expect(createClientApiRouteResolver(fixture.sourcesOf(fixture.pageB), names)()).toEqual([
      "page.b",
      "shared.c3",
    ]);
    expect(reads).toEqual([fixture.pageB]);
  });

  it("reads no file when nothing changed", () => {
    const fixture = sharedFixture();
    const resolve = createClientApiRouteResolver(fixture.sourcesOf(fixture.pageA), () => [
      "shared.c1",
    ]);
    resolve();
    const reads = countReads();

    expect(resolve()).toEqual(["shared.c1"]);
    expect(analyzeClientApiRoutes(fixture.sourcesOf(fixture.pageA)).literals.has("shared.c1")).toBe(
      true,
    );
    expect(reads).toEqual([]);
  });

  it("reads only the changed shared file for each page, and sees the change", () => {
    const fixture = sharedFixture();
    const names = () => ["shared.c2", "shared.c2.new"];
    const resolveA = createClientApiRouteResolver(fixture.sourcesOf(fixture.pageA), names);
    const resolveB = createClientApiRouteResolver(fixture.sourcesOf(fixture.pageB), names);
    expect(resolveA()).toEqual(["shared.c2"]);
    expect(resolveB()).toEqual(["shared.c2"]);

    const changed = write("src/web/shared/c2.ts", 'export const c2 = "shared.c2.new";\n');
    const reads = countReads();

    expect(resolveA()).toEqual(["shared.c2.new"]);
    expect(reads).toEqual([changed]);
    reads.length = 0;
    expect(resolveB()).toEqual(["shared.c2.new"]);
    expect(reads).toEqual([]);
  });

  it("scans a file reached in two roles twice, each correctly", () => {
    const rootFile = write("src/web/root.tsx", "export default function App() { return null; }\n");
    const page = write(
      "src/web/x/x.page.tsx",
      'import { loader, register } from "./x.setup";\nexport default function X() { return [loader, register]; }\n',
    );
    // As the page's setup file only `register` survives; as a plain import the whole file is read.
    const setup = write(
      "src/web/x/x.setup.ts",
      'export const loader = () => "server.only";\nexport function register() { return "browser.name"; }\n',
    );
    const aliases = appConventionAliases(src);
    const other = write("src/web/y/y.page.tsx", "export default function Y() { return null; }\n");

    // Reached as a setup file, only `register` is browser code.
    const asSetup = analyzeClientApiRoutes({
      modules: [{ file: rootFile }, { file: other, setupFile: setup }],
      aliases,
    });
    expect(asSetup.literals.has("browser.name")).toBe(true);
    expect(asSetup.literals.has("server.only")).toBe(false);

    // Reached as a plain import of a page, the whole file is read: a separate scan.
    const asPlain = analyzeClientApiRoutes({
      modules: [{ file: rootFile }, { file: page }],
      aliases,
    });
    expect(asPlain.literals.has("browser.name")).toBe(true);
    expect(asPlain.literals.has("server.only")).toBe(true);

    // The plain scan did not replace the setup scan.
    const again = analyzeClientApiRoutes({
      modules: [{ file: rootFile }, { file: other, setupFile: setup }],
      aliases,
    });
    expect(again.literals.has("server.only")).toBe(false);
  });

  it("drops a deleted file and matches a fresh walk", () => {
    const fixture = sharedFixture();
    const resolve = createClientApiRouteResolver(fixture.sourcesOf(fixture.pageA), () => [
      "shared.c4",
      "shared.c5",
    ]);
    expect(resolve()).toEqual(["shared.c4", "shared.c5"]);

    fs.rmSync(path.join(src, "web/shared/c4.ts"));
    const afterDelete = resolve();
    resetClientApiRouteScanCache();
    const fresh = createClientApiRouteResolver(fixture.sourcesOf(fixture.pageA), () => [
      "shared.c4",
      "shared.c5",
    ])();

    expect(afterDelete).toEqual(["shared.c5"]);
    expect(afterDelete).toEqual(fresh);
  });

  /*
    A same-length rewrite whose modification time is set back to the exact value
    the cache saw. A fixed whole-second time keeps "the exact value" exact on
    every filesystem, so a stamp of modification time and size alone cannot see
    the rewrite.
  */
  const FIXED_TIME = 1_700_000_000;

  function staleFixture() {
    const fixture = sharedFixture();
    const names = ["shared.c4", "shared.c5"];
    const file = path.join(src, "web/shared/c4.ts");
    fs.utimesSync(file, FIXED_TIME, FIXED_TIME);
    const resolve = createClientApiRouteResolver(fixture.sourcesOf(fixture.pageA), () => names);
    expect(resolve()).toEqual(["shared.c4", "shared.c5"]);

    const old = fs.readFileSync(file, "utf8");
    const rewritten = old.replace("shared.c4", "shared.d4");
    expect(rewritten.length).toBe(old.length);

    // The same resolver and a fresh one (sharing the process-wide cache) both see the new text.
    const expectRewriteSeen = () => {
      expect(fs.statSync(file).mtimeMs).toBe(FIXED_TIME * 1000);
      expect(fs.statSync(file).size).toBe(Buffer.byteLength(old));
      expect(resolve()).toEqual(["shared.c5"]);
      expect(createClientApiRouteResolver(fixture.sourcesOf(fixture.pageA), () => names)()).toEqual(
        ["shared.c5"],
      );
    };

    return { file, rewritten, expectRewriteSeen };
  }

  // Proven where the change time is known to move on a metadata write; the
  // replacement below covers Windows through the file id.
  it.skipIf(process.platform === "win32")(
    "re-reads an in-place rewrite of the same size whose modification time was put back",
    async () => {
      const { file, rewritten, expectRewriteSeen } = staleFixture();

      // Lets the change time move even where the kernel's file clock is coarse.
      await new Promise((resolve) => setTimeout(resolve, 50));
      fs.writeFileSync(file, rewritten);
      fs.utimesSync(file, FIXED_TIME, FIXED_TIME);

      expectRewriteSeen();
    },
  );

  it("re-reads a file replaced through a rename with the same size and modification time", () => {
    const { file, rewritten, expectRewriteSeen } = staleFixture();
    const replacement = `${file}.next`;

    fs.writeFileSync(replacement, rewritten);
    fs.utimesSync(replacement, FIXED_TIME, FIXED_TIME);
    fs.renameSync(replacement, file);

    expectRewriteSeen();
  });

  it("stamps a missing file as missing and an untouched file the same twice", () => {
    const file = write("src/web/x.ts", "export {};\n");

    expect(fileStamp(file)).toBe(fileStamp(file));
    expect(fileStamp(path.join(src, "web/nope.ts"))).toBe("missing");
  });
});
