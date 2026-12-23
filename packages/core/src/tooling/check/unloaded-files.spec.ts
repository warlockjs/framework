import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runConventions } from "./conventions-step";

let root: string;

function write(relative: string, source = "export {};\n"): void {
  const file = path.join(root, relative);

  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, source);
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "warlock-unloaded-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const ROUTES = 'import { router } from "@warlock.js/core";\nrouter.get("/", () => {});\n';

function flagged(files: string[]): string[] {
  return runConventions(root, files)
    .filter((problem) => problem.code === "WL9031")
    .map((problem) => problem.file ?? "");
}

function check(file: string, source?: string): string[] {
  write(file, source);

  return flagged([file]);
}

describe("WL9031: a special file that is never loaded", () => {
  it("names the file and the folder that loads, as a warning", () => {
    write("src/web/daily/routes.ts", ROUTES);

    const [problem] = runConventions(root, ["src/web/daily/routes.ts"]).filter(
      (item) => item.code === "WL9031",
    );

    expect(problem).toMatchObject({ severity: "warning", file: "src/web/daily/routes.ts" });
    expect(problem?.message).toContain("`src/app/<module>/routes.ts`");
  });

  it.each([
    ["src/app/routes.ts", ROUTES],
    ["src/app/posts/admin/routes.ts", ROUTES],
    ["src/routes.ts", ROUTES],
    ["src/app/posts/admin/main.ts", undefined],
    ["src/main.ts", 'import { log } from "@warlock.js/logger";\nlog.info("app", "boot", "up");\n'],
    ["src/app/posts/admin/worker.ts", 'import { job } from "@warlock.js/scheduler";\njob("a");\n'],
    [
      "src/app/posts/events/audit/created.ts",
      'import { User } from "app/users/models/user";\nUser.events().onCreated(() => {});\n',
    ],
    [
      "src/app/posts/locales.ts",
      'import { groupedTranslations } from "@warlock.js/core";\ngroupedTranslations("posts", {});\n',
    ],
    ["src/app/posts/locales.json", "{}"],
    [
      "src/app/posts/import.command.ts",
      'import { command } from "@warlock.js/core";\nexport default command({ name: "import" });\n',
    ],
  ])("warns for %s", (file, source) => {
    expect(check(file, source)).toEqual([file]);
  });

  it.each([
    ["src/app/posts/routes.ts", ROUTES],
    ["src/app/main.ts", ROUTES],
    ["src/app/posts/worker.ts", ROUTES],
    ["src/app/posts/events/audit.ts", ROUTES],
    ["src/app/posts/utils/locales.json", "{}"],
    ["src/app/posts/commands/import.command.ts", undefined],
    // Ordinary modules that only share a name.
    ["src/web/daily/routes.ts", "export const routes = ['/a'];\n"],
    ["src/web/main.tsx", 'import { hydrate } from "@warlock.js/web";\nhydrate();\n'],
    ["src/lib/events/types.ts", "export type Payload = { id: string };\n"],
    ["src/shared/locales.ts", 'export const localeCodes = ["en"];\n'],
    ["src/app/posts/services/worker.ts", "self.onmessage = () => {};\n"],
  ])("accepts %s", (file, source) => {
    expect(check(file, source)).toEqual([]);
  });

  it("accepts a misplaced file that a loaded file imports", () => {
    write("src/app/posts/admin/routes.ts", ROUTES);
    write("src/app/posts/routes.ts", 'import "./admin/routes";\n');

    expect(flagged(["src/app/posts/admin/routes.ts"])).toEqual([]);
  });

  it("is silenced by an ignore comment on the first line, or turned off", () => {
    expect(check("src/routes.ts", `// warlock-check-ignore WL9031\n${ROUTES}`)).toEqual([]);

    write(".warlock-check.json", '{ "rules": { "WL9031": "off" } }');
    expect(check("src/app/routes.ts", ROUTES)).toEqual([]);
  });
});
