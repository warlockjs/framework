import { readFileSync } from "node:fs";
import path from "node:path";
import fg from "fast-glob";
import {
  isEventFile,
  isLocaleFile,
  isMainFile,
  isRouteFile,
  isWorkerFile,
} from "../../dev-server/special-file-patterns";
import { createProblem, type ToolingProblem } from "../problem";
import * as ast from "../syntax/ast";
import { importSpecifiers } from "../syntax/imports";
import { resolveLocal } from "./client-boundary-conventions";
import { calleeName, isMemberAccess, memberName, rootIdentifier, unwrap } from "./source-ast";

// ── WL9031: a file named like an auto-loaded one, where nothing loads it ────

const TEST_FILE = /(?:\.(?:test|spec)\.[cm]?[jt]sx?|\.d\.ts)$/i;

/** Where the CLI scans for commands: any `commands/` folder under `src/app`. */
const LOADED_COMMAND = /^src\/app\/(?:.*\/)?commands\/[^/]+\.tsx?$/;

/** The special file a path looks like, and where that type loads from. */
type Candidate = { type: SpecialFileType; loadedFrom: string };

type SpecialFileType = "routes" | "main" | "worker" | "event" | "locale" | "command";

const LOADED_FROM: Readonly<Record<SpecialFileType, string>> = {
  routes: "`src/app/<module>/routes.ts`",
  main: "`src/app/main.ts` or `src/app/<module>/main.ts`",
  worker: "`src/app/worker.ts` or `src/app/<module>/worker.ts`",
  event: "`src/app/<module>/events/`",
  locale: "`src/app/<module>/utils/locales.json` or `utils/locales/<feature>.json`",
  command: "`commands/` folders under `src/app`",
};

function candidateOf(file: string): Candidate | undefined {
  if (TEST_FILE.test(file)) return undefined;

  if (isRouteFile(file) || isMainFile(file) || isWorkerFile(file)) return undefined;
  if (isEventFile(file) || isLocaleFile(file) || LOADED_COMMAND.test(file)) return undefined;

  const base = path.posix.basename(file);
  const inApp = file.startsWith("src/app/");
  let type: SpecialFileType | undefined;

  if (/^routes\.tsx?$/.test(base)) type = "routes";
  else if (/^main\.tsx?$/.test(base)) type = "main";
  else if (/^worker\.tsx?$/.test(base)) type = "worker";
  else if (/(^|\/)events\//.test(file) && !/\.model\.tsx?$/.test(file)) {
    type = file.startsWith("src/web/") ? undefined : "event";
  } else if (/^locales\.(?:ts|tsx)$/.test(base) || /\/locales\/[^/]+\.tsx?$/.test(file)) {
    type = "locale";
  } else if (inApp && (base === "locales.json" || /\/locales\/[^/]+\.json$/.test(file))) {
    type = "locale";
  } else if (/\.tsx?$/.test(base)) type = "command";

  return type ? { type, loadedFrom: LOADED_FROM[type] } : undefined;
}

/** Local names imported from a package matching `source`, with their imported names. */
function importedFrom(sourceFile: ast.SourceFile, source: RegExp): Map<string, string> {
  const names = new Map<string, string>();

  for (const statement of sourceFile.body) {
    if (statement.type !== "ImportDeclaration" || !source.test(statement.source.value)) continue;

    for (const specifier of statement.specifiers) {
      const imported =
        specifier.type === "ImportSpecifier" && specifier.imported.type === "Identifier"
          ? specifier.imported.name
          : specifier.local.name;

      names.set(specifier.local.name, imported);
    }
  }

  return names;
}

/** The expressions a module runs as soon as it is imported. */
function topLevelCalls(sourceFile: ast.SourceFile): ast.CallExpression[] {
  const calls: ast.CallExpression[] = [];

  for (const statement of sourceFile.body) {
    if (statement.type !== "ExpressionStatement") continue;

    let expression = unwrap(statement.expression);

    if (expression.type === "AwaitExpression") expression = unwrap(expression.argument);
    if (ast.isCallExpression(expression)) calls.push(expression);
  }

  return calls;
}

function registersRoutes(sourceFile: ast.SourceFile): boolean {
  const usesRouter = [...importedFrom(sourceFile, /^@warlock\.js\/core$/).values()].includes(
    "router",
  );

  return usesRouter || topLevelCalls(sourceFile).some((call) => calleeName(call) === "guarded");
}

function callsFramework(sourceFile: ast.SourceFile): boolean {
  const names = importedFrom(sourceFile, /^@warlock\.js\/(?!web(?:\/|$))/);

  return topLevelCalls(sourceFile).some((call) => {
    const root = rootIdentifier(call);

    return !!root && names.has(root.name);
  });
}

function registersListener(sourceFile: ast.SourceFile): boolean {
  const imports = importedFrom(sourceFile, /./);

  return topLevelCalls(sourceFile).some((call) => {
    const root = rootIdentifier(call);

    if (!root || !imports.has(root.name)) return false;

    let current = unwrap(call.callee);

    while (isMemberAccess(current) || current.type === "CallExpression") {
      if (isMemberAccess(current)) {
        const name = memberName(current) ?? "";

        if (/^(?:on|once|subscribe|events|on[A-Z]\w*)$/.test(name)) return true;
      }

      current = unwrap(ast.expressionOf(current));
    }

    return false;
  });
}

function definesCommand(sourceFile: ast.SourceFile): boolean {
  const names = importedFrom(sourceFile, /^@warlock\.js\/core$/);

  return sourceFile.body.some((statement) => {
    if (statement.type !== "ExportDefaultDeclaration") return false;

    let value = unwrap(statement.declaration as ast.Node);

    // `export default command({...}).option(...)` is still a command.
    while (ast.isCallExpression(value) || isMemberAccess(value)) {
      if (ast.isCallExpression(value)) {
        const callee = unwrap(value.callee);

        if (callee.type === "Identifier") return names.get(callee.name) === "command";

        value = callee;
      } else {
        value = unwrap(value.object);
      }
    }

    return false;
  });
}

function translates(sourceFile: ast.SourceFile): boolean {
  return topLevelCalls(sourceFile).some((call) => calleeName(call) === "groupedTranslations");
}

/**
 * Whether the content says the author expects the framework to load this file.
 * Inside `src/app`, a `routes.ts` or `main.ts` is taken at its name.
 */
function expectsLoading(file: string, type: SpecialFileType, text: string): boolean {
  if (file.endsWith(".json")) return true;

  if ((type === "routes" || type === "main") && file.startsWith("src/app/")) return true;

  // Any other module could be a command; only one that calls `command(` is worth parsing.
  if (type === "command" && !text.includes("command(")) return false;

  const sourceFile = ast.parseSourceFile(file, text);

  switch (type) {
    case "routes":
      return registersRoutes(sourceFile);
    case "main":
    case "worker":
      return registersRoutes(sourceFile) || callsFramework(sourceFile);
    case "event":
      return registersListener(sourceFile);
    case "locale":
      return translates(sourceFile);
    case "command":
      return definesCommand(sourceFile);
  }
}

/** Every project file some non-test source file imports. */
function importedFiles(cwd: string): Set<string> {
  const importers = fg.sync(["src/**/*.{ts,tsx,js,jsx,mts,mjs}", "*.{ts,js,mjs}"], {
    cwd,
    onlyFiles: true,
    ignore: ["**/node_modules/**"],
  });
  const imported = new Set<string>();

  for (const file of importers) {
    if (TEST_FILE.test(file)) continue;

    try {
      for (const { specifier } of importSpecifiers(
        file,
        readFileSync(path.join(cwd, file), "utf8"),
      )) {
        const target = resolveLocal(specifier, file, cwd);

        if (target && target !== file) imported.add(target);
      }
    } catch {
      continue;
    }
  }

  return imported;
}

/**
 * `WL9031` (warning): a routes, main, worker, event, locale or command file
 * that sits where the framework does not look, and that no file imports. The
 * locations are those of the dev server and the production build
 * (`special-file-patterns.ts`).
 *
 * @param files Project-relative source files to judge; the module dictionaries
 * (`.json`) are always all judged.
 */
export function unloadedFileProblems(cwd: string, files: readonly string[]): ToolingProblem[] {
  const jsonFiles = fg.sync(["src/app/**/*.json"], { cwd, onlyFiles: true });
  let imported: Set<string> | undefined;
  const problems: ToolingProblem[] = [];

  for (const file of new Set([...files, ...jsonFiles])) {
    if (!file.startsWith("src/") || file.startsWith("src/config/")) continue;

    const candidate = candidateOf(file);

    if (!candidate) continue;

    let text: string;

    try {
      text = readFileSync(path.join(cwd, file), "utf8");

      if (!expectsLoading(file, candidate.type, text)) continue;
    } catch {
      continue;
    }

    imported ??= importedFiles(cwd);

    if (imported.has(file)) continue;

    problems.push(
      createProblem({
        code: "WL9031",
        source: "convention",
        severity: "warning",
        message: `${file} is never loaded: ${candidate.type} files load only from ${candidate.loadedFrom}. Move it there, or import it from a file that is loaded.`,
        file,
        line: 1,
        column: 1,
      }),
    );
  }

  return problems;
}
