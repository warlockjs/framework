import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Connector, ConnectorBuildContext } from "../../../src/connectors/types";
import { BUILD_BUDGET_FAILED_REPORT_FILE } from "../../../src/production/build-budgets";

/**
 * `ProductionBuilder.build()`'s own orchestration of the temp-and-promote
 * mechanism (422a43c7 / 560cc1d1), plus the split those cards got wrong:
 *
 * - esbuild writes into a TEMP directory beside `outdir`, never `outdir`;
 * - `options.outdir` stays the FINAL destination for `generate` and for the
 *   builder's own options, because `generate` bakes it into runtime output
 *   (`web`'s `clientDir`) and a temp path there produces an artifact pointing
 *   at a directory promotion has renamed away;
 * - `emit` runs BEFORE promotion and writes into the temp directory (its
 *   `options.outdir`), so the one rename publishes the server and the client
 *   bundle together and a failing `emit` never touches `outdir`;
 * - a build that fails leaves no `dist` that `warlock start` will boot.
 *
 * The promotion primitives themselves are covered in `dist-promotion.test.ts`
 * and `promote-dist.rollback.test.ts` — these assert the builder wires them
 * in correctly, in the right order.
 */

const putFileAsync = vi.hoisted(() => vi.fn(async () => undefined));
const putJsonFileAsync = vi.hoisted(() =>
  vi.fn(async (_filePath: string, _content: unknown) => undefined),
);
const renameFileAsync = vi.hoisted(() => vi.fn(async (_from: string, _to: string) => undefined));
const removeDirectoryAsync = vi.hoisted(() => vi.fn(async (_directory: string) => undefined));
const directoryExistsAsync = vi.hoisted(() => vi.fn(async () => false));

/** Toggled per test to force `esbuild.build` to fail like a real compile error. */
const esbuildShouldFail = vi.hoisted(() => ({ value: false }));

/** The connectors `initializeOptions` reads out of warlock.config.ts. */
const configuredConnectors = vi.hoisted(() => ({ value: [] as Connector[] }));

/**
 * Promotion tests exercise staging and rollback, not the separately covered
 * registration-child IPC. Keep Web's build context valid without requiring a
 * packaged child entry from a source-tree unit test.
 */
const routeRegistrationSnapshot = vi.hoisted(() =>
  Object.freeze({
    version: 1 as const,
    routes: Object.freeze([
      Object.freeze({ name: "browser.posts.create", path: "/posts", method: "POST" }),
    ]),
  }),
);

const esbuildBuild = vi.hoisted(() =>
  vi.fn(async (_options: Record<string, unknown>) => {
    if (esbuildShouldFail.value) {
      throw new Error("simulated esbuild compile failure");
    }

    return {};
  }),
);

vi.mock("@warlock.js/fs", () => ({
  ensureDirectoryAsync: vi.fn(async () => undefined),
  fileExistsAsync: vi.fn(async () => false),
  directoryExistsAsync,
  getFileAsync: vi.fn(async () => ""),
  getJsonFileAsync: vi.fn(async () => ({ dependencies: {} })),
  putFileAsync,
  putJsonFileAsync,
  renameFileAsync,
  removeDirectoryAsync,
}));

vi.mock("esbuild", () => ({
  default: {
    build: esbuildBuild,
    // The build's esbuild-binary preflight calls this before bundling starts;
    // a healthy no-op keeps this spec about dist promotion, not about
    // exercising the preflight itself (see esbuild-preflight.spec.ts).
    transformSync: () => ({ code: "" }),
  },
}));

vi.mock("fast-glob", () => ({ default: vi.fn(async () => []) }));

vi.mock("../../../src/dev-server/tsconfig-manager", () => ({
  tsconfigManager: { init: vi.fn(), aliases: {}, baseUrl: "." },
}));

vi.mock("../../../src/warlock-config/warlock-config.manager", () => ({
  warlockConfigManager: {
    isLoaded: true,
    get: vi.fn(() => configuredConnectors.value),
  },
}));

const FINAL_OUT_DIR = vi.hoisted(() => "/app/dist");
const budgetState = vi.hoisted(() => ({ mode: undefined as "error" | "warn" | undefined }));
const readBudgetReport = vi.hoisted(() => vi.fn());
const writeBudgetReport = vi.hoisted(() => vi.fn(async () => undefined));
const removeFailedBudgetReport = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../../../src/production/build-budgets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/production/build-budgets")>()),
  readBuildBudgetReport: readBudgetReport,
  writeBuildBudgetReport: writeBudgetReport,
  removeBuildBudgetFailedReport: removeFailedBudgetReport,
}));

vi.mock("../../../src/production/resolve-build-config", () => ({
  resolveBuildConfig: vi.fn(() => ({
    outdir: FINAL_OUT_DIR,
    budgets: budgetState.mode ? { page: { js: "1kb" }, mode: budgetState.mode } : undefined,
    outFile: "app.js",
    minify: false,
    sourcemap: false,
  })),
}));

vi.mock("../../../src/production/route-registration-snapshot", () => ({
  collectRouteRegistrationSnapshot: vi.fn(async () => routeRegistrationSnapshot),
}));

const { ProductionBuilder } = await import("../../../src/production/production-builder");
const { DIST_BUILD_MANIFEST_FILE_NAME } =
  await import("../../../src/production/dist-build-manifest");

/**
 * A connector carrying only the two build hooks — enough for the drain, and
 * nothing the lifecycle would touch (`build` never boots connectors).
 */
function buildConnector(name: string, build: NonNullable<Connector["build"]>): Connector {
  return { name, build } as unknown as Connector;
}

describe("ProductionBuilder.build() — temp write target, final outdir", () => {
  beforeEach(() => {
    budgetState.mode = undefined;
    readBudgetReport.mockReset();
    writeBudgetReport.mockClear();
    esbuildShouldFail.value = false;
    configuredConnectors.value = [];
    esbuildBuild.mockClear();
    putFileAsync.mockClear();
    putJsonFileAsync.mockClear();
    renameFileAsync.mockClear();
    removeDirectoryAsync.mockClear();
    directoryExistsAsync.mockReset();
    directoryExistsAsync.mockResolvedValue(false);
  });

  it("bundles into a temp directory beside outdir, never outdir itself", async () => {
    await new ProductionBuilder().build();

    const esbuildOptions = esbuildBuild.mock.calls[0]![0] as Record<string, unknown>;

    expect(esbuildOptions.outdir).not.toBe(FINAL_OUT_DIR);
    expect(String(esbuildOptions.outdir)).toContain(".dist.build-");
  });

  /**
   * THE regression. `options.outdir` used to be mutated to the temp path for
   * the duration of the build, so `web`'s contribution recorded
   * `<temp>/client` as the `clientDir` its runtime serves browser assets
   * from — a directory that stops existing the moment promotion renames the
   * temp dir onto `dist`. `generate` (which bakes paths) sees the final
   * outdir; `emit` (which only writes) sees the temp directory esbuild wrote.
   */
  it("hands generate the FINAL outdir and emit the temp write target", async () => {
    const seen: Array<{ hook: string; outdir: string }> = [];

    const record = (hook: string) => {
      return async (context: ConnectorBuildContext) => {
        seen.push({ hook, outdir: context.options.outdir });
      };
    };

    configuredConnectors.value = [
      buildConnector("web", {
        generate: record("generate"),
        emit: record("emit"),
      }),
    ];

    await new ProductionBuilder().build();

    expect(seen.map((entry) => entry.hook)).toEqual(["generate", "emit"]);

    const esbuildOptions = esbuildBuild.mock.calls[0]![0] as Record<string, unknown>;

    expect(seen[0]!.outdir).toBe(FINAL_OUT_DIR);
    expect(seen[1]!.outdir).toBe(esbuildOptions.outdir);
    expect(seen[1]!.outdir).toContain(".dist.build-");
    expect(path.dirname(seen[1]!.outdir)).toBe(path.normalize(path.dirname(FINAL_OUT_DIR)));
  });

  it("leaves options.outdir untouched after the build, for whatever reads the config next", async () => {
    const builder = new ProductionBuilder();

    await builder.build();

    const options = (builder as unknown as { options: { outdir: string } }).options;

    expect(options.outdir).toBe(FINAL_OUT_DIR);
  });

  it("runs emit BEFORE promotion, into the temp directory the one rename publishes", async () => {
    let renamesBeforeEmit = -1;
    let emitOutdir = "";

    configuredConnectors.value = [
      buildConnector("web", {
        emit: async (context: ConnectorBuildContext) => {
          renamesBeforeEmit = renameFileAsync.mock.calls.length;
          emitOutdir = context.options.outdir;
        },
      }),
    ];

    await new ProductionBuilder().build();

    // Nothing was promoted while emit ran, so a running server kept its dist.
    expect(renamesBeforeEmit).toBe(0);
    expect(renameFileAsync).toHaveBeenCalledTimes(1);
    expect(renameFileAsync.mock.calls[0]).toEqual([emitOutdir, FINAL_OUT_DIR]);
  });

  it("writes the build-success marker into outdir, and only after everything else", async () => {
    await new ProductionBuilder().build();

    expect(putJsonFileAsync).toHaveBeenCalledTimes(1);
    expect(renameFileAsync).toHaveBeenCalledTimes(1);

    const [markerPath] = putJsonFileAsync.mock.calls[0]!;
    const [renameFrom, renameTo] = renameFileAsync.mock.calls[0]!;

    expect(String(renameFrom)).toContain(".dist.build-");
    expect(renameTo).toBe(FINAL_OUT_DIR);

    // The marker lands in the REAL dist, after the promotion — it is the one
    // thing `warlock start` trusts, so nothing may precede it.
    expect(markerPath).toBe(path.join(FINAL_OUT_DIR, DIST_BUILD_MANIFEST_FILE_NAME));
    expect(putJsonFileAsync.mock.invocationCallOrder[0]!).toBeGreaterThan(
      renameFileAsync.mock.invocationCallOrder[0]!,
    );
  });

  it("replaces an existing dist wholesale (move-aside, promote, delete-old) rather than writing into it", async () => {
    directoryExistsAsync.mockResolvedValue(true);

    await new ProductionBuilder().build();

    // 1: dist -> stale, 2: temp -> dist
    expect(renameFileAsync).toHaveBeenCalledTimes(2);
    expect(renameFileAsync.mock.calls[0]![0]).toBe(FINAL_OUT_DIR);
    expect(renameFileAsync.mock.calls[1]![1]).toBe(FINAL_OUT_DIR);

    // The stale copy is deleted only once the new dist is complete — after
    // the build-success marker, not before it.
    const staleDir = renameFileAsync.mock.calls[0]![1];
    const staleRemovalIndex = removeDirectoryAsync.mock.calls.findIndex(
      ([directory]) => directory === staleDir,
    );

    expect(staleRemovalIndex).toBeGreaterThanOrEqual(0);
    expect(removeDirectoryAsync.mock.invocationCallOrder[staleRemovalIndex]!).toBeGreaterThan(
      putJsonFileAsync.mock.invocationCallOrder[0]!,
    );
  });

  it("a failed bundle never touches outdir and cleans up only its own temp directory", async () => {
    esbuildShouldFail.value = true;

    await expect(new ProductionBuilder().build()).rejects.toThrow(
      "simulated esbuild compile failure",
    );

    // Promotion never runs, and the build-success marker never gets written.
    expect(renameFileAsync).not.toHaveBeenCalled();
    expect(putJsonFileAsync).not.toHaveBeenCalled();

    // Only the temp directory is discarded — never `outdir` itself.
    expect(removeDirectoryAsync).toHaveBeenCalledTimes(1);
    const [cleanedUpPath] = removeDirectoryAsync.mock.calls[0]!;
    expect(cleanedUpPath).not.toBe(FINAL_OUT_DIR);
    expect(String(cleanedUpPath)).toContain(".dist.build-");
  });

  it("leaves the previous dist untouched and writes no marker when an emit contribution fails", async () => {
    directoryExistsAsync.mockResolvedValue(true);

    configuredConnectors.value = [
      buildConnector("web", {
        emit: async () => {
          throw new Error("simulated client bundle failure");
        },
      }),
    ];

    await expect(new ProductionBuilder().build()).rejects.toThrow(
      "simulated client bundle failure",
    );

    // No build-success marker, and no promotion: the previous dist is never moved.
    expect(putJsonFileAsync).not.toHaveBeenCalled();
    expect(renameFileAsync).not.toHaveBeenCalled();

    // Only the temp directory is discarded.
    expect(removeDirectoryAsync).toHaveBeenCalledTimes(1);
    expect(removeDirectoryAsync).not.toHaveBeenCalledWith(FINAL_OUT_DIR);
    expect(String(removeDirectoryAsync.mock.calls[0]![0])).toContain(".dist.build-");
  });

  it("leaves no dist at all when an emit contribution fails and there was no previous build", async () => {
    configuredConnectors.value = [
      buildConnector("web", {
        emit: async () => {
          throw new Error("simulated client bundle failure");
        },
      }),
    ];

    await expect(new ProductionBuilder().build()).rejects.toThrow(
      "simulated client bundle failure",
    );

    expect(putJsonFileAsync).not.toHaveBeenCalled();
    expect(renameFileAsync).not.toHaveBeenCalled();
    expect(removeDirectoryAsync).not.toHaveBeenCalledWith(FINAL_OUT_DIR);
  });
});

describe("production budget enforcement and baseline rollback", () => {
  it.each(["error", "warn"] as const)(
    "handles %s budgets before writing the success marker",
    async (mode) => {
      const report = {
        version: 1,
        compression: "gzip",
        pages: [
          {
            page: "/",
            source: "home.page.tsx",
            js: 2048,
            css: 0,
            dynamic: { js: 0, css: 0 },
            files: [],
            modules: [{ id: "large.ts", bytes: 5000 }],
          },
        ],
        violations: [],
      };
      budgetState.mode = mode;
      configuredConnectors.value = [];
      esbuildShouldFail.value = false;
      readBudgetReport.mockReset();
      readBudgetReport.mockResolvedValueOnce(undefined).mockResolvedValueOnce(report);
      writeBudgetReport.mockClear();
      removeFailedBudgetReport.mockClear();
      renameFileAsync.mockClear();
      putJsonFileAsync.mockClear();
      removeDirectoryAsync.mockClear();
      directoryExistsAsync.mockResolvedValue(true);
      const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const builder = new ProductionBuilder();
        if (mode === "error") {
          await expect(builder.build()).rejects.toThrow("JS budget 1.00kb, actual 2.00kb");
          expect(putJsonFileAsync).not.toHaveBeenCalled();
          expect(renameFileAsync).toHaveBeenCalledTimes(4);
          expect(removeDirectoryAsync).not.toHaveBeenCalledWith(renameFileAsync.mock.calls[0]?.[1]);
        } else {
          await builder.build();
          expect(warning).toHaveBeenCalledWith(expect.stringContaining("large.ts"));
          expect(putJsonFileAsync).toHaveBeenCalledTimes(1);
        }
        expect(esbuildBuild.mock.calls.at(-1)?.[0]).not.toHaveProperty("budgets");
        expect(builder.budgetReport?.violations).toHaveLength(1);
        // The error build writes twice: the gate's report into the promoted
        // build, then — after the rollback restored the previous release — the
        // failed attempt BESIDE it, never over `build-budgets.json`.
        expect(writeBudgetReport).toHaveBeenCalledTimes(mode === "error" ? 2 : 1);
        const calls = writeBudgetReport.mock.calls as unknown as [string, any, string?][];
        expect(calls[0]?.[2]).toBeUndefined();
        expect(calls[0]?.[1].build.status).toBe("passed");
        if (mode === "error") {
          expect(calls[1]?.[2]).toBe(BUILD_BUDGET_FAILED_REPORT_FILE);
          expect(calls[1]?.[1].build.status).toBe("failed");
          expect(calls[1]?.[1].build.error).toContain("JS budget 1.00kb");
          expect(calls[1]?.[1].violations).toHaveLength(1);
          expect(builder.budgetReport?.build?.status).toBe("failed");
        } else {
          expect(builder.budgetReport?.build?.status).toBe("passed");
        }
        // Either way the passing write clears any attempt left by an earlier build.
        expect(removeFailedBudgetReport).toHaveBeenCalledWith(FINAL_OUT_DIR);
      } finally {
        warning.mockRestore();
        budgetState.mode = undefined;
      }
    },
  );
});
