---
name: run-app
description: 'Operational commands — `warlock dev` (HMR + type-gen + health checks), `warlock build` (esbuild bundle), `warlock start` (spawn the production bundle), `warlock pm2 init` / `reload` (optional deployment tooling). All flags, all `warlock.config.ts` knobs that shape them. Triggers: `warlock pm2`, `ecosystem.config.cjs`, `wait_ready`, `kill_timeout`, `app.shutdownTimeout`, `warlock dev`, `warlock build`, `warlock start`, `devServer`, `--fresh`, `--skip-typings`, `--skip-health`, `outdir`, `outFile`, `sourcemap`, `PortInUseError`, `assertPortIsAvailable`, `EADDRINUSE`, `EsbuildBinaryMissingError`, `detectJavaScriptRuntime`, `assertNodeOnlyCommand`, Bun, Deno, `bun dist/app.js`, `deno run -A`; "start the dev server", "build for production", "run the bundle", "skip type generation", "tune watch globs", "dev server keyboard shortcuts", "press r to restart", "press q to quit", "restart the dev server", "port already in use", "run on Bun", "run on Deno", "supported runtimes"; typical config `warlock.config.ts > devServer / build`. Skip: writing a custom CLI — the `write-cli-command` topic; config shape — the `configure-app` topic; competing tooling `nodemon`, `tsx`, `ts-node-dev`, `esbuild` direct.'
---

# Warlock — run the app

Three commands move the app through its lifecycle: `dev` while you're editing, `build` once when you're ready to ship, `start` on the server. Each is a real `CLICommand` shipped in core — same factory and preload shape as any custom command you'd write.

## The shape

```bash
# Local development
npx warlock dev

# Production build
npx warlock build

# Run the built bundle
npx warlock start
```

`dev` and `start` are **persistent** (long-running, no auto-exit). `build` is one-shot — it exits when the bundle is written.

## `warlock dev` — development server

Boots the framework in dev mode: file watcher, HMR-style module reload, on-disk transpile cache, background type generation, health checkers. The `runtimeStrategy` is set to `"development"` for the lifetime of the process.

### Flags

| Flag                  | Default | Purpose                                                                                                     |
| --------------------- | ------- | ----------------------------------------------------------------------------------------------------------- |
| `--fresh, -f`         | off     | Delete `.warlock/manifest.json` before start — forces a full re-parse from disk. Use after odd boot states. |
| `--skip-typings, -st` | off     | Skip background type generation **for this run**. Overrides `devServer.generateTypings` config.             |
| `--skip-health, -sh`  | off     | Skip file health checkers **for this run**. Overrides `devServer.healthCheckers` config.                    |

When a flag is **not** passed, the corresponding `warlock.config.ts > devServer.*` value applies. When passed, the flag wins.

### Keyboard shortcuts

Once the server is ready, `warlock dev` listens for single keypresses:

| Key      | Does                                                                                                                                      |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `r`      | Restart the server on a fresh process.                                                                                                    |
| `c`      | Clear the console.                                                                                                                        |
| `q`      | Graceful shutdown, exit `0` — the same path as `Ctrl+C`.                                                                                  |
| `h`      | Print the shortcuts that are armed right now.                                                                                             |
| `u`      | **Only while an update notice is showing** — update every `@warlock.js/*` package, install, and restart. See the `update-packages` topic. |
| `Ctrl+C` | Graceful shutdown, unchanged.                                                                                                             |

A "restart" is a fresh process (`r` and `u` both use it) — see [The supervisor](#the-supervisor) below for how that works.

Reading one key at a time needs stdin in **raw mode**, which takes `Ctrl+C` away from the terminal driver — the dev server re-raises `SIGINT` itself, and always leaves raw mode on shutdown (and while a package-manager install owns the terminal), so your shell is never left without line editing.

Shortcuts are **TTY-gated**: with piped stdin, in CI, or under a process supervisor, nothing is registered, no hint is printed, and stdin is never touched.

### The supervisor

`warlock dev` runs as **two processes**, not one:

```
shell
└─ warlock dev                      ← supervisor: owns the terminal, loads nothing
   └─ warlock dev (WARLOCK_DEV_WORKER=1)  ← the actual server, disposable
```

The supervisor spawns the worker with `stdio: "inherit"` and mirrors its exit code. To restart, the worker shuts down cleanly — freeing the http port — and exits `75`; the supervisor spawns a replacement. **The tree never gets deeper**, however many restarts happen.

The supervisor is chosen in the `dev` command's `preAction`, which runs _before_ the preloaders — deliberately, so the supervisor never loads config or starts connectors. A supervisor holding a second database connection open for the session would be a real bug, not a cosmetic one.

Signals: `SIGINT` reaches the worker directly (same process group), so the supervisor ignores it and only notes that the next exit is final — acting on it would exit the parent while the worker was still draining. `SIGTERM` / `SIGHUP` are forwarded explicitly, since they don't propagate to the group on Windows. After any worker exits, the supervisor puts stdin back out of raw mode in case the worker was killed before it could.

`restartDevServer()` returns `false` instead of exiting when there is no supervisor — a programmatic `startDevelopmentServer()` call — so nothing kills a server it can't replace.

### Crash recovery

A worker that dies **after running healthily for at least 5s** — OOM, a native crash, a dead loader thread — is replaced automatically:

```
14:31:02 Development server was killed by SIGSEGV — restarting.
```

A worker that dies _sooner_ than that failed to **boot** — a broken config, a port already taken — and it has already printed why. Restarting there would just reprint the same error and bury it, so the supervisor mirrors the exit code and stops.

A busy port is now caught _before_ the bind attempt: the HTTP connector calls `assertPortIsAvailable(port, host)` immediately before `listen()`, so the failure is `Port <port> is already in use on <host>. Stop the dev server (or whatever else is listening on port <port>) and run again, or start on a free port…` — not a raw `EADDRINUSE` surfacing from inside Fastify. Same connector, same preflight, for `warlock start`.

Flapping is capped: more than 3 crashes inside 60s and the supervisor gives up rather than restarting behind your back.

An explicit restart (`r`, `u`, a config change) is a _request_, not a crash, so the uptime rule never swallows it.

### Restart on config change

`warlock.config.ts` and `.env*` are read at boot and feed every config that derives from them, so they cannot be hot-reloaded — a "reload" would leave running services on stale values. When one changes, the dev server restarts itself:

```
14:22:07 warlock.config.ts changed — restarting to apply.
```

Set `devServer.restartOnConfigChange: false` for the previous behaviour (a warning telling you to restart yourself). The same warning is printed if a restart is declined or isn't possible, and any ordinary code files that shared the batch still hot-reload normally.

### The generated loader hook

On first boot `warlock dev` bundles its ESM loader hook and writes it to **your project's** `.warlock/loader-hook.mjs` — the hook runs in a fresh Node worker thread with no TypeScript loader of its own, so it has to be plain, pre-bundled ESM.

Because that file lives in your directory rather than core's, every npm import inside it is rewritten at generation time to an **absolute path resolved from core's own install**. A bare `import "esbuild"` there would resolve from _your_ `node_modules`, and `esbuild` / `get-tsconfig` are core's dependencies, not yours.

:::note[Fixed in 4.9.2 — pnpm users]
Before 4.9.2 those imports were left bare. npm and yarn hoist every transitive dependency into one flat tree, so they resolved by accident; pnpm's strict layout does not, and the dev server failed with `ERR_MODULE_NOT_FOUND: Cannot find package 'esbuild'`. The workaround was declaring `esbuild` and `get-tsconfig` in your own `package.json` — no longer needed, and you can drop them.
:::

### What it preloads

```ts
preload: {
  runtimeStrategy: "development",
  config: true,        // all src/config/*.ts
  bootstrap: true,     // env + app + prestart hooks
  prestart: true,      // src/app/prestart.ts if present
  connectors: true,    // Early-phase connectors only (db, cache, logger, ...)
}
```

HTTP + Socket connectors are **Late** phase — they boot later in the dev-server startup sequence, after app modules load. That ordering is what guarantees `app.http` / `app.socket` are live by the time your `main.ts` runs.

**Requires Node 22.15 or newer.** The CLI checks the runtime before loading either the published entry or the source loader and exits with a clear message on older versions. `warlock.config.ts` is transpiled with esbuild when the supported runtime cannot import `.ts` natively (Node < 22.18 / < 23.6); no `--experimental-strip-types` flag is needed.

**Boot failures are fatal and loud.** Anything that throws during preload — a bad import in a `src/config/*.ts` file, a removed package export, a connector that fails to start — stops `dev`/`start` immediately with the error message and the offending file/line, then exits `1`. A common cause is upgrading `@warlock.js/*` and hitting a removed export (e.g. a config file that pulls in a model importing a symbol the new version no longer exports). If `warlock dev` ever just freezes right after the banner with no message, treat it as a bug and report it — preload errors are meant to print, never hang.

### `devServer.*` config knobs

```ts title="warlock.config.ts"
import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  devServer: {
    watch: {
      include: ["**/*.{ts,tsx}"],
      exclude: ["**/node_modules/**", "**/dist/**", "**/.warlock/**", "**/.git/**"],
    },
    generateTypings: true, // background type generation
    checkForUpdates: true, // notify on a newer @warlock.js/core at dev start
    restartOnConfigChange: true, // restart when warlock.config.ts / .env* changes
    healthCheckers: { typescript: true }, // built-in switches, custom checkers, or false
    transpileCacheDebug: false, // name cache files <slug>.<hash>.js w/ // @source markers
    timings: false, // print a per-phase reload timing breakdown
  },
});
```

- **`watch.include` / `watch.exclude`** — globs piped into the file watcher. Override when you have non-`.ts(x)` files driving reloads (e.g. SQL fixtures), or to exclude a generated folder.
- **`generateTypings`** — turn off if you're committing generated typings and don't want them rewritten on every boot. The `--skip-typings` flag is the per-run version.
- **`healthCheckers`** — built-in switches (`{ typescript?, oxlint? }`), custom checker arrays, or `false`. TypeScript and installed/configured Oxlint run by default. `--skip-health` disables checks for one run. ESLint support was removed in 5.34.0; use `npx warlock upgrade --from 5.33 --to 5.34.0` to remove stale options.
- **`transpileCacheDebug`** — diagnostic only. Names `.warlock/transpile/*.js` files `<slug>.<hash>.js` and appends `// @source <path>` markers so you can eyeball which cache entry came from which source. Leave off in normal use.
- **`checkForUpdates`** — on `warlock dev` start, check npm for a newer `@warlock.js/core` and print a one-line notice if one exists. Best-effort and non-blocking; auto-skipped in CI and non-TTY shells. In an interactive terminal the notice arms a **`u` shortcut** that updates every `@warlock.js/*` package, installs, and restarts the server; elsewhere it prints `npx warlock update` instead. The registry answer is cached for 24h in `.warlock/update-check.json`, so a day of restarts costs one lookup. See the `update-packages` topic.
- **`restartOnConfigChange`** — restart the dev server when `warlock.config.ts` or any `.env*` changes (default `true`). Set `false` to get a warning instead and restart by hand. Neither file can be hot-reloaded, so without a restart the running services keep the old values.
- **`timings`** — print a one-line, per-phase breakdown next to the `hmr update` line on every hot reload: `watcher`, `debounce`, `graph`, `reimport`, `connectors`. `watcher` is the raw-fs-notification-to-stabilised-event gap (chokidar's `awaitWriteFinish` window); `debounce` is the handler's own adaptive wait; the rest are self-explanatory. Opt-in, off by default — a disabled flag costs one boolean check per reload, since the watcher-settle bookkeeping only runs when this is on. Use it to see which phase a slow reload is actually spending time in.

### Default Oxlint file checks

Install `oxlint` in the app (`npm install --save-dev oxlint`) and add `.oxlintrc.json` at the app root:

```json
{
  "rules": { "no-debugger": "error", "no-unused-vars": "warn" }
}
```

`warlock dev` then checks changed JavaScript/TypeScript files in an isolated worker and reports rule ids, line/column spans, errors and warnings. It reads saved files from disk, honors the app's Oxlint ignore/config rules, and uses the app-resolved CLI package. A missing package or config skips the checker. Large file lists run in sequential batches of at most 500 files within platform command-line limits, using paths relative to the app; a batch whose report overflows the 8 MiB buffer is split and retried, and a single path the OS refuses as too long is reported as an unchecked warning instead of failing the scan. Tool/config errors include the CLI output and are reported without stopping the dev server. On worker shutdown CLI children get SIGTERM, then SIGKILL after 250 ms; the interrupted check is cancelled quietly ("the development server is shutting down") rather than reported as a timeout.

```ts
import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  devServer: {
    healthCheckers: { typescript: true, oxlint: true },
  },
});
```

Omit switches to run TypeScript and installed/configured Oxlint. Set `oxlint: false` to disable only Oxlint. A custom checker array replaces the built-in list. JSON/JSONC configs work on Node 22.15; current Oxlint TypeScript configs require Node 22.18 or newer.

## `warlock build` — production bundle

esbuild bundle of the app down to a single JS file in `dist/`. `--json` prints the client budget report; build settings come from `warlock.config.ts > build`. See the `build-budgets` topic for per-page gzip limits and deltas.

### `build.*` config knobs

```ts title="warlock.config.ts"
import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  build: {
    outdir: "dist", // default — relative or absolute
    outFile: "app.js", // default — bundle filename
    minify: true, // default — esbuild minify
    sourcemap: true, // default — true | false | "inline" | "linked"
    singleBundle: false, // default — one runnable file, deps inlined
    esmShim: true, // default — require/__filename/__dirname for bundled CJS
    routeRegistrationTimeoutMs: 30_000, // default — route-registration child inactivity limit
  },
});
```

**JSX needs no build config.** `jsx`, `jsxImportSource`, `jsxFactory` and `jsxFragmentFactory` are read from your `tsconfig.json` (with its `extends` chain), including for `.tsx` imported through a wildcard path alias such as `app/*`. `react-jsx` uses the automatic runtime and `react` the classic one; other values such as `preserve` set nothing. Keep these settings in `tsconfig.json`: a `jsx` option under `build` wins over them only for alias-imported files, because a file imported by a relative path always follows the tsconfig. Use `react-jsx` rather than `react-jsxdev`, which makes relatively imported files load React's development JSX runtime.

Defaults are sensible for the typical "Node service" deployment. Knobs to actually reach for:

- **`outdir`** — override when your deployment pipeline expects a different folder (e.g. `build/`, `.build/`). `outDirectory` is accepted as an alias (the docs used that name for several releases while the code only read `outdir`); `outdir` wins if both are set.
- **`outFile`** — override when bundling multiple Warlock apps into one image and they need distinct entry filenames.
- **`minify: false`** — flip to debug a production-only bug. Larger bundle, readable stack traces.
- **`sourcemap: "inline"`** — embed the source map in the bundle. Useful when your error reporter only captures the bundle and can't fetch a `.map` sidecar.
- **`sourcemap: false`** — skip source maps entirely. Smaller artifact, but stack traces in production logs lose their file:line precision (and `warlock start` will not enable `--enable-source-maps` since there's nothing to map).
- **`singleBundle: true`** — inline dependencies so `node dist/app.js` runs with no `node_modules` and no launcher. Sets `packages: "bundle"` + `splitting: false` as **defaults you can override**. Works with `@warlock.js/web` pages (`dist/client/` next to `app.js`). Optional integrations the app does not declare (S3, database drivers, `jiti`, mail) stay lazy runtime imports with no `external` list, and native packages are copied to `dist/node_modules/<package>` automatically — "single bundle" is one JS file _plus_ `client/` and any native addons. The build prints the file count and size of `dist/`. Do NOT reach for it as the default: keeping deps external is right when you deploy the folder.
- **`esmShim: false`** — only if you are certain nothing in the graph is CommonJS. Leave it on.
- **`routeRegistrationTimeoutMs`** — the route-registration child may go this long without finishing a route module (the limit restarts after every module, so a large app that keeps progressing is not cut off). Increase it when one route module alone takes more than 30 seconds to import, for example on busy CI runners. The timeout error names the module and shows `routeRegistrationTimeoutMs: 120000` and `WARLOCK_ROUTE_REGISTRATION_TIMEOUT_MS=120000` as examples. `WARLOCK_ROUTE_REGISTRATION_TIMEOUT_MS` overrides this value for a build; invalid values warn and use 30,000ms.

⚠ **The trap this replaced.** Setting `packages: "bundle"` by hand used to produce a clean build whose process died on start with `Error: Dynamic require of "node:assert" is not supported`. The output is ESM; bundled CJS deps call `require(...)` and read `__dirname`, and neither exists in an ES module, so the bundler substitutes a throwing stub. **A green `warlock build` was not evidence the bundle ran.** `esmShim` now injects `createRequire(import.meta.url)` and friends automatically for any ESM build, so both `singleBundle` and a hand-written `packages: "bundle"` work. An existing hand-written `banner` is preserved — the shim is prepended, not substituted.

### What it preloads

Just `warlockConfig: true`. Build doesn't need the app booted — it reads `warlock.config.ts`, runs esbuild, writes the file. Fast.

### The build is all-or-nothing (5.2)

`warlock build` never writes into `outdir` while it works. It builds into a hidden **sibling** temp directory — `.<outdir-basename>.build-<12 hex>`, e.g. `./.dist.build-9f1c2ab40de7` next to `./dist` — and only when every step has succeeded does it promote that directory into place with a rename. Same volume, so the promotion is atomic.

Two consequences you can rely on:

- **A successful build leaves no stale files.** Promotion replaces `outdir` wholesale (the old one is moved aside, the temp is renamed in, the old one is deleted). A file that an earlier build emitted and this one did not is gone — it is not merged over.
- **A failed build leaves no usable `dist`.** The error path removes the temp directory and rethrows without ever touching `outdir`. A previous good `dist` is left exactly as it was; if there was none, none appears.

The last thing written into the temp directory before promotion is `.warlock-build.json`, a two-field marker:

```json
{ "status": "success", "builtAt": "2026-09-01T12:34:56.789Z" }
```

It exists so `warlock start` can tell a promoted build from a directory that merely looks like one.

### Where the bundle lands

```
<cwd>/<outdir>/<outFile>
└─ default: <cwd>/dist/app.js
```

`warlock start` uses the same `resolveBuildConfig()` helper to find the bundle, so the two commands stay in sync no matter how you override the config. If `build` and `start` disagree on where the bundle is, it's because `warlock.config.ts` is being read with different cwds — never the case in normal operation.

If the app uses `@warlock.js/web` page routes, a successful `warlock build` also writes `page-routes.manifest.json` next to the bundle (same `outdir`) — the snapshot `warlock routes:diff` compares the live dev surface against. See the `warlock-routes` topic (its `routes:diff` section).

## `warlock start` — run the production bundle

Spawns `node <entryPath>` as a child process, forwarding signals (SIGINT / SIGTERM). `entryPath` is resolved from the same `build` config that produced the bundle.

### It refuses a `dist` no successful build produced (5.2)

Before spawning anything, `start` looks for the `.warlock-build.json` success marker in `outdir`. Missing, unreadable, malformed, or `status !== "success"` all collapse to one refusal on **stderr**, exit code `1`:

```
✖ "dist" was not produced by a successful `warlock build` run (no build-success marker found). Run `warlock build` before `warlock start`.
```

The three cases that reach it are: never built; a build that failed before promotion; and a directory assembled or edited by hand. They are deliberately not distinguished — the answer to all three is the same command. Note this replaces the old behaviour where `start` ran whatever happened to be sitting in `dist/`.

### Behavior

```bash
npx warlock start                        # → spawns node --enable-source-maps dist/app.js
npx warlock start --inspect              # → spawns node --enable-source-maps --inspect dist/app.js
npx warlock start --max-old-space-size=4096  # → spawns node --enable-source-maps --max-old-space-size=4096 dist/app.js
```

### Deploy one build in parts

One production build can run as API, page, and background-worker processes.
Omit `--role` to run every role (the existing default); combine roles with a
comma-separated list:

```bash
npx warlock start --role=api
npx warlock start --role=web --sites=admin,storefront
npx warlock start --role=worker
npx warlock start --role=web,api
```

`--sites=a,b` is valid only with the `web` role and installs the listed site
keys' pages (shared non-site pages remain installed). Unknown roles, an empty
list, `--sites` without `web`, and unknown site keys fail boot rather than
silently serving the wrong traffic.

An API or web role binds HTTP. A worker-only process binds no HTTP port; it
loads worker work, starts queue workers and the scheduler there, and its
readiness banner reports `worker ready`. `warlock dev` always runs every role.

Inside application code, inspect the roles resolved at bootstrap:

```ts
import { Application } from "@warlock.js/core";

if (Application.hasRole("worker")) {
  // worker-only integration
}

Application.roles; // ReadonlySet<"api" | "web" | "worker">
Application.sites; // ReadonlySet<string> | undefined (undefined = all sites)
```

Everything you pass after `start` is forwarded to the spawned Node process. Use this to attach a debugger (`--inspect`), tune memory (`--max-old-space-size`), or pass any other Node flag without editing the command.

### Source maps

If `build.sourcemap !== false`, `warlock start` adds `--enable-source-maps` automatically. You see real `.ts` paths and lines in stack traces. If you set `sourcemap: false` in build config, source maps stay off in `start` too — the two configs are tied.

### What it preloads

Just `warlockConfig: true` — same as `build`. The actual app bootstrap happens inside the spawned child process, when the bundle imports and runs framework startup.

### Signal handling

- `SIGINT` (Ctrl+C) — passes through to the child naturally; both processes get it. The parent waits for the child to exit, then exits with the child's code.
- `SIGTERM` — explicitly forwarded to the child by the parent (Windows doesn't auto-propagate this one).

Means `docker stop` / `kubectl delete pod` works as expected: SIGTERM reaches the bundle, your graceful-shutdown hooks fire, then the parent exits.

### pnpm needs esbuild's install script allowed

pnpm 10+ will not run a dependency's install script unless the app names it. esbuild's script links its platform-native binary, and both `warlock build` and `warlock dev` shell out to that binary — so the app installs cleanly and then cannot build or start dev:

```
[ERR_PNPM_IGNORED_BUILDS] Ignored build scripts: esbuild@0.27.7
```

Where the approval goes depends on the pnpm version (measured with real installs):

| pnpm             | Approve esbuild in                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| 10.26+, 11, 12   | `pnpm-workspace.yaml`: `allowBuilds:` / `  esbuild: true`                                        |
| 10.5 – 10.25     | `pnpm-workspace.yaml`: `onlyBuiltDependencies:` / `  - esbuild`                                  |
| 7 – 9, 10.0–10.4 | `package.json`: `"pnpm": { "onlyBuiltDependencies": ["esbuild"] }`, and no `pnpm-workspace.yaml` |

```yaml
# pnpm 10.26 and later
allowBuilds:
  esbuild: true
```

pnpm 11 and 12 ignore `package.json`'s `pnpm` field and fail the install when the workspace file has only `onlyBuiltDependencies`, so keep `allowBuilds` there (listing both keys is fine). pnpm before 10.5 rejects a `pnpm-workspace.yaml` without a `packages:` field (`packages field missing or empty`), and adding `packages: ["."]` makes every later dependency add fail with `ERR_PNPM_ADDING_TO_ROOT` — so on those versions use the `package.json` field instead. `create-warlock` 5.30.0 checks the pnpm version and writes the right one, and `warlock add image` follows the same rule when it approves `sharp`.

`warlock add queue` and `warlock add bull-board` approve `msgpackr-extract` (installed with the queue) the same way.

`warlock dev` checks for esbuild's native binary before starting (as `warlock build` already did) and fails fast with `EsbuildBinaryMissingError`, naming the same fix, instead of surfacing an opaque low-level error later from inside the bundler.

Nothing else is needed for pnpm. Warlock never requires an app to declare a package it does not import: generated code is checked at build time against the app's own `dependencies`, so `warlock build` failing over an unfamiliar package name is a framework bug, not a missing dependency.

### Output streams — what a supervisor may trust

**A success line on stdout means the app is serving requests.** That is a contract, not a convention, and you can build a CI gate or a health probe on it.

| Stream     | Carries                                                                                |
| ---------- | -------------------------------------------------------------------------------------- |
| **stdout** | the started banner, and start failures. Nothing else.                                  |
| **stderr** | progress (`🚀 Starting production server...`), diagnostics, the application's own logs |

The started banner prints **only** when the running application reports a completed boot — not when the command starts, not when the child is spawned. A child that dies before reporting is a failed start: the failure is written to **both** streams (stderr for humans and log collectors, stdout so a supervisor greping for the banner finds a failure rather than silence), and `warlock start` exits non-zero **even when the child itself exited `0`**.

```bash
# a CI gate can be this blunt, and it is now correct
npx warlock start | grep -q "production server started"
```

### Reading a failed start (5.2)

The child is spawned with piped stdout/stderr and **every chunk is forwarded verbatim, live**, to the parent's matching stream. The application's own boot error is the thing you read — `warlock start` adds a summary underneath it, it does not replace it:

```
  ✖ warlock start failed — the server never finished booting
  the application process exited with code 1
  the cause is printed above, in the application's own output
```

The third line is conditional on the parent having actually seen child output. When the child produced none, it says so instead of pointing at something that isn't there:

```
  no output was captured from the application process — its cause did not reach this terminal
```

That distinction is the point of the change: an unhelpful "see above" printed above an empty terminal used to be the entire diagnostic.

**Port already in use.** The port is preflighted twice: once **before the early-phase connectors**, so a collision is reported without waiting for the database to connect, and again in the HTTP connector immediately before `listen()`, because a port can be taken in the seconds between the two. Either way the collision is named rather than surfacing as a raw `EADDRINUSE` from inside Fastify:

```
EADDRINUSE: Port 3000 is already in use on 127.0.0.1. Stop the dev server (or whatever
else is listening on port 3000) and run again, or start on a free port — e.g.
startHttpTestServer({ port: 3001 }).
```

**The process exits `78` (`EX_CONFIG`), and `warlock dev`'s supervisor treats that as terminal — it prints once and stops rather than restarting.** That code is the counterpart of `75`, which a worker uses to ask for a fresh process. The distinction is the point: a code error is worth restarting, and a _startup precondition_ — a port held by something else, a port value that is not a port, a boot validator that rejected — cannot change because we tried again six seconds later. Retrying one only reprints the diagnostic and then scrolls it away.

`EACCES` on the port is treated the same way as `EADDRINUSE` (a privileged port you may not bind is also "not available"); anything else the probe throws is rethrown untouched.

**A configured port is normalised before anything binds.** `env()` coerces a `.env` value to a number only when it round-trips exactly, so `HTTP_PORT=03999`, `" 3999"`, `+3999` and `1e3` all arrive as strings. They are resolved to a canonical integer first — used for the preflight, for `listen()`, and for the port reported to a supervisor — and a value that cannot become a usable port fails naming it. When the raw value was not already canonical, one line says so:

```
Configured http.port "03999" normalised to 3999.
```

### How readiness is reported

`warlock start` spawns the bundle with an IPC channel and sets `WARLOCK_BOOT_SIGNAL=1` on it. `Application.markBooted()` — which the production entry calls after the late-phase connectors (http, socket) are up — sends one versioned message and closes the channel:

```ts
{ type: "warlock:ready", version: 1, pid, at, environment, runtimeStrategy, bootDurationMs?, port?, roles }
```

Three consequences worth knowing:

1. **A queue worker with no http connector still reports.** Readiness hangs on a completed boot, not on a bound port. `port` is simply absent.
2. **PM2 receives its own readiness message (5.33.0+).** With an IPC channel and PM2's `pm_id` present, core sends `"ready"` after completed boot and leaves the channel open. Plain Node/Docker launches without IPC remain silent. `warlock start` takes priority when its handshake is present.
3. **A bundle built before 4.11.0 has no signal.** It starts and runs normally, and after ten seconds prints a note on **stderr only** telling you to re-run `warlock build`. An absent signal is never an error, never fails the run, and never kills a slow boot.

If you need the same fact inside the app, use `Application.onceBooted()` / `Application.whenBooted()` — the signal and your listeners fire from the same latch.

## `warlock pm2 init` / `reload` — optional production supervision

PM2 is operator tooling, never a core dependency. Install it separately and
put `pm2` on `PATH`. Generate from the app root with the target environment:

```bash
NODE_ENV=production npx warlock build
NODE_ENV=production npx warlock pm2 init
# package.json name=store, app.appName=api → store-api-production
pm2 start ecosystem.config.cjs --only store-api-production

# Deploy a fresh successful build, then reload only this app:
NODE_ENV=production npx warlock pm2 reload
NODE_ENV=production npx warlock pm2 reload --id 7
```

`init` reads app/http/socket config and resolved build paths without starting
connectors, bootstrap or prestart. It creates `ecosystem.config.cjs` exclusively;
an existing file is an error. It works without PM2 installed or a prior build.
The file runs the built entry directly, with an absolute `cwd`, Node interpreter
and source maps matching `build.sourcemap`.

The identity is `<project>-<app>-<NODE_ENV>`; project defaults to `package.json`
name (`@team/store` → `team-store`), app to `app.appName` or `app`, environment
to `NODE_ENV` or `development`. Use `--project store --app api` to override the
components, and repeat those overrides on reload. Components accept letters,
digits, `_` and `-`, starting with a letter/digit. Choose a combination unique
within the daemon; no patterns or broad selectors are supported.

```bash
NODE_ENV=production npx warlock pm2 init --project store --app api \
  --cluster --instances 2 --listen-timeout 60000
NODE_ENV=production npx warlock pm2 reload --project store --app api
```

Defaults: `exec_mode: "fork"`, `instances: 1`, `wait_ready: true`,
`listen_timeout: 30000`. `--cluster` opts into two workers by default;
`--instances` accepts a positive integer or `max`, only with `--cluster`.
Fork reload falls back to restart and may interrupt traffic. PM2 cluster reload
can replace workers while others serve, but a boot/readiness timeout can still
cause downtime. Keep both the PM2 daemon and app on Node 22.15+; cluster uses
the daemon's runtime.

`kill_timeout` equals the existing overall connector budget,
`app.shutdownTimeout` (default 10000ms), now typed on `AppConfigurations`:

```ts
import type { AppConfigurations } from "@warlock.js/core";

export default {
  appName: "api",
  shutdownTimeout: 20000,
} satisfies AppConfigurations;
```

Keep `http.gracefulShutdown.timeout` lower (e.g. 10000ms), with room for other
connectors, hooks and log flushes. PM2's kill timer covers the whole exit;
core's connector timer starts after app hooks and finishes before log flushing.
The generated comment and CLI output show the configured readiness URL (or an
unavailable notice for no HTTP, disabled health or ephemeral ports). PM2 itself
does not poll it. Use an external deployment probe.

Core emits `process.send("ready")` once at completed boot when PM2's `pm_id`
and IPC are present, after HTTP and the connectors have started. It never
disconnects PM2's channel. Socket-only apps also await the listener and reject
bind failures before completing boot. Rebuild with core 5.33+ before using `wait_ready`.
`listen_timeout` limits waiting for readiness; `kill_timeout` limits shutdown
before PM2's forced kill. Core handles PM2's default `SIGINT` gracefully.

With sockets enabled, cluster generation/reload refuse a missing
`socket.adapter` factory and require `socket.options.transports: ["websocket"]`
with WebSocket-only clients. The adapter handles broadcasts; polling still
needs sticky routing to each worker, which this generator does not install.
For polling, use individual fork listeners behind a sticky proxy or a custom
cluster primary. See the `wire-socket` topic. Avoid duplicating worker jobs
and in-memory sessions across HTTP workers.

`reload` requires a successful build marker, reads `pm2 jlist`, verifies **all**
exact-name matches against the app's absolute cwd and entry, then calls
`pm2 reload <numeric-id>` sequentially. `--id` narrows to one verified worker.
Foreign cwd/script, invalid selectors, offline cluster workers or cluster
workers without `wait_ready` are refused before reload. Reload uses settings
already registered in PM2; regenerate/reapply the ecosystem when they change.

On shared servers, inspect the current PM2 id and path before stopping:

```bash
pm2 list
pm2 show 7
pm2 stop 7
```

Repeat for each intended worker id. Never stop by pattern or broad name, and
avoid daemon-wide operations. PM2 ids are not OS PIDs and can change after an
app is deleted/recreated.

To put logger entries in PM2's captured stdout, configure
`src/config/log.ts` with `production: { channels: [new ConsoleLog()] }`
(`ConsoleLog` comes from `@warlock.js/logger`). Keep `time: false` and omit
`log_date_format` to preserve the logger's timestamp/module/action format.
Generated `merge_logs: false` keeps worker logs separate. PM2 JSON output wraps
captured text; it does not recover logger fields. Use `JSONFileLog` with a
distinct per-worker storage path for structured persistent entries.

Official references: [PM2 readiness/shutdown](https://pm2.keymetrics.io/docs/usage/signals-clean-restart/),
[cluster reload](https://pm2.keymetrics.io/docs/usage/cluster-mode/),
[Socket.IO multiple nodes](https://socket.io/docs/v4/using-multiple-nodes/).
Full docs: `docs/src/content/docs/v/latest/core/cli/pm2.mdx`.

## Runtimes — Node, Bun, Deno

| Command              | Node.js 22.15+     | Bun 1.4.3                     | Deno 2.9.7                    |
| -------------------- | ------------------ | ----------------------------- | ----------------------------- |
| `warlock dev`        | supported          | refused (exit 1, clear error) | refused (exit 1, clear error) |
| `warlock build`      | supported          | runs with a notice — use Node | runs with a notice — use Node |
| `warlock start`      | supported          | supported                     | supported                     |
| built entry directly | `node dist/app.js` | `bun dist/app.js`             | `deno run -A dist/app.js`     |

Build on Node, then start the same `dist/` (plus `node_modules` and `.env`) on any of the three:

```bash
npx warlock build                                                          # Node
NODE_ENV=production bun dist/app.js                                        # Bun, direct
NODE_ENV=production bun node_modules/@warlock.js/core/bin/warlock.js start # Bun, via the CLI (--role works)
NODE_ENV=production deno run -A dist/app.js                                # Deno, direct
NODE_ENV=production deno run -A node_modules/@warlock.js/core/bin/warlock.js start
```

- `warlock start` spawns the server with the runtime the CLI runs on (`process.execPath`), so the server runs on Bun/Deno whenever the CLI does. `bun --bun run start` works; plain `bun run start` runs the CLI on Node.
- Deno needs no npm-compat flag — it reads `node_modules` through the app's `package.json`. `-A` is what CI verifies.
- Pages render on Bun and Deno: both resolve `react-dom/server` to a build without `renderToPipeableStream`, so `@warlock.js/web` loads `react-dom/server.node` in that case (no change on Node).
- The versions above are pinned in `.github/workflows/runtimes.yml`; `packages/core/tests/acceptance/run-runtime-acceptance.mjs --runtimes=node,bun,deno` repeats the CI check locally.

A custom Node-only command can reuse the same guard:

```ts title="src/app/tools/commands/profile.command.ts"
import { assertNodeOnlyCommand, command, detectJavaScriptRuntime } from "@warlock.js/core";

export const profileCommand = command({
  name: "profile",
  description: "Capture a CPU profile (uses node:inspector)",
  preAction: () => {
    // Prints "warlock profile runs on Node.js only — this process is Bun 1.4.3." and exits 1 on Bun/Deno.
    assertNodeOnlyCommand("profile");
  },
  action: () => {
    const runtime = detectJavaScriptRuntime(); // { type: "node", version: "22.15.0" }

    console.log(`profiling on ${runtime.type} ${runtime.version}`);
  },
});
```

## Picking which mode you're in

`Application.environment` and `Application.runtimeStrategy` are separate axes:

| Mode            | `environment`      | `runtimeStrategy` | How                                   |
| --------------- | ------------------ | ----------------- | ------------------------------------- |
| `warlock dev`   | `development`*     | `development`     | preload force-sets `runtimeStrategy`  |
| `warlock build` | n/a (no app boots) | n/a               | only loads warlock.config.ts          |
| `warlock start` | `production`*      | `production`*     | usually set via `NODE_ENV` in the env |

`*` — `environment` follows `NODE_ENV`. The dev command doesn't force it, but the default in most projects is `development`. `start` doesn't force it either; deployments set `NODE_ENV=production` themselves.

If you need conditional behavior, branch on `Application.environment` (the orthogonal "what world am I talking to?" axis), not `runtimeStrategy` (the "how is the framework itself running?" axis). See the `use-app-context` topic.

## Common patterns

### Standard `package.json` scripts

```json title="package.json"
{
  "scripts": {
    "dev": "warlock dev",
    "build": "warlock build",
    "start": "warlock start"
  }
}
```

Now `npm run dev` / `npm run build` / `npm run start`. Standard Node hosting providers (Render, Fly, Railway, Heroku) recognize this layout.

### Production Dockerfile

```dockerfile
FROM node:22.15-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx warlock build

FROM node:22.15-alpine
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/warlock.config.ts ./
ENV NODE_ENV=production
CMD ["npx", "warlock", "start"]
```

Two-stage build trims `devDependencies` out of the runtime image. Keep `warlock.config.ts` in the runtime stage — `start` reads it to resolve the bundle path.

### Bundle into a different folder per environment

```ts title="warlock.config.ts"
import { defineConfig, env } from "@warlock.js/core";

export default defineConfig({
  build: {
    outdir: env("BUILD_OUT", "dist"),
    outFile: env("BUILD_FILE", "app.js"),
  },
});
```

CI sets `BUILD_OUT=build/<sha>` per pipeline. `warlock start` reads the same config and finds the bundle without any hardcoded paths.

**This recipe only started working in 4.11.0.** Before that, `warlock.config.ts` was evaluated _before_ any `.env` file was read, so every `env()` call in it returned its default — silently, under every command. If you copied this recipe earlier and concluded that `BUILD_OUT` was ignored, it was.

**Which file the value comes from is decided by `NODE_ENV`, and no Warlock command sets it.** `env()` reads `.env.<NODE_ENV>` when that file exists and falls back to plain `.env`. So:

```bash
warlock build                       # NODE_ENV unset → reads .env
NODE_ENV=production warlock build   # → reads .env.production
NODE_ENV=staging warlock build      # → reads .env.staging
```

That is deliberate: `build` and `start` do **not** force `production`. Forcing it would silently change which file an existing `NODE_ENV=staging` pipeline reads, and would have the framework overriding an operator's explicit choice at the moment of deployment. Set `NODE_ENV` in your Dockerfile, CI job, or process manager — the same place you already set it for `Application.environment`.

### Skip type-gen on machines without write access

```bash
npx warlock dev --skip-typings
```

Or persist it:

```ts title="warlock.config.ts"
import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  devServer: {
    generateTypings: false,
  },
});
```

Useful in a containerized dev environment where `.warlock/typings.d.ts` is read-only.

### Memory-tune the production process

```bash
npx warlock start --max-old-space-size=4096
```

Or via `NODE_OPTIONS` in the deployment env if you don't want to change the start invocation:

```bash
NODE_OPTIONS=--max-old-space-size=4096 npx warlock start
```

## Gotchas

- **`warlock dev` is persistent — `Ctrl+C` to stop.** The framework's `persistent: true` flag keeps the process alive after `action` returns. Same for `start`.
- **`--fresh` only deletes the manifest, not the transpile cache.** If you're chasing a stale-compile bug, `rm -rf .warlock/` clears everything. The manifest restoring is what `--fresh` solves.
- **`warlock build` does NOT run migrations.** Production bundles ship the migration files but don't apply them. Run `npx warlock migrate` against the production DB separately.
- **`warlock start` requires a build it can vouch for.** Since 5.2 it refuses any `outdir` without the `.warlock-build.json` success marker — a hand-assembled `dist/`, or one left behind by a build that failed, is rejected by that reason instead of being spawned and crashing halfway through boot. Run `warlock build` first.
- **Do not add `.warlock-build.json` to `.gitignore`-driven artifact pruning.** Stripping it from a `dist/` you ship makes `warlock start` refuse the artifact on the target host. Copy `outdir` whole.
- **`outdir` is the directory, `outFile` is the filename within it.** A common mistake is putting the full path in one and leaving the other default — you end up with `<full-path>/app.js` or `dist/<full-path>`. They concatenate.
- **`sourcemap: false` cascades to `start`.** Stack traces lose `.ts` precision. Keep sourcemaps on unless artifact size is a hard constraint.
- **`NODE_ENV` is not set by these commands.** The deployment env (your Dockerfile, CI, hosting provider) sets it. Forget it on a production server and `Application.isProduction` returns `false`, which flips cookie security, CORS, logging — silently. Always set `NODE_ENV=production` in production deployments.
- **`warlock dev` is Node only.** On Bun or Deno it exits 1 before doing anything; develop on Node and run only the production build on Bun/Deno.
- **`prestart` runs once on dev boot, not on reload.** If you're seeding test data in `src/app/prestart.ts`, it fires on `warlock dev` startup only. HMR reloads don't re-run it.

## See also

- The `write-cli-command` topic — author a custom CLI command + the rest of the built-in commands (migrate / seed / generate.* / add / storage.put / jwt.generate).
- The `configure-app` topic — `warlock.config.ts` shape and `defineConfig`.
- The `use-app-context` topic — `Application.environment` vs `Application.runtimeStrategy`.
- The `add-connector` topic — Early vs Late connector phases (why HTTP/socket boot late in dev).
- The `update-packages` topic — `warlock update` + the dev-server update notice (`devServer.checkForUpdates`).
- The `warlock-routes` topic — `warlock routes` / `warlock routes:diff`, the latter comparing live page routes against the manifest `warlock build` writes.

Oxlint config failures preserve both warning and error output; structured
diagnostics keep their specific message. Command failure messages contain a
bounded status/output summary, without the batch command line. Shutdown gives
workers up to 500 ms to exit and reap owned CLI children before forcing termination.

Source TypeScript health workers use the framework's JavaScript bootstrap to
register tsx inside each worker on Node.js 22.15 and Node.js 24. Registration
remains active for later TypeScript imports and lets native dependencies load
Node builtins through `createRequire`. Published JavaScript workers start
directly. Regression tests cover both paths without inherited loader hooks,
including configured declaration roots, source updates and deleted declarations.
