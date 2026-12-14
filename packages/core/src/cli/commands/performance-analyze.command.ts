import { command } from "../../commands/cli-command";
import type { CommandActionData } from "../../commands/types";
import {
  BUILD_BUDGET_FAILED_REPORT_FILE,
  readBuildBudgetReport,
} from "../../production/build-budgets";
import {
  analyzePerformance,
  formatPerformanceAnalysis,
} from "../../production/performance-analysis";
import { resolveBuildConfig } from "../../production/resolve-build-config";

export const performanceAnalyzeCommand = command({
  name: "performance.analyze",
  description:
    "Inspect page assets, hydration, payload estimates and loader levels from a production build",
  preload: { warlockConfig: true },
  options: [
    { text: "--page", description: "Inspect one route pattern or source path", type: "string" },
    { text: "--failed", description: "Read the last failed build report", type: "boolean" },
    { text: "--json", description: "Print machine-readable results", type: "boolean" },
  ],
  action: performanceAnalyzeAction,
});

export async function performanceAnalyzeAction({ options }: CommandActionData): Promise<void> {
  const report = await readBuildBudgetReport(
    resolveBuildConfig().outdir,
    options.failed ? BUILD_BUDGET_FAILED_REPORT_FILE : undefined,
  );
  if (!report)
    throw new Error(
      `No readable ${options.failed ? "failed " : ""}web build report. Run warlock build first.`,
    );
  if (
    options.page !== undefined &&
    (typeof options.page !== "string" || options.page.trim() === "")
  ) {
    throw new Error("--page requires a route pattern or page source path.");
  }
  const result = analyzePerformance(report, options.page);
  console.log(options.json ? JSON.stringify(result) : formatPerformanceAnalysis(result));
}
