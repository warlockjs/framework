import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { collectFiles, fileRole } from "./collect-files";
import { explainFile, formatFileExplanation } from "./explain-file";
import { inspectApp } from "./inspect-app";
import type { InspectWarning } from "./inspect-report.types";
import type { Route } from "../../router/types";

let root: string;
function write(file: string, source: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), source);
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "warlock-file-graph-"));
  write(
    "base.json",
    JSON.stringify({
      compilerOptions: {
        baseUrl: ".",
        paths: { "app/*": ["missing/*", "src/app/*"], shared: ["src/shared/index"] },
      },
    }),
  );
  write("tsconfig.json", '{ "extends": "./base.json" }');
  write(
    "src/app/posts/routes.ts",
    'import { list } from "./controllers/list.controller"; export { list };',
  );
  write(
    "src/app/posts/controllers/list.controller.ts",
    'import { load } from "app/posts/services/load.service"; export const list = load;',
  );
  write(
    "src/app/posts/services/load.service.ts",
    'import type { Post } from "shared"; export const load = () => import("../../../shared"); export type Result = Post;',
  );
  write(
    "src/shared/index.ts",
    'export { value as renamed } from "./value"; export type Post = { title: string }; export const { a, b: alias } = { a: 1, b: 2 };',
  );
  write("src/shared/value.ts", 'import "./index"; export default 1; export const value = 1;');
  write(
    "src/web/pages/posts/page.tsx",
    'import { load } from "app/posts/services/load.service"; export default () => <p>{String(load)}</p>;',
  );
  write("src/web/root.tsx", "export default function Root() {}");
  write("src/web/layout.tsx", 'export { value as loader } from "../shared/value";');
  write(
    "src/config/app.ts",
    'throw new Error("static inspection must never execute this"); export default {};',
  );
  write("src/styles.css", "body {}");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("source file inspection", () => {
  it("maps the fixture app, resolving inherited aliases, fallback targets, barrels, cycles and dynamic imports", () => {
    const warnings: InspectWarning[] = [];
    const files = collectFiles(root, warnings);
    expect(warnings).toEqual([]);
    expect(files.find((file) => file.file.endsWith("list.controller.ts"))).toMatchObject({
      module: "src/app/posts",
      role: "controller",
      exports: ["list"],
      imports: [
        {
          specifier: "app/posts/services/load.service",
          file: "src/app/posts/services/load.service.ts",
        },
      ],
      importedBy: ["src/app/posts/routes.ts"],
    });
    expect(files.find((file) => file.file === "src/shared/index.ts")?.exports).toEqual([
      "Post",
      "a",
      "alias",
      "renamed",
    ]);
    expect(files.find((file) => file.file === "src/shared/value.ts")?.exports).toEqual([
      "default",
      "value",
    ]);
    expect(files.find((file) => file.file === "src/styles.css")).toMatchObject({
      exports: [],
      imports: [],
    });
    expect(files.find((file) => file.role === "service")?.imports).toEqual([
      { specifier: "../../../shared", file: "src/shared/index.ts" },
      { specifier: "shared", file: "src/shared/index.ts", typeOnly: true },
    ]);
  });

  it("marks an import type-only only when every occurrence of it is erased", () => {
    write(
      "src/kinds.ts",
      [
        'import type { A } from "./t-default";',
        'import { type B, type C } from "./t-named";',
        'import { type D, E } from "./mixed-specifiers";',
        'import "./side-effect";',
        'import type { F } from "./both"; import { f } from "./both";',
        'export type { G } from "./t-reexport";',
        'export type * from "./t-star";',
        'export { type H, type I } from "./t-reexport-named";',
        'export { type J, j } from "./mixed-reexport";',
        'export type Typed = typeof import("./t-query");',
        'export type Lazy = import("./t-lazy").Lazy;',
        'export const load = () => import("./lazy-value");',
        "export const keep = [E, f];",
        "export type All = [A, B, C, D, F, G, H, I, J];",
      ].join("\n"),
    );
    const imports = collectFiles(root).find((file) => file.file === "src/kinds.ts")?.imports ?? [];
    const typeOnly = Object.fromEntries(
      imports.map((item) => [item.specifier, item.typeOnly === true]),
    );
    expect(typeOnly).toEqual({
      "./t-default": true,
      "./t-named": true,
      "./mixed-specifiers": false,
      "./side-effect": false,
      "./both": false,
      "./t-reexport": true,
      "./t-star": true,
      "./t-reexport-named": true,
      "./mixed-reexport": false,
      "./t-query": true,
      "./t-lazy": true,
      "./lazy-value": false,
    });
    expect(imports.find((item) => item.specifier === "./both")).not.toHaveProperty("typeOnly");
  });

  it("includes type queries and import-equals without executing them", () => {
    write(
      "src/queries.ts",
      'import posts = require("shared"); export type Post = import("shared").Post; export { posts };',
    );
    expect(collectFiles(root).find((file) => file.file === "src/queries.ts")).toMatchObject({
      exports: ["Post", "posts"],
      imports: [{ specifier: "shared", file: "src/shared/index.ts" }],
    });
  });

  it("reports unresolved imports and parse errors without hiding other files", () => {
    write("src/broken.ts", "export const = ;");
    write(
      "src/external.ts",
      'import "node:fs"; export * from "./absent"; export * as posts from "shared";',
    );
    const warnings: InspectWarning[] = [];
    const files = collectFiles(root, warnings);
    expect(warnings).toEqual(
      expect.arrayContaining([expect.objectContaining({ source: "src/broken.ts" })]),
    );
    expect(files.find((file) => file.file === "src/external.ts")).toMatchObject({
      exports: ["*", "posts"],
      imports: [
        { specifier: "./absent", file: null },
        { specifier: "node:fs", file: null },
        { specifier: "shared", file: "src/shared/index.ts" },
      ],
    });
  });

  it.each([
    ["src/app/posts/models/post.ts", "model"],
    ["src/app/posts/repositories/post.ts", "repository"],
    ["src/app/posts/migrations/create.ts", "migration"],
    ["src/shared/post.schema.ts", "schema"],
    ["src/shared/post.resource.ts", "resource"],
    ["src/web/hooks/usePosts.ts", "hook"],
    ["src/web/components/Post.tsx", "component"],
    ["src/shared/utils/date.ts", "util"],
    ["src/shared/types/post.ts", "type"],
    ["src/config/app.ts", "config"],
    ["src/web/setup.ts", "setup"],
    ["src/web/root.tsx", "root"],
    ["src/web/layout.tsx", "layout"],
    ["src/shared/post.spec.ts", "spec"],
    ["src/app/orders/use-cases/place-order.use-case.ts", "use-case"],
    ["src/app/orders/place-order.use-case.ts", "use-case"],
    ["src/app/orders/seeds/orders.seed.ts", "seed"],
    ["src/app/orders/seeds/default.ts", "seed"],
    ["src/app/orders/requests/place.request.ts", "request"],
    ["src/app/orders/services/mail/welcome.mail.ts", "mail"],
    ["src/app/orders/mails/welcome.ts", "mail"],
    ["src/app/orders/mails/welcome.email.ts", "mail"],
    ["src/app/orders/welcome.email.ts", "mail"],
    ["src/app/orders/emails/welcome.ts", "mail"],
    ["src/app/orders/jobs/send-invoice.job.ts", "job"],
    ["src/app/orders/send-invoice.job.ts", "job"],
    ["src/app/orders/utils/audit.event.ts", "event"],
    ["src/app/orders/audit.event.ts", "event"],
    ["src/app/orders/events/audit.ts", "event"],
    ["src/app/orders/cart.client.ts", "client"],
    ["src/app/orders/cart.client.tsx", "client"],
    // A module named after a role word keeps the roles of its own folders.
    ["src/app/events/migrations/create-events-table.ts", "migration"],
    ["src/app/events/utils/format-date.ts", "util"],
    ["src/app/jobs/components/JobCard.tsx", "component"],
    ["src/app/clients/types/client.ts", "type"],
    ["src/app/events/jobs/close-event.ts", "job"],
    // A migration inside a model folder is a migration, not the model.
    ["src/app/auth/models/otp/migrations/22-12-2025_10-30-20.otp-migration.ts", "migration"],
    ["src/app/users/models/user/user.model.ts", "model"],
  ])("infers %s as %s", (file, role) => expect(fileRole(file)).toBe(role));

  it("explains transitive route and page reachability including layouts without looping on cycles", async () => {
    const route: Route = {
      $prefix: "/",
      $prefixStack: [],
      sourceFile: "src/app/posts/routes.ts",
      method: "GET",
      path: "/posts",
      handler: async () => undefined,
    };
    const report = await inspectApp({
      cwd: root,
      sections: ["files", "routes", "pages"],
      routes: [route],
      pages: [{ path: "/posts", file: "src/web/pages/posts/page.tsx" }],
    });
    expect(report.pages?.[0]?.loaders).toEqual(["src/web/layout.tsx"]);
    const file = explainFile(path.join(root, "src/shared/value.ts"), report);
    expect(file.routes.map((entry) => entry.path)).toEqual(["/posts"]);
    expect(file.pages.map((page) => page.path)).toEqual(["/posts"]);
    expect(formatFileExplanation(file).join("\n")).toContain("GET /posts");
    expect(JSON.parse(JSON.stringify(file))).toMatchObject({
      role: "source",
      exports: ["default", "value"],
    });
    expect(() => explainFile("../outside.ts", report)).toThrow(/not found under src/);
  });

  it("provides only the requested files section without loading application modules", async () => {
    const report = await inspectApp({ cwd: root, sections: ["files"] });
    expect(report.sections).toEqual(["files"]);
    expect(report.routes).toBeUndefined();
    expect(report.files?.length).toBe(10);
    expect(report.warnings).toEqual([]);
  });

  it("reads line counts, the header sentence, header tags and export doc comments in one pass", () => {
    write(
      "src/app/posts/publish.use-case.ts",
      [
        "/**",
        " * Publishes a post and tells its followers.",
        " * A second sentence that stays out.",
        " *",
        " * @feature post-publishing",
        " * @feature   feed",
        " * @owner team-content",
        " */",
        'import { value } from "../../shared/value";',
        "",
        "/** Publish one post. Extra detail. */",
        "export const publish = () => value;",
        "",
        "// not a doc comment",
        "export const undocumented = 1;",
        "",
        "/** The result of a publish\n * spread over lines. */",
        "export type Published = { id: string };",
        "",
        "/** Default entry. */",
        "export default publish;",
        "",
      ].join("\n"),
    );
    const file = collectFiles(root).find(
      (entry) => entry.file === "src/app/posts/publish.use-case.ts",
    );
    expect(file).toMatchObject({
      role: "use-case",
      lines: 22,
      about: "Publishes a post and tells its followers.",
      tags: { feature: ["post-publishing", "feed"], owner: ["team-content"] },
      exportDocs: {
        publish: "Publish one post.",
        Published: "The result of a publish spread over lines.",
        default: "Default entry.",
      },
    });
    expect(file?.exportDocs).not.toHaveProperty("undocumented");
  });

  it("reads a // header, a @fileoverview header, skips tool directives and handles no header", () => {
    write(
      "src/a.ts",
      "// eslint-disable no-console\n// Builds the thing.\n// More.\nimport './shared/value';\n",
    );
    write(
      "src/b.ts",
      "/**\n * @fileoverview The overview sentence. Second.\n */\nexport const b = 1;\n",
    );
    write("src/c.ts", "export const c = 1;\n");
    write("src/d.ts", "");
    const files = collectFiles(root);
    const find = (name: string) => files.find((entry) => entry.file === name);
    expect(find("src/a.ts")).toMatchObject({
      about: "Builds the thing.",
      headerText: "Builds the thing. More.",
      tags: {},
      lines: 4,
    });
    expect(find("src/b.ts")).toMatchObject({
      about: "The overview sentence.",
      tags: { fileoverview: ["The overview sentence. Second."] },
      exportDocs: {},
    });
    expect(find("src/c.ts")).toMatchObject({ about: null, tags: {}, exportDocs: {}, lines: 1 });
    expect(find("src/c.ts")).not.toHaveProperty("headerText");
    expect(find("src/d.ts")?.lines).toBe(0);
    expect(find("src/styles.css")?.lines).toBeUndefined();
  });
});

describe("collectFiles dirs", () => {
  it("scans every given folder and resolves imports across them", () => {
    write("src/a.ts", 'import { x } from "../mobile/app/x"; export const a = x;');
    write("mobile/app/x.tsx", "export const x = 1;");
    write("mobile/index.ts", "export {};");
    write("mobile/app/products/[id].tsx", "export {};");

    const files = collectFiles(root, [], { dirs: ["src", "mobile", "missing"] });
    const names = files.map((file) => file.file);

    expect(names).toEqual([...names].sort());
    expect(files.find((file) => file.file === "src/a.ts")?.imports).toEqual([
      { specifier: "../mobile/app/x", file: "mobile/app/x.tsx" },
    ]);
    expect(files.find((file) => file.file === "mobile/app/x.tsx")?.importedBy).toEqual([
      "src/a.ts",
    ]);
    expect(files.find((file) => file.file === "mobile/index.ts")?.module).toBe("mobile");
    // Only `src/app/<module>` splits by module; a mobile app's `app/` folder is one module.
    expect(files.find((file) => file.file === "mobile/app/products/[id].tsx")?.module).toBe(
      "mobile/app",
    );
  });

  it("reads the listed top-level files without scanning their folder", () => {
    write("mobile/App.tsx", 'import { x } from "./app/x"; export default x;');
    write("mobile/index.ts", "export {};");
    write("mobile/app/x.tsx", "export const x = 1;");
    write("mobile/scripts/tool.ts", "export {};");

    const files = collectFiles(root, [], {
      dirs: ["mobile/app"],
      files: ["mobile/App.tsx", "mobile/index.ts", "mobile/missing.ts", "mobile/app/x.tsx"],
    });
    const names = files.map((file) => file.file);

    expect(names).toEqual(["mobile/App.tsx", "mobile/app/x.tsx", "mobile/index.ts"]);
    expect(files.find((file) => file.file === "mobile/App.tsx")?.imports).toEqual([
      { specifier: "./app/x", file: "mobile/app/x.tsx" },
    ]);
  });

  it("skips node_modules and hidden folders inside a scanned folder", () => {
    write("mobile/app/x.tsx", "export const x = 1;");
    write("mobile/node_modules/react/index.js", "module.exports = {};");
    write("mobile/.expo/types/router.d.ts", "export {};");

    const names = collectFiles(root, [], { dirs: ["src", "mobile"] }).map((file) => file.file);

    expect(names).toContain("mobile/app/x.tsx");
    expect(names.some((name) => name.includes("node_modules") || name.includes(".expo"))).toBe(
      false,
    );
  });

  it("scans only src by default", () => {
    write("mobile/app/x.tsx", "export const x = 1;");

    expect(collectFiles(root).some((file) => file.file.startsWith("mobile/"))).toBe(false);
  });
});
