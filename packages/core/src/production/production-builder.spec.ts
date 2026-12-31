import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectorLifecyclePhase, type Connector } from "../connectors/types";
import { ProductionBuilder } from "./production-builder";

/**
 * Records the exact esbuild call arguments so the delete-vs-copy fix can be
 * asserted on the bundling side too. Esbuild is fully mocked here —
 * this spec is about what {@link ConnectorBuildContext.options} looks like
 * to `emit` hooks, not about exercising esbuild itself.
 */
const esbuildBuildMock = vi.fn(async (..._args: unknown[]) => undefined);

vi.mock("esbuild", () => ({
  default: {
    build: (...args: unknown[]) => esbuildBuildMock(...args),
    // The build's esbuild-binary preflight calls this before bundling starts;
    // a healthy no-op keeps this spec about the emit-contribution options,
    // not about exercising the preflight itself (see esbuild-preflight.spec.ts).
    transformSync: () => ({ code: "" }),
  },
}));

let mockCompilerOptions: Record<string, unknown> = {};

// `tsconfigManager.init()` reads a real tsconfig.json off disk; the fixture
// app has none, so the manager is stubbed to a no-op with an empty alias map.
vi.mock("../dev-server/tsconfig-manager", () => ({
  tsconfigManager: {
    init: vi.fn(),
    baseUrl: ".",
    aliases: {},
    get tsconfig() {
      return { compilerOptions: mockCompilerOptions };
    },
  },
}));

// `assertNoReservedConnectorNames` pulls in the real `connectorsManager`
// singleton, whose built-in connector registry statically imports the whole
// HTTP/container stack. None of that is needed to prove the options-object
// bug, so it is stubbed to the one method the assertion calls.
vi.mock("../connectors/connectors-manager", () => ({
  connectorsManager: {
    isBuiltInName: () => false,
  },
}));

let mockConnectors: Connector[] = [];
let mockBuildConfig: Record<string, unknown> = {};

vi.mock("../warlock-config/warlock-config.manager", () => ({
  warlockConfigManager: {
    get: vi.fn((key: string) => {
      if (key === "connectors") return mockConnectors;
      if (key === "build") return mockBuildConfig;
      return undefined;
    }),
  },
}));

/**
 * A minimal, valid `Connector` whose only real behavior is the `build`
 * contribution passed in — the runtime lifecycle methods are never called by
 * `warlock build`, which only drains `build.generate` / `build.emit`.
 */
function fixtureConnector(name: string, build: Connector["build"]): Connector {
  return {
    name,
    priority: 1,
    lifecyclePhase: ConnectorLifecyclePhase.Early,
    isActive: () => false,
    boot: () => undefined,
    start: async () => undefined,
    restart: async () => undefined,
    shutdown: async () => undefined,
    shouldRestart: () => false,
    build,
  };
}

describe("ProductionBuilder", () => {
  let tempRoot: string;
  let previousCwd: string;

  beforeEach(async () => {
    previousCwd = process.cwd();
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "warlock-production-builder-"));
    process.chdir(tempRoot);

    await fs.mkdir(path.join(tempRoot, "src/app"), { recursive: true });
    await fs.mkdir(path.join(tempRoot, "src/config"), { recursive: true });
    await fs.writeFile(
      path.join(tempRoot, "package.json"),
      JSON.stringify({
        name: "fixture-app",
        dependencies: { "@warlock.js/core": "*" },
      }),
    );

    mockConnectors = [];
    mockCompilerOptions = {};
    mockBuildConfig = {
      outdir: path.join(tempRoot, "dist"),
      outFile: "app.js",
      singleBundle: true,
      esmShim: false,
      banner: { js: "/* fixture banner */" },
    };

    esbuildBuildMock.mockClear();
  });

  afterEach(async () => {
    process.chdir(previousCwd);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  });

  it("hands the emit contribution the same outFile/entryPath/singleBundle/esmShim/banner the build was configured with", async () => {
    const seen: {
      outFile?: string;
      entryPath?: string;
      singleBundle?: boolean;
      esmShim?: boolean;
      banner?: Record<string, string>;
    } = {};

    mockConnectors = [
      fixtureConnector("fixture-emit-recorder", {
        emit(context) {
          seen.outFile = context.options.outFile;
          seen.entryPath = context.options.entryPath;
          seen.singleBundle = context.options.singleBundle;
          seen.esmShim = context.options.esmShim;
          seen.banner = context.options.banner;
        },
      }),
    ];

    const builder = new ProductionBuilder();

    await builder.build();

    expect(seen.outFile).toBe("app.js");
    expect(seen.entryPath).toBe(path.resolve(tempRoot, "dist", "app.js"));
    expect(seen.singleBundle).toBe(true);
    expect(seen.esmShim).toBe(false);
    expect(seen.banner).toEqual({ js: "/* fixture banner */" });
  }, 60_000);

  it("runs emit hooks into a temp directory and publishes them with the bundle in one rename", async () => {
    const finalOutDir = path.join(tempRoot, "dist");

    await fs.mkdir(path.join(finalOutDir, "client"), { recursive: true });
    await fs.writeFile(path.join(finalOutDir, "client", "old.js"), "old");

    let emitOutDir = "";
    let oldFileVisibleDuringEmit = false;

    mockConnectors = [
      fixtureConnector("fixture-client-emitter", {
        async emit(context) {
          emitOutDir = context.options.outdir!;
          oldFileVisibleDuringEmit = await fs
            .stat(path.join(finalOutDir, "client", "old.js"))
            .then(() => true)
            .catch(() => false);
          await fs.mkdir(path.join(emitOutDir, "client"), { recursive: true });
          await fs.writeFile(path.join(emitOutDir, "client", "new.js"), "new");
        },
      }),
    ];

    await new ProductionBuilder().build();

    expect(emitOutDir).not.toBe(finalOutDir);
    expect(path.dirname(emitOutDir)).toBe(path.dirname(finalOutDir));
    // The previous build's client files stayed in place while the new one was emitted.
    expect(oldFileVisibleDuringEmit).toBe(true);
    expect(await fs.readFile(path.join(finalOutDir, "client", "new.js"), "utf8")).toBe("new");
    expect(
      await fs
        .stat(path.join(finalOutDir, "client", "old.js"))
        .then(() => true)
        .catch(() => false),
    ).toBe(false);
  }, 60_000);

  it("leaves the previous dist untouched when an emit hook fails", async () => {
    const finalOutDir = path.join(tempRoot, "dist");

    await fs.mkdir(path.join(finalOutDir, "client"), { recursive: true });
    await fs.writeFile(path.join(finalOutDir, "client", "old.js"), "old");

    mockConnectors = [
      fixtureConnector("fixture-failing-emitter", {
        emit() {
          throw new Error("emit failed");
        },
      }),
    ];

    await expect(new ProductionBuilder().build()).rejects.toThrow();

    expect(await fs.readFile(path.join(finalOutDir, "client", "old.js"), "utf8")).toBe("old");
    const leftovers = (await fs.readdir(tempRoot)).filter((name) => name.includes(".build-"));

    expect(leftovers).toEqual([]);
  }, 60_000);

  it("passes the tsconfig jsx settings to esbuild, below the user's build options", async () => {
    mockCompilerOptions = { jsx: "react-jsx", jsxImportSource: "preact" };

    await new ProductionBuilder().build();

    expect(esbuildBuildMock.mock.calls.at(-1)![0]).toMatchObject({
      jsx: "automatic",
      jsxImportSource: "preact",
    });

    mockBuildConfig = { ...mockBuildConfig, jsx: "transform" };

    await new ProductionBuilder().build();

    expect(esbuildBuildMock.mock.calls.at(-1)![0]).toMatchObject({ jsx: "transform" });
  }, 60_000);
});
