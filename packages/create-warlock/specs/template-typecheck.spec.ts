import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { crudFiles, formFiles } from "../../core/src/cli/commands/generate/templates/web-stubs";
import { parseName, pluralName } from "../../core/src/cli/commands/generate/utils/name-parser";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The real typecheck gate for `templates/warlock/`.
 *
 * `specs/template-integrity.spec.ts` reads template files as TEXT — it can
 * never catch a template importing something the framework no longer
 * exports, because it never asks a compiler. This spec runs `tsc --noEmit`
 * (via `scripts/typecheck-template.mjs`) against `tsconfig.template-check.json`,
 * which redirects every `@warlock.js/*` import the template makes to that
 * package's source in THIS checkout, so a local, uncommitted framework change
 * fails this spec immediately instead of surfacing only when someone
 * scaffolds a project against a published release.
 *
 * `tsc` over ~20 template files plus everything their imports transitively
 * reach (most of `@warlock.js/core`, `@warlock.js/web`, etc., from source)
 * took 152.48s alone; the 300s timeout leaves room for ordinary machine load
 * while still guarding against a genuine hang.
 */

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("templates/warlock/ typechecks against this checkout's framework source", () => {
  it("tsc --noEmit exits clean", () => {
    const result = spawnSync(
      process.execPath,
      [path.join(packageRoot, "scripts", "typecheck-template.mjs")],
      { cwd: packageRoot, encoding: "utf8" },
    );

    if (result.status !== 0) {
      throw new Error(
        `templates/warlock/ failed to typecheck (exit ${result.status}):\n\n${result.stdout}\n${result.stderr}`,
      );
    }

    expect(result.status).toBe(0);
  }, 300_000);
});

describe.each(["design-system", "design-system-mantine"])("generated UI with %s", (kit) => {
  it("compiles standalone and CRUD forms against the kit's actual controls", () => {
    const directory = mkdtempSync(path.join(packageRoot, "node_modules", ".check-forms-"));
    try {
      const files = crudFiles(pluralName("notes"), ["search"]);
      for (const action of ["feedback", "create-note", "update-note"]) {
        const name = parseName(action);
        const schemaName = `${name.camel}Schema`;
        const schemaPath = `app/${action === "feedback" ? "feedback" : "notes"}/schema/${action}.schema`;
        files[`${schemaPath}.ts`] = `import { v, type Infer } from "@warlock.js/seal";
export const ${schemaName} = v.object({ title: v.string(), pinned: v.boolean() });
export type ${name.pascal}Schema = Infer<typeof ${schemaName}>;`;
        Object.assign(
          files,
          formFiles(
            name,
            schemaPath,
            schemaName,
            [
              { name: "title", component: "TextInput" },
              { name: "pinned", component: "CheckboxInput" },
            ],
            "/notes",
          ),
        );
      }
      for (const [file, contents] of Object.entries(files)) {
        const target = path.join(directory, file);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, contents);
      }
      writeFileSync(
        path.join(directory, "tsconfig.json"),
        JSON.stringify({
          extends: "../../tsconfig.template-check.json",
          compilerOptions: {
            paths: {
              "app/*": ["./app/*"],
              "web/design-system/*": [`../../templates/${kit}/src/web/design-system/*`],
              "web/components/ui/*": [`../../templates/${kit}/src/web/components/ui/*`],
              "web/*": ["../../templates/warlock/src/web/*"],
              "@warlock.js/web/form": ["../../../web/src/form/index.ts"],
              "@warlock.js/web/session": ["../../../web/src/session.ts"],
              "@warlock.js/*": ["../../../*/src/index.ts"],
            },
          },
          files: Object.keys(files),
          include: [],
        }),
      );
      const result = spawnSync(
        process.execPath,
        [path.join(packageRoot, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", directory],
        { cwd: directory, encoding: "utf8" },
      );
      expect(result.status, result.stdout + result.stderr).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 300_000);
});
