import { summarizeTraces, type readPerformanceTraces } from "./performance-traces";
import type { BuildBudgetReport } from "./build-budgets";

// Hints only. The application's own budgets determine build failures.
const LARGE_MODULE_BYTES = 10 * 1024;
const LARGE_PAYLOAD_SECTIONS_BYTES = 16 * 1024;

/** Build-time opportunities. The application determines which interactions are essential. */
export function analyzePerformance(
  report: BuildBudgetReport,
  filter?: string,
  traces?: ReturnType<typeof readPerformanceTraces>,
) {
  const pages = report.pages.filter(
    (row) => filter === undefined || row.page === filter || row.source === filter,
  );
  if (!pages.length) {
    throw new Error(
      filter === undefined
        ? "No web pages in the build report."
        : `No page or source matched ${JSON.stringify(filter)} in the build report.`,
    );
  }

  return {
    schemaVersion: 1,
    outcome: report.build,
    units: {
      assets: "gzip bytes",
      modules: report.moduleCompression === "gzip" ? "standalone gzip bytes" : "raw rendered bytes",
      payload: "raw estimated bytes for routes and translations only",
    },
    pages: pages.map((row) => {
      const details = row.performance;
      const visit = details?.visit ?? { js: row.js, css: row.css };
      const recommendations: string[] = [];
      const modules = details?.modules ?? row.modules;
      const largest = modules[0];
      const payload = details?.payload;
      if (!details)
        recommendations.push("Rebuild with 5.71 or later for successful-visit and loader details.");
      if (details && largest && largest.bytes >= LARGE_MODULE_BYTES) {
        recommendations.push(
          `Inspect ${largest.id}. Narrow its imports or defer optional features until first use.`,
        );
      }
      if (details?.hydration === "client" && details.htmlOnlyCandidate && visit.js > 0) {
        recommendations.push(
          "Check whether this page needs client interaction. For a fully static view, consider hydrate: false. For noncritical sections, try Hydrate.",
        );
      }
      if (details?.loaderMode === "serial" && details.loaderLevels.length > 1) {
        recommendations.push(
          'Profile the serial loader levels. Consider config.loaders = "parallel" for this page only after checking dependencies across the app.',
        );
      }
      if (payload && payload.translations + payload.routes >= LARGE_PAYLOAD_SECTIONS_BYTES) {
        recommendations.push(
          payload.translations >= payload.routes
            ? "Review the largest locale's translation usage and shared groups."
            : "Check broad named API route references and limit the browser route table.",
        );
      }
      for (const type of ["js", "css"] as const) {
        const limit = row.limit?.[type];
        if (limit !== undefined && row[type] > limit)
          recommendations.push(
            `Reduce budgeted ${type.toUpperCase()} by ${row[type] - limit} gzip bytes to meet the configured limit.`,
          );
      }
      return {
        page: row.page,
        source: row.source,
        budgeted: { js: row.js, css: row.css },
        visit: details?.visit,
        dynamic: row.dynamic,
        hydration: details?.hydration,
        entryJs: details?.entryJs,
        routeJs: details ? visit.js - details.entryJs : undefined,
        htmlOnlyPotentialJs:
          details?.hydration === "client" && details.htmlOnlyCandidate ? visit.js : undefined,
        loaderMode: details?.loaderMode,
        loaderLevels: details?.loaderLevels,
        payload,
        modules,
        runtime: summarizeTraces(traces?.get(row.page) ?? traces?.get(row.source), recommendations),
        recommendations,
      };
    }),
    caveats: [
      ...(traces
        ? [
            "Runtime percentiles describe observed samples per phase. Timings may overlap. Browser hydration uses a separate clock.",
          ]
        : []),
      "HTML-only savings are an upper bound for removing all framework hydration on an eligible page. Verify interactions first.",
      "Standalone module sizes rank contributors. They overlap with asset totals and cannot be summed as savings.",
      "Loader levels are static declarations. Trace real requests to measure loader time and request-specific payload sections.",
    ],
  };
}

export function formatPerformanceAnalysis(analysis: ReturnType<typeof analyzePerformance>): string {
  const lines = [
    `Build outcome: ${analysis.outcome?.status ?? "unknown"} ${analysis.outcome?.at ?? ""}`.trimEnd(),
    `Assets in gzip bytes. Modules in ${analysis.units.modules}.`,
  ];
  for (const row of analysis.pages) {
    const totals = row.visit ?? row.budgeted;
    lines.push(
      "",
      `${row.page}  ${row.source}`,
      `  ${row.visit ? "Successful visit" : "Budgeted"}  JS ${totals.js}  CSS ${totals.css}`,
    );
    if (row.hydration !== undefined) {
      lines.push(`  ${row.hydration}  entry JS ${row.entryJs}  route JS ${row.routeJs}`);
    }
    if (row.htmlOnlyPotentialJs !== undefined)
      lines.push(`  Potential HTML-only reduction up to ${row.htmlOnlyPotentialJs} gzip bytes`);
    if (row.loaderLevels?.length)
      lines.push(`  Loaders (${row.loaderMode})  ${row.loaderLevels.join(", ")}`);
    if (row.payload) {
      lines.push(
        `  Estimated raw payload sections  translations ${row.payload.translations} (${row.payload.locale ?? "no locale"})  routes ${row.payload.routes}`,
      );
    }
    if (row.runtime) {
      lines.push("  Runtime samples " + row.runtime.samples);
      for (const [name, stats] of Object.entries(row.runtime.timings))
        lines.push(
          `  ${name} (n=${stats.count}) p75 ${stats.p75Ms.toFixed(2)} ms  p95 ${stats.p95Ms.toFixed(2)} ms`,
        );
      for (const [status, count] of Object.entries(row.runtime.cache))
        lines.push("  cache " + status + " " + count);
    }
    if (row.modules.length > 0)
      lines.push(row.visit ? "  Additional route modules" : "  Budgeted modules");
    for (const module of row.modules.slice(0, 3)) lines.push(`  ${module.bytes}  ${module.id}`);
    for (const advice of row.recommendations) lines.push(`  - ${advice}`);
  }
  return [...lines, "", ...analysis.caveats].join("\n");
}
