import * as ast from "../tooling/syntax/ast";

/**
 * What one page (or one module) can look up in the translation table, derived
 * from static source. Consumers decide what to ship; this type only says which
 * keys a client render may ask for.
 *
 * - `keys` are exact keys. A key also delivers its whole subtree, so a declared
 *   group (`"members"`) and a literal leaf (`"members.title"`) use one matching
 *   rule.
 * - `prefixes` come from template keys with a static prefix
 *   (`` trans(`statuses.${status}`) `` gives `"statuses."`). Every key that
 *   starts with one is reachable.
 * - `dynamic` is set when a lookup key cannot be known before render. The
 *   consumer must then assume every key is reachable.
 */
export type TranslationUsage = {
  readonly keys: readonly string[];
  readonly prefixes: readonly string[];
  /**
   * Key-shaped string literals written anywhere in the walked modules, outside
   * a recognized lookup (a helper's argument, a constant, an object that maps to
   * keys, a prop). A literal counts as used when it equals an existing key or is
   * the base of plural variants (`"cart.items"` reaches `"cart.items_one"` and
   * `"cart.items_other"`). It never reaches a subtree: `"client"` ships a key
   * named `client`, not every `client.*` key. A literal ending in `.`
   * (`"statuses."`) is a prefix and reaches every key under it.
   */
  readonly literals: readonly string[];
  /** The static heads of template literals with substitutions, which reach every key that starts with one. */
  readonly literalPrefixes: readonly string[];
  readonly dynamic: boolean;
  /** Where each unresolvable lookup was written, for diagnostics. */
  readonly dynamicSites: readonly TranslationDynamicSite[];
};

export type TranslationDynamicSite = {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  /** The source text of the lookup's key argument, as written. */
  readonly text: string;
};

/** What one source file contributes: its own usage plus the modules it loads at run time. */
export type TranslationSourceScan = {
  readonly usage: TranslationUsage;
  /** Specifiers of value imports, re-exports and dynamic `import()` calls. */
  readonly imports: readonly string[];
};

/** The translator functions every framework and application spelling resolves to, with the key's argument index. */
const TRANSLATOR_KEY_ARGUMENT: Readonly<Record<string, number>> = Object.freeze({
  trans: 0,
  t: 0,
  transX: 0,
  transFrom: 1,
});

/** Factories that return a translator bound to the current request or page. */
const TRANSLATOR_FACTORIES = new Set(["useTrans"]);

/**
 * Names that are translators only through a binding. `trans`, `transX` and
 * `transFrom` are specific enough to read by name; `t` is also the usual name
 * of an easing progress, a callback parameter or a minified local, so a call
 * counts only when `t` resolves to a translator: the result of `useTrans()`, an
 * import of a translator, or a parameter typed as one.
 */
const BINDING_ONLY_TRANSLATORS = new Set(["t"]);

/** Type names that mark a parameter as a translator, such as `(t: Translate) => …`. */
const TRANSLATOR_TYPE_NAMES = new Set([
  "Translate",
  "Translator",
  "TFunction",
  "TranslateFunction",
]);

/** Third-party and minified sources: their local `t` and `e` are never a page's translator. */
const THIRD_PARTY_SOURCE = /(?:^|[\\/])node_modules[\\/]|\.min\.[cm]?[jt]sx?$/i;

/** Parent node types in which a bare translator identifier is handed on as a value. */
const VALUE_POSITIONS = new Set([
  "CallExpression",
  "NewExpression",
  "JSXExpressionContainer",
  "Property",
  "ArrayExpression",
  "ReturnStatement",
  "AssignmentExpression",
  "VariableDeclarator",
  "ArrowFunctionExpression",
  "ConditionalExpression",
  "LogicalExpression",
  "SpreadElement",
]);

/** Build a usage value from parts, deduplicated and frozen. */
export function usageOf(parts: {
  readonly keys?: readonly string[];
  readonly prefixes?: readonly string[];
  readonly literals?: readonly string[];
  readonly literalPrefixes?: readonly string[];
  readonly dynamic?: boolean;
  readonly dynamicSites?: readonly TranslationDynamicSite[];
}): TranslationUsage {
  return Object.freeze({
    keys: Object.freeze([...new Set(parts.keys ?? [])]),
    prefixes: Object.freeze([...new Set(parts.prefixes ?? [])]),
    literals: Object.freeze([...new Set(parts.literals ?? [])]),
    literalPrefixes: Object.freeze([...new Set(parts.literalPrefixes ?? [])]),
    dynamic: parts.dynamic === true,
    dynamicSites: Object.freeze([...(parts.dynamicSites ?? [])]),
  });
}

export const EMPTY_TRANSLATION_USAGE: TranslationUsage = usageOf({});

/**
 * Turn one `config.translations` entry into the usage it declares.
 *
 * `"statuses.*"` declares every key under `statuses.`, `"members"` declares a
 * key and its subtree, and `"*"` declares everything. A wildcard anywhere but
 * the final `.*`, or an empty entry, is refused rather than guessed at.
 */
export function translationDeclarationUsage(entry: string, file: string): TranslationUsage {
  const invalid = (): Error =>
    new Error(
      `config.translations entry ${JSON.stringify(entry)} in "${file}" must be a translation key, ` +
        'a group, or a prefix such as "statuses.*"; a wildcard is allowed only as the final ".*".',
    );

  if (entry.length === 0 || /\s/.test(entry)) throw invalid();
  if (entry === "*") return usageOf({ prefixes: [""] });

  if (entry.endsWith(".*")) {
    const prefix = entry.slice(0, -1);
    if (prefix.includes("*") || prefix.includes("..")) throw invalid();
    return usageOf({ prefixes: [prefix] });
  }

  if (entry.includes("*")) throw invalid();

  return usageOf({ keys: [entry] });
}

/**
 * What a setup file's `config.translations` holds. A string array adds keys.
 * `{ keys, exhaustive: true }` adds the same keys and states that they cover
 * every computed lookup in the page's graph, so those lookups no longer make
 * the page ship every key. Entries are a key, a group, `prefix.*` or `*`.
 */
export type TranslationDeclaration =
  | readonly string[]
  | {
      readonly keys: readonly string[];
      /** `true` treats the declared keys as covering every computed lookup in the page's graph. */
      readonly exhaustive?: boolean;
    };

/** The union of several usages: a dynamic lookup anywhere makes the union dynamic. */
export function mergeTranslationUsage(usages: readonly TranslationUsage[]): TranslationUsage {
  return usageOf({
    keys: usages.flatMap((usage) => usage.keys),
    prefixes: usages.flatMap((usage) => usage.prefixes),
    literals: usages.flatMap((usage) => usage.literals),
    literalPrefixes: usages.flatMap((usage) => usage.literalPrefixes),
    dynamic: usages.some((usage) => usage.dynamic),
    dynamicSites: usages.flatMap((usage) => usage.dynamicSites),
  });
}

/**
 * Whether `key` is `declared`, lives under it, or is one of its plural
 * variants. The localization runtime resolves `trans("cart.items", { count })`
 * to `cart.items_one`, `cart.items_other` and the other count suffixes, so a
 * name that is only a base of such keys reaches them. A suffix is one segment:
 * `"cart.items_one"` matches `"cart.items"`, `"cart.items_one.note"` does not.
 */
function reaches(declared: string, key: string): boolean {
  if (declared.endsWith(".")) return key.startsWith(declared);
  if (key === declared || key.startsWith(`${declared}.`)) return true;

  return reachesVariant(declared, key);
}

/**
 * Whether `key` is `literal` itself or one of its plural variants. A free
 * string literal names a key, not a group, so it never reaches a subtree; only
 * a trailing-dot literal, which is plainly a prefix, does.
 */
function reachesLiteral(literal: string, key: string): boolean {
  if (literal.endsWith(".")) return key.startsWith(literal);

  return key === literal || reachesVariant(literal, key);
}

function reachesVariant(declared: string, key: string): boolean {
  if (!key.startsWith(`${declared}_`)) return false;

  return !key.includes(".", declared.length);
}

/** Whether a usage can reach `key`. A dynamic usage reaches every key. */
export function isTranslationKeyUsed(usage: TranslationUsage, key: string): boolean {
  if (usage.dynamic) return true;
  if (usage.keys.some((declared) => reaches(declared, key))) return true;
  if (usage.literals.some((literal) => reachesLiteral(literal, key))) return true;

  return (
    usage.prefixes.some((prefix) => key.startsWith(prefix)) ||
    usage.literalPrefixes.some((prefix) => key.startsWith(prefix))
  );
}

/** Whether a string could be a translation key, a group or a key prefix: dotted word segments, no spaces. */
const KEY_SHAPE = /^[A-Za-z_$][\w$-]*(?:\.[\w$-]+)*\.?$/;

/** Longest literal considered; a real key is far shorter, and anything longer is prose or data. */
const MAX_LITERAL_LENGTH = 160;

function isKeyShaped(text: string): boolean {
  return text.length <= MAX_LITERAL_LENGTH && KEY_SHAPE.test(text);
}

type KeyCandidate = { readonly kind: "key" | "prefix"; readonly value: string };

/** Candidates, `"dynamic"` when the key is unknown, or `"none"` when there is no key (an inline translation object, no argument). */
type KeyResolution = readonly KeyCandidate[] | "dynamic" | "none";

function unwrap(node: ast.Node): ast.Node {
  let current = node;
  while (
    current.type === "ParenthesizedExpression" ||
    current.type === "TSAsExpression" ||
    current.type === "TSSatisfiesExpression" ||
    current.type === "TSNonNullExpression"
  ) {
    current = current.expression;
  }
  return current;
}

function combine(left: KeyResolution, right: KeyResolution): KeyResolution {
  if (left === "dynamic" || right === "dynamic") return "dynamic";
  if (left === "none") return right;
  if (right === "none") return left;
  return [...left, ...right];
}

function resolveKeyExpression(
  node: ast.Node | undefined,
  constants: ReadonlyMap<string, string>,
): KeyResolution {
  if (node === undefined) return "none";

  const value = unwrap(node);

  if (value.type === "Literal" && typeof value.value === "string") {
    return [{ kind: "key", value: value.value }];
  }

  if (value.type === "TemplateLiteral") {
    const head = value.quasis[0]?.value.cooked ?? "";
    if (head.length === 0) return "dynamic";
    return value.expressions.length === 0
      ? [{ kind: "key", value: head }]
      : [{ kind: "prefix", value: head }];
  }

  if (value.type === "Identifier") {
    const constant = constants.get(value.name);
    return constant === undefined ? "dynamic" : [{ kind: "key", value: constant }];
  }

  if (value.type === "ConditionalExpression") {
    return combine(
      resolveKeyExpression(value.consequent, constants),
      resolveKeyExpression(value.alternate, constants),
    );
  }

  if (value.type === "LogicalExpression") {
    return combine(
      resolveKeyExpression(value.left, constants),
      resolveKeyExpression(value.right, constants),
    );
  }

  // An inline `{ en: "...", ar: "..." }` translation carries its own text.
  if (value.type === "ObjectExpression") return "none";

  return "dynamic";
}

/** Top-level `const NAME = "literal"` declarations, which a key may name through an identifier. */
function moduleConstants(source: ast.SourceFile): Map<string, string> {
  const constants = new Map<string, string>();

  for (const statement of source.body) {
    const declaration =
      statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;

    if (declaration?.type !== "VariableDeclaration" || declaration.kind !== "const") continue;

    for (const declarator of declaration.declarations) {
      if (declarator.id.type !== "Identifier" || declarator.init === null) continue;

      const init = unwrap(declarator.init);

      if (init.type === "Literal" && typeof init.value === "string") {
        constants.set(declarator.id.name, init.value);
      } else if (init.type === "TemplateLiteral" && init.expressions.length === 0) {
        constants.set(declarator.id.name, init.quasis[0]?.value.cooked ?? "");
      }
    }
  }

  return constants;
}

type TranslatorNames = {
  /** Local names bound to the result of a translator factory. */
  readonly bindings: ReadonlySet<string>;
  /** Local name to imported name, for an import that renames a translator. */
  readonly aliases: ReadonlyMap<string, string>;
  /** Local names that look like a translator but import something else, such as `import { translateCopy as t }`. */
  readonly notTranslators: ReadonlySet<string>;
  /** Translator factory names, including an aliased import of one. */
  readonly factories: ReadonlySet<string>;
};

/**
 * Local names bound to a translator: the result of `useTrans()`, including an
 * aliased import of it. Calling one of them is a lookup like calling `trans`.
 * The bare name `t` is not read by name: see `BINDING_ONLY_TRANSLATORS`.
 * An import whose local name is a translator name but whose imported name is
 * not (`import { translateCopy as t }`, `import t from "./copy"`) is recorded
 * as not a translator in this file.
 */
function translatorNames(source: ast.SourceFile): TranslatorNames {
  const factories = new Set(TRANSLATOR_FACTORIES);
  const bindings = new Set<string>();
  const aliases = new Map<string, string>();
  const notTranslators = new Set<string>();

  for (const statement of source.body) {
    if (statement.type !== "ImportDeclaration") continue;
    for (const specifier of statement.specifiers) {
      const local = specifier.local.name;
      const imported =
        specifier.type !== "ImportSpecifier"
          ? ""
          : specifier.imported.type === "Identifier"
            ? specifier.imported.name
            : "";

      if (TRANSLATOR_FACTORIES.has(imported)) factories.add(local);
      if (!Object.hasOwn(TRANSLATOR_KEY_ARGUMENT, local)) continue;

      if (Object.hasOwn(TRANSLATOR_KEY_ARGUMENT, imported)) {
        aliases.set(local, imported);
      } else if (!TRANSLATOR_FACTORIES.has(imported)) {
        notTranslators.add(local);
      }
    }
  }

  const visit = (node: ast.Node): void => {
    if (
      node.type === "VariableDeclarator" &&
      node.id.type === "Identifier" &&
      node.init !== null &&
      node.init.type === "CallExpression" &&
      node.init.callee.type === "Identifier" &&
      factories.has(node.init.callee.name)
    ) {
      bindings.add(node.id.name);
    }
    ast.forEachChild(node, visit);
  };

  ast.forEachChild(source, visit);

  // A name bound to `useTrans()` is a translator whatever else it was imported as.
  for (const name of bindings) notTranslators.delete(name);

  return { bindings, aliases, notTranslators, factories };
}

/** What a name resolves to at one place in a file. */
type Binding = "translator" | "other" | "unbound";

/** Whether a type annotation names a translator: `Translate`, `Translator`, `typeof trans`. */
function isTranslatorType(annotation: ast.Node | null | undefined): boolean {
  if (annotation === null || annotation === undefined) return false;

  const type = annotation.type === "TSTypeAnnotation" ? annotation.typeAnnotation : annotation;

  if (type.type === "TSTypeReference") {
    return type.typeName.type === "Identifier" && TRANSLATOR_TYPE_NAMES.has(type.typeName.name);
  }

  if (type.type === "TSTypeQuery") {
    return (
      type.exprName.type === "Identifier" &&
      Object.hasOwn(TRANSLATOR_KEY_ARGUMENT, type.exprName.name)
    );
  }

  return false;
}

/** The identifier a binding pattern declares under `name`, looking through defaults, rest, object and array patterns. */
function patternBinding(pattern: ast.Node | null | undefined, name: string): ast.Node | undefined {
  if (pattern === null || pattern === undefined) return undefined;

  switch (pattern.type) {
    case "Identifier":
      return pattern.name === name ? pattern : undefined;
    case "AssignmentPattern":
      return patternBinding(pattern.left, name);
    case "RestElement":
      return patternBinding(pattern.argument, name);
    case "ArrayPattern":
      for (const element of pattern.elements) {
        const found = patternBinding(element, name);
        if (found !== undefined) return found;
      }
      return undefined;
    case "ObjectPattern":
      for (const property of pattern.properties) {
        const found = patternBinding(
          property.type === "RestElement" ? property.argument : property.value,
          name,
        );
        if (found !== undefined) return found;
      }
      return undefined;
    default:
      return undefined;
  }
}

/** Whether a variable declarator binds `name` to a translator: `const t = useTrans()` or `const t: Translate = …`. */
function declaratorBinding(
  declarator: ast.Node & { type: "VariableDeclarator" },
  name: string,
  factories: ReadonlySet<string>,
): Binding | undefined {
  const bound = patternBinding(declarator.id, name);

  if (bound === undefined) return undefined;

  if (declarator.id.type === "Identifier") {
    const init = declarator.init === null ? undefined : unwrap(declarator.init);

    if (
      init?.type === "CallExpression" &&
      init.callee.type === "Identifier" &&
      factories.has(init.callee.name)
    ) {
      return "translator";
    }

    // `const t = trans`: a copy of a translator that is one by name.
    if (
      init?.type === "Identifier" &&
      !BINDING_ONLY_TRANSLATORS.has(init.name) &&
      Object.hasOwn(TRANSLATOR_KEY_ARGUMENT, init.name)
    ) {
      return "translator";
    }

    if (isTranslatorType(declarator.id.typeAnnotation)) return "translator";
  }

  return "other";
}

/** The loose shape of the type nodes read below: only the fields this scanner looks at. */
type TypeNode = {
  type: string;
  [field: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

/** Whether the members of an object type declare `key` with a translator type. */
function membersTypeKey(members: readonly TypeNode[], key: string): boolean {
  return members.some(
    (member) =>
      member.type === "TSPropertySignature" &&
      ((member.key.type === "Identifier" && member.key.name === key) ||
        (member.key.type === "Literal" && member.key.value === key)) &&
      isTranslatorType(member.typeAnnotation),
  );
}

/**
 * Whether an object type, written inline or named by a type or interface
 * declared in the same file, gives `key` a translator type. A type imported
 * from another file cannot be read here, so its `t` is not counted.
 */
function objectTypeHasTranslator(
  type: TypeNode | null | undefined,
  key: string,
  program: ast.Node,
  seen: Set<string> = new Set(),
): boolean {
  if (type === null || type === undefined) return false;

  if (type.type === "TSTypeAnnotation") {
    return objectTypeHasTranslator(type.typeAnnotation, key, program, seen);
  }

  if (type.type === "TSTypeLiteral") return membersTypeKey(type.members, key);

  if (type.type === "TSIntersectionType") {
    return type.types.some((part: TypeNode) => objectTypeHasTranslator(part, key, program, seen));
  }

  if (type.type === "TSTypeReference" && type.typeName.type === "Identifier") {
    const name: string = type.typeName.name;

    if (seen.has(name)) return false;
    seen.add(name);

    for (const statement of (program as unknown as { body: TypeNode[] }).body) {
      const declaration =
        statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
          ? statement.declaration
          : statement;

      if (declaration?.id?.name !== name) continue;

      if (declaration.type === "TSInterfaceDeclaration") {
        if (membersTypeKey(declaration.body.body, key)) return true;

        return (declaration.extends ?? []).some(
          (parent: TypeNode) =>
            parent.expression?.type === "Identifier" &&
            objectTypeHasTranslator(
              { type: "TSTypeReference", typeName: parent.expression },
              key,
              program,
              seen,
            ),
        );
      }

      if (declaration.type === "TSTypeAliasDeclaration") {
        return objectTypeHasTranslator(declaration.typeAnnotation, key, program, seen);
      }
    }
  }

  return false;
}

/** The key a destructured parameter reads `name` from: `t` for `{ t }`, `t` for `{ t: renamed }`. */
function destructuredKey(pattern: TypeNode, name: string): string | undefined {
  if (pattern.type !== "ObjectPattern") return undefined;

  for (const property of pattern.properties as TypeNode[]) {
    if (property.type !== "Property") continue;

    const value =
      property.value.type === "AssignmentPattern" ? property.value.left : property.value;

    if (value.type === "Identifier" && value.name === name && property.key.type === "Identifier") {
      return property.key.name;
    }
  }

  return undefined;
}

/** What `name` is when `scope` declares it directly, or `undefined` when `scope` does not declare it. */
function declaredIn(
  scope: ast.Node,
  name: string,
  names: TranslatorNames,
  factories: ReadonlySet<string>,
): Binding | undefined {
  switch (scope.type) {
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
      for (const parameter of scope.params) {
        const bound = patternBinding(parameter, name);
        if (bound === undefined) continue;

        const typed = parameter.type === "AssignmentPattern" ? parameter.left : parameter;

        if (typed.type === "Identifier" && isTranslatorType(typed.typeAnnotation)) {
          return "translator";
        }

        // `({ t }: { t: Translate })` and `({ t }: Props)`: the type gives `t` its translator type.
        const key = destructuredKey(typed as unknown as TypeNode, name);

        if (key !== undefined && typed.type === "ObjectPattern") {
          let root: ast.Node = scope;

          for (let up = ast.parentOf(root); up !== undefined; up = ast.parentOf(up)) root = up;

          if (objectTypeHasTranslator((typed as unknown as TypeNode).typeAnnotation, key, root)) {
            return "translator";
          }
        }

        return "other";
      }
      return undefined;
    case "CatchClause":
      return patternBinding(scope.param, name) === undefined ? undefined : "other";
    case "ForStatement":
    case "ForInStatement":
    case "ForOfStatement": {
      const head = scope.type === "ForStatement" ? scope.init : scope.left;

      if (head?.type !== "VariableDeclaration") return undefined;

      return head.declarations.some((declarator) => patternBinding(declarator.id, name))
        ? "other"
        : undefined;
    }
    case "Program":
    case "BlockStatement":
    case "StaticBlock": {
      for (const statement of scope.body) {
        const declaration =
          statement.type === "ExportNamedDeclaration" ||
          statement.type === "ExportDefaultDeclaration"
            ? statement.declaration
            : statement;

        if (declaration === null || declaration === undefined) continue;

        if (declaration.type === "VariableDeclaration") {
          for (const declarator of declaration.declarations) {
            const found = declaratorBinding(declarator, name, factories);
            if (found !== undefined) return found;
          }
        } else if (
          (declaration.type === "FunctionDeclaration" || declaration.type === "ClassDeclaration") &&
          declaration.id?.name === name
        ) {
          return "other";
        } else if (declaration.type === "ImportDeclaration") {
          for (const specifier of declaration.specifiers) {
            if (specifier.local.name !== name) continue;

            return names.aliases.has(name) ? "translator" : "other";
          }
        }
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

/** Resolve `name` as seen from `from`, walking outwards through function parameters and block declarations. */
function resolveBinding(
  name: string,
  from: ast.Node,
  names: TranslatorNames,
  factories: ReadonlySet<string>,
): Binding {
  for (let scope = ast.parentOf(from); scope !== undefined; scope = ast.parentOf(scope)) {
    const found = declaredIn(scope, name, names, factories);
    if (found !== undefined) return found;
  }

  return "unbound";
}

function isTranslatorName(name: string, names: TranslatorNames, at: ast.Node): boolean {
  if (BINDING_ONLY_TRANSLATORS.has(name)) {
    return resolveBinding(name, at, names, names.factories) === "translator";
  }

  if (names.notTranslators.has(name)) return false;

  return Object.hasOwn(TRANSLATOR_KEY_ARGUMENT, name) || names.bindings.has(name);
}

/**
 * Scan one source file for translation lookups and the modules it loads.
 *
 * Literal keys, static-prefix templates, identifiers bound to a module-level
 * string constant, and choices between those (`a ? "x" : "y"`) all resolve. Any
 * other key expression is `dynamic`, and so is a translator that escapes as a
 * value (passed on, returned, stored): whoever receives it can call it with any
 * key. A translator name imported from something that is not a translator
 * (`import { translateCopy as t }`) is not a translator in that file.
 *
 * `trans`, `transX` and `transFrom` are translators by name. `t` is one only
 * where it resolves to a translator: bound from `useTrans()`, imported as a
 * translator (`import { t } from "@warlock.js/core"`), or a parameter typed as
 * one (`(t: Translate) => …`). A local `const t = (x) => x * x` or a callback
 * parameter `(t) => t(1)` is not a lookup. Sources under `node_modules` and
 * minified files (`*.min.js`) are skipped.
 */
export function scanTranslationSource(fileName: string, text: string): TranslationSourceScan {
  // Vendored and minified code is not the page's own: its `t` is never a translator.
  if (THIRD_PARTY_SOURCE.test(fileName)) return { usage: EMPTY_TRANSLATION_USAGE, imports: [] };

  const source = ast.parseSourceFile(fileName, text);
  const constants = moduleConstants(source);
  const names = translatorNames(source);
  const keys: string[] = [];
  const prefixes: string[] = [];
  const literals: string[] = [];
  const literalPrefixes: string[] = [];
  const dynamicSites: TranslationDynamicSite[] = [];
  const imports: string[] = [];

  const markDynamic = (node: ast.Node, lookup: string): void => {
    dynamicSites.push({ file: fileName, ...ast.positionOf(source, node), text: lookup });
  };

  const visit = (node: ast.Node): void => {
    if (node.type === "ImportDeclaration") {
      const specifiers = node.specifiers;
      const typeOnly =
        node.importKind === "type" ||
        (specifiers.length > 0 &&
          specifiers.every(
            (specifier) => specifier.type === "ImportSpecifier" && specifier.importKind === "type",
          ));
      if (!typeOnly) imports.push(node.source.value);
    } else if (
      (node.type === "ExportNamedDeclaration" || node.type === "ExportAllDeclaration") &&
      node.source !== null &&
      node.exportKind !== "type"
    ) {
      imports.push(node.source.value);
    } else if (node.type === "ImportExpression") {
      const specifier = unwrap(node.source);
      if (specifier.type === "Literal" && typeof specifier.value === "string") {
        imports.push(specifier.value);
      }
    } else if (node.type === "CallExpression") {
      const callee = unwrap(node.callee);

      if (callee.type === "Identifier" && isTranslatorName(callee.name, names, node)) {
        const index = TRANSLATOR_KEY_ARGUMENT[names.aliases.get(callee.name) ?? callee.name] ?? 0;
        const argument = node.arguments[index];
        const resolution =
          argument === undefined
            ? "none"
            : argument.type === "SpreadElement"
              ? "dynamic"
              : resolveKeyExpression(argument, constants);

        if (resolution === "dynamic") {
          markDynamic(argument ?? node, argument === undefined ? "" : sourceText(text, argument));
        } else if (resolution !== "none") {
          for (const candidate of resolution) {
            if (candidate.kind === "key") keys.push(candidate.value);
            else prefixes.push(candidate.value);
          }
        }
      }
    } else if (node.type === "Identifier" && isTranslatorName(node.name, names, node)) {
      const parent = ast.parentOf(node);
      if (parent !== undefined && escapesAsValue(parent, node)) markDynamic(node, node.name);
    } else if (node.type === "Literal" && typeof node.value === "string") {
      if (!isModuleSpecifier(node) && isKeyShaped(node.value)) literals.push(node.value);
    } else if (node.type === "TemplateLiteral") {
      const head = node.quasis[0]?.value.cooked ?? "";
      if (isKeyShaped(head)) {
        (node.expressions.length === 0 ? literals : literalPrefixes).push(head);
      }
    }

    ast.forEachChild(node, visit);
  };

  ast.forEachChild(source, visit);

  return {
    usage: usageOf({
      keys,
      prefixes,
      // A literal already read as a lookup key is not repeated.
      literals: literals.filter((literal) => !keys.includes(literal)),
      literalPrefixes: literalPrefixes.filter((literal) => !prefixes.includes(literal)),
      dynamic: dynamicSites.length > 0,
      dynamicSites,
    }),
    imports: [...new Set(imports)],
  };
}

/** The specifier of an import, re-export or dynamic import: a module path, never a translation key. */
function isModuleSpecifier(node: ast.Node): boolean {
  const parent = ast.parentOf(node);

  if (parent === undefined) return false;

  switch (parent.type) {
    case "ImportDeclaration":
    case "ExportNamedDeclaration":
    case "ExportAllDeclaration":
    case "ImportExpression":
      return parent.source === node;
    default:
      return false;
  }
}

/** A translator identifier handed on as a value, rather than called or declared. */
function escapesAsValue(parent: ast.Node, node: ast.Node): boolean {
  if (!VALUE_POSITIONS.has(parent.type)) return false;

  switch (parent.type) {
    case "ArrayExpression":
      // `useMemo(() => …, [t])`: a dependency list only watches the translator.
      return !isHookDependencyList(parent);
    case "CallExpression":
    case "NewExpression":
      return parent.callee !== node;
    case "Property":
      return parent.value === node;
    case "VariableDeclarator":
      return parent.init === node;
    case "ArrowFunctionExpression":
      return parent.body === node;
    case "AssignmentExpression":
      return parent.right === node;
    default:
      return true;
  }
}

/** An array that is the last argument of a `use*` hook call. */
function isHookDependencyList(array: ast.Node): boolean {
  const call = ast.parentOf(array);

  if (call === undefined || call.type !== "CallExpression") return false;
  if (call.arguments[call.arguments.length - 1] !== array) return false;
  if (call.callee.type !== "Identifier") return false;

  return /^use[A-Z]/.test(call.callee.name);
}

function sourceText(text: string, node: ast.Node): string {
  return text.slice(node.start, node.end);
}

/** A parsed `config.translations`: its raw entries and whether they cover every computed lookup. */
type TranslationDeclarationSource = {
  readonly entries: readonly string[];
  readonly exhaustive: boolean;
};

/**
 * The `config.translations` declaration of a page's setup file, as its raw
 * entries. Read statically, like `config.route`, so the build never runs the
 * file. `undefined` when the file declares none. Accepts the plain array and
 * the `{ keys, exhaustive }` form; see `readTranslationDeclaration` for the flag.
 */
export function readTranslationDeclarations(
  fileName: string,
  text: string,
): readonly string[] | undefined {
  return readTranslationDeclaration(fileName, text)?.entries;
}

/**
 * Like `readTranslationDeclarations`, plus whether the declaration is
 * exhaustive: `{ keys: [...], exhaustive: true }` states that the keys cover
 * every computed lookup in the page's graph.
 */
export function readTranslationDeclaration(
  fileName: string,
  text: string,
): TranslationDeclarationSource | undefined {
  const source = ast.parseSourceFile(fileName, text);
  const malformed = (): Error =>
    new Error(
      `config.translations in "${fileName}" must be an array of string literals, or ` +
        "an object { keys: [string literals], exhaustive: true | false }.",
    );

  const readEntries = (node: ast.Node): string[] => {
    const array = unwrap(node);
    if (array.type !== "ArrayExpression") throw malformed();

    return array.elements.map((element) => {
      const literal = element === null ? undefined : unwrap(element);
      if (literal?.type !== "Literal" || typeof literal.value !== "string") throw malformed();
      return literal.value;
    });
  };

  const propertyName = (property: ast.Node): string | undefined => {
    if (property.type !== "Property" || property.computed) return undefined;

    return property.key.type === "Identifier"
      ? property.key.name
      : property.key.type === "Literal" && typeof property.key.value === "string"
        ? property.key.value
        : undefined;
  };

  for (const statement of source.body) {
    const declaration =
      statement.type === "ExportNamedDeclaration" ? statement.declaration : undefined;
    if (declaration?.type !== "VariableDeclaration") continue;

    for (const declarator of declaration.declarations) {
      if (declarator.id.type !== "Identifier" || declarator.id.name !== "config") continue;
      if (declarator.init === null) continue;

      const init = unwrap(declarator.init);
      if (init.type !== "ObjectExpression") continue;

      for (const property of init.properties) {
        if (property.type !== "Property" || propertyName(property) !== "translations") continue;

        const value = unwrap(property.value);
        if (value.type !== "ObjectExpression") {
          return { entries: readEntries(value), exhaustive: false };
        }

        let entries: string[] | undefined;
        let exhaustive = false;

        for (const member of value.properties) {
          const name = propertyName(member);
          if (member.type !== "Property" || name === undefined) throw malformed();

          if (name === "keys") {
            entries = readEntries(member.value);
          } else if (name === "exhaustive") {
            const flag = unwrap(member.value);
            if (flag.type !== "Literal" || typeof flag.value !== "boolean") throw malformed();
            exhaustive = flag.value;
          } else {
            throw malformed();
          }
        }

        if (entries === undefined) throw malformed();

        return { entries, exhaustive };
      }
    }
  }

  return undefined;
}
