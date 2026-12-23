import { glob } from "glob";
import { setMaxListeners } from "node:events";
import { resolve } from "node:path";
import { command } from "../../commands/cli-command";
import type { CommandActionData } from "../../commands/types";
import { loadE2ESpec } from "./load-e2e-spec";
import type { RunE2EOptions } from "../../e2e/types";

/** Specs run at once when `--workers` is not passed. */
const DEFAULT_E2E_WORKERS = 1;

export function readE2EOptions({ options }: CommandActionData): RunE2EOptions {
  return {
    browser: typeof options.browser === "string" ? options.browser : undefined,
    outputDirectory: typeof options.out === "string" ? options.out : undefined,
    path:
      typeof options.path === "string"
        ? options.path
            .split(",")
            .filter(Boolean)
            .map((path) => resolve(path))
        : undefined,
    envFile: readEnvFileOption(options.appEnvFile),
  };
}

function readEnvFileOption(value: string | boolean | number | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value)
    throw new TypeError(`--app-env-file expects a path, received ${JSON.stringify(value)}`);
  return value;
}

function readWorkers(value: string | boolean | number | undefined): number {
  if (value === undefined) return DEFAULT_E2E_WORKERS;
  if (!/^[1-9]\d*$/.test(String(value)))
    throw new TypeError(`--workers expects a positive integer, received ${JSON.stringify(value)}`);
  return Number(value);
}

/** The `--env KEY=VALUE` entries in order; a later entry for the same key wins. */
function readEnvOverrides(entries: string[]): [key: string, value: string][] {
  return entries.map((entry) => {
    const match = /^([A-Za-z_][A-Za-z0-9_.-]*)=(.*)$/s.exec(entry);
    if (!match) throw new TypeError(`--env expects KEY=VALUE, received ${JSON.stringify(entry)}`);
    return [match[1]!, match[2]!];
  });
}

export async function e2eCommandAction(data: CommandActionData): Promise<void> {
  const patterns = data.args.length ? data.args : ["e2e/**/*.e2e.{ts,mts,js,mjs}"];
  const files = [
    ...new Set(
      await glob(patterns, {
        absolute: true,
        nodir: true,
        ignore: ["**/node_modules/**", "**/.warlock/**"],
      }),
    ),
  ].sort();
  if (!files.length)
    throw new Error(
      `No browser e2e specs found: ${patterns.join(", ")}. Create e2e/example.e2e.ts exporting defineE2E({ app, run }).`,
    );
  const runOptions = readE2EOptions(data);
  const overrides = readEnvOverrides(data.repeated?.env ?? []);
  const workers = readWorkers(data.options.workers);
  const { assertOverridableVariables } = await import("../../e2e/fixture");
  assertOverridableVariables(Object.fromEntries(overrides));
  const { runE2E } = await import("../../e2e/run-e2e");
  const failures: unknown[] = [];
  const abort = new AbortController();
  // Each run listens on the signal, so more than ten workers is not a leak.
  setMaxListeners(0, abort.signal);
  // Ctrl-C aborts the running specs through the signal and starts no more.
  const onInterrupt = (signal: NodeJS.Signals) =>
    abort.abort(new Error(`Browser e2e interrupted (${signal})`));
  process.on("SIGINT", onInterrupt);
  process.on("SIGTERM", onInterrupt);
  let next = 0;

  // One log call per spec, so parallel runs never interleave their blocks.
  const work = async (worker: number) => {
    while (next < files.length && !abort.signal.aborted) {
      const file = files[next++]!;
      try {
        const loaded = await loadE2ESpec(file);
        try {
          const result = await runE2E(loaded.spec, {
            ...runOptions,
            env: Object.fromEntries(
              overrides.map(([key, value]) => [key, value.replaceAll("{worker}", String(worker))]),
            ),
            worker,
            signal: abort.signal,
          });
          console.log(`PASS ${file}\nEvidence: ${result.evidenceFile}`);
        } finally {
          await loaded.dispose();
        }
      } catch (error) {
        failures.push(error);
        console.error(`FAIL ${file}\n${String(error)}`);
      }
    }
  };

  try {
    await Promise.all(
      Array.from({ length: Math.min(workers, files.length) }, (_, index) => work(index + 1)),
    );
  } finally {
    process.removeListener("SIGINT", onInterrupt);
    process.removeListener("SIGTERM", onInterrupt);
  }
  const skipped = files.length - next;
  if (skipped)
    throw new AggregateError(
      failures,
      `Browser e2e interrupted: ${failures.length} spec(s) failed, ${skipped} not run`,
    );
  if (failures.length)
    throw new AggregateError(failures, `${failures.length} browser e2e spec(s) failed`);
}

export const e2eCommand = command({
  name: "e2e [specs...]",
  description: "Run owned Chrome/Edge browser specs over CDP; write screenshots and evidence JSON",
  action: e2eCommandAction,
  options: [
    {
      text: "--browser",
      description: "Chrome/Edge executable path (or WARLOCK_E2E_BROWSER)",
      type: "string",
    },
    {
      text: "--out",
      description: "Evidence parent directory (default .warlock/e2e)",
      type: "string",
    },
    {
      text: "--path",
      description: "Comma-separated fake-binary directories prepended to app PATH",
      type: "string",
    },
    {
      text: "--app-env-file",
      description: "Dotenv file inside the app directory, used instead of .env.e2e / .env",
      type: "string",
    },
    {
      text: "--env",
      description: "KEY=VALUE for the app, repeatable; {worker} becomes the worker number",
      type: "string",
      repeatable: true,
    },
    {
      text: "--workers",
      description: "Specs to run at once (default 1); give each worker its own database",
      type: "number",
    },
  ],
});
