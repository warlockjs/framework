import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BookAdapter, BookRoute } from "../contracts/adapter";
import { openGrimoire } from "../workspace";
import { runApproveApi } from "./api-command";

const FILE = "src/app/x/routes.ts";

describe("runApproveApi", () => {
  let root: string;
  let current: string[];
  let broken: boolean;
  let out: string[];
  let errors: string[];

  const route = (url: string): BookRoute => ({
    method: "GET",
    path: url,
    name: null,
    sourceFile: FILE,
    handler: "h",
    controller: null,
    action: null,
    handlerFile: FILE,
    middleware: [],
    auth: { required: false, userTypes: [] },
    isPage: false,
    description: null,
  });

  const adapter: BookAdapter = {
    name: "test",
    version: "1",
    sourceRoots: async () => ["src"],
    tests: async () => [],
    files: async () => [
      {
        file: FILE,
        module: "src/app/x",
        type: "routes",
        lines: 1,
        about: null,
        tags: {},
        exports: [],
        imports: [],
        importedBy: [],
        mobileApp: null,
      },
    ],
    routes: async () => {
      if (broken) throw new Error("the app did not boot");

      return current.map(route);
    },
  };

  const rename = (...urls: string[]): void => {
    current = urls;
    writeFileSync(path.join(root, FILE), `// ${urls.join(" ")}`);
  };

  const approve = () =>
    runApproveApi({
      root,
      adapter,
      io: { out: (line) => out.push(line), err: (line) => errors.push(line) },
    });

  const approvedFile = () => path.join(root, "grimoire/approved/api.json");

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "grimoire-approve-api-"));
    mkdirSync(path.join(root, "src/app/x"), { recursive: true });
    writeFileSync(path.join(root, "package.json"), '{"name":"x"}');
    broken = false;
    out = [];
    errors = [];
    rename("/old");
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("reads the routes again after a rename instead of approving the stored list", async () => {
    await openGrimoire(root, adapter, { routes: "fresh" });
    rename("/renamed");
    await openGrimoire(root, adapter, { routes: "cached" });

    expect(await approve()).toBe(0);
    expect(readFileSync(approvedFile(), "utf8")).toContain("/renamed");
    expect(readFileSync(approvedFile(), "utf8")).not.toContain("/old");
  });

  it("writes nothing when the routes cannot be read", async () => {
    await openGrimoire(root, adapter, { routes: "fresh" });
    rename("/renamed");
    broken = true;

    expect(await approve()).toBe(1);
    expect(existsSync(approvedFile())).toBe(false);
    expect(errors.join("\n")).toContain("warlock grimoire build --force");
  });

  it("writes nothing when the fresh read is not trusted over the stored routes", async () => {
    rename("/a", "/b", "/c");
    await openGrimoire(root, adapter, { routes: "fresh" });
    rename("/a");

    expect(await approve()).toBe(1);
    expect(existsSync(approvedFile())).toBe(false);
    expect(errors.join("\n")).toContain("warlock grimoire build --force");
  });
});
