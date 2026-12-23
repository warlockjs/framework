import { parse } from "@babel/parser";
import {
  isSpecialPageModule,
  MODULE_CONFIG_KEYS,
  MODULE_EXPORT_NAMES,
  type PageModuleKind,
} from "../module-config-schema";

type Statement = ReturnType<typeof parse>["program"]["body"][number];
type Expression = Extract<Statement, { type: "ExpressionStatement" }>["expression"];
type ObjectExpression = Extract<Expression, { type: "ObjectExpression" }>;
type ObjectProperty = Extract<ObjectExpression["properties"][number], { type: "ObjectProperty" }>;
type ValueNode = ObjectProperty["value"];

export type ModuleConfigRead = {
  route?: { path: string; name?: string };
  hydrate?: false;
  islands?: true;
  loaders?: "serial" | "parallel";
  prefix?: string;
  strictMode?: boolean;
  hasMiddleware: boolean;
  /**
   * Present (true) only when a DIRECT element of a LITERAL `config.middleware`
   * array is a `requireUser(...)` call, where `requireUser` is imported from
   * `"@warlock.js/web/session"` (aliased imports count). Spreads, identifiers,
   * conditionals, wrapper calls, `requireGuest()` and `config.action.middleware`
   * never count: the generator only types a guard it can prove.
   */
  guardsUser?: true;
  hasDefault: boolean;
  /**
   * Whether the module declares a runtime `config` export at all, regardless
   * of which (if any) of its fields could be read. Distinguishes "no
   * `config` export" from "a `config` export with nothing this cares about",
   * which {@link route}/{@link prefix}/{@link strictMode} alone cannot: both
   * leave every one of those fields `undefined`.
   */
  hasConfig: boolean;
  /** Present (true) only when the module exports `action` or `actions`. */
  declaresAction?: true;
  /** Includes direct and re-exported runtime loaders. */
  declaresLoader?: true;
  /** Live data and refresh configuration need the browser runtime. */
  requiresHydration?: true;
  /**
   * Page action names read statically: `"default"` for an `action` export, and
   * the keys of an `actions` object literal or `config.actions`. Sorted, unique.
   */
  actionNames?: string[];
  /**
   * The browser route names a module declares with `config.apiRoutes`: literal
   * route names, or `prefix.*` patterns covering every name under the prefix.
   * Declared in source order, unique. Absent when the config declares none.
   */
  apiRoutes?: string[];
  /**
   * The page's `config.uploads` declaration: `true`, `false` or
   * `{ maxTotalSize }`. Absent when the config declares none.
   */
  uploads?: boolean | UploadLimits;
};

type ModuleKind = PageModuleKind;

const allowedExports = new Set<string>(MODULE_EXPORT_NAMES);
const configKeys: Record<ModuleKind, ReadonlySet<string>> = {
  page: new Set(MODULE_CONFIG_KEYS.page),
  layout: new Set(MODULE_CONFIG_KEYS.layout),
  root: new Set(MODULE_CONFIG_KEYS.root),
};

function fail(sourceFile: string, detail: string): never {
  throw new Error(`Cannot read module config in "${sourceFile}": ${detail}.`);
}

function unwrap(node: ValueNode): ValueNode {
  switch (node.type) {
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
    case "TypeCastExpression":
    case "ParenthesizedExpression":
      return unwrap(node.expression);
    default:
      return node;
  }
}

type ModuleBinding =
  | { type: "const"; init: ValueNode; end: number }
  | { type: "import"; from: string }
  | { type: "other" };

/** What static string reading needs from a module: its text and top-level bindings. */
type StringScope = { source: string; bindings: ReadonlyMap<string, ModuleBinding> };

type StringResolution = { value: string } | { reason: string };

function createStringScope(
  body: ReturnType<typeof parse>["program"]["body"],
  source: string,
): StringScope {
  const bindings = new Map<string, ModuleBinding>();

  for (const statement of body) {
    if (statement.type === "ImportDeclaration") {
      for (const specifier of statement.specifiers) {
        bindings.set(specifier.local.name, { type: "import", from: statement.source.value });
      }
      continue;
    }

    const declaration: unknown =
      statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
    const node = declaration as Statement | null;

    if (node?.type === "VariableDeclaration") {
      for (const declarator of node.declarations) {
        if (declarator.id.type !== "Identifier") continue;
        bindings.set(
          declarator.id.name,
          node.kind === "const" && declarator.init
            ? { type: "const", init: declarator.init as ValueNode, end: declarator.end ?? 0 }
            : { type: "other" },
        );
      }
    } else if (
      (node?.type === "FunctionDeclaration" || node?.type === "ClassDeclaration") &&
      node.id
    ) {
      bindings.set(node.id.name, { type: "other" });
    }
  }

  return { source, bindings };
}

/**
 * Reads a string without running the module: a literal, a template literal, or
 * a module-level `const` (declared above its use) built the same way.
 */
function resolveString(node: ValueNode, scope: StringScope): StringResolution {
  const value = unwrap(node);
  const text = scope.source.slice(value.start ?? 0, value.end ?? 0);

  if (value.type === "StringLiteral") return { value: value.value };

  if (value.type === "TemplateLiteral") {
    let result = "";

    for (const [index, quasi] of value.quasis.entries()) {
      result += quasi.value.cooked ?? quasi.value.raw;
      const expression = value.expressions[index];
      if (expression === undefined) continue;

      const part = resolveString(expression as ValueNode, scope);
      if ("reason" in part) return part;
      result += part.value;
    }

    return { value: result };
  }

  if (value.type === "Identifier") {
    const binding = scope.bindings.get(value.name);

    if (binding === undefined) return { reason: `\`${value.name}\` is not declared in this file` };
    if (binding.type === "import") {
      return { reason: `\`${value.name}\` is imported from "${binding.from}"` };
    }
    if (binding.type === "other") {
      return { reason: `\`${value.name}\` is not a module-level \`const\` with a value` };
    }
    // Also rules out a constant that refers to itself.
    if (binding.end > (value.start ?? 0)) {
      return { reason: `\`${value.name}\` is declared after the place that uses it` };
    }

    return resolveString(binding.init, scope);
  }

  return { reason: `${quoted(text)} is computed at run time or is not a string` };
}

/** Source text in backticks; a template literal already brings its own. */
function quoted(text: string): string {
  return text.includes("`") ? text : `\`${text}\``;
}

function stringValue(node: ValueNode, scope: StringScope): string | undefined {
  const resolution = resolveString(node, scope);
  return "value" in resolution ? resolution.value : undefined;
}

/** The tail of a "must be a string" error: the expression, why, and what to do. */
function explainString(node: ValueNode, scope: StringScope): string {
  const resolution = resolveString(node, scope);
  if ("value" in resolution) return "";

  const expression = scope.source.slice(node.start ?? 0, node.end ?? 0);

  return (
    `. ${quoted(expression)} cannot be read without running the app: ${resolution.reason}. ` +
    "Allowed: a string literal, or a template literal or module-level `const` in this file " +
    "built only from string literals (`as const` and `satisfies` are fine). " +
    "Fix: write the value out, or declare the constant in this file above `config`"
  );
}

function booleanLiteral(node: ValueNode): boolean | undefined {
  const value = unwrap(node);
  return value.type === "BooleanLiteral" ? value.value : undefined;
}

/** A positive integer written as number literals joined by `*` (for example `10 * 1024 * 1024`). */
function numberExpression(node: ValueNode): number | undefined {
  const value = unwrap(node);
  if (value.type === "NumericLiteral") return value.value;
  if (value.type === "BinaryExpression" && value.operator === "*") {
    const left = numberExpression(value.left as ValueNode);
    const right = numberExpression(value.right as ValueNode);
    return left === undefined || right === undefined ? undefined : left * right;
  }
  return undefined;
}

/** The numeric limits a page's `config.uploads` object may set. */
type UploadLimits = { maxTotalSize?: number; maxFileSize?: number; maxFiles?: number };

const UPLOAD_LIMIT_NAMES = ["maxTotalSize", "maxFileSize", "maxFiles"] as const;

/** Reads `config.uploads`: a boolean literal, or an object literal with numeric limits. */
function readUploads(value: ValueNode, sourceFile: string): boolean | UploadLimits {
  const flag = booleanLiteral(value);
  if (flag !== undefined) return flag;

  const object = directObject(value, sourceFile, "config.uploads");
  const limits: UploadLimits = {};

  for (const member of object.properties) {
    const name = member.type === "ObjectProperty" ? propertyName(member, sourceFile) : undefined;
    const limit = UPLOAD_LIMIT_NAMES.find((candidate) => candidate === name);

    if (member.type !== "ObjectProperty" || limit === undefined) {
      fail(
        sourceFile,
        "config.uploads accepts only `maxTotalSize`, `maxFileSize` and `maxFiles` properties",
      );
    }

    const number = numberExpression(member.value);
    if (number === undefined || !Number.isInteger(number) || number <= 0) {
      fail(sourceFile, `config.uploads.${limit} must be a positive integer literal`);
    }

    limits[limit] = number;
  }

  return Object.keys(limits).length === 0 ? true : limits;
}

function propertyName(
  property:
    | ObjectProperty
    | Extract<ObjectExpression["properties"][number], { type: "ObjectMethod" }>,
  sourceFile: string,
): string {
  if (property.computed) fail(sourceFile, "a config object has a computed key");
  if (property.key.type === "Identifier") return property.key.name;
  if (property.key.type === "StringLiteral") return property.key.value;
  fail(sourceFile, "a config object has a non-string key");
}

function directObject(node: ValueNode, sourceFile: string, name: string): ObjectExpression {
  const value = unwrap(node);
  if (value.type !== "ObjectExpression") {
    fail(sourceFile, `the \`${name}\` export must be a directly exported object literal`);
  }
  return value;
}

function readRoute(
  value: ValueNode,
  sourceFile: string,
  scope: StringScope,
): { path: string; name?: string } {
  const path = stringValue(value, scope);
  if (path !== undefined) return { path };

  const object = unwrap(value);
  if (object.type !== "ObjectExpression") {
    fail(
      sourceFile,
      `the \`config.route\` export must be a directly exported object literal or a path string${explainString(value, scope)}`,
    );
  }
  let routePath: string | undefined;
  let name: string | undefined;
  const seen = new Set<string>();

  for (const member of object.properties) {
    if (member.type === "SpreadElement")
      fail(sourceFile, "config.route cannot spread another value");
    if (member.type !== "ObjectProperty") fail(sourceFile, "config.route cannot contain a method");
    const key = propertyName(member, sourceFile);
    if (key !== "path" && key !== "name")
      fail(sourceFile, `config.route has unknown key \`${key}\``);
    if (seen.has(key)) fail(sourceFile, `config.route declares \`${key}\` more than once`);
    seen.add(key);
    const literal = stringValue(member.value, scope);
    if (literal === undefined) {
      fail(
        sourceFile,
        `config.route.\`${key}\` must be a string literal${explainString(member.value, scope)}`,
      );
    }
    if (key === "path") routePath = literal;
    else name = literal;
  }

  if (routePath === undefined) fail(sourceFile, "config.route must declare a literal `path`");
  return name === undefined ? { path: routePath } : { path: routePath, name };
}

const SESSION_MODULE = "@warlock.js/web/session";

/**
 * Local names bound to `requireUser` imported (as a value) from
 * `"@warlock.js/web/session"`, so `import { requireUser as ru }` is honoured.
 */
function requireUserBindings(body: ReturnType<typeof parse>["program"]["body"]): Set<string> {
  const names = new Set<string>();

  for (const statement of body) {
    if (statement.type !== "ImportDeclaration") continue;
    if (statement.source.value !== SESSION_MODULE || statement.importKind === "type") continue;

    for (const specifier of statement.specifiers) {
      if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") continue;

      const imported =
        specifier.imported.type === "Identifier"
          ? specifier.imported.name
          : specifier.imported.value;

      if (imported === "requireUser") names.add(specifier.local.name);
    }
  }

  return names;
}

/** Whether a direct element of a literal `middleware` array is a `requireUser(...)` call. */
function middlewareGuardsUser(node: ValueNode, bindings: ReadonlySet<string>): boolean {
  if (bindings.size === 0) return false;

  const array = unwrap(node);

  if (array.type !== "ArrayExpression") return false;

  return array.elements.some((element) => {
    if (element === null || element.type === "SpreadElement") return false;

    const call = unwrap(element as ValueNode);

    return (
      call.type === "CallExpression" &&
      call.callee.type === "Identifier" &&
      bindings.has(call.callee.name)
    );
  });
}

/** `config.apiRoutes` entries: a route name, or a `prefix.*` pattern (`"orders.*"`). */
const API_ROUTE_DECLARATION = /^[^*\s]+(?:\.\*)?$/;

/** Reads `config.apiRoutes` as an array of static, well-formed route declarations. */
function readApiRoutes(value: ValueNode, sourceFile: string, scope: StringScope): string[] {
  const array = unwrap(value);
  if (array.type !== "ArrayExpression") {
    fail(sourceFile, "config.apiRoutes must be an array literal of route names");
  }
  const names: string[] = [];
  for (const element of array.elements) {
    const literal = element === null ? undefined : stringValue(element as ValueNode, scope);
    if (literal === undefined || !API_ROUTE_DECLARATION.test(literal)) {
      fail(
        sourceFile,
        `config.apiRoutes entries must be string literals: a route name such as "orders.show", or a prefix pattern such as "orders.*"${
          element === null ? "" : explainString(element as ValueNode, scope)
        }`,
      );
    }
    if (!names.includes(literal)) names.push(literal);
  }
  return names;
}

function inspectConfig(
  declarator: { id: { type: string; name?: string }; init?: ValueNode | null },
  sourceFile: string,
  kind: ModuleKind,
  bindings: ReadonlySet<string>,
  scope: StringScope,
): Pick<
  ModuleConfigRead,
  | "route"
  | "hydrate"
  | "islands"
  | "loaders"
  | "requiresHydration"
  | "prefix"
  | "strictMode"
  | "hasMiddleware"
  | "guardsUser"
  | "apiRoutes"
  | "uploads"
> & {
  actionKeys: string[];
} {
  if (declarator.id.type !== "Identifier" || declarator.id.name !== "config" || !declarator.init) {
    fail(sourceFile, "the `config` export cannot use an alias or destructuring");
  }
  const object = directObject(declarator.init, sourceFile, "config");
  const seen = new Set<string>();
  let route: ModuleConfigRead["route"];
  let hydrate: false | undefined;
  let islands: true | undefined;
  let loaders: ModuleConfigRead["loaders"];
  let prefix: string | undefined;
  let strictMode: boolean | undefined;
  let hasMiddleware = false;
  let guardsUser = false;
  let apiRoutes: string[] | undefined;
  let uploads: boolean | UploadLimits | undefined;
  const actionKeys: string[] = [];

  for (const member of object.properties) {
    if (member.type === "SpreadElement") fail(sourceFile, "config cannot spread another value");
    const key = propertyName(member, sourceFile);
    if (!configKeys[kind].has(key))
      fail(sourceFile, `config key \`${key}\` is not allowed in a ${kind} module`);
    if (seen.has(key)) fail(sourceFile, `config declares \`${key}\` more than once`);
    seen.add(key);

    if (member.type === "ObjectMethod") {
      if (
        member.kind !== "method" ||
        (key !== "metadata" && (kind !== "page" || key !== "sitemap"))
      ) {
        fail(sourceFile, `config.${key} must be a property value, not an accessor or method`);
      }
      continue;
    }

    if (key === "middleware") {
      hasMiddleware = true;
      guardsUser = middlewareGuardsUser(member.value, bindings);
    }
    if (key === "actions") actionKeys.push(...literalKeys(member.value));
    if (key === "route") route = readRoute(member.value, sourceFile, scope);
    if (key === "apiRoutes") apiRoutes = readApiRoutes(member.value, sourceFile, scope);
    if (key === "uploads") uploads = readUploads(member.value, sourceFile);
    if (key === "loaders") {
      const mode = stringValue(member.value, scope);
      if (mode !== "serial" && mode !== "parallel")
        fail(
          sourceFile,
          `config.loaders must be a "serial" or "parallel" literal${explainString(member.value, scope)}`,
        );
      loaders = mode;
    }
    if (key === "islands") {
      const enabled = booleanLiteral(member.value);
      if (enabled === undefined) fail(sourceFile, "config.islands must be a boolean literal");
      if (enabled) islands = true;
    }
    if (key === "hydrate") {
      const value = booleanLiteral(member.value);
      if (value === undefined) fail(sourceFile, "config.hydrate must be a boolean literal");
      if (value === false) hydrate = false;
    }
    if (key === "prefix") {
      const value = stringValue(member.value, scope);
      if (value === undefined) {
        fail(
          sourceFile,
          `config.prefix must be a string literal${explainString(member.value, scope)}`,
        );
      }
      prefix = value;
    }
    if (key === "strictMode") {
      const value = booleanLiteral(member.value);
      if (value === undefined) fail(sourceFile, "config.strictMode must be a boolean literal");
      strictMode = value;
    }
  }

  if (islands && hydrate !== false) fail(sourceFile, "config.islands requires hydrate: false");
  if (hydrate === false) {
    if (isSpecialPageModule(sourceFile))
      fail(sourceFile, "config.hydrate is only supported on ordinary pages");
    if (seen.has("live")) fail(sourceFile, "config.live requires hydration");
    if (seen.has("refresh")) fail(sourceFile, "config.refresh requires hydration");
  }

  return {
    ...(route === undefined ? {} : { route }),
    ...(hydrate === false ? { hydrate } : {}),
    ...(islands ? { islands } : {}),
    ...(loaders ? { loaders } : {}),
    ...(prefix === undefined ? {} : { prefix }),
    ...(strictMode === undefined ? {} : { strictMode }),
    hasMiddleware,
    ...(guardsUser ? { guardsUser: true as const } : {}),
    ...(apiRoutes === undefined ? {} : { apiRoutes }),
    ...(uploads === undefined ? {} : { uploads }),
    ...(seen.has("live") || seen.has("refresh") ? { requiresHydration: true as const } : {}),
    actionKeys,
  };
}

/** Plain-identifier or string keys of an object literal; anything unreadable is skipped. */
function literalKeys(node: ValueNode): string[] {
  const value = unwrap(node);
  if (value.type !== "ObjectExpression") return [];
  const keys: string[] = [];
  for (const member of value.properties) {
    if (member.type === "SpreadElement" || member.computed) continue;
    if (member.key.type === "Identifier") keys.push(member.key.name);
    else if (member.key.type === "StringLiteral") keys.push(member.key.value);
  }
  return keys;
}

/**
 * Statically inspects a page, layout, or root module without loading it.
 * Runtime named exports are deliberately a closed set so misspellings and
 * legacy declarations fail during discovery instead of being silently ignored.
 */
export function readModuleConfig(
  sourceFile: string,
  source: string,
  kind: ModuleKind,
  options: { allowMissingDefault?: boolean } = {},
): ModuleConfigRead {
  let program: ReturnType<typeof parse>["program"];
  try {
    program = parse(source, {
      sourceType: "module",
      plugins: ["typescript", "jsx"],
      errorRecovery: false,
    }).program;
  } catch (error) {
    fail(sourceFile, `the file could not be parsed (${(error as Error).message})`);
  }

  let route: ModuleConfigRead["route"];
  let prefix: string | undefined;
  let strictMode: boolean | undefined;
  let hasMiddleware = false;
  let guardsUser = false;
  let apiRoutes: string[] | undefined;
  let uploads: boolean | UploadLimits | undefined;
  let hydrate: false | undefined;
  let islands: true | undefined;
  let loaders: ModuleConfigRead["loaders"];
  let hasDefault = false;
  let declaresAction = false;
  let declaresLoader = false;
  let requiresHydration = false;
  let hasSingleAction = false;
  const actionNames = new Set<string>();
  let configSeen = false;
  const bindings = requireUserBindings(program.body);
  const strings = createStringScope(program.body, source);

  for (const statement of program.body) {
    if (statement.type === "ExportAllDeclaration") {
      if (statement.exportKind !== "type")
        fail(sourceFile, "export-star declarations are not allowed");
      continue;
    }
    if (statement.type === "ExportDefaultDeclaration") {
      if ((statement.declaration as { type: string }).type !== "TSInterfaceDeclaration")
        hasDefault = true;
      continue;
    }
    if (statement.type !== "ExportNamedDeclaration" || statement.exportKind === "type") continue;
    for (const specifier of statement.specifiers) {
      if (specifier.type !== "ExportSpecifier")
        fail(sourceFile, "namespace re-exports are not allowed");
      if (specifier.exportKind === "type") continue;
      const exported =
        specifier.exported.type === "Identifier"
          ? specifier.exported.name
          : specifier.exported.value;
      if (!allowedExports.has(exported))
        fail(sourceFile, `runtime export \`${exported}\` is not allowed`);
      if (exported === "config")
        fail(sourceFile, "the `config` export cannot use an export list or alias");
      if (exported === "default") hasDefault = true;
      if (exported === "action" || exported === "actions") declaresAction = true;
      if (exported === "action") hasSingleAction = true;
      if (exported === "loader") declaresLoader = true;
    }

    if (!statement.declaration) continue;
    if (statement.declaration.type !== "VariableDeclaration") {
      const declaration = statement.declaration as { id?: { type: string; name?: string } };
      const name = declaration.id?.type === "Identifier" ? declaration.id.name : undefined;
      if (!name || !allowedExports.has(name) || name === "config" || name === "default") {
        fail(
          sourceFile,
          `runtime export "${name ?? "<unnamed>"}" is not allowed. Allowed exports: ${MODULE_EXPORT_NAMES.join(", ")}`,
        );
      }
      if (name === "action" || name === "actions") declaresAction = true;
      if (name === "action") hasSingleAction = true;
      if (name === "loader") declaresLoader = true;
      continue;
    }
    for (const declarator of statement.declaration.declarations) {
      if (declarator.id.type !== "Identifier")
        fail(sourceFile, "runtime exports cannot use destructuring");
      const name = declarator.id.name;
      if (!allowedExports.has(name) || name === "default")
        fail(sourceFile, `runtime export \`${name}\` is not allowed`);
      if (name === "action" || name === "actions") declaresAction = true;
      if (name === "action") hasSingleAction = true;
      if (name === "loader") declaresLoader = true;
      if (name === "actions" && declarator.init) {
        for (const key of literalKeys(declarator.init as ValueNode)) actionNames.add(key);
      }
      if (name !== "config") continue;
      if (configSeen) fail(sourceFile, "the module declares `config` more than once");
      if (statement.declaration.kind !== "const") {
        fail(sourceFile, "the `config` export must be declared with `const`");
      }
      configSeen = true;
      const read = inspectConfig(declarator, sourceFile, kind, bindings, strings);
      route = read.route;
      hydrate = read.hydrate;
      islands = read.islands;
      loaders = read.loaders;
      requiresHydration = read.requiresHydration === true;
      prefix = read.prefix;
      strictMode = read.strictMode;
      hasMiddleware = read.hasMiddleware;
      guardsUser = read.guardsUser === true;
      apiRoutes = read.apiRoutes;
      uploads = read.uploads;
      for (const key of read.actionKeys) actionNames.add(key);
    }
  }

  if (kind === "page" && !hasDefault && options.allowMissingDefault !== true)
    fail(sourceFile, "a page module requires a runtime default export");
  if (hasSingleAction) actionNames.add("default");
  return {
    ...(route === undefined ? {} : { route }),
    ...(hydrate === false ? { hydrate } : {}),
    ...(islands ? { islands } : {}),
    ...(loaders ? { loaders } : {}),
    ...(prefix === undefined ? {} : { prefix }),
    ...(strictMode === undefined ? {} : { strictMode }),
    hasMiddleware,
    ...(guardsUser ? { guardsUser: true as const } : {}),
    ...(apiRoutes === undefined ? {} : { apiRoutes }),
    ...(uploads === undefined ? {} : { uploads }),
    hasDefault,
    hasConfig: configSeen,
    ...(actionNames.size > 0 ? { actionNames: [...actionNames].sort() } : {}),
    ...(requiresHydration ? { requiresHydration: true as const } : {}),
    ...(declaresLoader ? { declaresLoader: true as const } : {}),
    ...(declaresAction ? { declaresAction: true as const } : {}),
  };
}

/**
 * Raised when a page/layout/root module and its setup companion BOTH export
 * `config`.
 *
 * Mirrors the runtime contract a setup file is composed under
 * (`../server/compose-page-module.ts`'s `composePageModule`, which spreads
 * `{ ...uiModule, ...setupModule }` and refuses exactly this): `config` is one
 * export, owned by exactly one file, never assembled field-by-field out of
 * both. Refusing it here, statically, means a build fails with this message
 * instead of quietly reading whichever file happened to come first and
 * shipping a page under the wrong declared name.
 */
export class DuplicateModuleConfigExportError extends Error {
  public constructor(
    public readonly primaryFile: string,
    public readonly setupFile: string,
  ) {
    super(
      `Cannot read module config: both "${primaryFile}" and "${setupFile}" export \`config\`. ` +
        "A module and its setup companion may declare `config` in exactly one file.",
    );
    this.name = "DuplicateModuleConfigExportError";
  }
}

/**
 * Merges a module's own declarations with its optional setup companion's, the
 * STATIC equivalent of the runtime's `composePageModule`.
 *
 * `config` — and therefore `route`/`prefix`/`strictMode`/`hasMiddleware`, all
 * of which live inside it — comes from WHICHEVER of the two files declares
 * it, never unconditionally from the setup file. That is the fix for Real-
 * Estate #15: a page whose `config` needs `typeof loader` types it `satisfies
 * PageConfig<typeof loader>` and keeps `config` in the `.page.tsx` itself,
 * moving only `loader` into the companion `.setup.ts` — so a setup file's
 * mere existence must never make the primary file's own `config` invisible.
 *
 * `action`/`actions` may still live in either file (or both, additively, the
 * way `actionNames`/`declaresAction` already worked before this fix) — those
 * are independent exports the runtime also composes by spreading, and nothing
 * here changes their contract.
 *
 * Takes already-parsed reads (rather than reading files itself) so a caller
 * that already caches `readModuleConfig` per physical file — discovery reads
 * every layout on a page's chain repeatedly — spends no extra parse on this.
 */
export function mergeModuleConfigReads(
  primaryFile: string,
  primaryRead: ModuleConfigRead,
  setupFile: string | undefined,
  setupRead: ModuleConfigRead | undefined,
): ModuleConfigRead {
  if (setupFile === undefined || setupRead === undefined) return primaryRead;

  if (primaryRead.hasConfig && setupRead.hasConfig) {
    throw new DuplicateModuleConfigExportError(primaryFile, setupFile);
  }

  const configOwner = primaryRead.hasConfig
    ? primaryRead
    : setupRead.hasConfig
      ? setupRead
      : undefined;

  const actionNames = [
    ...new Set([...(primaryRead.actionNames ?? []), ...(setupRead.actionNames ?? [])]),
  ].sort();

  return {
    ...(configOwner?.route === undefined ? {} : { route: configOwner.route }),
    ...(configOwner?.requiresHydration ? { requiresHydration: true as const } : {}),
    ...(configOwner?.loaders ? { loaders: configOwner.loaders } : {}),
    ...(configOwner?.islands ? { islands: configOwner.islands } : {}),
    ...(configOwner?.hydrate === false ? { hydrate: false as const } : {}),
    ...(configOwner?.prefix === undefined ? {} : { prefix: configOwner.prefix }),
    ...(configOwner?.strictMode === undefined ? {} : { strictMode: configOwner.strictMode }),
    hasMiddleware: configOwner?.hasMiddleware ?? false,
    ...(configOwner?.guardsUser === true ? { guardsUser: true as const } : {}),
    ...(configOwner?.apiRoutes === undefined ? {} : { apiRoutes: configOwner.apiRoutes }),
    ...(configOwner?.uploads === undefined ? {} : { uploads: configOwner.uploads }),
    hasDefault: primaryRead.hasDefault,
    hasConfig: primaryRead.hasConfig || setupRead.hasConfig,
    ...(actionNames.length > 0 ? { actionNames } : {}),
    ...(primaryRead.declaresLoader || setupRead.declaresLoader
      ? { declaresLoader: true as const }
      : {}),
    ...(primaryRead.declaresAction || setupRead.declaresAction
      ? { declaresAction: true as const }
      : {}),
  };
}

/**
 * Reads a module's declarations composed with its optional setup companion in
 * one call, for callers that have no reason to cache the individual reads
 * themselves. See {@link mergeModuleConfigReads} for the composition rule.
 */
export function readComposedModuleConfig(
  primary: { sourceFile: string; source: string },
  setup: { sourceFile: string; source: string } | undefined,
  kind: ModuleKind,
): ModuleConfigRead {
  const primaryRead = readModuleConfig(primary.sourceFile, primary.source, kind, {
    allowMissingDefault: true,
  });

  const setupRead =
    setup === undefined
      ? undefined
      : readModuleConfig(setup.sourceFile, setup.source, kind, { allowMissingDefault: true });

  return mergeModuleConfigReads(primary.sourceFile, primaryRead, setup?.sourceFile, setupRead);
}
