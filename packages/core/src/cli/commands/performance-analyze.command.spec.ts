import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { BUILD_BUDGET_FAILED_REPORT_FILE } from "../../production/build-budgets";
import { performanceAnalyzeAction, performanceAnalyzeCommand } from "./performance-analyze.command";

const config = vi.hoisted(() => ({ outdir: "" }));
vi.mock("../../production/resolve-build-config", () => ({ resolveBuildConfig: () => config }));

it("reads the requested report and emits a single JSON document without building", async () => {
  config.outdir = await mkdtemp(join(tmpdir(), "warlock-analysis-"));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    expect(performanceAnalyzeCommand.name).toBe("performance.analyze");
    await expect(performanceAnalyzeAction({ args: [], options: {} })).rejects.toThrow(
      "warlock build",
    );
    const page = {
      page: "/",
      source: "index.page.tsx",
      js: 12,
      css: 3,
      dynamic: { js: 0, css: 0 },
      modules: [],
      files: [],
    };
    await writeFile(
      join(config.outdir, BUILD_BUDGET_FAILED_REPORT_FILE),
      JSON.stringify({
        version: 1,
        compression: "gzip",
        pages: [page, { ...page, page: "/other" }],
        violations: [],
        build: { status: "failed", at: "2026-12-14T00:00:00Z" },
      }),
    );
    await expect(
      performanceAnalyzeAction({ args: [], options: { page: true, failed: true } }),
    ).rejects.toThrow("--page");
    const traces = join(config.outdir, "samples.jsonl");
    await expect(
      performanceAnalyzeAction({ args: [], options: { failed: true, traces: true } }),
    ).rejects.toThrow("--traces");
    await writeFile(traces, '{"route":"/unknown","durationMs":20}');
    await expect(
      performanceAnalyzeAction({ args: [], options: { failed: true, traces } }),
    ).rejects.toThrow("No trace matches");
    await writeFile(traces, JSON.stringify({ route: "/", durationMs: 124, hydrationMs: 10 }));
    await performanceAnalyzeAction({
      args: [],
      options: { page: "/", failed: true, json: true, traces },
    });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('"p75Ms":124'));
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({
      schemaVersion: 1,
      outcome: { status: "failed" },
      pages: [{ page: "/", budgeted: { js: 12, css: 3 } }],
    });
  } finally {
    log.mockRestore();
    await rm(config.outdir, { recursive: true, force: true });
  }
});
