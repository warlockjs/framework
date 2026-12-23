---
name: write-cli-command
description: 'Author a custom `warlock <my-cmd>` command via the `command()` factory — name, description, action, options, preload, then register in `warlock.config.ts > cli.commands` or drop in `src/app/<module>/commands/`. Also covers built-in `warlock add` feature scaffolding, including the Web starter and `index.setup.ts`. Triggers: `command`, `CLICommand`, `CLICommandPreload`, `CLICommandOption`, `preload`, `preAction`, `persistent`, `colors`, `warlock add`, `warlock add bull-board`, `index.setup.ts`; "write a custom warlock command", "one-off maintenance task", "ship a CLI from a package", "framework built-in commands"; typical import `import { command } from "@warlock.js/core"`. Skip: framework dev/build/start — the `run-app` topic; warlock.config.ts wiring — the `configure-app` topic; competing libs `commander`, `yargs`, `oclif`.'
---

# Warlock — write a CLI command

A Warlock CLI command is a `CLICommand` instance produced by the `command()` factory. Three ways to surface it:

1. **Project commands** — drop a `<name>.command.ts` file under `src/app/<module>/commands/` with the `CLICommand` as the default export. Auto-discovered; `*.spec.*` and `*.test.*` files beside a command are skipped.
2. **Plugin commands** — exposed as a factory function (`registerXCommand()`) from a package, registered via `warlock.config.ts > cli.commands: [...]`.
3. **Framework commands** — `migrate`, `seed`, `dev`, `build`, `generate.*`, `storage.put`, `drop.tables`, etc. Built into core. You don't write these; you copy their shape.

## The shape

```ts title="src/app/users/commands/promote-admin.command.ts"
import { command } from "@warlock.js/core";

export default command({
  name: "users.promote",
  description: "Promote a user to admin by email",
  alias: "up",
  preload: {
    env: true,
    config: ["database"],
    connectors: ["database", "logger"],
  },
  options: [
    {
      text: "--email, -e",
      description: "User email address",
      required: true,
    },
  ],
  action: async ({ options }) => {
    // …business work using framework services
    console.log(`Promoting ${options.email}…`);
  },
});
```

Run it: `npx warlock users.promote --email=hasan@example.com` (or `npx warlock up -e hasan@example.com`).

## `CLICommandOptions` — the factory input

| Field         | Type                        | Required | Notes                                                                                            |
| ------------- | --------------------------- | -------- | ------------------------------------------------------------------------------------------------ |
| `name`        | `string`                    | yes      | Dot notation OK (`db.seed`, `jwt.generate`). May include positional placeholders (`name <arg>`). |
| `description` | `string`                    |          | Shown in `warlock --help` and `warlock <cmd> --help`.                                            |
| `alias`       | `string`                    |          | Short name (`m` for `migrate`).                                                                  |
| `action`      | `(data) => void \| Promise` | yes      | Runs after preloaders. `data` is `{ args, options }`.                                            |
| `preAction`   | `(data) => void \| Promise` |          | Runs **before** preloaders — banner, input validation.                                           |
| `preload`     | `CLICommandPreload`         |          | What to load before `action` runs. See below.                                                    |
| `persistent`  | `boolean`                   |          | `true` for long-running commands (dev server). Skips the auto-exit.                              |
| `options`     | `CLICommandOption[]`        |          | Flag definitions. See below.                                                                     |

## Options — flag shape

Each entry in the `options` array:

```ts
{
  text: "--fresh, -f",            // "--key", "-k", "--key, -k", or "-k, --key"
  description: "Drop tables first",
  type: "boolean",                // "string" (default) | "boolean" | "number"
  repeatable: false,              // true: every value of a repeated flag arrives in `data.repeated[name]`
  defaultValue: false,            // applied if flag missing
  required: false,                // 1 missing required → command refuses to run
}
```

The parser auto-extracts `name` (long form, camelCased) and `alias` (short form) from `text`. Inside `action`, read via `options.fresh` — kebab-case becomes camelCase (`--no-cache` → `options.noCache`).

`--help`/`-h` are reserved — the framework intercepts them to print per-command help.

## Preload — lazy-loaded subsystems

Commands run with a minimal world by default. Opt in to what you need so the command stays fast:

```ts
preload: {
  env: true,                              // load .env
  config: ["database", "log"],            // load these src/config/*.ts files (or `true` for all)
  bootstrap: true,                        // full bootstrap (env + app + prestart hooks)
  connectors: ["database", "cache"],      // start these connectors (or `true` for all early-phase)
  prestart: true,                         // run src/app/prestart.ts after config
  warlockConfig: true,                    // load warlock.config.ts
  configuredConnectors: true,            // also start the app's early-phase `warlock.config.ts > connectors` (e.g. queue), without importing module code
  mainModules: true,                      // after connectors, import every module's main.ts (what `seed` does); also starts the app's early-phase `warlock.config.ts > connectors` (e.g. queue)
  runtimeStrategy: "production",          // force-set
  environemnt: "production",              // force-set (note: original typo preserved)
}
```

`mainModules: true` imports only the `main.ts` files (no routes, events or locales), so registries a module fills there are populated and the connectors they use are running. Leave it off for commands that do not need app code: it scans `src/app`.

`configuredConnectors: true` is the lighter opt-in: it starts the app's early-phase `warlock.config.ts > connectors` (the queue, for example) alongside any `connectors` list, with no app code imported. Use it for a command whose action dispatches a queue job; without it, that dispatch fails with "@warlock.js/queue is not configured". `mainModules: true` implies it.

Connector names: `"logger"`, `"mailer"`, `"http"`, `"database"`, `"cache"`, `"storage"`, `"communicator"` (herald), `"socket"`. Pass `connectors: true` to start every `Early`-phase connector — `http` and `socket` are `Late` phase and stay off unless you list them explicitly.

`preload: { …, tolerant: true }` keeps a failed preload step (a config file that throws, a bootstrap that cannot finish) from ending the command: the error prints as a warning, reaches the action as `data.preloadError`, and later preload steps do not run. Use it only for a command with a fallback of its own (a cached answer); the default is exit code 1.

Picking the right preload matters: `migrate` only needs database + logger, but `seed` runs full `bootstrap: true` because seeds touch app models. Inspect `@warlock.js/core/src/cli/commands/*.ts` for canonical pairings.

## Inside `action` — `CommandActionData`

```ts
action: async ({ args, options }) => {
  // args: positional, e.g. `warlock storage.put ./uploads backups/` → args = ["./uploads", "backups/"]
  // options: flags, e.g. `--driver=r2 --concurrency=5` → { driver: "r2", concurrency: "5" }
};
```

For positional capture in `name`, declare slots: `name: "storage.put <localPath> [destination]"` — `<>` required, `[]` optional. Storage-put uses this exact pattern.

## Registering external-package commands

The convention is to export a **factory function** that returns a fresh `CLICommand`. Why a factory and not the instance directly? It defers any side-effects (like loading config) to when the command is actually wired into the CLI, and it keeps each project free to skip commands it doesn't want.

```ts title="@warlock.js/auth/src/commands/jwt-secret-generator-command.ts"
import { command } from "@warlock.js/core";
import { generateJWTSecret } from "../services/generate-jwt-secret";

export function registerJWTSecretGeneratorCommand() {
  return command({
    name: "jwt.generate",
    description: "Generate JWT Secret key in .env file",
    action: generateJWTSecret,
  });
}
```

Wire it in the project's `warlock.config.ts`:

```ts title="warlock.config.ts"
import { registerJWTSecretGeneratorCommand } from "@warlock.js/auth";
import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  cli: {
    commands: [registerJWTSecretGeneratorCommand()],
  },
});
```

A register function may return an array of commands. An entry of `cli.commands` is a `CLICommandEntry`: a command or an array of commands, and arrays are flattened.

### Explaining a package's error codes

`withExplainCodes(command, explainer)` attaches a `CodeExplainer` to a command. When that command is in `cli.commands`, `warlock explain <code>` asks the explainer for a code of two letters and four digits that is not a `WL` code (for example `GR2001`, upper-cased first), reading only `warlock.config.ts` and never booting the app. The explainer returns an `ExplainableCode` (`code`, `title`, `area`, `fix`, `skill`, `docs`) or `undefined` when the code is not the package's. `explainersOf(command)` lists the attached explainers and `explainRegisteredCode(entries, code)` asks them all; the first answer wins.

```ts
import { command, withExplainCodes } from "@warlock.js/core";

export function registerReportCommands() {
  return withExplainCodes(command({ name: "report", action: () => undefined }), (code) =>
    code === "RP1001"
      ? {
          code,
          title: "Report is empty",
          area: "report",
          fix: "Run the report with a wider date range.",
          skill: "reports",
          docs: "https://example.com/docs/RP1001",
        }
      : undefined,
  );
}
```

## Output and exit codes

By default, the framework prints `Executing <name>…`, runs your `action`, then prints `Done in <ms>ms` and `process.exit(0)`. Throwing exits with `1` and prints the error. If `persistent: true`, the framework keeps the process alive (no auto-exit on success; errors are logged but don't crash).

For colored output, the canonical helper is `colors` from `@mongez/copper` (re-exported from `@warlock.js/core`):

```ts
import { colors } from "@warlock.js/core";

console.log(colors.green("✓") + " user promoted");
```

## Built-in framework commands

The framework ships a fixed set of commands you call but don't author. Knowing their flags up front saves a `--help` round-trip.

> For `warlock dev` / `warlock build` / `warlock start` — see the `run-app` topic. Everything below covers the rest.

### Database + migrations

| Command                          | Flags / args                                                                                                                    | Preloads                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `warlock migrate`                | `--list` / `-l` (executed **and** pending), `--pending` (pending only, sets an exit code), `--fresh` / `-f` (drop tables first) | database, logger                           |
| `warlock seed`                   | `--name <pattern>` (run seeds matching the pattern)                                                                             | full bootstrap (env, configs, app modules) |
| `warlock create-database <name>` | bare positional `<name>`                                                                                                        | database                                   |
| `warlock drop.tables`            | `--force, -f` (skip confirmation prompt)                                                                                        | database, logger                           |
| `warlock db.indexes`             | builds DB indexes for every registered model                                                                                    | database                                   |

**Asking what will run next.** `warlock migrate --list` prints executed migrations and then the pending ones **in execution order**. Do not derive the pending set by differencing `--all` against `--list`: `--all` globs `src/app` only, while `--list` reads the migrations table, which also holds migrations that packages register through `database.migrations` (`@warlock.js/auth` contributes two). The difference under-counts pending, in the direction that says "safe to proceed".

`--list` is a report and always exits `0`. `--pending` is a gate, and its exit code is its whole API:

| Exit | Meaning                   |
| ---- | ------------------------- |
| `0`  | computed, nothing pending |
| `1`  | computed, N pending       |
| `2`  | **could not be computed** |

```bash
warlock migrate --pending && ./deploy.sh
```

`2` is separate from `1` on purpose — a script must be able to tell a backlog from an unknown, because one means _run them_ and the other means _stop_. When the migration files cannot be loaded, both commands print `Pending: unavailable — <reason>` beneath a complete executed listing rather than reporting `0`.

**If you are writing a command that reports on pending migrations:** register migrations first. `listPendingMigrations()` filters the runner's registry, so a caller that has not loaded anything gets `[]` — which reads as "nothing pending" and is not the same claim.

### Scaffolding

The `generate.*` family covers every module piece:

```
warlock generate.module <name>           (alias: gen.m)  — flags: --minimal, --force
warlock generate.controller <m>/<n>      (alias: gen.c)  — flags: --with-validation, --force
warlock generate.service <m>/<n>         (alias: gen.s)
warlock generate.model <m>/<n>           (alias: gen.md) — flags: --with-resource, --table <name>, --timestamps
warlock generate.repository <m>/<n>      (alias: gen.r)
warlock generate.resource <m>/<n>        (alias: gen.rs)
warlock generate.migration <model-path>  (alias: gen.mig)
warlock generate.typings
warlock generate                         (alias: g)      — interactive picker
```

`<m>/<n>` is `<module>/<name>` (e.g. `products/create-product`). See the `create-module` topic for the full scaffolding flow.

### Feature installation

`warlock add <features...>` installs framework-adjacent features through a curated registry — bundles npm dependencies + scaffold files + tsconfig patches + package.json scripts in one call. Featured names (from `add-command.action.ts`):

| Feature       | Installs                                                                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `react-email` | `react-email` + `@react-email/components` + `@react-email/render` + `@react-email/tailwind`; drops a `welcome-email.tsx` sample; patches `tsconfig.json`                                                                 |
| `web`         | Warlock Web + React stack; scaffolds the application page, localization, contact endpoint, and Web configuration                                                                                                         |
| `react`       | `react` + `react-dom` + types                                                                                                                                                                                            |
| `bull-board`  | `@bull-board/api` + `@bull-board/fastify`; writes a `dashboard` block to `src/config/queue.ts`. `requires: ["queue"]` — adds the `queue` feature first automatically when it's missing                                   |
| `grimoire`    | `@warlock.js/grimoire` (experimental); registers `registerGrimoireCommands()` in `cli.commands` (creates the `cli` block when missing), adds `.gitignore` lines, the devtools panel and `grimoireReporter()`; idempotent |
| `image`       | `sharp` (for the `Image` class)                                                                                                                                                                                          |
| `mail`        | `nodemailer` + types                                                                                                                                                                                                     |
| `ses`         | `@aws-sdk/client-sesv2`                                                                                                                                                                                                  |
| `mongodb`     | `mongodb` driver                                                                                                                                                                                                         |
| `postgres`    | `pg`                                                                                                                                                                                                                     |
| `mysql`       | `mysql2`                                                                                                                                                                                                                 |
| `redis`       | `redis`                                                                                                                                                                                                                  |
| `s3`          | `@aws-sdk/client-s3` + `@aws-sdk/lib-storage` + `@aws-sdk/s3-request-presigner`                                                                                                                                          |
| `scheduler`   | `@warlock.js/scheduler`                                                                                                                                                                                                  |
| `swagger`     | `@warlock.js/swagger`                                                                                                                                                                                                    |
| `postman`     | `@warlock.js/postman`                                                                                                                                                                                                    |
| `herald`      | `@warlock.js/herald` + `amqplib` + types; ejects `src/config/communicator.ts`                                                                                                                                            |
| `test`        | `vitest` + `@mongez/vite` + coverage; drops `test-setup.ts` / `vite.config.ts` (+ `test-global-setup.ts` in an app with `@warlock.js/web`)                                                                               |
| `process`     | `@warlock.js/process` pinned to installed Core; typed config, supervisor export, recovery/shutdown lifecycle and optional devtools process panel                                                                         |
| `devtools`    | `@warlock.js/devtools` as a dev dependency; `warlock dev` auto-loads its development dashboard at `/__warlock`                                                                                                           |

Run `warlock add --list` to see what's currently registered. Pass `--packageManager <yarn\|pnpm\|npm>` to override auto-detection (defaults to whichever lockfile is present).

`warlock add devtools` never adds anything to `warlock.config.ts`. The package
is loaded automatically by `warlock dev` when installed, and is omitted from a
production install with dev dependencies excluded.

`warlock add web` creates `root.tsx` + `root.setup.ts` and `index.page.tsx` +
`index.setup.ts`. Setup files own configuration and universal `register()`
logic; UI files own components. Warlock composes the pairs on the server and
projects browser-safe registration to the client, preserving the component
Fast Refresh boundary.

### AI input measurement

`warlock ai measure --model <id> [--tools <module>] [--system <file>] [--skills <dir>] [--json]` loads `@warlock.js/ai` lazily without app bootstrap. Model IDs default to OpenAI Responses or use `openai:`, `anthropic:`, `google:` prefixes and the corresponding installed adapter/environment API key. `--model-module <module>` accepts `model`, `default`, or `resolveModel(id)` for custom providers/prices. Tools modules export a `tools` or default array; paths resolve from cwd. The report breaks down messages, system, skills catalogue, and tools, labels native counts versus estimates, and includes uncached input USD only when priced. CLI reports include an explicit `.` user probe and do not preload skill bodies or add skill tools. JSON stdout contains one report. No CLI config registration is required.

### AI tool lint and agent traces

`warlock ai tools --tools <module> [--targets openai-strict,anthropic,google] [--warn-above <tokens>] [--fail] [--json]` lists each tool with its estimated tokens per call and the per-provider schema findings (optional fields sent as required, unsupported keywords, oversized descriptions); `--fail` exits 1 on an error-level finding. `warlock ai trace [runId] [--diff <otherRunId>] [--url <origin>] [--json]` reads the per-turn agent traces held by the running dev server's devtools (`/__warlock/api/ai/agent-runs`): without an id it lists runs, with one it prints the turns, tools offered, calls, refusals, retries, usage and cost; `--diff` compares two runs' prompt and tool definitions. Both live under the same built-in `ai <action> [runId]` command and need `@warlock.js/ai` 5.38.0 or newer.

### Misc

| Command                                         | Purpose                                                   |
| ----------------------------------------------- | --------------------------------------------------------- |
| `warlock storage.put <localPath> [destination]` | Upload a local file to the default storage disk           |
| `warlock jwt.generate`                          | Generate a JWT secret in `.env` (from `@warlock.js/auth`) |

## Common patterns

### Single-shot maintenance task

```ts title="src/app/orders/commands/recompute-totals.command.ts"
import { command } from "@warlock.js/core";
import { recomputeAllOrderTotals } from "../services/recompute-all-order-totals.service";

export default command({
  name: "orders.recompute",
  description: "Recompute totals for all orders",
  preload: {
    env: true,
    bootstrap: true,
    connectors: ["database", "logger"],
  },
  action: async () => {
    const count = await recomputeAllOrderTotals();
    console.log(`Recomputed ${count} orders`);
  },
});
```

### Stats report

```ts
export default command({
  name: "stats.report",
  description: "Print daily stats to stdout",
  preload: { env: true, config: ["database"], connectors: ["database"] },
  options: [
    { text: "--from, -f", description: "Start date (YYYY-MM-DD)" },
    { text: "--to, -t", description: "End date (YYYY-MM-DD)" },
  ],
  action: async ({ options }) => {
    const stats = await buildReport(options.from as string, options.to as string);
    console.table(stats);
  },
});
```

### Confirm-before-destroy

```ts
export default command({
  name: "users.purge",
  description: "Hard-delete soft-deleted users older than 90 days",
  options: [{ text: "--force, -f", description: "Skip confirmation", type: "boolean" }],
  preAction: async ({ options }) => {
    if (!options.force) {
      throw new Error("Refusing to run without --force");
    }
  },
  preload: { env: true, bootstrap: true, connectors: ["database", "logger"] },
  action: async () => {
    await purgeStaleSoftDeletedUsers();
  },
});
```

`preAction` runs _before_ preloaders — cheap way to bail out without spinning up the database.

## Gotchas

- **Default-export the `CLICommand`** for project commands. The loader does `await import(...)` and reads `.default`.
- **Don't put logic at module top level.** The file gets imported during the commands scan (`warlock --warm-cache`). Anything outside `action` runs at scan time, possibly before any config or env is loaded.
- **Required options block execution.** If `required: true` and the user omits the flag, the framework prints `Missing required options:` and exits `1` before `action` runs.
- **Connectors are not free.** `connectors: true` boots the database, cache, storage, etc. For a print-version-and-exit command, leave `preload` undefined.
- **`name` field with positional slots** (`name: "storage.put <localPath>"`) — the _registered_ name is still `storage.put` (the first whitespace-separated token), so look up + alias work normally. Slots are only documentation/help-output.
- **Aliases must be unique across plugin + framework + project.** The first registration wins; later collisions silently overwrite the map entry.

## See also

- The `run-app` topic — the operational commands (`dev` / `build` / `start`) with all flags and config knobs.
- The `configure-app` topic — wiring `defineConfig` and `warlock.config.ts`.
- The `warlock-conventions` topic — module layout, canonical imports.

## App-owned processes

`npx warlock add process` creates typed `src/config/process.ts` (owner, registry,
default limits), `src/app/processes/index.ts` (the `processes` supervisor export),
lifecycle hooks, and a read-only devtools list source. It imports lifecycle from
`src/app/main.ts`. Startup awaits `recover()` using `Application.onValidateBoot`;
graceful shutdown awaits `stopAll()` using `Application.onShutdown`. Recovery
failure aborts boot. Repeated installation preserves existing files.

Set a unique owner and registry per app instance, then import `processes` from
the generated module and await `processes.spawn({ kind: "worker", command,
args, labels })`. Consume output and await `handle.exited`. Use handle stops or
label filters; never stop processes by command or name. `spawnPty()` lazily
loads separately installed optional peer `node-pty`. The `warlock-js-process`
skill contains complete working examples.

## Add the shared design system

```bash
npx warlock add tailwind
npx warlock add design-system
```

`npx warlock add design-system --kit mantine` (or `warlock add mantine`) installs the
Mantine kit instead: no Tailwind needed, the same controls, hooks and props, and a
refusal before any change when the shadcn kit is installed (and the reverse).

`design-system` refuses before dependency installation when Tailwind is absent
from `package.json` or `src/web/app.css`. It adds pinned shadcn primitives and
Mongez controls to `src/web/design-system`, preserving existing source files.
Use `--no-install` to record dependencies only, or `--dry-run --json` to preview
files and dependencies without writing. For example, a generated control is
`import TextInput from "web/design-system/components/text-input";` with
`<TextInput id="profile-name" name="name" label="Name" />`.
See Web's `build-accessible-controls` topic for the complete control contract.

Built-in `npx warlock add notifications` preloads `config: ["app"]` so generated locale stubs respect `app.localeCodes`, without bootstrap hooks or connectors.
