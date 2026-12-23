import { toCamelCase } from "@mongez/reinforcements";
import { colors } from "@mongez/copper";
import { fileExistsAsync } from "@warlock.js/fs";
import { Application } from "../application";
import { bootstrap } from "../bootstrap";
import { loadConfigFiles } from "../config/load-config-files";
import { connectorsManager } from "../connectors/connectors-manager";
import { registerConfiguredConnectors } from "../connectors/register-configured-connectors";
import { ConnectorLifecyclePhase } from "../connectors/types";
import { filesOrchestrator } from "../dev-server/files-orchestrator";
import { isDevWorker } from "../dev-server/supervisor";
import { preflightConfiguredHttpPort, shouldPreflightHttpPort } from "../http/boot-port-preflight";
import { manifestManager } from "../manifest/manifest-manager";
import { appPath } from "../utils";
import { loadEnvironmentFiles } from "../utils/load-environment";
import { warlockConfigManager } from "../warlock-config/warlock-config.manager";
import { CLICommand } from "../commands/cli-command";
import {
  displayBootError,
  displayCommandError,
  displayRecoveredCommandError,
  displayCommandHelp,
  displayCommandNotFound,
  displayCommandSuccess,
  displayExecutingCommand,
  displayHelp,
  displayMissingCommand,
  displayMissingOptions,
  displayWarlockVersionInTerminal,
  type HelpCommandInfo,
  isMatchingCommandName,
} from "./cli-commands.utils";
import { cliCommandsLoader } from "./commands-loader";
import { frameworkCommands } from "./framework-cli-commands";
import { CliOptionValueError, type ParsedCliArgs, parseCliArgs } from "./parse-cli-args";
import { findSimilar } from "./string-similarity";
import type { CommandActionData, ResolvedCLICommandOption } from "../commands/types";

/**
 * Best-effort budget (ms) for draining stdout/stderr before a forced exit.
 * Bounded so a stuck stream can never hang the CLI.
 */
const EXIT_FLUSH_BUDGET = 500;

/**
 * Whether an async error that escaped a command must end the process.
 * One-shot commands always exit. A persistent command survives runtime errors
 * (HMR or a supervisor recovers), except in production before boot has
 * finished, where there is no running server to keep alive.
 */
export function shouldExitOnAsyncError(
  command: Pick<CLICommand, "isPersistent">,
  state: { isProduction: boolean; isBooted: boolean },
): boolean {
  if (!command.isPersistent) return true;

  return state.isProduction && !state.isBooted;
}

/**
 * Exit with `code` once stdout/stderr have drained.
 *
 * `process.exit()` truncates writes still queued on a non-TTY stdout — a pipe,
 * a CI log — which is how the *reason* for a failure gets lost even when the
 * exit code is right. `exitCode` is set up front so that a natural exit (should
 * the drain outlive the process's remaining work) is non-zero too.
 */
function exitAfterFlush(code: number) {
  process.exitCode = code;

  const timer = setTimeout(() => process.exit(code), EXIT_FLUSH_BUDGET);
  timer.unref?.();

  let pending = 2;
  const drained = () => {
    if (--pending > 0) return;

    clearTimeout(timer);
    process.exit(code);
  };

  // A zero-length write's callback fires once everything queued ahead of it has
  // been handed to the OS.
  process.stdout.write("", drained);
  process.stderr.write("", drained);
}

/**
 * How a command run ended, from the process's point of view.
 *
 * - `succeeded` — finished, nothing rejected afterwards; the CLI may exit 0.
 * - `failed` — reported an error; the exit code is owned by whoever reported it.
 * - `running` — a persistent command (dev/start) now owns the process.
 *
 * `execute` returns this instead of exiting on success itself. A method that
 * terminates the process out from under its caller cannot be awaited honestly:
 * the exit it schedules outlives the call, so the success it represents is
 * still unsettled when `execute` resolves — which is exactly how a green check
 * ends up printed next to the failure that contradicts it.
 */
export type CommandRunVerdict = "succeeded" | "failed" | "running";

/**
 * Whether this process is the CHILD half of a supervised command.
 *
 * ## The finding this encodes
 *
 * `warlock dev` printing `› Running dev...` twice was NOT a double boot, and
 * the distinction is the whole point of this function existing rather than the
 * line simply being deleted. The sequence, in file order:
 *
 * 1. `execute()` prints the header (below) — BEFORE `commandPreAction`.
 * 2. `cli/commands/dev-server.command.ts` `preAction` calls
 *    `superviseDevServer()` when `!isDevWorker()`.
 * 3. `dev-server/supervisor.ts` `spawnWorker()` re-spawns `process.argv` with
 *    `WARLOCK_DEV_WORKER=1`, so the child runs `warlock dev` again and prints
 *    the header too.
 * 4. `superviseDevServer()` returns a promise that never settles, so the
 *    supervisor's `await commandPreAction(...)` never resolves — `loadPreloaders`
 *    and `command.execute` are unreachable in the supervisor.
 *
 * Step 4 is why only ONE process ever loads config, connectors, app modules or
 * a scheduler. Verified by running it: one `APP-CODE-LOADED`, one
 * `Application.markBooted`, one `⚡ Warlock.js` banner, one route registration,
 * two processes. The `2 job(s) registered` in the original report is two jobs
 * in one scheduler, not two schedulers — a genuine double boot would have
 * printed that warning twice.
 *
 * So the defect is exactly one duplicated line, and this is the guard that
 * keeps it one. `tests/unit/cli/dev-command-single-boot.test.ts` fails if the
 * supervisor ever starts running preloaders — i.e. if the double boot the
 * duplicated line looked like ever becomes real.
 */
function isRespawnedWorker(): boolean {
  return isDevWorker();
}

export class CLICommandsManager {
  /**
   * List of commands
   */
  public commands: CLICommand[] = [];

  /**
   * Commands map (name -> command)
   */
  public commandsMap: Map<string, CLICommand> = new Map();

  /**
   * Alias map (alias -> command name)
   */
  public aliasMap: Map<string, string> = new Map();

  /**
   * Register the given commands
   */
  public register(...commands: CLICommand[]): this {
    this.commands.push(...commands);

    commands.forEach((command) => {
      // `split` always yields a first element, so this holds. Falling back to
      // the whole name rather than asserting keeps the map keyed by a REAL
      // command name — a key of `undefined` would register the command under
      // the literal string "undefined" and make it unreachable by its own name.
      const commandKey = command.name.split(" ")[0] ?? command.name;

      manifestManager.addCommandToList(command.name, {
        relativePath: command.commandRelativePath,
        source: command.commandSource || "project",
        description: command.commandDescription,
        alias: command.commandAlias,
        options: command.commandOptions.length > 0 ? command.commandOptions : undefined,
      });

      this.commandsMap.set(commandKey, command);

      // Register alias if exists
      if (command.commandAlias) {
        this.aliasMap.set(command.commandAlias, commandKey);
      }
    });

    return this;
  }

  /**
   * Get command by name or alias
   */
  public getCommand(name: string): CLICommand | undefined {
    // First try direct lookup
    let command = this.commandsMap.get(name);
    if (command) return command;

    // Try alias lookup
    const realName = this.aliasMap.get(name);
    if (realName) {
      return this.commandsMap.get(realName);
    }

    return;
  }

  /**
   * Get all command names and aliases
   * Used for fuzzy matching suggestions
   */
  public getAllCommandNames(): string[] {
    const names: string[] = [];

    // Add all command names
    for (const name of this.commandsMap.keys()) {
      names.push(name);
    }

    // Add all aliases
    for (const alias of this.aliasMap.keys()) {
      names.push(alias);
    }

    // Also include cached commands from manifest
    const manifestCommands = manifestManager.commandsJson?.commands || {};
    // `Object.entries` rather than keys + index: the index read is
    // `T | undefined` under the strictness contract even for a key that came
    // from the object itself, and these names feed the CLI's "did you mean?"
    // suggestions — a literal "undefined" in that list is a suggestion no
    // operator can act on.
    for (const [name, meta] of Object.entries(manifestCommands)) {
      const baseName = name.split(" ")[0] ?? name;

      if (!names.includes(baseName)) {
        names.push(baseName);
      }

      const alias = meta?.alias;

      if (alias && !names.includes(alias)) {
        names.push(alias);
      }
    }

    return names;
  }

  /**
   * Start the cli manager
   */
  public async start() {
    // Schema-less first pass: it exists to discover the command name and the
    // command-independent flags (--help, --version, --no-cache). Values here are
    // raw strings; the typed pass below is the one whose options reach a command.
    const { name, options } = parseCliArgs(process.argv);

    if (options.noCache) {
      manifestManager.clearCommandsCache();
      // remove the commands.json file as wel
      await manifestManager.removeCommandsFile();
    }

    // `--version` and `-v` are only the version flag when no command was given:
    // after a command name they belong to that command (`-v` is
    // `--with-validation`; `release-notes --version 5.38.0` names a release).
    if ((options.version || options.v) && !name) {
      await displayWarlockVersionInTerminal();
      process.exit(0);
    }

    // Try to load from manifest first (fastest path)
    await manifestManager.loadCommands();

    // Register framework commands first (needed for help)
    this.register(
      ...frameworkCommands.map((command) => {
        if (!command.commandSource) {
          command.commandSource = "framework";
        }
        return command;
      }),
    );

    const isHelpCommand = options.help || options.h;

    // Handle global help (no command)
    if (!name && isHelpCommand) {
      await this.showGlobalHelp();
      process.exit(0);
    }

    // Handle warm cache
    if (options.warmCache) {
      await this.warmCache();
      process.exit(0);
    }

    if (!name) {
      displayMissingCommand();
      process.exit(1);
    }

    const command = await this.lazyGetCommand(name);

    if (manifestManager.hasChanges) {
      await manifestManager.saveCommands();
    }

    if (!command) {
      // Find similar commands for suggestions
      const allCommandNames = this.getAllCommandNames();
      const suggestions = findSimilar(name, allCommandNames).map((s) => s.value);

      displayCommandNotFound(name, suggestions);
      process.exit(1);
    }

    // Handle command-specific help
    if (isHelpCommand) {
      displayCommandHelp({
        name: command.name,
        alias: command.commandAlias,
        description: command.commandDescription,
        options: command.commandOptions,
      });
      process.exit(0);
    }

    // The first parse above had no command to consult, so every value in it is
    // a raw string. Now that the command is resolved, re-read argv against its
    // declared options so a `type: "boolean"` option arrives as a boolean.
    const resolved = this.resolveCommandArgs(command);

    const verdict = await this.execute(command, {
      options: resolved.options,
      args: resolved.args,
      repeated: resolved.repeated,
    });

    // The process-level exit belongs to the entrypoint, not to `execute`.
    // A one-shot command can leave a handle open (a db connection, a watcher a
    // plugin forgot to close), so the CLI exits explicitly rather than waiting
    // for the loop to drain — but only on a verdict of `succeeded`. `failed`
    // already exited non-zero through whoever reported it, and `running` means
    // a persistent command owns the process now.
    if (verdict === "succeeded") {
      exitAfterFlush(0);
    }
  }

  /**
   * Re-parse argv against the resolved command's declared options.
   *
   * parseCliArgs runs twice on purpose. The first run produces the command
   * name, and there is no schema to consult yet; the second one, here, can be
   * type-aware. Re-reading argv (rather than post-processing the first result)
   * is what makes `--rollback users.ts` recoverable: by the time the first pass
   * returns, the swallowed positional is indistinguishable from a value.
   */
  protected resolveCommandArgs(command: CLICommand, argv: string[] = process.argv): ParsedCliArgs {
    try {
      return parseCliArgs(argv, command.commandOptions);
    } catch (error) {
      if (error instanceof CliOptionValueError) {
        console.log();
        console.log(`  ${colors.redBright("Error:")} ${error.message}`);
        console.log();
        process.exit(1);
      }

      throw error;
    }
  }

  /**
   * Show global help with all commands
   * Uses manifest if available for fast display
   */
  protected async showGlobalHelp() {
    // Always rescan rather than trusting `.warlock/commands.json`: the manifest
    // has no invalidation, so a newly added project command stayed invisible
    // and a removed one lingered in help until `--warm-cache`.
    await this.loadPluginsCommands();

    const projectCommands = await cliCommandsLoader.scanAll();

    this.register(...projectCommands);

    await manifestManager.saveCommands();

    // Build help info from registered commands
    const helpCommands: HelpCommandInfo[] = this.commands.map((cmd) => ({
      name: cmd.name,
      alias: cmd.commandAlias,
      description: cmd.commandDescription,
      source: cmd.commandSource || "project",
    }));

    await displayHelp(helpCommands);
  }

  /**
   * Warm cache - scan all project commands and save to manifest
   */
  protected async warmCache() {
    console.log();
    console.log(`  ${colors.cyan("›")} Scanning project commands...`);

    const projectCommands = await cliCommandsLoader.scanAll();

    this.register(...projectCommands);

    await manifestManager.saveCommands();

    console.log(
      `  ${colors.green("✔")} Cached ${colors.bold(String(projectCommands.length))} project commands`,
    );
    console.log();
  }

  /**
   * Load plugins commands
   */
  protected async loadPluginsCommands() {
    await warlockConfigManager.load();

    if (warlockConfigManager.isLoaded) {
      this.register(
        ...(warlockConfigManager.get("cli")?.commands ?? []).flat().map((command) => {
          if (!command.commandSource) {
            command.commandSource = "plugin";
          }
          return command;
        }),
      );
    }
  }

  /**
   * Try to find the command based on the given command name or alias
   */
  protected async lazyGetCommand(name: string) {
    // first step, try to find it directly through current commands
    let command = this.getCommand(name);
    if (command) {
      return command;
    }

    // second step, try to find it through warlock config commands
    await this.loadPluginsCommands();

    command = this.getCommand(name);

    if (command) {
      return command;
    }

    // third step, try to find it through project commands
    await this.loadProjectCommands(name);

    command = this.getCommand(name);
    if (command) {
      return command;
    }

    return null;
  }

  /**
   * Load project commands
   */
  protected async loadProjectCommands(name: string) {
    // first get the commands.json contents as an object
    const jsonCommandsFile = await manifestManager.loadCommands();

    if (jsonCommandsFile) {
      // Check by name or alias
      // `Object.entries` hands the metadata over already narrowed; a `for...in`
      // index read is `T | undefined` and every field below is read off it.
      for (const [fullCommandName, cmdMeta] of Object.entries(jsonCommandsFile.commands)) {
        if (cmdMeta === undefined) continue;

        // Match by name or alias
        if (isMatchingCommandName(fullCommandName, name) || cmdMeta.alias === name) {
          const commandPath = cmdMeta.relativePath;
          if (commandPath) {
            const executedCommand = await cliCommandsLoader.load(commandPath);

            if (executedCommand) {
              executedCommand.$relativePath(commandPath);
              this.register(executedCommand);
              return;
            }
          }
        }
      }
    }

    const command = await cliCommandsLoader.locate(name);

    if (command) {
      this.register(command);
      return;
    }
  }

  /**
   * Validate required options
   */
  protected validateOptions(
    command: CLICommand,
    options: Record<string, string | boolean | number>,
  ): ResolvedCLICommandOption[] {
    const missing: ResolvedCLICommandOption[] = [];

    command.commandOptions.forEach((opt) => {
      if (opt.required) {
        // Check if option is provided by name or alias
        const name = toCamelCase(opt.name);
        const alias = opt.alias ? toCamelCase(opt.alias) : "";
        const hasOption =
          options[name] !== undefined ||
          options[opt.name] !== undefined ||
          (alias && options[alias] !== undefined);
        if (!hasOption) {
          missing.push(opt);
        }
      }
    });

    return missing;
  }

  /**
   * Apply default values to options
   */
  protected applyDefaultOptions(
    command: CLICommand,
    options: Record<string, string | boolean | number>,
  ): Record<string, string | boolean | number> {
    const result = { ...options };

    command.commandOptions.forEach((declared) => {
      // Parsed keys are camelCase; normalise so commands built with raw kebab
      // names still resolve, and mirror the value to the kebab key.
      const camelName = toCamelCase(declared.name);
      const opt = {
        ...declared,
        name: camelName,
        alias: declared.alias ? toCamelCase(declared.alias) : declared.alias,
      };

      const declaredValue = result[declared.name];
      if (result[camelName] === undefined && declaredValue !== undefined) {
        result[camelName] = declaredValue;
      }

      if (opt.defaultValue !== undefined) {
        const hasOption =
          result[opt.name] !== undefined || (opt.alias && result[opt.alias] !== undefined);
        if (!hasOption) {
          result[opt.name] = opt.defaultValue;
        }
      }

      // `!== undefined`, not truthiness: `-r=false` now resolves to the boolean
      // `false`, and a truthiness test would drop it before it ever reached the
      // canonical name — leaving `rollback` undefined instead of explicitly off.
      if (
        opt.alias !== undefined &&
        result[opt.alias] !== undefined &&
        result[opt.name] === undefined
      ) {
        // The `!== undefined` guard on the line above already proves this read
        // is defined, but the compiler does not carry a guard on one index
        // expression to a second, textually identical one. Reading it into a
        // local makes the narrowing survive, WITHOUT weakening the check — an
        // `?? ` fallback here would resurrect exactly the bug the comment above
        // describes, turning an explicit `-r=false` into a default.
        const aliasValue = result[opt.alias];

        if (aliasValue !== undefined) {
          result[opt.name] = aliasValue;
        }
      }
    });

    return result;
  }

  /**
   * Execute the given command and report how it ended.
   *
   * Returning the verdict — rather than exiting on success from in here — is
   * what makes the awaited result trustworthy: see {@link CommandRunVerdict}.
   */
  public async execute(command: CLICommand, data: CommandActionData): Promise<CommandRunVerdict> {
    const startTime = Date.now();

    // Validate required options
    const missingOptions = this.validateOptions(command, data.options);
    if (missingOptions.length > 0) {
      displayMissingOptions(missingOptions);
      process.exit(1);
    }

    // Apply default values
    data.options = this.applyDefaultOptions(command, data.options);

    // ONE header per `warlock <command>` the user typed — not one per process.
    //
    // `warlock dev` is TWO processes by design: the invocation the user typed
    // becomes a thin supervisor (`dev-server/supervisor.ts`) that re-spawns
    // `process.argv` with `WARLOCK_DEV_WORKER=1`, and the child is the actual
    // server. Both are `warlock dev`, so both reached this line and the user saw
    //
    //     › Running dev...
    //     › Running dev...
    //
    // which reads exactly like the application booting twice. It is not — see
    // the block comment on `isRespawnedWorker` — but the line was still wrong,
    // and it re-printed on every crash-restart on top of the supervisor's own
    // "restarting" notice.
    //
    // The SUPERVISOR keeps the header, not the worker: it prints immediately
    // (so a slow boot is not silent), it prints once for the whole session
    // (restarts are already announced as restarts), and it is the process the
    // user actually started.
    if (!isRespawnedWorker()) {
      displayExecutingCommand(command.name, data.args);
    }

    if (command.commandPreAction) {
      await command.commandPreAction(data);
    }

    // load preloaders
    if (command.commandPreload) {
      try {
        await this.loadPreloaders(command);
      } catch (error) {
        if (command.commandPreload.tolerant) {
          // The command has a fallback of its own (cached facts, a static
          // answer): it reads `preloadError` and decides.
          data.preloadError = error as Error;
          console.warn(
            `Preload for "${command.name}" failed, continuing: ${(error as Error).message}`,
          );
        } else {
          // A preload failure (a bad import in a config file, a connector that
          // throws on boot, a missing module export) happens BEFORE the command's
          // action runs — there is no run loop to recover into, so it is ALWAYS
          // fatal, persistent command (dev/start) or not. Surface the real cause
          // and the offending file, then exit. This MUST stay outside the
          // command-execute try/catch below: letting a preload rejection escape
          // turned `warlock dev` into a silent hang — the unhandled rejection slid
          // past while the already-started loader worker thread kept the process
          // alive, freezing just after the banner with no error printed.
          displayBootError(command.name, error as Error);
          process.exit(1);
        }
      }
    }

    this.captureFatalAsyncErrors(command);

    try {
      await command.execute(data);

      // Persistent commands (dev/start) hand control to their run loop here.
      // There is no success banner to print and nothing to exit for.
      if (command.isPersistent) return "running";

      // Yield one full event-loop turn before declaring success, and AWAIT that
      // yield. Node flags an unhandled rejection only after the current turn's
      // microtasks drain, so reporting success synchronously here fired FIRST
      // and erased the failure — a `build` whose async work rejected exited 0
      // having emitted nothing.
      //
      // The await is the load-bearing part, not the yield. Scheduling this as a
      // bare `setImmediate` let `execute()` RESOLVE while the verdict was still
      // pending: the callback outlived the call it belonged to, so the green
      // check could surface after the caller had already moved on — in a later
      // command, or after a rejection reported in the interim, which the guard
      // below cannot see because by then it reads the state of a run that has
      // already ended. Awaiting binds the banner to THIS invocation: `execute`
      // does not resolve until the verdict it is about to report has settled.
      //
      // `setImmediate` runs in the same loop iteration's check phase, so this
      // cannot hang on a lingering handle the way dropping the exit would; it
      // only lets `captureFatalAsyncErrors` win the race when there is one.
      await new Promise<void>((resolve) => setImmediate(resolve));

      // The yield is what gives a floating rejection the chance to be reported;
      // this is what acts on it. A green check printed after that error would
      // contradict it, and the exit that follows would reset `process.exitCode`
      // to 0 — re-erasing the very failure this whole path exists to surface.
      if (this.fatalAsyncErrorReported) return "failed";

      displayCommandSuccess(command.name, Date.now() - startTime, data.args);

      return "succeeded";
    } catch (error) {
      displayCommandError(command.name, error as Error);
      // Persistent commands (dev/start) own their startup-failure exits;
      // by the time an error reaches here they've already entered their
      // run loop, so it's a runtime error we log but don't crash on —
      // HMR or process supervisors can recover. Non-persistent
      // one-shot commands always exit on failure.
      if (!command.isPersistent) {
        process.exit(1);
      }

      return "failed";
    }
  }

  /**
   * Fail loudly on async errors that escape the command's own promise.
   *
   * `execute` awaits `command.execute(data)`, but work the command merely
   * *started* settles outside that await — `@mongez/events` `trigger` /
   * `triggerAll` are synchronous and do not await their listeners, so an async
   * listener that throws leaves a floating rejection behind. Node reports it at
   * the end of the turn, by which point the CLI had already exited 0: the
   * failure was erased and the command looked green.
   *
   * Persistent commands (dev/start) are exempt from the exit for the same
   * reason as the catch block in `execute`: by the time they reach this point
   * they own a run loop that is expected to survive runtime errors so HMR or a
   * supervisor can recover. They still print — silence is what made this class
   * of failure invisible in the first place.
   *
   * The exemption ends where the run loop has not started: a production
   * persistent command (`warlock start`) whose boot has not finished yet has
   * nothing to recover into, so a rejection then exits non-zero and the process
   * manager shows the app as errored instead of online and serving nothing.
   */
  protected fatalAsyncErrorReported = false;

  protected captureFatalAsyncErrors(command: CLICommand) {
    const onFatalAsyncError = (reason: unknown) => {
      // A rejection reason is not necessarily an Error (`Promise.reject("x")`),
      // and a crash handler must never itself throw.
      const error = reason instanceof Error ? reason : new Error(String(reason));

      // Set before printing, so the deferred success banner is suppressed even
      // if displaying the error yields.
      this.fatalAsyncErrorReported = true;

      const exits = shouldExitOnAsyncError(command, {
        isProduction: Application.isProduction,
        isBooted: Application.isBooted,
      });

      if (!exits) {
        displayRecoveredCommandError(command.name, error);
        return;
      }

      displayCommandError(command.name, error);
      exitAfterFlush(1);
    };

    process.on("unhandledRejection", onFatalAsyncError);
    process.on("uncaughtException", onFatalAsyncError);
  }

  /**
   * Load preloaders
   */
  protected async loadPreloaders(command: CLICommand) {
    const preloaders = command.commandPreload || {};

    if (preloaders.runtimeStrategy) {
      Application.setRuntimeStrategy(preloaders.runtimeStrategy);
    }

    // Override, not a default: a command that declares an environment gets it
    // regardless of what the shell exported. Then read it back — `process.env`
    // is process-global and anything may have written to it, so a value that
    // did not take must fail here, loudly, rather than surface later as a
    // production React bundle under `warlock dev`.
    if (preloaders.environment) {
      Application.setEnvironment(preloaders.environment);

      if (process.env.NODE_ENV !== preloaders.environment) {
        throw new Error(
          `Command "${command.name}" set NODE_ENV to "${preloaders.environment}", but it read back as ` +
            `"${process.env.NODE_ENV}". The environment did not take, and every decision made ` +
            `downstream of it — env file selection, bundler dep optimisation — would be wrong.`,
        );
      }
    }

    // Env BEFORE config, unconditionally, for every command.
    //
    // `warlock.config.ts` is a module whose body runs on import, and projects
    // legitimately call `env("BUILD_OUT", "dist")` in it. Loading config first
    // evaluated that body against an empty env store, so every such call
    // silently returned its default — under `build` and `start`, which never
    // loaded env at all, and under `dev` too, because config was loaded first
    // regardless. The ordering is load-bearing in the other direction as well:
    // `loadEnv()` reads `process.env.NODE_ENV` at call time to choose
    // `.env.<NODE_ENV>` over `.env`, so it must follow `setEnvironment` above.
    await loadEnvironmentFiles();

    try {
      await warlockConfigManager.load();
    } catch (error) {
      if (!preloaders.optionalWarlockConfig) throw error;

      console.warn(
        `warlock.config.ts could not be loaded, continuing without it: ${(error as Error).message}`,
      );
    }

    if (preloaders.bootstrap || preloaders.prestart) {
      await filesOrchestrator.init();
    }

    // `preloaders.env` is gone: env is loaded above for every command, so the
    // branch that used to serve it could only re-parse the same files and
    // re-override `process.env` a second time.
    if (preloaders.bootstrap) {
      await bootstrap();

      if (await fileExistsAsync(appPath("bootstrap.ts"))) {
        await filesOrchestrator.load("src/app/bootstrap.ts");
      }
    }

    // Load configuration files
    if (preloaders.config) {
      await loadConfigFiles(preloaders.config);
    }

    if (preloaders.prestart) {
      if (await fileExistsAsync(appPath("prestart.ts"))) {
        await filesOrchestrator.load("src/app/prestart.ts");
      }
    }

    // Initialize connectors.
    // `connectors: true` only starts the early phase here — late-phase
    // connectors (http, socket) start after the command's action loads
    // app code. Explicit lists bypass phase splitting (caller knows
    // exactly which connectors they want).
    const startsConfigured = Boolean(preloaders.configuredConnectors);

    if (preloaders.connectors || startsConfigured) {
      // REGISTER before starting — the non-bundled counterpart of section 2.5
      // of the generated production entry, and the "dev preloader" path
      // `register-configured-connectors.ts` documents.
      //
      // Without this, `warlock.config.ts > connectors` drove the BUILD only:
      // `warlock build` read the array to drain each connector's contribution,
      // but under `warlock dev` nothing ever registered it, so an app had to
      // call `connectorsManager.register(...)` from its own `main.ts` to get a
      // connector running. Apps that did BOTH then registered the same
      // connector twice in production — once here from the baked config, once
      // from their own app code — and it booted twice, which surfaced as
      // `Route name "..." is already taken` while installing page routes.
      //
      // The array is omitted deliberately, so the function reads the config
      // loaded above; `expectedNames` is omitted too, because drift is a
      // build↔runtime relationship and dev has no build to drift from.
      //
      // The idempotency this function provides is against ITSELF — a second
      // call skips names the first registered. It does NOT protect against an
      // app calling `connectorsManager.register()` directly, which pushes
      // unconditionally, and which runs AFTER this point in both modes. So a
      // connector belongs in the config array or in app code, never both:
      // listing it in both is the duplicate this comment's route-name error
      // describes.
      registerConfiguredConnectors();

      // Fail fast on a busy port BEFORE the early-phase connectors (database,
      // cache, ...) connect. `http` itself is a LATE-phase connector, so its
      // own preflight is not reached until after those early connectors are
      // up and every app module has been imported — 7-13s of work discarded
      // before anyone learns the port was taken. This is the dev-preload
      // counterpart of the check the generated production entry runs at the
      // same point in its own boot sequence (`production-builder.ts`, step
      // 2.6) — a cheap bind-and-release probe, not a connector reorder.
      // Only when this boot will actually start http: a scoped list without
      // "http" (seed, migrate, …) never binds the port, so probing it would
      // collide with a running dev server on a port it never uses (f9ace89e).
      if (preloaders.connectors && shouldPreflightHttpPort(preloaders.connectors)) {
        await preflightConfiguredHttpPort();
      }

      if (preloaders.connectors === true) {
        await connectorsManager.startPhase(ConnectorLifecyclePhase.Early);
      } else {
        await connectorsManager.start(
          startsConfigured || preloaders.mainModules
            ? [...(preloaders.connectors || []), ...configuredEarlyConnectorNames()]
            : preloaders.connectors || [],
        );
      }
    }

    // After the connectors: a `main.ts` may use the queue, cache or database.
    if (preloaders.mainModules) {
      await filesOrchestrator.init();
      await filesOrchestrator.initializeAll();
      filesOrchestrator.specialFilesCollector.collect(filesOrchestrator.getFiles());
      await filesOrchestrator.moduleLoader.loadMainModules();
    }
  }
}

/**
 * Names of the Early-phase connectors the app lists in `warlock.config.ts >
 * connectors` (the queue, for example). A command that imports module `main.ts`
 * files starts these with its declared built-ins, since a `main.ts` may use
 * them. Late-phase ones (http, socket, web) stay off, as in every scoped list.
 */
function configuredEarlyConnectorNames(): string[] {
  const configured = new Set(
    (warlockConfigManager.get("connectors") ?? []).map((connector) => connector.name),
  );

  return connectorsManager
    .list()
    .filter(
      (connector) =>
        configured.has(connector.name) &&
        connector.lifecyclePhase === ConnectorLifecyclePhase.Early,
    )
    .map((connector) => connector.name);
}
