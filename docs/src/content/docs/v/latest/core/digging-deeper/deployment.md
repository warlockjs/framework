---
title: "Deployment & production"
description: The real production path — warlock build bundles your app into dist/, warlock start runs it on plain Node, NODE_ENV picks the .env file, the runtime strategy flips to production, and connectors shut down in reverse on SIGINT/SIGTERM.
sidebar:
  order: 11
  label: "Deployment & production"
---

Shipping a Warlock app is two commands: `warlock build` to produce a bundle, `warlock start` to run it. Dev runs through a custom ESM loader optimized for fast reloads; production runs an esbuild bundle on a plain Node process — no `tsx`, no loader hook, no file watcher. This page covers what `build` emits, how `start` launches it, how the environment is selected, why the runtime flips into "production" mode, and what happens to your connectors when the process gets a kill signal.

It stays grounded in the actual `build`/`start` commands and the production builder. Where to _host_ the resulting process — a VM, a container, a PaaS — is up to you; Warlock just needs a Node runtime and the right env vars. There's a short pointer at the end, but no Docker or PM2 recipe here, because the framework doesn't ship one.

## The 30-second look

```mermaid
flowchart TD
    build["warlock build<br/><i>esbuild bundle → dist/app.js</i>"]
    env["NODE_ENV + .env files<br/><i>loadEnv picks .env.&lt;NODE_ENV&gt; or .env</i>"]
    start["warlock start<br/><i>node --enable-source-maps dist/app.js</i>"]
    boot["Generated bootstrap.ts<br/><i>runtimeStrategy = production</i>"]
    early["Early connectors<br/><i>logger · db · cache · …</i>"]
    app["App code<br/><i>routes · main · events</i>"]
    late["Late connectors<br/><i>http · socket</i>"]
    serving["Serving<br/><i>awaits requests</i>"]
    signal["SIGINT / SIGTERM"]
    shutdown["Reverse-order shutdown"]

    build --> start
    env --> start
    start --> boot
    boot --> early
    early --> app
    app --> late
    late --> serving
    serving --> signal
    signal --> shutdown
```

Three takeaways:

1. **`build` is a bundler step, `start` is just `node`.** The whole framework dev-time machinery is absent in production.
2. **The bundle decides its own runtime mode.** The generated entry sets the runtime strategy to `production` before any connector starts — `start` itself stays dumb.
3. **Connectors shut down in reverse priority order** on `SIGINT`/`SIGTERM` (and `SIGHUP` on Windows), so the HTTP/socket servers close before the database does.

## `warlock build`

`warlock build` runs the `ProductionBuilder`. It generates a handful of combined files under `.warlock/production/`, hands them to [esbuild](https://esbuild.github.io/), writes the bundle to your output directory, then deletes the temporary `.warlock/production/` folder. The build is driven entirely by `warlock.config.ts > build` — there are no build flags to pass.

What the builder generates before bundling:

| Generated file     | What it contains                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| `bootstrap.ts`     | Calls `bootstrap()` and sets the runtime strategy + environment to `production` (see below)                     |
| `config-loader.ts` | Imports every `src/config/*` file, registers each into `config`, and runs its special handlers                  |
| `events.ts`        | Side-effect imports of every `**/events/*` file — only generated if your app has event files                    |
| `locales.ts`       | Side-effect imports of every `**/utils/locales` file — only if present                                          |
| `main.ts`          | Side-effect imports of every `**/main` file — only if present                                                   |
| `routes.ts`        | Side-effect imports of every `**/routes` file — only if present                                                 |
| `app.ts`           | The entry point that ties it all together (bootstrap → configs → early connectors → app code → late connectors) |

The `app.ts` entry imports app code with dynamic `await import("./routes")` (not static imports) so each module's side effects fire _after_ the early-phase connectors have finished starting — that's why the builder turns on esbuild's `splitting: true`. The same phase split you read about in [Bootstrap and connectors](../architecture-concepts/bootstrap-and-connectors.md) is baked straight into the generated entry.

### esbuild settings

The builder bundles with esbuild using these settings (the ones you can influence come from `build` config):

| Setting                | Value                                                         | Source                                                                     |
| ---------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `platform`             | `node`                                                        | fixed                                                                      |
| `format`               | `esm`                                                         | fixed                                                                      |
| `target`               | `node22`                                                      | fixed (transpiles stage-3 decorators, which Node doesn't run natively yet) |
| `bundle` / `splitting` | both `true`                                                   | fixed                                                                      |
| `packages`             | `external` (your `node_modules` are not inlined)              | fixed                                                                      |
| `minify`               | from `build.minify`                                           | config — default `true`                                                    |
| `sourcemap`            | from `build.sourcemap` (`true` becomes `"linked"`)            | config — default `true`                                                    |
| `outdir`               | from `build.outdir`                                           | config — default `dist`                                                    |
| `entryNames`           | from `build.outFile` (extension stripped; esbuild adds `.js`) | config — default `app.js`                                                  |

**JSX.** `jsx`, `jsxImportSource`, `jsxFactory` and `jsxFragmentFactory` are read from your `tsconfig.json` (with its `extends` chain), including for `.tsx` imported through a wildcard path alias such as `app/*`. `react-jsx` uses the automatic runtime and `react` the classic one; other values such as `preserve` set nothing. Keep these settings in `tsconfig.json`: a `jsx` option under `build` wins over them only for alias-imported files, because a file imported by a relative path always follows the tsconfig. Use `react-jsx` rather than `react-jsxdev`, which makes relatively imported files load React's development JSX runtime.

Because `packages: "external"`, your dependencies are **not** bundled in — `node_modules` must be present (installed) wherever you run the result.

### The `build` config keys

These live in `warlock.config.ts` under `build`. The defaults the runtime actually applies come from the framework's default configuration, merged over your values by `resolveBuildConfig()`:

| Key         | Type                              | Default                                                        | What it does                                                      |
| ----------- | --------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------- |
| `outdir`    | `string`                          | `dist/` under the project root (resolved from `process.cwd()`) | Folder the bundle is written to                                   |
| `outFile`   | `string`                          | `"app.js"`                                                     | Bundle filename (the extension is normalized to `.js` by esbuild) |
| `minify`    | `boolean`                         | `true`                                                         | Minify the output                                                 |
| `sourcemap` | `boolean \| "inline" \| "linked"` | `true`                                                         | Emit source maps; `true` is treated as `"linked"`                 |

```ts title="warlock.config.ts"
import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  build: {
    outdir: "dist",
    outFile: "app.js",
    minify: true,
    sourcemap: true,
  },
});
```

The entry the bundle produces is `{outdir}/{outFile}` — by default `dist/app.js`. `warlock start` resolves that exact path through the same `resolveBuildConfig()` helper, so `build` and `start` always agree on where the artifact lives.

### The output directory is written all-or-nothing

`warlock build` does not write into `outdir` as it goes. It builds into a hidden sibling directory — `.<basename>.build-<12 hex>`, e.g. `./.dist.build-9f1c2ab40de7` beside `./dist` — and promotes it into place with a rename only after every step has succeeded. The sibling is deliberate: same volume, so the promotion is a rename rather than a copy.

- **A successful build leaves no stale files.** Promotion swaps the whole directory (the previous `outdir` is moved aside, the temp is renamed in, the old one is then deleted). Anything an earlier build emitted and this one did not is gone — output is replaced, never merged over.
- **A failed build leaves no usable `dist`.** On any error the temp directory is removed and the error rethrown without `outdir` ever being touched. A previous good build survives intact; if there wasn't one, no half-written directory appears in its place.

The final file written before promotion is `.warlock-build.json`:

```json
{ "status": "success", "builtAt": "2026-09-01T12:34:56.789Z" }
```

It is the success marker `warlock start` checks. Copy `outdir` whole when you ship it — an artifact pipeline that prunes dotfiles will strip the marker and make the build unstartable on the target host.

## `warlock start`

`warlock start` does not re-bundle. It resolves the build config to find the entry path, then spawns a child Node process on the bundle:

```bash
node --enable-source-maps dist/app.js
```

The child runs on the same runtime as the CLI (`process.execPath`), so running the CLI with Bun or Deno starts the server there — see [Supported runtimes](./supported-runtimes.md) for the exact Bun and Deno commands. `warlock dev` stays Node only.

### Run only the parts this process serves

One production build can run as an API process, a page-serving web process, a
background worker, or a combination. Omit `--role` to preserve the ordinary
behaviour: every role runs. `warlock dev` also always runs every role.

```bash
warlock start --role=api
warlock start --role=web
warlock start --role=worker
warlock start --role=api,web
warlock start --role=web --sites=admin,marketing
```

| Source                       | Role that loads it |
| ---------------------------- | ------------------ |
| `src/app/**/main.ts`         | Every role         |
| `src/app/<module>/routes.ts` | `api`              |
| `src/web/**` pages           | `web`              |
| `src/app/<module>/worker.ts` | `worker`           |

`main.ts` remains the shared place for models, listeners, and configuration.
A `worker.ts` is for worker-only setup such as queue definitions and scheduler
jobs. A `worker` process does not bind an HTTP port; when it is ready, the
supervisor reports `worker ready` rather than a URL.

`--role` accepts the comma-separated roles `api`, `web`, and `worker`; roles
are combinable. `--sites=a,b` filters page installation to those site keys and
requires the `web` role. An empty or unknown role, an empty sites list,
`--sites` without `web`, an unknown site key, or a sites filter without a
configured `web.sites` setup fails rather than falling back to serving more
traffic than intended.

At runtime, use `Application.hasRole("worker")`, `Application.roles`, and
`Application.sites` to inspect the resolved process shape. `roles` is a
read-only set; `sites` is a read-only set or `undefined` when every site is
enabled.

```text
                    load balancer
                   /             \\
             /api → API processes  → web processes → pages and public files
                                      (optionally selected sites)

                                  worker processes → queues, scheduler, worker.ts
```

Route groups and per-site builds are planned separately; for now, one build is
shared by these process roles.

Specifically:

- `--enable-source-maps` is added **unless** `build.sourcemap` is `false`, so production stack traces map back to your TypeScript.
- Anything you type after `start` is passed through to the Node process — e.g. `warlock start --inspect` forwards `--inspect`.
- The command inherits stdio and the parent's `env`, in the same working directory, and adds one IPC channel the bundle reports readiness on.

`start` exits with the child's exit code, except that a child which never finished booting always exits non-zero. It forwards `SIGTERM` to the child explicitly and lets `SIGINT` (Ctrl+C) reach the child naturally; the actual graceful shutdown is handled _inside_ the bundle by the connectors manager (next section).

> The build must exist before you call `start`. `start` does not build for you — run `warlock build` first (typically as a deploy step), then `warlock start` on the server.

### `start` refuses a `dist` no successful build produced

Before it spawns anything, `start` looks for the `.warlock-build.json` success marker in `outdir`. Missing, unreadable, malformed, or carrying anything other than `"status": "success"` all produce the same refusal on stderr, and exit code `1`:

```
✖ "dist" was not produced by a successful `warlock build` run (no build-success marker found). Run `warlock build` before `warlock start`.
```

Three situations reach it — never built, a build that failed before it could promote, and a directory assembled or edited by hand — and they are deliberately not distinguished, because the fix for all three is the same command. The refusal happens before Node is spawned, so a bad artifact fails on the first line of output rather than partway through a boot.

### Reading a failed start

The child process is spawned with piped stdio and every chunk is forwarded verbatim and live to the parent's matching stream, so **the application's own error is what you read**. `warlock start` then adds a summary beneath it:

```
  ✖ warlock start failed — the server never finished booting
  the application process exited with code 1
  the cause is printed above, in the application's own output
```

That last line is conditional on the parent having actually received output from the child. When nothing came through, it says so rather than pointing at an empty terminal:

```
  no output was captured from the application process — its cause did not reach this terminal
```

**A port collision is named.** The HTTP connector preflights the port immediately before `listen()`, so `EADDRINUSE` arrives identified, with the port in the text, instead of as a raw error thrown from inside Fastify:

```
EADDRINUSE: Port 3000 is already in use on 127.0.0.1. Stop the dev server (or whatever else is listening on port 3000) and run again, or start on a free port — e.g. startHttpTestServer({ port: 3001 }).
```

`EACCES` on the port — a privileged port the process may not bind — is reported through the same path, since "cannot bind" is the operator's problem either way.

### Installing with pnpm

Two things pnpm 10+ needs that npm and yarn do not. Both bite at deploy time, and neither error mentions Warlock, so they are worth setting once in your app's `pnpm-workspace.yaml`:

```yaml
# esbuild's install script links its platform-native binary. `warlock build`
# shells out to that binary, so without this the app installs cleanly and then
# cannot build.
allowBuilds:
  esbuild: true
```

```
[ERR_PNPM_IGNORED_BUILDS] Ignored build scripts: esbuild@0.27.7
Run "pnpm approve-builds" to pick which dependencies should be allowed to run scripts.
```

That is the error you get without it — at install time, before you ever run `warlock build`.

The second is a non-issue by design, but worth knowing why: **Warlock never asks you to declare a dependency you do not import.** Under npm and yarn's flat hoisting a framework-internal package can be reached from your app by accident; under pnpm's strict layout it cannot, and code the builder generates into your app is checked at build time to make sure it only imports packages your own `package.json` declares. If `warlock build` ever fails naming a package you have never heard of, that is a framework bug — report it rather than adding the dependency.

### Knowing the app actually started

**A success line on stdout means the app is serving requests.** Deployment tooling can depend on that:

| Stream     | Carries                                               |
| ---------- | ----------------------------------------------------- |
| **stdout** | the started banner, and start failures. Nothing else. |
| **stderr** | progress, diagnostics, and the application's own logs |

The banner prints only when the _running application_ reports a completed boot — after the late-phase connectors (http, socket) are up. It is not printed when the command starts or when the child is spawned, so a health gate cannot mistake an intention for an outcome:

```bash
warlock start | grep -q "production server started"
```

A child that dies before reporting readiness is a failed start. The failure is written to **both** streams — stderr for humans and log collectors, stdout so a supervisor watching for the banner finds a failure instead of silence — and the command exits non-zero even if the child itself exited `0`.

Readiness travels as one versioned IPC message, `{ type: "warlock:ready", version, pid, at, environment, runtimeStrategy, bootDurationMs?, port? }`, sent by `Application.markBooted()` and immediately followed by closing the channel. Three things follow from that:

- **A worker app with no http connector still reports.** Readiness means a completed boot, not a bound port; `port` is simply absent.
- **PM2 has its own readiness protocol (5.33.0+).** With PM2's `pm_id` and an IPC channel present, core sends `"ready"` after completed boot and keeps the channel open. A plain Node or Docker launch without IPC stays silent. See [PM2 deployment](../cli/pm2.mdx) for ecosystem generation and reloads scoped to this app.
- **A bundle built before 4.11.0 has no signal.** It runs normally and prints a note on stderr only, asking you to re-run `warlock build`. A missing signal never fails a run and never interrupts a slow boot.

Inside the app, `Application.onceBooted()` and `Application.whenBooted()` fire from the same latch.

## Environment selection

There are two distinct notions of "environment", and it's worth keeping them straight:

1. **`NODE_ENV`** — a standard process env var (`"development" | "production" | "test"`). It decides which `.env` file gets loaded and what `Application.environment` reports.
2. **Runtime strategy** — an internal Warlock flag (`"development" | "production"`) that decides whether the dev-server code paths run. It is set by the CLI command / generated bundle, _not_ read from `NODE_ENV`.

### `NODE_ENV` and the `.env` file it picks

`bootstrap()` calls `loadEnv()` from `@mongez/dotenv` as its very first step. `loadEnv` resolves which file to read based on `NODE_ENV`:

1. If `.env.shared` exists, it is loaded first (shared baseline values).
2. Then, if `.env.<NODE_ENV>` exists (e.g. `.env.production`), that file is loaded.
3. Otherwise it falls back to plain `.env`.

By default `loadEnv` overrides — values in the loaded file win over whatever is already in `process.env`. If `NODE_ENV` is unset, `Application.environment` defaults to `"development"`, so on a production host you typically set `NODE_ENV=production` _before_ the process starts (so the right `.env.production` is picked up) and provide the secrets your config files read.

```bash title="Production launch"
NODE_ENV=production warlock start
```

**`NODE_ENV` is authoritative — no Warlock command overrides it.** Neither `build` nor `start` forces `production`, deliberately: doing so would silently change which `.env` file an existing `NODE_ENV=staging` pipeline reads, and would have the framework overriding what the operator explicitly asked for at the moment of deployment. If `NODE_ENV` is unset, `warlock build` reads plain `.env` — set it in your Dockerfile, CI job, or process manager.

**Env files are read before `warlock.config.ts` is evaluated (4.11.0+).** That ordering is what makes `env()` usable in the config file at all. Before 4.11.0 the config module ran against an empty store, so every `env("KEY", "default")` in `warlock.config.ts` returned its default under every command — including `dev`, and including `build` and `start`, which never loaded env at all. A project with no `.env` file is still fine: loading is guarded, so a missing file is a non-event rather than a failed build.

```ini title=".env.production"
# Whatever your src/config/* files read via env(...)
DATABASE_URL=...
CACHE_DRIVER=redis
MAIL_HOST=...
```

`Application` exposes read-only getters for the resolved environment:

| Accessor                    | Returns                                    |
| --------------------------- | ------------------------------------------ |
| `Application.environment`   | `NODE_ENV` (or `"development"` if unset)   |
| `Application.isProduction`  | `true` when environment is `"production"`  |
| `Application.isDevelopment` | `true` when environment is `"development"` |
| `Application.isTest`        | `true` when environment is `"test"`        |

### Runtime strategy: dev vs production

The runtime strategy is set in exactly one place per run:

- **Dev** — the `warlock dev` command preloads `runtimeStrategy: "development"`.
- **Production** — the _generated_ `bootstrap.ts` in the bundle calls `Application.setRuntimeStrategy("production")` and `Application.setEnvironment("production")` before anything else.

```ts title=".warlock/production/bootstrap.ts (generated)"
import { bootstrap, Application } from "@warlock.js/core";

Application.setRuntimeStrategy("production");
Application.setEnvironment("production");

bootstrap();
```

The strategy matters because some connectors branch on it. The clearest case is the HTTP connector: in `development` it registers routes via `router.scanDevServer(...)` (the HMR-aware path); otherwise it uses the plain `router.scan(...)`. You don't toggle this yourself — building for production wires the production path in.

> The generated bootstrap forces `Application.setEnvironment("production")`, which sets `process.env.NODE_ENV = "production"` from inside the process. But that happens _after_ `loadEnv()` has already chosen the `.env` file based on the `NODE_ENV` the process started with. So the env var you set on the host still determines which `.env` file is read — set `NODE_ENV=production` before launching if you want `.env.production`.

## Graceful shutdown

The generated production entry ends by calling `connectorsManager.shutdownOnProcessKill()`. That installs signal handlers so the process tears subsystems down cleanly instead of dropping connections:

| Signal    | Where                  | Behavior                                             |
| --------- | ---------------------- | ---------------------------------------------------- |
| `SIGINT`  | all platforms          | Triggers graceful shutdown (Ctrl+C)                  |
| `SIGTERM` | all platforms          | Triggers graceful shutdown (orchestrators send this) |
| `SIGHUP`  | Windows only (`win32`) | Triggers graceful shutdown                           |

When a signal arrives, `gracefulShutdown` runs once (an `isShuttingDown` re-entry guard ignores repeat signals), prints `Exiting...`, awaits `connectorsManager.shutdown()`, then `process.exit(0)`.

`shutdown()` walks the connectors in **reverse priority order** — the inverse of startup. Since the connectors start sorted ascending by priority (logger first, access last), shutdown runs from the highest priority back down. The practical effect is that **late-phase servers close before early-phase infrastructure**: HTTP and socket stop accepting work before the database connection is torn down, so you don't drop in-flight requests onto a closed database. Each connector's `shutdown()` is wrapped in a try/catch — a failure is logged, not thrown, so one misbehaving subsystem can't block the rest from shutting down.

```mermaid
flowchart LR
    sig["SIGINT / SIGTERM / SIGHUP"] --> guard["isShuttingDown guard"]
    guard --> rev["shutdown() in reverse priority"]
    rev --> a["access"]
    a --> n["notifications"]
    n --> s["socket"]
    s --> st["storage"]
    st --> ht["http"]
    ht --> c["cache"]
    c --> h["herald"]
    h --> d["database"]
    d --> m["mailer"]
    m --> l["logger"]
    l --> exit["process.exit(0)"]
```

The two layers cooperate: `warlock start`'s parent process forwards `SIGTERM` to (and lets `SIGINT` reach) the child, and the child's `shutdownOnProcessKill()` does the actual reverse-order teardown.

## Which subsystems come up

A connector only does anything if its config file exists. All ten built-ins are always registered, but each one's `start()` reads its config (`config.get("http")`, `config.get("database")`, …) and no-ops if it's absent. In production the generated `config-loader.ts` imports **every file in `src/config/`**, so a subsystem is active in production exactly when its `src/config/*.ts` file is present and its env-driven values are set. This is the same activation rule as dev — see [Connectors](../architecture-concepts/connectors.md) for the full catalog and priorities.

The upshot for deployment: if a subsystem isn't coming up in production, the first thing to check is whether its config file is in `src/config/` and whether the env vars it reads are actually present in the environment you launched with.

## Pre-deploy checklist

Before `warlock start` on a fresh host:

- **`NODE_ENV` is set** to `production` _before_ the process starts, so `loadEnv` reads `.env.production` (if you keep one) and `Application.environment` reports `production`.
- **The right env file is on the box** — `.env.production` (and/or `.env.shared`, and/or `.env`). `loadEnv` throws if the file it resolves to does not exist, so at minimum the resolved file must be present.
- **Every secret your config files read is in the environment.** Connectors pull values via `config.get(...)`, which is fed by your `src/config/*` files reading `env(...)`. Missing values mean a subsystem silently no-ops (or, for access, fails fast — see gotchas).
- **The config files for the subsystems you need are present** in `src/config/` (`http.ts`, `database.ts`, `cache.ts`, …). A subsystem with no config file does not activate.
- **`node_modules` is installed** on the host. The bundle marks packages as external, so dependencies are resolved at runtime, not inlined.
- **The bundle exists** — run `warlock build` as part of your deploy. `warlock start` will not build for you.
- **A real shutdown signal reaches the process.** If you run under a supervisor, make sure it sends `SIGTERM` (or `SIGINT`) so the connectors get to shut down gracefully instead of being `SIGKILL`-ed.

## Gotchas

- **`start` does not build, and it will not run a `dist/` it cannot vouch for.** It checks for the `.warlock-build.json` success marker and refuses by that reason if it is absent — a directory left by a failed build, or one assembled by hand, is rejected rather than half-run. Always `warlock build` first in your pipeline.
- **`NODE_ENV` is read before the bundle forces it.** The generated bootstrap sets the environment to `production` _inside_ the process, but `loadEnv` already chose the `.env` file from the `NODE_ENV` the process started with. Setting `NODE_ENV=production` in the bundle does **not** retroactively change which `.env` file was loaded.
- **`loadEnv` throws on a missing file.** If `.env.<NODE_ENV>` doesn't exist it falls back to `.env`, but if _that_ is also missing it throws. Make sure at least one resolvable env file is on the host.
- **Dependencies aren't bundled.** `packages: "external"` keeps `node_modules` out of the bundle, so a host without the installed packages will fail at runtime, not at build time.
- **A subsystem that "won't start" is usually a missing config file or missing env value**, not a framework bug — the connector is registered, it just read an empty config and returned.
- **The `access` connector fails at startup if misconfigured.** Unlike the others, it validates that a resolver is present, so an authorization layer that's half-configured surfaces the error on boot rather than on the first protected request — a feature, but it means a bad `src/config/access.ts` will stop the process from coming up.
- **`SIGKILL` skips shutdown.** Graceful teardown only runs for `SIGINT`/`SIGTERM` (and `SIGHUP` on Windows). A hard kill gives connectors no chance to close — configure your supervisor to send a terminable signal and allow a short grace period.

## Where to host

Warlock produces a standard Node ESM bundle plus your `node_modules` — anywhere that runs Node 22.15 or newer will serve it. Build in CI (or on the box), ship `dist/` + `node_modules` + your `.env`/config, set `NODE_ENV`, and run `warlock start` under whatever process supervisor your platform provides. The framework deliberately doesn't prescribe a container or process-manager setup; the only hard requirements are a Node runtime, the installed dependencies, and the env vars your config files read. The built app also starts on Bun and Deno; [Supported runtimes](./supported-runtimes.md) lists the verified versions and commands.

## See also

- [Bootstrap and connectors](../architecture-concepts/bootstrap-and-connectors.md) — the boot sequence the production entry reproduces: bootstrap, early phase, app code, late phase.
- [Connectors](../architecture-concepts/connectors.md) — the catalog of all ten built-ins, their priorities and phases, and the rule that the config file activates each subsystem.
- [How it works](../architecture-concepts/how-it-works.md) — the production builder and the dev/prod loader split in more depth.
- [Supported runtimes](./supported-runtimes.md) — which commands run on Node, Bun and Deno.
- [warlock.config.ts](../architecture-concepts/warlock-config.md) — the project-level config, including the `build` block.
- [Application](../architecture-concepts/application.md) — the static gateway to `environment`, runtime mode, and the well-known paths.
- [Configuration](../getting-started/03-configuration.md) — the two config layers and how `.env` values feed `src/config/*`.

## Desktop and offline apps

A desktop shell (a Tauri app with a Node sidecar, for example) ships a Node binary plus the built app, with no `node_modules` and as few files as possible. Set three things:

```ts title="warlock.config.ts"
import { defineConfig } from "@warlock.js/core";
import { webConnector } from "@warlock.js/web/connector";

export default defineConfig({
  build: {
    singleBundle: true, // dist/app.js with the framework, React and your pages inlined
  },
  connectors: [
    webConnector({
      build: {
        chunks: "single", // or "merged" to keep per-page lazy loading
        precompress: false, // no .br / .gz copies next to local files
      },
    }),
  ],
});
```

```bash
npx warlock build
```

`singleBundle` does not change the browser bundle, so `chunks` and `precompress` are set on the connector. The build prints the file count and total size of `dist/`. Ship the contents of `dist/`: `app.js`, `client/`, `node_modules/` (only when a native addon was found; the build names each one) and your `.env`. Start it with `node app.js` from any working directory. The server finds `client/` next to `app.js`.

Run the build on the operating system and CPU the app will run on, because native packages are copied for the build machine's platform. See [`singleBundle`](../architecture-concepts/warlock-config.md#singlebundle--one-file-you-can-just-run) and the [web production build](/v/latest/web/guides/01-development-and-production/#client-bundle-files).

## Client asset budgets

`npx warlock build` reports per-page gzip JavaScript and CSS, including deltas
from the previous successful build. Configure `build.budgets` to warn or fail
on limits; `npx warlock build --json` provides a machine-readable report. See
[client performance budgets](/v/latest/core/digging-deeper/build-budgets/).
