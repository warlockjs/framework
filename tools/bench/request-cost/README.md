# Request-cost bench

Measures how much **server CPU one request costs**, per request type, on a real production build of a Warlock.js
web app, next to a bare Fastify server doing the same work. It is the "before" and "after" table of every release
that touches the request path (T-310, 5.74.0 and 5.75.0).

Plain Node `.mjs`, no dependencies, Linux only (CPU time comes from `/proc`). It is not part of the pnpm workspace.

## Rules

- **Never run it against production.** `run.mjs` has no URL option: it starts `warlock start` and a bare Fastify on
  `127.0.0.1`, each in its own process group, and talks to nothing else. It refuses to start when either port already
  answers.
- **One bench at a time on a shared server.** The load generator saturates a core and the numbers are only valid on a
  quiet machine. Run the scripts through your resource wrapper (for example `heavy-run node run.mjs ...`); installs
  and builds are heavy too. Do not run two benches in parallel, and do not compare runs taken while something else was busy.
- The scripts stop only the two process groups they started (`process.kill(-pid)`, in a `finally` block and on
  SIGINT/SIGTERM). They never kill by name or port. If one is interrupted hard, look up the pids it printed
  ("started warlock (process group N)") and stop those groups yourself.

## What it measures

For every request type: CPU microseconds per request of the whole server process group (Warlock's supervisor and
worker), requests per second, and p50/p99 latency. Closed loop over keep-alive connections from one load-generator
process; each type is warmed up, then measured, in alternating rounds. The table keeps the round with the lower CPU
(rounds agree within about 10%). CPU per request is flat from 1 to 64 connections, so it is the number to compare;
requests per second and latency also depend on the load generator, and bare Fastify is limited by it.

| id                                         | Request type                                                                               | Bare Fastify column |
| ------------------------------------------ | ------------------------------------------------------------------------------------------ | ------------------- |
| `public-file`                              | `public/` file, 58 KB                                                                      | yes                 |
| `json`                                     | JSON route (about 500 B body)                                                              | yes                 |
| `raw-fastify`                              | plain Fastify route on Warlock's own server (global hooks, no router)                      |                     |
| `not-found`                                | 404 for an unknown API path                                                                |                     |
| `post-valid`                               | POST with schema validation, success                                                       |                     |
| `post-422`                                 | the same POST failing validation                                                           |                     |
| `asset-br`                                 | built Vite asset, `Accept-Encoding: br`                                                    |                     |
| `cache-hit`                                | `serverCache` page hit                                                                     | yes                 |
| `cache-hit-br`                             | the same hit with brotli                                                                   | yes                 |
| `data-cached`                              | page data request (client navigation), cached page                                         |                     |
| `data-uncached`                            | page data request, uncached page                                                           |                     |
| `html-only`                                | page with `hydrate: false`                                                                 |                     |
| `page-uncached`                            | hydrated uncached page (bare column renders a smaller page with `renderToString`)          | yes                 |
| `store-identity`, `store-gzip`, `store-br` | 74 KB server-rendered store page (260 product cards), 16 connections, identity / gzip / br |                     |

The difference `raw-fastify` minus bare is Warlock's global hooks and plugins; `json` minus `raw-fastify` is its
router and handler pipeline.

## Run it

```sh
cd tools/bench/request-cost

# 1. Scaffold and build the bench app (a few minutes, needs network for npm)
node setup-app.mjs --version 5.73.0 --log warn          # a published release
#   or the code in this checkout, see "Measuring this checkout"
node setup-app.mjs --local --log warn

# 2. Measure (about 5 minutes for all types at 2 rounds)
node run.mjs --label 5.73.0-warn --out results/5.73.0-warn.json

# 3. Compare two runs
node compare.mjs results/5.73.0-warn.json results/5.74.0-warn.json
```

`setup-app.mjs` puts everything in `~/.cache/warlock-request-cost-bench/`: the app in `wlbench/`, server logs in `logs/`,
results in `results/` unless `--out` says otherwise. The work dir must be outside every pnpm workspace, this
repository included: create-warlock leaves build approvals to an enclosing workspace, so pnpm 11 would refuse
esbuild's build script, and the script stops with that message. `--dir` changes the work dir for both scripts, so two
versions can sit side by side (`--dir /tmp/bench-5.73`). `--force` replaces an app that this script created.

`setup-app.mjs` does this: `npx create-warlock@<version> wlbench --stack=web --no-db --yes`, copies the bench routes
and pages in (`app-files/`: `/api/bench/json`, `/api/bench/raw-json`, and the pages `/bench/cached`, `/bench/plain`,
`/bench/htmlonly`, `/bench/store`), writes the 58 KB `public/bench/chunk.js`, sets the console log level
(`--log info|warn`, the production channel in `src/config/log.ts`) and raises the rate limit to 100 million requests
(it still runs, it just never answers 429), then runs `warlock build`. `bench-app.json` records what was built; its
fields go into every result file, and `compare.mjs` warns when two runs differ in log level or settings.

Useful `run.mjs` flags: `--only json,cache-hit` (ids from the table above), `--rounds`, `--warm-ms`, `--measure-ms`,
`--connections` (default 64), `--store-connections` (default 16), `--no-bare`, `--port` / `--bare-port`
(default 47321 / 47391). Measure at `--log warn` to see the framework, at `--log info` to see what a default scaffold
pays for its request log.

### Measuring this checkout

`--local` scaffolds from npm (`--scaffold-version`, default `latest`), then replaces every `@warlock.js/*` package the
app installed with a build of the package from this repository (pnpm `overrides` in the app's `pnpm-workspace.yaml`,
`file:` paths), and reinstalls. The packages must be built first, because their `package.json` points at `src/`.
`setup-app.mjs` looks for `<builds>/<package>/<version>` or `<builds>/<package>`, with `<builds>` defaulting to
`tools/release/builds/@warlock.js` and `<version>` the version in `packages/core/package.json`, and names every
missing one. Build with the release runner's builder, one package at a time (this is what the devtools preview's
`build-all.sh` does, in a copy of the repository so that nothing in the real one is rewritten):

```sh
cd tools/release
node node_modules/@mongez/pkgist/esm/cli.mjs build @warlock.js/<package> --bump <version> --no-publish --no-git --config pkgist.config.ts
```

The set is whatever the scaffold installed (its `@warlock.js/*` dependencies and theirs); the error message lists exactly what is missing. After
rebuilding a package, run `setup-app.mjs --local --force` again (pnpm copies `file:` packages at install time).

## Profile it

A CPU profile names where the microseconds go. Profilers are heavy on a shared server: get the owner's go-ahead
and run it through your resource wrapper with a small cap.

```sh
node profile.mjs --label 5.74.0-warn                       # json, cache-hit, post-valid, not-found, page-uncached
node profile.mjs --label 5.74.0-warn --only json --seconds 5
node profile.mjs --label 5.75.0-info --only public-file     # opt-in: the 58 KB `public/` file
WINDOW_MS=7000 node analyze-profile.mjs <work dir>/profiles/5.74.0-warn/json/<worker>.cpuprofile <requests>
```

`profile.mjs` starts `warlock start` once per scenario with `NODE_OPTIONS=--cpu-prof` (200 us sampling), warms up
for 2 s, then loads it for about 30 s in all (16 connections). Each scenario's folder holds two profiles, the
supervisor's and the worker's (the larger file), and `requests.json` holds the request counts. `analyze-profile.mjs`
keeps the last `WINDOW_MS` of load and prints self time by package and function and inclusive time of the
framework's frames, per request when given the request count.

## Reading the table

```
| Request | Bare CPU (us) | Warlock CPU (us) | Ratio | Warlock req/s | p50 (ms) | p99 (ms) |
| JSON route | 39 | 203 | 5.2x | ... |
```

- **Warlock CPU** is the number to move. Lower is better; the same work in bare Fastify is the floor.
- **Ratio** is Warlock over bare, only where bare serves the same thing.
- **req/s** is what one Warlock process sustained under the load, so roughly `1,000,000 / CPU` when the process is
  the bottleneck. **p50/p99** are under full load (64 connections), not idle latency.
- A "Warning" line under the table means a type answered something other than the expected status during the
  measurement (rate limit still on, a failing route): do not trust those rows. The preflight before the measurement
  fails the whole run when a type does not answer its expected status.
- `compare.mjs` prints CPU, req/s and p99 before and after with the change in percent (negative CPU change is an
  improvement). Compare runs made with the same `--log`, the same flags and on a quiet machine.

Reference, 5.73.0 at `--log warn` (T-310, 64 connections, one machine; your numbers will differ, the shape should not):
JSON route about 190-200 us (bare 35), cache hit about 280-300 us (bare 35), public file about 230 us, 404 about 220 us,
POST 270 us and 432 us when validation fails, uncached page about 580 us, store page identity / gzip / br 2.8 / 3.6 /
7.8 ms.

Release tables at the scaffold's default `--log info` (2026-12-18, same machine, 5.73.0 from npm against the 5.74.0
code built with `--local`; CPU microseconds per request, lower round of two):

| Request                              |    5.73.0 |    5.74.0 |      Change |
| ------------------------------------ | --------: | --------: | ----------: |
| `public/` file (58 KB)               |       298 |       202 |        -32% |
| JSON route                           |       281 |       184 |        -35% |
| 404                                  |       277 |       163 |        -41% |
| POST + validation / failing (422)    | 382 / 446 | 272 / 265 | -29% / -41% |
| page-cache hit / with `br`           | 362 / 344 | 240 / 241 | -34% / -30% |
| page data request, cached / uncached | 343 / 390 | 229 / 330 | -33% / -15% |
| hydrated uncached page               |       662 |       613 |         -7% |
| 74 KB store page, `br`               |     7,891 |     3,898 |        -51% |

5.75.0 (2026-12-18, `--log info`, 5.74.0 from npm and the 5.75.0 code built with `--local`, installed side by side
with `--dir` and run back to back on the same machine; bare Fastify stayed within 3 us between the two runs):

| Request                              |        5.74.0 |        5.75.0 |      Change |
| ------------------------------------ | ------------: | ------------: | ----------: |
| `public/` file (58 KB)               |           231 |           227 |         -2% |
| JSON route                           |           206 |           138 |        -33% |
| 404                                  |           176 |           109 |        -38% |
| POST + validation / failing (422)    |     283 / 293 |     222 / 233 | -22% / -20% |
| page-cache hit / with `br`           |     252 / 247 |     199 / 165 | -21% / -33% |
| page data request, cached / uncached |     248 / 357 |     162 / 234 | -35% / -34% |
| HTML-only page                       |           510 |           406 |        -20% |
| hydrated uncached page               |           628 |           459 |        -27% |
| 74 KB store page, identity / `br`    | 3,054 / 4,059 | 2,791 / 3,947 |   -9% / -3% |

Day-to-day load on a shared machine moves every row, bare Fastify included, by about 10%: compare runs taken back
to back (`--dir` keeps two apps side by side) and check the bare column before reading a small change.

## Files

| File                  | Role                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------- |
| `setup-app.mjs`       | scaffolds, configures and builds the bench app                                          |
| `run.mjs`             | starts the servers, runs every request type, prints the Markdown table, writes the JSON |
| `compare.mjs`         | two result files into a before/after table                                              |
| `bare-server.mjs`     | the bare Fastify reference server (started by `run.mjs`)                                |
| `profile.mjs`         | one `--cpu-prof` run per request type of the bench app                                  |
| `analyze-profile.mjs` | summarises a `.cpuprofile` per request                                                  |
| `lib.mjs`             | load generator, `/proc` CPU reader, process-group helpers                               |
| `app-files/`          | the bench routes and pages copied into the app                                          |
