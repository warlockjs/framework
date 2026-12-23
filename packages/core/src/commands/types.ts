/**
 * @fileoverview CLI2 Type Definitions
 * @description Core type definitions for the Warlock.js CLI v2 system.
 * These types define the structure for commands, options, preloading, and actions.
 */

import { type ConnectorName } from "../connectors";
import type { RuntimeStrategy } from "../utils/environment";

/**
 * Indicates the origin/source of a CLI command.
 *
 * - `"framework"` - Built-in commands provided by Warlock.js (e.g., `dev`, `help`)
 * - `"plugin"` - Commands from installed Warlock.js plugins
 * - `"project"` - Custom commands defined in the project's source code
 */
export type CLICommandSource = "framework" | "plugin" | "project";

/**
 * Data passed to command action and preAction functions.
 *
 * @example
 * // For command: warlock migrate users --fresh --limit=10
 * {
 *   args: ["users"],
 *   options: { fresh: true, limit: "10" }
 * }
 */
export type CommandActionData = {
  /**
   * Positional arguments passed after the command name.
   * @example `warlock migrate users posts` → args: ["users", "posts"]
   */
  args: string[];

  /**
   * Named options/flags parsed from CLI arguments.
   * Kebab-case options are converted to camelCase.
   * @example `--no-cache --port=3000` → { noCache: true, port: "3000" }
   */
  options: Record<string, string | boolean | number>;

  /**
   * Every value of each option declared `repeatable`, in order, keyed by the
   * option's name. An occurrence without a value is `""`. `options` holds only
   * the last one.
   * @example `--env A=1 --env B=2` → { env: ["A=1", "B=2"] }
   */
  repeated?: Record<string, string[]>;

  /**
   * The error a preload step threw, set only for a command whose preload
   * declares `tolerant: true`. The command ran anyway; it decides whether the
   * problem matters.
   */
  preloadError?: Error;
};

/**
 * Configuration for lazy-loading resources before command execution.
 * Only specified resources are loaded, optimizing startup time.
 *
 * @example
 * // Load only database config and connector
 * preload: {
 *   config: ["database"],
 *   connectors: ["database"]
 * }
 *
 * @example
 * // Load everything (full bootstrap)
 * preload: {
 *   bootstrap: true,
 *   config: true,
 *   connectors: true
 * }
 */
export type CLICommandPreload = {
  /**
   * Configuration files to load.
   * - `true` - Load all config files
   * - `string[]` - Load only specified config modules (e.g., `["database", "cache"]`)
   */
  config?: true | string[];

  /**
   * Load prestart file after (bootstrap and configurations are loaded).
   */
  prestart?: boolean;

  /**
   * Load warlock config
   */
  warlockConfig?: boolean;

  /**
   * Let the command run when `warlock.config.ts` cannot be loaded.
   *
   * A command that installs or repairs the project (`warlock add`) is often the
   * one that fixes the reason the config does not load, for example a connector
   * import whose package is not installed yet. Failing the command before its
   * action runs would make that repair impossible, so the load error is printed
   * as a warning and the command continues without the config.
   */
  optionalWarlockConfig?: boolean;

  /**
   * Run the command even when a preload step fails (a config file that throws,
   * a bootstrap that cannot finish).
   *
   * Meant for tooling that has a fallback of its own, for example a command
   * that can answer from a cache when the app does not boot. The error is
   * printed as a warning and handed to the action as `preloadError`; the steps
   * after the failed one do not run. Commands without this flag still stop with
   * the boot error and exit code 1.
   */
  tolerant?: boolean;

  /**
   * Set runtime strategy
   */
  runtimeStrategy?: RuntimeStrategy;

  /**
   * The environment this command runs under, whatever the shell exported.
   *
   * Set unconditionally — this is an override, not a default. A gate decides
   * its own environment; inheriting `NODE_ENV` from whoever typed the command
   * is how `warlock dev` ended up serving the production build of React.
   *
   * The key was spelled `environemnt` until it was fixed here. It was internally
   * consistent, so it compiled and never failed — it just silently ignored every
   * command that spelled it correctly, which was all of them.
   */
  environment?: "production" | "development" | "test";

  /**
   * Whether to load environment variables from .env files.
   *
   * @deprecated No longer read — env is loaded for every command that declares
   * a preload block, before `warlock.config.ts` is evaluated. It has to be:
   * config files call `env()` in their module body, and loading config first
   * resolved every one of those calls to its default. Setting this flag is
   * harmless and does nothing; remove it. Dropped at 5.0.
   */
  env?: boolean;

  /**
   * Whether to run the full bootstrap process.
   * This includes loading env and initializing the application.
   */
  bootstrap?: boolean;

  /**
   * Connectors to initialize before command execution.
   * - `true` - Initialize all connectors (http, database, cache)
   * - `string[]` - Initialize only specified connectors
   *
   * Available connectors: `"http"`, `"database"`, `"cache"`, `"storage"`
   */
  connectors?: ConnectorName[] | true;

  /**
   * Also start the Early-phase connectors the app lists in
   * `warlock.config.ts > connectors` (the queue, for example), without
   * importing any module's `main.ts`. Use it when the command's action needs a
   * connector the app registers itself, such as dispatching a queue job.
   *
   * Works with or without `connectors`: the declared built-ins start along
   * with the configured ones. Late-phase connectors (http, socket, web) stay
   * off. `mainModules: true` implies this flag.
   */
  configuredConnectors?: boolean;

  /**
   * Import every module's `main.ts` after the connectors have started, the
   * same way the HTTP server does, so registries a module fills in `main.ts`
   * are populated when the command runs. The Early-phase connectors the app
   * lists in `warlock.config.ts > connectors` (the queue, for example) start
   * along with the declared ones, because a `main.ts` may use them.
   *
   * Off by default: it scans `src/app` and imports app code, which commands
   * that only need config or a connection should not pay for. Routes, events
   * and locales are not loaded.
   */
  mainModules?: boolean;
};

/**
 * Definition for a CLI command option/flag.
 *
 * @example
 * {
 *   name: "port",
 *   text: "--port, -p",
 *   alias: "p",
 *   description: "Server port number",
 *   type: "number",
 *   required: false
 * }
 */
export type CLICommandOption = {
  /**
   * The raw option text as it appears in help output.
   * Supports formats: `"--port"`, `"-p"`, `"--port, -p"`, `"-p, --port"`
   */
  text: string;

  /**
   * The camelCase name of the option (auto-extracted from `text`).
   * This is the key used in `CommandActionData.options`.
   */
  name?: string;

  /**
   * Short alias for the option (auto-extracted from `text`).
   * @example For `"--port, -p"` → alias: "p"
   */
  alias?: string;

  /**
   * Human-readable description shown in help output.
   */
  description?: string;

  /**
   * Expected value type for validation and parsing.
   * @default "string"
   */
  type?: "string" | "boolean" | "number";

  /**
   * The option may be passed several times; every value arrives in
   * `CommandActionData.repeated`.
   */
  repeatable?: boolean;

  /**
   * Default value if option is not provided.
   */
  defaultValue?: string | boolean | number;

  /**
   * Whether this option is required.
   * If true and not provided, command will fail with an error.
   */
  required?: boolean;
};

export type ResolvedCLICommandOption = Omit<CLICommandOption, "alias" | "name"> & {
  name: string;
  alias: string;
};

/**
 * Command action function signature.
 * Receives parsed CLI data and can be sync or async.
 */
export type CLICommandAction = (data: CommandActionData) => void | Promise<void>;

/**
 * Configuration object for creating a CLI command using the `command()` factory.
 *
 * @example
 * command({
 *   name: "migrate",
 *   description: "Run database migrations",
 *   preload: {
 *     bootstrap: true,
 *     connectors: ["database"]
 *   },
 *   options: [
 *     { text: "--fresh, -f", description: "Drop all tables first" }
 *   ],
 *   action: async ({ options }) => {
 *     if (options.fresh) await dropTables();
 *     await runMigrations();
 *   }
 * })
 */
export type CLICommandOptions = {
  /**
   * The command name. Use dot notation for namespaced commands.
   * @example "migrate", "db.seed", "jwt.generate"
   */
  name: string;

  /**
   * Short alias for the command.
   * @example "m" for "migrate", "g" for "generate"
   */
  alias?: string;

  /**
   * Human-readable description shown in help output.
   */
  description?: string;

  /**
   * Resources to preload before command execution.
   * @see CLICommandPreload
   */
  preload?: CLICommandPreload;

  /**
   * Whether the command keeps the process alive (e.g., dev server, watchers).
   * If false, process exits after action completes.
   * @default false
   */
  persistent?: boolean;

  /**
   * Function to run BEFORE preloading resources.
   * Useful for displaying banners, validating input, etc.
   */
  preAction?: CLICommandAction;

  /**
   * The main command action function.
   * Executed after preloading resources.
   */
  action: CLICommandAction;

  /**
   * Command-specific options/flags.
   * @see CLICommandOption
   */
  options?: CLICommandOption[];
};
