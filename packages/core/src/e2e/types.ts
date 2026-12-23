import type { BrowserPage } from "./page";

export type Command = readonly [executable: string, ...args: string[]];
export type Pattern = string | RegExp;
export type Viewport = { name: string; width: number; height: number; mobile?: boolean };
export const defaultViewports: readonly Viewport[] = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "phone", width: 390, height: 844, mobile: true },
];

export type FixtureContext = {
  /** Disposable copy of the app. All commands run here. */
  directory: string;
  dataRoot: string;
  /** OS-selected ephemeral port, reserved until immediately before app startup. */
  port: number;
  url: string;
  /** Write an actual port here when the app binds port 0 itself. */
  portFile: string;
  /**
   * Which `warlock e2e --workers` slot runs this spec, from 1. Specs on different
   * workers run at the same time; use it to give each its own database. The app
   * receives it as `WARLOCK_E2E_WORKER`.
   */
  worker: number;
};
export type AppFixtureOptions = {
  directory?: string;
  /** Optional build, executed inside the disposable copy before start. */
  build?: Command | ((fixture: FixtureContext) => Command);
  /** Defaults to [process.execPath, "dist/app.js"]. Must stay in the foreground. */
  start?: Command | ((fixture: FixtureContext) => Command);
  /**
   * The dotenv file the disposable app starts with, relative to the app directory.
   * Defaults to `.env.e2e` when the app has one, else `.env`. Its values are the
   * base of the app's environment: `NODE_ENV`, `env` and the fixture's own variables
   * win over them. Pass `false` to start without one. The file is read, never copied
   * as is; the disposable app gets one `.env` holding the merged result.
   */
  envFile?: string | false;
  /**
   * Variables added on top of the env file. The fixture also sets `WARLOCK_E2E=1`,
   * so the app can tell it runs under `warlock e2e`.
   */
  env?: Record<string, string> | ((fixture: FixtureContext) => Record<string, string>);
  /** Directories prepended to PATH, for fixture-owned fake engines/binaries. */
  path?: string[];
  /** Prepare data/fake binaries in the disposable fixture before build/start. */
  prepare?: (fixture: FixtureContext) => void | Promise<void>;
  /** Additional relative directories to omit when copying app files. */
  exclude?: string[];
  readyPath?: string;
  /** If true, await portFile instead of using the preallocated port. */
  portFromFile?: boolean;
  /**
   * How long the production build may run before it is reported as timed out.
   * Falls back to `startupTimeoutMs` when only that is set, so apps written
   * before this option keep their behavior.
   *
   * The spec's own `timeoutMs` bounds this from above: it is the budget for the
   * WHOLE run, so a build budget larger than it is never reached. Raise both
   * for an app with a slow build.
   * @default 120_000
   */
  buildTimeoutMs?: number;
  /**
   * How long the app may take to answer the readiness request after it starts.
   * The build has its own `buildTimeoutMs`; this budget starts after the build.
   * @default 30_000
   */
  startupTimeoutMs?: number;
};
export type BrowserOptions = {
  binary?: string;
  /** Additional Chrome flags. `--no-sandbox` is added by itself when the process runs as root. */
  args?: string[];
  /**
   * How long to wait for the browser to report its DevTools endpoint.
   * A first launch with a fresh profile on a busy machine can be slow.
   * @default 30_000
   */
  startupTimeoutMs?: number;
};
export type NetworkFailure = {
  at: string;
  url: string;
  status?: number;
  errorText?: string;
  canceled?: boolean;
  allowed?: boolean;
};
export type ConsoleEntry = { at: string; level: string; text: string; allowed?: boolean };
export type StepEvidence = {
  name: string;
  startedAt: string;
  durationMs: number;
  status: "passed" | "failed";
  error?: string;
};
export type ProcessEvidence = {
  role: string;
  pid: number;
  childPid?: number;
  command: string[];
  ownerFile: string;
  stopped?: boolean;
};
export type AccessibilityOptions = {
  /** CSS selector limiting the scan; defaults to the document. */
  selector?: string;
  /** axe rule tags, for example wcag2a and wcag2aa. Defaults to all enabled rules. */
  tags?: string[];
  /** Exact rule ID, optionally limited to an exact reported selector. */
  allow?: { id: string; selector?: string }[];
  timeoutMs?: number;
};
export type AccessibilityViolation = {
  id: string;
  impact: string | null;
  help: string;
  helpUrl: string;
  nodes: { target: (string | string[])[]; failureSummary?: string; allowed?: boolean }[];
};
export type AccessibilityEvidence = {
  at: string;
  url: string;
  viewport: Viewport;
  violations: AccessibilityViolation[];
  incomplete: AccessibilityViolation[];
};
/**
 * The inline payload of one loaded document, in bytes as the HTML carries it:
 * the hydration data script and the browser route table. `limit` and
 * `overBudget` are present when the caller passed a limit to `measurePayload`.
 */
export type PayloadEvidence = {
  at: string;
  url: string;
  viewport: Viewport;
  /** The `__WARLOCK_DATA__` script: page, layout and app data, translations, session. */
  data: number;
  /** The `__WARLOCK_NAMED_API_ROUTES__` script: the page's browser route table. */
  routes: number;
  total: number;
  limit?: number;
  overBudget?: boolean;
};
export type E2EEvidence = {
  schemaVersion: 1;
  startedAt: string;
  durationMs: number;
  status: "running" | "passed" | "failed";
  url?: string;
  steps: StepEvidence[];
  console: ConsoleEntry[];
  networkFailures: NetworkFailure[];
  screenshots: { name: string; file: string; viewport: Viewport }[];
  accessibility?: AccessibilityEvidence[];
  payloads?: PayloadEvidence[];
  processes: ProcessEvidence[];
  errors: string[];
};
/**
 * One rule of `page.mockRequests()`. A request whose URL matches `url` (a
 * string is a substring, a `RegExp` is tested) gets the rule's answer; the
 * first matching rule wins and any other request goes to the network.
 */
export type MockRequestRule = {
  url: Pattern;
  /** Answer with this status (default 200) and `body`. */
  status?: number;
  /** A string is sent as it is; any other value as JSON (`content-type: application/json` unless `headers` sets one). */
  body?: unknown;
  headers?: Record<string, string>;
  /** Fail the request as if the server were unreachable (connection refused). Ignores `status` and `body`. */
  fail?: "unreachable";
};

export type NetworkAllowance = { url: Pattern; status?: number; errorText?: Pattern };
export type E2EContext = FixtureContext & {
  page: BrowserPage;
  evidence: E2EEvidence;
  outputDirectory: string;
  signal: AbortSignal;
  step: <T>(name: string, action: () => Promise<T>) => Promise<T>;
};
export type E2ESpec = {
  app: AppFixtureOptions;
  browser?: BrowserOptions;
  viewports?: readonly Viewport[];
  allowConsoleErrors?: Pattern[];
  allowNetworkFailures?: NetworkAllowance[];
  /** Long-lived HTTP requests excluded from the final network-idle barrier. */
  allowPendingRequests?: Pattern[];
  /**
   * Budget for the WHOLE run: the app fixture's build and start, the browser,
   * and the spec body. Not a phase budget — it bounds `app.buildTimeoutMs` and
   * `app.startupTimeoutMs` from above, so raise it too for a slow build.
   * @default 120_000
   */
  timeoutMs?: number;
  run: (context: E2EContext) => Promise<void>;
};
export type RunE2EOptions = {
  browser?: string;
  path?: string[];
  outputDirectory?: string;
  signal?: AbortSignal;
  /** Replaces `app.envFile` and the default `.env.e2e`/`.env` lookup; same rules. */
  envFile?: string;
  /**
   * Variables that win over the env file and `app.env`. The fixture's own
   * variables cannot be set here.
   */
  env?: Record<string, string>;
  /** The worker number of this run, from 1. @default 1 */
  worker?: number;
};

export function defineE2E(spec: E2ESpec): E2ESpec {
  return spec;
}
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
export function matches(pattern: Pattern, value: string): boolean {
  // A fresh regexp avoids stateful /g and /y allowlists changing their verdict.
  return typeof pattern === "string"
    ? value.includes(pattern)
    : new RegExp(pattern.source, pattern.flags).test(value);
}
