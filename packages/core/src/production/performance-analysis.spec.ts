import { describe, expect, it } from "vitest";
import { evaluateBuildBudgets, type BudgetPage } from "./build-budgets";
import { analyzePerformance, formatPerformanceAnalysis } from "./performance-analysis";

const product: BudgetPage = {
  page: "/product/:id",
  source: "src/web/product.page.tsx",
  js: 11000,
  css: 600,
  files: [],
  dynamic: { js: 300, css: 0 },
  modules: [{ id: "error.tsx", bytes: 1000 }],
  performance: {
    hydration: "client",
    htmlOnlyCandidate: true,
    entryJs: 7000,
    visit: { js: 10000, css: 500 },
    modules: [{ id: "editor.ts", bytes: 800 }],
    loaderLevels: ["app", "page"],
    loaderMode: "serial",
    payload: { translations: 2048, routes: 256, locale: "ar" },
  },
};

describe("performance analysis", () => {
  it("uses the successful visit for opportunities and the budget graph for violations", () => {
    const report = evaluateBuildBudgets([product], { page: { js: "10kb" } });
    const result = analyzePerformance(report, product.source);
    expect(result.pages[0]).toMatchObject({
      routeJs: 3000,
      htmlOnlyPotentialJs: 10000,
      visit: { js: 10000, css: 500 },
      budgeted: { js: 11000, css: 600 },
      loaderLevels: ["app", "page"],
    });
    const text = formatPerformanceAnalysis(result);
    expect(text).toContain("editor.ts");
    expect(text).not.toContain("error.tsx");
    expect(text).toContain("760 gzip bytes");
    expect(text).toContain("serial loader");
    expect(text).toContain("translations 2048 (ar)");
    expect(() => analyzePerformance(report, "/missing")).toThrow("No page");
  });

  it("reserves advice for large route imports and payload sections", () => {
    const current = product.performance!;
    const heavy = {
      ...product,
      performance: {
        ...current,
        modules: [{ id: "editor.ts", bytes: 12000 }],
        payload: { translations: 16500, routes: 256 },
      },
    };
    const analysis = analyzePerformance(evaluateBuildBudgets([product, heavy]));
    expect(analysis.pages[0]?.recommendations.join(" ")).not.toMatch(/Inspect|locale/);
    expect(analysis.pages[1]?.recommendations.join(" ")).toMatch(/Inspect editor.ts/);
    expect(analysis.pages[1]?.recommendations.join(" ")).toContain("locale");
  });

  it("keeps relative JS budgets on hydrated routes and avoids claims for HTML-only pages", () => {
    const html: BudgetPage = {
      ...product,
      page: "/static",
      js: 0,
      css: 100,
      modules: [],
      performance: {
        hydration: "html-only",
        htmlOnlyCandidate: false,
        entryJs: 0,
        visit: { js: 0, css: 100 },
        modules: [],
        loaderMode: "parallel",
        loaderLevels: ["layout", "page"],
      },
    };
    const report = evaluateBuildBudgets([html, product], {
      page: { js: { overLightestRoute: "1kb" } },
    });
    expect(report.floor).toEqual({ js: 11000, css: 100 });
    expect(report.violations).toEqual([]);
    expect(evaluateBuildBudgets([html]).floor?.js).toBe(0);
    const result = analyzePerformance(report, "/static");
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]?.recommendations).toEqual([]);
    expect(result.pages[0]?.htmlOnlyPotentialJs).toBeUndefined();
  });

  it("labels legacy reports and leaves unknown measurements absent", () => {
    const legacy = evaluateBuildBudgets([{ ...product, performance: undefined }]);
    delete legacy.moduleCompression;
    const result = analyzePerformance(legacy);
    expect(result.pages[0]?.visit).toBeUndefined();
    expect(result.units.modules).toContain("raw");
    expect(formatPerformanceAnalysis(result)).toContain("Rebuild");
  });
});

it("reports measured percentiles by route, including parallel phases without summing them", async () => {
  const { readPerformanceTraces } = await import("./performance-traces");
  const traces = readPerformanceTraces(
    [10, 50, 100, 200]
      .map((durationMs) =>
        JSON.stringify({
          route: product.page,
          durationMs,
          phases: [
            { name: "loader", durationMs, attrs: { level: "page" } },
            { name: "page.cache", durationMs: 1, attrs: { status: "miss", key: "do-not-print" } },
          ],
          queries: [{ sql: "do-not-print", durationMs: 70 }],
          hydrationMs: 120,
        }),
      )
      .join("\n"),
  );
  const result = analyzePerformance(evaluateBuildBudgets([product]), undefined, traces);
  expect(result.pages[0]?.runtime).toMatchObject({
    samples: 4,
    cache: { miss: 4 },
    timings: { "loader.page": { p75Ms: 100, p95Ms: 200 }, query: { p75Ms: 70 } },
  });
  expect(formatPerformanceAnalysis(result)).toContain("loader.page");
  expect(JSON.stringify(result)).not.toContain("do-not-print");
  expect(() =>
    readPerformanceTraces('{"route":"/","phases":[{"name":"unrecognized","durationMs":20}]}'),
  ).toThrow("recognized timing");
  expect(() => readPerformanceTraces('[{"route":"/","durationMs":-1}]')).toThrow("non-negative");
});
