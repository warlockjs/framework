import type * as TsMorph from "ts-morph";
import type { Codemod, CodemodContext, CodemodOutput, SourceFile } from "../types";
import { manualAt } from "./helpers";

const REPOSITORY_NAME = /repository$/i;
const REPOSITORY_MODULE = /(?:^|\/)repositories(?:\/|$)|[./-]repository(?:\.[cm]?[jt]sx?)?$/i;

/**
 * 5.78: `deleteMany({})` on a repository throws, `deleteAll()` deletes every
 * record. Rewrites the calls that pass a literal `{}`; lists the ones whose
 * filter may turn out empty. Other `deleteMany` calls (a MongoDB collection,
 * storage) are left alone.
 */
export const repositoryDeleteAll: Codemod = {
  id: "repository-delete-all",
  version: "5.78.0",
  package: "@warlock.js/core",
  title: "Replace `deleteMany({})` on a repository with `deleteAll()`",
  skill: "use-repository",
  run(context) {
    const { Node, SyntaxKind } = context.tsMorph;
    const output: CodemodOutput = { edits: [], manual: [] };
    // An app's own deleteAll() may do something else, or call deleteMany({}) itself.
    const hasOwnDeleteAll = context.sourceFiles.some((sourceFile) =>
      sourceFile
        .getDescendantsOfKind(SyntaxKind.ClassDeclaration)
        .some((declaration) => isRepositoryClass(declaration) && declaresDeleteAll(declaration)),
    );

    for (const sourceFile of context.sourceFiles) {
      for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
        const callee = call.getExpression();
        if (!Node.isPropertyAccessExpression(callee) || callee.getName() !== "deleteMany") continue;
        const [filter, ...rest] = call.getArguments();
        if (!filter || rest.length > 0) continue;
        if (!isRepository(context, sourceFile, callee.getExpression())) continue;

        const emptiness = emptinessOf(context, filter);
        if (emptiness === "no") continue;

        if (emptiness === "maybe") {
          output.manual.push(
            manualAt(
              context,
              call,
              "`deleteMany()` throws when its filter is `{}`, and this filter can be empty. Skip the call when there is no condition, or call `deleteAll()` if every record should go.",
            ),
          );
          continue;
        }

        if (hasOwnDeleteAll) {
          output.manual.push(
            manualAt(
              context,
              call,
              "`deleteMany({})` throws; repositories now have `deleteAll()`. A repository in this app declares its own `deleteAll()`: remove it if it only deletes every record, then call the built-in one here.",
            ),
          );
          continue;
        }

        output.edits.push({
          file: context.relativePath(sourceFile),
          start: callee.getNameNode().getStart(),
          end: call.getEnd(),
          text: "deleteAll()",
          line: call.getStartLineNumber(),
          description: "deleteMany({}) is now deleteAll()",
        });
      }
    }

    return output;
  },
};

function isRepositoryClass(declaration: TsMorph.ClassLikeDeclarationBase): boolean {
  const base = declaration.getExtends()?.getExpression().getText() ?? "";

  return base === "RepositoryManager" || REPOSITORY_NAME.test(base);
}

function declaresDeleteAll(declaration: TsMorph.ClassLikeDeclarationBase): boolean {
  return Boolean(
    declaration.getInstanceMethod("deleteAll") ?? declaration.getInstanceProperty("deleteAll"),
  );
}

/** Whether `receiver` is a repository, by its class, its name or the module it comes from. */
function isRepository(
  context: CodemodContext,
  sourceFile: SourceFile,
  receiver: TsMorph.Node,
): boolean {
  const { Node } = context.tsMorph;
  const node = unwrap(context, receiver);

  if (Node.isThisExpression(node) || Node.isSuperExpression(node)) {
    const owner = node.getFirstAncestor(
      (ancestor) => Node.isClassDeclaration(ancestor) || Node.isClassExpression(ancestor),
    );

    return owner !== undefined && isRepositoryClass(owner as TsMorph.ClassDeclaration);
  }

  if (Node.isNewExpression(node)) return REPOSITORY_NAME.test(node.getExpression().getText());
  if (Node.isPropertyAccessExpression(node)) return REPOSITORY_NAME.test(node.getName());
  if (!Node.isIdentifier(node)) return false;

  const name = node.getText();

  return (
    REPOSITORY_NAME.test(name) ||
    sourceFile
      .getImportDeclarations()
      .some(
        (declaration) =>
          REPOSITORY_MODULE.test(declaration.getModuleSpecifierValue()) &&
          (declaration.getDefaultImport()?.getText() === name ||
            declaration
              .getNamedImports()
              .some(
                (specifier) =>
                  (specifier.getAliasNode()?.getText() ?? specifier.getName()) === name,
              )),
      )
  );
}

/** Whether a filter is the literal `{}`, or could be empty when the call runs. */
function emptinessOf(context: CodemodContext, filter: TsMorph.Node): "yes" | "maybe" | "no" {
  const { Node } = context.tsMorph;
  const node = unwrap(context, filter);

  if (Node.isObjectLiteralExpression(node)) {
    const properties = node.getProperties();
    if (properties.length === 0) return "yes";

    return properties.every((property) => Node.isSpreadAssignment(property)) ? "maybe" : "no";
  }

  if (!Node.isIdentifier(node)) return "no";

  for (const definition of node.getSymbol()?.getDeclarations() ?? []) {
    if (!Node.isVariableDeclaration(definition)) continue;
    const initializer = definition.getInitializer();
    if (!initializer) continue;
    const value = unwrap(context, initializer);
    if (Node.isObjectLiteralExpression(value) && emptinessOf(context, value) !== "no") {
      return "maybe";
    }
  }

  return "no";
}

/** The expression inside parentheses, `as`, `satisfies`, `<T>` and `!`. */
function unwrap(context: CodemodContext, node: TsMorph.Node): TsMorph.Node {
  const { Node } = context.tsMorph;
  let current = node;

  while (
    Node.isParenthesizedExpression(current) ||
    Node.isAsExpression(current) ||
    Node.isSatisfiesExpression(current) ||
    Node.isTypeAssertion(current) ||
    Node.isNonNullExpression(current)
  ) {
    current = current.getExpression();
  }

  return current;
}
