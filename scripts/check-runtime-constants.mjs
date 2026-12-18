#!/usr/bin/env node
/**
 * Runtime-constants check (T-313).
 *
 * Rule (see AGENTS.md): a module-level numeric constant in `packages/<name>/src` that changes runtime behaviour
 * is a `DEFAULT_*` constant used as the fallback of a documented config key or per-call option. A value that
 * must stay fixed (protocol or format limit, internal invariant) keeps its `UPPER_CASE` name and carries a
 * `// fixed: <reason>` comment on the line directly above it (or trailing on the same line).
 *
 * A finding is a column-0 `const UPPER_CASE = <numeric literal or numeric expression>` (also `export const`)
 * whose name does not start with `DEFAULT_` and that has no non-empty `// fixed: <reason>` comment.
 * Spec/test files, `.d.ts`, fixture/test directories and generated files are skipped.
 *
 * Baseline ratchet: `scripts/runtime-constants-baseline.json` lists today's backlog as sorted
 * `"<path> <NAME>"` entries (no line numbers, so edits above a constant do not churn it). The check fails only
 * on findings that are not in the baseline. Baseline entries that no longer exist are reported as stale.
 *
 * Usage:
 *   node scripts/check-runtime-constants.mjs            check against the baseline
 *   node scripts/check-runtime-constants.mjs --strict   stale baseline entries fail too
 *   node scripts/check-runtime-constants.mjs --update   rewrite the baseline from the current findings
 *   node scripts/check-runtime-constants.mjs --json     machine-readable output
 *   --root <dir>        repository root to scan (default: this repository)
 *   --baseline <file>   baseline file (default: scripts/runtime-constants-baseline.json under the root)
 *
 * Exit codes:
 *   0  no new findings (stale entries only warn), or --update succeeded
 *   1  new findings, or stale entries with --strict
 *   2  usage error or unreadable/invalid baseline
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_FILE = /\.(ts|tsx|mts)$/;
const SKIPPED_FILE = /\.(spec|test)\.(ts|tsx|mts)$|\.d\.(ts|mts)$|\.generated\./;
const SKIPPED_DIRECTORIES = new Set([
  "node_modules",
  "dist",
  "esm",
  "cjs",
  "coverage",
  "__fixtures__",
  "fixtures",
  "tests",
  "__tests__",
  "generated",
  ".git",
]);
const DECLARATION = /^(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*(?::\s*number\s*)?=\s*(.*)$/;
const NUMBER_TOKEN =
  /0[xX][0-9a-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?n?/g;
const MAX_STATEMENT_LINES = 6;

/** Remove line comments and inline block comments; numeric expressions hold neither strings nor comments. */
function stripComments(text) {
  return text
    .replace(/\/\*.*?\*\//g, "")
    .replace(/\/\/.*$/, "")
    .trim();
}

/** True for `30 * 1000`, `0x10`, `(1_024 * 1_024) / 2`, optionally followed by `as const`. */
export function isNumericExpression(expression) {
  const text = expression
    .replace(/;\s*$/, "")
    .replace(/\s+as\s+const\s*$/, "")
    .trim();
  if (!text) return false;
  if (!/\d/.test(text)) return false;
  const rest = text.replace(NUMBER_TOKEN, "").replace(/[\s+\-*/%()<>]|\*\*/g, "");
  return rest === "";
}

function hasFixedReason(line) {
  const match = /\/\/\s*fixed:\s*(.*)$/.exec(line);
  return Boolean(match && match[1].trim());
}

/** Findings of one source text: `{ line, name, value }` in source order. */
export function findConstantsInSource(source) {
  const lines = source.split(/\r?\n/);
  const findings = [];
  let inBlockComment = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (inBlockComment) {
      if (line.includes("*/")) inBlockComment = false;
      continue;
    }
    if (line.startsWith("/*") && !line.includes("*/")) {
      inBlockComment = true;
      continue;
    }
    const match = DECLARATION.exec(line);
    if (!match) continue;
    const [, name, firstPart] = match;
    // Gather a multi-line expression until the statement ends with `;`.
    let expression = stripComments(firstPart);
    let last = index;
    while (
      !expression.endsWith(";") &&
      last - index < MAX_STATEMENT_LINES &&
      last + 1 < lines.length &&
      (/[+\-*/%(<>]$/.test(expression) ||
        expression === "" ||
        /^\s*[+\-*/%)<>]/.test(lines[last + 1]))
    ) {
      last++;
      expression = `${expression} ${stripComments(lines[last])}`.trim();
    }
    if (!isNumericExpression(expression)) continue;
    if (name.startsWith("DEFAULT_")) continue;
    const above = index > 0 ? lines[index - 1].trim() : "";
    const fixed =
      (above.startsWith("//") && hasFixedReason(above)) ||
      lines.slice(index, last + 1).some(hasFixedReason);
    if (fixed) continue;
    findings.push({ line: index + 1, name, value: expression.replace(/;\s*$/, "") });
  }
  return findings;
}

function sourceFiles(directory, files = []) {
  if (!existsSync(directory)) return files;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) sourceFiles(file, files);
    } else if (entry.isFile() && SOURCE_FILE.test(entry.name) && !SKIPPED_FILE.test(entry.name)) {
      files.push(file);
    }
  }
  return files;
}

/** Every finding under each package's `src` directory, sorted by path then line. */
export function findRuntimeConstants(root = defaultRoot) {
  const packagesDirectory = path.join(root, "packages");
  const findings = [];
  if (!existsSync(packagesDirectory)) return findings;
  for (const entry of readdirSync(packagesDirectory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const file of sourceFiles(path.join(packagesDirectory, entry.name, "src"))) {
      const source = readFileSync(file, "utf8");
      if (/@generated/.test(source.slice(0, 400))) continue;
      const relative = path.relative(root, file).split(path.sep).join("/");
      for (const finding of findConstantsInSource(source)) {
        findings.push({ path: relative, ...finding });
      }
    }
  }
  return findings.sort((a, b) => (a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1));
}

export function entryKey(finding) {
  return `${finding.path} ${finding.name}`;
}

export function readBaseline(file) {
  if (!existsSync(file)) return [];
  const data = JSON.parse(readFileSync(file, "utf8"));
  if (!data || !Array.isArray(data.entries) || data.entries.some((e) => typeof e !== "string")) {
    throw new Error(`${file} must be {"entries": ["<path> <NAME>", ...]}`);
  }
  return data.entries;
}

export function writeBaseline(file, findings) {
  const entries = [...new Set(findings.map(entryKey))].sort();
  writeFileSync(file, `${JSON.stringify({ entries }, null, 2)}\n`);
  return entries;
}

/** Compare findings with the baseline entries. */
export function compare(findings, baselineEntries) {
  const baseline = new Set(baselineEntries);
  const current = new Set(findings.map(entryKey));
  return {
    newFindings: findings.filter((finding) => !baseline.has(entryKey(finding))),
    stale: baselineEntries.filter((entry) => !current.has(entry)),
  };
}

function parseArguments(argv) {
  const options = {
    strict: false,
    update: false,
    json: false,
    root: defaultRoot,
    baseline: undefined,
  };
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i];
    if (argument === "--strict") options.strict = true;
    else if (argument === "--update") options.update = true;
    else if (argument === "--json") options.json = true;
    else if (argument === "--root" || argument === "--baseline") {
      const value = argv[++i];
      if (!value) throw new Error(`${argument} needs a value`);
      options[argument.slice(2)] = path.resolve(value);
    } else throw new Error(`Unknown argument: ${argument}`);
  }
  options.baseline ??= path.join(options.root, "scripts", "runtime-constants-baseline.json");
  return options;
}

function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  const findings = findRuntimeConstants(options.root);
  if (options.update) {
    const entries = writeBaseline(options.baseline, findings);
    const perPackage = {};
    for (const finding of findings) {
      const name = finding.path.split("/")[1];
      perPackage[name] = (perPackage[name] ?? 0) + 1;
    }
    if (options.json)
      console.log(JSON.stringify({ updated: true, total: entries.length, perPackage }, null, 2));
    else {
      console.log(
        `Baseline written: ${entries.length} entries in ${path.relative(options.root, options.baseline)}`,
      );
      for (const [name, count] of Object.entries(perPackage).sort())
        console.log(`  ${name}: ${count}`);
    }
    return;
  }
  let baselineEntries;
  try {
    baselineEntries = readBaseline(options.baseline);
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  const { newFindings, stale } = compare(findings, baselineEntries);
  const failed = newFindings.length > 0 || (options.strict && stale.length > 0);
  if (options.json) {
    console.log(
      JSON.stringify(
        { findings, newFindings, stale, baselineSize: baselineEntries.length, failed },
        null,
        2,
      ),
    );
  } else {
    for (const finding of newFindings) {
      console.error(`${finding.path}:${finding.line} ${finding.name} = ${finding.value}`);
    }
    if (newFindings.length > 0) {
      console.error(
        `\n${newFindings.length} runtime constant(s) without a config option. Rename to DEFAULT_<NAME> and read it from a config key, ` +
          "or add `// fixed: <reason>` on the line above (see AGENTS.md).",
      );
    }
    if (stale.length > 0) {
      console.log(
        `${stale.length} stale baseline entr${stale.length === 1 ? "y" : "ies"} (fixed or renamed); run with --update to drop them:`,
      );
      for (const entry of stale) console.log(`  ${entry}`);
    }
    if (!failed)
      console.log(`Runtime constants OK: ${findings.length} in baseline scope, none new.`);
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
