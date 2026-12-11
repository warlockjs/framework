import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUILD_BUDGET_FAILED_REPORT_FILE,
  evaluateBuildBudgets,
  formatBudgetViolations,
  formatBuildBudgets,
  markBuildBudgetReportFailed,
  parseBudgetSize,
  readBuildBudgetReport,
  removeBuildBudgetFailedReport,
  writeBuildBudgetReport,
  type BudgetPage,
} from "./build-budgets";

const page: BudgetPage = {
  page: "/products/one",
  source: "src/web/product.page.tsx",
  js: 2048,
  css: 512,
  dynamic: { js: 100000, css: 0 },
  files: [],
  modules: [{ id: "editor.ts", bytes: 4000 }],
};

describe("build budgets", () => {
  it("reports without limits and sorts by combined transfer size", () => {
    const report = evaluateBuildBudgets([page, { ...page, page: "/", js: 4096 }]);
    expect(report.violations).toEqual([]);
    expect(report.pages.map((entry) => entry.page)).toEqual(["/", "/products/one"]);
  });
  it("applies route globs in insertion order, preserves defaults and permits equality", () => {
    const report = evaluateBuildBudgets([page], {
      page: { js: "1kb", css: "512b" },
      pages: { "/**": { js: "3kb" }, "/products/*": { js: "2kb" } },
    });
    expect(report.violations).toEqual([]);
    expect(
      evaluateBuildBudgets([page], { pages: { "/products/?ne": { js: "1kb" } } }).violations,
    ).toHaveLength(1);
  });
  it("names page, limit, actual and biggest modules, independently of enforcement mode", () => {
    for (const mode of ["warn", "error"] as const) {
      const report = evaluateBuildBudgets([page], { page: { js: "1kb" }, mode });
      const message = formatBudgetViolations(report);
      expect(message).toContain("/products/one");
      expect(message).toContain("budget 1.00kb, actual 2.00kb");
      expect(message).toContain("editor.ts (4000b)");
    }
  });
  it("compares stable route/source identities rather than hashed filenames", () => {
    const previous = evaluateBuildBudgets([{ ...page, js: 1024, css: 1024 }]);
    const report = evaluateBuildBudgets([page], undefined, previous);
    expect(report.pages[0]?.delta).toEqual({ js: 1024, css: -512 });
    expect(formatBuildBudgets(report)).toContain("+1.00kb");
    expect(formatBuildBudgets(report)).toContain("-0.50kb");
  });
  it("validates sizes and unmatched rules", () => {
    expect(parseBudgetSize("1.5MB")).toBe(1572864);
    for (const size of ["-1kb", "NaNkb", "1gb", "100", "Infinityb"])
      expect(() => parseBudgetSize(size)).toThrow("Invalid build budget");
    expect(() => evaluateBuildBudgets([], { pages: { "/unused": { js: "bad" } } })).toThrow();
    expect(() => evaluateBuildBudgets([], { pages: { "/[abc]": { js: "1kb" } } })).toThrow("glob");
  });
  it("stores a versioned baseline in dist and tolerates its absence", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "warlock-budgets-"));
    try {
      expect(await readBuildBudgetReport(directory)).toBeUndefined();
      const report = evaluateBuildBudgets([page]);
      await writeBuildBudgetReport(directory, report);
      expect(await readBuildBudgetReport(directory)).toEqual(report);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it("resolves overLightestRoute against the lightest route and records floor and limits", () => {
    const pages = [
      { ...page, page: "/", js: 1000, css: 100 },
      { ...page, page: "/a", js: 1900, css: 100 },
      { ...page, page: "/b", js: 2100, css: 100 },
    ];
    const report = evaluateBuildBudgets(pages, { page: { js: { overLightestRoute: "1000b" } } });
    expect(report.floor).toEqual({ js: 1000, css: 100 });
    expect(report.violations.map((entry) => [entry.page, entry.budget])).toEqual([["/b", 2000]]);
    expect(report.pages.find((entry) => entry.page === "/a")?.limit).toEqual({ js: 2000 });
    expect(formatBuildBudgets(report)).toContain("Lightest route per type (gzip): JS 0.98kb");
  });
  it("tracks a growing floor while an absolute budget stays fixed", () => {
    const at = (floor: number) => [
      { ...page, page: "/", js: floor },
      { ...page, page: "/heavy", js: floor + 900 },
    ];
    const relative = { page: { js: { overLightestRoute: "1000b" } } };
    expect(evaluateBuildBudgets(at(5000), relative).violations).toEqual([]);
    expect(evaluateBuildBudgets(at(9000), relative).violations).toEqual([]);
    expect(evaluateBuildBudgets(at(9000), { page: { js: "6000b" } }).violations).toHaveLength(2);
  });
  it("lets routes override a relative budget with an absolute one and vice versa", () => {
    const pages = [
      { ...page, page: "/", js: 1000 },
      { ...page, page: "/x", js: 5000 },
    ];
    const report = evaluateBuildBudgets(pages, {
      page: { js: { overLightestRoute: "500b" } },
      pages: { "/x": { js: "6000b" } },
    });
    expect(report.violations).toEqual([]);
    expect(report.pages.find((entry) => entry.page === "/x")?.limit).toEqual({ js: 6000 });
  });
  it("validates relative budgets, including overrides for unmatched routes", () => {
    const bad = [
      { overLightestRoute: "bad" },
      { overLightestRoute: 5 },
      { overLightestRoute: "1kb", extra: "1kb" },
      {},
    ];
    for (const js of bad)
      expect(() => evaluateBuildBudgets([], { pages: { "/unused": { js: js as never } } })).toThrow(
        "Invalid build budget",
      );
  });
  it("labels the module unit in the report and the table", () => {
    const report = evaluateBuildBudgets([page]);
    expect(report.moduleCompression).toBe("gzip");
    // The caveat travels in the file, not only in the documentation.
    expect(report.moduleSizeNote).toContain("add up to more than the page total");
    expect(formatBuildBudgets(report)).toContain("Largest modules (gzip bytes)");
    const old = { ...report, moduleCompression: undefined };
    expect(formatBuildBudgets(old)).toContain("raw rendered bytes, not gzip");
  });
  it("keeps a failed attempt beside the serving build's report, not over it", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "warlock-budgets-"));
    try {
      const previous = evaluateBuildBudgets([{ ...page, page: "/old" }]);
      previous.build = { status: "passed", at: "2026-01-01T00:00:00.000Z" };
      await writeBuildBudgetReport(directory, previous); // the restored previous release
      const failed = markBuildBudgetReportFailed(
        evaluateBuildBudgets([page], { page: { js: "1kb" } }),
        new Error("Page /products/one: JS budget\nsecond line"),
      );
      await writeBuildBudgetReport(directory, failed, BUILD_BUDGET_FAILED_REPORT_FILE);

      // The report of the build actually on disk is untouched by the attempt.
      const serving = await readBuildBudgetReport(directory);
      expect(serving?.build?.status).toBe("passed");
      expect(serving?.pages.map((entry) => entry.page)).toEqual(["/old"]);

      const attempt = await readBuildBudgetReport(directory, BUILD_BUDGET_FAILED_REPORT_FILE);
      expect(attempt?.build?.status).toBe("failed");
      expect(attempt?.build?.error).toBe("Page /products/one: JS budget");
      expect(attempt?.violations.map((entry) => entry.page)).toEqual(["/products/one"]);
      expect(attempt?.pages.map((entry) => entry.page)).toEqual(["/products/one"]);

      // A build that passes clears the stale attempt.
      await removeBuildBudgetFailedReport(directory);
      expect(
        await readBuildBudgetReport(directory, BUILD_BUDGET_FAILED_REPORT_FILE),
      ).toBeUndefined();
      await removeBuildBudgetFailedReport(directory); // absent is not an error
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
