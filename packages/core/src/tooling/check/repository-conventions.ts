import { readFileSync } from "node:fs";
import path from "node:path";
import * as ast from "../syntax/ast";
import { resolveLocal } from "./client-boundary-conventions";
import {
  findDeclaration,
  isFunctionLike,
  isMemberAccess,
  keyName,
  memberName,
  type SourceFinding,
  unwrap,
} from "./source-ast";

// ── WL9028-WL9030: data access goes through a repository ────────────────────

/** What a class resolves to. `undefined` means it cannot be told, so nothing is reported. */
type Lineage = "model" | "repository" | "other" | undefined;

/** Parsed files shared by every file of one run. */
export type RepositoryCache = {
  readonly parsed: Map<string, ast.SourceFile | undefined>;
};

export function createRepositoryCache(): RepositoryCache {
  return { parsed: new Map() };
}

/** Base classes that come from the framework, by package. */
const FRAMEWORK_BASES: Readonly<Record<string, Readonly<Record<string, Lineage>>>> = {
  "@warlock.js/cascade": { Model: "model" },
  "@warlock.js/auth": { Auth: "model" },
  "@warlock.js/core": { RepositoryManager: "repository" },
};

/** Static `Model` methods that read or write rows. */
const MODEL_DATA_METHODS: ReadonlySet<string> = new Set(
  (
    "query first last where whereRaw count exists find all paginate latest increase decrease " +
    "atomic update findAndUpdate findOneAndUpdate findAndReplace delete deleteAll deleteOne restore " +
    "restoreAll create forceCreate createMany findOrCreate upsert updateOrCreate " +
    "findOneAndDelete with withCount joinWith newQueryBuilder"
  ).split(" "),
);

/** `RepositoryManager` methods a custom method can only repeat. */
const BUILT_INS: ReadonlySet<string> = new Set(
  (
    "find findBy findActive findByActive first firstActive firstCached last list listActive " +
    "listCached all allActive allCached create update delete updateMany deleteMany deleteAll count " +
    "countActive sum avg min max groupBy aggregate exists existsActive idExists findOrCreate " +
    "updateOrCreate latest oldest getCached findCached getCachedBy chunk"
  ).split(" "),
);

/** `Model` methods with the same meaning and arguments as the repository's own. */
const MODEL_BUILT_INS: ReadonlySet<string> = new Set(["find", "all", "create"]);

/** How far re-exports and base classes are followed. */
// fixed: a guard against import cycles, not a tunable limit
const MAX_RESOLVE_DEPTH = 8;

const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/i;
const SERVICE_OR_CONTROLLER =
  /(?:^|\/)(?:services|controllers)\/|\.(?:service|controller)\.[cm]?[jt]sx?$/i;
const OUT_OF_SCOPE = /(?:^|\/)(?:tests|__tests__|seeds|migrations|commands|repositories|models)\//;
const REPOSITORY_FILE = /\.repository\.[cm]?[jt]sx?$/i;

type Binding = { source: string; imported: string };

function child(node: ast.Node, key: string): ast.Node | undefined {
  const value: unknown = Reflect.get(node, key);

  return value && typeof value === "object" && "type" in value ? (value as ast.Node) : undefined;
}

function children(node: ast.Node, key: string): ast.Node[] {
  const value: unknown = Reflect.get(node, key);

  return Array.isArray(value)
    ? value.filter((item): item is ast.Node => !!item && typeof item === "object" && "type" in item)
    : [];
}

function visitAll(node: ast.Node, visit: (node: ast.Node) => void): void {
  visit(node);
  ast.forEachChild(node, (next) => visitAll(next, visit));
}

function nameOf(node: ast.Node | undefined): string | undefined {
  if (!node) return undefined;
  if (node.type === "Identifier") return node.name;

  const value: unknown = Reflect.get(node, "value");

  return typeof value === "string" ? value : undefined;
}

/** What `local` is imported as, and from where. */
function importBinding(sourceFile: ast.SourceFile, local: string): Binding | undefined {
  for (const statement of children(sourceFile, "body")) {
    if (statement.type !== "ImportDeclaration") continue;

    for (const specifier of children(statement, "specifiers")) {
      if (nameOf(child(specifier, "local")) !== local) continue;

      const imported =
        specifier.type === "ImportSpecifier"
          ? nameOf(child(specifier, "imported"))
          : specifier.type === "ImportDefaultSpecifier"
            ? "default"
            : undefined;
      const source = nameOf(child(statement, "source"));

      return imported && source ? { source, imported } : undefined;
    }
  }

  return undefined;
}

function parsedFile(file: string, cwd: string, cache: RepositoryCache): ast.SourceFile | undefined {
  if (!cache.parsed.has(file)) {
    let sourceFile: ast.SourceFile | undefined;

    try {
      sourceFile = ast.parseSourceFile(file, readFileSync(path.join(cwd, file), "utf8"));
    } catch {
      sourceFile = undefined;
    }

    cache.parsed.set(file, sourceFile);
  }

  return cache.parsed.get(file);
}

/** What the class named `name` in `sourceFile` (declared or imported there) is. */
function lineageOf(
  sourceFile: ast.SourceFile,
  name: string,
  cwd: string,
  cache: RepositoryCache,
  depth = 0,
): Lineage {
  if (depth > MAX_RESOLVE_DEPTH) return undefined;

  for (const statement of children(sourceFile, "body")) {
    const declaration = child(statement, "declaration") ?? statement;

    if (ast.isClassDeclaration(declaration) && ast.declarationName(declaration) === name) {
      return classLineage(sourceFile, declaration, cwd, cache, depth);
    }
  }

  const binding = importBinding(sourceFile, name);

  if (!binding) return undefined;

  const framework = FRAMEWORK_BASES[binding.source]?.[binding.imported];

  if (framework) return framework;

  const file = resolveLocal(binding.source, sourceFile.fileName, cwd);

  return file ? exportedLineage(file, binding.imported, cwd, cache, depth + 1) : undefined;
}

function classLineage(
  sourceFile: ast.SourceFile,
  declaration: ast.Node,
  cwd: string,
  cache: RepositoryCache,
  depth: number,
): Lineage {
  const superClass = child(declaration, "superClass");

  if (!superClass) return "other";

  const parent = unwrap(superClass);

  return parent.type === "Identifier"
    ? lineageOf(sourceFile, parent.name, cwd, cache, depth + 1)
    : undefined;
}

/** What `file` exports as `exported`, following re-exports. */
function exportedLineage(
  file: string,
  exported: string,
  cwd: string,
  cache: RepositoryCache,
  depth: number,
): Lineage {
  if (depth > MAX_RESOLVE_DEPTH) return undefined;

  const sourceFile = parsedFile(file, cwd, cache);

  if (!sourceFile) return undefined;

  const stars: string[] = [];

  for (const statement of children(sourceFile, "body")) {
    const declaration = child(statement, "declaration");
    const source = nameOf(child(statement, "source"));

    if (statement.type === "ExportDefaultDeclaration" && exported === "default" && declaration) {
      if (ast.isClassDeclaration(declaration))
        return classLineage(sourceFile, declaration, cwd, cache, depth);
      if (declaration.type === "Identifier")
        return lineageOf(sourceFile, declaration.name, cwd, cache, depth + 1);
    }

    if (statement.type === "ExportAllDeclaration" && source) stars.push(source);

    if (statement.type !== "ExportNamedDeclaration") continue;

    if (declaration) {
      if (ast.declarationName(declaration) === exported && ast.isClassDeclaration(declaration))
        return classLineage(sourceFile, declaration, cwd, cache, depth);
      continue;
    }

    for (const specifier of children(statement, "specifiers")) {
      if (nameOf(child(specifier, "exported")) !== exported) continue;

      const local = nameOf(child(specifier, "local"));

      if (!local) continue;
      if (!source) return lineageOf(sourceFile, local, cwd, cache, depth + 1);

      const target = resolveLocal(source, file, cwd);

      return target ? exportedLineage(target, local, cwd, cache, depth + 1) : undefined;
    }
  }

  for (const source of stars) {
    const target = resolveLocal(source, file, cwd);
    const found = target ? exportedLineage(target, exported, cwd, cache, depth + 1) : undefined;

    if (found) return found;
  }

  return undefined;
}

/** `Model.method` when the call is a data-access call on an imported model class. */
function modelCall(
  node: ast.Node,
  sourceFile: ast.SourceFile,
  cwd: string,
  cache: RepositoryCache,
): { model: string; method: string } | undefined {
  if (!ast.isCallExpression(node)) return undefined;

  const callee = unwrap(node.callee);

  if (!isMemberAccess(callee)) return undefined;

  const object = unwrap(callee.object);
  const method = memberName(callee);

  if (object.type !== "Identifier" || !method || !MODEL_DATA_METHODS.has(method)) return undefined;

  const declaration = findDeclaration(object);

  // A local variable of the same name is not the imported class.
  if (declaration && declaration !== "other") return undefined;

  return lineageOf(sourceFile, object.name, cwd, cache) === "model"
    ? { model: object.name, method }
    : undefined;
}

function directModelCalls(
  sourceFile: ast.SourceFile,
  cwd: string,
  cache: RepositoryCache,
): SourceFinding[] {
  const findings: SourceFinding[] = [];

  visitAll(sourceFile, (node) => {
    const call = modelCall(node, sourceFile, cwd, cache);

    if (!call) return;

    findings.push({
      code: "WL9028",
      severity: "warning",
      node,
      message: `\`${call.model}.${call.method}()\` reads or writes data from a service or controller. Call the model's repository instead.`,
    });
  });

  return findings;
}

/** Whether a file imports any model, as a value or as a type. */
function usesModel(sourceFile: ast.SourceFile, cwd: string, cache: RepositoryCache): boolean {
  return children(sourceFile, "body").some(
    (statement) =>
      statement.type === "ImportDeclaration" &&
      children(statement, "specifiers").some((specifier) => {
        const local = nameOf(child(specifier, "local"));

        return !!local && lineageOf(sourceFile, local, cwd, cache) === "model";
      }),
  );
}

/** `WL9029`: a repository that is a class or object of its own, not a `RepositoryManager`. */
function unmanagedRepositories(
  sourceFile: ast.SourceFile,
  cwd: string,
  cache: RepositoryCache,
): SourceFinding[] {
  if (!usesModel(sourceFile, cwd, cache)) return [];

  const findings: SourceFinding[] = [];
  const report = (node: ast.Node, name: string): void => {
    findings.push({
      code: "WL9029",
      severity: "warning",
      node,
      message: `\`${name}\` does not extend \`RepositoryManager\`, so it has no built-in lookups, filters, pagination or caching.`,
    });
  };

  for (const statement of children(sourceFile, "body")) {
    const declaration = child(statement, "declaration") ?? statement;

    if (ast.isClassDeclaration(declaration)) {
      const name = ast.declarationName(declaration);

      if (
        name?.endsWith("Repository") &&
        classLineage(sourceFile, declaration, cwd, cache, 0) === "other"
      )
        report(declaration, name);
    } else if (declaration.type === "VariableDeclaration") {
      for (const variable of declaration.declarations) {
        const name = variable.id.type === "Identifier" ? variable.id.name : undefined;

        if (
          name &&
          /repository$/i.test(name) &&
          variable.init &&
          unwrap(variable.init).type === "ObjectExpression"
        )
          report(variable, name);
      }
    } else if (statement.type === "ExportDefaultDeclaration") {
      if (unwrap(declaration).type === "ObjectExpression") report(statement, "The default export");
    }
  }

  return findings;
}

/** The call a function body consists of: `return x()`, `return await x()` or `=> x()`. */
function onlyCall(fn: ast.Node): ast.CallExpression | undefined {
  let body = child(fn, "body");

  if (body?.type === "BlockStatement") {
    const [statement, ...rest] = body.body;

    body =
      statement?.type === "ReturnStatement" && rest.length === 0
        ? (statement.argument ?? undefined)
        : undefined;
  }

  if (!body) return undefined;

  let value = unwrap(body);

  if (value.type === "AwaitExpression") value = unwrap(value.argument);

  return ast.isCallExpression(value) ? value : undefined;
}

/** The built-in a method passes its own parameters to, unchanged, as display text. */
function repeatedBuiltIn(
  fn: ast.Node,
  inManager: boolean,
  sourceFile: ast.SourceFile,
  cwd: string,
  cache: RepositoryCache,
): string | undefined {
  const call = onlyCall(fn);
  const callee = call ? unwrap(call.callee) : undefined;

  if (!call || !callee || !isMemberAccess(callee) || callee.computed) return undefined;

  const params = children(fn, "params");
  const passed = children(call, "arguments");

  const unchanged =
    params.length === passed.length &&
    params.every((param, index) => {
      const argument = passed[index];

      return (
        param.type === "Identifier" &&
        argument?.type === "Identifier" &&
        argument.name === param.name
      );
    });

  if (!unchanged) return undefined;

  const method = memberName(callee);
  const object = unwrap(callee.object);

  if (!method) return undefined;

  if (object.type === "ThisExpression") {
    return inManager && BUILT_INS.has(method) ? `this.${method}()` : undefined;
  }

  if (!MODEL_BUILT_INS.has(method)) return undefined;

  if (isMemberAccess(object)) {
    return inManager &&
      unwrap(object.object).type === "ThisExpression" &&
      memberName(object) === "source"
      ? `this.source.${method}()`
      : undefined;
  }

  return object.type === "Identifier" && lineageOf(sourceFile, object.name, cwd, cache) === "model"
    ? `${object.name}.${method}()`
    : undefined;
}

/** `WL9030`: a repository method that only repeats a built-in. */
function repeatedMethods(
  sourceFile: ast.SourceFile,
  isRepositoryFile: boolean,
  cwd: string,
  cache: RepositoryCache,
): SourceFinding[] {
  const findings: SourceFinding[] = [];

  const inspect = (member: ast.Node, inManager: boolean): void => {
    if (
      member.type !== "MethodDefinition" &&
      member.type !== "PropertyDefinition" &&
      member.type !== "Property"
    )
      return;

    const kind: unknown = Reflect.get(member, "kind");

    if (kind === "constructor" || kind === "get" || kind === "set") return;

    const fn = child(member, "value");
    const name = keyName(child(member, "key"));

    if (!fn || !name || !isFunctionLike(fn)) return;

    const builtIn = repeatedBuiltIn(fn, inManager, sourceFile, cwd, cache);

    if (!builtIn) return;

    findings.push({
      code: "WL9030",
      severity: "warning",
      node: member,
      message: `\`${name}()\` only repeats \`${builtIn}\`. Call the repository's built-in method and remove this one.`,
    });
  };

  visitAll(sourceFile, (node) => {
    if (node.type === "ClassDeclaration" || node.type === "ClassExpression") {
      const lineage = classLineage(sourceFile, node, cwd, cache, 0);

      if (lineage !== "repository" && !isRepositoryFile) return;

      const body = child(node, "body");

      for (const member of body ? children(body, "body") : []) {
        inspect(member, lineage === "repository");
      }
    } else if (isRepositoryFile && node.type === "ObjectExpression") {
      for (const property of children(node, "properties")) inspect(property, false);
    }
  });

  return findings;
}

/**
 * The repository conventions of one file, all warnings:
 *
 * - `WL9028` a service or controller calls a data method on a model class;
 * - `WL9029` a `*.repository.ts` class or object that is not a `RepositoryManager`;
 * - `WL9030` a repository method that only passes its own arguments to a built-in.
 *
 * A model is a class whose base resolves, through the project's imports, to
 * `Model` or `Auth`; a name alone never makes one. Tests, seeds, migrations,
 * commands and models are not looked at.
 */
export function repositoryFindings(
  sourceFile: ast.SourceFile,
  relativePath: string,
  cwd: string,
  cache: RepositoryCache = createRepositoryCache(),
): SourceFinding[] {
  if (!relativePath.startsWith("src/") || TEST_FILE.test(relativePath)) return [];

  const isRepositoryFile = REPOSITORY_FILE.test(relativePath);
  const findings: SourceFinding[] = [];

  if (SERVICE_OR_CONTROLLER.test(relativePath) && !OUT_OF_SCOPE.test(relativePath)) {
    findings.push(...directModelCalls(sourceFile, cwd, cache));
  }

  if (isRepositoryFile) {
    findings.push(...unmanagedRepositories(sourceFile, cwd, cache));
  }

  if (isRepositoryFile || sourceFile.text.includes("RepositoryManager")) {
    findings.push(...repeatedMethods(sourceFile, isRepositoryFile, cwd, cache));
  }

  return findings;
}
