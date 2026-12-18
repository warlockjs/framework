import { readFileSync } from "node:fs";
import path from "node:path";
import * as ast from "../syntax/ast";
import { resolveLocal } from "./client-boundary-conventions";
import {
  calleeName,
  isMemberAccess,
  keyName,
  memberName,
  type SourceFinding,
  unwrap,
} from "./source-ast";

// ── WL9021: a Cascade column read as a property ─────────────────────────────

/** What the check knows about one model class. */
export type ModelFact = {
  /** The class it extends, so columns and members can be inherited. */
  parent: string | undefined;
  /** Top-level keys of `static schema`, or `undefined` when it cannot be read statically. */
  columns: ReadonlySet<string> | undefined;
  /** Instance members the class declares itself (getters, methods, fields). */
  members: ReadonlySet<string>;
  /**
   * Schema columns whose value is a plain object, with the type to show
   * (`object`, `record`, `array of objects`). Only statically readable
   * `v.object` / `v.record` / `v.array(v.object(...))` columns appear.
   */
  objectColumns?: ReadonlyMap<string, string>;
};

export type ModelFacts = ReadonlyMap<string, ModelFact>;

export const EMPTY_MODEL_FACTS: ModelFacts = new Map();

/** Public instance members of `Model`, which are real properties. */
const MODEL_MEMBERS: ReadonlySet<string> = new Set([
  "id",
  "uuid",
  "data",
  "isNew",
  "isActive",
  "createdAt",
  "updatedAt",
  "dirtyTracker",
  "loadedRelations",
  "trustedPrimaryKey",
  "constructor",
]);

/** Classes that are models without being declared in the project. */
const FRAMEWORK_MODELS: ReadonlySet<string> = new Set(["Model", "Auth"]);

/** Static finders that resolve to one model instance. */
const INSTANCE_FINDERS: ReadonlySet<string> = new Set([
  "find",
  "findOrFail",
  "first",
  "firstOrFail",
  "last",
  "create",
  "findOrCreate",
  "upsert",
  "hydrate",
  "latest",
  "oldest",
]);

const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/i;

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

/** Keys of the object literal inside `v.object({ ... })...`, or `undefined` if not static. */
function schemaKeys(
  expression: ast.Node | undefined,
  constants: ReadonlyMap<string, ast.Node>,
  depth = 0,
): Set<string> | undefined {
  if (!expression || depth > 4) return undefined;

  let current = unwrap(expression);

  if (current.type === "Identifier") {
    const constant = constants.get(current.name);

    return schemaKeys(constant, constants, depth + 1);
  }

  // Walk down `v.object({...}).allowUnknown().stripUnknown()`.
  while (ast.isCallExpression(current)) {
    const callee = unwrap(ast.expressionOf(current));

    if (!isMemberAccess(callee)) return undefined;

    if (memberName(callee) === "object") {
      const argument = children(current, "arguments")[0];

      if (!argument || !ast.isObjectLiteralExpression(argument)) return undefined;

      const keys = new Set<string>();

      for (const property of children(argument, "properties")) {
        if (property.type !== "Property") return undefined;

        const name = keyName(child(property, "key"));

        if (name === undefined) return undefined;
        keys.add(name);
      }

      return keys;
    }

    current = unwrap(ast.expressionOf(callee));
  }

  return undefined;
}

/** The `X` of the innermost `v.X(...)` call of a validator chain, with that call. */
function validatorBase(
  expression: ast.Node | undefined,
): { type: string; call: ast.Node } | undefined {
  if (!expression) return undefined;

  let current = unwrap(expression);
  let found: { type: string; call: ast.Node } | undefined;

  while (ast.isCallExpression(current)) {
    const callee = unwrap(ast.expressionOf(current));

    if (!isMemberAccess(callee)) return found;

    const name = memberName(callee);
    const receiver = unwrap(ast.expressionOf(callee));

    if (name && receiver.type === "Identifier") found = { type: name, call: current };

    current = receiver;
  }

  return found;
}

/** `object`, `record` or `array of objects` when a column validator stores a plain object. */
function objectColumnType(expression: ast.Node | undefined): string | undefined {
  const base = validatorBase(expression);

  if (!base) return undefined;
  if (base.type === "object" || base.type === "record") return base.type;

  if (base.type === "array") {
    const item = validatorBase(children(base.call, "arguments")[0]);

    return item?.type === "object" || item?.type === "record" ? "array of objects" : undefined;
  }

  return undefined;
}

/** The `v.object({...})` literal of a `static schema`, through constants and chained calls. */
function schemaLiteral(
  expression: ast.Node | undefined,
  constants: ReadonlyMap<string, ast.Node>,
  depth = 0,
): ast.Node | undefined {
  if (!expression || depth > 4) return undefined;

  const current = unwrap(expression);

  if (current.type === "Identifier")
    return schemaLiteral(constants.get(current.name), constants, depth + 1);

  const base = validatorBase(current);

  if (base?.type !== "object") return undefined;

  const argument = children(base.call, "arguments")[0];

  return argument && ast.isObjectLiteralExpression(argument) ? argument : undefined;
}

function objectColumnsOf(
  expression: ast.Node | undefined,
  constants: ReadonlyMap<string, ast.Node>,
): Map<string, string> {
  const columns = new Map<string, string>();
  const literal = schemaLiteral(expression, constants);

  if (!literal) return columns;

  for (const property of children(literal, "properties")) {
    if (property.type !== "Property") continue;

    const name = keyName(child(property, "key"));
    const type = objectColumnType(child(property, "value"));

    if (name !== undefined && type) columns.set(name, type);
  }

  return columns;
}

function classFact(
  declaration: ast.Node,
  constants: ReadonlyMap<string, ast.Node>,
): { name: string; fact: ModelFact } | undefined {
  const name = ast.declarationName(declaration);
  const superClass = child(declaration, "superClass");

  if (!name || !superClass) return undefined;

  const parent = unwrap(superClass);

  if (parent.type !== "Identifier") return undefined;

  const members = new Set<string>();
  let columns: Set<string> | undefined;
  let objectColumns: Map<string, string> | undefined;

  for (const member of children(child(declaration, "body") ?? declaration, "body")) {
    const memberKey = keyName(child(member, "key"));

    if (memberKey === undefined) continue;

    const isStatic = Reflect.get(member, "static") === true;

    if (isStatic) {
      if (memberKey === "schema" && member.type === "PropertyDefinition") {
        columns = schemaKeys(child(member, "value"), constants);
        objectColumns = objectColumnsOf(child(member, "value"), constants);
      }

      continue;
    }

    members.add(memberKey);
  }

  return { name, fact: { parent: parent.name, columns, members, objectColumns } };
}

/** The model classes declared in one parsed file. */
export function modelFactsOf(sourceFile: ast.SourceFile): Map<string, ModelFact> {
  const constants = new Map<string, ast.Node>();
  const facts = new Map<string, ModelFact>();

  visitAll(sourceFile, (node) => {
    if (node.type === "VariableDeclarator" && node.id.type === "Identifier" && node.init) {
      constants.set(node.id.name, node.init);
    }
  });

  visitAll(sourceFile, (node) => {
    if (!ast.isClassDeclaration(node)) return;

    const found = classFact(node, constants);

    if (found) facts.set(found.name, found.fact);
  });

  return facts;
}

/**
 * Gathers the model classes of `files` (project-relative). Unreadable or
 * unparsable files contribute nothing, as the per-file checks report them.
 */
export function collectModelFacts(cwd: string, files: readonly string[]): ModelFacts {
  const facts = new Map<string, ModelFact>();

  for (const file of files) {
    if (!/^src\/.*\.[cm]?[jt]sx?$/.test(file)) continue;

    try {
      const source = readFileSync(path.join(cwd, file), "utf8");

      // Cheap pre-filter: a model class extends something and declares a schema.
      if (!/\bextends\b/.test(source)) continue;

      for (const [name, fact] of modelFactsOf(ast.parseSourceFile(file, source))) {
        facts.set(name, fact);
      }
    } catch {
      continue;
    }
  }

  return facts;
}

type Resolved = {
  columns: ReadonlySet<string> | undefined;
  members: ReadonlySet<string>;
  objectColumns: ReadonlyMap<string, string>;
};

/** Resolve inheritance; `undefined` when the class is not a model. */
function resolveModel(name: string, facts: ModelFacts): Resolved | undefined {
  const members = new Set<string>(MODEL_MEMBERS);
  const columns = new Set<string>();
  const objectColumns = new Map<string, string>();
  let current: string | undefined = name;

  for (let depth = 0; depth < 10 && current !== undefined; depth++) {
    if (FRAMEWORK_MODELS.has(current) && !facts.has(current)) {
      return { columns: columns.size > 0 ? columns : undefined, members, objectColumns };
    }

    const fact = facts.get(current);

    if (!fact) return undefined;

    for (const member of fact.members) members.add(member);

    // A subclass column shadows the parent's, so only unseen columns count.
    for (const [column, type] of fact.objectColumns ?? []) {
      if (!columns.has(column)) objectColumns.set(column, type);
    }

    if (fact.columns) {
      for (const column of fact.columns) columns.add(column);
    }

    current = fact.parent;
  }

  return undefined;
}

/** How deep re-exports (`export * from`, `export { X } from`) are followed to find a declaration. */
// fixed: a guard against import cycles, not a tunable limit
const MAX_RESOLVE_DEPTH = 5;

/** What an annotation's name stands for: a class (`true`), a plain type (`false`), or unknown. */
type NameKind = boolean | undefined;

type ParsedFiles = Map<string, ast.SourceFile | undefined>;

function identifierOrLiteralName(node: ast.Node | undefined): string | undefined {
  if (!node) return undefined;
  if (node.type === "Identifier") return node.name;

  const value: unknown = Reflect.get(node, "value");

  return typeof value === "string" ? value : undefined;
}

/** `true` when any is a class, else `false` when any is a plain type, else unknown. */
function combineKinds(kinds: NameKind[]): NameKind {
  if (kinds.includes(true)) return true;

  return kinds.includes(false) ? false : undefined;
}

function parsedFile(file: string, cwd: string, parsed: ParsedFiles): ast.SourceFile | undefined {
  if (parsed.has(file)) return parsed.get(file);

  let sourceFile: ast.SourceFile | undefined;

  try {
    sourceFile = ast.parseSourceFile(file, readFileSync(path.join(cwd, file), "utf8"));
  } catch {
    sourceFile = undefined;
  }

  parsed.set(file, sourceFile);

  return sourceFile;
}

/** The statement a top-level export wraps, or the statement itself. */
function declarationOf(statement: ast.Node): ast.Node {
  if (
    statement.type === "ExportNamedDeclaration" ||
    statement.type === "ExportDefaultDeclaration"
  ) {
    return child(statement, "declaration") ?? statement;
  }

  return statement;
}

/**
 * What `name` stands for inside one file: the class or plain type it declares
 * at the top level, or what the module it is imported from exports under that
 * name. Unknown (`undefined`) when nothing can be resolved, so the caller keeps
 * treating the name as a model.
 */
function localNameKind(
  sourceFile: ast.SourceFile,
  name: string,
  cwd: string | undefined,
  parsed: ParsedFiles,
  depth: number,
): NameKind {
  const kinds: NameKind[] = [];

  for (const statement of children(sourceFile, "body")) {
    const declaration = declarationOf(statement);

    if (declaration.type === "ImportDeclaration") {
      for (const specifier of children(declaration, "specifiers")) {
        if (identifierOrLiteralName(child(specifier, "local")) !== name) continue;

        const imported =
          specifier.type === "ImportSpecifier"
            ? identifierOrLiteralName(child(specifier, "imported"))
            : specifier.type === "ImportDefaultSpecifier"
              ? "default"
              : undefined;
        const source = identifierOrLiteralName(child(declaration, "source"));

        if (!imported || !source || !cwd) {
          kinds.push(undefined);
          continue;
        }

        const resolved = resolveLocal(source, sourceFile.fileName, cwd);

        kinds.push(
          resolved ? exportedNameKind(resolved, imported, cwd, parsed, depth + 1) : undefined,
        );
      }

      continue;
    }

    if (ast.declarationName(declaration) !== name) continue;

    if (ast.isClassDeclaration(declaration)) kinds.push(true);
    else if (
      declaration.type === "TSTypeAliasDeclaration" ||
      declaration.type === "TSInterfaceDeclaration" ||
      declaration.type === "TSEnumDeclaration"
    ) {
      kinds.push(false);
    }
  }

  return combineKinds(kinds);
}

/** What the module `file` exports under `exportedName`, following re-exports. */
function exportedNameKind(
  file: string,
  exportedName: string,
  cwd: string,
  parsed: ParsedFiles,
  depth: number,
): NameKind {
  if (depth > MAX_RESOLVE_DEPTH) return undefined;

  const sourceFile = parsedFile(file, cwd, parsed);

  if (!sourceFile) return undefined;

  const kinds: NameKind[] = [];

  for (const statement of children(sourceFile, "body")) {
    if (statement.type === "ExportNamedDeclaration") {
      const declaration = child(statement, "declaration");

      if (declaration) {
        if (ast.declarationName(declaration) === exportedName) {
          kinds.push(
            ast.isClassDeclaration(declaration)
              ? true
              : declaration.type === "TSTypeAliasDeclaration" ||
                  declaration.type === "TSInterfaceDeclaration" ||
                  declaration.type === "TSEnumDeclaration"
                ? false
                : undefined,
          );
        }

        continue;
      }

      const source = identifierOrLiteralName(child(statement, "source"));

      for (const specifier of children(statement, "specifiers")) {
        if (identifierOrLiteralName(child(specifier, "exported")) !== exportedName) continue;

        const local = identifierOrLiteralName(child(specifier, "local"));

        if (!local) continue;

        if (!source) {
          kinds.push(localNameKind(sourceFile, local, cwd, parsed, depth + 1));
          continue;
        }

        const resolved = resolveLocal(source, file, cwd);

        kinds.push(
          resolved ? exportedNameKind(resolved, local, cwd, parsed, depth + 1) : undefined,
        );
      }
    } else if (statement.type === "ExportAllDeclaration" && !child(statement, "exported")) {
      const source = identifierOrLiteralName(child(statement, "source"));
      const resolved = source ? resolveLocal(source, file, cwd) : undefined;

      if (resolved) kinds.push(exportedNameKind(resolved, exportedName, cwd, parsed, depth + 1));
    }
  }

  return combineKinds(kinds);
}

/** `User`, `User | null`, `User | undefined`, as the model name. */
function annotatedModel(type: ast.Node | undefined): string | undefined {
  if (!type) return undefined;
  if (type.type === "TSTypeReference") {
    const typeName = child(type, "typeName");

    return typeName?.type === "Identifier" ? typeName.name : undefined;
  }
  if (type.type === "TSUnionType") {
    const names = children(type, "types")
      .filter((member) => member.type !== "TSNullKeyword" && member.type !== "TSUndefinedKeyword")
      .map((member) => annotatedModel(member));

    return names.length === 1 ? names[0] : undefined;
  }

  return undefined;
}

/** The model a value expression produces, from `new User()` or `await User.find()`. */
function producedModel(expression: ast.Node | undefined, facts: ModelFacts): string | undefined {
  if (!expression) return undefined;

  const value = unwrap(
    expression.type === "AwaitExpression" ? ast.expressionOf(expression) : expression,
  );

  if (ast.isNewExpression(value)) {
    const callee = unwrap(ast.expressionOf(value));

    return callee.type === "Identifier" && resolveModel(callee.name, facts)
      ? callee.name
      : undefined;
  }

  if (!ast.isCallExpression(value)) return undefined;

  const method = calleeName(value);

  if (!method || !INSTANCE_FINDERS.has(method)) return undefined;

  let root = unwrap(ast.expressionOf(value));

  while (isMemberAccess(root) || ast.isCallExpression(root)) {
    root = unwrap(ast.expressionOf(root));
  }

  return root.type === "Identifier" && resolveModel(root.name, facts) ? root.name : undefined;
}

/** Variables and parameters of one file that hold a model instance. */
function instanceVariables(
  sourceFile: ast.SourceFile,
  facts: ModelFacts,
  cwd: string | undefined,
): Map<string, string> {
  const declared = new Map<string, number>();
  const models = new Map<string, string>();
  const parsed: ParsedFiles = new Map();
  const kinds = new Map<string, NameKind>();

  // An annotation names a model only when its identifier resolves to a class: a
  // plain type or interface of the same name (declared here or imported) is not one.
  const annotated = (type: ast.Node | undefined): string | undefined => {
    const name = annotatedModel(type);

    if (!name) return undefined;

    if (!kinds.has(name)) kinds.set(name, localNameKind(sourceFile, name, cwd, parsed, 0));

    return kinds.get(name) === false ? undefined : name;
  };

  const declare = (name: string, model: string | undefined): void => {
    declared.set(name, (declared.get(name) ?? 0) + 1);
    if (model && resolveModel(model, facts)) models.set(name, model);
  };

  visitAll(sourceFile, (node) => {
    if (node.type === "VariableDeclarator") {
      const id = node.id;

      if (id.type !== "Identifier") return;

      declare(
        id.name,
        annotated(id.typeAnnotation?.typeAnnotation) ??
          producedModel(node.init ?? undefined, facts),
      );
    } else if (
      node.type === "FunctionDeclaration" ||
      node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression"
    ) {
      for (const parameter of children(node, "params")) {
        if (parameter.type !== "Identifier") continue;

        declare(parameter.name, annotated(parameter.typeAnnotation?.typeAnnotation));
      }
    }
  });

  // A name declared twice may hold different things in different scopes: skip it.
  for (const [name, count] of declared) {
    if (count > 1) models.delete(name);
  }

  return models;
}

function enclosingModel(node: ast.Node, facts: ModelFacts): string | undefined {
  for (let current = ast.parentOf(node); current; current = ast.parentOf(current)) {
    if (current.type === "MethodDefinition" && Reflect.get(current, "static") === true)
      return undefined;
    if (ast.isClassDeclaration(current)) {
      const name = ast.declarationName(current);

      return name && resolveModel(name, facts) ? name : undefined;
    }
  }

  return undefined;
}

function checkMember(
  node: ast.Node,
  receivers: ReadonlyMap<string, string>,
  facts: ModelFacts,
  sourceFile: ast.SourceFile,
  findings: SourceFinding[],
): void {
  if (!isMemberAccess(node)) return;

  const object = unwrap(node.object);
  let model: string | undefined;
  let receiver: string;

  if (object.type === "Identifier") {
    model = receivers.get(object.name);
    receiver = object.name;
  } else if (object.type === "ThisExpression") {
    model = enclosingModel(node, facts);
    receiver = "this";
  } else {
    return;
  }

  if (!model) return;

  const column = memberName(node);
  const resolved = resolveModel(model, facts);

  if (!column || !resolved?.columns?.has(column) || resolved.members.has(column)) return;

  const parent = ast.parentOf(node);
  const isCallee =
    parent && ast.isCallExpression(parent) && unwrap(ast.expressionOf(parent)) === node;

  if (isCallee) return;

  if (
    parent?.type === "UpdateExpression" ||
    (parent?.type === "UnaryExpression" && Reflect.get(parent, "operator") === "delete")
  ) {
    return;
  }

  const assignment =
    parent?.type === "AssignmentExpression" && child(parent, "left") === node ? parent : undefined;

  if (assignment) {
    const statement = ast.parentOf(assignment);
    const right = child(assignment, "right");
    const canFix =
      Reflect.get(assignment, "operator") === "=" &&
      statement?.type === "ExpressionStatement" &&
      right;

    findings.push({
      code: "WL9021",
      severity: "warning",
      node,
      message: `\`${receiver}.${column}\` writes a column as a property, so the model never sees the change. Use \`${receiver}.set("${column}", value)\`.`,
      fix: canFix
        ? {
            start: assignment.start,
            end: assignment.end,
            text: `${sourceFile.text.slice(node.object.start, node.object.end)}.set("${column}", ${sourceFile.text.slice(right.start, right.end)})`,
          }
        : undefined,
    });

    return;
  }

  const between = sourceFile.text.slice(node.object.end, node.end);
  const replaced = between.replace(/(\??\.)\s*[\w$]+$/, `$1get("${column}")`);

  findings.push({
    code: "WL9021",
    severity: "warning",
    node,
    message: `\`${receiver}.${column}\` reads a column as a property, which is undefined at runtime. Use \`${receiver}.get("${column}")\`.`,
    fix:
      node.computed || replaced === between
        ? undefined
        : { start: node.object.end, end: node.end, text: replaced },
  });
}

function receiverModel(
  object: ast.Node,
  receivers: ReadonlyMap<string, string>,
  facts: ModelFacts,
  node: ast.Node,
): string | undefined {
  const target = unwrap(object);

  if (target.type === "Identifier") return receivers.get(target.name);
  if (target.type === "ThisExpression") return enclosingModel(node, facts);

  return undefined;
}

function checkMerge(
  node: ast.Node,
  receivers: ReadonlyMap<string, string>,
  facts: ModelFacts,
  findings: SourceFinding[],
): void {
  if (!ast.isCallExpression(node)) return;

  const callee = unwrap(ast.expressionOf(node));

  if (!isMemberAccess(callee) || memberName(callee) !== "merge") return;

  const model = receiverModel(callee.object, receivers, facts, node);
  const resolved = model ? resolveModel(model, facts) : undefined;

  if (!resolved || resolved.objectColumns.size === 0) return;

  const argument = children(node, "arguments")[0];

  if (!argument || !ast.isObjectLiteralExpression(argument)) return;

  for (const property of children(argument, "properties")) {
    if (property.type !== "Property") continue;

    const key = keyName(child(property, "key"));
    const type = key === undefined ? undefined : resolved.objectColumns.get(key);

    if (key === undefined || !type) continue;

    findings.push({
      code: "WL9025",
      severity: "warning",
      node: property,
      message: `\`merge()\` deep-merges the \`${key}\` column (${type}), so keys missing from this value stay stored. Use \`set({ ${key}: ... })\` or \`set("${key}", value)\` to replace it.`,
    });
  }
}

/**
 * `WL9025` (warning): `model.merge({ column: {...} })` where the model's
 * schema declares `column` as an object, record or array-of-objects column.
 * `merge()` deep-merges plain objects, so a key left out of the new value is
 * kept in the stored one; `set()` replaces the column. No fix:
 * the two behave differently.
 *
 * Receivers resolve exactly as for `WL9021` (instances from `new`, finders,
 * annotations and `this`), and the schema must be statically readable, so a
 * `.merge()` on any other object is never flagged.
 */
export function modelMergeFindings(
  sourceFile: ast.SourceFile,
  facts: ModelFacts = EMPTY_MODEL_FACTS,
  cwd?: string,
): SourceFinding[] {
  if (TEST_FILE.test(sourceFile.fileName)) return [];

  const known = new Map<string, ModelFact>(facts);

  for (const [name, fact] of modelFactsOf(sourceFile)) known.set(name, fact);

  if (known.size === 0) return [];

  const receivers = instanceVariables(sourceFile, known, cwd);
  const findings: SourceFinding[] = [];

  visitAll(sourceFile, (node) => checkMerge(node, receivers, known, findings));

  return findings;
}

/**
 * `WL9021` (warning): `model.<column>` reads and writes on a Cascade model
 * instance. Model data lives behind `get()` / `set()`; the property is always
 * `undefined`.
 *
 * Instances are recognised from `new User()`, `await User.find()` (and the
 * other single-record finders), a `User` / `User | null` annotation, and
 * `this` inside a model class. An annotation counts only when its name
 * resolves to the model class: a `type` or `interface` of the same name, declared
 * in the file or imported from a module that exports one (`cwd` lets the
 * import be followed through relative, `app/` and `web/` paths and their
 * re-exports), is a plain type and is never checked. A name that cannot be
 * resolved is still read as the model. A name is compared with the model's
 * `static schema` keys when they can be read statically (an inline
 * `v.object({...})` or a constant of the same file); a model whose schema
 * cannot be resolved is not checked, because a loaded relation is also a
 * legitimate property.
 *
 * Reads carry a fix (`.get("column")`); so do plain `model.column = value;`
 * statements (`.set("column", value)`).
 */
export function modelPropertyReadFindings(
  sourceFile: ast.SourceFile,
  facts: ModelFacts = EMPTY_MODEL_FACTS,
  cwd?: string,
): SourceFinding[] {
  if (TEST_FILE.test(sourceFile.fileName)) return [];

  const known = new Map<string, ModelFact>(facts);

  // Models declared in the checked file are known even without project facts.
  for (const [name, fact] of modelFactsOf(sourceFile)) known.set(name, fact);

  if (known.size === 0) return [];

  const receivers = instanceVariables(sourceFile, known, cwd);
  const findings: SourceFinding[] = [];

  visitAll(sourceFile, (node) => checkMember(node, receivers, known, sourceFile, findings));

  return findings;
}
