---
title: "CLI commands"
description: Every built-in warlock command — dev, build, start, migrate, seed, add, update, generate.*, storage.put — what they do, what flags they take, and how to write your own.
sidebar:
  order: 1
  label: "CLI commands"
---

The `warlock` binary is the single entry point for everything you do at the terminal — dev server, production build, database operations, code generation, storage management. This page is the canonical reference for every shipped command, plus the recipe for adding your own.

Every command is a `CLICommand` instance produced by the `command()` factory. Built-ins, plugins from `@warlock.js/*` packages, and project-local commands all share the same shape. Knowing one is knowing all of them.

## Running commands

In a Warlock project, `warlock` is wired into `package.json` via `yarn`:

```bash
npx warlock dev
npx warlock migrate --fresh
npx warlock generate.module products
```

The progress lines show the command name and the arguments you passed, never the declared signature: `warlock grimoire build` prints `› Running grimoire build...` and `✔ grimoire build completed successfully`, even though the command is registered as `grimoire <action> [release]`.

Equivalent shortcuts your project may have configured:

```bash
npm start         # → npx warlock dev
npm run migrate       # → npx warlock migrate
npm run build         # → npx warlock build
```

Look at the project's `package.json > scripts` to see the local shortcuts. Under the hood everything routes through the same CLI runner.

`warlock --help` prints all commands. `warlock <command> --help` prints flags for one. The `--help` / `-h` flags are reserved — you can't bind them yourself.

---

## What changed in a release

[`warlock release-notes`](./release-notes.md) prints the release summaries shipped inside `@warlock.js/core`: the installed version by default, `--from <version>` for every release since one, with the breaking changes first. It also checks warlockjs.dev for newer releases (`--offline` skips that) and needs no booted app.

## Reporting issues

[`warlock issue`](./issue.md) prepares a framework bug report or feature request with installed versions and a safe static config summary, even when the app cannot boot. Search existing reports, review a minimal public repro, and ask the user before filing an agent-prepared draft.

## Development

### `dev`

Start the development server with hot module reload, type generation, and health checkers. [Background file health checks](./file-health-checks) run TypeScript and auto-detect configured Oxlint installations.

```bash
warlock dev
warlock dev --fresh                  # clear the manifest before starting
warlock dev --skip-typings           # skip background type generation
warlock dev --skip-health            # skip health checkers
```

The process that serves is not the one you started: `warlock dev` starts a supervisor that spawns the server. The server writes its own PID to `.warlock/dev.pid` and removes the file when it exits, so a script can stop it with `kill "$(cat .warlock/dev.pid)"`. A `SIGTERM` or `SIGHUP` sent to the supervisor is forwarded to the server, and `Ctrl+C` reaches both through the terminal.

`dev` runs on Node.js only. Started on Bun or Deno it exits `1` with an error that names the runtime and points at the production start commands instead — see [Supported runtimes](../digging-deeper/supported-runtimes.md).

| Flag                  | Type    | Description                                                                      |
| --------------------- | ------- | -------------------------------------------------------------------------------- |
| `--fresh, -f`         | boolean | Delete `.warlock/manifest.json` before starting (force full re-parse from disk). |
| `--skip-typings, -st` | boolean | Skip background type generation for this run.                                    |
| `--skip-health, -sh`  | boolean | Skip file health checkers for this run.                                          |

Persistent — the process stays alive until you Ctrl+C it. Boots the full app: env, all configs, every connector, then your modules. See [How it works](../architecture-concepts/how-it-works.md) for what's happening behind the scenes.

#### Keyboard shortcuts

Once the server is ready it listens for single keypresses — press `h` at any time to list the ones that are armed.

| Key      | Does                                                                                       |
| -------- | ------------------------------------------------------------------------------------------ |
| `r`      | Restart the server on a fresh process.                                                     |
| `c`      | Clear the console.                                                                         |
| `q`      | Graceful shutdown, exit `0` — the same path as `Ctrl+C`.                                   |
| `h`      | Print the shortcuts armed right now.                                                       |
| `u`      | Only while an update notice is showing — update every `@warlock.js/*` package and restart. |
| `Ctrl+C` | Graceful shutdown, unchanged.                                                              |

#### The supervisor

`warlock dev` runs as two processes: a thin **supervisor** that owns the terminal and loads nothing, and a **worker** that is the actual dev server.

```
shell
└─ warlock dev            ← supervisor
   └─ warlock dev         ← the server, replaced on every restart
```

A restart never re-launches the supervisor: the worker shuts down — freeing the http port — exits with a "restart me" code, and the supervisor spawns a replacement. The process tree stays exactly two deep however many restarts happen, and the supervisor mirrors the worker's exit code so `npm run dev` behaves normally.

`Ctrl+C` reaches the worker directly, so shutdown is unchanged. `SIGTERM` and `SIGHUP` are forwarded explicitly, since they don't propagate to the process group on Windows.

The supervisor also **recovers from crashes**. A worker that dies after running healthily for at least 5 seconds — out of memory, a native crash, a dead loader thread — is replaced automatically. One that dies sooner failed to _boot_ and has already printed why, so it is left alone rather than having its error buried under a reprint. More than 3 crashes in a minute and the supervisor stops instead of restarting behind your back.

#### Restart on config change

`warlock.config.ts` and `.env*` are read at boot, so they can't be hot-reloaded — reloading would leave your running services on stale values. When one changes, the dev server restarts itself:

```
14:22:07 warlock.config.ts changed — restarting to apply.
```

Set `devServer.restartOnConfigChange: false` to get a warning instead and restart by hand.

Reading one key at a time needs stdin in raw mode, which takes `Ctrl+C` away from the terminal driver. The dev server re-raises `SIGINT` itself, and always leaves raw mode on shutdown, so your shell is never left without line editing. Shortcuts are only armed on an interactive terminal — with piped stdin, in CI, or under a process supervisor, stdin is never touched.

#### The update notice

On start, `warlock dev` also checks npm for a newer `@warlock.js/core` release and prints a one-line notice when one is available:

```
  ⚡ A new version of Warlock.js is available  4.8.2 → 4.9.0
     Press u to update all @warlock.js packages and restart
     Changelog  https://warlockjs.dev/changelog/
```

Press **`u`** and the dev server does the whole upgrade for you: it rewrites every `@warlock.js/*` dependency to latest, runs your package manager install, then shuts down and relaunches itself on the new version. If the registry can't be reached, nothing changes and `u` stays available to retry; if the install fails, `package.json` keeps the new versions and you finish it by hand.

The shortcut needs an interactive terminal. Without one (CI, piped stdin, a process supervisor) the notice prints `Run npx warlock update` instead — see [`update`](#update).

The check itself is best-effort and non-blocking: it never delays or breaks startup, stays silent when npm is unreachable, and is automatically skipped in CI and non-interactive (non-TTY) shells. The answer is cached for 24 hours in `.warlock/update-check.json`, so a day of restarts costs one lookup — failed lookups are never cached, and the entry is dropped once an update is applied. Turn the whole thing off with `devServer.checkForUpdates: false` in `warlock.config.ts`.

#### Per-phase reload timings — new in 5.12

A hot reload runs in a fixed order: new requests wait, requests already running finish on the old code (up to 5 seconds), the old modules are disposed and the new ones imported, then the held requests continue on the new code. A request that waits more than 15 seconds for a reload gets `503` with `Retry-After: 2`. The `+N modules` count on the `hmr update` line is the number of importers re-imported for that file; importers that only `import type` from it are not counted, because the compiler erases those imports. Code that must wait for a reload can use `whenReloadSettled()` from `@warlock.js/core`.

Set `devServer.timings: true` in `warlock.config.ts` to print a one-line, per-phase breakdown next to the existing `hmr update` line on every hot reload:

```ts title="warlock.config.ts"
export default {
  devServer: {
    timings: true, // default false
  },
};
```

```
14:22:07   ⏱ watcher 4ms · debounce 20ms · graph 1ms · reimport 3ms · connectors 0ms
```

The five phases, in order: `watcher` (the gap between the raw fs notification and chokidar's stabilised event — its `awaitWriteFinish` window), this handler's own debounce wait, module-graph invalidation (version bumps), re-import of the changed modules, and connector restart/rebind. Opt-in and off by default — the marks themselves are cheap `performance.now()` calls, but the raw-fs-event bookkeeping behind the watcher-settle phase is skipped entirely unless this is on, so a disabled flag costs nothing beyond one boolean check per reload.

The debounce wait itself is adaptive as of 5.13: an isolated save resolves after a 12ms quiet window (down from a fixed 50ms), while a sustained burst of events — a formatter rewriting several files, a branch checkout — keeps extending that window up to a 60ms cap, so it still lands in one reload instead of several.

### `generate.typings`

Regenerate the TypeScript ambient types in `.warlock/typings/` from your config files.

```bash
warlock generate.typings
warlock generate.typings --files src/config/database.ts,src/config/storage.ts
```

| Flag          | Type   | Description                                                                           |
| ------------- | ------ | ------------------------------------------------------------------------------------- |
| `--files, -f` | string | Comma-separated list of files to generate typings for. Omit to regenerate everything. |

The command prints each stage to stderr (`scanning the project`, `writing typings`, `running connector typings`) with its duration, and a line every 15 seconds while a stage is still running, so a slow step on a large app is visible instead of looking like a hang. Set `WARLOCK_DEBUG_TYPINGS=1` to add the kinds of resources the process is waiting on (timers, child processes, sockets) to those lines. Route registration for the connectors' typings honours `WARLOCK_ROUTE_REGISTRATION_TIMEOUT_MS`. With `WARLOCK_DEBUG_TYPINGS=1` the route registration child's own output is also printed as it arrives, not only when it fails.

The dev server runs this automatically on every boot (unless `--skip-typings`). You'd run it manually after editing a config file in a fresh checkout or when the IDE's autocomplete is lying to you.

**New in 5.13.** `.warlock/typings/translations.d.ts` is generated alongside the config types: `warlock dev` scans your app's `groupedTranslations(group, dictionary)` calls and writes the flattened keys as an augmentation of `@warlock.js/web`'s `TranslationKeyRegistry`, so `useTrans()` in page components checks its key argument against your actual dictionary. See [Localization](../the-basics/localization.md#registering-translations).

**New in 5.27.** When a route handler declares `responseSchema`, the same run hands that route's response types to the web route-types generator, so its `ApiRouteRegistry` entry carries a `response` map. See [Declare response types](../the-basics/03-controllers.md#declare-response-types-with-responseschema).

### `generate.openapi`

Write an OpenAPI 3.1 document derived from the registered routes: paths, parameters, request bodies from Seal validation, responses from `handler.responseSchema`, `401`/`422`, and bearer/cookie security from `authMiddleware()`.

```bash
warlock generate.openapi
warlock generate.openapi --out docs/openapi.json --title "Shop API" --server https://api.shop.test
warlock generate.openapi --include-pages
```

| Flag              | Type    | Description                                                                        |
| ----------------- | ------- | ---------------------------------------------------------------------------------- |
| `--out, -o`       | string  | Output file, relative to the project root. Default `storage/openapi/openapi.json`. |
| `--title`         | string  | `info.title`. Default: the `name` in `package.json`.                               |
| `--server`        | string  | `servers[0].url`. Default: built from the `http` config.                           |
| `--include-pages` | boolean | Also document page (SSR) routes.                                                   |

Routes are read in the same isolated child process `warlock build` uses, so no connector starts. Per-route gaps are printed as warnings; the command fails only when the app cannot be loaded. What is documented, the security schemes, and the live API docs page in devtools are in the [`warlock generate.openapi` guide](./openapi.md).

### `generate.postman`

**New in 5.28.** Write a Postman Collection v2.1.0 converted from the same OpenAPI document (tag folders, example bodies, saved responses, `{{baseUrl}}`/`{{token}}` variables, bearer auth on guarded routes). It takes the same flags as `generate.openapi`; the default output is `storage/postman/collection.json`.

```bash
warlock generate.postman
warlock generate.postman --out docs/shop.postman.json --server https://api.shop.test
```

See [Use the file in a client](./openapi.md#use-the-file-in-a-client).

---

## Production

### `build`

Bundle the application for production. Reads `warlock.config.ts > build` for esbuild options.

```bash
warlock build
```

Build on Node.js. On Bun or Deno the command still runs, but prints a notice on stderr that only the Node build is verified.

No flags. Output lands in `dist/` (or wherever `warlock.config.ts > build.outDir` points). See [How it works](../architecture-concepts/how-it-works.md) for the bundler story.

The build is all-or-nothing: it writes into a hidden sibling temp directory and promotes it into `outdir` with a rename only on success. A successful build therefore leaves no stale files from a previous one, and a failed build leaves `outdir` untouched rather than half-written. The promoted directory carries a `.warlock-build.json` success marker that `start` checks. See [Deployment](../digging-deeper/deployment).

**New in 5.12 — esbuild native-binary preflight.** Before bundling, `warlock build` runs one trivial esbuild call to confirm esbuild's platform-specific native binary (e.g. `@esbuild/win32-x64`) is actually linked. A healthy install is a no-op — the check adds no measurable delay. When pnpm's build-script approval gate blocked esbuild's postinstall script (so the binary never got linked), the build now fails immediately with a message naming the cause and the fix, instead of esbuild's own opaque "could not be found" error:

```
esbuild's native binary is not installed for this platform, so `warlock build` cannot bundle.

This usually happens when pnpm's build-script approval gate blocked esbuild's postinstall
script, so the platform binary was never linked. Fix it with:

  pnpm approve-builds

then reinstall, or reinstall dependencies with build scripts enabled if esbuild was excluded
on purpose.
```

Any other esbuild failure (a real syntax error, a genuine platform mismatch) is rethrown unchanged — the preflight only owns this one known failure mode. It only runs on the production build path; `warlock dev` is unaffected.

### `start`

Start the production server from the build output.

```bash
warlock start
```

Persistent. Reads `warlock.config.ts` to resolve the entry path and source-map flag, then `spawn`s the runtime the CLI is running on (`process.execPath` — normally `node`) with the right arguments. Run the CLI with Bun (`bun node_modules/@warlock.js/core/bin/warlock.js start`) or Deno (`deno run -A node_modules/@warlock.js/core/bin/warlock.js start`) to serve the build there; see [Supported runtimes](../digging-deeper/supported-runtimes.md). Forwards `SIGTERM` / `SIGINT` to the child cleanly — Ctrl+C does what you expect.

It refuses an output directory that no successful `warlock build` produced — missing, unreadable or non-success `.warlock-build.json` — naming that as the reason and exiting `1` before spawning anything:

```
✖ "dist" was not produced by a successful `warlock build` run (no build-success marker found). Run `warlock build` before `warlock start`.
```

The child's own stdout and stderr are forwarded verbatim, so a boot failure shows the application's real error; the summary underneath says whether a cause actually reached the terminal rather than always claiming one was printed. A port collision is preflighted and named — `EADDRINUSE: Port 3000 is already in use on 127.0.0.1. …`.

The started banner goes to stdout **only after the running app reports a completed boot**; progress goes to stderr. A boot that fails prints to both streams and exits non-zero, even if the child process exited `0` — so `warlock start | grep -q "production server started"` is a sound health gate. See [Deployment](../digging-deeper/deployment) for the readiness contract.

Build first, then start:

```bash
warlock build && warlock start
```

---

## Database

### `migrate`

Run database migrations. Without flags, runs all pending migrations.

```bash
warlock migrate
warlock migrate --fresh                  # drop all tables, run from scratch (also clears the seed log)
warlock migrate --fresh --prune-missing  # ...and delete records of migration files that were removed
warlock migrate --rollback               # roll everything back
warlock migrate --list                   # migration state: executed, then what's next
warlock migrate --pending                # only what will run next, in execution order
warlock migrate --all                    # show all migration files in the app
warlock migrate --sql --pending-only     # export pending migrations as SQL files
warlock migrate --sql --compact          # ...minus comments and blank lines
warlock migrate --path src/app/orders/models/order/migrations
```

| Flag              | Type    | Description                                                                                                                        |
| ----------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `--fresh, -f`     | boolean | Drop all tables and re-run migrations from scratch.                                                                                |
| `--rollback, -r`  | boolean | Roll back migrations, dropping all tables.                                                                                         |
| `--yes, -y`       | boolean | With `--fresh` or `--rollback`: confirm without asking. See below.                                                                 |
| `--force`         | boolean | Same as `--yes`.                                                                                                                   |
| `--prune-missing` | boolean | With `--fresh` or `--rollback`: delete the records of executed migrations whose file no longer exists, instead of failing on them. |
| `--path, -p`      | string  | Path to a specific migration file or folder. Defaults to running all.                                                              |
| `--timeout, -t`   | number  | Abort a migration that runs longer than this many seconds (off by default).                                                        |
| `--list, -l`      | boolean | Migration state: executed migrations, then what will run next.                                                                     |
| `--pending`       | boolean | Only what will run next, in execution order. Sets an exit code — see below.                                                        |
| `--all, -a`       | boolean | List _every_ migration file in the app, executed or not.                                                                           |
| `--sql, -s`       | boolean | Export migrations as SQL files, in migration order, instead of executing them.                                                     |
| `--pending-only`  | boolean | With `--sql`, export only pending migrations. Otherwise exports all.                                                               |
| `--compact, -c`   | boolean | With `--sql`, strips generated comments and blank lines.                                                                           |

The minimal preload — only `database` and `logger` connectors — keeps migrations fast.

`--fresh` and `--rollback` print a summary of what they will remove (collections or tables dropped, fields or columns unset, with document or row counts) before they run. In development they proceed after the summary. In any other environment they ask for confirmation; pass `--yes` or `--force` in scripts. With no terminal and neither flag they refuse and exit with code 1. On MongoDB, a plain `dropColumn()` inside a migration's `down()` is skipped rather than unsetting the field on every document: see [Rolling back on SQL versus MongoDB](../../cascade/the-basics/migrations.md#rolling-back-on-sql-versus-mongodb).

#### Failures, timeouts and shutdown

`warlock migrate` releases the migration lock and closes every database connection (ending the sessions it opened, which also aborts any open transaction) before the process exits, whether the run succeeded, failed or was interrupted with `Ctrl+C` / `SIGTERM` (exit code 130 / 143).

By default a migration is never aborted for taking long, since stopping a legitimate index build on a large collection would leave it half-applied. While one runs long, the command prints `still running "<name>", step N of M, <n>s elapsed` at 30 s and then every 60 s. To abort instead, pass `--timeout <seconds>` (or set `WARLOCK_MIGRATION_TIMEOUT_MS`, in milliseconds): a migration that exceeds it fails with `Migration "<name>" (up) did not finish within <n>s` and the command exits 1. Connecting to MongoDB is always bounded (30 s server selection), so an unreachable server or a replica set without a primary ends in an error instead of silence.

A failed migration is named in the error. A ledger row is written only after all of a migration's steps applied, so a failed or timed-out migration stays pending. On MongoDB, steps cannot be rolled back, so the message also says how many steps were applied before the failure. Run `warlock migrate` again to continue (index creation is idempotent), or `warlock migrate --rollback` to start over.

#### Checking what will run next

Before applying a schema change to a database other people are using, the question is _what is about to run_ — not what already has.

```bash
warlock migrate --list
```

```
Total Executed Migrations: 22

  ✔ accessToken
    Executed: 03-08-2026 11:04:19 PM
  …

Total Pending Migrations: 1

  1. 08-10-2026_create_media
```

The pending block is printed **in execution order**, so it reads as a dry run rather than a set.

:::caution[Don't derive the pending set by hand]
Differencing `--all` against `--list` gives the wrong answer, and it errs towards _"safe to proceed"_.

`--all` lists files under `src/app`. `--list` reads the migrations table, which **also** contains migrations registered by packages through `database.migrations` — `@warlock.js/auth` contributes two. The two outputs are drawn from different populations, so the difference under-counts what is pending. Use `--list` or `--pending`; neither has that problem.
:::

#### Gating a deploy on `--pending`

`--list` is a report and always exits `0`. `--pending` is a gate:

| Exit code | Meaning                                          |
| --------- | ------------------------------------------------ |
| `0`       | Computed, and **nothing** is pending.            |
| `1`       | Computed, and at least one migration is pending. |
| `2`       | **Could not be computed.**                       |

```bash
warlock migrate --pending && ./deploy.sh   # deploys only when nothing is outstanding
```

`2` exists because "three migrations are waiting" and "I could not work out what is waiting" need opposite responses — run them, versus stop and look. A single non-zero code would make them indistinguishable to a script.

Computing the pending set means loading your migration files, and a file missing its default export throws. When that happens the executed listing is still printed in full, followed by an explicit line:

```
Pending: unavailable — src/app/media/migrations/broken.ts must have a default export
  The executed list above is still accurate.
```

It never reports `0` pending in that case. An empty pending list means _nothing is pending_, and nothing else.

### `seed`

Run database seeds.

```bash
warlock seed
warlock seed --fresh             # drop all rows first
warlock seed --list              # show the order without running
warlock seed --transaction       # run inside a transaction (default: true)
```

| Flag                | Type    | Default | Description                                     |
| ------------------- | ------- | ------- | ----------------------------------------------- |
| `--fresh, -f`       | boolean |         | Drop all rows from all tables before seeding.   |
| `--list, -l`        | boolean |         | Print the seed execution order without running. |
| `--transaction, -t` | boolean | `true`  | Run all seeds inside a single transaction.      |

Full `bootstrap: true` — seeds touch app models, so the whole app initializes. Every module's `main.ts` is imported too, after the connectors (including the early-phase connectors listed in `warlock.config.ts > connectors`, such as the queue), so registries filled there are populated and a seed can import a `main.ts` safely. When every seeder is skipped as already executed, the run prints a warning. Slower than `migrate`; that's the price for being able to use model classes in your seed files.

Authoring seed files — the `seeder()` factory, the `{ track, now, batchSize }` run context, `dependsOn` ordering, and undoing a seed — is covered in the [Seeding guide](../digging-deeper/seeding.md).

### `create-database <name>`

Create a new database on the configured connection.

```bash
warlock create-database my_app
warlock create-database my_app --connection secondary
warlock cdb my_app                          # alias
```

| Positional | Description                            |
| ---------- | -------------------------------------- |
| `<name>`   | The database name to create. Required. |

| Flag               | Default     | Description                                                      |
| ------------------ | ----------- | ---------------------------------------------------------------- |
| `--connection, -c` | `"default"` | Database connection name as defined in `src/config/database.ts`. |

The connector layer takes care of MongoDB vs Postgres — your config decides; the command runs against whichever you've wired.

### `drop.tables`

Drop every table in the database. Yes, every one. Use carefully.

```bash
warlock drop.tables
warlock drop.tables --force            # skip confirmation
```

| Flag          | Description                   |
| ------------- | ----------------------------- |
| `--force, -f` | Skip the confirmation prompt. |

Without `--force`, the command prompts before deleting anything. Pairs naturally with `migrate --fresh` if you want a complete reset.

---

## Installation and packages

### `add <features...>`

Install one or more Warlock feature packages and run their setup.

```bash
warlock add auth
warlock add auth mail storage
warlock add --list                           # see what's available
warlock add auth --package-manager yarn
warlock add auth --no-install                # record deps, run setup, skip the install
warlock add test --dry-run --json            # preview files and dependencies as JSON
```

| Positional      | Description                                                |
| --------------- | ---------------------------------------------------------- |
| `<features...>` | One or more feature names. Required unless using `--list`. |

`warlock add` runs even when `warlock.config.ts` cannot be loaded, for example because it imports a package that is not installed yet. It prints a warning and continues, so `warlock add web` can install the package the config is waiting for.

When `package.json` has an `agentKit.pick` allowlist (every app created by `create-warlock` has one), `warlock add` adds the `@warlock.js/*` and `@mongez/*` packages it installs to it, so `agent-kit sync` copies their skills too. A project without the allowlist is left unchanged. The `mail` feature installs `nodemailer` `^10.1.4` and `image` installs `sharp` `^0.35.5`.

| Flag                | Description                                                                                                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--package-manager` | Package manager to use (auto-detected if omitted).                                                                                                                                                                                                      |
| `--list, -l`        | List every available feature.                                                                                                                                                                                                                           |
| `--no-install`      | Record the dependencies in `package.json` and run the setup (eject configs, add scripts, run setup hooks) without invoking the package manager install. Pass it last, after the feature list. Used by scaffolders that run a single install afterwards. |
| `--dry-run`         | Install nothing and write nothing; list the files that would be written and the ones that would be skipped because they exist.                                                                                                                          |
| `--json`            | Print one JSON report on stdout (files written, files skipped, dependencies, scripts); everything else goes to stderr. See [Generators](./generators.md#--dry-run-and---json-on-every-generator).                                                       |

The command installs the npm package(s), runs their post-install hooks (configuration files, migrations, etc.), and updates your `warlock.config.ts` where needed.

#### Passwordless login features

`auth-google` and `auth-passkeys` each `requires: ["auth"]` and install a login method's optional peer on top of `@warlock.js/auth`:

| Feature         | Installs                 | Adds                                                                                               |
| --------------- | ------------------------ | -------------------------------------------------------------------------------------------------- |
| `auth-google`   | `jose`                   | Google OAuth login (`startProviderLogin`, `completeProviderLogin`).                                |
| `auth-passkeys` | `@simplewebauthn/server` | WebAuthn passkey registration/login. Add `@simplewebauthn/browser` to your client bundle yourself. |

```bash
warlock add auth-google
warlock add auth-passkeys
```

See [Login with Google, passkeys, or a phone code](/v/latest/auth/guides/login-with-providers/).

#### Web feature

`npx warlock add process` adds `@warlock.js/process` at the exact installed
family version and creates `src/config/process.ts` (`SupervisorOptions`: owner,
registry path, default limits) plus `src/app/processes/`. It imports lifecycle
wiring from `src/app/main.ts`: `recover()` runs in a startup validator and
`stopAll()` runs on graceful shutdown. With devtools installed, the generated
registration supplies its read-only Processes panel. Repeating the command
preserves app-owned files and adds no duplicate import. The output explains how
to set per-instance ownership and use `processes.spawn()`; terminals require
optional peer `node-pty`. See [process supervision](/v/latest/process/).

`warlock add grimoire` installs `@warlock.js/grimoire` (experimental), registers `registerGrimoireCommands()` in `cli.commands` of `warlock.config.ts` (creating the `cli` block when there is none), adds the generated files to `.gitignore`, adds the Grimoire tab to `src/config/devtools.ts`, and adds `grimoireReporter()` to an existing `vite.config.ts`. A second run changes nothing. See [Grimoire](/v/latest/grimoire/).

`warlock add web` creates `root.tsx` + `root.setup.ts` and `index.page.tsx` +
`index.setup.ts`. Setup files own configuration and universal `register()`
logic; UI files own components. Warlock composes the pairs on the server and
projects browser-safe registration to the client, preserving the component
Fast Refresh boundary.

#### AI features

The AI toolkit is split across a core package, provider packages, and capability satellites — each a separate `add` feature:

| Feature        | Installs                   | Notes                                                                                                                   |
| -------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `ai`           | `@warlock.js/ai`           | Core toolkit (agents, tools, workflows). **Ejects `src/config/ai.ts`** — see below. Required by every other AI feature. |
| `ai-openai`    | `@warlock.js/ai-openai`    | OpenAI provider.                                                                                                        |
| `ai-google`    | `@warlock.js/ai-google`    | Google (Gemini) provider.                                                                                               |
| `ai-anthropic` | `@warlock.js/ai-anthropic` | Anthropic (Claude) provider.                                                                                            |
| `ai-bedrock`   | `@warlock.js/ai-bedrock`   | AWS Bedrock provider.                                                                                                   |
| `ai-ollama`    | `@warlock.js/ai-ollama`    | Ollama provider.                                                                                                        |
| `ai-tools`     | `@warlock.js/ai-tools`     | Ready-made agent tools + MCP client/server (`ai.tools.*`, `ai.mcp`).                                                    |
| `ai-panoptic`  | `@warlock.js/ai-panoptic`  | Observability — collector, exporters, local dashboard, via `ai.config({ panoptic })`.                                   |
| `ai-workspace` | `@warlock.js/ai-workspace` | Policy-jailed filesystem + shell workspace (`ai.workspace`).                                                            |

Every AI feature `requires: ["ai"]`, so adding any one pulls in the core package automatically:

```bash
warlock add ai                          # core only — ejects src/config/ai.ts
warlock add ai-openai ai-tools          # core + OpenAI provider + tools (one install)
```

**`warlock add ai` ejects `src/config/ai.ts`.** The ejected file exports a declarative `Partial<AIConfig>` (default cache store, panoptic options) — the [`ai` connector](../architecture-concepts/connectors.md#the-built-in-catalog) applies it on boot via `ai.config(...)`, so core never hard-depends on `@warlock.js/ai`. The top of the file carries an auto-managed marker block:

```ts title="src/config/ai.ts"
import type { AIConfig } from "@warlock.js/ai";

// >>> warlock:ai-packages (auto-managed) >>>
// <<< warlock:ai-packages <<<

const ai: Partial<AIConfig> = {
  // defaultStore, panoptic, …
};

export default ai;
```

The satellite features (`ai-tools`, `ai-panoptic`, `ai-workspace`) link their **side-effect import** into that block when installed — for example `warlock add ai-workspace` inserts `import "@warlock.js/ai-workspace";` after the marker. Keeping those imports at the top of `config/ai.ts` guarantees each satellite has registered its surface on the `ai` object (`ai.tools`, `ai.workspace`, panoptic's wiring) **before** the `ai` connector runs `ai.config(...)`. The insert is idempotent — re-running `add` for an already-linked satellite is a no-op.

These same features are offered in the AI step of [`create-warlock`](https://www.npmjs.com/package/@warlock.js/create-warlock) when scaffolding a new app.

#### Shared design system

```bash
npx warlock add tailwind
npx warlock add design-system
```

`design-system` adds fourteen accessible Mongez React Form controls and shadcn
primitives with pinned dependencies. It requires Tailwind declared in the app
manifest and imported by `src/web/app.css`; refusal happens before dependency
installation or file changes. Existing source files are preserved. Use
`npx warlock add design-system --no-install` to record dependencies without
installing, or `npx warlock add design-system --dry-run --json` to preview.

Components are default exports under `src/web/design-system/components/`, with
hooks and props in adjacent folders. For example:
`import TextInput from "web/design-system/components/text-input";` and
`<TextInput id="profile-name" name="name" label="Name" />`. Forms use `Form`
from `@mongez/react-form` directly. See
[Shared form controls](/v/latest/web/getting-started/tailwind-and-shadcn/#shared-form-controls)
for all component names, props and accessibility/value contracts.

##### Choosing a UI kit

```bash
npx warlock add design-system --kit mantine   # Mantine kit, no Tailwind needed
npx warlock add mantine                        # the same install, by feature name
```

`--kit` takes `shadcn` (the default, described above) or `mantine`. The Mantine kit
installs Mantine with its PostCSS preset, mounts the provider in `src/web/root.tsx`
and copies the same fourteen controls, hooks and props types plus `notify`,
`confirm` and `PaginatedTable`. The two kits exclude each other: asking for one while
the other is installed (found by files or dependencies) fails before anything is
written, with the steps to switch. See [Mantine](/v/latest/web/getting-started/mantine/).

### `update`

Update every `@warlock.js/*` package in your project to its latest published version, then reinstall.

```bash
warlock update                  # bump all @warlock.js/* deps to latest, then install
warlock update --no-install     # rewrite package.json only; install yourself later
warlock update --dry-run        # show what would change; touch nothing
warlock update --check          # same, but exit 1 when behind — a CI gate
warlock update --no-skills      # update packages and leave root skills alone
warlock update --skills-only    # use installed templates without a registry request
warlock update --skills-only --diff  # show differences without writing
```

| Flag            | Type    | Description                                                                          |
| --------------- | ------- | ------------------------------------------------------------------------------------ |
| `--no-install`  | boolean | Rewrite the versions in `package.json` without running the package manager install.  |
| `--dry-run`     | boolean | Report which packages would be updated without writing `package.json` or installing. |
| `--check`       | boolean | Like `--dry-run`, but exits `1` when any package is behind.                          |
| `--no-skills`   | boolean | Skip the root project skill refresh.                                                 |
| `--skills-only` | boolean | Compare existing project skills with the installed core and update known originals.  |
| `--diff`        | boolean | With `--skills-only`, show a read-only diff including local edits.                   |

`--check` exits `0` when all packages are current, `1` when at least one is behind and `2` when a registry lookup fails. Both `--check` and `--dry-run` leave files untouched.

**Project skills.** After a successful install or when packages are already current,
`warlock update` checks each existing `skills/<name>/SKILL.md` at the app root.
It replaces a file only when its SHA-256 matches an earlier Create Warlock
template for that skill, ignoring CRLF versus LF. It leaves local edits, unknown
versions, unrelated skills and `AGENTS.md` alone. Deleted and optional skills
stay absent. Linked paths are skipped with a warning.

`--no-install` skips the refresh. After installing manually or upgrading from a CLI
that predates this feature, run `warlock update --skills-only` once. Use
`--skills-only --diff` to inspect local changes privately before merging them.
`--skills-only --check` is read-only and exits 1 for pending stock updates.
Custom files alone do not fail this check. Package previews cannot inspect future
templates until the new core is installed.

When the app declares agent-kit and allows local copies, Warlock runs
`agent-kit sync --skills-only` after changes. It preserves `agentKit.pick` and
`agentKit.omit`. A package-only allowlist can exclude local copies. Agents can
still read the updated files directly from the project root. Check older
`AGENTS.md` files for local instructions that conflict with an updated skill.

Scans `dependencies` and `devDependencies` for `@warlock.js/*` packages, looks up each one's latest version on npm, and rewrites the matching specs — **preserving each range operator** (`^`, `~`, or an exact pin). Non-semver specs (`workspace:*`, `*`, git/file URLs) are left untouched, and packages already at or ahead of latest are skipped. It then runs your project's install — `bun` / `npm` / `yarn` / `pnpm`, auto-detected from the lockfile — to reconcile `node_modules`.

The package manager is chosen in this order, and the command always prints which one it picked and why:

1. the `packageManager` field of `package.json`;
2. the manager that installed `node_modules`, from the marker it leaves there: npm's `node_modules/.package-lock.json`, pnpm's `node_modules/.pnpm` or `.modules.yaml`, yarn's `.yarn-state.yml` or `.yarn-integrity`, Bun's `.bun`;
3. the nearest directory with a lockfile. When it holds several, the one that lists every dependency of `package.json` wins; if more than one does, `bun.lock` wins (Bun also writes a `yarn.lock`), otherwise the most recently modified one, because it is the one the project installs with;
4. a `pnpm-workspace.yaml`, only when there is no lockfile at all;
5. the package manager that started the CLI, then npm.

A stale `pnpm-workspace.yaml` and `pnpm-lock.yaml` left behind after a project moved to another manager therefore never win over the install the project actually uses. Set `packageManager` in `package.json` to choose explicitly. [`add`](#add) and [`upgrade`](./upgrade.md) share the same detection.

With npm, `warlock update` removes the `@warlock.js/*`, `vite`, `vitest`, `@vitest/*` and `@vitejs/*` entries from `package-lock.json` first, so a single `npm install` resolves them together. The family's packages name each other as peers, which npm cannot step one entry at a time. **Use npm 11.6.2 or newer**: npm 10.9 (bundled with Node 22.15) can fail with `ERESOLVE` or an internal error on this step. The command refuses an npm older than that before it changes anything, names the version it found, and exits non-zero; `npx npm@11 install` runs the install with a newer one, or run `warlock update --no-install` and install with your own npm.

Because the whole `@warlock.js/*` family is versioned in lockstep, this keeps every framework package on the same release. The [`dev`](#dev) server surfaces a notice when a newer version is published — and lets you apply it with a single `u` keypress — so you rarely need to run this by hand.

Offline runs are honest about it: if none of the registry lookups answer, the command reports that npm was unreachable and changes nothing, rather than claiming everything is up to date. If the install fails after the versions were rewritten, the command puts `package.json` (and `package-lock.json`, when it pruned it) back exactly as it was, prints how to apply the new versions anyway (`warlock update --no-install`, then your install), and exits non-zero.

### `upgrade`

Apply the code changes a release's breaking changes need, and list what needs a
decision, with `file:line`. A `@warlock.js/*` dependency already newer than `--to` is never moved down; it is listed in the review list. See [`warlock upgrade`](./upgrade.md).

```bash
warlock upgrade --from 5.30 --to 5.31.0 --dry-run   # diff + review list, nothing written
warlock upgrade --from 5.30 --to 5.31.0             # apply
warlock upgrade --from 5.30 --to 5.31.0 --json      # machine-readable result
```

Pass `--from`: the command ships with the new release, so once that is
installed the detected `@warlock.js/core` is already the target.

`update` moves to the latest versions; `upgrade --to` moves to a chosen release
and edits the code for it.

---

## Storage

### `storage.put <localPath> [destination]`

Upload a local file or directory to any configured storage driver.

```bash
warlock storage.put ./public/logo.png assets/logo.png
warlock storage.put ./uploads --driver r2                       # whole directory
warlock storage.put ./uploads backups/2026 --driver r2 -c 10    # under a prefix
warlock sput ./public/logo.png assets/logo.png                  # alias
```

| Positional      | Description                                                                    |
| --------------- | ------------------------------------------------------------------------------ |
| `<localPath>`   | The local file or directory to upload. Required.                               |
| `[destination]` | Destination path/prefix. Optional — defaults to the file's basename for files. |

| Flag                | Type   | Default            | Description                                                |
| ------------------- | ------ | ------------------ | ---------------------------------------------------------- |
| `--driver, -d`      | string | configured default | Storage driver name as defined in `src/config/storage.ts`. |
| `--concurrency, -c` | number | `5`                | Number of concurrent uploads when uploading a directory.   |

Auto-detects file vs. directory. Files are streamed (no full-buffer-in-memory), so you can upload large assets without blowing the heap. Built for the "migrate from local storage to S3/R2" workflow.

---

## Releasing

### `release`

```bash
warlock release candidate | gate | migrations --prove | stage | activate | verify | rollback | list | status | prune --keep <n>
```

Freeze a clean commit, run the gate, prove the migrations, stage the build, switch to it with one atomic symlink and verify the health URL, with a manifest and a log per release. Warlock only runs the restart command you configure. The full guide is [Deploying with `warlock release`](./release.md).

---

## Diagnostics

### `doctor`

Run a set of read-only health checks (routes, config, connectors, optional peers, health endpoints, release hygiene) and print a pass/warn/fail report. Exits non-zero when any check fails.

```bash
warlock doctor
```

`--json` prints the report as JSON with a stable [error code](./error-codes.md) on every finding; `--fix` converts legacy `utils/locales.ts` files. Bootstraps app code so routes and connectors are registered for introspection, but starts no connectors — it never opens a database/cache/socket connection. The full check list, statuses, exit-code semantics, and CI usage are in the [`warlock doctor` guide](./doctor.md).

### `routes`

List the registered HTTP routes (since 5.21 including the app's own routes) as a verb-colored table — method, path, name, controller action, middleware count, and source file. Read-only and connector-free, like `doctor`.

```bash
warlock routes                 # the table
warlock routes --method GET    # filter by verb
warlock routes --path /users   # filter by path substring
warlock routes --name users    # filter by route-name substring
warlock routes --json          # machine-readable rows (pipe to jq / CI)
```

Bootstraps app code so route modules register, but starts no connectors. Because the route-module loader is fail-loud, a route file that throws on import surfaces here instead of being silently dropped. Full output, filters, and JSON shape are in the [`warlock routes` guide](./routes.md).

### `routes:diff`

Bootstrap the current app diagnostically (without starting connectors) and
compare its page routes against the page-route manifest the last successful
`warlock build` wrote. Exits non-zero on drift — a CI gate
against shipping a page renamed or route-changed in dev without a rebuild.

```bash
warlock routes:diff
```

Requires a prior `warlock build`. See the [`routes:diff` section](./routes.md#warlock-routesdiff) for the output shape and comparison rules.

### `inspect`

**New in 5.31.** Print the app's facts from its booted registries — routes (middleware, guard, rate limit, logging, request and response JSON Schemas), models, resources, config keys and types, event listeners, pages, queue jobs, scheduled tasks and installed `@warlock.js/*` versions. Boots like `doctor`: no connection, no port.

```bash
warlock inspect                              # summary
warlock inspect --json                       # the versioned report (schemaVersion 1)
warlock inspect --json --section routes,models
```

The report shape, its JSON Schema and its stability rules are in the [`warlock inspect` guide](./inspect.md).

### `check`

**New in 5.31.** Typecheck, lint, run the affected tests and check conventions in one command; one problem per line (or one JSON object per problem with `--json`), each with a stable error code and a fix hint. Exits `1` for problems in your code and `2` for problems with this machine (missing Redis/database, busy port, Node version, missing tool).

```bash
warlock check
warlock check --changed --json
warlock check --base main --skip tests
```

See the [`warlock check` guide](./check.md) for the steps, the JSON shape and the exit-code table.

### `typecheck`

**New in 5.31.** Incremental TypeScript check through the compiler API (state in `.warlock/cache/typecheck.tsbuildinfo`); `--changed` limits it to the changed files and the files importing them. Same problem shape and exit codes as `check`.

```bash
warlock typecheck
warlock typecheck --changed --json
```

### `explain`

**New in 5.31.** Print what a stable error code means, what to do, the skill that covers it and its docs link; without a code, list every code.

```bash
warlock explain WL8004
warlock explain WL8004 --json
warlock explain
```

Every code is on the [Error codes](./error-codes.md) page.

A package can explain its own codes. When the package's commands are listed in `cli.commands`, `warlock explain GR2001` (a code of `@warlock.js/grimoire`) prints the package's answer: area, fix, skill and docs link. It reads only `warlock.config.ts` and never boots the app. A code that no registered package explains exits with an error that says to register the package's commands.

---

## Generators

The whole `generate.*` family lives in [Generators](./generators.md) — that page covers what each one produces, naming transformations, and best practices. The quick reference:

| Command                               | Alias           | What it generates                                                                            |
| ------------------------------------- | --------------- | -------------------------------------------------------------------------------------------- |
| `generate <generator> [args...]`      | `g`             | Master dispatch — `warlock g module products`.                                               |
| `make <generator> [args...]`          |                 | The same dispatch — `warlock make endpoint posts/create-post`.                               |
| `generate.endpoint <module>/<name>`   | `make.endpoint` | Route, controller, schema, service, resource, locale key, OpenAPI response and an HTTP test. |
| `generate.module <name>`              | `gen.m`         | A new module folder with the standard subfolders.                                            |
| `generate.controller <module>/<name>` | `gen.c`         | A controller, optionally with a validation schema (`--with-validation`).                     |
| `generate.service <module>/<name>`    | `gen.s`         | A service.                                                                                   |
| `generate.model <module>/<name>`      | `gen.md`        | A Cascade model with its migration file.                                                     |
| `generate.repository <module>/<name>` | `gen.r`         | A `RepositoryManager` subclass.                                                              |
| `generate.resource <module>/<name>`   | `gen.rs`        | A `Resource` subclass.                                                                       |
| `generate.migration <model-path>`     | `gen.mig`       | A migration file with add/drop/rename DSL support.                                           |

Every generator accepts `--dry-run` and `--json`. See [Generators](./generators.md) for the full surface.

## `test [filters...]`

Run the project's tests through its own Vitest (from `node_modules`, never a global or `npx`), with `NODE_ENV=test`.

```bash
warlock test                                    # everything, once
warlock test --changed                          # tests affected by uncommitted changes
warlock test --changed --since main             # ... by changes since a git ref
warlock test --related src/app/posts/services/create-post.service.ts
warlock test src/app/posts -t "creates a post"  # a folder, filtered by test name
warlock test --json                             # Vitest's JSON report on stdout
```

| Flag                      | Description                                                                       |
| ------------------------- | --------------------------------------------------------------------------------- |
| `--changed`               | Only tests affected by uncommitted changes (`vitest run --changed`).              |
| `--since <ref>`           | With `--changed`, compare against this git ref instead.                           |
| `--related <files>`       | Comma-separated source files: only the tests that import them (`vitest related`). |
| `--watch, -w`             | Re-run on change instead of running once.                                         |
| `--test-name-pattern, -t` | Only tests whose name matches.                                                    |
| `--json`                  | Vitest's JSON reporter on stdout.                                                 |

`--changed`, `--since` and `--related` add `--passWithNoTests`: a change that affects no test is a pass. The exit code is Vitest's.

---

## Writing your own command

Three places to surface a custom CLI:

1. **Project-local** — drop `<name>.command.ts` under `src/app/<module>/commands/`. Auto-discovered. Spec and test files (`*.spec.*`, `*.test.*`) next to a command are never loaded, so a `vi.mock()` in a test cannot break the CLI.
2. **Package-exported** — your package exports `registerXCommand()`; the consuming project lists it under `warlock.config.ts > cli.commands`.
3. **Framework** — built into `@warlock.js/core`. You don't write these.

### The factory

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
    console.log(`Promoting ${options.email}…`);
    // …business work using framework services
  },
});
```

Run it: `npx warlock users.promote --email=hasan@example.com` (or `npx warlock up -e hasan@example.com`).

Two rules for project-local commands:

- **Default-export** the result of `command(...)`. The discovery loader does `(await import(path)).default`.
- **Don't put logic at module top level.** The file gets imported during scans (and again at execution time). Anything outside `action`/`preAction` runs at scan time, possibly before any config or env is loaded.

### `CLICommandOptions`

| Field         | Type                        | Required | Notes                                                                                            |
| ------------- | --------------------------- | -------- | ------------------------------------------------------------------------------------------------ |
| `name`        | `string`                    | yes      | Dot notation OK (`db.seed`, `jwt.generate`). May include positional placeholders (`name <arg>`). |
| `description` | `string`                    |          | Shown in help output.                                                                            |
| `alias`       | `string`                    |          | Short name (`m` for `migrate`).                                                                  |
| `preload`     | `CLICommandPreload`         |          | What subsystems to load before `action`. See below.                                              |
| `persistent`  | `boolean`                   |          | `true` for long-running commands. Skips the auto-exit.                                           |
| `preAction`   | `(data) => void \| Promise` |          | Runs **before** preloaders — banner, input validation.                                           |
| `action`      | `(data) => void \| Promise` | yes      | Runs after preloaders. `data` is `{ args, options }`.                                            |
| `options`     | `CLICommandOption[]`        |          | Flag definitions.                                                                                |

### Options — the flag shape

```ts
{
  text: "--fresh, -f",            // "--key", "-k", "--key, -k", or "-k, --key"
  description: "Drop tables first",
  type: "boolean",                // "string" (default) | "boolean" | "number"
  defaultValue: false,            // applied if flag missing
  required: false,                // 1 missing required → command refuses to run
}
```

The parser auto-extracts `name` (long form, camelCased) and `alias` (short form) from `text`. Inside `action`, read via `options.fresh` — kebab-case becomes camelCase (`--no-cache` → `options.noCache`).

### Preload — lazy-loaded subsystems

Commands run with a minimal world by default. Opt in to what you need so the command stays fast:

```ts
preload: {
  env: true,                              // load .env
  config: ["database", "log"],            // load these src/config/*.ts files (or `true` for all)
  bootstrap: true,                        // full bootstrap (env + app + prestart hooks)
  connectors: ["database", "cache"],      // start these connectors (or `true` for all early-phase)
  configuredConnectors: true,             // also start the app's early-phase `warlock.config.ts > connectors` (e.g. queue), no module imports
  mainModules: true,                      // import every module's main.ts after the connectors (implies configuredConnectors)
  prestart: true,                         // run src/app/prestart.ts after config
  warlockConfig: true,                    // load warlock.config.ts
  runtimeStrategy: "production",          // force-set
  environemnt: "production",              // force-set (note: original typo preserved in the API)
}
```

Connector names: `"logger"`, `"mailer"`, `"http"`, `"database"`, `"herald"`, `"cache"`, `"storage"`, `"socket"`, `"notifications"`, `"access"`. Pass `connectors: true` to start every Early-phase connector. The `http` and `socket` connectors are Late phase and stay off unless you explicitly list them.

An app's own command that needs a connector registered in `warlock.config.ts > connectors` (for example one that dispatches a queue job) sets `configuredConnectors: true`. It starts the app's early-phase configured connectors next to the ones in `connectors`, without importing any module's `main.ts`. `mainModules: true` implies it. Commands that set neither start only what they declare.

Picking the right preload matters: `migrate` only needs database and logger; `seed` needs the full bootstrap because seeds use app models. Inspect the built-in commands' source on GitHub for canonical pairings.

### Inside `action` — `CommandActionData`

```ts
action: async ({ args, options }) => {
  // args:    positional, e.g. `warlock storage.put ./uploads backups/` → ["./uploads", "backups/"]
  // options: flags, e.g. `--driver=r2 --concurrency=5` → { driver: "r2", concurrency: 5 }
};
```

For positional capture in `name`, declare slots: `name: "storage.put <localPath> [destination]"` — `<>` required, `[]` optional. Slots are documentation/help-output; the registered command name is always the first whitespace-separated token.

### Package-exported commands

The convention for external packages is a **factory function** that returns a fresh `CLICommand`:

```ts title="A package-exported command factory"
import { command } from "@warlock.js/core";
import { generateJWTSecret } from "../services/generate-jwt-secret";

export function registerJWTSecretGeneratorCommand() {
  return command({
    name: "jwt.generate",
    description: "Generate a JWT secret key in .env",
    action: generateJWTSecret,
  });
}
```

Wire it in the project's `warlock.config.ts`:

```ts title="warlock.config.ts"
import { registerAuthCleanupCommand, registerJWTSecretGeneratorCommand } from "@warlock.js/auth";
import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  cli: {
    commands: [registerJWTSecretGeneratorCommand(), registerAuthCleanupCommand()],
  },
});
```

An entry of `cli.commands` can also be an array, for a package whose register function returns several commands: `commands: [registerJWTSecretGeneratorCommand(), registerGrimoireCommands()]`. Arrays are flattened.

Why a factory and not the instance directly? Two reasons. It defers side effects (config loading, import work) until the command is wired in. And each project decides which commands it wants — listing the factory is opt-in.

### Output and exit codes

By default, the framework prints `Executing <name>…`, runs your `action`, prints `Done in <ms>ms`, and `process.exit(0)`. Throwing exits with `1` and prints the error. If `persistent: true`, the framework keeps the process alive — no auto-exit on success; errors are logged but don't crash.

For colored output, use the `colors` helper re-exported from `@warlock.js/core`:

```ts
import { colors } from "@warlock.js/core";

console.log(colors.green("[OK]") + " user promoted");
console.log(colors.red("[!]") + " something went wrong");
```

### Gotchas

- **Connectors are not free.** `connectors: true` boots the database, cache, storage, etc. For a print-version-and-exit command, leave `preload` undefined.
- **Required options block execution.** If `required: true` and the user omits the flag, the framework prints `Missing required options:` and exits `1` before `action` runs.
- **Aliases must be unique.** The first registration wins; later collisions silently overwrite. If your alias mysteriously runs the wrong command, check for a project-local override of a framework alias.
- **`name` with positional slots is documentation.** `name: "storage.put <localPath>"` registers as `storage.put` — the slot is for help output only.
- **`--help` is reserved.** Don't try to bind it. The framework intercepts it.

## Going further

- [`guides/generators.md`](./generators.md) — the `generate.*` family in depth.
- [`guides/warlock-config.md`](../architecture-concepts/warlock-config.md) — wiring package-exported commands via `cli.commands: [...]`.
- [`guides/bootstrap-and-connectors.md`](../architecture-concepts/bootstrap-and-connectors.md) — what `preload.bootstrap` and `preload.connectors` actually do.

`npx warlock add notifications` loads only application configuration before generators run, so notification locale stubs follow `app.localeCodes`. It starts no connectors or application bootstrap hooks. If application configuration is absent, scaffolding continues without initializing the development loader.
