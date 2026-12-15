import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * One size limit. A string is an absolute size (`"150kb"`). The object form is
 * relative to the lightest measured route: `{ overLightestRoute: "10kb" }`
 * resolves to the smallest first-visit total of that type across every built
 * route, plus 10kb, so the limit follows the shared baseline as it grows.
 */
export type BudgetSize = string | { overLightestRoute: string };
export type PageBudget = { js?: BudgetSize; css?: BudgetSize };
/**
 * The inline payload budget (`build.budgets.payload`): how much hydration data
 * one rendered document may embed. Measured at runtime, per document, and
 * reported once per route (`web/src/server/payload-budget.ts`); `warlock build`
 * also checks the sections it can measure (translations and the route table).
 */
export type PayloadBudget = {
  /** Limit for one document, e.g. "64kb"; defaults to 64kb. */
  page?: string;
  /** Route-path globs supporting *, ** and ?. The later matching entry sets the limit. */
  pages?: Record<string, string>;
  /**
   * `"warn"` (default) logs a warning and `"error"` logs at error level. Neither
   * fails a request: the budget reports at runtime. At build, `"error"` fails
   * `warlock build` for a page whose build-measured sections exceed its limit
   * and `"warn"` prints a warning.
   */
  mode?: "warn" | "error";
};
export type BuildBudgets = {
  page?: PageBudget;
  /** Route-path globs supporting *, ** and ?. Later matching entries win per field. */
  pages?: Record<string, PageBudget>;
  /** Defaults to error when budgets are configured. */
  mode?: "error" | "warn";
  /** Inline payload budget per rendered document. Checked at runtime; `warlock build` checks translations and routes. */
  payload?: PayloadBudget;
};
export type BudgetPage = {
  page: string;
  source: string;
  js: number;
  css: number;
  dynamic: { js: number; css: number };
  files: string[];
  /** Largest modules; `bytes` is gzip, see `BuildBudgetReport.moduleCompression`. */
  modules: { id: string; bytes: number }[];
  /** Successful page visit, excluding modules only used by error responses. */
  performance?: {
    hydration: "html-only" | "client" | "islands";
    htmlOnlyCandidate: boolean;
    entryJs: number;
    visit: { js: number; css: number };
    /** Largest additional modules outside the shared entry graph. */
    modules: { id: string; bytes: number }[];
    loaderLevels: ("app" | "layout" | "page")[];
    loaderMode: "serial" | "parallel";
    /** Standalone raw byte estimates of the two sections available at build time. */
    payload?: { translations: number; routes: number; locale?: string };
  };
  delta?: { js: number; css: number };
  /** The limits this page was checked against, in gzip bytes, after resolving relative budgets. */
  limit?: { js?: number; css?: number };
};
export type BudgetViolation = {
  page: string;
  type: "js" | "css";
  budget: number;
  actual: number;
  modules: BudgetPage["modules"];
};
/** What happened to the build this report describes. */
export type BuildBudgetOutcome = {
  /** `"failed"` also covers a budget gate that threw and any later failure that rolled the build back. */
  status: "passed" | "failed";
  /** ISO timestamp of when the outcome was recorded. */
  at: string;
  /** First line of the failure message, when failed. */
  error?: string;
};
export type BuildBudgetReport = {
  version: 1;
  /** Unit of the page totals (`js`, `css`, `dynamic`, `delta`, `limit`, `floor`, violation sizes). */
  compression: "gzip";
  /**
   * Unit of every `modules[].bytes`: each module's rendered code gzipped on its
   * own, so it is comparable with the page totals and budgets. Absent in
   * reports written before 5.69.0, where module sizes were raw rendered bytes.
   */
  moduleCompression?: "gzip";
  /**
   * The caveat that goes WITH the module sizes, in the file itself: tools read
   * the report, not the documentation.
   */
  moduleSizeNote?: string;
  /** Lightest hydrated JS and lightest CSS, in gzip bytes, for relative budgets. */
  floor?: { js: number; css: number };
  pages: BudgetPage[];
  violations: BudgetViolation[];
  /** Set by `warlock build`; a report without it predates 5.69.0 and may be stale. */
  build?: BuildBudgetOutcome;
};
/** Printed in every report next to the module sizes; see `moduleSizeNote`. */
export const MODULE_SIZE_NOTE =
  "Each module's bytes are its rendered code gzipped on its own, so one page's modules can add up to more than the page total: read them as a ranking, not an exact share.";

export const BUILD_BUDGET_REPORT_FILE = "build-budgets.json";
/**
 * Where a FAILED attempt's report goes, beside the report of the build that is
 * actually in `outdir`.
 *
 * A failed build is rolled back, and the whole point of the rollback is that
 * the release still being served is left exactly as it was — including its
 * `build-budgets.json`, which describes the artifacts on disk. So the failed
 * attempt gets its own file instead of overwriting it: the attempt stays
 * inspectable AND `build-budgets.json` never describes a build that is not
 * there. A successful build deletes this file, so its presence always means
 * "the last attempt failed".
 */
export const BUILD_BUDGET_FAILED_REPORT_FILE = "build-budgets.failed.json";

export function parseBudgetSize(size: string): number {
  const match = /^(\d+(?:\.\d+)?)\s*(b|kb|mb)$/i.exec(size.trim());
  if (!match)
    throw new Error(
      `Invalid build budget ${JSON.stringify(size)}: use bytes, kb or mb, e.g. "150kb".`,
    );
  const units: Record<string, number> = { b: 1, kb: 1024, mb: 1024 * 1024 };
  const bytes = Number(match[1]) * (units[match[2]?.toLowerCase() ?? ""] ?? 0);
  if (!Number.isFinite(bytes)) throw new Error(`Invalid build budget ${JSON.stringify(size)}.`);
  return bytes;
}

function routeMatches(pattern: string, route: string): boolean {
  if (["[", "]", "{", "}", "(", ")", "!", "\\"].some((token) => pattern.includes(token))) {
    throw new Error(
      `Invalid build budget glob ${JSON.stringify(pattern)}: supported wildcards are *, ** and ?.`,
    );
  }
  let expression = "^";
  for (let i = 0; i < pattern.length; i++) {
    const character = pattern[i];
    if (character === "*" && pattern[i + 1] === "*") {
      i++;
      if (pattern[i + 1] === "/") {
        expression += "(?:.*/)?";
        i++;
      } else expression += ".*";
    } else if (character === "*") expression += "[^/]*";
    else if (character === "?") expression += "[^/]";
    else expression += character?.replace(/[.+^$|]/g, "\\$&") ?? "";
  }
  return new RegExp(`${expression}$`).test(route);
}

function parseBudgetLimit(size: BudgetSize): { bytes: number; relative: boolean } {
  if (typeof size === "string") return { bytes: parseBudgetSize(size), relative: false };
  if (
    size === null ||
    typeof size !== "object" ||
    typeof size.overLightestRoute !== "string" ||
    Object.keys(size).length !== 1
  ) {
    throw new Error(
      'Invalid build budget: use a size string or { overLightestRoute: "10kb" } (one key, a size string).',
    );
  }
  return { bytes: parseBudgetSize(size.overLightestRoute), relative: true };
}

export function evaluateBuildBudgets(
  pages: BudgetPage[],
  budgets?: BuildBudgets,
  previous?: BuildBudgetReport,
): BuildBudgetReport {
  if (budgets?.mode !== undefined && budgets.mode !== "error" && budgets.mode !== "warn") {
    throw new Error('build.budgets.mode must be "error" or "warn".');
  }
  // Validate even overrides that do not match any current route.
  for (const budget of [budgets?.page, ...Object.values(budgets?.pages ?? {})]) {
    for (const size of Object.values(budget ?? {})) {
      if (size !== undefined) parseBudgetLimit(size);
    }
  }
  for (const pattern of Object.keys(budgets?.pages ?? {})) routeMatches(pattern, "");
  const violations: BudgetViolation[] = [];
  // An HTML-only document does not pay for the browser runtime. Keep
  // relative JS budgets on the lightest hydrated page when one exists.
  const hydrated = pages.filter((page) => page.performance?.hydration !== "html-only");
  const floor =
    pages.length === 0
      ? undefined
      : {
          js: hydrated.length ? Math.min(...hydrated.map((entry) => entry.js)) : 0,
          css: Math.min(...pages.map((entry) => entry.css)),
        };
  const result = pages
    .map((page) => {
      let limits = { ...budgets?.page };
      for (const [pattern, override] of Object.entries(budgets?.pages ?? {})) {
        if (routeMatches(pattern, page.page)) limits = { ...limits, ...override };
      }
      const limit: { js?: number; css?: number } = {};
      for (const type of ["js", "css"] as const) {
        const configured = limits[type];
        if (configured === undefined) continue;
        const parsed = parseBudgetLimit(configured);
        const budget = parsed.bytes + (parsed.relative ? (floor?.[type] ?? 0) : 0);
        limit[type] = budget;
        if (page[type] > budget)
          violations.push({
            page: page.page,
            type,
            budget,
            actual: page[type],
            modules: page.modules,
          });
      }
      const old = previous?.pages.find(
        (entry) => entry.page === page.page && entry.source === page.source,
      );
      return {
        ...page,
        limit: Object.keys(limit).length > 0 ? limit : undefined,
        delta: old ? { js: page.js - old.js, css: page.css - old.css } : undefined,
      };
    })
    .sort((a, b) => b.js + b.css - a.js - a.css || a.page.localeCompare(b.page));
  return {
    version: 1,
    compression: "gzip",
    moduleCompression: "gzip",
    moduleSizeNote: MODULE_SIZE_NOTE,
    floor,
    pages: result,
    violations,
  };
}

export async function readBuildBudgetReport(
  outdir: string,
  fileName: string = BUILD_BUDGET_REPORT_FILE,
): Promise<BuildBudgetReport | undefined> {
  try {
    const report: BuildBudgetReport = JSON.parse(
      await readFile(path.join(outdir, fileName), "utf8"),
    );
    if (
      !report ||
      typeof report !== "object" ||
      report.version !== 1 ||
      report.compression !== "gzip" ||
      !Array.isArray(report.pages)
    )
      return undefined;
    return report;
  } catch (error) {
    if (
      error instanceof SyntaxError ||
      (error instanceof Error && "code" in error && error.code === "ENOENT")
    )
      return undefined;
    throw error;
  }
}

const kb = (bytes: number) => `${(bytes / 1024).toFixed(2)}kb`;
const moduleUnit = (report: BuildBudgetReport) =>
  report.moduleCompression === "gzip" ? "gzip bytes" : "raw rendered bytes, not gzip";
const delta = (value: number | undefined) =>
  value === undefined ? "—" : `${value >= 0 ? "+" : ""}${kb(value)}`;
export function formatBuildBudgets(report: BuildBudgetReport): string {
  return [
    "First-visit client assets (gzip); dynamic imports excluded from budgets",
    ...(report.floor
      ? [`Lightest route per type (gzip): JS ${kb(report.floor.js)}, CSS ${kb(report.floor.css)}`]
      : []),
    `Page | JS | Δ JS | CSS | Δ CSS | Dynamic JS | Dynamic CSS | Largest modules (${moduleUnit(report)})`,
    ...report.pages.map(
      (page) =>
        `${page.page} | ${kb(page.js)} | ${delta(page.delta?.js)} | ${kb(page.css)} | ${delta(page.delta?.css)} | ${kb(page.dynamic.js)} | ${kb(page.dynamic.css)} | ${page.modules
          .slice(0, 3)
          .map((module) => `${module.id} (${module.bytes}b)`)
          .join(", ")}`,
    ),
  ].join("\n");
}
export function formatBudgetViolations(report: BuildBudgetReport): string {
  return report.violations
    .map(
      (violation) =>
        `Page ${violation.page}: ${violation.type.toUpperCase()} budget ${kb(violation.budget)}, actual ${kb(violation.actual)} (limit ${violation.budget}b, actual ${violation.actual}b). Biggest modules (${moduleUnit(report)}): ${violation.modules.map((module) => `${module.id} (${module.bytes}b)`).join(", ") || "none"}`,
    )
    .join("\n");
}
/** The report with the build outcome recorded, for a build that failed or rolled back. */
export function markBuildBudgetReportFailed(
  report: BuildBudgetReport,
  error: unknown,
  at = new Date(),
): BuildBudgetReport {
  const message = error instanceof Error ? error.message : String(error);
  return {
    ...report,
    build: { status: "failed", at: at.toISOString(), error: message.split("\n")[0] },
  };
}
export async function writeBuildBudgetReport(
  outdir: string,
  report: BuildBudgetReport,
  fileName: string = BUILD_BUDGET_REPORT_FILE,
): Promise<void> {
  await writeFile(path.join(outdir, fileName), `${JSON.stringify(report, null, 2)}\n`);
}

/** Drop a previous attempt's failed report; a build that passed must not leave one behind. */
export async function removeBuildBudgetFailedReport(outdir: string): Promise<void> {
  await rm(path.join(outdir, BUILD_BUDGET_FAILED_REPORT_FILE), { force: true });
}
