import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ runE2E: vi.fn(), loadE2ESpec: vi.fn(), glob: vi.fn() }));
vi.mock("../../e2e/run-e2e", () => ({ runE2E: mock.runE2E }));
vi.mock("./load-e2e-spec", () => ({ loadE2ESpec: mock.loadE2ESpec }));
vi.mock("glob", () => ({ glob: mock.glob }));
import type { RunE2EOptions } from "../../e2e/types";
import { parseCliArgs } from "../parse-cli-args";
import { e2eCommand, e2eCommandAction, readE2EOptions } from "./e2e.command";

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
describe("warlock e2e", () => {
  it("registers without app bootstrap and exposes browser/evidence/fake-PATH options", async () => {
    const registry = await readFile(
      new URL("../framework-cli-commands.ts", import.meta.url),
      "utf8",
    );
    expect(registry).toContain("  e2eCommand,");
    expect(e2eCommand.commandPreload).toBeUndefined();
    expect(e2eCommand.commandOptions.map(({ name }) => name)).toEqual([
      "browser",
      "out",
      "path",
      "appEnvFile",
      "env",
      "workers",
    ]);
    expect(
      readE2EOptions({
        args: [],
        options: { browser: "/owned/chrome", out: "results", path: "fakes,engines" },
      }),
    ).toEqual({
      browser: "/owned/chrome",
      outputDirectory: "results",
      path: [resolve("fakes"), resolve("engines")],
    });
  });

  it("rejects empty discovery instead of silently succeeding", async () => {
    mock.glob.mockResolvedValue([]);
    await expect(e2eCommandAction({ args: [], options: {} })).rejects.toThrow(
      "No browser e2e specs found",
    );
  });

  it("runs specs sequentially, removes their compiled modules and reports failures", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    mock.glob.mockResolvedValue(["/specs/b.e2e.ts", "/specs/a.e2e.ts", "/specs/a.e2e.ts"]);
    const disposed: string[] = [];
    mock.loadE2ESpec.mockImplementation(async (file: string) => ({
      spec: { app: {}, file },
      dispose: async () => {
        disposed.push(file);
      },
    }));
    mock.runE2E
      .mockRejectedValueOnce(new Error("deliberate failure"))
      .mockResolvedValueOnce({ evidenceFile: "/evidence/b.json" });
    await expect(e2eCommandAction({ args: ["/specs/*.e2e.ts"], options: {} })).rejects.toThrow(
      "1 browser e2e spec(s) failed",
    );
    expect(disposed).toEqual(["/specs/a.e2e.ts", "/specs/b.e2e.ts"]);
    expect(mock.runE2E).toHaveBeenCalledTimes(2);
  });
});

describe("warlock e2e per-run environment and workers", () => {
  const parse = (...flags: string[]) =>
    parseCliArgs(["node", "warlock", "e2e", ...flags], e2eCommand.commandOptions);

  /** Specs whose runs stay open until the test settles them. */
  function holdRuns(files: string[]) {
    const running: {
      options: RunE2EOptions;
      pass: () => void;
      fail: (error: Error) => void;
    }[] = [];
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    mock.glob.mockResolvedValue(files);
    mock.loadE2ESpec.mockResolvedValue({ spec: { app: {} }, dispose: async () => {} });
    mock.runE2E.mockImplementation(
      (_spec: unknown, options: RunE2EOptions) =>
        new Promise((accept, reject) => {
          running.push({
            options,
            pass: () => accept({ evidenceFile: "/evidence.json" }),
            fail: reject,
          });
          options.signal?.addEventListener("abort", () => reject(options.signal?.reason));
        }),
    );
    return running;
  }

  it("passes --app-env-file and every --env to each run", async () => {
    const running = holdRuns(["/specs/a.e2e.ts"]);
    const done = e2eCommandAction(
      parse("--app-env-file", ".env.ci", "--env", "DB_NAME=app_{worker}", "--env=URL=a=b"),
    );
    await vi.waitFor(() => expect(running).toHaveLength(1));
    running[0]!.pass();
    await done;
    expect(running[0]!.options).toMatchObject({
      envFile: ".env.ci",
      env: { DB_NAME: "app_1", URL: "a=b" },
      worker: 1,
    });
  });

  it("runs --workers specs at once and hands a free slot the next spec", async () => {
    const running = holdRuns(["/specs/a.e2e.ts", "/specs/b.e2e.ts", "/specs/c.e2e.ts"]);
    const done = e2eCommandAction(parse("--workers", "2", "--env", "DB=app_{worker}"));
    await vi.waitFor(() => expect(running).toHaveLength(2));
    expect(running.map(({ options }) => options.env)).toEqual([{ DB: "app_1" }, { DB: "app_2" }]);
    running[1]!.fail(new Error("deliberate failure"));
    await vi.waitFor(() => expect(running).toHaveLength(3));
    expect(running[2]!.options.worker).toBe(2);
    running[0]!.pass();
    running[2]!.pass();
    await expect(done).rejects.toThrow("1 browser e2e spec(s) failed");
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ["FAIL /specs/b.e2e.ts\nError: deliberate failure"],
    ]);
  });

  it("aborts every running spec on Ctrl-C and starts no more", async () => {
    const running = holdRuns(["/specs/a.e2e.ts", "/specs/b.e2e.ts", "/specs/c.e2e.ts"]);
    const before = process.listeners("SIGINT");
    const done = e2eCommandAction(parse("--workers", "2"));
    await vi.waitFor(() => expect(running).toHaveLength(2));
    // Called directly: a real signal would also reach the test runner's handler.
    for (const listener of process.listeners("SIGINT"))
      if (!before.includes(listener)) listener("SIGINT");
    await expect(done).rejects.toThrow("2 spec(s) failed, 1 not run");
    expect(running).toHaveLength(2);
    expect(process.listeners("SIGINT")).toEqual(before);
  });

  it.each([
    [["--workers", "0"], "--workers expects a positive integer"],
    [["--workers", "two"], "--workers expects a positive integer"],
    [["--workers"], "--workers expects a positive integer"],
    [["--app-env-file"], "--app-env-file expects a path"],
    [["--env"], '--env expects KEY=VALUE, received ""'],
    [["--env", "NOVALUE"], "--env expects KEY=VALUE"],
    [["--env", "PORT=3000"], "sets PORT itself"],
    [["--env", "WARLOCK_E2E_WORKER=3"], "sets WARLOCK_E2E_WORKER itself"],
  ])("rejects %j before running anything", async (flags, message) => {
    mock.glob.mockResolvedValue(["/specs/a.e2e.ts"]);
    await expect(e2eCommandAction(parse(...flags))).rejects.toThrow(message);
    expect(mock.runE2E).not.toHaveBeenCalled();
  });
});

// Keep the loader's TypeScript behavior covered independently from CLI mocks.
it("compiles a TypeScript spec and removes its temporary ESM entry", async () => {
  const actual = await vi.importActual<typeof import("./load-e2e-spec")>("./load-e2e-spec");
  const root = await mkdtemp(join(tmpdir(), "warlock-spec-loader-"));
  let loaded: Awaited<ReturnType<typeof actual.loadE2ESpec>> | undefined;
  try {
    const file = join(root, "minimal.e2e.ts");
    await writeFile(
      file,
      "const answer: number = 42; export default { app: {}, run: async () => {}, answer };",
    );
    loaded = await actual.loadE2ESpec(file);
    expect(loaded.spec).toMatchObject({ answer: 42 });
  } finally {
    await loaded?.dispose();
    await rm(root, { recursive: true, force: true });
  }
});
