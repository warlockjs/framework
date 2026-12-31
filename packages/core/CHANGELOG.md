# Changelog — @warlock.js/core

All notable changes to `@warlock.js/core` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). `@warlock.js/*` packages are released in lockstep — every package shares the same version number, so a version below may list only the changes that affected this package.

> ⚠ **Versioning: `@warlock.js/*` does not follow SemVer strictly — breaking changes may ship in a minor.** This is a deliberate decision, not an oversight: the framework is pre-adoption and the cost of a major per behaviour fix currently outweighs the benefit. **Pin an exact version or a tilde range (`~4.13.0`) if you need to opt into changes rather than receive them.** Every breaking change is marked **BREAKING** in its entry and summarised in an _Upgrading_ section at the top of the release. **This policy will change once the framework has consumers beyond its author.**

## 5.79.3

### Changed

- `@warlock.js/core` asks for `@mongez/http` 3.5.3 and `@mongez/localization` 3.6.1. `warlock add` installs `@mongez/http` 3.5.3, `@mongez/react-form` 4.1.1 and `@mongez/react-localization` 3.6.1.

## 5.79.2 - 2026-12-31

### Changed

- `guardWrappers` in `.warlock-check.json` also accepts a public-route helper, or the name of a function that registers routes for its callers to wrap. Listing a name switches `WL9006` off for those routes.
- A request log body that is cut before it was fully read ends with `…[truncated, more than N bytes]`.
- `glob` is updated from 14 to 15, which fixes two published security advisories (GHSA-ph72-6qx5-m2gq and GHSA-w4g8-mp59-hhc3).

### Fixed

- `warlock build` applies the JSX settings of `tsconfig.json` to files imported through a wildcard path alias. An alias-imported `.tsx` no longer fails in production with `React is not defined`. A `jsx` option under `build` still wins for those files.
- The request log no longer copies and redacts a whole large request or response body before cutting it: it stops reading items and keys once `maxBodyBytes` is passed. A single long string is still redacted in full.
- With `tests.lifetime: "worker-isolated"`, module translations stay registered from one test file to the next, with or without a test server.
- `warlock check` no longer reports `WL9008` for a record id such as `{ otpId: otp.id }`.
- `warlock check` no longer reports `WL9006` for routes in a local function that is only used from guarded places, for example `guarded(() => notificationRoutes())` or `guarded(notificationRoutes)`.

## 5.79.1 - 2026-12-28

### Changed

- `warlock generate form` writes the schema inside a feature: `src/app/<module>/schema/<name>.schema.ts` with `--module`, and `src/app/<name>/schema/<name>.schema.ts` without it. It used to write to `src/shared/schema`. Files generated earlier stay where they are and keep working. A schema that already exists is kept; `--force` replaces it.

### Fixed

- Generated forms, filters and CRUD actions pass unique IDs, names and labels to the starter controls in both UI kits. A form reuses the fields of an existing schema and preserves it when you regenerate the UI.
- You can generate a module after creating a standalone form in its schema folder.
- Both UI kits and the Mantine starter root follow the app formatter. The Git diff and directory link tests work with Windows line endings and standard directory permissions.

## 5.79.0 - 2026-12-28

### Added

- The offline notes bundled with `warlock release-notes` include the `fs.sync` examples, when to use async IO and the filesystem requirements for exclusive writes.

## 5.78.0 - 2026-12-24

### Upgrading

- `deleteMany({})` on a repository throws. Run `npx warlock upgrade --from 5.77 --to 5.78.0`: it rewrites these calls to `deleteAll()` and lists the ones whose filter can be empty.

### Added

- `repository.deleteAll()` deletes every record, one by one: model events fire, the delete strategy and global scopes apply, and the cache is cleared.
- `warlock upgrade` has a `repository-delete-all` step for the change below.

### Changed

- **BREAKING** `deleteMany({})` on a repository throws a `TypeError` before a record is touched, instead of deleting every record. A filter built from optional values no longer empties a table when none of them is set. Use `deleteAll()` to delete every record (codemod `repository-delete-all`). `updateMany({}, data)` is unchanged.

## 5.77.1 - 2026-12-24

### Upgrading

- `updateMany()` and `deleteMany()` throw a `TypeError` for a filter they cannot apply (`undefined`, `null`, a string, a number, an array) and for a callback that adds no condition. These calls used to touch every record. To match every record, pass `{}`.
- An `orWhere()` inside `newQuery().where(callback)` no longer reaches past the callback, so a query that relied on that returns fewer rows.

### Fixed

- `deleteMany(callback)` and `updateMany(callback)` on a repository ignored the callback and deleted or updated **every** record. The callback now filters the records, and the parameter is typed (`BulkFilter`) instead of `any`.
- `newQuery().where(callback)` adds its conditions as one group. An `orWhere()` inside the callback used to escape every earlier condition, a tenant or owner check included.
- The parameter of a `newQuery().where((query) => ...)` callback is typed; strict projects had to annotate it.
- `sum()`, `avg()`, `min()`, `max()`, `groupBy()` and `aggregate()` work on a repository with a default `orderBy`; PostgreSQL refused the query. `groupBy()` keeps an order the caller passes.
- The same methods ignore a default `select`. It made PostgreSQL refuse the query, and on MongoDB `sum()` returned `0`.
- `groupBy()` with a caller's `orderBy` on a grouped field or an aggregate alias returns the rows in that order on MongoDB too.
- The repositories docs said `updateMany()` and `deleteMany()` skip model events and leave the cache stale. They save or destroy each record, so events fire and the cache is cleared.

## 5.77.0 - 2026-12-23

### Upgrading

- After `response.setLocale()`, the `warlock.locale-preference` cookie holds the chosen language, and it outranks a `locale` request header. A client that keeps cookies and also sends that header gets the cookie's language; `?locale=` still wins over both.
- `FixtureContext` now has a required `worker` number. Code that builds this type by hand must add it.

### Added

- `warlock check` warns (`WL9031`) about a `routes.ts`, `main.ts`, `worker.ts`, event listener, locale or command file that sits where the framework never loads it and that no file imports, and names the folder that loads.
- `warlock e2e --app-env-file <path>` and the repeatable `--env KEY=VALUE` choose the env file or single variables (the database, say) for one run.
- `warlock e2e --workers <n>` runs that many specs at once. `{worker}` in an `--env` value becomes the worker number, which the app also receives as `WARLOCK_E2E_WORKER` and the fixture context as `worker`. Specs that share one database need one worker, or a database per worker.
- A CLI command option can be declared `repeatable: true`; every value arrives in the action's `repeated`.
- `warlock check` warns when a service or controller calls a model directly (`WL9028`), when a repository does not extend `RepositoryManager` (`WL9029`) and when a repository method only repeats a built-in (`WL9030`). Warnings only: the exit code does not change. Each rule lists its first 10 warnings and sums up the rest; set `maxRuleFindings` in `.warlock-check.json` to change that (`0` lists all), and `rules` to turn a code off.

### Changed

- **Testing docs: coverage with `tests.lifetime: "worker-isolated"`.** It now says why Vitest's main process needs more memory on such a run and which settings avoid running out of heap.
- Examples in the `use-repository`, `encrypt-data`, `hash-password` and `wire-socket` skills and in the core recipe and guide pages read and write through a repository. A controller may call a repository for one plain read or write; anything with more than one step lives in a service.
- The password-rotation example calls `user.save({ merge: { password } })`, and the CRUD recipe's repository examples use `filterBy` and `defaultOptions` as plain objects.

### Fixed

- `warlock e2e` no longer fails the final phone capture of a run that ends on a JSON, text or image response. The message for a page that lays out too wide on a phone now says to add a viewport meta tag.
- `response.setLocale()` now keeps the language on the next page. The `locale` cookie is written for the whole site (`Path=/`) instead of the request's folder, lasts one year (`web.localePreference.maxAge` changes it), and the `warlock.locale-preference` cookie is set to the new language instead of being cleared. `http.cookies.options` still wins for the `locale` cookie.
- The test request helpers (`testPost`, `testPut`, `testPatch` and the clients) send `FormData`, `Blob`, `URLSearchParams`, `ArrayBuffer`, typed arrays and streams unchanged, instead of turning them into JSON. A file upload now arrives as `multipart/form-data`.
- `MailConfigurations` and `MailersConfig` accept `sendInDevelopment`, and SMTP configurations accept `pool`. Both already worked but did not type-check.
- The description of `request.authorizationValue` now says what it returns: the credential without its `Bearer` or `Key` scheme.
- `warlock e2e`: `page.waitForNetworkIdle()` no longer times out on a request still in flight when the page navigated to another document, on a frame removed while loading, or on a web worker's script. The browser never reports those as finished to the page.
- `warlock generate.module` writes a create service that calls the module's repository instead of the model, so a generated module raises no `warlock check` repository warning.
- The `use-repository` skill and the repositories docs page no longer send services to `Model.query()`; a query the built-ins cannot express goes in a repository method. They also say when the repository hooks run: on its own `create()`, `update()` and `delete()`.
- Restoring a soft-deleted record (`Model.restore()`, `restoreAll()`) now clears the repository cache, so cached reads that hid the row no longer keep it hidden.

## 5.76.0 - 2026-12-19

### Added

- `ResponseStatus` gains `REQUEST_TIMEOUT` (408), `GONE` (410), `UNSUPPORTED_MEDIA_TYPE` (415), `NOT_IMPLEMENTED` (501), `BAD_GATEWAY` (502) and `GATEWAY_TIMEOUT` (504).
- `HttpStatusCode`: a type listing every standard HTTP status code from 100 to 599.

### Changed

- A handler's `responseSchema` (`ResponseSchema`) is keyed by `HttpStatusCode` instead of the `ResponseStatus` enum, so any standard status can be declared (410, 502 and 504 no longer fail with TS2353); a number that is not a status code is still a type error, and `ResponseStatus` members stay valid keys.
- The OpenAPI document describes every standard status code with its reason phrase (410 "Gone", 502 "Bad gateway", 504 "Gateway timeout"); an unknown code still reads "Status <code>".
- `CdpConnection.command()` takes an optional `sessionId` to address a child target, and `CdpConnection.on()` listeners receive the event's `sessionId` as a second argument.
- The client-IP lookup reads `http.trustProxy` and `http.realIpHeader` once and again only when config changes, instead of on every request.
- A route decides whether its URL is excluded from the request log once per URL instead of on every request, and skips the check while no exclusion is registered.
- The request id release, the request summary line and the connection drain tracker share one `close` listener per response instead of adding one each.

### Fixed

- `public/` files (fonts, images, `favicon.ico`) no longer make Node print `MaxListenersExceededWarning` on every request: a file response carries 5 `close` listeners instead of 9 (6 instead of 11 with `@fastify/multipart`'s own listener), and the `public/` route no longer hands the Fastify `Reply` back to Fastify.
- `warlock check` WL9021 and WL9025 no longer treat a plain type as a model: a `type` or `interface` named like a model, declared in the file or imported from a file that exports one (re-exports followed), gives no error and `--fix` leaves its reads alone.
- `WL1010` is printed once per `locales.json` file, naming every ignored locale code and how many entries carried it, instead of once per key and locale.
- e2e: sandboxed and cross-site iframes (which run in their own browser process) no longer leave their document request pending, so `waitForNetworkIdle()` and `runE2E` no longer time out on pages that embed them. Their requests, console output and failures are observed, and `mockRequests()` and `setExtraHeaders()` apply inside them, including mocks set after the frame loaded.
- e2e: `waitFor({ selector, text })` passes when any visible element matching the selector contains the text, not only the first match.

## 5.75.0 - 2026-12-18

### Upgrading

- A request that throws after its 5xx error record was written now writes its `Completed Request … threw` line at `debug` instead of `error`. The error record and the request's 5xx summary line still report the failure at `error`. Update log alerts that matched the `threw` line.

### Added

- The request log's per-request caps are config keys under `http.logging.requests.limits`: `maxScopes` (default 5000), `maxLogs` (200), `maxPhases` (100), `maxContextBytes` (2048), `maxMessageLength` (2000), `maxDepth` (8) and `nPlusOneThreshold` (5).
- `http.rateLimit.errorLogInterval` (milliseconds, default 60000, `0` logs every failure): how often a failing shared rate-limit store is logged.
- `http.idempotency.maxKeyLength`, and the `maxKeyLength` option of the idempotency middleware (default 255): the longest accepted `Idempotency-Key`.
- `uploads.images` keys: `sweepInterval` (seconds, default 60), `maxVariantDimension` (pixels, default 8192), `overlapChecksLimit` (default 64), `orphanTempAge` (seconds, default 3600) and `emptyGenerationGrace` (seconds, default 300).
- `updateMany(filter, data, { batchSize })`: how many records one batch loads and writes (default 500).
- `maxSelfDepth` on a resource (`static maxSelfDepth` or `defineResource({ maxSelfDepth })`, default 10): how deep a resource may render itself.
- `getConfigVersion()`, a number that changes whenever config may have changed, so a value derived from config can be kept until then; `invalidateConfigReads()` marks a change made by writing into `config.list()`.
- An invalid value for any of the keys above throws a `TypeError` naming the key and the value received.

### Changed

- Faster request handling: the settings every request reads (`http.log`, `http.logPhases`, the locale list, the input limits, `http.cookies.json`, `http.middleware`, the request-id header) are read from config once and re-read only when config changes. Request ids are released when the response closes, CSP nonces come from a pooled random buffer, and a route with no middleware or validation no longer creates a promise per step.
- Faster responses: security headers, the client-IP lookup, `Response.send` event dispatch, the JSON error formatter and the compression hook do less work per request. Responses are unchanged.
- `ImageVariantsConfigError` now extends `TypeError`.

### Fixed

- The translation scanner counts `t("key")` calls where `t` is destructured from typed props, for example `({ t }: { t: Translate })` or `({ t }: Props)` when `Props` is declared in the same file.

## 5.74.0 - 2026-12-18

### Upgrading

- Request logging changed (see **BREAKING** below). A request now writes one summary line when it completes (`GET /orders 200 12ms [id]`): `info` for most statuses, `debug` for 404 and 422, `error` for 5xx. The `Starting Request` / `Completed Request` lines are `debug` and appear only while `http.log` is on, files served by `router.file()` (including `public/`) write no line unless they fail with a 5xx, and failed validation no longer writes a `warn` and an `error` line. Update log alerts or scrapers that matched the old lines.
- Request ids are now 32 lowercase hex characters (they were 32 mixed-case letters and digits). Code that checks the format of `request.id` or the `X-Request-Id` header must accept the new one. `http.requestId` is read once per process: restart the server after changing it.

### Added

- `http.compression.brotli` takes `{ quality, window }` besides `true` / `false`: the brotli quality (0-11, default 4) and window (`lgwin`, 10-24, default 18) of responses compressed on the fly. An invalid value fails the boot with a `TypeError` naming the key.
- The test request helpers (`testGet`, `testPost`, `testPut`, `testPatch`, `testDelete`, `testRequest`, `createTestRequestClient` and `actingAs`) take a `host` option, or honour a `headers.host`, so an integration test can reach a host-routed site. They still return a standard `Response`.

### Changed

- **BREAKING (log output)** One summary line per request at a level that follows the status: `info`, `debug` for 404 and 422, `error` for 5xx (a 5xx wrote no summary line before). The per-request `Starting Request` / `Completed Request` lines moved to `debug` and are written only while `http.log` is on; a handler that throws still writes its `Completed Request … threw` line at `error`.
- **BREAKING (log output)** Files served by `router.file()` and its relatives, including every `public/` file, write no request log line unless they answer 5xx.
- Failed validation no longer writes `warn` "Schema Validation failed" and `error` "Validation failed"; both are `debug` progress lines. The request's 422 summary line records the failure.
- Request ids come from Node's pooled random source (`crypto.randomUUID()` without dashes, 32 lowercase hex characters), which is far cheaper than drawing fresh random bytes per request. `http.requestId` is read once per process.
- `router.file()` and `router.files()` accept the `{ cacheTime, immutable, … }` options of `response.sendFile()` as well as a number of seconds.

### Fixed

- Brotli responses compressed on the fly no longer allocate Node's default 4 MB window each: the window defaults to 256 KB and shrinks further when the body size is known. A 74 KB streamed page went from 7.8 to 3.8 ms of CPU, with the same output size.
- A route that answers through `response.success()` (or any other send) no longer makes Fastify build and log an "already sent" error on every request.
- Reading a missing cookie, or a plain-string cookie, no longer throws and catches a `SyntaxError`; only JSON-looking values are parsed.
- A `t(...)` call counts as a translation lookup only where `t` is bound to a translator (from `useTrans()`, an import of `t` or `trans`, a copy of `trans`, or a parameter typed `Translate`, `Translator`, `TFunction`, `TranslateFunction` or `typeof trans`). A local helper or callback parameter named `t` no longer marks the page as using dynamic keys, and files under `node_modules` and minified files are skipped, so such pages stop shipping every translation group.
- `Serialized` / `PageProps` keep a loader row with string `name` and `message` fields (for example a contact message) as a plain object instead of typing it `never`; only real `Error` instances are treated as opaque.
- The boot warning about v4 positional route handlers no longer lists every web page route.
- The first `testGet()` in a Vitest integration test no longer fails when a page setup imports an app service that uses extensionless imports or a TypeScript `enum`: under the test runtime, Vite evaluates app modules.
- `warlock migrate --sql` describes its output as SQL files in migration order (it never sorted them by phase).

## 5.73.0 - 2026-12-16

### Added

- `warlock update` refreshes unchanged Create Warlock project skills from the installed core. It lists customized files for review and preserves deleted files and agent settings. Use `--no-skills` to opt out or `--skills-only --diff` for an offline preview.

### Changed

- Raises the minimum for `@fastify/cookie` (11.1.5), `@fastify/cors` (11.4.3), `@fastify/rate-limit` (11.3.0), `@mongez/config` (1.2.3), `find-my-way` (9.10.2) and `mime` (4.1.2), and moves the pinned `axe-core` to 4.14.1. The accepted major of each stays the same.

### Fixed

- `warlock check` and `warlock explain WL9024` now recommend unit specs under `src/`, including `src/app/<module>/tests/`. The warning skips helpers and fixtures without a test suffix. The testing and conventions skills use the same module layout.

### Security

- `warlock add mongodb` uses `mongodb@~7.9.1` when adding the driver. Existing driver declarations stay in place.

## 5.72.0 - 2026-12-15

### Added

- `warlock performance.analyze --traces` combines production build reports with local JSON or JSON Lines samples. It reports per-phase p75 and p95, cache outcomes and recommendations for loaders, queries, serialization and hydration.
- Web prerender builds can run the production HTTP connector in an isolated process without binding a port. Client budget reports recognize island entries.

## 5.71.0 - 2026-12-14

### Added

- `warlock performance.analyze` reads a web build report and shows each page's assets, payload estimates, loader levels and opportunities to reduce client work. Use `--page`, `--failed` or `--json` to narrow the report.

### Changed

- Relative JavaScript budgets use the lightest hydrated page, so an HTML-only page with zero client JavaScript keeps existing limits intact.

### Fixed

- A browser spec that leaves the initial `about:blank` empty skips automatic final viewport captures. Filtered Grimoire scenes can finish without a false mobile overflow failure.

## 5.70.1 - 2026-12-14

### Fixed

- Development: the translation-usage file cache stamps each file with its modification time, change
  time, size and inode, read as exact integers, instead of modification time and size alone. A
  rewrite that keeps the size and puts the old modification time back, or a file replaced through a
  rename, is read again by the next walk instead of serving its old keys. Unchanged files are still
  not re-read, and a test no longer needs `resetTranslationScanCache()` for such a rewrite.

## 5.70.0 - 2026-12-14

### Changed

- Development: translation usage analysis keeps one scan per source file, shared by every page and
  reused while the file's modification time and size are unchanged. A second page that shares a
  layout and components reads only its own file, and after a save only the saved file is read and
  parsed again. On a synthetic graph of 1,000 shared files, the second page's walk falls from 1,003
  file reads (74 ms) to 1 (13 ms). The keys found are unchanged, and the production build's translation manifest uses
  the same cache. `analyzeTranslationGraph` accepts optional `scanFile` and `readSetupDeclaration`
  hooks (types `TranslationFileScan` and `TranslationSetupDeclaration`), and
  `resetTranslationScanCache()` clears the cache, for a test that rewrites a file with the same size
  and timestamp.

## 5.69.0 - 2026-12-11

### Added

- Browser e2e: `buildTimeoutMs` bounds the production build on its own, separately from
  `startupTimeoutMs`, which now bounds only the wait for the readiness response and starts when the
  app starts. An app that sets only `startupTimeoutMs` keeps its old behaviour, that value bounding
  both phases. **The build phase is more permissive by default:** `buildTimeoutMs` defaults to 120
  seconds, where the single budget defaulted to 30. A timeout error now names the phase it ran out
  in.
- Page budgets accept a limit relative to the lightest route: `{ overLightestRoute: "10kb" }` next to
  an absolute `"150kb"`, in `build.budgets.page` and `build.budgets.pages`, for `js` and `css`. It
  resolves at every build to the smallest first-visit total of that type across all built routes plus
  the margin, so a limit written as "the shared baseline plus 10kb" stays that as the baseline grows.
  `build-budgets.json` records the measured `floor` and each page's resolved `limit`.
- `build-budgets.json` carries the outcome of the build that wrote it, as `build: { status: "passed"
  | "failed", at, error? }`. A failed build's own report is written beside the restored one as
  `dist/build-budgets.failed.json`, so the pages that failed are inspectable while
  `build-budgets.json` keeps describing the build that is actually in `dist`. A build that passes
  deletes a previous attempt's file, and a report marked `failed` is never used as a delta baseline.
- `warlock release-notes` reads releases newer than the installed core. `--host <https address>` (or
  `WARLOCK_RELEASE_NOTES_URL`; the flag wins) points it at another host serving the same JSON. When
  the configured host has no entry for a version asked for with `--version`, or cannot be reached,
  the command reads that release's summary from the published `@warlock.js/core` package
  (`source: "npm"` in `--json`). **That fallback fetches from a third-party CDN,
  `https://cdn.jsdelivr.net`, which the CLI did not contact before**; `--offline` skips the host and
  npm, and a `--from` range is never filled from npm. When no source has the version, the error names
  each one it tried, with its reason, and what to do next.

### Changed

- The ten largest modules in `build-budgets.json` are gzip bytes, the same unit as the page totals
  and the budgets, instead of raw rendered bytes — the mixed units are what made a module look like
  most of a page it was a few percent of. The report states the unit (`moduleCompression: "gzip"`)
  and carries the caveat with it (`moduleSizeNote`): a module gzipped on its own compresses slightly
  worse than inside its chunk, so module sizes are a ranking, not an exact share. The budget table
  and violation messages name the unit too. A report written before this release has no
  `moduleCompression` and holds raw bytes.

- Browser e2e: the whole-run timeout error (the spec's `timeoutMs`, default 120 seconds) says that the budget covers
  the build, the app start, the browser and the spec body, and that the phase budgets cannot exceed it. The option is
  documented the same way: an app with a slow build raises `timeoutMs` as well as `buildTimeoutMs`.

### Fixed

- Browser e2e: `page.click` no longer scrolls the page before clicking a target that is already
  fully visible. It scrolls with `block: "nearest"`, so a button in a sticky header leaves the
  document scroll untouched, while an off-screen target is still scrolled into view. Any check on
  scroll position around a click was unreliable before this.
- Browser e2e: a mobile viewport whose document still reports a wider layout width after the switch
  fails the step, naming both widths and why (a document loaded before the switch, or one with no
  viewport meta tag, keeps its old layout width), instead of being asserted and screenshotted at the
  wrong width.
- Browser e2e: a build or startup timeout says the process was still running when the budget ran
  out, rather than reporting a failure, which read as a contradiction next to an app build script
  that had printed its own success line first.

## 5.68.0 - 2026-12-09

### Changed

- The documentation site moved to `https://warlockjs.dev`. `warlock release-notes` reads `https://warlockjs.dev/release-notes.json` and trusts only that host, and the CLI, error-code and doctor messages link to the new address.

## 5.67.0 - 2026-12-07

### Upgrading

- `request.path` no longer contains the query string. Code that read the query from it (for example `request.path.split("?")[1]` or a key built from `request.path` to tell `?page=1` from `?page=2`) must read `request.url`.

### Changed

- **BREAKING** `request.path` now returns the pathname only, with no query string or hash (an empty value becomes `/`), so `/settings?locale=en` and `/settings` compare equal and a path can be matched against a route or an allowlist entry directly. `request.url` still includes the query string (`/settings?locale=en`). Code that read the query from `request.path` must read `request.url` instead. `request.fullUrl` keeps the query string.

### Fixed

- `warlock build` no longer empties the `dist/client` a running server serves. Connector `emit` hooks (the web client bundle) now write into the same temporary folder as the server bundle, and one rename publishes both, so a server started from the previous build keeps finding its client files until it is restarted. A failing `emit` leaves `dist` untouched. `emit` hooks receive the temporary folder as `context.options.outdir`.

## 5.66.0 - 2026-11-29

### Added

- `warlock doctor` runs a `page-cache` check: it warns when a page route uses the server page cache on a shared cache driver (redis, pg, file) with no page cache namespace, and names the fix (`pageCache.namespace` or `PAGE_CACHE_NAMESPACE`). It is silent in apps without web pages or `serverCache` routes.

## 5.65.1 - 2026-11-26

### Fixed

- An app `http.errorResponse` formatter no longer rewrites web data replies. A reply to a request carrying the `x-warlock-data` header (client navigations, `refresh()` and JavaScript `<Form>` submits) now reaches the browser untouched, so a failed page action's 422 `{ actionData }` arrives in `useActionData()` instead of the app's error envelope, and the data 404 and loader errors on a client navigation keep their own format. JSON API errors are still formatted.

## 5.65.0 - 2026-11-26

### Added

- Route option `rawBody: true` keeps the exact request body as `request.rawBody` (a `Buffer`) and `request.rawBodyText()`, so webhook signatures can be verified over the bytes the sender signed. It works in production and in the dev server, and body limits still apply.
- The `http.errorResponse` context now carries `request` (the Warlock request the reply answers) and `error` (the thrown value), so a formatter can capture 5xx failures with their route, method, user and request id. Both are `undefined` for replies sent before routing.
- `useHashedPassword({ keepHashes: true })` stores a value that already is a bcrypt or scrypt hash as it is (seeding, imports) and hashes everything else; `isPasswordHash(value)` and the `HashedPasswordOptions` type are exported.
- `warlock doctor` warns (`WL9106`) about a `*.migration.ts` file under `src/app` that `warlock migrate` would never run.
- `createTestHttpServer({ web: true })` starts the app's web connector on the test server, so pages render next to API routes; the per-worker server of the request helpers sets it.
- `warlock e2e` starts the disposable app with the app's `.env.e2e` (else `.env`) as the base of its environment, sets `WARLOCK_E2E=1`, and takes an `envFile` option (a path inside the app, or `false`) on the app fixture.

### Changed

- The request helpers' per-worker server also serves web pages, from the worker's own database, so `warlock add test` no longer generates `src/test-global-setup.ts` or a `globalSetup` line for a web app. An app that still has them keeps working; delete both to move to the worker servers.
- `setupTest({ importModule })` loads the app's `main.ts` files right after boot, once per worker, so a service spec that sends no request sees what the mains register. A `main.ts` that throws now fails `setupTest()`.
- `warlock add test` writes a header sentence at the top of the generated `src/test-runner.ts`.
- The e2e browser starts with `--no-sandbox` when the process runs as root, unless `browser.args` already carries `--no-sandbox` or `--enable-sandbox`.
- Documented that dotted query keys (`createdAt.from=…`) become nested objects while JSON bodies keep their keys as sent.

### Fixed

- A failure while a production build boots (`warlock start`, `node dist/app.js`) now exits non-zero after it is logged, instead of leaving a process that is up but serves nothing. Errors after boot, and in the dev server, are still only logged.
- After an unhandled error the dev server survives, `warlock dev` prints `⚠ dev is still running after an unhandled error` instead of `✖ dev failed`.
- `collectFiles()` gives a migration under `models/<name>/migrations/` the `migration` role instead of `model`, so Grimoire no longer reports it as a file no flow reaches.
- `warlock migrate` discovers migrations in `models/<name>/migrations/` folders at any depth below `src/app` (for example `ai/capabilities/models/tool/migrations/`), not only one level down; `<module>/migrations/` is still read.
- `warlock add queue` (and `warlock add bull-board`) under pnpm approves the install script of `msgpackr-extract`, which the queue installs, as `warlock add image` does for `sharp`; pnpm 11+ no longer fails the install.
- The e2e spec for a covered click no longer depends on wall-clock time, so it passes on a loaded machine.

## 5.64.0 - 2026-11-23

### Added

- A command whose preload sets `tolerant: true` runs even when a preload step fails (a config file that throws, a bootstrap that cannot finish). The error is printed as a warning and reaches the action as `preloadError`; without the flag a failed preload still stops the command with exit code 1. `warlock inspect` uses it and lists the failure as a report warning.
- `collectFiles()` takes `files`: project-relative files read next to the folders in `dirs`, such as a mobile app's `App.tsx` and `index.ts`.
- `recommendedTestWorkers()` stays within the number of test databases when `WARLOCK_TEST_DATABASES` is set (or a count is passed as its third argument).
- The database cache driver finds the unique index on `key` once (the one `cacheMigration` creates) and writes with one upsert when it exists. `upsert: true` forces the upsert, `upsert: false` keeps the read first, and with no index it logs a one-time hint naming `cacheMigration` and `upsert: true`.
- Browser tests (`warlock e2e`) can fake the server: `page.mockRequests(rules)` answers matching requests with a fixed status and body, or fails them as unreachable, until `page.clearMocks()`. `page.setExtraHeaders(headers)` sends headers with every request of the page. New `MockRequestRule` type.
- `warlock add grimoire` writes `/grimoire/screenshots/captured/` into `.gitignore`: the last captures of `@shows` scenes are not committed.

### Changed

- The test request helpers (`testGet`, `testPost`, `actingAs`, ...) send to an HTTP server that starts in the same Vitest worker on the first request of a test file and closes with the file. It reads the worker's own database `<name>_<worker id>`, and mail, jobs and other fakes record in the worker. A port published by `startHttpTestServer()` in a `globalSetup` still takes precedence (that server runs in the main process and reads worker 1's database). In an API-only app `warlock add test` no longer creates `src/test-global-setup.ts` or a `globalSetup` entry. An app with `@warlock.js/web` keeps both: the worker's server does not start the web connector, so pages are served by the shared server, which still reads worker 1's database.

### Fixed

- Test requests no longer read `<name>_test_1` for every worker: a user created in worker 2 is visible to a request made from worker 2 (in an app without a shared `globalSetup` server).
- The `database` cache driver works on PostgreSQL. `cacheMigration` created `expires_at` as a timestamp while the driver writes `expiresAt` in epoch milliseconds, an entry without a lifetime wrote `Infinity` into number columns, and a string or array value was not valid JSON for the `data` column, so every `set` failed. The migration now creates `expiresAt` as a big integer, an entry without a lifetime stores `null` for `ttl` and `expiresAt`, and SQL drivers store `data` as JSON text. An app that ran `cacheMigration` on PostgreSQL before drops the `cache` table and runs the migration again (the table could not have held entries).
- `warlock dev` listens for the file watcher's `error` event: the error is logged, passed to `onFileError` subscribers, and the dev server keeps running.

## 5.63.1 - 2026-11-22

### Changed

- `warlock release-notes` includes the 5.63.1 notes (PostgreSQL `date` columns read as their calendar day; `clientOptions.types` is kept).

## 5.63.0 - 2026-11-22

### Fixed

- `warlock migrate --fresh` and `--rollback` accept `--prune-missing`, which deletes the records of executed migrations whose file no longer exists instead of failing on them (the rollback error already suggested it).
- A routes file that throws on reload in `warlock dev` keeps its previous routes until it loads again; it used to drop them.

### Documentation

- The testing page states that the shared test HTTP server reads worker 1's database (`workerDatabaseName()` has no worker id in the main process), and to use `createTestHttpServer()` for tests in other workers.

## 5.62.0 - 2026-11-20

### Documentation

- `warlock release-notes` includes the 5.62.0 release summary (AI fixes in devtools, Panoptic and the Anthropic adapter).

## 5.61.0 - 2026-11-20

### Added

- `answerUnknownUrl(request, reply)` on the router lets a plugin answer a refused request exactly like an unknown URL: for `GET` and `HEAD` through the app route that would match the URL without the plugin (with its params), for other methods through the catch-all route, with that route's rate limit (same headers, same bucket, same 429), hooks and handler. An error the route throws goes to Fastify's error handling. It returns `false` when no app route matches.
- `warlock dev` records which module registers each event listener. `startLiveEventRecording()` and `liveInspectOptions()` are new on `@warlock.js/core/tooling`, so tools can read route, event and job facts from the running dev server.

### Fixed

- MongoDB query events are also turned on when the devtools production monitor is enabled through `devtoolsConnector({ production })` options.
- A path registered with `excludeFromRequestLog()` no longer gets `Starting Request` / `Completed Request` log lines, so a private path stays out of the log.

## 5.60.0 - 2026-11-19

### Added

- `collectAgentsMdReport()` and `collectDevModelModules()` on `@warlock.js/core/tooling`: one collector behind every AGENTS.md writer.
- `middleware.idempotency()` accepts `store` (a durable store with get, reserve, set and remove) and `scope` (narrows the key, for example per tenant). Defaults are unchanged and the guarantees are documented.
- `loadTestLocales()` is exported from `@warlock.js/core/tests`, and `setupTest({ mode: "unit" })` registers module dictionaries.
- `isCacheable` is typed on `RepositoryConfigurations`.

### Fixed

- The `warlock dev` AGENTS.md refresh writes the same generated section as `warlock agents-md --write`, with models listed per module; running one after the other leaves `AGENTS.md` byte-identical.
- A global `mailEvents.onBeforeSending` handler that returns `false` (sync or async) cancels the send, like the per-mail hook.
- `sendMail()` waits for its `success`, `sent` and `error` handlers; a handler that throws or rejects is logged and the other handlers still run.
- The Vitest decorator-lowering plugin keeps the project's JSX settings and ignores `@` inside strings, template text and comments.
- Repository cached reads on PostgreSQL return object and array columns as objects and arrays.
- `useCurrentUser()` docs state that it is `undefined` outside a request; use `currentUser()` from `@warlock.js/auth` for the typed form.
- `warlock check` never writes `AGENTS.md`; a change during a check comes from a running `warlock dev`.

## 5.59.0 - 2026-11-19

### Added

- `warlock check` reuses a passing test result for the same tree: when the working tree matches the last passing full run (or a vitest JSON report from `--test-report`, default `node_modules/.cache/warlock/vitest-report.json`, also `WARLOCK_CHECK_TEST_REPORT`), the tests step reports that result instead of running the suite. The tree hash covers tracked and untracked files, the root `.env*` files and linked packages; a report counts only when it passed, lists every spec file and is newer than every file and folder, and a failure recorded for the same tree always runs the tests again. `--rerun-tests` runs it anyway.
- Experimental `tests.lifetime: "worker-isolated"`: connectors boot once per worker like `"worker"`, and every test file also gets a fresh module graph and clean Vitest state (`vi.mock`, spies, stubbed env and globals, fake timers, module-level caches of application modules). The new `tests.resetAppCaches` hook clears caches the app keeps outside its own modules. It needs the same Vitest setup as `"worker"`.

### Changed

- The test step's time limit is sized from the last full run (1.5 times its duration when that is longer than the 600 s default). `--test-timeout` and `WARLOCK_CHECK_TEST_TIMEOUT` still win.
- WL8007 messages say how long the test run took before it timed out, was killed or stopped.
- The setup recommendation mentions `tests.lifetime: "worker-isolated"` for specs that need a fresh module graph per file.

### Fixed

- The "Running ..." and "completed successfully" lines of a CLI command show the arguments you passed instead of the registered placeholders: `Running grimoire build`, not `Running grimoire <action> [release]`.

## 5.58.0 - 2026-11-18

### Changed

- The file facts of `warlock inspect` (`files` section) mark type-only imports with `typeOnly: true` (`import type`, `export type … from`, imports and re-exports whose names are all `type`, `typeof import()`).

## 5.57.0 - 2026-11-18

### Documentation

- `warlock release-notes` includes the 5.57.0 release summary (a rebuilt devtools dashboard and Grimoire tab).

## 5.56.0 - 2026-11-17

### Added

- TOTP helpers for authenticator-app codes: `generateTotpSecret()`, `totpCode()`, `verifyTotp()` and `totpUri()`.
- `excludeFromRequestLog(prefix)` keeps a URL prefix out of the persistent request log, and `isExcludedFromRequestLog(path)` tells whether a path is excluded. The request log writes nothing for a request under an excluded prefix.

### Changed

- `onRequestEnd`'s `error` is now set for a 5xx that core answered after a middleware or handler threw.
- The one-line request summary (`http.log`) and the request lifecycle log skip paths registered with `excludeFromRequestLog`.
- Core turns `queryEvents` on for a MongoDB data source in a process that serves HTTP when `devtools.production.enabled` is `true`, so the devtools Queries tab works in production. An explicit `queryEvents` in `src/config/database.ts` still wins.

## 5.55.0 - 2026-11-17

### Upgrading

- Upgrading from 5.53 or earlier: the peer minimums were raised in 5.54.0. Raise `@mongez/http` to `^3.5.2` and `@mongez/localization` to `^3.6.0` (and, for web apps, `@mongez/react-form` to `^4.1.0`) in your app's `package.json` before you install, or `npm install` stops with an `ERESOLVE` error.

### Added

- `warlock inspect` files report `lines` (code files only), `about` (the file's header comment or `@fileoverview`), `tags` (header `@tag` values, such as `tags.feature`) and `exportDocs` (the first sentence of each export's JSDoc).
- `warlock inspect` files take the roles `use-case`, `seed`, `request`, `mail`, `job`, `event` and `client`. A `*.email.ts` file and a file in an `emails/` folder get the role `mail`. A module named after one of these words (`events`, `jobs`, ...) keeps the roles of its own folders.
- Inspect routes that use a controller tuple report `controller` and `action`. The `Route` type gains `$controller` and `$action`.
- Inspect pages report `setupFile` and `site`. The page list is built from the web page graph.
- `collectFiles()`, `fileRole()` and the `CollectFilesOptions` type are exported from `@warlock.js/core/tooling`. `collectFiles()` takes a `dirs` option to scan folders other than `src`; it skips `node_modules` and hidden folders.
- `withMcpTools()` attaches the MCP tools a package registers to a command. `mcp.tools` in `warlock.config.ts` lists them too, and `startWarlockMcpServer()` takes the same list as `tools`.
- A registered MCP tool is checked like a built-in one. A tool name that is already taken stops the server with a message that names the tool.
- `cli.commands` accepts arrays of commands (`CLICommandEntry`), so one register function can return several commands.
- `withExplainCodes()` lets a package answer `warlock explain <code>` for its own codes, without booting the app.
- `warlock add grimoire` (experimental) installs `@warlock.js/grimoire`, registers its commands in `cli.commands` of `warlock.config.ts`, adds the generated files to `.gitignore`, adds the devtools panel to `src/config/devtools.ts` when `@warlock.js/devtools` is a dependency of the app (otherwise it prints that the tab needs `warlock add devtools`) and, when the app has a `vite.config.ts`, the Vitest reporter. Comments and strings in those files are skipped. It edits the root `test` object of the exported Vitest config and the exported devtools settings object only when they are written as literals. When `cli`, `commands`, `reporters` or `panels` is set from a variable, a function or a `projects` factory, it changes nothing there and prints the line to add and where (for example, add `grimoireReporter()` to `test.reporters` of the root config). Running it twice changes nothing.
- `warlock add test` adds `grimoireReporter()` to the Vitest config it creates when the app uses Grimoire.

### Changed

- A file whose name ends in `.use-case.ts`, `.seed.ts`, `.request.ts`, `.mail.ts`, `.job.ts`, `.event.ts` or `.client.ts` gets its role from the suffix, even inside another folder. For example, `services/mail/welcome.mail.ts` is a `mail` file.
- `warlock explain <code>` answers codes that a package registered with `withExplainCodes()` and reads only `warlock.config.ts`. Codes are matched in any case, and a `warlock.config.ts` that fails to load is named in the error.

### Fixed

- The conventions skill names the use-case file `.use-case.ts`.
- A file under a non-`src` `app/` folder, such as `mobile/app/products/x.tsx`, belongs to the module `mobile/app`.

## 5.54.0 - 2026-11-16

### Upgrading

- The request locale order changed for requests that send both a `locale` header and a `locale` cookie with different values: the explicit header now wins over the cookie. The order is now the `?locale=` query string, the `warlock.locale-preference` cookie (only when its value is in `app.localeCodes`), the `locale` header, the `locale` cookie, then `app.localeCode`. Requests that send only one of them are unaffected.
- `Restful.list` no longer answers `serverError` itself. A failure other than a refused filter is rethrown, so the request funnel answers and records it once like any other 5xx. The response status and body for such failures come from the funnel now; apps that overrode `list` are unaffected.
- `v.file().mimeType()` failures now read "The File must be a image/png, image/jpeg file" instead of leaving `:types` unfilled. Apps that relied on their own check to turn a wrong type into a 400 should note that the schema now refuses it with a 422.
- `http.multipart.routes` still defaults to `"all"`, but the default changes to `"declared"` in 6.0. The production warning now says so; set `"declared"` now and mark file routes with `uploads: true`.
- Local-disk temporary URL tokens now carry the name of the disk that issued them (token format version 3). Tokens issued by earlier versions are refused with `invalid_token` and must be issued again. Two local disks that share one `signatureKey` no longer accept each other's tokens. A `LocalDriver` created by hand takes the disk name as its second constructor argument; disks created through `storage` get it automatically.
- Request input is now bounded in depth by `http.input.maxDepth` (default 32): a JSON body nested deeper is refused with a 400 (`code: "EC111"`), and a query, urlencoded or multipart key nested deeper is dropped. Raise `http.input.maxDepth` if an endpoint really takes deeper input.
- Cloud storage disks now store markup files (svg, html, xml, scripts) with `Content-Disposition: attachment` unless the put options pass `contentDisposition`, so opening their public URL downloads them instead of rendering them. An SVG in an `<img>` tag still renders. Pass `contentDisposition: "inline"` for a markup file the bucket must serve inline.
- `warlock update` now refuses to run the install with an npm older than 11.6.2 (the version that can re-resolve the `@warlock.js/*` family in an existing lockfile). It names the version it found and changes nothing. Use a newer npm, or run `warlock update --no-install` and install yourself.
- `.env` files follow the stricter grammar of `@mongez/dotenv` 2. Single-quoted values are literal (no `${NAME}` interpolation). Double-quoted values expand `\n`, `\t`, `\\` and `\$`, so write `"C:\\new"` for a Windows path. A `#` after whitespace on an unquoted value starts a comment that is removed (`DEBUG=true # note` is the boolean `true`). An unterminated quote throws with the key, line and file. Core still passes `precedence: "process-wins"` explicitly, which is now also the library default. The scaffold `.env.example` already conforms; check your own `.env` files for values that contain `#`, backslashes or single-quoted `${...}`.

### Added

- `http.input.maxDepth` (default 32) bounds the nesting of query, urlencoded and multipart keys (deeper keys are dropped) and of JSON bodies (a deeper body is refused with a 400, `code: "EC111"`), so validation, logging and cloning cannot recurse without bound.
- `http.multipart.memoryLimit` streams file parts above it to a temporary file instead of memory. `UploadedFile` keeps its whole public surface: `size()` and `detectedMimeType()` read the size and first bytes without loading the file, `buffer()` reads it back on demand, and `save()` streams a spooled file to storage. The file is deleted when the response closes and every remaining one when the process exits. `file.keep()` holds the copy past the response (for a queued job) and `file.discard()` deletes it now.
- `http.compileResponseSchemas` (and a per-route `compileResponseSchema`) serializes a route's declared `responseSchema` statuses through a compiled serializer, which drops any field the schema does not name. A missing declared field is omitted, never an error. Off by default; production builds and the in-process test server apply it.
- `resource.dateOutput` sets the default date output of every resource date field (`"iso"`, `"timestamp"`, and the other `dateOptions()` values). A field's own `dateOptions()` still wins, and unset keeps the full date object.
- In development, `request.validated()` on a route with no validation schema logs one warning per route and still returns `{}`; the warning points at `request.input()` and `request.all()`.
- `warlock check --test-timeout <seconds>` and the `WARLOCK_CHECK_TEST_TIMEOUT` environment variable set how long one vitest run may take before the check stops it (default 600 s, `0` for no limit).
- `warlock generate.typings` prints each stage (`scanning the project`, `writing typings`, `running connector typings`) with its duration to stderr, and a line every 15 seconds while a stage is still running. `WARLOCK_DEBUG_TYPINGS=1` adds what the process is waiting on to those lines. A spec runs the command in a child Node process with a time limit, so every CI platform shows whether it returns by itself.
- The deployment warnings of `warlock doctor` carry stable codes, listed on the error-codes page: `WL1011` (upload limits), `WL1012` (CORS), `WL1013` (token settings), `WL1014` (trust proxy), `WL1015` (request timeout), `WL1016` (production logging), `WL1017` (env files), `WL1018` (memory cache). `compression` only informs and never warns, so its line carries `WL1020` only to say that response compression is off.
- Repositories can invalidate their cache in constant time. Set `repository.cacheInvalidation: "generation"` (or the protected `cacheInvalidation` property on one repository) and entries are stored under a generation id that a write replaces, instead of removing every key under the repository namespace (a keyspace scan on Redis). Entries written in this mode expire after `repository.cacheGenerationTtl` (default `"1d"`) so replaced generations clean themselves up. The default stays `"namespace"`.
- The `database` cache driver accepts `upsert: true`: each `set` becomes one upsert on `key` (`conflictColumns: ["key"]`) instead of a read followed by an insert or update. Turn it on once the cache table has a unique index on `key`.
- `encryption.previousKeys` (`string[]`, newest first) rotates the encryption key without losing stored ciphertexts. `encrypt()` always uses `key`; `decrypt()` tries `key` first and the retired keys, in order, only when the value does not open with the current one. A value no configured key opens, or one that was tampered with, still throws `Decryption failed`, and a malformed retired key throws without printing the key. Move the old key into `previousKeys`, set a new `key`, re-encrypt stored values, then remove the old key.
- `needsRehash(hash)` reports whether a stored password hash was made with another algorithm or cost than `encryption.password` asks for (another bcrypt `salt`, another driver, other scrypt parameters). A value in no known format answers `false`, so it is never rewritten.
- `encryption.password.driver: "scrypt"` hashes new passwords with scrypt from `node:crypto`: it runs on the thread pool, needs no extra dependency and has no 72-byte limit. Parameters come from `encryption.password.scrypt` (`cost` 32768, `blockSize` 8, `parallelization` 1 by default). `verifyPassword()` checks bcrypt and scrypt hashes whatever the driver is, so switching in either direction never locks anyone out. The default driver stays `"bcrypt"`.
- `warlock doctor` has a `key-rotation` check (`WL1019`) that warns while `encryption.previousKeys`, `auth.accessToken.previousSecrets` or `auth.refreshToken.previousSecrets` still hold entries, so retired keys are removed once nothing depends on them.
- `cacheMigration` creates the `cache` table the `database` cache driver uses, with a unique index on `key`, which the driver's `upsert: true` option needs. Add it to `database.migrations` in `warlock.config.ts`.
- `WARLOCK_DEBUG_TYPINGS=1` prints the output of the route registration child as it arrives instead of only when it fails.
- `bumpTranslationsRevision()` and `getTranslationsRevision()` expose a number that changes whenever translations are registered. Module dictionaries, `groupedTranslations()`, `extend()` and `setTranslationsList()` move it, whether they are imported from `@warlock.js/core` or `@mongez/localization`; call `bumpTranslationsRevision()` only for changes the library cannot report.
- A route's `uploads` option takes `maxFileSize` and `maxFiles`, enforced by the framework's own multipart code in `warlock dev`, the test server and production alike (413, `EC108`). They can only be stricter than `http.fileUploadLimit` and `http.multipart.files`.
- `request.all()`, `allExceptParams()`, `only()`, `except()`, `heavy()` and `request.body` mark their result as raw input, so passing it to a model's `merge()` or `set()` warns once in development.
- A translation key passed as `errorMessage` to any Seal rule is translated for the request locale.

### Changed

- The unsupported-server-options warning of the development and test servers now also names a route's `serverOptions.config`, which Fastify plugins read per route (for example a per-route `multipartOptions` file limit) and the dev wildcard cannot forward. The route-level `uploads` option works in both modes.
- The rate limiter keeps each limiter's buckets inside its middleware instead of a process-wide map that was never pruned, so a limiter built per request or left behind by a hot reload is released with its middleware.
- The core refusal page route is found once per route-table change instead of by a scan per refusal, and middleware log lines build their coloured text only when a log channel keeps the line.
- Cloud storage disks store markup files (svg, html, xml, script, by the stored type or the key's extension) with `Content-Disposition: attachment` by default on `put`, `putIfAbsent` and `putStream`, so a public bucket URL downloads them instead of rendering them. Pass `contentDisposition` in the put options to choose another value.
- The `database` cache driver's `get` reads a plain row instead of building a model.
- Downloads from `storage.putFromUrl` keep the connect options of the app's own `Agent` dispatcher (private CA, client certificate, timeouts) when connections are pinned to the checked address, and log one warning per reason when pinning is skipped (an injected `fetch`, a proxy or mock dispatcher, a custom `connect` function).
- The dev server logs one warning when `http.compileResponseSchemas`, or a route's `compileResponseSchema`, is set, since the dev dispatcher does not apply compiled response schemas.
- `warlock add mail` no longer installs `@types/nodemailer`: the `nodemailer` version it installs ships its own type declarations.
- `glob` moves to `^14.0.3`; 13.x has a moderate advisory (GHSA-3g3m-2fjr-6pw4) with no patched 13 release. Only the `e2e` command uses it.
- `getTranslationsRevision()` now follows the `@mongez/localization` `translations` change event, so the revision also moves when an app calls `extend`, `groupedTranslations` or `setTranslationsList` from `@mongez/localization` directly. The three functions exported from `@warlock.js/core` are now the library functions themselves and each write is counted once; `bumpTranslationsRevision()` remains for changes the library cannot report.
- `warlock add web` pins `@mongez/react-localization` 3.6.0 (the exact peer of `@mongez/localization` 3.6.0) and installs `@mongez/react-form` `^4.1.0` and `@mongez/http` `^3.5.2`.
- Raised the `@mongez` dependency ranges to the 2026-11-16 releases (dotenv 2.0.0, localization 3.6.0, reinforcements 4.1.0, supportive-is 3.0.1, copper 2.1.4, events 2.2.10, http 3.5.2).

### Fixed

- The `http.errorResponse` formatter returns the payload untouched when the reply was already sent or its headers were written, and the refusal dispatcher no longer treats a reply whose `send()` ran (but whose async `onSend` is still pending) as unsent, so a late failure cannot trigger a second write.
- `v.file().mimeType()` fills `:types` with the allowed list joined with ", ", and a translation key passed as the error message of a core file rule is translated for the request locale.
- The `http.bodyLimit` type comment now states the real default (Fastify's 1 MiB) and points per-route limits at `serverOptions.bodyLimit`.
- `warlock update` puts `package.json` (and `package-lock.json` when it had pruned it) back exactly as it was when the install fails, and prints how to apply the new versions anyway (`warlock update --no-install`, then your install). Before, a failed install left the new versions in `package.json` next to an old lockfile.
- `warlock check` reports a test run it stopped for taking too long as `The tests timed out after N s` with how to raise the limit, instead of `vitest exited with 143`. vitest exits 143 when it receives the SIGTERM the check sends at its 10-minute limit; a 143 that did not come from the check is now described as a SIGTERM from outside (for example a memory-capped wrapper).

### Documentation

- Corrected the request-locale pages (HTTP request, localization, the localized responses recipe, the v5 upgrade guide) and the localization skill to the real five-step order; the `translation-locale-code` header they described is not read by the framework. A spec pins every pair of the order.
- Documented `http.input.maxDepth`, `http.multipart.memoryLimit`, `http.compileResponseSchemas`, `resource.dateOutput`, the dev/test handling of `serverOptions.config`, the `validated()` warning and `Restful.list` rethrowing, with matching skill updates.
- The CLI reference, the check, doctor and error-codes pages, the storage and file-uploads pages, and the `update-packages`, `warlock-check`, `warlock-doctor`, `store-file` and `upload-file` skills describe the changes above.
- The repositories and cache pages and the `use-repository` skill describe both settings.
- The encryption page and the `encrypt-data` and `hash-password` skills document key rotation with `previousKeys`, `needsRehash()` and the scrypt driver.
- The cache page says how to register `cacheMigration` and which unique index an existing `cache` table needs before `upsert: true`. The doctor and error-codes pages list `key-rotation` / `WL1019`. The auth configuration page documents `awaitDelivery` and points to `encryption.previousKeys` and `encryption.password.driver`.
- The `HttpErrorCodes` table lists `EC107` to `EC111`.

## 5.53.1 - 2026-11-12

### Upgrading

- The route-registration timeout (`build.routeRegistrationTimeoutMs`, or `WARLOCK_ROUTE_REGISTRATION_TIMEOUT_MS`) now limits the time without progress, not the whole step: the limit restarts each time the registration child finishes a route module. A value you set now means "the longest time without finishing a route module"; the default stays 30000 ms. A build that failed at 30 seconds only because the app is large now passes without a change; a single module that takes longer than the limit still fails, and so does a start-up (before the first module) or a finishing step (after the last one) that takes longer.
- `request.detectIp()` returns an empty string, not `undefined`, when the client's socket is already gone and no address is left. Code that tested `=== undefined` should test for a falsy value.
- The 5.53.0 change that removed `sourcesContent` from published source maps is reverted for every `@warlock.js/*` package and `create-warlock`: tarballs are back to their 5.52 size (`@warlock.js/core` about 3.5 MB instead of 2.4 MB). Apps need no change.
- Hooks in `RouteOptions["serverOptions"]` are typed with `this: FastifyInstance` by fastify 5.12.8, which a fresh install or a lockfile update resolves, so a spec that calls one directly fails to typecheck (TS2740). Call it as `hook.call(fastify, request, reply)`.

### Fixed

- The global `http.rateLimit` key no longer throws when the client has already disconnected. In 5.53.0 a request whose socket was gone (`request.ip` undefined, common on long-lived stream routes the browser reopens and drops) failed with `TypeError: Cannot read properties of undefined (reading 'toLowerCase')` and answered 500. The key now falls back to the socket's remote address and then to one shared `unknown` key, the fallback `middleware.rateLimit()` already used. In that case `request.detectIp()` returns an empty string, `ipFilter` refuses the request and the idempotency scope uses `"unknown"`.
- A large app no longer fails a build at the 30-second route-registration limit while it keeps registering route modules (see Upgrading). The error for a timeout now names both ways to raise the limit, with an example: `routeRegistrationTimeoutMs: 120000` in `warlock.config.ts`, or `WARLOCK_ROUTE_REGISTRATION_TIMEOUT_MS=120000`.
- Published source maps embed their original sources again (`sourcesContent`). Since 5.53.0 every package shipped maps without them, and their `sources` paths name files in the framework's own repository, which an installed app does not have. The dev server logged a warning for each package module it loaded ("Sourcemap for … points to a source file outside its package" or "… points to missing source files"), often hundreds per start, and real warnings were lost among them. With the sources embedded, as in 5.52, the bundler has nothing to look up on disk. Stack traces keep every file name and line, and debuggers show the original TypeScript again. The release now refuses to pack a package whose source maps would bring the warnings back.

### Documentation

- The route options page and the integration-test pitfalls explain calling a hook typed with `this` as `hook.call(fastify, request, reply)`.
- The `routeRegistrationTimeoutMs` documentation (warlock config page, `run-app` skill) describes the no-progress meaning, and the rate-limit recipe and `use-middleware` skill describe the no-address case.

## 5.53.0 - 2026-11-11

### Upgrading

- **BREAKING** Multipart requests larger than 25 MB in total (files and fields together) answer 413 (`EC108`), whatever `http.fileUploadLimit` allows per file. An app that raised `http.fileUploadLimit` above 25 MB must raise `http.multipart.maxTotalSize` too, or set `uploads: { maxTotalSize }` on the routes that take large uploads.
- **BREAKING** A client's `?paginate=false` is ignored on repository lists and `Restful` list routes: the client gets a page of at most `maxPerPage` rows, and a one-time warning per repository is logged. To restore it, set `protected allowClientUnpaginated = true;` on the repository, or `repository.allowClientUnpaginated: true` in config for every repository. Server code that passes `paginate: false` while the client sent the same `?paginate=false` cannot be told apart from the client and is capped too; use `all()` for exports, or opt the repository in.
- **BREAKING** `v.file().image()` refuses svg files, and files whose bytes are not a known raster image even when the client declared `image/*`. Use `v.file().image({ svg: true })` where svg is wanted. `mimeType()`, `accept()`, `pdf()`, `excel()` and `word()` refuse svg, html or xml bytes unless that type or extension is listed.
- **BREAKING** With `http.trustProxy: true`, `X-Real-IP` is no longer read. If your edge sets only that header (for example nginx `proxy_set_header X-Real-IP $remote_addr`), set `http.realIpHeader: "x-real-ip"`.
- **BREAKING** `middleware.ipFilter()` with a pattern that is not an IP address or CIDR block throws when the middleware is created, instead of silently matching nothing. Fix or remove the entry.
- Saved uploads that are svg, html or xml are stored as `application/octet-stream`, and raster images with the type their bytes show. Set `uploads.trustClientContentType: true` to keep the declared type.
- Requests time out after 5 minutes of sending headers and body (`http.requestTimeout`, default `300000`). Raise it, or set `0`, for very large uploads over slow connections; `http.serverOptions.requestTimeout` still wins.
- In production `/ready` answers `{ status }` without the `checks` map; set `http.health.details: true` to keep it. Readiness results are reused for 1 second and a check slower than 2 seconds fails; set `http.health.cacheTtl: 0` / `http.health.checkTimeout: 0` for the previous behaviour.
- Query, urlencoded and multipart keys naming an array index above 1000 are dropped; raise `http.input.maxArrayIndex` if your clients send larger indices. Urlencoded forms with more than 1000 fields answer 413 (`EC107`); raise `http.urlencoded.maxFields`.
- A production boot with `http.multipart.routes` unset logs a one-time warning. Set it to `"all"` to keep every route accepting uploads without the warning, or to `"declared"` (see Security).
- A 5xx body produced by an `Error` that bypassed the request pipeline (for example `response.serverError(error)`) is now `{ error: "Internal server error." }` instead of the error's message. Send the body you want clients to read; the message is in the log. An app that registers its own `setErrorHandler` on the root server still overrides this one.
- A filter value the database layer refuses (`UnsafeFilterError` from `@warlock.js/cascade`) answers 400 with the refusal's message instead of 500. `http.errorMapper` is not consulted for it.
- `response.sendFile()` responses include `Accept-Ranges: bytes` and `Content-Length`, and a request with a `Range` header gets `206` with that part of the file instead of the whole file.
- `Response.send()` hands plain data to the serializer by reference instead of a deep copy (`response.parsedBody === response.body` for plain data), and the async `toJSON()` calls of sibling object keys start together, as array items already did. A `toJSON()` that relied on a sibling's finishing first must await that work itself.
- `listCached` cache keys changed (sanitised options, unknown keys dropped), so the first read of each list after the upgrade misses the cache. Idempotency records for requests with route params or a query stop matching once, so a retry in flight across the deploy runs again.
- Local temporary-URL tokens issued before this version are refused with `invalid_token` (they expire after one hour by default): issue new links. A token validated under a different storage prefix than the one it was issued under is refused.
- `decrypt()` throws for a ciphertext whose IV or auth tag is not 16 bytes. Values produced by `encrypt()` are unaffected.
- `putFromBase64` / `putFromUrl` store the MIME type of the location's extension; a location without a known extension is stored as `application/octet-stream`. Pass `{ mimeType }` to set it yourself.
- `downloadFileFromUrl` saves a remote extension outside the default list as `.bin`. Pass `fileName` with an extension, or `allowedExtensions: ["svg", …]`, to keep it.
- `Restful.bulkDelete` answers 400 for more than 1000 ids; raise it with `protected bulkDeleteLimit = 5000;` on the resource. After a failed delete, the remaining deletes are no longer started.
- With `withLocale` on (the default) and no `app.localeCodes`, `middleware.cache()` no longer caches responses for non-default locales; declare `app.localeCodes`.
- MongoDB query capture in the request log keeps working in production: when the request log is on with `include.queries` in a process that serves HTTP, and `src/config/database.ts` does not set `queryEvents`, core connects with `queryEvents: true`, which keeps MongoDB command monitoring on (each query then costs a second decode of its reply). Set `queryEvents: false` to save that cost and drop the query section from request-log records, or set `http.logging.requests.include.queries: false`.
- The first `request.on(...)` call logs a deprecation warning once per process.
- `warlock doctor` may print new `warn` lines, and `--json` may list new results. They never fail the command, so its exit code and CI jobs that run it are unchanged.
- To get the fixed `nodemailer` and `sharp` releases in an existing app, update `nodemailer` to `^10.1.4` and `sharp` to `^0.35.5` (both remain optional). An app that downloads attachment content from a host with a self-signed certificate must set `tls.rejectUnauthorized: false` for it after upgrading nodemailer.

### Security

- Multipart uploads have a total size cap per request: `http.multipart.maxTotalSize` (default 25 MB) counts files and fields together while the body arrives, answers 413 (`EC108`) as soon as a request passes it, and refuses a declared `Content-Length` above it before reading a byte. A route sets its own cap with the new route option `uploads: { maxTotalSize }`.
- New `http.multipart.routes: "declared" | "all"` (default `"all"`). With `"declared"`, multipart bodies are parsed only on routes that set `uploads: true` (or `uploads: { ... }`); every other route answers 415 (`EC109`) without reading the body, so anonymous clients can no longer make an unrelated route buffer files before auth runs.
- A query, urlencoded or multipart key can no longer name an array index above `http.input.maxArrayIndex` (default `1000`). One short key such as `?a[4294967294]=x` used to create a four-billion-slot sparse array that request logging then walked, blocking the process.
- Urlencoded form bodies are decoded in one pass and capped at `http.urlencoded.maxFields` (default `1000`) fields; more answer 413 (`EC107`). Decoding used to look every key up again, so a body of 20,000 distinct keys held the event loop for seconds.
- New `http.allowedHosts` (unset by default): when set, a request whose host is not listed (exact hosts, or `.example.com` for a domain and its subdomains) is refused with 400 (`EC110`) before routing. The host checked is the `Host` header, or `X-Forwarded-Host` when `http.trustProxy` trusts the proxy that sent it. The health endpoints are exempt.
- `request.detectIp()` no longer reads a client-sent `X-Real-IP` when `http.trustProxy` is `true`, so a client can no longer pick its own IP to get around per-IP rate limits, `ipFilter` and idempotency scoping. Name the header your edge overwrites with the new `http.realIpHeader` (for example `"cf-connecting-ip"` or `"x-real-ip"`); it is read only when `trustProxy` trusts the socket peer that sent it. A production boot with `trustProxy: true` and no `realIpHeader` logs a one-time warning explaining that `true` takes the client-writable leftmost `X-Forwarded-For` entry.
- The global rate limiter (`http.rateLimit`, including per-route `rateLimit` options) keys on the same client address as `request.detectIp()` and `middleware.rateLimit()`. It used `request.ip`, which under `trustProxy: true` is the client-writable leftmost `X-Forwarded-For` entry, so a client could still dodge the global limit by forging that header after the app set `http.realIpHeader`. An app's own `keyGenerator` still wins.
- Signed cookies work end to end. `response.cookie(name, value, { signed: true })` signs with `http.cookies.secret`, and the new `request.signedCookie(name, defaultValue?)` verifies the signature and returns the default for a missing, unsigned or edited value. Both throw an error naming `http.cookies.secret` when it is not set. Before, setting the secret signed nothing and `request.cookie()` returned edited values unchecked.
- `request.cookie(name, defaultValue, { json: false })` returns the raw string instead of a JSON-parsed value whose type the client chooses; `http.cookies.json: false` makes that the default (string values are then also written without JSON quoting). The default is unchanged.
- Upload checks read the file's bytes. `v.file().image()` accepts raster images by their content (jpeg, png, webp, gif, avif, heic/heif, bmp, tiff, ico) whatever type the client declared, and accepts svg only with `image({ svg: true })`. `mimeType()`, `pdf()`, `excel()`, `word()` and `accept()` also refuse a file whose bytes are svg, html or xml unless that type or extension is listed. New `uploadedFile.detectedMimeType()` returns the type the bytes show.
- `UploadedFile.save()` / `saveAs()` store raster images with the type their bytes show and store markup (svg, html, xml, script) as `application/octet-stream`, so an object served from an S3/R2 bucket or a CDN is downloaded rather than rendered on your domain. `uploads.trustClientContentType: true` stores the declared type as before.
- New `http.requestTimeout` (default `300000` ms, 5 minutes) bounds how long a client may take to send one request, headers and body. It does not limit responses, so event streams and long downloads are unaffected. `0` turns it off.
- `/ready` is cheap and bounded: concurrent probes share one run of the checks, a result is reused for `http.health.cacheTtl` ms (default `1000`), and a check that does not answer within `http.health.checkTimeout` ms (default `2000`) counts as failed. In production the body is `{ status }` only, so the public probe no longer lists your backing services; `http.health.details` chooses.
- `middleware.ipFilter()` matches IPv6 CIDR blocks (`2001:db8::/32`), compares IPv6 addresses by value and matches IPv4-mapped clients against IPv4 blocks. An IPv6 deny list used to fail open. The exported `ipMatches()` / `anyMatch()` helpers gain the same IPv6 support.
- `middleware.idempotency()` scopes each record to the concrete request target (route params and query), not just the route pattern, so one key reused on `/orders/1/cancel` and `/orders/2/cancel` runs both requests instead of replaying the first answer for the second.
- An inbound `X-Request-Id` that matches a request still being answered is no longer reused: the new request gets a fresh id, so a client cannot merge its log records into another request's.
- `middleware.cache()` no longer adds an unknown `?locale=` value to its cache key when `app.localeCodes` is not declared: a request for a non-default locale is answered without the cache (a warning is logged once), so random locales cannot fill the cache.
- Server errors that reached the HTTP server outside the request pipeline (an `Error` passed to `response.serverError(error)`, a `toJSON()` that threw while a returned value was sent, a file that failed to read in `response.sendFile()` / `downloadFile()`, a hook that threw) were answered with the raw error message, so database driver messages, internal host names and absolute file paths could reach any visitor. Every such 5xx now answers `{ error: "Internal server error." }` with `Cache-Control: private, no-store` (plus `requestId` and `stack` in development), and the message and stack go to the log. Client errors (4xx) keep their descriptive body.
- A client could turn pagination off on any `list(request.all())`, `listCached(request.all())` or `Restful` list route with `?paginate=false` and receive every matching row in one response. `list()`, `listActive()`, `listCached()`, `latest()` and `oldest()` now ignore a `paginate: false` that the current request sent with that same value; server code that passes its own `paginate: false`, any call outside a request, and `defaultOptions` keep working. Opt back in per repository with `protected allowClientUnpaginated = true`, or app-wide with `repository.allowClientUnpaginated: true` (default `false`).
- `listCached` ignores `purgeCache` and `cacheKey` when the request sent them, keys the cache on the sanitised options and, when only the framework reads the options, keeps only the declared `filterBy` keys and the paging and sorting controls in the key. A client can no longer bypass the list cache, pick its key, or create a new entry per unknown query parameter. `?perform=1` no longer crashes the list query.
- A filter value the database layer refuses (`UnsafeFilterError`: a `$` operator key inside a filter value, or a LIKE pattern over its wildcard or length cap) answers 400 with the refusal's message, from any route and from `Restful` list routes, instead of an opaque 500.
- `putFromUrl`, `Image.fromUrl` and `downloadFileFromUrl` pin the connection to an address that passed the private-host check, on every redirect hop. A host that changed its DNS answer between the check and the request (DNS rebinding) could reach `127.0.0.1` or the cloud metadata address. Requests made through an injected `fetch` keep the pre-check only.
- Local temporary-URL tokens sign the prefixed path and are refused (`invalid_token`) under a different storage prefix, so in a multi-tenant app one tenant's token no longer opens the file at the same relative path under another tenant's prefix. The payload types are checked and the signature covers an unambiguous encoding of the path and expiry.
- `decrypt()` requires a 16-byte IV and a 16-byte GCM auth tag (what `encrypt()` has always written). It used to accept tags down to 4 bytes, which makes forging a ciphertext far cheaper.
- The boot-time `[env]` override report prints credential-bearing values such as `REDIS_URL`, `MONGODB_URI` and `SMTP_PASS` as `<redacted>`, and masks the `user:password@` part of any URL value.
- `downloadFileFromUrl` keeps a remote extension only when it is in the new `allowedExtensions` option (default: common image, document, archive and media types); anything else is saved as `.bin`, and `image/svg+xml` no longer maps to `.svg`. The remote URL or Content-Type used to choose `.html`, `.svg` or `.js`, which becomes stored XSS when the directory is served.
- `putFromBase64` and `putFromUrl` store the Content-Type of the location's extension unless `mimeType` is passed, instead of the client's data-URL type or the remote Content-Type, so a bucket no longer serves `avatars/u1.png` as `text/html`.
- `hashPassword` logs a one-time warning when a password is longer than the 72 bytes bcrypt uses; the new `encryption.password.rejectLongPasswords: true` (default `false`) makes it throw instead.
- `warlock doctor` checks deployment settings that apps generated from older templates keep after an upgrade and warns with the exact setting to change: `upload-limits` (one multipart request may hold more than 100 MB), `cors` (`http.cors.origin` is `"*"`, unset or `true`, especially with `credentials: true`), `auth-tokens` (with `@warlock.js/auth` installed and `auth.userType` set: a signing secret shorter than 32 bytes, access tokens that never expire or live longer than 30 days, or multi-day access tokens with refresh tokens off), `trust-proxy` (`http.trustProxy: true` without `http.realIpHeader`), `request-timeout` (`http.requestTimeout` or `http.serverOptions.requestTimeout` set to `0`), `production-logging` (a production console channel with no `minLevel`), `compression` (an informational line when `http.compression` is off), `env-files` (an `.env` or `.env.*` file at the project root that git does not ignore, or that is committed) and `memory-cache` (the default cache store is the memory driver with `maxSize: Infinity` or `0`). A check prints nothing when the setting it reads is absent and the default is safe.
- The `nodemailer` and `sharp` peer ranges include the releases that fix their published advisories (`nodemailer` `^8.0.5 || ^10.1.4`, `sharp` `^0.34.5 || ^0.35.5`), and `warlock add mail` / `warlock add image` install `nodemailer` `^10.1.4` and `sharp` `^0.35.5`. nodemailer 9 and later validate TLS certificates when fetching remote attachment content; sharp 0.35 requires Node.js 20.9 or later and caps input images at 5 channels by default.
- The minimum `fastify` version is 5.12.6.

### Added

- `http.compression` (`boolean | { threshold?: number; brotli?: boolean }`, default `false`; `threshold` defaults to 1024 bytes, `brotli` to `true`). When on, JSON, HTML, XML, text and other text-like responses are compressed with `br` or `gzip` as the client's `Accept-Encoding` allows, using Node's built-in `zlib`. It covers `response.send()` and its helpers, `sendFile()` / `sendBuffer()` of text types, and page responses from `@warlock.js/web`, including streamed pages, which are flushed after each burst of writes so the shell and deferred chunks still arrive progressively. HEAD, 204/206/304 answers, small bodies, binary types, responses that already set `Content-Encoding` or `Cache-Control: no-transform`, `response.sse()`, `response.stream()` and NDJSON are sent as they are. A compressed response gets `Accept-Encoding` merged into its `Vary` header, drops `Content-Length`, and a strong `ETag` turns weak. Leave it off behind a proxy or CDN that already compresses, and do not compress responses that mix a secret with reflected request input over HTTPS.
- `response.sendFile()` answers a single `Range: bytes=…` request with `206 Partial Content` and only those bytes (`If-Range` honoured; `416` with `Content-Range: bytes */<size>` past the end), so media can be seeked and downloads resumed. File responses carry `Accept-Ranges: bytes` and `Content-Length`.
- `Restful` resources take `bulkDeleteLimit` (default `1000`) and `bulkDeleteConcurrency` (default `10`): `bulkDelete` refuses more ids than the limit with a 400 and deletes at most that many records at a time, instead of deleting any number of ids all at once.
- `warlock add` adds the `@warlock.js/*` and `@mongez/*` packages it installs to `agentKit.pick` in `package.json` when the project has that allowlist, so their skills are synced to the coding agent. Projects without the allowlist are unchanged.

### Changed

- `Response.send()` no longer walks the whole body with an async call per value. Plain data with nothing to convert is passed to the serializer as it is; containers are copied only where a `toJSON()`, `Map` or other iterable was converted, and every `toJSON()` in the body starts in one pass and is awaited together. Output is unchanged. Responses replayed from the response cache and the idempotency middleware benefit the same way.
- `Response.send()` no longer waits three event-loop turns per JSON response when nothing subscribed to `Response.on(...)`; listeners, when present, still run before the body is written.
- Request logging builds nothing a log channel would drop: the per-phase lines of `http.log` and the request start and complete lines skip building their entry (and the request snapshot) when no channel keeps that level, and a request builds its log snapshot once instead of once per line.
- `router.proxy()` loads `@fastify/http-proxy` only when a proxy route is declared, and the translation-usage tooling loads `oxc-parser` on first use, so neither is loaded at every boot.
- Resource date fields parse each value once and compute the ISO string once; `url()`, `uploadsUrl()`, `publicUrl()` and `assetsUrl()` no longer compile regular expressions per call; a resource reads its schema entries once per class.
- The security headers and the static part of the `Content-Security-Policy` header are built once per configuration and route override instead of on every request (only the nonce changes per request); `auth.csrf.allowedOrigins` is normalised once per list. A production server no longer installs the development reload gate's per-request hook.
- Route name checks at registration and `router.getRoute()` use a name index instead of scanning every route; each route's request handler is built once instead of per request; the resolved middleware list is cached per route; the body parser binds its value parser once per body and no longer compiles a pattern per input key.
- The shared (`store: "cache"`) rate limiter counts with one cache round trip per request instead of three: the driver's atomic increment creates the window counter with its TTL, and each limiter's key prefix is hashed once instead of on every request.
- The in-memory `middleware.rateLimit()` keeps its buckets in two generations and drops the older one whole when a window passes, instead of scanning every bucket inside a request once a minute. Limits are counted exactly as before.
- `hashPassword` and `verifyPassword` use the native `bcrypt` package when the app has installed it, so hashing runs on the libuv thread pool instead of the event loop. Hashes keep the same format; `bcryptjs` remains the default and still verifies `$2y$` hashes.
- Every model write cleared the repository's whole cache namespace twice when no transaction was open. Outside a transaction the namespace is now cleared once; inside a transaction it is still cleared when the event fires and again after COMMIT.
- `response.sendFile()` checks and describes the file with one `stat` call instead of two.

### Fixed

- The `database` cache driver's `removeNamespace()` removed only rows whose stored namespace matched exactly, so repository invalidation left `users.id.*` and `users.list.*` rows in place and later reads were stale. It now removes the namespace key and every key under it. `flush()` waits for the delete, and `flush()` without a global prefix no longer throws. An expired entry found by `get()` is removed under its stored key when a `globalPrefix` is set (the prefix was applied twice, so the row stayed).

### Deprecated

- `request.on(event, callback)`. It subscribes to the process-wide event bus, so a listener added while handling one request is never removed and runs for every later request. It keeps working and logs a one-time warning; subscribe once at module scope with `events.subscribe("request.<event>", callback)` from `@mongez/events` instead (the request is the last argument).

## 5.52.0 - 2026-11-11

### Added

- `config.translations` accepts an exhaustive form, `{ keys: ["client.*", "errors.title"], exhaustive: true }`, in a page's setup file. The declared keys cover every computed translation lookup in that page's graph (layouts and root included), so the page ships the keys found in code plus the declared ones instead of every translation group, and the build no longer reports its computed lookups. An exhaustive declaration covers the page whose own setup file declares it, and the pages under a layout or the root that declares it; an error or forbidden page's declaration only covers the error pages' own graph, never an unrelated page. The plain array form is unchanged; any other shape is refused with an error naming the setup file. New exports: `TranslationDeclaration`, `readTranslationDeclaration`; `analyzePageTranslationUsage` and `analyzeTranslationGraph` take `keysOnlySetupFiles` for setup files whose keys count but whose `exhaustive` flag does not.

### Fixed

- Repository default `orderBy` is no longer dropped. `list()` now sanitizes only the caller's options and applies the repository's `defaultOptions` and the app-wide `repository.defaultOptions` underneath, so a default `orderBy` always applies, even when its columns are not in `sortable`. A caller's `orderBy` that names a non-sortable column is still dropped whole, and the default order now applies instead of none. Defaults written in code are trusted: a default `select` or `cursorColumn` is no longer filtered by `selectable` or `sortable`.
- The dropped-`orderBy` warning is logged once per repository class and dropped column set instead of on every call, and says which order applies instead.
- A string literal that happens to equal a translation group name (`export const site = "client"`) no longer ships every key in that group. A free-standing literal now reaches only a key of that exact name and its plural variants; a literal ending in `.` still acts as a prefix. Translator calls and `config.translations` declarations keep their group reach.
- A name imported from something that is not a translator (`import { translateCopy as t } from "./copy"`, `import t from "./copy"`) is no longer treated as a translator, so calling it no longer makes the page ship every translation group. `import { trans as t }` is still a translator, and an aliased `transFrom` reads its key from the second argument.
- WL9104 points to the exhaustive `config.translations` form as the fix for a closed set of keys.

### Documentation

- The repositories page describes `sortBy` / `sortDirection` correctly: they apply when no `orderBy` is set.

## 5.51.0 - 2026-11-11

### Added

- `router.get/post/put/patch/delete/head/options/any` accept an array of paths and register one route per path, as `router.add` already did.
- `request.originalUrl` (path and query string) and `request.originalPath` (pathname) return what the client sent, before the terminal-slash normalization and `rewriteUrl`. Use them to tell `/docs` from `/docs/`.
- Core ships its own `http.errors.csrfOriginMismatch` translation (English and Arabic). The CSRF origin refusal uses the app's `auth.errors.csrfOriginMismatch` when defined, then core's key, then the English sentence, through the new `resolveCsrfMessage()`. An app without `@warlock.js/auth` no longer answers with the raw key.
- `WL1010` (warning): a `locales.json` dictionary holds text for a locale that is not in `app.localeCodes`.

### Changed

- A locale dictionary with a locale code outside `app.localeCodes` no longer fails the build: that text is ignored and `WL1010` is reported once per file. Every configured locale is still required.
- `WL9006` reports a route whose options object is only a spread (`{ ...opts }`) as a warning instead of trusting it; a spread next to `public: true` or a proven guard is still trusted. The unguarded message names `guardWrappers` and the guard-naming rule.
- `WL9104` names the file, line and key text of the computed lookup, and says that `config.translations` only adds keys and does not lift the every-group fallback.

### Fixed

- The translation usage analyzer no longer treats a hook dependency list (`useMemo(() => t("a"), [t])`) as a translator that escapes, which made every page that used one ship all translation groups.

### Documentation

- The route, request, CSRF, `warlock check` (`WL9006`, `WL9104`), localization and error-code pages and the matching skills describe the changes above.

## 5.50.0 - 2026-11-09

### Fixed

- `RepositoryManager` warns when a client `orderBy` names a column outside `sortable`: the log names the dropped column(s) and says to add them to `sortable`. The whole `orderBy` is still dropped, so the allow-list behavior for client input is unchanged.
- `warlock check --changed` and `warlock test --changed` split a long file list into several `vitest related` runs, each under about 24,000 characters of command line, and merge the reports. A long list no longer fails with `spawn ENAMETOOLONG` on Windows; a short list runs exactly as before.
- `WL9007` no longer reports a redirect or link target built by `href()`: the URL of a named route is always same-origin.
- `warlock doctor`'s `sites` check no longer fails a site whose page loader queries the database. Doctor boots connectors without starting them, so no data source exists; the site is listed as not rendered, and the verdict is a warning only when every site is in that case.

### Documentation

- The repository page and the `sortable` JSDoc state the rule for client `orderBy`: every column must be allowed or the whole `orderBy` is dropped.
- `useCurrentUser()` is documented (JSDoc and the protected-routes recipe) as returning `undefined` outside a request (scheduler jobs, seeds, queue workers), with `currentUser()` from `@warlock.js/auth` as the typed alternative.

## 5.49.0 - 2026-11-08

### Added

- `isMailProductionMode()`, `isMailDevelopmentMode()` and `isMailTestMode()` report the resolved mail mode under names that cannot be mistaken for an app-environment check. `isProductionMode()`, `isDevelopmentMode()` and `isTestMode()` stay as deprecated aliases whose JSDoc says they read the mail mode (use `environment()` for the environment). The mail and environment pages say the same.
- `guardWrappers` in `.warlock-check.json` lists project helpers that wrap `guarded()`; `WL9006` no longer reports routes registered inside their callbacks.

### Fixed

- `warlock check --changed` leaves out every path with a `node_modules` segment, both through a git pathspec exclude and a path filter.
- The dev server's `AGENTS.md` refresh no longer replaces the generated Models list with nothing: its in-process report has no model modules (only the boot pass behind `warlock agents-md --write` reads them), so the refresh now leaves the file as it is when it would drop a Models list that is there.

### Documentation

- The repository page says which writes do not clear the list cache (static atomic operations, `findAndUpdate`, `findOneAndUpdate`, raw SQL, migrations) and that `clearCache()` does.
- The testing page says that omitting `importModule` leaves `Model.events().listeners` empty in the test worker.

## 5.48.0 - 2026-11-07

### Added

- `npx warlock release-notes` includes the 5.48.0 notes: ordered tool dispatch, shell commands that return at their deadline, `shell_output` waiting for a job to exit, a `grep` path option, tool-result clearing events, cloud storage URLs with the disk prefix, and `warlock upgrade --check` on pnpm.

### Fixed

- `warlock upgrade --check` installs the scratch copy so the lockfile can update (`pnpm install --no-frozen-lockfile`, `yarn install --no-immutable` on Yarn 2+ or `--no-frozen-lockfile` on Yarn 1, plain `npm install` and `bun install`). Before, a pnpm project installed the new `package.json` against the old lockfile, every package failed and the later steps were skipped.
- `warlock upgrade` (with or without `--check`) exits with code 1 and no longer prints "completed successfully" when the run failed or a rehearsal step failed. The check summary names the failing steps.
- Cloud drivers (`s3`, `r2`, `do-spaces`) apply the disk `prefix` in `url()`, as writes already did: `storage.url("photos/x.jpg")` with `prefix: "acme"` now points at `acme/photos/x.jpg` for `publicDomain`, `urlPrefix` and the default host, and a tenant prefix from the storage context wins. A `urlPrefix` that already ends with the prefix (the earlier workaround) keeps producing the same URL.

## 5.47.2 - 2026-11-07

### Changed

- `npx warlock release-notes` now checks `https://warlock.js.org/release-notes.json` for releases newer than the installed one. After the installed version's notes it prints a "Newer releases (not installed)" section with breaking changes first and the `npx warlock update` command; `--from` runs to the latest release unless `--to` caps it, `--version` can show a newer release and `--list` marks installed and newer versions. The check is fail-soft (5 second timeout, 2 MB cap, shape validated, HTTPS to warlock.js.org only): a failure prints the bundled notes plus one warning line and leaves the exit code unchanged. Pass `--offline` for the previous bundled-only behaviour. `--json` adds `installedVersion`, `latestVersion`, and per release `installed` and `source`.

### Added

- `npx warlock release-notes` includes the 5.47.2 notes: release notes that show newer releases, `preload.configuredConnectors` for CLI commands, a per-project dev dependency cache, and early warnings for imports the production build rejects.

- `preload.configuredConnectors` for CLI commands: starts the early-phase connectors the app lists in `warlock.config.ts > connectors` (the queue, for example) without importing every module's `main.ts`, so an app's own command can dispatch queue jobs. It works with or without `connectors`; `mainModules: true` still implies it, and commands that set neither are unchanged.
- `warlock check` reports `WL9027` (a warning) when a file the production server bundle compiles, meaning any non-test source file under `src/web` and the project files they import, imports a static asset or a `?raw` or `?url` query, or a bare `?worker` query (worded as "may fail"). `warlock dev` accepts these imports and `warlock build` fails on them; the message names the file, the import and the build error's advice (move the file to `public/` and reference its root URL). Files only the browser build reads are not reported.

## 5.47.1 - 2026-11-07

### Added

- `npx warlock release-notes` includes the 5.47.1 notes: how to check whether a model field holds a value (`isFilled()` or `== null`; `has()` is true for a `null` column; defaults apply only to missing keys).

## 5.47.0 - 2026-11-06

### Added

- `npx warlock release-notes` includes the 5.47.0 notes: image tool results stored as parts, workspace search that skips dependency folders and a live shell output hook, PostgreSQL sessions in UTC, the save's changes in `saved` / `updated` listeners, mixed page-route segments, model lifecycle and tiered pricing tables, long MCP calls, single-file array uploads, and the test server loading app modules again.

### Fixed

- **A single upload under an array field validates** — `v.array(v.file())` now accepts one file sent without `[]`, and `request.files(name)` returns it as a one-element array. `UploadedFile` carries a registered brand so validators can recognise it.
- `createTestHttpServer({ loadAppModules: true })` served an empty application: module discovery read the project files but never classified them, so no `routes.ts` or `main.ts` was imported and the router and `main.ts` registries stayed empty. Files are now classified after they are read.
- `loadAppModules: true` now throws, naming the project root and file counts, when the project has route or `main.ts` files on disk and none were loaded, instead of silently serving no routes.
- Modules loaded for one project root are no longer reused when a worker moves to another root.
- The boot manifest path (`.warlock/manifest.json`) is resolved from the current directory on each use, not once when the framework is imported, so a process that changes directory never reads or writes another project's manifest.

## 5.46.0 - 2026-11-06

### Added

- `npx warlock release-notes` includes the 5.46.0 notes: secure notification recipient types, PostgreSQL array and JSON column fixes, `Model.exists` and `whereNot(field, value)`, `migrate --fresh` clearing the seed log, `warlock seed` loading module `main.ts` files, tsconfig path aliases in Vite, the `warlock dev` PID file, and stale-typings detection.
- `CLICommandPreload.mainModules`: opt a command into importing every module's `main.ts` (no routes, events or locales) after its declared connectors and the app's configured early-phase connectors start. Off by default so other commands stay fast.
- The `WL9022` message (a server-only file importing a `.client` module) now says that a value shared by browser and server code belongs in the module's `web/` folder.
- `warlock typecheck` and `warlock check` report one `WL7103` warning, ahead of the errors, when the compiler finds errors and the generated typings in `.warlock/typings` are missing or older than the files in `src`. Run `warlock generate.typings` and typecheck again before fixing them. The warning does not change the exit code.
- `warlock dev` writes `.warlock/dev.pid` with the PID of the process that actually serves, and removes it on exit. Stop the dev server with `kill "$(cat .warlock/dev.pid)"`.
- `responseSchema` accepts an array of plain objects as a one-element tuple: `items: [{ id: "int", label: "string" }]`. The element may be an object shape, a cast or a resource; `"object[]"` stays the cast for an untyped array of objects. Types and generated typings follow the element shape.

### Changed

- The generated notifications scaffold declares `recipientType: "recipient_type"` in the notification model's `columnMap`, adds the column to its schema and migration, and passes `idType: "integer"` to match the scaffolded auth models, so identities that share an id never read each other's notifications. The generated controller spec fixture writes the recipient type on the rows it creates.

### Fixed

- `warlock add test` pins `@vitest/coverage-v8` to the same exact version as `vitest` (5.0.5), instead of a caret range that resolved to 5.1.0 beside the starter's vitest 5.0.5. npm 10.9 and 11 crashed while installing a freshly scaffolded app with the test feature. A spec now fails when a feature adds a package that peers on a starter dependency at a version other than the starter's pin.
- `warlock add web` pins `@mongez/react-localization` to 3.5.1, the version its exact peer on `@mongez/localization` requires, so the starter's localization pin cannot split from it when a newer patch ships.
- `warlock migrate --fresh` now empties the seed log (`_seeds` and `_seed_records`) after rebuilding the schema. Before, the next `warlock seed` saw every `once` seeder as already executed and silently did nothing against an empty database. A `warlock seed` run that skips every seeder now prints a warning.
- `warlock seed` imports every module's `main.ts` after its connectors start, together with the early-phase connectors listed in `warlock.config.ts > connectors` (the queue, for example), so registries filled in `main.ts` are populated while seeding and a seed can import a `main.ts` that uses the queue.
- The test server no longer fails at boot with "Cloud storage requires the AWS S3 SDK packages" when the default storage driver is a cloud driver and the storage fake is on. In the test environment the storage connector builds the configured default on first use instead of at boot; with the fake on, every driver is a local one.
- The dev server and the test server find the app's modules when the project path contains glob characters such as `[`, `(` or `{`. File discovery now globs relative to the directory instead of prefixing the pattern with the absolute path.

## 5.45.0 - 2026-11-05

### Added

- `npx warlock release-notes` includes the 5.45.0 notes: images in tool results, metered compaction summaries and length-retry control, `clearAtLeast` for tool-result clearing, context windows for every known model and `modelContextWindow`, Windows PowerShell 5.1 detection, several remembered shell approvals with refusal reasons, flat `spilledTo` on tool results, and the process supervisor's `pidWaitMs` / `setupTimeoutMs`.

## 5.44.0 - 2026-11-05

### Added

- `npx warlock release-notes` includes the 5.44.0 notes: window-relative compaction triggers and model context windows, compaction summariser input limits and required headings, `ai.retryModel`, per-call prompt cache keys and cache fingerprint diagnostics, workspace command rules with approval, bash/PowerShell/cmd interpreters, tiered edit matching, the `afterEdit` hook, spilled tool output, and the `fetch_url` built-in extractor.

## 5.43.0 - 2026-11-01

### Added

- `npx warlock release-notes` includes the 5.43.0 notes: sliding cache expiry (`cache.extend`), `idempotent()`, probabilistic cache structures, job timeouts, and AI semantic routing, tool-result memoization and in-flight model-call dedupe.

## 5.42.0 - 2026-11-01

### Added

- `http.securityHeaders`: security response headers on every response, on by default. They are set in the server's first `onRequest` hook on the Node response, so routed handlers, static files, 404s, early refusals (CORS, 413, 429, 405, malformed URLs, the page host's refusals), SSR pages and handlers that call `reply.raw.writeHead()` all carry them, in production, `warlock dev` and `createTestHttpServer`. Defaults: CSP `frame-ancestors 'none'` with `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy` that keeps camera, microphone and geolocation to the app's own pages and turns accelerometer, gyroscope, magnetometer and usb off, and, in production only, `Strict-Transport-Security: max-age=31536000; includeSubDomains` (`preload` is opt-in). Each header is configurable or `false`; `http.securityHeaders: false` disables all.
- A route can override or opt out with the `securityHeaders` route option, for example an embeddable widget with its own `frameAncestors`.
- With `http.csp` on, the response carries one `Content-Security-Policy` header with `frame-ancestors` once; a `frame-ancestors` in `http.csp.directives` wins over `securityHeaders.frameAncestors`.
- Exported `buildSecurityHeaders`, `mergeSecurityHeadersConfig`, `resolveSecurityHeadersConfig`, `applySecurityHeadersToRaw`, `applyRouteSecurityHeaders`, `registerSecurityHeaders`, `serializePermissionsPolicy`, `frameOptionsFor`, `frameAncestorSources`, `effectiveFrameAncestors`, `DEFAULT_PERMISSIONS_POLICY`, `DEFAULT_REFERRER_POLICY`, `DEFAULT_HSTS_MAX_AGE`, `SECURITY_HEADER_NAMES` and the types `SecurityHeadersConfig`, `HstsConfig`, `FrameAncestorsPolicy`, `RouteSecurityHeaders`.

### Changed

- Apps that do not set `http.securityHeaders` now send the headers above. Pages that frame your own site need `frameAncestors: "self"`; embedded third-party frames that use the camera, microphone or geolocation need to be listed in `permissionsPolicy`. Opt out with `http.securityHeaders: false`.

### Fixed

- **A route's `serverOptions.bodyLimit` now works under `warlock dev` and the HTTP test server.** Both used to answer 413 for every body above the global limit, so the option only took effect in a production build. The dev dispatcher now holds each request to its matched route's `bodyLimit` (the global `http.bodyLimit` otherwise): a declared `Content-Length` above the limit is refused before the body is read, and a chunked body is counted as it streams and refused as soon as it passes the limit, with the same 413 `FST_ERR_CTP_BODY_TOO_LARGE` as production. Changing a limit applies on the next hot reload. Multipart uploads stay bounded by `http.fileUploadLimit`.
- **A route's `serverOptions.preParsing` hooks now run in the dev server**, and may replace the payload stream, as in production.
- **The dev server warns about `serverOptions` it cannot apply.** One boot warning per route and key for `schema`, `errorHandler`, `onSend`, `onResponse` and the other registration-time options, so a dev/production difference is no longer silent.

## 5.41.0 - 2026-10-29

### Added

- A second UI kit for the design system: Mantine. `warlock add design-system --kit mantine` (or `warlock add mantine`) installs Mantine with the same component files, props, hooks and validation-error display as the shadcn kit, bound to Mongez React Form (`@mantine/form` is not used). It does not need Tailwind. It adds exact versions of `@mantine/core`, `hooks`, `dates`, `notifications`, `modals` and `dayjs`, writes `postcss.config.mjs` with `postcss-preset-mantine`, puts Mantine's stylesheet imports in `src/web/app.css`, and wires `src/web/root.tsx` (colour scheme script, `mantineHtmlProps`, and a provider mounting `MantineProvider`, the modals manager and the notifications host). Existing files are preserved, and a root with a custom shape is left alone with the lines to add printed.
- The Mantine kit ships `src/web/design-system/mantine-theme.ts` (the design tokens you edit), `notify` and `notifyOnSubmit` (toasts that plug into `useSubmitForm` and `useSubmitAction`), `confirm()` and a `PaginatedTable` shaped after the paginated list response.
- `warlock add design-system --kit <shadcn|mantine>`: `shadcn` stays the default and still requires Tailwind. The two kits exclude each other: asking for one while the other is installed (detected from files and dependencies), or both in one command, fails before anything is installed or written, with the steps to switch.

## 5.40.1 - 2026-10-29

### Fixed

- `warlock add` no longer stops when `warlock.config.ts` cannot be loaded. A config that imports a package which is not installed yet (for example the web connector, before `warlock add web` has installed it) printed `Failed to load warlock.config.ts` and aborted the very command that installs the missing package. The command now prints a warning and continues without the config.
- A failed `warlock.config.ts` load is no longer cached, so a later load in the same process retries instead of replaying the first error.
- `warlock add design-system` writes controls and hooks that pass the app's Oxlint config; before, `warlock dev` reported `curly` and `react(immutability)` errors in `src/web/design-system/`.

## 5.40.0 - 2026-10-29

### Added

- `http.logPhases: "info"` brings back the per-phase request lines at `info`. They are written at `debug` by default (see Changed).
- `appSingleton(key, create, { dispose, disposeOnReload })`, with `peekAppSingleton`, `disposeAppSingleton` and `disposeAllAppSingletons`: process-wide values stored on `globalThis` under `Symbol.for(key)`. In `warlock dev` a source file can be evaluated more than once (every hot reload creates a new generation, and a module that must stay in the page renderer's Vite graph is a second copy), so a module-level variable installed by a connector can read as empty in a route. A singleton is shared by every copy, is disposed on application shutdown and dev restart, and with `disposeOnReload` is disposed when its module reloads.
- A dev-server hot reload now runs in a fixed order: new requests wait, requests already running finish on the old code (up to 5 seconds), the old modules are disposed and the new ones imported, then the held requests continue on the new code. A request that waits more than 15 seconds for a reload is answered with `503` and `Retry-After` instead of failing midway or getting a 404. Exports `reloadGate` and `whenReloadSettled` for code that needs to wait for a reload.
- `warlock check` prints one line to stderr when each step starts and ends, and the conventions step reports its milestones (facts collected, every 1000 files with the slowest rule so far). stdout is unchanged, so `--json` still prints only the JSON report.
- Each convention rule has a time budget over a run (30 seconds by default). A rule that goes over it is skipped for the remaining files and reported as a `WL9026` warning naming the rule and the time it used, instead of hanging the command. Set `ruleBudgetMs` in `.warlock-check.json` to change it; `0` turns it off.

### Changed

- With `http.log: true`, each request now writes one `info` summary line (`GET /orders 200 12ms [request id]`) and its per-phase lines (executing, middleware, handler, response, and the validation steps) at `debug`, so a polled endpoint no longer floods the log. Warnings and errors keep their level, and a 5xx still leaves its single `request.<phase>` error record instead of a summary line. Set `http.logPhases: "info"` for the old verbose output.
- Documented that `Application.onceBooted` / `whenBooted` is the app-level ready hook: it runs after every connector has booted and started, in `warlock dev`, `warlock start` and production builds, once per process (HMR reloads do not re-run it).

### Fixed

- On Windows, image variants failed with a 500 when the cache folder sat deeper than about 100 characters under the project: sharp cannot open a path over 260 characters, and the temporary file name carried the full 64-character hash. The temporary file is now a short `.t-<random>.tmp` beside the target; stale ones are still cleaned up, and the older `.tmp-` names are still recognised.
- On Windows, `warlock typecheck`, `warlock check` (changed-file selection) and `warlock inspect` compared the compiler's forward-slash paths with backslash paths and found no files or imports, so aliased imports looked unresolved and changed-file runs checked nothing. Paths are now normalised.
- The development model registry kept a different key for a deleted model than for the published one when the project path contained a Windows 8.3 short name or a link, so removals were not recorded against the right entry.
- The capability inventory could report the framework's own file as the place a capability was defined when running on Windows.
- The end-to-end browser finder built Linux and macOS candidate paths with the host's path rules; it now uses the rules of the platform it is asked about. The test-worker recommendation reads Linux cgroup paths with POSIX rules on every host.
- On Windows, the end-to-end app fixture linked the project's pnpm `node_modules` folder as a whole, which made every package look missing (Windows resolves pnpm's relative links against the junction, not the folder that holds them). Each package is now linked on its own there.
- On Windows, the end-to-end browser (and app fixture) started with an environment that had no `LOCALAPPDATA`, so Chrome could not find an app-data folder, ignored the owned profile and never opened its DevTools endpoint. The isolated environment now gives Windows programs an app-data folder inside the owned directory, plus the system variables they need to start.
- On Windows, the end-to-end browser teardown failed when one of the browser's helper processes exited while its process tree was being ended; that case is no longer an error.
- On Windows, `warlock release` linked `node_modules` into the frozen source and the staged release with a directory symlink, which needs administrator rights; it now uses a junction, which does not (no change on Linux and macOS).
- A hot reload after a small edit re-processed and re-imported thousands of modules (a three-file change reported `+2309 modules` and took almost a minute). Importers that reach the changed file only through `import type` / `export type` are no longer invalidated (the compiler erases those imports), only the changed files are re-read from disk, and the `+N modules` count is now reported per changed file instead of as a running total.
- Starting `warlock dev` on a large app spent most of its scan time re-parsing every known file each time a new file was added, so the work grew with the square of the file count. Only files that mention the new file are checked now.
- The typings manifest and other small JSON state files were written in place, so another process reading one during a rewrite could see a truncated file and fail with `Unexpected end of JSON input`. They are now written to a temporary file and renamed.
- `warlock check` could run for tens of minutes in the conventions step on a large app. The `.client` boundary rule (`WL9022`) re-read, re-parsed and re-resolved every shared file for each controller, service, model and route it checked, so the work grew with server-only files times the size of the import graph. Import chains are now read once per run and files known to reach no `.client` module are never walked again, which makes the step roughly linear in the number of files.
- The conventions step listed and parsed the project twice to collect its project-wide facts; it now lists the files once.
- A check over thousands of files stalled for several seconds at a time, and used far more memory than needed, because every parsed syntax tree kept its parent links in a `WeakMap`, which the garbage collector resolves slowly once many trees are alive. Parent links are now stored on the nodes themselves, and each file is parsed once per rule instead of several times; the conventions step on a 7,500-file app dropped from about 105 s to about 14 s, and no rule is skipped by the time budget.
- A spec or test file placed next to a CLI command (for example `import-guides.command.spec.ts` beside `import-guides.command.ts`) no longer breaks `warlock migrate` and every other CLI command. Command discovery now skips `*.spec.*` and `*.test.*` files, so a `vi.mock()` call in a test is never imported outside Vitest. The same rule now applies to `main`, `routes`, `worker`, `events` and locale files.

## 5.39.2 - 2026-10-27

### Added

- `warlock check` rule `WL9025` (warning): `model.merge({ column: {...} })` on a Cascade model whose `static schema` declares the column as an object, record or array-of-objects validator. `merge()` deep-merges, so keys the new value omits stay stored; the message suggests `set({ column: ... })` or `set("column", value)`. Receivers resolve like `WL9021`; there is no autofix.

## 5.39.1 - 2026-10-26

### Added

- A migration that runs long prints `still running "<name>", step N of M, <n>s elapsed` at 30 s and then every 60 s. Migrations are not aborted by default, so a long index build is never left half-applied.
- `warlock migrate --timeout <seconds>` (or `WARLOCK_MIGRATION_TIMEOUT_MS`, in milliseconds) opts in to a hard limit per migration. A migration that exceeds it fails with a message naming it, and the command exits 1.

### Fixed

- `warlock migrate` exited without releasing the migration lock or closing the database client, on success, on failure and on `Ctrl+C` / `SIGTERM`. Server-side sessions and the lock document were left behind for the server to expire, so a run started soon after another could stall. It now releases the lock and closes every data source before the process exits on every path (exit 130 / 143 on an interrupt), with a bounded wait so shutdown cannot hang.
- A failed migration reports which migration (and, on MongoDB, which step) failed, that no ledger row was written, and how to recover.
- `build.singleBundle` no longer bundles Vite when an app lists `vite` under `devDependencies`. Only `dependencies`, `optionalDependencies` and `peerDependencies` count as declared by the app, so a dev dependency no longer turns a framework's lazy `import()` into an inlined package (which had grown `dist` by about 60 MB and staged the `rolldown` and `lightningcss` native addons).
- Build-time tools (`vite`, `rolldown`, `lightningcss`, `esbuild`, `oxc-parser`, `@vitejs/*`, `@babel/*` except `@babel/runtime`, and their platform packages) are never bundled or staged by `singleBundle` builds when framework code imports them, even when the app lists them under `dependencies`. They are kept in one list. A third-party library that imports one at module level is still bundled so it keeps working with no `node_modules`. The throwing stand-in for `oxc-parser` applies only when the app does not declare it. Imports from your own source files are unaffected.
- A native package installed under an npm alias (`"node-pty": "npm:@lydell/node-pty"`) is staged in `dist/node_modules` under the name that is imported (`node-pty`), not under the real package name, so the import resolves from `dist/`.
- Native packages are staged only when the finished bundle still imports them.
- The build prints a warning naming a native package it could not copy because its `os` / `cpu` / `libc` exclude the build machine, instead of skipping it silently.
- The HTTP test server's shutdown now stops every `@warlock.js/scheduler` scheduler that is still running. An app that starts a scheduler from a module's boot file (as the scaffolded app does) left a timer armed in the Vitest main process, so a green run ended with `close timed out after 10000ms` and `something prevents N Vite servers from exiting`, about ten seconds late. The connectors manager now stops running schedulers, waiting up to `app.shutdownTimeout` for in-flight jobs, before it tears the connectors down; this also applies to `warlock start` and other shutdown paths.

## 5.39.0 - 2026-10-26

### Added

- `warlock doctor` check `config-app-imports`: warns when a file under `src/config` imports (statically or with `import()`) anything under `src/app`, naming the file and the import. Type-only imports are not reported.
- Route option `handlesRefusals` and the `refusalStatusOf(request)` helper. A `GET` route marked `handlesRefusals` answers core-level refusals for requests that accept HTML.
- `warlock release-notes` prints the family release summaries that now ship inside the package (`releases/<version>-summary.md`, 5.30.0 onward). With no arguments it prints the installed version's summary; `--from <version>` (optionally `--to <version>`) prints every release after it, oldest first, led by a combined list of breaking changes; `--version <v>` prints one release; `--list` lists the versions with dates; `--json` prints `{ versions: [{ version, date, breaking, markdown }] }`. It reads files only, so it needs no network and no booted app. A version the package does not ship is reported with its GitHub release URL.
- `warlock upgrade`, `warlock upgrade --check` and `warlock update` end with `What's new: npx warlock release-notes --from <old>`, and the `AGENTS.md` section that `warlock agents-md` generates names the installed version and the command.
- The `update-packages`, `deploy-release` and `upgrade-from-5-29` skills tell agents to run `npx warlock release-notes --from <current>` before upgrading.

### Changed

- `--version` and `-v` print the Warlock version only when no command is given, so a command can take its own `--version` option.
- The production bundle defines `globalThis.__WARLOCK_PRODUCTION_BUNDLE__` as `true`, so framework branches that only the development server or the build can reach are removed from it together with the modules they import. A `build.define` entry of the same name overrides it.

### Fixed

- `WL9024` applies to any integration spec (any `*.spec.ts` or `*.test.ts` that is not `*.unit.*`, or anything under `tests/`), and its fix text now says to rename the file to `<name>.unit.spec.ts` outside `tests/` (it still said `*.test.ts` to `*.spec.ts`). This corrects the 5.38.0 note below.
- `warlock upgrade --check` installs in the scratch copy with `npx -y npm@11.6.2` when the npm on PATH is older (npm 10.9 crashes on the family's lockfile with `Cannot read properties of null (reading 'edgesOut')`, which skipped every later step); `--from` is inferred from the installed `@warlock.js/core`.
- Loading config files walked every module the config reached. `loadConfigFiles` registered each config file together with its whole transitive import graph (dynamic `import()` included), file by file, in every process that loads config. A config such as `src/config/web.ts` whose `errors.report` imported an application service made each test worker spend minutes in setup; the walk grew with the size of the application (about 480 seconds for a 3,000-module graph, measured). Config files are now registered with their direct import edges only; the dev server still builds the full graph from its own scan.
- A request core refuses before routing answered raw JSON to a browser: a dot-segment or path-traversal path on the public mount (`/public/../x`, 403) and a malformed URL (400). When the app has a route marked `handlesRefusals` (the web package's page catch-all), a `GET` or `HEAD` request that accepts `text/html` is handed to it; other requests keep the JSON answer.
- `build.singleBundle` now builds an app that uses `@warlock.js/web`: the server pages and routes are inlined into `dist/app.js`, and `node dist/app.js` starts from a copy of `dist/` with no `node_modules` above it.
- Optional integrations need no hand-written `external` list. In a `singleBundle` build, a lazy `import()` or `require()` of an optional peer (or optional dependency) that a framework package lists and the app does not declare stays a lazy runtime import that never runs, and the build report names it. An import the app itself makes, or a package the app declares, is still bundled or fails the build.
- Native addons are handled automatically in a `singleBundle` build. A package with a `.node` binary (or a napi loader whose platform package holds one) stays external and is copied into `dist/node_modules/<package>` with only what it needs to load: its JavaScript, binaries and data files, the dependencies it loads and the platform packages that match this machine. The build report names each one.
- `warlock build` prints the number of files and the total size of `dist/` when it finishes.
- A `singleBundle` build settles `process.env.NODE_ENV` to `"production"` inside `react`, `react-dom` and `scheduler` only, so React's development build is dropped from the bundle. A `process.env.NODE_ENV` entry in `build.define` turns this off. Other reads of `NODE_ENV` are untouched.
- In a `singleBundle` build the native parser `oxc-parser`, imported by framework code that only the build, check and scan commands call, is replaced by a module that throws if it is ever called. The build names it, and `dist/node_modules` is created only for native packages the app itself uses.
- `warlock build` in a source checkout runs the route-registration child from its TypeScript source through the CLI loader when the compiled child is absent, instead of failing.
- A `singleBundle` build failed on `react-dom/server.node`: the native-addon plugin took any import specifier ending in `.node` for a compiled addon. It now treats only a path that resolves to a real `.node` file as one.

## 5.38.0 - 2026-10-25

### Added

- Test file convention: `*.unit.spec.ts` and `*.unit.test.ts` run in the Vitest `unit` project (no setup files, no app boot, threads pool); every other `*.spec.ts` and `*.test.ts`, and anything under `tests/`, runs in the `integration` project. `guardUnitProject()` checks the `.unit.` files, and `WL9024` now flags any integration spec that never touches the app and suggests renaming it to `<name>.unit.spec.ts`. Existing apps keep their own globs; the 5.38 upgrade note and the `test-runtime-worker-lifetime` step list how to adopt the convention.
- Validation messages name a field without a translated label in words: `max_dumbbell_kg` reads "Max dumbbell kg" and `firstName` reads "First name" instead of the raw key. Labels under `attributes.<field>` still win, and `validation.attributes.<field>` is read too when `validation.attributeGroup` is not set. Only the validated field and sibling fields a rule refers to are turned into words. `validation.humanizeAttributes: false` keeps the raw key.
- `warlock doctor` check `validation-labels` (`WL4002`), off by default: with `validation.warnMissingLabels: true` it lists request-schema fields that have no label in a locale of `app.localeCodes`.
- `warlock check` rule `WL9021` (warning): a Cascade column read or written as a model property (`user.email`). It recognises instances from `new User()`, the single-record finders (`find`, `first`, `create`, ...), a `User` annotation and `this` inside a model class, and compares the name with the keys of the model's `static schema` when they can be read statically. `warlock check --fix` rewrites reads to `model.get("column")` and plain `model.column = value;` statements to `model.set("column", value)`.
- Every 5xx the HTTP layer answers writes one error-level log record (`module: "http"`, `action: "request.<phase>"`), once per request, in the same shape as the page-failure record of `@warlock.js/web`: `name`, `message`, `stack`, `phase` (`csrf`, `middleware`, `validation` or `handler`), `file` (the routes file), `routeName`, `routePath`, `handler`, `middleware` (the middleware that threw), `method`, `pathname` (no query string), `requestId` and `statusCode`. It covers throws from route middleware, request validation and controllers, and a 5xx a handler returned without throwing; a returned `503` is treated as an intentional answer and not logged. A 4xx is never logged as an error. With no log channel configured the failure still goes to `console.error`.
- In `development` the JSON error body of a thrown error and of the opaque 500 includes `requestId`. Production bodies are unchanged.
- Persistent request log, `http.logging.requests`: one redacted JSON record per request, written after the response is sent through buffered logger channels. A record holds the id and trace id, time, method, URL (credential query values masked), route name and pattern, params, query, headers, body, `session: { userId, userType }`, IP, status, duration, response size (and headers and body when `include.response` is on), phases, the log entries emitted during the request, a query summary (count, slowest query, N+1 findings) and, for a `5xx` or a request that threw, the error with its stack, phase, page file and site. `RequestLogRecord`, `listRequestLogs()`, `getRequestLog()`, `requestLogToCurl()` and `compileRequestLogFilter()` are exported.
- `http.logging.requests` options: `enabled` (default on in development, off elsewhere), `channels` (logger channel names or instances; default a daily JSON-lines file `storage/logs/requests/YYYY-MM-DD.jsonl`), `only` (`"all"`, `"errors"`, `"slow"`; default `"all"` in development and `"errors"` elsewhere), `slowMs`, `sampleRate` (errors are always kept when `only` includes them), `include` (`headers`, `body`, `query`, `params`, `session`, `response`, `stack`, `logs`, `queries`, `phases`), `maxBodyBytes` (default 16 KB, a larger body ends with a truncation marker) and `retention: { maxDays, maxSizeMb }` for the default file channel, which prunes on boot and when a new day's file starts.
- Outside development the request log records request headers through an allowlist, and leaves the request and response bodies out unless `include.body` / `include.response` is set. The logger's redaction, `http.logging.private` URL rules and a route's `logging: { body: false, query: false }` apply to every record, and uploaded files are recorded as `{ file, mimeType }` only.
- `warlock logs requests [--status 5xx|404] [--route name] [--since 1h] [--limit n] [--json]` lists persisted requests and `warlock logs request <id> [--json]` prints one in full. Neither boots the app.
- MCP tool `request_log` (read-only): lists persisted requests with `status`, `route`, `method`, `since`, `q` and `limit` filters, or returns one full record by `id`.
- Skill `request-log`.

### Changed

- `warlock add test` generates the new layout: the `unit` project includes `src/**/*.unit.{spec,test}.ts`, and `integration` includes `src/**/*.{spec,test}.ts`, `src/**/tests/**/*.{test,spec}.ts` and `tests/**/*.{test,spec}.ts`, excluding `*.unit.*`. An existing `vite.config.ts` is never overwritten.
- The three separate error-level entries for a 5xx (`request-error`, `model-write-validation-error` and `unhandled-request-error`) are replaced by the single record above. The per-request `http.log` line is unchanged.
- `setupTest({ lifetime: "file" })` opts one file out of a worker-scoped runtime (`tests.lifetime: "worker"`). The worker's shared runtime is shut down, the file boots a fresh one that its own `teardownTest()` closes, and the next file returns to the worker lifetime. Use it for a spec that changes global configuration the per-file reset does not undo.
- A worker-scoped runtime now resets more between files, in addition to the database and the fakes: test HTTP servers left open are closed, the request context is cleared, the route table returns to the snapshot taken after the app booted (routes a file registered by hand are removed, the app's own stay), and a real in-memory cache driver is flushed. `router.captureBootSnapshot()` and `router.restoreBootSnapshot()` are the router side of it.
- Per-phase boot profile. With `tests.profileSetup: true` or `WARLOCK_TEST_PROFILE=1`, each file's profile also carries one `connector.<name>` entry per connector (`boot()` plus `start()`) and `appModules`, `startHttpTestServer()` prints and publishes its own phases, and `TestSetupReporter` prints the phases (config, translations, connectors, fakes, routes, reset, teardown), each connector, the HTTP test server's boot and the slowest files in the run summary. `WARLOCK_TEST_PROFILE_JSON=<path>` or `new TestSetupReporter({ json, slowest })` also writes the profile as JSON. `connectorsManager.observeTimings()` exposes the connector timings.
- `guardUnitProject()` in `@warlock.js/core/vite`: a plugin for the Vitest `unit` project that fails a spec importing a connector, `connectorsManager`, `bootstrap` or a test-server helper, or calling `setupTest()` without `{ mode: "unit" }`, with a message naming the import and pointing to the integration project. `setupTest()` outside unit mode also throws when `WARLOCK_TEST_PROJECT=unit`.
- `warlock check` reports `WL9024` (a warning) for an integration spec (`*.test.ts`, or a spec under `tests/`) that imports nothing needing the app, with the hint to move it to the unit project.
- Upgrade codemod `test-runtime-worker-lifetime` lists where an existing app can opt in to the worker lifetime (`src/config/tests.ts` without a `lifetime`) and a `unit` project without `guardUnitProject()`. It edits nothing; existing apps keep their test configuration. The 5.38 upgrade note says the same.
- `warlock add test` generates the worker lifetime as the default: `src/config/tests.ts` sets `lifetime: "worker"` and `resetDatabase: true` unless `WARLOCK_TEST_LIFETIME=file`, the integration project has `isolate: false` from the same variable, and the `unit` project runs in threads with `guardUnitProject()`. Existing files are never overwritten.
- Auto-loaded `utils/locales.ts` is deprecated. The development and production-build warning now names every legacy file, and `WL9101` already lists them in `warlock doctor`. Removal is planned for v6, not this release; move to `utils/locales.json` with `warlock doctor --fix`.
- The starter template (`create-warlock`) ships JSON dictionaries (`app/auth/utils/locales.json`, `app/shared/utils/locales/*.json`) instead of `utils/locales.ts`.
- The `console.error` fallback for an unhandled request error, used when no log channel is configured, ignores passive channels (see `LogChannel.passive` in `@warlock.js/logger`), so the request log's log collector never silences it.
- `warlock ai` no longer marks `--model` as required in its option list; `warlock ai measure` still requires it and reports a missing value.

### Fixed

- Loading `warlock.config.ts` keeps `@warlock.js/*` imports external even when the project's tsconfig `paths` maps them to local source (a monorepo checkout). The config bundle used to inline a second copy of core and the web connector, whose container never held the application's HTTP server.
- The HTTP test server (`startHttpTestServer()`) registers the connectors `warlock.config.ts` declares, as `warlock dev` does. The web connector was never started under it, so a page request answered 404.
- A test run that booted the web connector no longer ends with `something prevents 2 Vite servers from exiting` and `close timed out after 10000ms`. `stopHttpTestServer()` and the worker teardown shut the web connector down even when it had booted but not started, closing Vite, its HMR websocket and its file watchers, and teardown names any connector still active afterwards.
- The 5.36 upgrade note and the testing docs and skills now say that Vitest 5's `clearMocks: true` default also clears calls a module made when it was imported (a scheduler registering jobs from a `main.ts`), before the first test runs. Import the module inside the test, or set `clearMocks: false`.
- `warlock upgrade --check`: rehearses an upgrade on a scratch copy of the app and never writes the real project. The project (without `node_modules`, `.git` and `storage`) is copied to a temporary directory, the upgrade (`package.json` and codemods) is applied there, dependencies are installed there with the app's package manager, and typings, typecheck, `warlock doctor` and the `unit` Vitest project run against the result. The report lists the breaking changes that hit the app and the outcome of each step. Every child process runs one at a time, at low priority, with a heap cap (`--memory-mb`, default 4096) and a time limit (`--timeout-minutes`, default 20); `--skip-install` applies the upgrade to the copy and stops there, and `--keep` leaves the copy on disk. Exit code 1 when a step failed.
- `warlock doctor` check `sites`: in an app with `web.sites`, renders the root page of every site with fixed hostnames through the development page pipeline, in this process with no port, and fails (`WL5005`) with the status, the phase and the page file of any 5xx.
- Capabilities: `defineCapability<T>(name, { description, required })`, `provideCapability(capability, implementation)`, `useCapability(capability)`, `hasCapability(capability)` and `listCapabilities()` give a module-cycle-breaking slot a typed, discoverable home. `useCapability` throws `WL2008` when nothing provided it. `warlock doctor` warns (`WL2008`) when a required capability has no provider after boot (check `capabilities`).
- `warlock inspect --section wiring` and the MCP tool `inspect_wiring`: every auto-loaded file (config, locales, events, `main.ts`, `routes.ts`, workers) with its module and boot load order, followed by every capability slot with its provider and consumers. The section is part of the inspect report JSON Schema.
- New skill `use-capabilities`.
- `warlock agents-md` lists the skill of a package that ships a single `skills/SKILL.md` (for example the AI provider packages and `@warlock.js/sitemap`). Its slug is the front-matter `name`, else the package name.
- Package manager detection no longer lets a stale `pnpm-workspace.yaml` and `pnpm-lock.yaml` win over the lockfile actually in use. The order is now the `packageManager` field; then the manager that installed `node_modules` (`.package-lock.json` for npm, `.pnpm` or `.modules.yaml` for pnpm, `.yarn-state.yml` or `.yarn-integrity` for yarn, `.bun` for Bun); then the lockfile that lists every dependency of `package.json`, else `bun.lock`, else the most recently written one; a `pnpm-workspace.yaml` counts only when there is no lockfile at all. `warlock update` always prints which manager it chose and why.
- `warlock check` reports `WL9022` when server-only code (controllers, services, repositories, models, connectors, `routes.ts`, `main.ts`, `worker.ts`, `events/` and `*.server.*` files) imports a `*.client.ts(x)` module, directly or through other files. The message names the import chain, and a type-only import is not reported.
- `warlock check` reports `WL9105` when a translation key of a module dictionary is missing a configured locale. The configured locales are `localeCodes` in `src/config/app.ts`, or `localeCodes` in `.warlock-check.json`, which wins; the rule is skipped when neither names any.
- Opt-in `WL9023` finds hand-maintained `index.ts` barrels in app modules (an `index.ts` that only re-exports). It is off until `.warlock-check.json` sets `rules.WL9023` to `"warning"` or `"error"`.
- Per-feature locale files: `src/app/<module>/utils/locales/<feature>.json` is merged with the module's `utils/locales.json` in development, in the production build and in test workers, under the module's namespace unless the file names its own `$group`. A key may live in one file only. Web's per-page translation tables are built from the same registry, so they see the merged dictionary.
- `generate: { barrels: false }` in `warlock.config.ts` makes `warlock generate`, `warlock make` and `warlock add access` write no `index.ts` barrel (for models) and import the model file itself in the files they generate. The default stays `true`.
- `warlock doctor --fix` converts a legacy `utils/locales.ts` into `utils/locales/legacy.json` when the module already has a `locales.json`, as long as no key appears in both; it still writes `locales.json` when there is none.
- `warlock ai tools --tools <module>` lists each tool's estimated tokens per call and its per-provider schema findings (OpenAI strict, Anthropic, Google); `--targets`, `--warn-above`, `--fail` (exit 1 on an error-level finding) and `--json`.
- `warlock ai trace [runId]` reads the agent traces held by the running dev server: a run list, or one run turn by turn (system prompt hash, tools offered, calls, refusals, retries, usage, cost); `--diff <otherRunId>` compares the prompt and tool definitions of two runs; `--url`, `--devtools-path` and `--json`. Both need `@warlock.js/ai` 5.38.0 or newer.

## 5.37.1 - 2026-10-24

### Added

- `tests.resetDatabase` (`true` or `{ connection, except, only }`): with `tests.lifetime: "worker"`, truncates every table or collection of the data source before each file, keeping the migrations ledger and system collections, then runs `tests.resetBetweenFiles`. `resetTestDatabase()`, `workerDatabaseName(base)` and `testWorkerId()` are exported from `@warlock.js/core/tests` so each Vitest worker can use a database of its own.
- A worker-lifetime runtime closes the `createTestHttpServer()` servers a file left open before the next file starts, so their routes and ports do not leak across files.
- The setup profile reports `body`, the time between setup finishing and teardown starting. When a file-lifetime run of at least four files spends half or more of its time in setup, the worker summary and `TestSetupReporter` print a line recommending `tests.lifetime: "worker"`.
- `warlock add test` generates `src/config/tests.ts`. `WARLOCK_TEST_LIFETIME=worker` turns on worker lifetime and `resetDatabase`, and the generated integration project sets `isolate: false` from the same variable.
- Upgrade codemod `vitest-inline-project-plugins` lists a `lowerStage3Decorators()` call repeated inside a Vitest config that declares `projects`.

### Fixed

- Vitest 5 printed `The "<project>" project applies the same plugin multiple times: "warlock:lower-stage3-decorators"` when a config listed `lowerStage3Decorators()` in the root and again in an inline project. Instances after the first in a process now carry a numbered plugin name and skip modules that no longer contain a decorator, so the warning is gone and a project that does not inherit the root config still lowers decorators. The docs and skills explain `extends` for inline projects.
- `warlock check` reports `WL8010` when the installed `@warlock.js/*` packages are on different versions, naming the packages that differ from the newest one and pointing to `warlock update`. The family stays in lockstep: packages pin each other to the exact same version, so a mixed set is not a valid install.
- `warlock update` for npm projects removes the family's (and Vite's and Vitest's) entries from `package-lock.json` before the install, so one `npm install` re-resolves them together, and warns when the npm in use is older than 11.6.2, which `npm` 10 cannot always do (`ERESOLVE`, or a crash on the Vitest peer set). It names the install command of the package manager the project uses instead of a generic one.

### Changed

- The exact, cyclic pins between `@warlock.js/*` packages stay (the family is released in lockstep). To get past them, `warlock update` on npm removes the family's (and `vite`, `vitest`, `@vitest/*` and `@vitejs/*`) entries from `package-lock.json` and re-resolves them in one `npm install`; npm 11.6.2 or newer is required for that step, and `WL8010` reports mixed family versions.
- Package manager detection with several lockfiles side by side (and no `packageManager` field or `pnpm-workspace.yaml`) uses the most recently written one, the lockfile the project installs with, and `warlock update` says which it chose. `bun.lock` still wins over the `yarn.lock` Bun also writes.

### Fixed

- `warlock upgrade` no longer moves a `@warlock.js/*` dependency down: one already newer than `--to` stays as it is and is listed in the review list. Its install hint names the package manager the project installs with, not the first lockfile found.
- `@warlock.js/core` exports the shared `log` instance from `@warlock.js/logger`, so framework packages that depend on core write to the channels the app configured with `setLogConfigurations`.

## 5.37.0 - 2026-10-24

### Added

- `warlock release <action> [id]`: a deploy pipeline for applications, configured by the new `release` section of `warlock.config.ts` (`ReleaseConfig`, `ReleaseCheck`). `candidate` freezes a clean commit (`--commit`, `--allow-dirty`) into `.warlock/releases/<version>-<shortsha>/` with a manifest (version, commit, creation time, Node version, lockfile hash). `gate` runs an ordered list of named checks (default: typecheck, check, test, build) and stops at the first failure. `migrations --prove [--target]` snapshots the migration ledger, tables and indexes around a real run of the pending migrations and compares them with the expected set. `stage` copies the build and what is needed to run it. `activate [--preflight] [--dry-run] [--allow-same]` checks the staged files, the gate and that the version is strictly greater than the active one, then switches `current` with an atomic symlink, keeps `previous` and runs the restart command you configure in `release.restart.command`; Warlock never calls a process manager itself. `verify` retries a GET on `release.verify.url` and compares the reported version and commit with the active release. `rollback [--dry-run]` switches back and reruns the restart command; it does not roll migrations back. `list`, `status` and `prune --keep <n>` (the only command that deletes releases) complete the family. Every action accepts `--json`, and a manifest per release plus a `release.log` record what happened.

- `sites` route option and `router.group({ sites })` option: the `web.sites` keys a multi-site app offers a named API route to in the browser. Absent means shared by every site; a route's own `sites` replaces its group's. The route snapshot carries `sites` only on routes that declared it.
- The named route snapshot carries `guarded: true` on a route with an auth guard in its middleware chain (group middleware included), so browser route tables can leave it out for guests.

- In development, the first time a validation translation cannot be filled, a warning names its `validation.*` key.

### Changed

- **BREAKING** `warlock migrate --rollback` and `warlock migrate --fresh` print a destructive-operation summary (collections/tables dropped, fields/columns unset, document/row counts) before running. Outside development they ask for confirmation, and exit with code 1 when there is no terminal. New `--yes, -y` and `--force` flags confirm without a prompt.

### Fixed

- `warlock inspect` and the generated `AGENTS.md` list of "Mutating routes without an auth guard" counted only routes whose guard attached a `warlock.auth` descriptor. A middleware that declares itself a guard with `markAuthGuard()`, including one registered once on a `router.group`, now marks every route inside the group as guarded.
- `warlock check` (`WL9006`) treats `markAuthGuard(fn, false)` written inline in a middleware list as not a guard, and recognises a local factory such as `const requireAdmin = () => markAuthGuard(fn)` used as `middleware: [requireAdmin()]` in a route or group.

- The default validation message translation no longer returns a message with an unfilled `:placeholder`. When the browser form library is imported on the server, its English `validation.*` defaults share the translation registry and name the length value `:length`, where seal uses `:minLength` and `:maxLength`, so a `v.string().maxLength(5)` failure read "This input can not be greater than :length characters". The aliases `:length` (for `minLength` and `maxLength`) and `:matchingInput` (for `match`) are now mapped, and a translation that still cannot be filled falls back to seal's own message. App overrides of `validation.*` keep working.

- The dev loader hook answers stylesheet imports (`.css`, `.scss`, `.sass`, `.less`, `.styl`) with an empty module, so sitemap discovery works for a page whose component imports a stylesheet instead of failing with `ERR_UNKNOWN_FILE_EXTENSION`.

### Upgrading

- Deploy scripts and CI jobs that run `warlock migrate --rollback` or `--fresh` with `NODE_ENV` set to anything other than `development` must add `--yes` (or `--force`). A rollback that removes no data does not ask. On MongoDB, a plain `dropColumn()` in a migration's `down()` is now skipped (see the Cascade 5.37.0 notes).

## 5.36.0 - 2026-10-22

### Added

- `clientVisible` route option. Set `clientVisible: false` on a named API route to keep it out of every page's browser route table and out of client code. The route snapshot carries `clientVisible: false` only on such routes.
- `warlock check` reports `WL9019` (warning) for a browser route call (`apiHref()`, `useSubmitForm({ route })`) whose name cannot be read statically, and `WL9020` (error) for a browser reference to a `clientVisible: false` route.
- `build.budgets.payload` (`PayloadBudget` type) sets the inline payload budget for each rendered document. Web reads it; `warlock build` does not measure it.
- `page.measurePayload({ limit })` in the browser end-to-end kit records a document's inline payload under the evidence `payloads`.
- Static translation usage analysis for the client module graph: `scanTranslationSource`, `analyzeTranslationGraph`, `analyzePageTranslationUsage`, `readTranslationDeclarations`, `translationDeclarationUsage`, `isTranslationKeyUsed` and `mergeTranslationUsage`. A usage lists the exact keys (each with its subtree), the static prefixes of template keys, the key-shaped string literals and template heads found anywhere in the walked modules (`literals`, `literalPrefixes`), and whether any lookup is dynamic, with the source position of each dynamic lookup. Literal keys, module-level constants, literal choices, `useTrans()` bindings under any local name, and `config.translations` declarations are resolved; a translator passed on as a value, or a key with no static prefix, is dynamic. `isTranslationKeyUsed` also treats a name as the base of its count variants: `"cart.items"` reaches `cart.items_one` and `cart.items_other`, but not `cart.itemsTotal` or `cart.items_one.note`.
- `WL9104`: `warlock check` warns when a translation key in `src/web` is computed at runtime, because the page that renders it then ships every translation group. The warning points at the `config.translations` declaration that resolves it.
- `warlock upgrade` codemod `vite-8-vitest-5` (release 5.36.0): raises `vite`, `vitest`, `@vitest/*` and `@vitejs/plugin-react` in `package.json` (dependencies, devDependencies, `overrides`, `resolutions`), rewrites a test runner that imports `VitestTestRunner` from `vitest/runners` to `TestRunner` from `vitest`, and lists removed `vitest/*` entry points, a Vite config `esbuild` option and object `manualChunks` for review. A 5.36.0 note lists the Vitest 5 default changes.

### Changed

- `warlock add test` generates a runner that extends `TestRunner` from `vitest` (Vitest 5 has no `vitest/runners`) and declares `vitest` and `@vitest/coverage-v8` `^5.0.3`. `warlock add web` declares `vite` `^8.3.3` and `@vitejs/plugin-react` `^6.1.2`.

### Fixed

- The browser end-to-end kit keeps the reason a target was last observed as blocking when `page.click()` (and the `fill()` and `type()` calls that click first) or a wait runs out of time. A CDP timeout caused by the shrinking deadline no longer replaces that reason, so the error still reads, for example, "target is covered by DIALOG#modal" instead of a CDP timeout.

### Upgrading

- **BREAKING** The test kit needs Vitest 5. A runner that imports `VitestTestRunner` from `vitest/runners` fails on Vitest 5; run `warlock upgrade --from 5.35 --to 5.36.0` (codemod `vite-8-vitest-5`) or import `TestRunner` from `vitest` and call `this.onCleanupWorkerContext?.(cleanup)`. See the upgrade skill section "5.35 to 5.36 Vite 8 and Vitest 5".
- Vitest 5 sets `clearMocks` to true, writes `json` and `junit` reports to `.vitest/` and makes `VITEST_POOL_ID` 1-based. Review specs that rely on mock state surviving between tests.

## 5.35.0 - 2026-10-21

### Added

- Typed `AppError` domain failures with native HTTP handling and `http.errorResponse` context, preserving legacy HTTP error behavior.
- `listEndpoint` builds typed plural-key page responses from validated query controls and repository list callbacks, with bounded limits and explicit sort/filter whitelists.
- `assertResponseContracts` checks real HTTP responses against declared status schemas, with fixtures, resource support and optional complete status coverage.
- Web convention warnings for component size, multiple components, component-owned state/effects and handlers, native form controls and native validation; exported controller response schema warnings (`WL9013`–`WL9018`). Configure severity and component line limits through `.warlock-check.json`.
- `warlock check --fix` applies safe relative import extension fixes and exposes available edits through the optional JSON `fix` field.
- `warlock inspect --section files` lists every file under `src/` with its module, convention role, exports and resolved import graph without booting the app. The versioned report schema and MCP `inspect_files` tool expose the same section.
- `warlock explain <file>` prints exports, importers and transitively reaching routes/pages, with `--json` support. Error-code explanations continue to work.
- Per-page gzip JS/CSS build budgets with route overrides, warn/error enforcement, previous-build deltas, and `warlock build --json` reports. Existing apps remain report-only unless limits are configured.
- Browser `page.assertAccessible(options?)` using a pinned local axe-core injection over CDP, exact rule/selector allowances, violation diagnostics and accessibility evidence.
- Opt-in `tests.lifetime: "worker"` for Vitest forks in a single run with a shared module graph (`isolate: false`) and the generated cleanup runner. Connectors boot once per worker, file boundaries reset fakes/clock/IDs/private storage and await `tests.resetBetweenFiles`, and worker cleanup awaits shutdown. `getTestRuntimeStats()` exposes bootstrap/file counts. Unsafe pools, watch, isolation and missing runner configurations are refused.
- `setupTest({ mode: "unit", importModule })` loads configuration values once per module graph without bootstrap hooks, config special handlers, connectors, fake installation or native loader hooks.
- `tests.profileSetup` / `WARLOCK_TEST_PROFILE=1` report setup steps and teardown per file, with summaries per worker including final shutdown; the generated `TestSetupReporter` aggregates a run summary across workers. `setupTest({ file })` labels profiles.
- `recommendedTestWorkers()` from `@warlock.js/core/vite` respects CPU affinity and visible cgroup v2 CPU quotas. Testing docs/skills cover shared HTTP/database contention and affected-tests plus integration release gates, with a full suite nightly.
- `warlock add design-system` scaffolds app-owned accessible shadcn controls connected to Mongez React Form, with pinned dependencies, a Tailwind preflight before mutations, preservation of existing files, and dry-run support.
- `warlock generate page <path>` scaffolds a UI-only page and setup companion with route, loader and metadata; `--interactive` adds a feature hook.
- `warlock generate form <name> [--module <name>] [--endpoint]` scaffolds design-system controls, a shared Seal schema, a `useSubmitForm` hook and an optional guarded controller/route with validation and response schema.
- `warlock generate crud-ui <module>` scaffolds guarded list/create/edit pages, schema-backed forms, endpoint-derived filters, pagination and a delete action for conventional CRUD modules. All web generators support dry-run JSON reports and preserve existing files unless forced.

### Changed

- Document the development devtools captured-mail preview without logging message bodies.
- `warlock check --changed` includes transitive import dependents for scoped lint, conventions and related tests. Changed typecheck diagnostics now include transitive importers.
- New `warlock add test` configs split pure `*.spec.ts` files from integration `*.test.ts` and specs under `tests/`; only integration loads framework/HTTP setup. Existing configs are preserved. The generated runner requires Vitest 4.1.10 or newer.
- Reference workload before this change: 1,335 files, 3,532.79 seconds summed setup, 4,465.55 seconds wall time (reported on 5.33.0). No after measurement was run under the implementation check-once rule. The startup cost model changes from one bootstrap per file to one per active worker plus reset cost; this is not a measured wall-time speedup. Use the new profiling switch to compare the same suite and worker count.

### Fixed

- Restore application-config-only preload for feature generators, preserving configured notification locales and one-shot CLI exit. Correct cleanup test hooks to return void.

- Fix CRUD UI generation with the Oxc parser, ES2022-compatible tooling arrays, nullable component bodies, and app-free feature scaffolding. Align inspection CLI tests and convention error-code headings.
- Wait for owned MessagePort close events in the test-server disposal regression so referenced handles are actually released.

- Recognize required and optional auth descriptors in route inspection and generated agent summaries, including inherited session guards.
- Describe optional authentication as an anonymous security alternative in OpenAPI while keeping legacy guards required.
- Generate notification locale strings for every configured locale with an explicit English fallback.
- Exclude co-located tests and test-only directories from configuration discovery and reload.
- Register module JSON dictionaries in each test worker and remove them during teardown.
- Dispose HTTP test-server file runtime resources and pending loader acknowledgements on shutdown and failed startup.
- Native ESM loader registration shares a process-global promise across repeated initialization and module reloads; test startup skips the hook when an importer runs application modules through Vitest.

## 5.34.3 - 2026-10-20

### Fixed

- `warlock e2e` waits up to `browser.startupTimeoutMs` (new option, default 30 seconds instead of a fixed 15) for the browser's DevTools endpoint, so a slow first launch on a busy machine no longer fails the run.
- `ResponseStatus` includes 413 (`CONTENT_TOO_LARGE`) and 422 (`UNPROCESSABLE_ENTITY`), the statuses `response.contentTooLarge()` and `response.unprocessableEntity()` send, so `responseSchema` can declare them.
- Type Fastify error-response hook and test handler parameters explicitly, and align upgrade fixture expectations with the enabled explicit-any, brace and console rules.

### Added

- Opt-in `http.errorResponse` formats JSON error bodies at the transport boundary, including framework validation, unmatched routes, early parsing errors, rate limits and server errors, with a correlated request ID. Existing bodies remain unchanged unless configured.

### Changed

- Keep the upgrade toolchain's enabled explicit-any, brace and console rules in sync with the new-app scaffold.

- Condensed the package agent skill description to at most 450 characters, with API names and package routing guidance.

## 5.34.2 - 2026-10-19

### Fixed

- Export framework issue-reporting guidance as a proper skill topic; complete index coverage for browser testing and upgrade guidance, and include package orientation in LLM projections.

## 5.34.1 - 2026-10-19

### Added

- Async `secrets.backend()` and `SecretStore.backend()` report `"keychain"`, `"file"` or `"memory"` without credentials, sharing lazy selection and its memoized keychain probe. Resolved driver configuration, environment lookups and injected backend metadata have documented reporting semantics; memory fakes report `"memory"` without probing.

### Changed

- Generate `root.setup.ts` and `index.setup.ts` with Web starter policy and universal registration, keeping the UI files focused on components.

## 5.34.0 - 2026-10-19

### Added

- Select an isolated in-memory secrets backend through `SECRETS_DRIVER=memory` or `secrets.driver`, including built-server test deployments and explicit `SecretStore` options. Configuration overrides the environment; unknown drivers fail closed.
- Refuse the memory driver under `NODE_ENV=production` unless `allowMemoryInProduction: true` is explicitly configured; preserve log masking and namespace isolation without keychain/environment/file access.
- Add `warlock e2e` and the isolated `@warlock.js/core/e2e` Node subpath: owned app/build fixtures and browser profiles, direct CDP with native WebSocket, stable hit-tested clicks, editable text and navigation waits, responsive screenshots and overflow assertions, console/network allowlists, per-run evidence and PID-verified process-group cleanup. Include fake-CDP coverage, real-browser integration specs and a complete browser-testing guide/skill.
- `oxc-toolchain-removal` runs on `warlock upgrade --from 5.33 --to 5.34.0`, reusing the preserved 5.33 `oxc-toolchain` migration. It ports literal folder restrictions, native TypeScript rule equivalents, unused-import checks, globals and ignores; unsupported rules/options report their source and file scope without executing config. Native type-aware equivalents enable the optional app engine automatically.

### Changed

- **BREAKING** Migrated template configs enable Oxlint `correctness: error`; stale literal `healthCheckers.eslint` options are removed.

### Fixed

- Detect a real lockfile beside `pnpm-workspace.yaml` before treating the directory as pnpm. npm apps with only `package-lock.json` now receive the correct install hint.
- Validate Postman draft-04 schemas with an explicit development-only Ajv adapter instead of resolving ESLint's private dependency. Generated source formatting checks use Oxfmt.

### Removed

- **BREAKING** Remove the ESLint development checker, CLI selection, checker config option and production dependency. `warlock check --lint eslint` now fails with the 5.34.0 removal and Oxlint/Oxfmt migration guidance.

### Upgrading

- Run `npx warlock upgrade --from 5.33 --to 5.34.0 --dry-run`, review the findings, apply the migration and run `npm install`. Remove remaining custom ESLint checkers and formatting scripts after porting them. Existing Oxc rules are retained on conflict. Additional correctness diagnostics must be fixed in newly migrated apps. See `upgrade-from-5-29`, section “5.33 to 5.34 toolchain removal”.

## 5.33.0 - 2026-10-19

### Added

- `oxc-toolchain`, a 5.33.0 `warlock upgrade` codemod, migrates generated configs, package scripts/dependencies, editor settings and literal dev health switches to Oxlint/Oxfmt. Customized files are retained with file:line review guidance; additions and deletions honor `--dry-run` and `--json`.

### Changed

- **BREAKING** ESLint no longer starts from config detection alone in the dev server or `warlock check`. TypeScript and configured Oxlint remain the default health checkers; `check` defaults to Oxlint.

### Deprecated

- ESLint/Prettier support is removed in 5.34.0. Explicit ESLint opt-ins emit one deprecation warning per process on stderr with migration instructions.

### Upgrading

- Run `npx warlock upgrade --from 5.32 --to 5.33.0` (preview with `--dry-run`), install dependencies and review customized configs. To retain legacy lint checks temporarily, set `devServer.healthCheckers.eslint: true` and select `warlock check --lint eslint`. See the upgrade skill's "5.32 to 5.33" section.
- `broadcastSocketEvent(event, ...args)` dispatches through the existing socket connector's adapter and returns `false` when no socket server is available. Web page-cache invalidations use this path to notify clients across processes configured with a shared adapter.
- Add app-scoped `secrets.get/set/remove/has` and `environmentName`, also exported from `@warlock.js/core/secrets`, with lazy optional OS keychain storage, read-only scoped environment lookup, authenticated encrypted owner-only files, typed errors, logger masking and explicit memory backends.
- Add `secretsFake` to the default test fakes, with isolated memory storage and assertions that never reveal credentials; opt out with `tests.fakes: { secrets: false }`.
- `warlock ai measure --model <id> [--tools <module>] [--system <file>] [--skills <dir>] [--json]` lazily loads AI and reports per-part input tokens and priced USD. Supports provider-qualified IDs, configured model modules, and JSON output without app bootstrap.
- Optional `warlock pm2 init` generates `ecosystem.config.cjs` from app/build config with a `<project>-<app>-<env>` name, readiness URL, `wait_ready`, startup timeout and a kill timeout matched to `app.shutdownTimeout`. PM2 stays outside core's dependencies. Fork mode is the default; cluster mode requires a socket adapter and WebSocket-only transports when sockets are configured.
- `warlock pm2 reload [--id <pm2-id>]` verifies the exact app name, working directory and bundle path before reloading numeric PM2 ids sequentially. Document rolling reload limits, shared-server stops by PM2 id and logger output formatting.

### Changed

- Completed application boot now sends PM2's `"ready"` IPC message without disconnecting its channel; the existing `warlock start` readiness protocol remains supported. Cluster workers skip the exclusive port preflight so they can share their primary's listener during rolling reloads.

### Fixed

- Type the socket connector’s raw HTTP(S) server across asynchronous listener startup; keep native-keyring test doubles declaration-safe and cover the documented `check --lint` option.
- Socket-only connector boot awaits its listener and rejects bind failures before application readiness can be announced.

### Upgrading

- Rebuild production bundles to include PM2 readiness before using `wait_ready`. Generate with the target `NODE_ENV`, review the ecosystem file, and start the bundle directly under PM2. Cluster sockets require `socket.adapter`, `socket.options.transports: ["websocket"]` and WebSocket-only clients; polling deployments need sticky routing to individual listeners. Fork reloads can interrupt traffic.
- Add `warlock add process` with exact family dependency, typed supervisor config, application recovery/shutdown hooks, optional devtools registration, next steps and idempotent file generation.

## 5.32.0 - 2026-10-18

### Added

- `warlock issue [--type bug|feature] [--title "..."] [--json]` collects installed environment details and a static config summary without booting the app, then prints a bounded pre-filled framework issue URL; it never submits anything. Add bug/feature issue forms and the `report-framework-issue.md` agent topic with minimal-repro, privacy, duplicate-search and user-consent guidance.

### Security

- Upgrade esbuild to ^0.28.2, past the Windows development-server advisory [GHSA-g7r4-m6w7-qqqr](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr) (patched in 0.28.1).

### Changed

- Clarify the upgrade skill: new scaffolds default to Oxlint/Oxfmt and TypeScript 7.0.2; explicit ESLint mode stays on TypeScript 6.0.3 to satisfy typescript-eslint, with deprecation planned for 5.33 and removal for 5.34.

- Verify generated web stubs with the scaffold’s TypeScript-independent Prettier import sorter, including an explicit no-plugin negative control and decorator parsing; align the contact controller stub’s inline type-specifier order.
- **BREAKING:** pin `typescript` to 7.0.2, whose `tsc` command uses the native Go compiler. Apps must remove `baseUrl`, rebase `paths`, replace `moduleResolution: "node"` / `"node10"`, and declare ambient Node types explicitly.
- Preserve incremental CLI checks and changed-file filtering; reuse a native compiler session for per-file development diagnostics and close it on shutdown.
- Parse imports, configuration, translation keys, model/resource typings, convention checks, page discovery and doctor migrations with OXC instead of the removed JavaScript compiler API.

### Fixed

- Fix source development workers on Node.js 24 failing to load Node builtins through native dependencies, restoring background TypeScript health checks.

## 5.31.0 - 2026-10-18

### Security

- In every release up to and including 5.30.0, the global `http.rateLimit` did not apply to application routes in production, and per-route `rateLimit` options had no effect in production (development enforced them). 5.31 enforces both: the shared bucket now covers pages and API routes. Static files (the public folder, `router.directory()` mounts, `router.file()` routes and the web build's assets) and the built-in liveness and readiness probes are exempt by default; `http.rateLimit.staticFiles: true` and `http.health.rateLimit: true` opt them into the global policy.

### Upgrading

- **BREAKING:** rate limits now apply to production and development application routes and web page routes. The default is 60 requests/minute per IP, in one bucket shared by pages and API routes. Review `http.rateLimit.max`; behind a proxy configure trusted `http.trustProxy` addresses or a suitable `keyGenerator` so clients do not share the proxy's quota. Set `http.rateLimit.global: false` to keep blanket quotas off while retaining explicit per-route limits. Static files (the public folder, `router.directory()` mounts, `router.file()`/`cachedFile()`/`files()`/`cachedFiles()` routes and the web build's assets) are exempt unless `http.rateLimit.staticFiles: true` counts them, so a page load's assets do not spend the quota. Files served by a route handler, such as `router.get("/uploads/*", createUploadedFileController())`, are not static mounts and do count against the limit; give such a route `rateLimit: false` or its own limit when pages load many of them. Built-in `/health` and `/ready` are exempt unless `http.health.rateLimit: true` opts them back in. Exempt any other route with `rateLimit: false`. `warlock upgrade --from 5.30 --to 5.31.0` lists an `http` config without `rateLimit` for review (codemod `rate-limit-defaults`).
- **BREAKING:** upgrade development, CI and production runtimes to Node.js 22.15 or newer before running the CLI. `warlock upgrade --from 5.30 --to 5.31.0` raises `engines.node`, `.nvmrc` and `.node-version` (codemod `node-22-15`).
- **BREAKING (tests only):** `setupTest()` and `startHttpTestServer()` install test fakes for mail, queue, cache, storage, clock and ids by default. Suites that relied on real deliveries, a Redis cache shared between the HTTP test server and the workers, real buckets or jobs processed by a worker set `fakes: false` (or `{ cache: false }`, etc.) in `src/config/tests.ts`, or pass `fakes` to either call.

- `warlock dev` now writes the generated section of `AGENTS.md` at the project root (creating the file when it is missing; hand-written content outside the `warlock:generated` markers is left as it is) and `.warlock/dev-server.json`. Commit `AGENTS.md`, or set `devServer.agentsMd: false` to keep the dev server from touching it.

### Added

- `@warlock.js/core/net`: a side-effect-free subpath exporting the SSRF IP classifier `isPrivateOrReservedIp` (the same function the root exports). It loads only `node:net`, so workers, CLIs and standalone processes — `@warlock.js/ai` among them — can reuse the private-address rules without loading the HTTP server, database, cache or mail modules behind the root entry.
- `http.rateLimit.staticFiles` (default `false`) decides whether static files count against the global rate limiter. Each static mount can decide for itself: `router.directory(options, { rateLimit })` and a fourth `{ rateLimit }` argument on `router.file()`, `cachedFile()`, `files()` and `cachedFiles()` take `true` (global limiter), `false` (exempt) or `{ max, timeWindow, errorMessage? }` (own limit and bucket).
- Route validation can answer with an application's own failure body. `validation.onFailure(result, { request, response, route })` returns `{ status?, body }` for a failed `schema` or `params` (no `status` uses `validation.response.status`, 422 by default); `validation.response.body(result, route)` in the validation config does the same for every route. The route hook wins, either may return `undefined` to fall through, and the framework body is unchanged when neither is set. Routes also accept a `validation` option merged over the handler's own, so one handler can serve several routes with different failure codes. `ValidationConfiguration` now types `response` and `responseStatus`.
- `warlock generate.openapi` documents a custom validation failure body from the handler's `responseSchema` entry for the failure status instead of the framework's `ValidationFailed` shape; without one, the configured status is documented without a body and a route-level hook produces a warning.
- `evaluateConditionalRequest()`, `matchesIfNoneMatch()`, `matchesIfMatch()` and `parseEntityTagList()` expose the framework's RFC 9110 precondition handling for application handlers that set their own ETags.
- A route's `rateLimit` option also accepts `false` to exempt the route from the global limiter, and `true` to keep it under the global policy (the default for application routes).
- Production runtime support for Bun and Deno. An app built on Node with `warlock build` starts and serves on Bun 1.4.3 and Deno 2.9.7, either directly (`bun dist/app.js`, `deno run -A dist/app.js`) or through `warlock start` run with that runtime. A `runtimes` CI workflow builds a fixture app with pages, API routes, file cache, file logging and static files from the packed framework, starts it on Node, Bun and Deno, and checks every route plus a clean `SIGTERM` shutdown. The "Supported runtimes" docs page lists the commands for each runtime.
- `detectJavaScriptRuntime()`, `describeJavaScriptRuntime()`, `nodeOnlyCommandError()`, `assertNodeOnlyCommand()` and `unverifiedBuildRuntimeNotice()` report which runtime is executing (`{ type: "node" | "bun" | "deno", version }`), and let a CLI command refuse to run anywhere but Node.
- `warlock inspect [--json] [--section routes,models,…]` prints the app's facts from its booted registries: routes (middleware chain, auth guard, CSRF, rate limit, logging, request/response JSON Schema), models (table, columns, relations, resource), resources, config keys with types (never values), event listeners, pages (layout chain, loaders, actions, guard), queue jobs, scheduled tasks and installed `@warlock.js/*` versions. Boots like `warlock doctor` — no connection, no port. The report is versioned (`schemaVersion: 1`, fields only ever added) and published as JSON Schema: `schemas/inspect-report.schema.json` and `INSPECT_REPORT_JSON_SCHEMA`. `inspectApp()` returns the same object inside any process where the app is booted; `bootForInspect()` boots first.
- `warlock check [--changed] [--base <ref>] [--skip …] [--json]` is one verify command: an incremental typecheck (in a child process, so running out of memory is reported), the app's ESLint/oxlint, the tests the change affects (`vitest run` / `vitest related`), and convention checks (importing an auto-loaded file, `.js` import extensions, relative imports across modules, `experimentalDecorators`). One JSON object per problem — `{ code, category, severity, source, file, line, column, message, hint, skill, docs, rule }` — and exit codes that split your code (1) from this machine (2: Node version, missing tool, unreachable database/Redis, busy port, git unavailable, tool crash). It detects and reports only; it never stops processes or frees ports.
- `warlock check`'s conventions step also reports security and code-style problems from source, the same with ESLint, Oxlint or no linter: `request.all()` passed to a query, a service or `inApp()` (`WL9005`); a POST/PUT/PATCH/DELETE route with no auth middleware and no `public: true` (`WL9006`, the source-side twin of the `warlock dev` warning, sharing its guard-name rule); a `redirect()` / `navigateTo()` / `<Link to|href>` target read from request input without `safeRedirect()` / `safeRedirectTarget()` or an `isSafeRedirect()` check (`WL9007`); a raw email, credential or request body in a log call (`WL9008`, using the logger's default censored keys); a regex with an unbounded quantifier run on request input (`WL9009`); and, as warnings, `await log.*()` (`WL9010`), a second controller in one file (`WL9011`) and a `kind` union discriminator (`WL9012`). A `// warlock-check-ignore WL9006` comment on the problem's line or the line above records a deliberate exception. The generated `AGENTS.md` conventions list and the `warlock-conventions` skill cover every code.
- `warlock typecheck [--changed] [--base <ref>] [--project <tsconfig>] [--json]` typechecks with the TypeScript compiler API, keeping incremental state in `.warlock/cache/typecheck.tsbuildinfo`; `--changed` checks only the changed files and the files importing them.
- Stable error codes: a `WL` + four-digit registry (`ERROR_CODES`, first digit = area: config, boot, routing, validation, http, database, cli, environment, convention), each with a one-line fix, a skill and a docs anchor, exported from `@warlock.js/core` and `@warlock.js/core/errors` with `explainErrorCode()`, `errorCodeOf()` (also maps `ECONNREFUSED`/`EADDRINUSE` and follows `cause`) and `WarlockError`. Framework error classes carry a `code` (`ModuleLoadError` → `WL2001`, `ContainerKeyMissingError` → `WL2004`, `CliOptionValueError` → `WL7001`, …); a duplicate route name throws `RouteNameTakenError` (`WL3001`), and unknown route names, missing URL params, invalid controller actions and refused connector lists throw coded `WarlockError`s with unchanged messages. `warlock explain <CODE> [--json]` prints a code's meaning and fix; `warlock explain` lists them all.
- `warlock doctor --json` prints the report as JSON, and every `warn`/`fail` finding (also in the plain report) carries its error code with the same `hint` / `skill` / `docs` fields `warlock check --json` uses.
- `@warlock.js/core/tooling` subpath: `inspectApp`, `runCheck`, `runTypecheck`, `CHECK_EXIT_CODES` and the shared `ToolingProblem` type, kept off the root barrel because it loads the TypeScript compiler and ESLint.
- Skills `warlock-inspect` and `warlock-check`; `warlock-doctor` covers `--json` and error codes. Docs pages for `warlock inspect`, `warlock check` / `typecheck` and the error-code reference.
- `warlock make endpoint <module>/<name>` (also `generate.endpoint` / `make.endpoint`) generates one endpoint from its request schema: `--schema` (a seal object schema file), `--method`, `--path`, `--resource`, and `--auth` (default) or `--public`. It writes the schema module, a service taking validated input, the resource shaped from the schema fields, one controller reading `request.validated()` with its `validation` and an OpenAPI `responseSchema`, the route (in a `guarded()` block, or marked `public: true`), the success message in `utils/locales.json`, and `tests/<name>.test.ts`, which requests the endpoint over the real HTTP stack with a valid input derived from the schema, a missing required field, and for guarded routes an anonymous `401` plus a signed-in case. Existing files are skipped and reported unless `--force`; a controller already in `routes.ts` is not registered twice. `warlock make <generator>` dispatches to every generator, like `warlock generate`.
- Every `generate.*` command, `make` and `add` accept `--dry-run` (write nothing; `add` also installs nothing, running feature setup against an in-memory copy of the files) and `--json` (one versioned report on stdout listing files written, files skipped because they exist, per-file actions, command details and messages; also printed when the command fails). `add --list --json` includes the feature catalog.
- Test fakes at `@warlock.js/core/tests`, installed by default in the test environment: `mailFake`, `queueFake`, `cacheFake`, `storageFake`, `clockFake` and `idsFake`, with assertion helpers (`assertSent`, `assertSentCount`, `assertPushed`, `assertNotPushed`, `assertHas`, `assertStored`, `assertExists`, `travel`, ...) whose failures list what was recorded. `installTestFakes()` / `restoreTestFakes()` and the `fakes` option of `setupTest()` / `startHttpTestServer()` control them; `tests.fakes` configures them per project. The storage fake's temp root is shared between the HTTP test server and the workers.
- `clock` (`now()`, `timestamp()`) and `ids` (`uuid()`, `token(length)`) runtime helpers. Outside tests they are the system clock and `node:crypto`; in tests the fakes make them deterministic without touching `Date` or timers.
- `defineFactory(Model, (seed) => attributes)` model factories with `make()`, `makeMany(n)`, `create()`, `create(n)`, `createMany(n)`, named states (`state()` / `with()`) and a deterministic seed (`text`, `email`, `uuid`, `date`, `number`, `pick`); `resetFactorySequences()`.
- `createTestHttpServer({ routes?, loadAppModules?, importModule? })` serves requests inside the test worker with the production Fastify setup, plugins and route registration on an OS-assigned port, returning request helpers, `actingAs(user)` and `close()`; the worker's fakes see what handlers did. `createTestRequestClient(baseUrl)` binds the request helpers to any URL, and `actingAs(user, client?)` accepts one.
- `startHttpTestServer({ port: 0 })` binds a free port and publishes the bound port to the workers; `warlock add test` now generates it.
- `snapshotResponse(response, { redact })` reduces a response to status, content type and body with volatile paths redacted, for `toMatchSnapshot()`.
- `warlock test [filters...]` runs the project's own Vitest with `--changed` (optionally `--since <ref>`), `--related <files>`, `--watch`, `--test-name-pattern` and `--json`; change-scoped runs pass when no test is affected.
- `Storage` exposes `isInitialized`, `driverNames()` and `getDefaultName()`; mail exposes `getExplicitMailMode()` and `resetMailMode()`.
- `warlock upgrade --to <version>` applies the mechanical edits for each breaking change between the installed release and the target, lists every place that needs a decision with `file:line`, a hint and the skill to read, and moves every `@warlock.js/*` dependency to the target. `--dry-run` prints a unified diff and writes nothing, `--json` prints the result, `--from` sets the version upgrading from; without it the command reads the installed `@warlock.js/core`, which is already the target once the new release is installed, so pass it (`warlock upgrade --from 5.30 --to 5.31.0`). With no `--from` and the installed version equal to the target, the command stops and asks for `--from <previous version>`. Codemods for 5.30 and 5.31: `logger-sync-calls`, `request-log-snapshot`, `head-viewport`, `node-22-15`, `warlock-versions`, plus review lists for `seal-validate-result`, `ai-tool-dispatch`, `ai-anthropic-body`, `ai-finish-reason`, `rate-limit-defaults`, `seal-refine-output`, `seal-container-catch`, `seal-union-output` and `ai-compaction-opt-in`. Source edits use `ts-morph`, an optional peer loaded only by this command; without it the command prints the install command and changes nothing.
- Route option `public?: boolean` (also on `router.group()`, inherited by its routes; a route's own `public: false` opts back out) records that a mutating route is intentionally reachable without signing in. It changes nothing at runtime.
- `warlock dev` warns once per route about POST/PUT/PATCH/DELETE routes that have no auth middleware and no `public: true`, listing method, path and route file; HMR-added routes are reported when they commit. Page routes are skipped, production never checks, and `http.warnUnguardedRoutes: false` turns it off. Middleware counts as a guard when marked with the new `markAuthGuard(middleware, isGuard?)` (`authMiddleware()` marks itself) or, unmarked, when its function name contains `auth` or `guard`; `isAuthGuardMiddleware()`, `isUnguardedMutatingRoute()` and `reportUnguardedMutatingRoutes()` are exported for tooling.
- `safeRedirect(target, { allowedOrigins, fallback })` and `isSafeRedirect(target, options?)`: an allowlist for redirect targets taken from request input. Same-origin paths and absolute http(s) URLs on an allowed origin pass; `//host`, `/\host`, other schemes, credentials in the URL and control characters fall back to `"/"` (or `fallback`). `response.redirect()` itself is unchanged.
- `escapeHeaderValue(value)` makes any value a valid header value: CR/LF/NUL and other control characters (tab kept) are removed, non-Latin-1 characters become `?`, and the result is trimmed, so request input cannot split a header or make Node throw a 500.
- Typed, validated configuration: a `src/config/<name>.ts` file may export `configSchema = defineConfigSchema(validator, { env })` next to its default export (`ConfigOf<typeof configSchema>` types the value). Dev boot, each config hot reload and the production loader `warlock build` generates validate it before registration and throw one `InvalidConfigError` listing every problem in every config file (key path, rule message, the environment variable to set), never the values. An invalid config never reaches its special handler; an invalid hot reload keeps the previous value. Files without a schema load as before.
- `warlock mcp` serves the app to coding agents over the Model Context Protocol — stdio by default, or `--http` (Streamable HTTP on `127.0.0.1`; `--token` / `WARLOCK_MCP_TOKEN` required for any other host). Tools: `inspect_app` and one `inspect_<section>` per inspect section (with filters, e.g. `inspect_routes { unguardedWrites: true }`), `db_schema` (tables, columns, keys and relations from the models), `docs_search` / `docs_read` (offline, over the installed `@warlock.js/*` skills, READMEs and llms files only), `explain`, `check_run`, `test_run` (one file, the tests related to changed files, or the suite), `requests_recent` (devtools: phases, queries with `nPlusOne` flags, logs, timings) and `generate_make` / `generate_add`, which run the generator in a throw-away copy of the project and return a unified diff. Read-only by default: writing needs `--allow-writes`, otherwise `write: true` is refused (`WL7005`). `@warlock.js/ai-tools` is a new optional peer, imported only by this command; a missing one fails with `WL7003` and the install line. Tool names use `_` because model APIs refuse `.` in tool names.
- `warlock dev --mcp` (or `devServer.mcp: true | { port, token, allowWrites }`) serves the same tools from the dev server over loopback HTTP, reading the live registries after each hot reload.
- `warlock dev` records its address, devtools mount and MCP endpoint in `.warlock/dev-server.json` (removed on shutdown); `warlock trace` and `requests_recent` read it.
- `warlock trace <method> <url> [--body json|@file] [--header k:v] [--json]` sends one request to the running dev server (correlated by `x-request-id`) and prints its devtools timeline as a versioned report (`schemaVersion: 1`): middleware with timings, the validation result and errors, handler time, queries with N+1 flags, logs, cache operations, mails, the response (authorization and cookie headers redacted, bodies capped) and timings. Devtools is checked before anything is sent: `WL8008` when the dev server is not running, `WL8009` when devtools is not, `WL5004` when devtools recorded no timeline; failures exit 2 for this machine and 1 otherwise.
- `warlock agents-md [--write] [--json]` generates the app-specific section of `AGENTS.md` from the booted app — modules with route and model counts, a routes summary with unguarded writes flagged, models, the conventions `warlock check` enforces, the installed skills and the verify commands — between `<!-- warlock:generated:start -->` and `<!-- warlock:generated:end -->`. Content outside the markers is never changed; malformed markers fail with `WL7501` and nothing is written. `warlock dev` refreshes the section on boot and after reloads (debounced, written only when it changed); `devServer.agentsMd: false` turns that off.
- `warlock board init|add|status|send|watch [--json]` is a file-based protocol for two coding agents (an implementer and a reviewer) in a git-ignored `.warlock/board/`: items with the states todo, in-progress, ready-for-review, changes-requested, approved and blocked (refused moves fail with `WL7403`), append-only numbered messages per recipient (`to-<agent>/NNNN-<slug>.md`), `VERDICT: APPROVED` / `VERDICT: CHANGES REQUESTED` lines that move the item, and a `watch` that blocks until a new message arrives or times out (`WL7404`, exit 3). New codes `WL7401`–`WL7404` cover the board.
- `runTests({ files | changed | base })` runs the app's vitest for one file, the tests related to changed files, or the suite, with the `warlock check` problem shape. It and the building blocks of the commands above (`startWarlockMcpServer`, `createMcpContext`, `createWarlockMcpTools`, `searchDocs`, `buildDbSchema`, `sandboxBackend`, `applyGeneration`, `traceRequest`, `connectDevtools`, `renderAgentsMdSection`, `writeAgentsMd`, `createAgentsMdRefresher`, `initBoard`, `watchBoard`, …) are exported from `@warlock.js/core/tooling`.
- Skills `warlock-mcp`, `warlock-trace`, `warlock-agents-md` and `warlock-board`; `warlock-inspect` points agents at the MCP tools. Docs pages for `warlock mcp`, `warlock trace`, `warlock agents-md` and `warlock board`, and the new codes on the error-code reference.

- End-to-end configuration recipes cover a non-default R2 image disk, variant ingestion and serving, and shared Redis rate-limit windows across two servers with outage behavior.
- The `upgrade-from-5-29` skill guides application upgrades through logger delivery, tool concurrency, request snapshots, auth counter/lock resets, image cache layouts and viewport metadata. It covers Seal result narrowing and refinement/container/union behavior, AI finish reasons and replay, bounded workspace reads, and production rate-limit migration in 5.31; cut-off AI agent answers (`AgentIncompleteError` with `report.status: "incomplete"`, `continueOnOutputLimit`, per-run `modelOptions` and the Anthropic adapter's larger default `max_tokens`); the AI cost changes (per-provider cache billing, `totalCost`, the new built-in model prices and removed defaults, and `ProviderOverloadedError`); and the AI workspace changes (the larger `tools.all()` set, the new `WorkspaceOps` / `Workspace` methods, nested-command refusals and `dispose()`).
- Skills include complete examples for request cancellation, stream/SSE backpressure and retention, HTTP error mapping, shared rate limits and signed-in test clients.
- Notification scaffolds with test support emit real signed-in controller specs and isolated two-recipient fixtures for listing, unread counts, marking one/all read, query validation and ownership checks. Fixtures use the configured auth model and revoke/delete only their own credentials and rows.
- `actingAs(user)` at `@warlock.js/core/tests` issues a real persisted access token and returns isolated authenticated HTTP helpers. Middleware remains active; `client.dispose()` revokes only its token.
- Optional Oxlint background file checks during development. Install Oxlint in the app and add `.oxlintrc.json`, `.oxlintrc.jsonc`, `oxlint.config.ts` or `oxlint.config.mts`; changed files are linted in sequential batches in a worker and JSON diagnostics appear with rule, location and severity. Large boot scans stay within platform command-line limits, tool/config failures include actionable CLI output, and results omit source contents. Both configured ESLint and Oxlint run by default; ESLint still needs only its app configuration and uses core's own dependency. `devServer.healthCheckers` also accepts `{ typescript?, eslint?, oxlint? }` switches while preserving custom arrays and `false`.
- Real Redis integration coverage for cache-backed HTTP rate-limit stores, including concurrent requests, preserved deadlines and counters recreated after a seeded key expires. Local runs opt in with `WARLOCK_REDIS_INTEGRATION=1`; CI requires a live Redis service. Tests use UUID prefixes and clean only their own keys.
- Image variants support object-storage disks through `resolveImageVariant`, `createUploadedFileController` and `generateImageVariants({ disk, urlPrefix })`. Remote originals retain their driver URL; derivatives are cached locally, with bounded source reads and generation keys that isolate buckets and tenant prefixes. ETag metadata avoids downloads on cache hits; sources without an ETag use content hashes. Concurrent downloads are shared, and ingest downloads once for all variants/formats. The default public uploads controller keeps returning 404 for cloud default disks; an explicit `disk` or `remote: true` deliberately opts a controller into cloud serving.
- `uploads.images.maxCacheBytes` (default 512 MiB) and `maxCacheAge` (default seven days) bound cached derivatives. Expired hits render again; cleanup removes expired and oldest files, retaining the derivative being returned even when it alone exceeds the byte budget. Writes schedule a coalesced background sweep at most once per minute; hits never walk the cache and the byte budget is eventual. Idle caches are reclaimed after their next generated derivative.
- SSE supports unnamed events (`send(undefined, data)`) and raw string payloads through a fourth `{ raw: true }` argument, with safe multiline `data:` encoding. SSE and streams accept explicit cache `headers` before flushing while protecting protocol/drain headers and keeping safe cache defaults.
- SSE and stream controllers gain synchronous `enqueue()` with a byte cap (`maxQueuedBytes`, default 1 MiB for enqueue), disconnect/drop overflow policies with a visible `dropped` counter, ordered draining and flushing accepted queued output on `end()`.
- `http.logging.private` applies path-prefix or regular-expression policies to decoded, normalized request URLs, including unmatched requests. Matching policies check raw, decoded and resolved paths plus the matched route pattern, remove input before snapshots are built and cannot be overridden by per-route logging. Dev-dispatch error URLs use the same policy.

### Fixed

- Skill examples compile against the current API: the LLM-streaming example iterates `agent.stream()` events (`agent.trip.streaming` / `event.delta`), the raw-query example uses `app.database?.driver.query(...)`, the environment-aware logging example sets per-channel `levels` (`LogConfigurations` has no `level`), the authenticated-test examples use `authService.createTokenPair(user)` and `accessToken.token`, `devServer.healthCheckers` shows a valid value, and examples import or declare everything they use.
- Running `bin/warlock.js` from a source checkout (no `esm/` build next to it) no longer crashes every booting command (`doctor`, `inspect`, `mcp`, `routes`) on Node.js 22.15 with `TypeError: t is not a function` from `dayjs.extend`. The bin's TypeScript `load` hook ran in the main thread, and on 22.15 that hands a CommonJS package the empty, not-yet-run exports of a file an ES module also imports (`@mongez/time-wizard` requiring the dayjs `utc` and `timezone` plugins). The hook now runs in a `module.register()` loader worker. Bare subpaths of a package consumed as source, such as `@warlock.js/core/net`, now resolve to the directory's `index.ts` instead of failing with `ERR_UNSUPPORTED_DIR_IMPORT`, so `warlock mcp` loads `@warlock.js/ai` from source. The published package, which loads compiled output without hooks, was not affected.
- Conditional requests follow RFC 9110: `If-None-Match` uses weak comparison on both sides (a weak current ETag now matches its strong form) and parses quoted tags containing commas; `If-Match` uses strong comparison, so a `W/` tag never satisfies it. `response.sendFile()`, `sendBuffer()`/`sendImage()` with an `etag` and the uploads variant controller answer a failed `If-Match` or `If-Unmodified-Since` with 412, and evaluate the headers in the RFC order.
- The development wildcard dispatcher applies the global rate limiter per matched route instead of to every request, so a route exempted with `rateLimit: false` or `serverOptions: { config: { rateLimit: false } }`, a static file route and an unmatched URL are not counted, exactly as in production. Routes with a wildcard path share the global bucket in both modes.
- `warlock generate.module` list controllers validate their query (`page`, `limit`) with a schema and pass `request.validated()` to the list service instead of `request.all()`; the web starter's contact route is registered with `public: true`.
- React module-resolution regressions preserve the ESM package boundary in isolated fixtures and report child-process stderr before checking output, so missing and broken React installations are tested correctly under Node.js 22.15.
- The TypeScript worker configured-root regression uses the framework's real source-worker bootstrap on Node.js 22.15, retaining its declaration, update and deletion checks instead of starting an unsupported direct `.ts` worker entry. The same assertions also run against a built `.mjs` worker without loader hooks.
- Upgrade guidance names `AgentConfig.compaction`, covers sub-agent dispatch and blank/default validation changes, and explains which routes the production rate quotas cover. In 5.31, `purgeImageVariants()` preserves legacy two-level cache files; retire them manually, correcting the earlier 5.30 cleanup suggestion.
- Per-file image-cache purges refuse symlinked shard directories for local and object-storage disks. Stale-generation pruning now removes only recognized cache files from older generation-shaped folders, preserving current-generation files, unrelated entries, directories and symlinks.
- The error-handling guide gives the schema-validation failure status as 422, matching the framework default, and the validation skill's introduction no longer says 400.
- The validation skill shows the HTTP 422 body as strict JSON that can be copied into a JSON parser.
- Image-variant purges remove only recognized cache files and retain the cache root, directories, unrelated files and symlinks. Purge and background eviction validate every shard/source/generation path component, so a cache nested inside storage cannot recursively delete uploads. Use a dedicated derivative folder.
- Notification test fixtures roll back partially created users, tokens and rows on setup failure, attempt all cleanup operations and clear their reference before teardown. `actingAs()` refuses non-test environments before issuing credentials and revokes a newly issued blank token before rejecting it.
- Image-variant generation and purging reject a cache directory that equals or contains any configured local storage root, including runtime-registered disks and symlink aliases. Validation happens in the shared cache-directory resolver, so `purgeImageVariants()` cannot bypass it and delete uploads through an overlapping cache setting.
- Oxlint failures preserve stdout config errors alongside stderr warnings and bound command diagnostics without echoing file arguments. Health-worker shutdown waits briefly for child cleanup before forced termination.
- Generator selection prompts reject an empty choices list before opening terminal input; indexed reads retain their validated bounds under stricter compiler checks.
- Framework HTTP/2 servers start with default shutdown options and track sessions even without HTTP/1 idle-connection support. Graceful HTTP/2 drains close sessions after active streams finish without setting forbidden connection headers. SSE and stream helpers omit HTTP/1 framing headers on HTTP/2.
- Both sse() and stream() ignore caller Content-Length, Transfer-Encoding, Content-Type, Connection, Keep-Alive, Proxy-Connection and Upgrade option headers. HTTP/1.1 retains chunked framing and reusable connections; HTTP/1.0 remains close-delimited without Transfer-Encoding.
- Generated Vitest configuration discovers both `.test.ts` and `.spec.ts`, including notification controller specs. Existing apps should use `include: ["src/app/**/*.{test,spec}.ts"]`.
- Source health-check workers start on Node.js 22.15 through a JavaScript bootstrap and tsx's import API; passing a `.ts` entry directly to a worker could fail before its loader hook ran. Published `.mjs` workers keep their direct startup path.
- The cache-backed rate limiter supplies its per-window TTL on every atomic increment, so a key that expires after the create-only seed cannot be recreated without an expiry.
- The CLI rejects unsupported Node versions with one clear message and a non-zero exit before loading the published entry or registering the source loader.
- Image-variant cache sweeps remove writer temporaries left by a crashed write once they are an hour old, and remove a generation's `source.json` and then its empty directory (after a five-minute grace, never through a symlink) once its derivatives are gone, so object-storage generations no longer pile up when ETags change. Scheduled checks skip the cache walk while the estimate is within budget and nothing has expired; the first check after boot and one per `maxCacheAge` still walk.
- A cache directory or disk root that cannot be resolved (`ENOTDIR`, `EACCES`, `ELOOP`) now throws `ImageVariantsConfigError`, with the original error as its `cause`, instead of the raw file-system error. The cache-overlap guard remembers its result per cache, disk root and configured local roots instead of resolving every path on each variant request; a newly registered disk is checked again.
- Dev-server Oxlint checks no longer abort a boot scan on one over-long path: it runs in its own batch and, if the OS still refuses it, only that file is reported as unchecked. Batches count each argument's `argv` pointer on POSIX, hold at most 500 files, and a batch whose report overflows the output buffer is split and retried. Shutdown sends SIGKILL 250 ms after SIGTERM to a CLI child that ignores it, and an interrupted check reports a cancellation instead of a 30-second timeout.

### Changed

- `warlock dev` exits with code 1 and a clear error when it is started on Bun or Deno: the development server is Node-only. Before, it started partway and then failed in confusing ways. The error names the runtime and points to the production start commands. `warlock build` on Bun or Deno still runs, but prints a notice that only the Node build is verified.
- A source checkout of `@warlock.js/core` run by a runtime without `module.registerHooks` now prints what is missing, instead of failing with "registerHooks is not a function".
- Static file serving loads `@fastify/static` on the first file request instead of at boot, including existing public folders and `router.directory` mounts. The directory globber loads at boot only for `wildcard: false`. Concurrent first requests share initialization; upstream headers, ranges, listings, decorators and exact routes for `wildcard: false` are preserved.
- Request-log privacy rules (`http.logging.private`) are prepared once per configured array instead of on every log snapshot: each string prefix is normalised a single time, and a regex rule's need for a fresh copy (global or sticky flags) is decided once. Setting a new array applies its rules; editing the existing array in place is no longer picked up. The logging docs and `configure-app` skill now also say that a route pattern containing a `%` that does not decode withholds body and query on every request to that route.
- **BREAKING:** Node.js 22.15 or newer is required (`engines.node: ">=22.15"`): the `warlock` CLI loads TypeScript through `module.registerHooks`, which Node added in 22.15. `warlock upgrade --from 5.30 --to 5.31.0` raises the app's `engines.node`, `.nvmrc` and `.node-version` (codemod `node-22-15`).

## 5.30.0 - 2026-10-16

### Upgrading

- **BREAKING (only for a custom log channel that reads `context.request` or `context.response`):** request log entries now carry a plain `RequestLogSnapshot` instead of the `Request`/`Response` instances. Read the fields you need from the snapshot, or call `request.toLogSnapshot()` in your own log calls. `warlock upgrade --from 5.29 --to 5.31.0` rewrites the reads that have a snapshot field and lists the rest (codemod `request-log-snapshot`).
- **The image-variant cache moves to a new layout:** derivatives cached by 5.29 under `<cacheDirectory>/<2 hex>/<hash>.<ext>` are no longer read; each is re-rendered on its next request. Delete those old two-level files once (or call `purgeImageVariants()`) to reclaim the space.

### Added

- **`request.signal`**: an `AbortSignal` that aborts when the client disconnects before the response finishes (not when the request body finishes reading, never on normal completion); its listener is attached on first access and removed when the response closes.
- **Stream backpressure**: `response.stream()`'s controller gains `write(data)` (sends, then waits until the client can take more; `false` once it is gone), `drain()`, `backpressured`, `signal` (aborted on client disconnect, not on `end()`) and `onDisconnect(fn)`, matching `response.sse()`.
- **SSE backpressure**: `sse.write(event, data, id?)` sends and waits until the client can take more (`false` once it is gone), plus `sse.drain()`, `sse.backpressured` and `sse.signal` (aborted on disconnect).
- **`http.serverOptions` is typed** (`HttpServerOptions`), including Node's native `http` options such as `serverOptions.http.maxHeaderSize`; it was already forwarded to Fastify but the config type could not express it.
- **`@warlock.js/core/errors`**: a side-effect-free subpath with `HttpError` and its subclasses (`BadRequestError`, `ResourceNotFoundError`, …). A standalone helper or worker can import it without bundling Cascade, Cache or the MongoDB driver; the classes are the same ones the root exports, so `instanceof` holds across both.
- **`http.errorMapper`**: map errors that are not an `HttpError` to `{ status, message?, payload? }` (or an `HttpError`), so domain errors shared with non-HTTP processes need not extend Core. A mapped 5xx stays opaque unless the mapper sets a message; a mapper that throws is logged and ignored.
- **Per-route request logging policy**: `logging: { body?: boolean, query?: boolean }` on a route, with app-wide defaults under `http.logging` (plus `redactQueryParams`). It is applied before any log entry is built, so a schema- or middleware-rejected body never reaches a log channel.
- **`request.toLogSnapshot()`**, `buildRequestLogSnapshot()` and `redactUrlCredentials()`: the bounded, plain-data view of a request that log entries now carry.
- **`purgeImageVariants(path?, { disk? })`** removes one file's cached image derivatives, or a disk's whole derivative cache.
- **`createUploadedFileController({ disk })`** serves the originals and variants of any local disk, and **`resolveImageVariant({ disk?, path, variant, format? })`** resolves (and renders on a miss) one variant for an app's own route, e.g. a private disk behind auth. `uploadedFileController` is `createUploadedFileController()`.
- **Shared rate limits:** `http.rateLimit.store: "cache"` counts in `@warlock.js/cache`, so every process on a shared driver (Redis, Postgres) shares the limit; `middleware.rateLimit()` follows it or takes its own `store` and a stable `name`. A `@fastify/rate-limit` store class can be passed as `store` too. Windows are fixed and clock-aligned. Each route with its own `rateLimit` counts separately (namespaced by method and URL from the plugin's `routeInfo`, hashed so `/users/:id` and `/users/id` never merge). A cache outage fails open on both limiters (`skipOnError` defaults to `true` for this store) and is logged at most once a minute. The `null` and `file` cache drivers are refused with `UnsupportedRateLimitDriverError` (one stores nothing, the other never sweeps expired windows and does not share increments between processes).

### Changed

- **`response.stream()` no longer keeps rendered chunks.** `response.body` after `end()` holds the last `retainChunks` chunks written by `send()`, `write()` or `render()` (`response.stream(type, { retainChunks })`, default 0); it used to hold every `render()` chunk.
- `response.stream()`: after the client disconnects, `send()`/`render()` are silent no-ops and `ended` is `true` (they used to write to the closed socket); `send()` after `end()` still throws.
- **`@fastify/static` is only loaded when there is something to serve** — at least one `router.directory()`, or an existing public folder (`storage.publicRoot`, which now also accepts `false` to turn it off). Its directory-listing module calls `os.cpus()` at load, which cost a measured ~0.4–0.5 s of cold start in an app that served neither. With no public folder, `reply.sendFile` is no longer decorated by that plugin; `response.sendFile()` is unaffected.
- `@warlock.js/core/errors` also resolves inside the framework repository (a root `errors/index.ts` re-export, not published), so workspace packages and tests can import it by its package name.
- **`response.sse()` no longer keeps every sent event.** `response.body` after `end()` holds the last `retainEvents` events (`response.sse({ retainEvents })`, default 0), so long-lived streams no longer grow with their history.
- **BREAKING (only for a custom log channel that reads `context.request`/`context.response`):** **request log entries carry a `RequestLogSnapshot`, not the `Request`/`Response` instances** (`context.request` is `{ id, method, url, route, name, ip, userAgent, query?, body? }`; `response.log` adds `{ statusCode }`). Native request/reply graphs no longer reach log channels, and credential-bearing query values (`secret`, `token`, `apiKey`, `signature`, `code`, `X-Amz-*`, …) are masked in the logged URL. `warlock upgrade --from 5.29 --to 5.31.0` applies the mechanical part (codemod `request-log-snapshot`).
- **`warlock add notifications` writes a smaller, convention-following module**: `models/notification/` (model with a `NotificationResource`, migration), `resources/`, a validated `schema/list-notifications.schema.ts` (`limit` capped at 50, no `request.all()`), a guarded `types/notifications-request.type.ts`, `services/`, `utils/locales.json`, one controller per file for list / unread-count / mark-read / mark-all-read registered through `router.route()`, a commented `gate()` permission hook, and a 401 spec per controller when the app has the test feature. The clear-all and delete endpoints are no longer generated. Apps that already have a notification model (5.29 layout included) are skipped, and a freshly ejected `config/notifications.ts` then imports the 5.29 model path. In an app that already has `src/app/notifications`, no second model or migration is added, existing files are kept (and listed), and `notFound` is merged into an existing `utils/locales.json`. The mark-read controller turns a numeric `:id` into a number (integer ids on the default MongoDB stack) and keeps other ids as strings; the list query drops unknown keys such as a cache-busting `_` instead of rejecting them.
- Image derivatives are cached per source (`<cacheDirectory>/<2 hex>/<sourceKey>/<size-mtime>/<hash>.<ext>`). Deleting or moving a file through a local disk (`delete`, `deleteMany`, `move`, and `deleteDirectory` for every file under it) removes its derivatives, and a rewritten source's old derivatives are pruned once a new one is written, so the cache no longer grows forever. Pruning re-checks the source first, so a request that read an older version never deletes the newer version's derivatives, and a derivative pruned mid-request is rendered again instead of answering 500.
- Concurrent variant requests for the same file on two disks (a mirror copied with its mtime) no longer share one generation, which left the second target unwritten and answered 500.
- A warning is logged once when the image-variant cache sits inside the public folder: a configured `uploads.images.cacheDirectory` is shared by every local disk, so private derivatives there would be publicly served.
- `storage.use(name)` (and `StorageManagerContract.use`) is typed as `ScopedStorage`, the class it returns, so `deleteDirectory`, `copyDirectory`, `moveDirectory`, `emptyDirectory`, `putFromUrl`, `prepend` and `append` type-check without a cast.
- `middleware.rateLimit()` returns an async middleware (its in-memory path still completes synchronously).
- The `run-app` skill lists where each pnpm version reads build approvals (`allowBuilds` on 10.26+, workspace `onlyBuiltDependencies` on 10.5–10.25, `package.json` before 10.5); it used to say only `allowBuilds` works.

### Fixed

- Graceful shutdown no longer waits out its timeout on keep-alive connections whose request finished during the drain: in-flight responses answer `Connection: close` and connections are closed as they go idle (default `forceCloseConnections: "idle"`), so later connectors still shut down. Active responses are never cut short.
- A `response.sse()` or `response.stream()` started after graceful shutdown began keeps the drain's `Connection: close`; its own `Connection: keep-alive` used to override it and hold `close()` until the shutdown timeout.
- `response.sse()` removes line breaks and NUL from event names and ids, and writes a multi-line `comment()` as one comment line per line, so values built from user input cannot inject SSE fields or events.
- An `onDisconnect` handler on `response.sse()` or `response.stream()` that throws is logged and no longer crashes the process or skips the handlers after it.
- `warlock.config.ts` loads when it imports local TypeScript without an extension (`./src/connectors/local`) or through a tsconfig `paths` alias, on Node without native TypeScript and with native type stripping alike. The fallback bundles the config's local graph with esbuild, keeps packages external (one `BaseConnector`/container identity), runs the config once, rethrows its own errors unchanged, keeps each inlined module's `import.meta.url`, and removes its temp file.
- `v.file()` rule methods (`maxSize`, `image`, `accept`, `mimeType`, …) return `this`, so the `UploadedFile` output type survives the chain; `saveTo()` is typed as a `string` output.
- The dev server and the HTTP test server register module `src/app/<module>/utils/locales.json` dictionaries at boot; they were left out of the boot file set, so `t()` printed raw keys until the file was edited.
- The HTTP test server no longer keeps Vitest's main process alive after teardown: the loader-hook `MessagePort` is unreferenced except while a version-bump flush waits for its acknowledgement.
- A quoted config key (`"machine-thumb"`, `'single-quoted'`) is written to `.warlock/typings/config.d.ts` without its quotes, so the generated file stays valid TypeScript; computed keys are skipped, and a quoted storage driver name is no longer quoted twice. The typings manifest now records its generator version, and a manifest written by an older version is discarded, so a `config.d.ts` broken by 5.29 is regenerated on the first boot after upgrading instead of only when a config file changes.
- The circular-dependency check no longer reports a file as importing itself because a comment mentions `import("./same-file")`: the regex fallback ignores comments and self imports are not dependency edges. Comments are found with the TypeScript parser, so a regex literal such as `/\/*$/` or `//` inside JSX text is never mistaken for one and the imports after it are kept. A pure `export type { X } from` re-export adds no dependency edge on either parsing path.
- `warlock add web`'s `src/web/root.tsx` stub notes that `<Head />` renders the viewport tag (`metadata.viewport` changes or disables it) and does not hand-write a second one.
- Mail logs no longer print recipient addresses: send, development, test-mode, partial-rejection and error lines show `m***@example.com`. `MailResult` and a thrown `MailError` still carry the real addresses.
- `http.rateLimit` had no way to share counts between processes except an ioredis client, which the node-redis connection of `@warlock.js/cache` cannot provide.
- Request log snapshots mask credential query parameters (`code`, `signature`, `sig`, `X-Amz-*`, `X-Goog-*`, the logger's secret keys and `http.logging.redactQueryParams`) in the parsed `query` too, not only in `url`; OAuth authorization codes no longer reach log lines. New `redactQueryCredentials()`.
- `warlock.config.ts` fallback: a catch-all tsconfig `paths` pattern (`"*": ["./types/*"]`) no longer inlines packages into the config bundle; an alias is inlined only when it resolves outside `node_modules`.
- `warlock.config.ts` fallback: `import.meta.url`/`dirname`/`filename` are replaced only where they are real expressions, so the same words inside a string or comment no longer break or alter the bundled config.
- `warlock.config.ts` fallback runs only for the config's own unresolved relative or aliased imports (not for a package that is not installed, or a module missing inside `node_modules`), and also when native type stripping refuses the TypeScript (`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`, `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`). A loading error in the bundled config names `warlock.config.ts` instead of the temporary module.
- `warlock add image` on pnpm 9 and 10.0–10.4 no longer creates a settings-only `pnpm-workspace.yaml` (`packages field missing or empty`): the sharp approval goes where the installed pnpm reads it (`package.json` `pnpm.onlyBuiltDependencies` before 10.5, the workspace's `onlyBuiltDependencies` on 10.5–10.25, `allowBuilds` from 10.26). Inside a parent pnpm workspace no per-app file is written.

## 5.29.0 - 2026-10-01

### Added

- **`nullable(Resource)`**: a resource that may be `null`, accepted as a `defineResource` field and in `responseSchema` bodies. A field outputs `null` (not omitted) for null/undefined input; `ResourceOutput`/`ResponseBodyOutput` type it as `Output | null`; OpenAPI documents it as `oneOf [resource, null]`; route types emit `… | null`.
- **`[Resource]` list fields in `defineResource`**: each item is mapped through the resource, `[]` stays `[]`, and the output type is an array (the same syntax `responseSchema` already accepts). Plain `Resource` fields behave as before.

### Fixed

- Cast strings inside an `arrayOf({...})` item schema (`"number"`, `"string?"`, `"date"`, `"string[]"`) were silently dropped from the resource output; they are now cast like top-level fields, matching the output type.
- `parseLocaleDictionary()` accepts `defaultNamespace` as a function, called only when the file declares no `$group`, so a folder that cannot name a namespace never fails a file with an explicit `$group`.
- `warlock dev` publishes each `src/app` file it reloads (`{ url, generation }`, after the loader hook confirms the bump) through the `development.appModules` container key, so `@warlock.js/web` can load the same module instance in page loaders.

## 5.28.0 - 2026-10-01

### Added

- **`warlock generate.postman`** writes a Postman Collection v2.1.0 (`storage/postman/collection.json`, or `--out`) derived from the same OpenAPI document as `generate.openapi` (options: `--title`, `--server`, `--include-pages`), so the two can never disagree. Each tag is a folder, each operation a request with an example body generated from its schema (JSON as raw, multipart as form-data), saved responses for every declared status, `{{baseUrl}}` and `{{token}}` collection variables, collection-level bearer auth for `authMiddleware()` routes and `noauth` on public ones. `openApiToPostmanCollection(document, options?)` is exported (pure, deterministic `_postman_id`), and `getDevelopmentPostmanCollection()` returns the collection for the running dev process.

### Fixed

- Expected client errors no longer fill logs with stack traces: a thrown error that resolves to a 4xx (an `HttpError` such as `ConflictError` or `ResourceNotFoundError`, or a `DatabaseWriterValidationError` configured below 500 via `http.modelValidationErrorStatus`) is logged once at `warn` as `Name: message (status)`, without the stack. 5xx and unknown errors are logged at `error` with the stack, as before.
- A nested-resource field whose input is an empty list now outputs `[]`; it used to drop the key. `null`/`undefined` still omit it.

## 5.27.0 - 2026-10-01

### Added

- **Typed resource output.** `defineResource()` infers the `toJSON()` output type from the schema's cast strings (`"string?"` is `string | null`, `"date"` is the default `{ iso; format; timestamp; humanTime }` object, nested and `"self"` resources resolve to their own output). Read it with `ResourceOutput<typeof UserResource>`. When `transform`/`boot`/builders change the shape, state it: `defineResource<ProductJson>({ ... })`. Builder fields are `unknown`.
- **`Serialized<T, W>`**: the type of what the client receives after Warlock serializes `T`, for API responses (`"json"`, default) and page loader data (`"devalue"`). Dates become strings on JSON, `toJSON()` results are used, functions are dropped, and models map to their resource through the augmentable `ModelResourceRegistry`.
- **Typed API responses from `handler.responseSchema`.** A response schema body now accepts cast strings with the resource suffixes (`"number?"`, `"string[]"`, `"date[]?"`), a resource, `[resource]` for an array, and nested plain objects. `ResponseBodyOutput<B>` and `ResponseSchemaOutput<S>` give the body type per status code with the same rules as `ResourceOutput`. `warlock generate.typings` and `warlock dev` read the declared schema at runtime and hand each route's response types to the web route-types generator, so nothing is annotated by hand.
- `NamedApiRoute` has an optional `response` map (status code to a TypeScript type expression), present only on routes that declare `responseSchema`; `router.getNamedApiRoutes()` accepts a `resolveResponse` option to attach it and still returns the plain `{ name, path, method }` records otherwise. Resources are mapped back to their `*.resource.ts(x)` export by identity; a resource defined inline or outside such a file is typed `unknown` with a warning naming the route and field. The typings child and the dev server share one serializer, so both emit identical strings.
- `responseSchema` is now kept when a route is bound from an array handler (`[controller, "action"]`) or a restful resource method; the bound function used to lose it.
- **`warlock generate.openapi`** writes an OpenAPI 3.1 document (`storage/openapi/openapi.json`, or `--out`) derived from the registered routes. Options: `--title`, `--server`, `--include-pages`. Paths use `{param}` templates and `all` routes expand to every verb; `validation.schema` becomes the request body (POST/PUT/PATCH) or query parameters (GET/HEAD/DELETE) according to `validating`, and `validation.params` becomes typed path parameters. Responses come from `handler.responseSchema` (casts, `"?"` as `type: [T, "null"]`, resources as `components.schemas` `$ref`s named after their export, `[Resource]` as an array); a route with no schema documents only a `200` description. A `422` (shaped by `validation.response`) is added when a route has `validation.schema`, and a `401` when it is guarded. Fields that cannot be described statically (field builders, resolver functions) are documented as `{}` and listed as warnings; the command exits non-zero only when the app cannot be loaded.
- **Security schemes from `authMiddleware`.** Core reads the `Symbol.for("warlock.auth")` descriptor (`{ sources: ("header" | { cookie: string })[], userTypes: string[] }`) that `authMiddleware()` attaches and emits `bearerAuth` / `cookieAuth` schemes only for the ones a route uses (header plus cookie is an OR). Middleware without a descriptor is ordinary middleware and produces no security entry.
- **`buildOpenApiDocument(routes, context)`** is exported: a pure function from `router.list()` routes to a plain-JSON OpenAPI document plus a `warnings` list, so a dev tool can build the same document in-process. The CLI builds it inside the route-registration child process, so Seal instances never cross IPC; that child's fork, IPC and timeout handling is now a shared helper with no change to `warlock build` (`WARLOCK_ROUTE_REGISTRATION_TIMEOUT_MS` applies to both).
- **`getDevelopmentOpenApiDocument()`** returns the same document for the routes registered in the running dev process (`warlock dev` registers the builder at startup; outside it the call throws), reusing the CLI child's builder (resource export map, `package.json` info, `http` server, `validation.response`). `@warlock.js/devtools` calls it to serve its API docs page at `/__warlock/docs`; warnings are logged once per process.
- **Models resolve to their resource in `Serialized`.** `warlock generate.typings` and `warlock dev` now write `.warlock/typings/model-resources.d.ts`, a `ModelResourceRegistry` augmentation with one entry per model class that declares `static resource = <Identifier>`, so `Serialized<User>` is the resource output instead of the raw model data. The identifier is followed through the model file's own imports (named, aliased, default, tsconfig aliases) or its own declarations, by reading the source only; a computed expression, `lazy(...)`, a generic or unexported model is left out and keeps the raw-data type. Duplicate class names get `_2`, `_3` keys, output is sorted, and the file is rewritten only when it changes. The app's `tsconfig.json` must include `.warlock/typings/*.d.ts` (the scaffold already does).

### Changed

- Dependency: @mongez/supportive-is 3.0 (type-predicate checkers).

## 5.26.0 - 2026-09-30

### Upgrading

- **Fastify plugins moved up a major:** `@fastify/static` 10, `@fastify/cookie` 11, `@fastify/rate-limit` 11 and `@fastify/multipart` 10, with `fastify` ^5.12.5 and `@fastify/http-proxy` ^11.6.3. This picks up the security fixes that those versions carry. Nothing changes unless you use one of the options below.
- **BREAKING (only if you pass `setHeaders` to `router.directory()`):** the callback now receives the Fastify reply, not the raw response. Replace `res.setHeader(name, value)` with `reply.header(name, value)`.
- On Windows and macOS, a static-folder URL with the wrong letter case (`/public/Logo.png` for `logo.png`) now answers 404, as it already did on Linux.

### Added

- `http.rateLimit.ipv6Subnet` sets the IPv6 prefix length the global rate limiter groups clients by (default `64`).
- Module `src/app/<module>/utils/locales.json` dictionaries register translations with the module folder as their default group; root `$group` overrides it. Dictionaries strictly validate their JSON and translation shape, and reject duplicate key ownership. `utils/locales.ts` still works but is deprecated and will be removed in v6 (its warning ships separately).
- `parseLocaleDictionary()` is public for tooling that needs to validate and flatten a module locale dictionary without loading application code.
- `validation.params` validates route parameters with a Seal object schema. Number and boolean validators coerce the string segments, the parsed values replace `request.params`, and they merge into the validated data (params win over body keys). Failures answer like a body-schema failure. Routes without `params` still see raw strings.
- `warlock doctor` warns about each legacy `utils/locales.ts` file, and `warlock doctor --fix` converts the safe ones (a single `groupedTranslations` call with a literal object) to `locales.json`. It checks the JSON flattens to the same keys before deleting the `.ts` file. Anything else is reported as a manual migration with the reason. Comments in the converted file are not kept.

### Changed

- Development now warns once when it auto-loads legacy module `utils/locales.ts` files, and `warlock add access` now writes its access translation to `src/app/access/utils/locales.json`.
- **Behaviour change:** rate limits group IPv6 clients by their `/64` network, and IPv4-mapped addresses (`::ffff:1.2.3.4`) count as the IPv4 address. This applies to the global limiter and to the per-route `rateLimit()` middleware. Before, a client could rotate through addresses in its own `/64` to get a fresh bucket each time. Users behind one IPv6 `/64`, such as one home or office, now share a bucket.
- `response.clearCookie()` now also sends `Max-Age=0` alongside the past `Expires` date.

### Fixed

- `warlock generate.typings` honours `build.routeRegistrationTimeoutMs` / `WARLOCK_ROUTE_REGISTRATION_TIMEOUT_MS`, like `warlock build`. It always used 30 seconds, so `generate.typings && tsc && warlock build` could fail on a loaded machine even with a longer timeout configured.
- `request.t()`, `request.trans()` and `t()` are typed as returning `string` (they were `any`), so `title: request.t("...")` type-checks without a `String(...)` wrapper.
- `warlock migrate` runs package migrations (such as @warlock.js/auth's token tables) before your app's migrations, whatever their dates. On a fresh database, an app migration that alters a package table used to run before the table existed. The order inside each group is unchanged.
- `startHttpTestServer({ web: false })` now starts an API-only test server: it skips the optional web connector before its lazy lifecycle delegate constructs `WebConnector` or creates Vite. Omitting the option preserves the existing full-stack startup.
- `response.cookie()` truncates a fractional `maxAge` to whole seconds. `@fastify/cookie` 11 rejects a non-whole `maxAge`, so a computed value such as `ttl / 1000` used to fail the response.

### Removed

- **BREAKING (only if something still reads `request.user`):** the `request.user` getter and `RequestUserMovedError`, the development-time diagnostic kept since the 5.12.0 move. The user lives at `request.locals.user` (set by `@warlock.js/auth`); TypeScript now reports any remaining `request.user`.

## 5.25.0 - 2026-09-28

### Added

- `registerTracingHooks()` lets development tools subscribe to HTTP tracing at runtime, and phase tracing now includes each phase's `startedAt` timestamp.
- `mailEvents.onCaptured()` (`mail.captured`): every mail sent in development or test mode is delivered in full (html, text, headers, attachments) to listeners. Development mode still logs instead of sending. `CapturedMail` gains `id`.
- **Devtools:** `warlock add devtools` installs `@warlock.js/devtools` as a dev dependency, and `warlock dev` loads it automatically when it is installed. You never name it in `warlock.config.ts`, so production installs, which omit dev dependencies, have nothing to resolve. `warlock add` now pins `@warlock.js/*` dev dependencies to the installed framework version too.
- **Deploy in parts:** `warlock start --role=api|web|worker` (combinable, e.g. `--role=web,api`) runs one build as separate processes, and `--sites=a,b` limits a `web` process to those sites.
  - Roles are file-based. `routes.ts` is `api`, pages are `web`, and the new per-module `worker.ts` is `worker`. `main.ts` loads for every role.
  - A process with neither `api` nor `web` binds no HTTP port and reports `worker ready`.
  - `Application.roles`, `Application.hasRole()` and `Application.sites` expose the active set. The `warlock:ready` signal now carries `roles`.
  - With no `--role`, every role is on, so existing apps and `warlock dev` behave exactly as before.
  - Unknown roles, an empty list, or `--sites` without `web` fail before the app starts.

### Changed

- **Behaviour change:** model-write validation failures now return the opaque internal-error response with status 500 by default, instead of returning a 400 and validation details. Details are logged server-side. Set `http.modelValidationErrorStatus` to choose a different status; a `4xx` status returns `{ errors }` to the client.

### Fixed

- In development, a plugin's own parametric route (such as devtools' `/__warlock/api/requests/:id`) keeps its params when an app catch-all route also matches the URL. The dev dispatcher used to overwrite them, so the devtools request detail answered 404.
- `warlock seed` and `warlock migrate` skip test files (`*.spec.ts`, `*.test.ts`, …) in `seeds/` and `migrations/` folders. A spec kept beside its seeder used to abort the whole seed run.
- `onHttpServerRebuilt(listener)` fires with the new Fastify instance when the HTTP connector restarts (before it listens), so dev connectors can re-attach instance-bound hooks.
- `warlock generate.typings` now also writes `.warlock/typings/web-routes.d.ts` (through the new optional `build.typings` connector hook, so core never imports web), so `generate.typings && tsc && warlock build` typechecks typed `href()` calls on a clean checkout. API-only apps are unchanged.
- `warlock build` route registration now has a configurable timeout and names the module still registering when it expires.
- `defineResource` output `id` now falls back to `_id` on Mongo records when `id` is absent; an explicit `id` still wins. Collections with native ObjectIds should set `primaryKey = "_id"` on the model so `Model.find(hex)` works.
- `setupTest({ importModule })` lets tests load app modules (config, routes, events) through Vitest's own module graph, so classes like `User` exist once and `instanceof` works. The generated `src/test-setup.ts` passes `(file) => import(file)`; `setupTest()` under Vitest without it warns once.
- Default route schema validation now supplies matching declared route params when body and query omit them, without overriding body or query values.
- `isPortAvailable()` and `assertPortIsAvailable()` are exported from `@warlock.js/core/tests` for HTTP test setup.

## 5.24.0 - 2026-09-27

### Fixed

- `request.input(key)` now sees a route param set with `Request.setParam()`. Before, it updated only `request.params`, so in a multi-site app (where the site dispatcher sets each page param) every dynamic segment read as `undefined` through `input()`, `only()` and `all()`. Params keep their precedence over query and body.

## 5.23.0 - 2026-09-25

### Added

- `warlock generate.use-case <module>/<verb-noun>` scaffolds `use-cases/<verb-noun>.use-case.ts` (transport-agnostic `(input, actor)` returning a result union) plus a vitest spec, and refuses to overwrite existing files without `--force`.
- `rateLimit` accepts `key: "user"` to bucket by the signed-in user id (routes and page actions), with `guests: "ip" | "skip"` (default `"ip"`) for unauthenticated requests. `keyGenerator` and the 429 shape are unchanged.
- Each `rateLimit()` call now keeps its own counters, so two limits on the same route (two page actions on one page, say) no longer share a bucket. `errorMessage` also accepts `(request) => string` for per-request (translated) messages.

### Fixed

- `startHttpTestServer()` now loads `.env.test` itself before configuration is read, so a Vitest global setup cannot boot against the development database.
- `warlock add` installs with the project's package manager: the nearest `packageManager` field, then a `pnpm-workspace.yaml`, then the nearest lockfile, searched upward so an app inside a workspace uses the workspace's manager.
- `uniqueExceptCurrentUser` / `uniqueExceptCurrentId` / `existsExceptCurrentUser` / `existsExceptCurrentId` on `StringValidator` now return `this`, so `Infer<>` keeps the concrete output type.

## 5.22.0 - 2026-09-25

### Fixed

- Local storage results return paths with the configured prefix for writes and moves.

## 5.21.0 - 2026-09-25

### Added

- `app.shutdownTimeout` (default 10s) — an overall shutdown budget. HTTP stops accepting and drains first, then the other connectors stop in reverse priority; if the budget runs out, the hung connector is logged and the process exits with code 1. In shared mode, closing socket.io no longer closes the Fastify server.
- `putFromPath(localPath, storagePath)` on storage — uploads a local file by path.

### Changed

- **BREAKING:** `put(string)` now always stores the string as **content**. To upload a local file, use `putFromPath()`.
- **BREAKING:** multipart limit violations now respond `413`.
- **BREAKING:** `hmacKey` is validated — a non-hex key throws instead of silently hashing with an empty key. Set a hex `encryption.hmacKey`.
- **BREAKING:** `DatabaseLogModel` fields are now `module`/`action`/`content`/`stack`/`date`; legacy `message`/`trace` are still read. Update any code that queries the old fields directly.
- **BREAKING:** SMTP `secure` now defaults from the port (465 → implicit TLS) when not set explicitly.
- **BREAKING:** the page cache keeps the request path's case, and the HTML variant is not cached under a CSP. Middleware (app, layout, page) now runs before a page-cache hit is served.
- **BREAKING:** `list(request.all())` honours only a whitelist of control keys, and `exists()` defaults to the primary key. Pass an explicit column if you relied on another one.
- **BREAKING:** `Restful` saves validated data only — fields missing from the validation schema are dropped. Add them to the schema if they must be persisted.
- **BREAKING:** mail mode defaults to `"development"` (log/preview, no real send) outside production, unless `mail.sendInDevelopment === true` or `setMailMode` was called.
- **BREAKING:** unhandled request errors no longer print via `console.error`; they reach configured logger channels only. Configure a channel to keep that visibility.
- Logger `enabled: false` (top-level or per-environment) now silences the channel, and the `test` environment block is honoured.
- `generate.model` migration naming is corrected, `--with-resource` also creates the resource file, and `gen.migration` refuses to run when the target model file is missing.
- `warlock <cmd> -v` reaches the command instead of printing the version; `--help` always rescans plugin and project commands. Resolved CLI `option.name` is always camelCase.
- `image.fromUrl()` throws `StorageError` for private/reserved hosts, disallowed schemes and oversized (>50MiB) or slow (>30s) bodies.
- Routes with `rateLimit.errorMessage` return that message on `429`. The upload default prefix format is now `DD-MM-YYYY-HH-mm-ss`.
- `flushPendingCookies` throws instead of silently dropping cookies when the parked-cookie symbol is missing. Later `bootstrap()` calls no longer re-register the unhandled-rejection listener.

### Fixed

- The dev health checker now lints projects using `eslint.config.ts`/`.mts`/`.cts`.
- An explicit `HEAD` route now takes precedence over Fastify's automatic HEAD
  registration for a `GET` route at the same path. GET-only routes retain
  Fastify's implicit HEAD behavior.

## 5.20.0 - 2026-09-24

### Added

- Production build contributions receive a fresh registration-only
  `ConnectorBuildContext.namedApiRoutes` snapshot when Web is configured. It
  contains only named API `name`, `path`, and `method` records, never handlers,
  middleware, schemas, or source paths.

- `storage.putIfAbsent(file, location, options?)` and `storage.supportsPutIfAbsent()` — an atomic create-only write. Returns the `StorageFile`, or `null` when something already exists at `location`. Unlike `put`, a string argument is **content**, not a path. Local driver writes a temp file then hard-links it; S3/R2 send `If-None-Match: *`. DigitalOcean Spaces does not expose it. Drivers without it throw `StorageCapabilityError`.
- `http.rateLimit` now passes `@fastify/rate-limit` options through (`redis` for a store shared across servers, `nameSpace`, `keyGenerator`, `allowList`, ...). `http.rateLimit.enabled: false` turns the global limiter off. The per-route `middleware.rateLimit()` stays in-process.
- `socket.adapter` — an adapter factory (e.g. `@socket.io/redis-adapter`) applied via `io.adapter()` for broadcasting across servers. Polling clients need sticky sessions.
- Production single-server warnings, once at boot, when the default cache driver is in-memory, the default storage driver is local, or sockets have no `socket.adapter`. Silence with `cache.silenceSingleServerWarning`, `storage.silenceSingleServerWarning`, `socket.silenceSingleServerWarning`.
- `middleware.idempotency({ reservationTtl })` (also `http.idempotency.reservationTtl`, default `60` seconds) — how long the in-flight reservation lives.
- Docs: "Running on multiple servers" guide.

### Changed

- Refined connector build guidance and grouped skill discovery.
- `middleware.idempotency()` reserves the key (create-only) before the handler runs. A concurrent duplicate now gets **409 + `Retry-After`** instead of running twice. A 5xx response frees the key so the client can retry. If the cache is down the middleware fails open.

### Fixed

- The repository cache is also cleared after the DB transaction commits (cascade `afterCommit`), fixing stale reads when a concurrent read re-cached the old row between the model event and `COMMIT`.

## 5.19.0 - 2026-09-23

### Added

- `router.getNamedApiRoutes()` returns fresh frozen browser-safe snapshots of
  registered named API routes (`name`, `path`, `method`). It excludes pages,
  handlers, middleware, schemas, and source paths; `all` remains visible as
  metadata so a browser consumer can require an explicit request method.

### Changed

- Refined package skill-discovery descriptions and regenerated the llms projections.

## 5.18.0 - 2026-09-22

### Fixed

- Development model loading now shares model ownership and reload notifications with Web's SSR adapter, allowing pages to reuse the same model constructors as Core instead of registering a second copy.

## 5.17.1 - 2026-09-22

### Fixed

- `@warlock.js/web` fixes page projection to resolve import references by lexical binding after server configuration is removed. A component-local `t = useTrans()` no longer retains an unrelated metadata-only Core import in the client view.
- Development startup now completes initial typings generation before it starts health checking, so the checker receives the generated declaration roots. Health checking remains background work and does not delay connector readiness.
- The health checker preserves declaration roots already included by the project's tsconfig.

## 5.17.0 - 2026-09-21

### Security

- `uploadedFileController` no longer serves an upload original inline unless its bytes sniff as jpeg, png, webp or avif AND its extension names that same image type (`.jpg`/`.jpeg` for jpeg, `.png` for png, `.webp` for webp, `.avif` for avif) — never sniffed bytes alone, and never the extension alone. An inline response always carries the SNIFFED format's `Content-Type` set explicitly, not an extension-derived guess from `sendFile`. This closes two stored-XSS holes, sniffed-bytes vs. extension mismatched in each direction: an svg (or any other non-raster file) named `.png`/`.jpg` still downloads instead of rendering as its extension's type, and raster bytes named with a non-image or different-image extension — e.g. jpeg magic bytes saved as `x.html` — also download instead of being served under that extension's advertised type (`text/html`, previously inherited from `sendFile`). Every other original — svg, html, xml, text, pdf, unknown, any raster/extension mismatch either way — is sent with `Content-Disposition: attachment`, `Content-Security-Policy: sandbox`, and its extension-derived `Content-Type`, except the svg/html/xml family, which is downgraded to `application/octet-stream`. Every uploads response — originals and variants — now also carries `X-Content-Type-Options: nosniff`.
- A default CSRF-Origin guard (card 8a752ab2) now runs at the earliest HTTP seam, before route middleware and any app handler, for every unsafe-method (`POST`/`PUT`/`PATCH`/`DELETE`) request that carries a `Cookie` header naming anything other than the framework locale cookie or a validated locale-preference cookie (a malformed `Cookie` header counts as carrying one — fails closed). It requires `Origin` — or, absent that, `Referer` — to name the request's own origin or an entry in `auth.csrf.allowedOrigins`, rejecting with `403` otherwise. Before this, that check only ran inside `authMiddleware("cookie:*")`, so a cookie-authenticated write reached through any other path (e.g. an app-owned optional-auth pattern reading its own `token` cookie) was never checked. A header-only API request (no `Cookie` header, e.g. `Authorization: Bearer`) is unaffected, and a route can opt out with `{ csrf: false }` (`RouteOptions.csrf`) — documented as dangerous, for third-party callbacks and machine-to-machine routes only.

### Added

- Standalone `warlock generate.typings` includes route `locales.json` keys, honoring `$group` and existing literal translation registrations. The optional Web build helper is resolved from the application's installed package using ESM export conditions, without executing application configuration or the Web root entry.
- `uploadedFileController`, a ready-made handler for `router.get("/uploads/*", uploadedFileController)` that serves local uploads safely. The request path must resolve inside the storage root, symlinks included, and never into the variant cache. Anything else gets the same 404 as a missing file, so the route cannot be used to probe for files. Originals are sent with a one-year cache.
- `generateImageVariants(relativePath, options?)`, an opt-in ingest-time counterpart to `uploadedFileController`: call it right after an upload is saved to render every configured `uploads.images` variant (optionally `options.variants` to limit which ones) up front. It shares the route's normalized config, cache key and derivative path, so `GET /uploads/<path>?variant=<name>` is served from cache on its first request, and its source guards and error statuses match the route. It returns a plain, serializable descriptor (`{ src, width, height, variants, formats? }`) matching web's `ImageDescriptor`.
- Bounded on-demand image variants, configured under `uploads.images`: `?variant=<name>` renders a variant named in `uploads.images.variants` (width and height from 1 to 8192, quality from 1 to 100, `fit` of `cover`, `contain` or `inside`), and `&format=` picks an output format from the `formats` allowlist (`webp`, `avif`). Any other query key, a repeated key, an unknown variant or a format that is not allowed returns 400. Only jpeg, png, webp and avif sources are resized, detected by their magic bytes, never their extension. gif and svg return 415. `maxSourceBytes` (default 25 MB) and `maxSourcePixels` (default 40,000,000) cap the source, and a larger one returns 413. Each derivative is cached on disk under a sha256 of the source path, size, mtime, variant and format, and it is written atomically. Concurrent requests for the same derivative generate it once. It is served with `Cache-Control: public, max-age=31536000, immutable` and an ETag that answers 304. Rewriting the source changes the key, so the next request renders a new derivative. An invalid `uploads.images` config throws `ImageVariantsConfigError` the first time a variant is requested. The variant path needs `sharp`, but originals are served without it.

### Fixed

- Request translation helpers follow the request's current locale; Web can supply its immutable route-scoped resolver for `request.t()`, `request.trans()`, and explicit `request.transFrom(locale, key, placeholders?)`. Without that resolver, all retain their global-registry behavior.
- Locale preference resolution validates the host-only preference before falling through to the legacy cookie, header, and default. `response.setLocale()` clears the preference before writing its authoritative locale cookie. Provisional Web navigation requests do not persist a locale before the browser commits a successful current navigation.
- Image variants (`uploadedFileController` and `generateImageVariants`) no longer enlarge a source smaller than the variant's target width or height. A variant is now rendered with sharp's `withoutEnlargement: true` by default, so a 100px source requested at `{ width: 320 }` stays 100px wide instead of being upscaled. Opt in per variant with `enlarge: true` in `ImageVariantDefinition` (a non-boolean value throws `ImageVariantsConfigError`); the effective flag is part of the normalized variant and its cache key, so flipping it regenerates the derivative. `generateImageVariants`' descriptor now reports the actual rendered width and height, read from the derivative it wrote, not the requested size.
- `generateImageVariants` now throws `ImageVariantsConfigError` — not a plain `Error` (no storage root) or `HttpError(400)` (`uploads.images` not configured) — for both server misconfiguration states, matching how a bad `uploads.images` value is already reported; input-derived failures (traversal, missing file, bad format, size limits, unknown variant name) still throw `HttpError`. `uploadedFileController`'s own responses for these requests are unchanged.
- `warlock seed` (and `warlock migrate`, for data migrations) now preload the `storage` connector, and `Storage`/`ScopedStorage` throw a named `StorageNotInitializedError` — pointing at `src/config/storage.ts` and a custom command's `preload.connectors` — instead of a bare `TypeError: Cannot read properties of null (reading 'name')` when `activeDriver` is read before storage has been initialized in the process.

## 5.16.0 - 2026-09-18

### Added

- Core now parses `application/x-www-form-urlencoded` request bodies, so plain HTML forms and OAuth `form_post` callbacks (Apple) reach their routes instead of failing with `FST_ERR_CTP_INVALID_MEDIA_TYPE`. These bodies have the same `http.bodyLimit` as JSON. A key sent more than once becomes an array.
- `response.xml()` accepts a raw string or any value with a `toXML(): string` method (such as a `@warlock.js/sitemap` `Sitemap`), and sends `application/xml`.

### Changed

- `warlock add sitemap` now merges a disabled `sitemap` section into `src/config/web.ts`, and creates that file when it is missing. It no longer writes `src/config/sitemap.ts` or registers `sitemapConnector()`. The merge edits only a `sitemap` key directly on the exported config object, and the result is re-parsed before it is written.

## 5.15.0 - 2026-09-18

### Added

- `warlock add sitemap` installs `@warlock.js/sitemap`, writes `src/config/sitemap.ts`, and registers `sitemapConnector()` in `warlock.config.ts`. The generated config ships **disabled**: a sitemap needs the application public origin and a generated app cannot know it, so the block explains the two steps to turn it on rather than producing an app that refuses to boot.
- `app.publicUrl` config key, with a `PUBLIC_APP_URL` environment fallback: the one absolute-URL source for every consumer that needs an origin. It never falls back to a request-derived host — an absolute URL built from the wrong host is worse than a boot that refuses to start, because nothing downstream reports it.

### Changed

- **BREAKING (fail-loud):** `request.cookie(name)` and `request.hasCookie(name)` now throw `CookieJarUnavailableError` when `@fastify/cookie` is not registered on the Fastify instance, instead of returning `undefined` / `false`. An unregistered plugin is a configuration fault, and it was previously indistinguishable from "the caller sent no such cookie" — under `authMiddleware([], "cookie:token")` it surfaced as a permanent, unexplained 401. Apps built on `createHttpApplication` are unaffected: core registers the plugin before anything mounts. The exposure is a host that mounts a guarded surface on its own Fastify instance. `request.cookies` stays lenient and still returns `{}`, so the framework's own opportunistic reads — locale resolution among them — are unchanged.

## 5.14.0 - 2026-09-17

### Added

- `warlock add bull-board` installs the Bull Board packages and writes a `dashboard` block to `src/config/queue.ts`; it adds the queue feature first when it is missing. The generated block enables the dashboard outside production only, since an unguarded dashboard refuses to mount in production.
- `middleware.cache({ tags })`: cached API responses can be tagged and are evicted by `cache.tags([...]).invalidate()`, like cached pages.

### Fixed

- `warlock dev` checks esbuild's native binary before starting and fails with `EsbuildBinaryMissingError` naming the fix (`warlock build` already did).
- `devServer.timings`: the `watcher` phase always reported 0ms on Windows and Linux; it now measures the real settle time.
- `warlock add` writes connector arrays formatted like Prettier (`[queueConnector(), webConnector()]`), including empty and multi-line arrays.

## 5.13.0 - 2026-09-17

### Added

- `warlock add queue` installs `@warlock.js/queue`, generates Redis-backed `src/config/queue.ts`, and registers `queueConnector()` in `warlock.config.ts`.
- `warlock add auth-google` and `warlock add auth-passkeys` install `@warlock.js/auth`'s Google sign-in (`jose`) and passkey (`@simplewebauthn/server`) login methods.
- `warlock dev` generates `.warlock/typings/translations.d.ts` from literal `groupedTranslations` dictionaries, augmenting web's typed translation-key registry.

### Changed

- `warlock dev` now uses a 12ms quiet window for isolated file saves while extending multi-file bursts up to a 60ms maximum, reducing routine HMR latency without splitting formatter or checkout reloads.

### Fixed

- Safely return no alias resolution when a configured alias has no first target.
- `@warlock.js/core` no longer imports `@warlock.js/auth`; `useHashedPassword` now calls core's own `hashPassword` directly instead of an auth-service delegate that only called back into core, and `@warlock.js/auth` moves to a dev-only dependency. A guard spec now fails the build if any `core/src` module imports `@warlock.js/auth`.

## 5.12.0 - 2026-09-16

### Added

- Opt-in request tracing (`http.tracing`): vendor-neutral `onRequestStart` / `onRequestEnd` / `onPhase` hooks fired around `route.match`, `middleware`, `validation`, `handler`, and `response.write`, with the trace id derived from an inbound W3C `traceparent` header (falling back to `request.id`). Off by default and zero-overhead when disabled; a throwing hook is caught and reported once, never breaking the request. No new response header — apps still correlate through the existing `X-Request-Id` echo. See the `request-tracing` skill.
- Opt-in `Content-Security-Policy` header (`http.csp`), using the per-request nonce the framework already generates; report-only mode supported.
- `Response.streamReact()` and the underlying `streamReactResponse()` helper (`@warlock.js/core`'s Stage 1 streaming SSR seam): pipe a React server stream (`renderToPipeableStream`) onto the raw response after writing the already-committed status and headers, aborting the render if the client disconnects. `@warlock.js/web` uses this exclusively to stream a page document — it never touches the raw response itself.

### Fixed

- Renaming or moving a file under `warlock dev` no longer prints a false `ENOENT` failure before the route is rewired.
- `warlock routes --json` now prints only JSON on stdout. The `› Running <command>...` header moved to stderr, like the completion banner.
- Production build contribution hooks (`generate` / `emit`) saw `outFile`, `entryPath`, `singleBundle`, `esmShim` and `banner` as `undefined`, because bundling deleted them from the shared build options. The bundler now works on its own copy.

### Changed

- **`container.get(key)` now throws a named error when the key is not registered**, instead of returning `undefined` while typed as present. Use `container.tryGet(key)` where the value is genuinely optional.
- **BREAKING:** `request.user` and `clearCurrentUser()` removed from the HTTP request; `RequestUser` moved to `@warlock.js/auth`. The authenticated user now lives at `request.locals.user`, a key `@warlock.js/auth` declares via module augmentation on `RequestLocals` and writes from its middleware. Reading `request.user` in development throws a new `RequestUserMovedError` naming `request.locals.user` (kept for one release as a migration diagnostic; removal is documented, not silent). `decodedAccessToken` and its cache-mark behavior (`request.locals.authDerived`) are unchanged. `useCurrentUser()` / `requestContext.getUser()` now read `request.locals.user` and return `unknown`/the caller's generic instead of the removed `RequestUser` type — see `@warlock.js/auth`'s `currentUser()` for a typed wrapper.

## 5.11.0 - 2026-09-14

### Added

- Tests and documentation for optional file fields: `v.file().optional()` skips an absent upload and reports a present non-file value as a normal validation error.

### Fixed

- `warlock dev` printed `hmr update` for a backend file before the new code was live, so a request made right after the line could still get the old response. The line now prints once the reload has finished and shows how long it took.

### Changed

- Backend file changes are picked up sooner in `warlock dev` (event debounce 150ms → 50ms).

## 5.8.0 - 2026-09-13

### Added

- `doctor` gains a `jwt-secret` check: it fails when `auth.userType` is configured but no JWT signing secret is set — the pre-flight form of the silent first-login 500 the lazy secret resolution would otherwise throw.

### Fixed

- CLI command modules now resolve the `app/*` path alias and `.ts` siblings the way controllers and pages do. The ESM loader hook is registered before a command module is imported, so a `warlock <command>` file that imports `app/*` no longer dies with `ERR_MODULE_NOT_FOUND`.
- `warlock generate.*` error hints point at `generate`, not the removed `create.*` command.
- A generated CRUD repository imports every `@warlock.js/core` type it references, and a generated seed stub ships disabled so an unfilled stub cannot abort the whole `warlock seed` run.
- The HTTP-port preflight runs only for a boot that actually starts the http connector, so a scoped data command (`warlock seed`, `migrate`) no longer probes — and collides with — a port it never binds.
- A port-in-use error now names the `HTTP_PORT` environment variable and tells you to unset it when an ambient value is the cause, instead of advising a `src/config/http.ts` edit that the environment variable would just override.

### Changed

- The emitted generator and starter templates no longer carry a redundant `.required()` — `@warlock.js/seal` fields are required by default, so the call was a no-op that taught the opposite of the truth. `.required()` still exists for setting a custom message.

## 5.7.0 - 2026-09-11

### Security

- **The SSRF guard now fails closed on an address it cannot classify.** An unclassifiable IP was previously treated as public, so an outbound request could reach an internal address the guard exists to block.

### Fixed

- **The dev server no longer says it is watching for changes before it is serving.** On a slow boot that line could arrive minutes before the port was bound.
- The dev-server error formatter can no longer throw while formatting an error, which replaced the developer's real error with its own crash.
- `warlock add` with an unknown feature now names it, instead of dying with `Cannot read properties of undefined`.
- Bracket-notation request bodies (`items[0][name]`) no longer silently drop values.
- `warlock routes` and the circular-import report degrade to unaligned output instead of throwing on an unexpected shape.

### Changed

- Internal type-safety hardening across the CLI, dev server and request handling; no other behaviour change.

## 5.6.0 - 2026-09-08

### Fixed

- **A production build asked the APP to resolve packages only the framework declares, so a built app could not boot under a strict pnpm tree.** Every bare specifier was left external, including the `@fastify/*`, `find-my-way`, `fast-jwt` and `@mongez/*` imports that reach the bundle through the framework's own code — none of which an app has any reason to declare. Under npm/yarn hoisting they resolved by accident; under pnpm the app died with `ERR_MODULE_NOT_FOUND` at startup, after a build that reported success. Externality is now decided per import edge: a bare specifier stays external unless the importer is not the app's own code AND the specifier names a package that importer's own `dependencies` declare.
- **An optional peer still stays external, and now by construction rather than by a list.** `nodemailer`, `socket.io`, `mongodb`, `vite`, `redis`, `pg`, the AI SDKs and `@aws-sdk/*` are declared as peer dependencies, never dependencies, so the rule above leaves every one of them alone without anyone having to maintain a list of their names.
- **Wildcard `paths` in `tsconfig.json` were resolved by nothing.** `app/*` and `web/*` — the aliases an app uses to refer to its own source — were skipped because esbuild's `alias` option cannot express a wildcard, and nothing took over. `import { User } from "app/users/models/user.model"` survived into the artifact as a bare specifier and `warlock start` failed with `Cannot find package 'app'`. They now resolve, and a wildcard that matches a declared alias but resolves to no file is a build error rather than a silent external.
- `response.setLocale()` wrote the locale cookie under a name spelled independently of the one `request` read it back under. One constant now owns that name at both ends, with a test that reads back whatever the writer emitted rather than naming the cookie itself.
- A container lookup that missed reported only that the key was not bound. When more than one copy of `@warlock.js/core` is loaded — which a source checkout or a mixed install can produce — that message described a real condition as if it were a wiring mistake. The failure now names the duplicate-instance condition and how many copies it found, on the failure path only.

### Changed

- `response.clearCookies()` documents what it cannot do, in its first sentence: a cookie set on one path is not cleared by a call made from another. The behaviour is unchanged — the promise it appeared to make was never one it could keep.
- The router folds its own route prefixes through the same normaliser the rest of the framework uses, so a prefix cannot be normalised two different ways.

## 5.5.0 - 2026-09-07

### Fixed

- `warlock add web` silently overwrote an existing `src/app/contact` module. It guarded `src/web/root.tsx` against clobbering a human's work but wrote the contact route and controller unconditionally, destroying them without a word. Each file is now guarded on its own existence, and a skip reports the consequence — that the contact form's `POST /api/contact` endpoint is missing and the form will 404 until you wire it.
- Documentation shipped in `skills/` told users to run `pnpm`-specific commands — including `pnpm warlock routes --json`, which cannot work under npm at all, since `pnpm <binary>` has no npm equivalent. Commands are now package-manager neutral.

## 5.4.0 - 2026-09-07

### Fixed

- `warlock routes --json` could not be parsed. The command's success banner shared stdout with the JSON payload, so the documented machine seam — "emit the routes as JSON for piping into scripts/CI" — produced output no consumer could read, and always had.
- `warlock add react-email` failed on every freshly scaffolded app. It read the project `tsconfig.json` with `JSON.parse`, and the scaffold's own tsconfig carries `//` comments, so the command aborted pointing at the developer's file.
- `warlock add web` produced an app whose homepage returned HTTP 500. `GET /` was registered twice — by the scaffold's own home route and by the generated page — and Fastify refused the duplicate. Affected both `warlock dev` and `warlock start`.
- `warlock add web` generated code that failed the scaffold's own lint gate: twelve `prettier/prettier` errors in files the developer had not written.
- `warlock add notifications` generated a controller that did not compile — seven `TS2345` errors from passing `request.user` where a `Notifiable | Id` was required.
- Every `warlock` command opened a stdin handle at import time, through a module-level singleton whose constructor defaulted to `process.stdin`. Only `warlock dev` has any use for stdin.

### Changed

- **Command success and failure banners now write to stderr, not stdout.** stdout carries a command's output; status chrome carries no data. A script that captured only stdout to grep for `✔ … completed successfully` must now read stderr. Nothing could have depended on the previous behaviour for `--json`, whose payload was unparseable precisely because of it.
- Feature generators that patch `tsconfig.json` now edit its text instead of parsing and rewriting it, so the file's comments survive.
- `warlock add web` locates an existing `GET /` by scanning `src/app/**/routes.ts` rather than assuming one hardcoded path.

## 5.3.2 - 2026-09-05

### Fixed

- An `HTTP_PORT` that does not round-trip through `Number()` — `03999`, `" 3999"`, `+3999`, `1e3` — reached the HTTP boot path as a string. `1e3` bound port 1000 with no diagnostic anywhere, the port published to the ready signal was the raw configured value, and `PortInUseError`'s suggestion string-concatenated into `port: 039991`. A configured port is now resolved to a canonical integer before anything binds, logs or reports it, and a value that cannot become one fails naming it.
- An ambient environment variable that overrode the app's own `.env` did so silently. The precedence is unchanged and deliberate — a checked-in `.env` is a default, an exported variable is the situational override — but the app now prints one line naming the variable, the value in effect, and that it came from the process environment. Keys that look like secrets are named with their values redacted.
- The port reported to a supervisor, to `WARLOCK_TEST_SERVER_PORT` and to the ready report was the **configured** port rather than the one actually bound. It is now read back from the address `listen()` resolves with, so the two can no longer diverge — including under `http.port: 0`, where the configured value carries no information at all.
- `warlock dev` restart-looped forever on a startup precondition that could never clear itself, reprinting its own diagnostic every few seconds and then scrolling it away with the restart banner. A failed precondition now stops, prints once, and exits.
- The port preflight ran after the database connected, so a busy port took 7–13 seconds to report on the `warlock dev` path. It now runs before the early-phase connectors, as it already did for a production build.
- 57 interfaces were imported as values across the package, each one crashing `warlock dev`'s from-source boot the moment its file reached the per-file transpiler — which has no type information and so cannot elide the import.
- `localized()` lost its `StandardSchemaV1` typing in the published 5.3.0 and 5.3.1 tarballs. The typing is restored.

## 5.3.1 - 2026-09-04

### Fixed

- Republished the complete family so a clean install resolves. The 5.3.0 publish left the family's reciprocal exact peer requirements unsatisfiable from a fresh registry install; 5.3.1 is the same code, published as one complete set.

## 5.3.0 - 2026-09-03

### Fixed

- Every error response was cacheable. The `no-store` floor is now set at the single error funnel, so an error can no longer be served from a cache to a second request.
- `warlock gen` emitted controllers with v4 handler signatures — every generated controller failed to compile against the v5 contract. The generator now emits the v5 `ctx` object signature.
- A validated file field was inferred as `unknown`; the sweep that found it found a second occurrence, and both are fixed.

### Changed

- A request is marked auth-derived the moment `user` or `decodedAccessToken` is assigned, so cacheability is decided by what the request actually read rather than by a separate declaration.

### Removed

- Five unreachable error branches that described a response the framework never sent.

## 5.2.4 - 2026-09-02

### Fixed

- `warlock add web` now writes universal page setup to `src/web/index.register.ts` and re-exports `register()` from the page, preserving component state across React Fast Refresh edits without changing SSR or hydration registration.

## 5.2.3 - 2026-09-02

### Fixed

- `warlock add` now preserves exact lockstep versions for added Warlock family packages while retaining declared ranges for third-party dependencies.
- `warlock add web` now emits a projection-safe `register()` hook and one `index` route identity for SSR and hydration, with deterministic form and favicon markup for a clean browser console.

## 5.2.2

### Fixed

- Restored exact 5.2.2 pins across the complete Warlock family. The partial
  5.2.0 and 5.2.1 releases could not satisfy the family's reciprocal exact
  peer requirements in a clean install.

## 5.2.1

### Fixed

- Rebuilt the published package with the complete Warlock family registry and
  installable npm ranges for every internal dependency. The 5.2.0 registry
  manifest leaked six `workspace:` dependency specifications and could not be
  installed outside the monorepo.

## 5.2.0

### Added

- **Connectors can contribute to `warlock build` through an optional static
  `build` object.** Configured connectors may define ordered, awaited
  `generate(context)` and `emit(context)` hooks without being booted or started.
  `generate` can add generated entry imports and a narrow esbuild patch; `emit`
  can produce non-esbuild artifacts after the server bundle. Unknown contribution
  keys, duplicate/reserved connector names, generated unresolved imports, and hook
  failures stop the build instead of producing a partial artifact.
- **`warlock routes:diff`** — compares the live dev-server page-route surface against
  the last successful `warlock build`'s snapshot (`page-routes.manifest.json` in the
  build `outdir`). Boots diagnostically (same fail-loud boot as `warlock routes` /
  `warlock doctor` — no connectors started), then reports `changed` / `removed` /
  `added` page routes and exits non-zero on drift; exits `0` with "Page routes match"
  when the two agree. Refuses to run (with an instruction to run `warlock build`
  first) when no snapshot exists yet, or when an existing one is malformed. A route
  whose `path`/`name` moved but whose `source` file didn't is reported as one
  `changed` line instead of a `removed` + `added` pair.

  **A clean baseline is reported immediately after a successful build.** The manifest
  is written through the router's own path normalizer, so the catch-all page route is
  recorded the way the router registers it (`/*`) rather than the way discovery derives
  it (`*`) — an untouched checkout right after a green `warlock build` reports
  `Page routes match`, where an earlier draft of this command reported drift on the
  first run every time.

  ⚠ **What a clean diff does not prove.** The manifest records what each page's route
  name was _derived_ as, not what it was _registered_ as: `warlock build` boots no
  connectors, so it cannot see the API routes a page name may collide with, and the
  router appends a `.<method>` suffix to a name another method already claimed —
  which the comparison accepts rather than reporting. `Page routes match` therefore
  means the page surface has not moved since the build; it does **not** mean no page
  route name collided at registration. The clean-run output says so in a trailing note,
  and `warlock routes` shows the names as actually registered

### Changed

- **Incoming routes now match with or without one trailing slash in both
  development and production.** `/about` and `/about/` dispatch to the same
  route; `/` remains `/`, query strings are preserved, and case matching is
  unchanged. Both router paths call the same request-path normalizer before
  matching instead of relying on different Fastify/find-my-way defaults.

- ⚠ **BREAKING — `http.trustProxy` is validated at boot, and a number is refused.** The
  accepted shapes are exactly `boolean`, a non-empty string (a single IP/CIDR or several
  comma-separated), a non-empty `string[]`, and an `(address, hop) => boolean` predicate;
  a missing or nullish value means `false`. Anything else — a number, `""`, `[]`, an array
  with a non-string entry, a plain object — now throws a `TypeError` while the HTTP server
  is being constructed, before Fastify is instantiated, instead of being handed through
  and silently coerced

  ```
  Invalid http.trustProxy configuration: expected a boolean, a non-empty IP/CIDR string,
  a non-empty string array, or a predicate function; received number.
  ```

  ⚠ **The hop-count shape 4.16.0 introduced and recommended (`http.trustProxy: 2`) no
  longer boots.** The Fastify version this release builds against evaluates a numeric
  `trustProxy` as always-false at runtime, so a hop count never walked past your proxies —
  it silently degraded to "trust nothing" while reading like a configured proxy chain, and
  `detectIp()` returned the socket peer for every request. Refusing it loudly is the only
  honest option: **migrate a hop count to a trusted-proxy list (`"10.0.0.0/8"`) or a
  predicate before upgrading.** `true`, a list, and a predicate are unaffected

- **`warlock build` writes into a temporary directory and promotes it only on success.**
  The build no longer writes into `outdir` as it goes. It builds into a hidden sibling
  directory (`.<outdir-basename>.build-<hex>`, same volume so the promotion is a rename),
  writes a `.warlock-build.json` success marker (`{ status, builtAt }`) as its last step,
  then swaps the directory into place. **A successful build therefore leaves no stale
  files** — `outdir` is replaced wholesale rather than merged over, so an artifact a
  previous build emitted and this one did not is gone. **A failed build leaves no usable
  `dist`** — the temp directory is removed and the error rethrown without `outdir` ever
  being touched, so a previous good build survives intact and no half-written one takes
  its place

- **`warlock start` refuses a `dist` that was not produced by a successful build**, and
  names that as the reason. It checks for the `.warlock-build.json` marker in `outdir`
  before spawning anything; missing, unreadable, malformed, or `status !== "success"` all
  exit `1` on stderr with

  ```
  ✖ "dist" was not produced by a successful `warlock build` run (no build-success marker found). Run `warlock build` before `warlock start`.
  ```

  Never built, a build that failed before promotion, and a hand-assembled directory are
  deliberately not distinguished — the fix for all three is the same command. Previously
  `start` spawned whatever happened to be sitting in `outdir` and failed somewhere inside
  the boot instead. ⚠ Ship `outdir` whole: an artifact pipeline that prunes dotfiles
  strips the marker and makes the build unstartable on the target host

- **`warlock start` surfaces the child process's real output on a failed boot.** The
  production supervisor forwards every stdout/stderr chunk from the spawned bundle
  verbatim and live, and its failure summary now reports whether a cause actually arrived:
  `the cause is printed above, in the application's own output` when output was seen, and
  `no output was captured from the application process — its cause did not reach this
  terminal` when none was. It previously pointed at "above" unconditionally, which on a
  silent child meant pointing at an empty terminal

- **The HTTP connector now preflights its port before binding.** `warlock dev` and
  `warlock start` both go through `HttpConnector.start()`, which now calls
  `assertPortIsAvailable(port, host)` immediately before `listen()`. A collision now
  surfaces as `EADDRINUSE: Port <port> is already in use on <host>. Stop the dev server
  (or whatever else is listening on port <port>) and run again...` — the code and the
  port named in the same sentence — instead of a bare `EADDRINUSE` thrown from inside
  Fastify with no indication of which port it meant. `EACCES` on the port is treated
  the same way, since "cannot bind" is one problem from the operator's side. The test
  server (`startHttpTestServer`)
  already preflighted its port before this release; this brings `dev`/`start` to the
  same behavior.
- **`startHttpTestServer()` now runs `Application.runStartupValidators()`** — the
  same slot `warlock dev` and the generated production `app.ts` already ran it in —
  after application modules load and before the late-phase connectors (http, socket)
  bind. A validator registered via `Application.onValidateBoot(...)` that rejects now
  aborts the test server's boot exactly as it aborts `dev`/`start`, instead of only
  being enforced outside of tests.
- **`warlock add web` scaffolds a real, validated API endpoint**, not just a static
  page. It now also writes `src/app/contact/routes.ts` and
  `src/app/contact/controllers/contact.controller.ts` (a `POST /api/contact` route
  validated with `@warlock.js/seal`), and `src/web/home.page.tsx` ships an
  interactive, localized (en/ar) contact form wired to that route via `@mongez/http`
  - `@mongez/react-form` + `@mongez/react-localization`. The `web` feature now also
    installs those three packages as dependencies.

### Fixed

- **Feature definitions no longer carry stale `~4.0.0` defaults for
  `@warlock.js/*`.** They now use an explicit internal placeholder that
  `warlock add` must resolve from the installed Core version before invoking a
  package manager or writing `package.json`. A forgotten resolution therefore
  fails loudly instead of silently selecting an old framework major.
- **`startHttpTestServer()` fails loudly instead of silently skipping the preflight**
  when `http.port` doesn't round-trip through `Number()` (e.g. `HTTP_PORT=03999`,
  `+3999`, `1e3`, or a value with stray whitespace) — previously it returned early
  and let the connector reach `listen({ port })` with the unvalidated value and no
  published port for test workers to resolve.
- **A race in the mail SES driver** where `getSesMailer()` could read the
  eagerly-loaded `nodemailer` module before its load promise had settled. It now
  awaits the in-flight load first (throwing the "nodemailer is not installed"
  install-instructions error if the load ultimately failed), matching the guard the
  SMTP path already had.

## 5.1.0

> **If you use `@warlock.js/web`, upgrade.** React did not execute at all in published
> installs of 5.0.0 through 5.0.2 — the defect and its fix are in that package's
> changelog. `core` ships the CLI-side half of this release.

### Added

- **`warlock add tailwind`** — installs and wires Tailwind CSS v4 through PostCSS.
- **`warlock add shadcn`** — sets up the prerequisites shadcn/ui expects. It is _not_ a
  wrapper around the shadcn CLI: you still run that yourself to add components, this
  only makes the project ready for it.

### Changed

- **`warlock dev` prints one status block per run.** The banner is printed exactly once,
  and the URL it prints is never a raw `[::1]` address. The single-boot guard behind
  this is **new in this release — it was never present in any published version**, so
  duplicate boots on 5.0.x were real, not a display artefact.
- **`warlock doctor` now reports the same route count as `warlock dev`.** The two walked
  routes differently and disagreed. `doctor` also emits zero warnings on a healthy
  project — so a warning now means something — and fails loudly on a route module that
  genuinely fails to load, instead of counting it as fine.

### Removed

- **A false comment that the `warlock add web` scaffold emitted in 5.0.0 through 5.0.2**,
  claiming a page's route is derived from its file location. No such derivation has ever
  existed. The stub no longer emits it; **apps already scaffolded on those versions still
  carry the comment in their own source** and must delete it by hand.

### Internal

- The `add` feature registry was split into one module per feature, replacing the single
  growing switch.
- Fixed 7 mojibake checkmarks in CLI output.

## 5.0.0 - 2026-08-25

### Upgrading

- **BREAKING — `Request` no longer has a `[key: string]: any` index signature.** Attaching arbitrary properties (`request.post = post`) no longer compiles. Migrate per attachment: per-request data written by middleware → `request.locals` (augment `RequestLocals`); per-request memoized computation → `requestMemo(key, fn)`; new typed members → module augmentation of `Request` itself
- **BREAKING — `fromRequest(key, callback)` is removed.** It cached values as dynamic `Request` properties, which only compiled because of the deleted index signature. `requestMemo(key, fn)` is the drop-in successor: same per-request lifetime, single-flight (concurrent callers share one promise), and it never touches the `Request` object
- **BREAKING — client-supplied locales are validated against `app.localeCodes`.** A `locale`/`translation-locale-code` header or `locale` query value outside the configured list is treated as absent and falls through to the default locale — it previously won as-is, steering every translated string and every serialized Resource. Apps that declare no `app.localeCodes` keep the pass-through behavior
- **`request.trans()` / `request.t()` now resolve the locale at call time.** Previously the translator captured the locale once during request construction (before routing), so a locale set later — a path locale, `setLocaleCode()` — changed `request.locale` but not the language of translated strings

### Added

- **`request.requireUser()`** — returns the authenticated user non-optionally, or throws `UnAuthorizedError` when no user is attached. For handlers behind an auth guard, where an absent user is a misconfigured route rather than a normal state; replaces `request.user!` assertions

## 4.16.0 - 2026-08-18

### Security

- **`request.detectIp()` no longer trusts `X-Real-IP` / `X-Forwarded-For` unless `http.trustProxy` is set.** Both headers are client-settable, and `detectIp()` honoured them unconditionally — bypassing the `trustProxy` opt-in the Fastify server itself is configured with. Any client could therefore spoof its IP to everything keyed on `detectIp()`: `ipFilter` allowlists/denylists, the default rate-limit bucket key, and anonymous idempotency scoping. Without the opt-in, `detectIp()` (and its `realIp` alias) now returns `baseRequest.ip` — the socket peer address, which cannot be forged

  ⚠ **If your app runs behind a proxy and relied on `detectIp()` reading the forwarding headers without setting `http.trustProxy`, set `http.trustProxy: true`** (or a Fastify `trustProxy` value matching your edge). With `true` set, behaviour is unchanged: `X-Real-IP` first, then the leftmost `X-Forwarded-For` hop, then the peer address. Only enable `true` when your edge overwrites those headers — it trusts them wholesale

- **`http.trustProxy` now accepts a hop count or a trusted-proxy list, and `detectIp()` honours them.** `true` is the wrong shape for the common topology: an edge that _appends_ to `X-Forwarded-For` leaves whatever the client prepended as the leftmost entry, so "trust the leftmost hop" hands the client its own IP back. The config value is passed to Fastify untouched, and `detectIp()` now reads the resolved client off `request.ip` instead of re-parsing the header — so both agree, and every Fastify shape works:

  | `http.trustProxy`                                                            | Client IP                                                                  |
  | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
  | `false` _(default)_                                                          | Socket peer address; forwarding headers ignored                            |
  | `true`                                                                       | Leftmost `X-Forwarded-For` entry (whole chain trusted)                     |
  | `2`                                                                          | Walks past the 2 rightmost hops — for an edge that appends                 |
  | `"10.0.0.0/8"`, `"loopback, 10.0.0.0/8"`, `["10.0.0.0/8", "192.168.0.0/16"]` | Walks left while each hop is a listed proxy, stops at the first that isn't |
  | `(address, hop) => boolean`                                                  | Your predicate                                                             |

  Prefer the narrowest shape your topology allows: with `true`, any client that can reach the process directly picks its own IP, and an `ipFilter` allowlist in front of it is decorative

  ⚠ **`X-Real-IP` is now honoured only under `trustProxy: true`.** It carries no chain, so there is nothing to check a hop count or proxy list against, and a trusted edge that forwards the client's own `X-Real-IP` verbatim would otherwise let any client escape the bound. Under a bounded `trustProxy` the value comes from the `X-Forwarded-For` chain instead — if your edge sets only `X-Real-IP`, have it set `X-Forwarded-For` as well

### Dependencies

- Bumped `@mongez/*` deps to their 2026-08-17 security release specs: `concat-route` ^1.2.0, `config` ^1.2.1, `dotenv` ^1.3.2, `events` ^2.2.7, `http` ^3.5.0, `localization` ^3.4.7, `reinforcements` ^4.0.1, `supportive-is` ^2.1.4
- ⚠ **`@mongez/reinforcements` 4.0.1 is a major bump: `Random` is now CSPRNG-backed (WebCrypto) and `Random.seed()` was removed** — seeded/reproducible `Random.string/nanoid/id/token/uuid` calls now throw. Audited `core`'s `Random.string(...)` call sites (`use-case.ts`, `http/request.ts`, `dev-server/files-watcher.ts`, `http/uploaded-file.ts`) and its test suite: none rely on seeding or reproducible output, so no code changes were required
- `@mongez/encryption` 2.0.1 (async `encrypt`/`decrypt`, throws on failure) does not apply to this package — `core` is not a consumer; `src/encryption/encrypt.ts` uses Node's built-in `crypto` module directly and is unaffected

## 4.14.0 - 2026-08-16

### ⚠ Upgrading from 4.13.0 — read this first

**Three behaviour changes and one documentation correction. All four touch the test lifecycle; none touch application runtime.**

⛔ **Every existing project must replace its `src/test-setup.ts`.** Three things are wrong with the file 4.13.0 generated:

```ts
/**
 * Test Setup
 * Runs before EACH test file — not once per worker.
 */
import { afterAll } from "vitest";
import { setupTest, teardownTest } from "@warlock.js/core/tests";

await setupTest(); // ← was setupTest({ connectors: true })
afterAll(teardownTest); // ← is new
```

1. **`{ connectors: true }` must become a bare `setupTest()`.** Under the new precedence it is an **explicit** value, so it now overrides your `src/config/tests.ts` where it previously deferred to it.
2. **`afterAll(teardownTest)` is new and is not optional** — without it nothing ever closes the framework your tests started.
3. **The `Per-Worker Test Setup` comment is false.** It always was.

**This is the migration step nobody can skip.** `warlock add test` emits the corrected file for new projects.

| What changes                                                                                 | How you'll see it                                                                                          | What to do                                                                                                                                              |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`setupTest({ connectors })` now beats `tests.connectors` config** — the precedence flipped | a test file that passes `connectors` explicitly starts a **different connector set** than it did in 4.13.0 | grep for `setupTest({` — a call passing `connectors` was previously **ignored** and is now honoured. **Including the one in your generated setup file** |
| **A second `setupTest` call with different options now REJECTS**                             | an error naming the active and the requested selection, where 4.13.0 silently did nothing                  | call `teardownTest()` first, or don't call `setupTest` again at all                                                                                     |
| **The generated setup file now registers `afterAll(teardownTest)`**                          | your test files tear the framework down when they finish, instead of leaving it running                    | **add it to your existing `src/test-setup.ts`** — see below                                                                                             |
| **Docs corrected: `setupTest` is called per TEST FILE, not per worker**                      | no runtime effect on its own — the _invocation_ always worked this way                                     | fix the comment in `src/test-setup.ts` as above                                                                                                         |

### Added

- **`teardownTest()` — the other half of the pair.** `setupTest` has shipped without a counterpart since it was introduced: there was no supported way to close the framework a test file brought up, and the only "reset" available was a module flag that proved nothing about whether ports, sockets, pools or timers had actually closed

  `teardownTest()` is idempotent when idle, shares one shutdown between concurrent callers, waits for an in-flight setup to settle before closing, and **always clears local state in a `finally`** so a failed shutdown cannot leave the lifecycle claiming to be ready

  ⚠ **A shutdown failure poisons the lifecycle rather than pretending to recover.** If the shutdown layer reports a rejection, later `setupTest` calls refuse until the Vitest worker is recycled or a retried teardown fully succeeds. **We cannot promise a clean restart after a reported close failure, so we don't.** ⚠ **What it cannot see:** `connectorsManager.shutdown()` catches and logs individual connector failures internally — those never reach this lifecycle and never poison it. Manager-wide error policy is a separate piece of work

### Changed

- **BREAKING — an explicit `setupTest({ connectors })` now wins over `tests.connectors` config.** The order was `config > parameter > true`; it is now **`explicit parameter > config > true`**

  4.13.0's changelog said this question was open, not settled: _"a per-call override is a contract decision for a later release."_ This is that decision. **Call-site intent should beat a project default** — a caller who names a connector set is being specific on purpose, and silently overruling them was the wrong behaviour

  **"Explicit" means a non-`undefined` value.** `setupTest()`, `setupTest({})` and `setupTest({ connectors: undefined })` **all fall through to config, then to `true`.** The `undefined` rule is deliberate: an optional variable that happens to be `undefined` must not silently erase project config

  ⚠ **The generated `src/test-setup.ts` now calls `setupTest()` with no argument**, where it previously passed `{ connectors: true }`. Under the new order, passing `true` explicitly would erase the `tests.connectors` layer for the entire project. **If you edit your setup file, leave the call bare**

  ⚠ **This is user-visible and it is why the change is marked BREAKING:** an application that sets `tests.connectors` _and_ passes `connectors` from any test file will start a different connector set after upgrading

- **BREAKING — a conflicting `setupTest` call rejects instead of being ignored.** While a setup is starting or ready, a call with _different_ effective options now rejects with an error naming both the active and the requested selection. The same options remain a no-op, and concurrent identical calls share one startup

  Through 4.13.0 this was a silent early-return on an `isSetupComplete` flag — so `setupTest({ connectors: false })` in a file whose `src/test-setup.ts` had already run **did nothing at all, reported nothing, and started every connector anyway.** Connector arrays are compared as **sets** after deduplication, so caller order never counts as a conflict

- **Lifecycle state is now scoped to the worker runtime instead of the module.** `isSetupComplete` was a module-level variable, and **Vitest rebuilds the setup module's registry between test files while the worker process or thread keeps running** — so the flag reset in exactly the situation where live DB connections, pools and timers survive

  Scope is per **process** under `pool: "forks"` and per **thread** under `pool: "threads"`; it deliberately does not cross thread workers, because `globalThis` is per realm and the resources are per worker too. **The guard's scope now matches the leak's scope in all four `pool` × `isolate` combinations**

### Fixed

- **A stranded setup no longer exhausts the heap.** A lifecycle left in the `starting` state sent `teardownTest`'s wait-then-re-enter path into unbounded recursion — **`FATAL ERROR: JavaScript heap out of memory` at 4 GB, killing the worker with 26 tests in that run never executed.** It was found while proving the state machine, not reported by a user, and it would have shipped

  The setup attempt is now bounded by **`tests.setupTimeout`, defaulting to `120000` ms**, and expiry **poisons** the lifecycle rather than returning it to `idle` — the attempt may have started connectors nobody can now account for. The message names the state, the bound and the remedy:

  ```
  setupTest() did not finish within 120000ms and is stuck in the "starting" state. The
  lifecycle is now poisoned: whatever that attempt had already started is not known to be
  closed, so later setupTest() calls refuse until the Vitest worker is recycled. If your
  cold start is legitimately slower than this, raise the bound with `tests.setupTimeout`
  in `src/config/tests.ts` — milliseconds, default 120000.
  ```

  **It bounds the setup attempt, not teardown separately** — `teardownTest()` awaits the same attempt and inherits the bound. **A second teardown-side deadline was tried and rejected during implementation**: it expired instead of the setup's, was swallowed on settle, re-entered and armed a third, and left the stuck setup unbounded after all — reproducing the exact recursion the guard exists to remove

  ⚠ **An invalid `tests.setupTimeout` throws, naming the value.** Zero, negative and non-numeric fail loudly instead of falling back to the default; a silent fallback hides a typo behind a working suite

  ⚠ **A stranded lifecycle must fail with a message, not a dead process** — a crash mid-file is indistinguishable from an infrastructure flake, which is the worst way for a framework to report its own bug

  ⚠ **Scope of the proof, stated because a green here is easy to over-read:** all nine guards were seen to fail under their own mutation, **but every spec injects its scheduler** — the default _value_ is tested while the production timer, and whether its `unref` releases the worker, is not. **No spec observes a real hang**; the stuck attempt is a mock gate, not a socket that never returns

### Documentation

- **Corrected: `setupTest` is CALLED once per TEST FILE, not once per worker.** Every version of the `test-service` and `test-http` skills, both generated LLM projections, the generator's comments and `setupTest`'s own JSDoc described a per-worker lifetime. **Vitest runs `setupFiles` before each test file and their exports are ignored** — measured across all four `pool` × `isolate` combinations, not inferred

  ⛔ **If your project was generated before 4.14.0, replace the whole file** — see the migration block above. It is not a comment-only change

  **The lifetime this release commits to is FILE-SCOPED:** the setup file bootstraps the framework and its `afterAll(teardownTest)` closes it, once per test file. **One owner, one pairing, correct under every pool, every isolation setting, and watch mode**

  ⚠ **This deliberately declines a faster option.** Holding lifecycle state in the worker runtime makes a worker-scoped lifetime _possible_ — bootstrap once, reuse across every file in that worker — and an earlier draft of this release simply left the framework running to get it. **We are not shipping that**, for two reasons neither of which is performance:

  1. **Under `pool: "threads"` we cannot honestly claim the runner cleans up.** Vitest tears the thread down while the process lives, and whether Node reclaims that thread's sockets and pools is **unmeasured** — so "the runner owns cleanup by termination" would be a promise we cannot observe being kept
  2. **In watch mode Vitest reuses workers between reruns**, so there is no recycle and therefore **no cleanup owner at all** between reruns. Declaring watch mode unsupported was the alternative, and a test framework whose lifecycle is undefined in the mode people use all day does not have a lifecycle

  **The cost is a framework bootstrap per test file — which is exactly what 4.13.0 already paid**, since its module-level flag died with the module registry between files. **Nothing gets slower; an unearned speed-up is simply not being claimed.** A worker-scoped lifetime remains open, and gets taken when the real per-file cost has been measured on a real application and the runner integration is chosen deliberately rather than inherited from whatever the wiring happened to do

## 4.13.0 - 2026-08-12

### ⚠ Upgrading from 4.12.0 — read this first

**Four breaking changes. Every one of them fails visibly, and every one is fixed by a single line or a single config key.** Three are security defaults that were wrong; the fourth is an import path.

| What breaks                                                                                      | How you'll see it                                                    | The fix                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`http.cors` now actually applies** — it never had any effect in any release through 4.12.0     | requests from origins you never allow-listed start being rejected    | check `http.cors` before upgrading; it now means what it says                                                                                                                                                      |
| **`http.bodyLimit` defaults to Fastify's 1 MB**, not 200 GB                                      | large uploads that used to be accepted answer `413`                  | set `http.bodyLimit` explicitly if you need more                                                                                                                                                                   |
| **`http.trustProxy` defaults to `false`**                                                        | `request.ip` becomes the socket address instead of `X-Forwarded-For` | set `http.trustProxy: true` **only if** you are genuinely behind a proxy that strips the header                                                                                                                    |
| **The package entry no longer re-exports the CLI, dev server, test helpers or Vite integration** | build fails with `has no exported member`                            | test helpers move to `@warlock.js/core/tests`, `lowerStage3Decorators` to `@warlock.js/core/vite` — **one line per import.** The CLI and dev-server internals are **not** public and have no replacement specifier |

**If your app configures none of the three HTTP keys, the first three changes make it strictly safer with no action from you.** The `trustProxy` default in particular meant per-IP rate limiting was bypassable by anyone sending their own `X-Forwarded-For`.

Details for each are in the entries below.

### Added

- **`build.singleBundle` — one file you can run with `node dist/app.js`.** The default build keeps dependencies as real `import` specifiers resolved from `node_modules`, which is right when you deploy the folder. Producing a single self-contained file previously meant knowing to set `packages: "bundle"` **and** `splitting: false`, and it still did not work

  It sets both as **defaults you can override** — an explicit `splitting: true` in your config still wins. Phase ordering is unaffected: it comes from the generated entry using dynamic `await import(...)`, which the bundler defers to the call site whether or not splitting is on. A comment in the builder claiming ordering "requires `splitting: true`" was wrong and has been corrected

  ⚠ Native `.node` addons cannot be inlined by any bundler and are still emitted alongside the file, so "single bundle" means one JavaScript file plus any native addons — the flag does not promise otherwise

  **Verified end to end on a real application**, not in isolation: the build emits exactly one file, the interop prelude is present, and the result boots and serves a request. This only became possible once dev-only tooling left the production module graph — see the entry below, which is what made `singleBundle` build a real application rather than only a synthetic one

- **`@warlock.js/core/tests` and `@warlock.js/core/vite` are real subpaths**, with their own build entries and `exports` keys — the first version in which those helpers are addressable at all. `/tests` carries the 13 documented test helpers; `/vite` carries `lowerStage3Decorators`

  **The test server's port channel — `publishTestServerPort`, `withdrawTestServerPort`, `TEST_SERVER_PORT_ENV_KEY` — is deliberately NOT part of that surface.** It is how `startHttpTestServer` hands the resolved port to the worker processes that later call `testGet`; it is plumbing, and nothing outside the framework needs it. **Decided before the subpath shipped rather than after, because removing an export once people depend on it is a breaking change**

### Fixed

- **`setupTest()` no longer crashes in a project that has no `src/config/tests.ts`.** `config.get("tests")` resolves an absent key to `null`, and the result was dereferenced — so the very path `warlock add test` generates threw `Cannot read properties of null (reading 'connectors')` before running a single test. **`setupTest()` with no arguments at all** threw one step earlier still, on a destructured parameter with no default

  **`connectors: false` now starts no connectors, as its type and the skill have always said.** The selection read `testConfig.connectors || connectors`, so a configured `false` was discarded, and every non-array value then took the "start all but http" branch — **`false` started everything except http, from config and from the caller alike.** It is now `??` with an explicit `false` check

  ⚠ **Config still beats the parameter:** if `tests.connectors` is set, `setupTest({ connectors })` cannot override it. That is the existing contract and this release does not change it — one line of `skills/test-service` claimed otherwise and has been corrected. **A per-call override is a contract decision for a later release**

- **The request helpers send falsy JSON bodies.** `testPost`, `testPut` and `testPatch` used `body ? JSON.stringify(body) : undefined`, so **`false`, `0`, `""` and `null` — all legal JSON documents — were sent as no body at all.** Only an omitted argument now means "no body"

  **Headers are accepted in every shape `RequestInit` allows.** They were merged by object spread, which is correct only for a plain record — a `Headers` instance or a `[name, value]` tuple list was silently turned into an object with numeric keys and the header was lost with no error. They are now normalised through `new Headers(...)`

  **`Content-Type: application/json` is set only when the helper serialized the body**, and never over a content type the caller set. It was previously forced onto every request, including `FormData` — replacing the multipart boundary the runtime generates and producing a request no server can parse

- **Shutdown survives a throwing log channel.** A connector whose `shutdown()` failed was reported through `log.error(...)` **from inside the catch block** — and `Logger.log()` hands each entry to `channel.log()` with no isolation, so a channel that throws synchronously (a misconfigured transport, an unserialisable payload) made that report reject. The rejection escaped `shutdown()` entirely, and the consequences went well past a missing log line: **`log.flush()` never ran, so every buffered entry from the whole run was lost; the remaining connectors were never torn down; and `process.exit(0)` — the line `gracefulShutdown` runs once `shutdown()` resolves — was never reached, leaving the process alive on the handles those connectors still held**

  ⚠ **This hardens the shutdown path, not the logger.** `Logger.log()` still aborts its fan-out on the first throwing channel, so the other channels never receive that entry, and an _asynchronously_ rejecting channel is not covered at all — `channel.log()` is never awaited. **Logger-wide isolation is a separate fix in a later release**

- **A test server that fails to start no longer leaves half of itself running.** `startHttpTestServer()` publishes the resolved port before the late connector phase and sets `isServerRunning` only on its last line, so a failure in between left **live early-phase connectors and a published port pointing at a server that never came up** — while `stopHttpTestServer()` in `globalTeardown` reported _"No server to stop"_ and walked away from them. Startup now unwinds what it started, always withdraws the port and resets its state. ⚠ **The error you get back is unchanged — it always was.** Startup had no `catch` at all, so the original failure already propagated correctly; what was missing was the cleanup, and the new `catch` exists only to run it. A failure _during_ that cleanup is reported and never substituted for the cause, which is the one propagation guarantee the wrapper had to be careful not to break

  **`stopHttpTestServer()` withdraws the port and resets state in a `finally`.** They previously ran after the `await`, so a shutdown that threw left the published port behind and the next run in the same process inherited it

- **`startHttpTestServer({ port: 0 })` is refused with an instruction instead of half-working.** `0` is the OS's "pick a free one" idiom, and the test server cannot honour it: the preflight would bind some unrelated ephemeral port and pass without proving anything, and nothing publishable exists afterwards — `HttpConnector.start()` records the port it **asked for**, not the one Fastify bound. Accepting it silently meant `getTestServerUrl()` resolved `0` through its own config fallback and **every worker request went to `http://host:0`**, where nothing listens. The error names the fix: pass an explicit port, or set `http.port`

- ⚠ **BREAKING — the package entry no longer re-exports the CLI, the dev server, the test helpers or the Vite integration.** Five `export *` lines are gone from `@warlock.js/core`'s root: `./cli`, `./dev-server/files-orchestrator`, `./dev-server/health-checker`, `./tests` and `./vite`

  **Why it had to change:** those five put dev-only tooling into the **static module graph of every application that imports the framework** — 39 files, reaching ESLint and, through it, ESLint's optional `jiti` import. It cost nothing while the builder kept `packages: "external"`, because esbuild never walked into the framework. **Anything that bundles walks it, and the build fails.** That is why `singleBundle` could not build a single real application

  ⚠ **Making those imports lazy does not help and should not be attempted.** esbuild resolves `import()` at build time; a dynamic import defers _evaluation_, not resolution. Measured: `await import("jiti")` in an otherwise empty file still fails with `Could not resolve "jiti"`. **Only unreachability from the entry removes a module from the graph**

  **The two public halves are now reachable from a subpath — and in 4.12.0 and earlier they were reachable from nowhere at all.** `./tests` and `./vite` are **real build entries with their own emitted files and `exports` entries**, not reachable from the root barrel, which is the entire point:

  ```ts
  // before                                        // after
  import { setupTest } from "@warlock.js/core";
  import { setupTest } from "@warlock.js/core/tests";
  import { startHttpTestServer } from "@warlock.js/core";
  import { startHttpTestServer } from "@warlock.js/core/tests";
  import { lowerStage3Decorators } from "@warlock.js/core";
  import { lowerStage3Decorators } from "@warlock.js/core/vite";
  ```

  **The CLI and dev-server internals are different — they were never a public API and have no replacement specifier.** If you were importing from those, you were reaching into framework internals; open an issue describing what you needed.

  ⚠ **If you were importing these symbols in 4.12.0, they were already not in the published package.** `esm/tests/` and `esm/vite/` did not exist in the 4.12.0 artifact, and none of those symbols appear in `esm/index.d.mts` — **the root barrel re-exported source the build never emitted.** So this is the release that makes them installable, not the one that removed them.

  `Path` is unaffected — it moved to a genuine utility module and remains exported

  **Removing the five lines was necessary but not sufficient.** Three production modules — `connectors/http-connector`, `connectors/connectors-manager` and `warlock-config/warlock-config.manager` — imported the dev server's console formatter directly. In `http-connector` the dev-console call was simply **deleted**: the same error was already routed through `log.fatal` on the following line. `connectors-manager` now logs a connector's shutdown failure through `@warlock.js/logger`, **awaited and then flushed** — `process.exit(0)` follows immediately, so an un-awaited log is a log that never happens. `warlock-config.manager`'s _"`warlock.config.ts` is missing"_ warning writes **straight to the console instead**: it runs during CLI bootstrap, before the logger has a single channel configured, so routing it through the logger would drop it in every application

  `tests/unit/meta/production-entry-graph.test.ts` enforces this from now on. It keys on **our own directory names** rather than a denylist of third-party packages, because a denylist rots the moment a dependency changes its imports and can only catch names someone thought of

- ⚠ **BREAKING — the CORS allow-list in `http.cors` now actually applies.** The framework's defaults were spread **after** your configuration, so `{ origin: "*", methods: "*" }` overwrote whatever you set. **`http.cors` has never had any effect**, in any release up to 4.12.0 — an app that configured an allow-list still answered every origin. Your configuration now wins

  **This is breaking in the direction you want, but it is breaking:** an app that has been relying on the accidental `origin: "*"` while believing it was restricted will now restrict. Check your `http.cors` before upgrading

  Worth knowing why the old behaviour was also broken for the legitimate case: `Access-Control-Allow-Origin: *` together with `Access-Control-Allow-Credentials: true` is a pair **browsers reject**, so a cross-origin `fetch(…, { credentials: "include" })` failed outright. The default was simultaneously too open for unauthenticated reads and unusable for authenticated ones

- ⚠ **BREAKING — `http.bodyLimit` no longer defaults to 200 GB.** An app that configures nothing now gets **Fastify's own 1 MB limit**. The previous default did not merely allow large bodies, it **replaced a protection Fastify provides**: an unauthenticated endpoint accepted a 5 MB body and ran application logic on it where bare Fastify would have answered `413`

  **If you accept uploads, set `http.bodyLimit` before upgrading** — otherwise those requests start failing with `413`. The failure is immediate and one config key fixes it

  The old comment recommended `middleware.maxBodySize()` for per-route caps. **That middleware cannot do this job** and its documentation has been corrected: framework middleware runs inside the route handler, after `@fastify/multipart` has already parsed the body, so it can report `Content-Length` but cannot refuse the read. For a real per-route cap use `serverOptions.bodyLimit`, which Fastify enforces while reading

- ⚠ **BREAKING — `http.trustProxy` now defaults to `false`.** `request.ip` was derived from the client-supplied `X-Forwarded-For` header by default, and `@fastify/rate-limit` keys its buckets on `request.ip` — so **a client sending a different `X-Forwarded-For` on each request got a fresh rate-limit bucket every time.** Any deployment not behind a proxy that strips the header had bypassable rate limiting, and the same applied to per-IP lockouts and audit logs

  **If your app is behind a proxy, set `http.trustProxy = true`.** Until you do, `request.ip` reports the proxy's address rather than the client's — a visible, diagnosable change, unlike the previous default, which could not be detected from inside the application

- **Per-route `serverOptions` are no longer discarded by the dev server.** `scanDevServer` registers wildcard routes and dispatches per request, so it had no per-route registration slot and dropped `serverOptions` entirely. A route declaring `serverOptions.onRequest` — the documented way to run **before body parsing** — worked in production and **silently never ran in dev**, which is the only mode most teams run. `route.rateLimit` was dropped the same way, since it rides in the same options object

  Matching now happens in Fastify's own `onRequest` phase and the matched route's hooks run there, so `onRequest`, `preValidation` and `preHandler` are forwarded with their pre-parse ordering intact

  ⚠ **Two options still cannot be forwarded in dev, and `serverOptions`' documentation now says so rather than implying otherwise:** `bodyLimit`, because Fastify reads it at registration time and no hook can bound a body already being parsed; and `preParsing`, because it must return the payload stream. For a pre-parse guarantee that holds in both modes, register a server-level hook via `router.beforeScanning` — it must be idempotent per request, since a connector restart builds a new server and runs the callback again

- **The dev server no longer rebuilds its entire route registry on every request.** A comment claimed the registry was initialised "once" and pointed at a `rebuildRouteRegistry` function that **does not exist**; the code sat inside the per-request handler, re-registering every route on every hit — and `router.any()` routes expand into seven registrations each. It is now built once and rebuilt when the route table changes

- **The dev dispatcher logs through the framework logger instead of `console.log(error)`,** with the request method and url attached

- **A bundled production build no longer succeeds and then dies at startup.** Setting `packages: "bundle"` produced a clean build whose process failed immediately with `Error: Dynamic require of "node:assert" is not supported`. Warlock's output is an ES module; bundled CommonJS dependencies call `require(...)` and read `__dirname` to locate their own assets, and neither exists in an ES module, so the bundler substituted a stub that throws. The only fix available to an application author was to hand-write an esbuild `banner` recreating `require` via `createRequire(import.meta.url)` — esbuild internals no app should need to know

  The interop prelude is now injected automatically for **any** ESM build (`build.esmShim`, default `true`), not only under `singleBundle` — so a hand-written `packages: "bundle"` works too. It defines `__filename` and `__dirname` as well as `require`: a dependency resolving an asset path with a missing `__dirname` gets `undefined` and fails later, further from the cause

  **An existing hand-written `banner` is preserved.** esbuild's `banner` is an object and every merge on the way to it replaces rather than merges, so previously whichever was applied second silently deleted the other. The shim is prepended to your banner instead

## 4.12.0

### Added

- **`warlock migrate --pending` — what will run next, in the order it will run.** `migrate` could report what had already run (`--list`) and what files existed on disk (`--all`), but not the one thing an operator asks before a schema change against a live database. The pending set was already computed on every migrate run; it simply had no read-only exit

  The gap forced a workaround that is **unsound in the dangerous direction**. `--all` globs `src/app` only, so it cannot see migrations a _package_ registers through `database.migrations` — `@warlock.js/auth` alone contributes two. `--list` reads the migrations table, which does contain them. Differencing the two counts subtracts populations that do not overlap, and it under-counts pending by roughly the number of package migrations installed — reporting "nothing else is pending" when something is

  **`migrate --list` now prints both sections**, executed and pending, so the question can be answered without knowing a second flag exists. The executed section prints **first and unconditionally**: it is a table read that cannot fail because of a broken file on disk, and `--list` is the command reached for while something is already wrong. `--list` always exits `0` — it is a report

  **`--pending` is the gate**, and its exit code is its entire API: **`0`** computed and nothing pending, **`1`** computed and N pending, **`2`** could not be computed. Two codes would fold "three migrations are waiting" into "I could not work out what is waiting", and those demand opposite responses — the first is _run them_, the second is _stop_. `migrate --pending && deploy` behaves correctly under all three

  **A failure to read the migrations never reports `0`.** Computing pending requires loading project code, and a single migration file missing its default export throws. That degrades to an explicit `Pending: unavailable — <reason>` line with the executed listing intact above it, and `--pending` exits `2`. An empty pending set means _nothing is pending_, and nothing else

  `--all` deliberately does **not** gain a migration name beside each path. The only identifier available without loading is the one derived from the filename, and that derivation is a _fallback_ used when a migration does not set `migrationName` — so any migration that names itself (`auth`'s do) would be listed under a name that does not exist. A wrong identifier in a listing whose purpose is cross-referencing is worse than no identifier, and `--list`'s two sections answer the comparison directly

  Proven against a real Postgres: an executed package migration and a pending local one land in the correct sections, a fully-migrated database reports an empty pending list rather than an absent one, and the reporter's `files − executed` arithmetic is pinned as a test that fails if it is ever reintroduced

### Changed

- `migrate`'s preload block no longer declares `env: true`. The flag has done nothing since env began loading for every command that declares a preload block; it was decoration, and the test suite now asserts its **absence** so it is not re-added by someone reading the still-deprecated type

- **The package now declares its own test runner and a `test` script.** `@warlock.js/core` shipped a maintained `vitest.config.ts` — aliasing eight sibling packages to their sources — with **no `devDependencies` key at all** and no way to invoke it. Its suite was reachable only by knowing to type `npx vitest`, which resolves whatever happens to exist in the tree rather than anything the manifest asked for. The runner is pinned to an **exact** version, not a range: it moved from 4.1.8 to 4.1.10 mid-development on an unrelated install, silently, and a suite whose runner can change underneath it proves less than it appears to

### Fixed

- **A build artifact that names an entry point it does not contain is now refused before it can be packed.** An interrupted build leaves a directory that looks finished — `package.json`, `README`, `CHANGELOG`, `bin/`, `skills/` — and holds no compiled code at all. Nineteen existed in this tree at once, and nothing in the release path noticed: the only related guard compares **modification times**, so a hollow directory with a freshly written manifest is _newer than source_ and passes, and it runs solely on the artifact-reuse path, which is not how the hollow directories were produced

  Each artifact is now verified immediately before `npm pack`, on the normal build path and the reuse path alike. **The manifest is the specification:** `main`, `module` and the typings field name the exact files the package promises to ship, so they are resolved against the artifact and must exist. Fields a manifest does not declare are skipped — `core` and `auth` point `main` at `esm/` while `cascade`, `ai` and `seal` point it at `cjs/`, and any check that assumed one build shape would have raised a false failure on packages that are entirely correct. A manifest declaring no entry point at all is also a failure: a published package nothing can import is not a package

- **The production acceptance gate no longer inherits the environment it is supposed to be testing.** `run-pnpm-acceptance.mjs` spawned every child with `env: { ...process.env }` and set no `NODE_ENV`. It exercised the production path only because the shell it was written in happened to carry `NODE_ENV=production`; on a clean checkout, a new contributor's machine, or CI, the same gate boots the app in **development** — and does not fail, it passes while testing something other than the thing it is named after. That is the worst outcome available to a gate, and it sat underneath the proof for 4.11.0's headline fix

  `NODE_ENV=production` is now set explicitly on every spawn, and — more importantly — **asserted from inside the running app**: `/acceptance` reports the environment it actually booted in, and the run fails if it is anything else. Setting a variable and never checking it arrived is how the original defect survived. The remaining `{ ...process.env }` is documented as a deliberate inheritance of `PATH` and the package-manager store paths, with everything the _verdict_ depends on set after it

  Consequence for the roadmap, recorded because the ordering matters: **CI wiring for this gate is now blocked on this fix, not parallel to it.** Wiring it up first would have produced a green from CI — which carries more weight than a local one — for a run that never touched the production path

- **`warlock migrate --rollback=false` no longer drops every table.** CLI options were parsed as raw strings and nothing ever coerced them: `--rollback=false` reached the action as the string `"false"`, `if (rollback)` saw a truthy value, and the run rolled back _everything_. The declared `type: "boolean"` on the option was decorative — used only to render help. The same shape existed on every boolean option, including `warlock drop.tables --force=false`, where it turned a confirmation prompt into an unattended drop

  Its twin was worse. A bare `--flag` swallowed the following token as its value, so `warlock migrate --rollback 2024_users.ts` produced `rollback: "2024_users.ts"` — the filename was never read as a path, and every table went down while the operator believed they had named one file. **A declared boolean now never consumes the next positional**: `--rollback 2024_users.ts` is `rollback: true` plus the positional `2024_users.ts`

  Coercion is **type-aware, driven by the command's own declared options**, not a blanket rule in the parser: `--flag` → `true`, `--flag=true|1|yes` → `true`, `--flag=false|0|no` → `false` (case-insensitive), and short aliases (`-r=false`) behave identically. A string-typed option whose value is genuinely the word `false` — `--name=false` — still arrives as the string `"false"`. Options a command does not declare are untouched

  **An unreadable value is an error, not a guess.** `--rollback=maybe` prints what was invalid and what is accepted, and exits 1. Guessing is what produced this defect; a flag that gates a destructive action must refuse input it cannot read rather than pick a side

  `parseCliArgs` now takes an optional schema and runs twice: once bare to discover the command name (behaviour unchanged — there is no command to consult yet), then again against the resolved command's options. Re-reading argv is what makes the swallowed positional recoverable; by the time the first pass returns, a swallowed argument is indistinguishable from a value

- **`warlock generate.module users --force=false` no longer overwrites your files.** The coercion above is opt-in by design — it applies only to options a command declares `type: "boolean"`, so a string option whose value is genuinely the word `false` survives. The generate family and `add` never carried that declaration, so the fix reached none of them and both faces of the defect stayed live on the commands most likely to be run against existing source

  `--force=false` arrived at every generator as the truthy string `"false"` and the overwrite guard (`if (exists && !force)`) let it through — a flag written to _prevent_ clobbering did the clobbering. Its twin ate the target: `warlock generate.module --force users` parsed `users` as the value of `--force`, so the module name was lost entirely and the generator ran with no name

  Twenty-three option declarations are now typed: `--force, -f` and `--dry-run` on all eight `generate.*` commands, plus `--minimal, -m`, `--with-validation, -v`, `--with-resource, -rs`, and both `--timestamps [bool]` declarations, and `--list, -l` / `--no-install` on `add`. Options that carry real data are deliberately untouched and still take a value — `--table`, `--add`, `--drop`, `--rename` on the generators, `--package-manager` on `add`, and `seed --drop="Seed Name"`, whose value scopes which seeder is undone

  `add --no-install` no longer has to be passed last. That instruction was in its help text only because the bare flag used to swallow the feature that followed it; `warlock add --no-install auth` now records `auth` as the feature and skips the install, and the wording is gone

  The guard drives the real command objects through the manager's own resolution path (`tests/unit/cli/generate-flag-options.test.ts`) and asserts what the action is handed. Asserting the declaration object instead would pass against a fixture while the CLI stayed broken

- **`new Image(...)` no longer fails depending on how soon you call it.** The `Image` module fired `import("sharp")` at load time without awaiting it, and the constructor only checked whether that import had _failed_ — never whether it was still in flight. Constructing an image in the first tick after importing the package therefore ran with an undefined sharp function and died with `TypeError: sharpFn is not a function`; the exact same code passed if something had awaited a timer first. Anything that builds an image during boot — a startup thumbnail job, a module-level warm-up — hit it, and it presented as a mysterious "works locally, breaks in prod" timing bug rather than as a missing dependency

  Sharp is now resolved **synchronously on the first construction that needs it**, via `createRequire`, and the outcome is cached for the process. There is no longer a window in which the constructor can proceed without a real sharp function: it either has the module or throws. A missing sharp still throws the same install-hint error, at the same point (construction), with the same wording

  Resolution stays **lazy** — importing `@warlock.js/core` still does not load sharp's native binary, so apps that never touch images pay nothing — and constructing an `Image` from an existing sharp instance short-circuits before any module load

  The guard for this is a spawned fresh Node process that imports and constructs with nothing in between (`tests/unit/image/image-sharp-resolution.test.ts`). A same-process test cannot catch it: importing at collection time and constructing later _is_ the delay that hides the bug

- **A sharp that is installed but will not load no longer reports itself as "not installed".** The resolution above swallowed every failure into a single outcome, so the most common real-world sharp problem — the package present but its native binary built for another platform — arrived as `sharp is not installed.` plus instructions to run `npm install sharp`, which cannot fix it. sharp throws its own long, actionable error naming the runtime, the failing `.node` file and the exact install flags to use; that text was discarded and replaced with a different, wrong cause

  Only **genuine absence** now produces the install hint: a `MODULE_NOT_FOUND` whose message names the specifier `'sharp'` exactly. Matching on the code alone is not sufficient — a dependency missing _inside_ sharp raises the very same code (`Cannot find module 'color'`), and would have been reported as sharp itself being absent. Any other failure surfaces sharp's own message, inlined as `Failed to load "sharp": …` **and** chained as `cause`, so a terminal that never prints `cause` still shows the text that helps. The absent-sharp path is unchanged, wording included

  **The failure reason is cached, not just the fact of failure.** The resolution attempt runs once per process; a second `new Image(...)` skips the load entirely, so caching only "there is no sharp function" would have re-told the same lie one call later. The guard therefore constructs **twice** in each spawned process and asserts the second error matches the first (`tests/unit/image/image-sharp-load-failure.test.ts`) — a one-shot test passes even with that bug present

  The `MODULE_NOT_FOUND` shapes the guard feeds in are produced by asking Node for a module that genuinely is not installed, rather than hand-written, so the matcher is tested against Node's real message text

- **`renderReact()` no longer renders against modules that have not loaded yet.** The same defect as the two above, in a second module, found by looking for the pattern rather than by a bug report. `react/index.ts` fired `import("react")` and `import("react-dom/server")` at load time without awaiting either, and tracked them with a three-state flag that the guard only tested for one state: `if (moduleExists === false)`. While the imports were in flight the flag was `null`, which is not `false`, so the guard passed and the synchronous `renderReact` read `createElement` off `undefined`. With two sequential dynamic imports the window is wider than the image module's, and it is open during exactly the work a server does at boot — rendering a page or an email template from a module-level warm-up

  The window swallowed the diagnostics as well as the render. A genuinely missing react did **not** produce the install hint during that window: it produced `TypeError: Cannot read properties of undefined (reading 'createElement')`, because the flag was still `null` rather than `false`. The install instructions only appeared for callers late enough to have missed the race — the callers who least needed telling

  Both modules are now resolved **synchronously on the first `renderReact()` that needs them**, via `createRequire`, with the outcome cached for the process. Resolution stays **lazy**: importing `@warlock.js/core` still does not pull react into apps that never render. A genuinely absent react throws the same `react is not installed.` message with the same instructions, unchanged

- **A broken `react-dom/server` no longer reports itself as `react is not installed`.** The two packages were loaded in one `try` and collapsed into one flag, so any failure of either was attributed to react. The specifiers are now resolved and reported **separately**, and the message names the one that actually failed — `Failed to load "react-dom/server": …` — because sending an operator to reinstall react when react is fine costs them the debugging session. Absence is distinguished from breakage the same way as for sharp: `MODULE_NOT_FOUND` **and** a message naming the specifier exactly, quoted, which is also what stops `'react-dom'` from satisfying a check for `'react'`. Everything else surfaces the original error, inlined and chained as `cause`. A `react-dom` whose `./server` subpath is missing from `exports` raises `ERR_PACKAGE_PATH_NOT_EXPORTED`, so it correctly reports as an incompatible install rather than an absent one

  As with sharp, the failure **reason** is cached rather than only the fact of failure, so the second call cannot fall through to the "not installed" branch and re-tell a lie the first call got right

  The guard is a spawned fresh Node process (`tests/unit/react/react-module-resolution.test.ts`); a same-process test cannot catch this, which is why the pre-existing suite was green against it. Against the live bug all five cases failed, and — the detail that shows how much the race hid — all five failed with the _same_ `Cannot read properties of undefined` symptom, including the case that only asserts the install message. The present-but-broken states are staged by copying the module source next to a fixture `node_modules`, since resolution anchors to the importing file; the real workspace is not mutated

## 4.11.0

### Added

- `startHttpTestServer({ port })` — run an integration suite on an explicit port, honoured over `HTTP_PORT` in `.env`, which the internal bootstrap re-reads and no caller could previously override
- the test server preflights its port and fails with "stop the dev server" naming the port, instead of a raw `EADDRINUSE` from inside Fastify
- `Application.setServedPort()` and a `port` field on the readiness signal, so a supervisor learns the bound http port from the app rather than re-deriving it from config it may not be able to read
- `setConfig(name, value)` — the write side of the config store, exported separately from the read-only `config` accessor so registering configuration stays a deliberate boot-time act

### Changed

- `@mongez/dotenv` is now required at `^1.3.1` (was `^1.2.4`). Under the old range a fresh install resolved to 1.3.x while an existing lockfile could stay on 1.2.x, so we could not say which behaviour a given consumer actually had. 1.3.x only changes cases that were previously wrong: `env()` now consults `process.env` instead of returning a default for a key the environment defines, `${VAR}` interpolation throws naming the key instead of baking the string `"undefined"` into a value, and numeric coercion no longer corrupts values like `0123456789` or IDs beyond 2^53. Precedence between `.env` files and injected variables is unchanged

  Core keeps its own guard for a missing `.env` regardless of which version resolves — an application can pin its own transitive dependencies, so the installed version is never something core can assume

### Deprecated

- the `env` preloader flag on a CLI command is no longer read — env is loaded for every command that declares a preload block. Setting it is harmless and does nothing; remove it. Dropped at 5.0

### Fixed

- **A production bundle no longer imports a package your app does not declare.** `warlock build`'s generated config loader emitted `import config from "@mongez/config"` — one of _core's_ dependencies, never the app's. npm and yarn hoist flat so it resolved by accident; under pnpm's strict layout the shipped bundle died at boot with `ERR_MODULE_NOT_FOUND` for a package the app had no reason to install. The generator now emits `setConfig` from `@warlock.js/core`, which the app does declare, and Node resolves `@mongez/config` from core's own install — correct under pnpm, and portable, unlike baking absolute paths into an artifact meant to be copied between machines

  **The rule is now enforced, not just followed.** `warlock build` fails if any specifier written into generated code is missing from the app's `dependencies`, listing every violation at once. Rewriting the one bad import fixes today's bundle; the check is what stops the next change to the generator from reintroducing it invisibly — under npm and yarn the mistake never surfaces

  Two scaffolding sites had the same defect and are fixed with it: `warlock generate.module` emitted `groupedTranslations` from `@mongez/localization`, and the communicators config stub emitted `env` from `@mongez/dotenv`. Both now come from `@warlock.js/core`, which already re-exports them

- **`env()` inside `warlock.config.ts` no longer always returns its default.** The config module was evaluated _before_ any `.env` file was read, so a project following the documented `build: { outdir: env("BUILD_OUT", "dist") }` recipe silently got `dist` no matter what the environment said — under every command, `dev` included, and under `build` and `start` env was never loaded at all. Env files are now loaded before `warlock.config.ts` is evaluated, for every command

  Loading is guarded: a project with no `.env` is legitimate and must not start failing `warlock build` now that env loads everywhere. `NODE_ENV` remains authoritative for which file is chosen — no command forces the environment, so a deliberate `NODE_ENV=staging` build still reads `.env.staging`. With `NODE_ENV` unset, plain `.env` is read

- **An application without `src/config/storage.ts` can boot again.** The storage connector starts unconditionally, on the documented grounds that `storage.init()` falls back to a built-in `local` driver so file storage works out of the box. That fallback was never implemented: `init()` resolved the default driver _name_ and then found nothing registered under it, so any app without a storage config died at boot with `Storage driver "local" is not configured`. A built-in `local` driver rooted at `uploadsPath()` is now registered before configured drivers — so an app defining its own `local` still overrides it, and naming a driver that genuinely does not exist still fails loudly

  Only scaffolded apps hid this, because `create-warlock` always ships a storage config

- `startHttpTestServer` no longer breaks a suite that configures `http.port: 0`. `0` is the OS's "pick a free port for me" idiom, but the guard only checked `typeof port !== "number"`, so `0` fell through: the preflight bound an unrelated ephemeral port and passed without proving anything, and `0` was then published as the bound port, pointing every request in the suite at `http://host:0`. An explicit `0` now takes the same path as no configured port — no preflight, nothing published, Fastify picks the port

- **`warlock start` no longer claims success before the app has booted.** The startup banner printed in `preAction` — before the child process was even spawned — and the failure that followed went only to stderr. Any CI gate or process supervisor that watches stdout for the banner read a 🔴 boot failure as a healthy start, which is how a production app that never booted was recorded as running. The banner now prints only when the application reports a completed boot, and a child that dies before reporting is a failed start: the message goes to **both** stdout and stderr, and the exit code is forced non-zero even when the process itself exited `0`

  Readiness is signalled, never assumed. `Application.markBooted()` sends a versioned `warlock:ready` message — `{ type, version, pid, at, environment, runtimeStrategy, bootDurationMs?, port? }` — over the IPC channel `warlock start` opens, and closes that channel immediately so an open handle can't keep a wedged process looking alive. The signal is gated on a `WARLOCK_BOOT_SIGNAL` handshake the CLI sets on the child it spawns, so an app running under pm2 or any other supervisor never writes into a channel it does not own

  A bundle built by an older Warlock has no readiness signal. It still starts normally and draws a note on **stderr only** telling you to re-run `warlock build` — an absent signal is never an error, never fails a run, and never kills a slow boot

  **Upgrading:** re-run `warlock build` so the bundle can report readiness; until you do, `warlock start` runs your app but prints no started banner. Anything parsing `warlock start` output should note that progress lines now go to stderr — stdout carries the started banner and start failures, nothing else

## 4.10.0

### Changed

- **`response.cookie` is now secure by default** — `httpOnly: true`, `sameSite: "lax"`, and `secure: true` outside development are applied unless overridden. Previously nothing set them: a cookie was readable by any injected script, sent in cleartext, and attached to cross-site requests unless the developer knew to pass three flags on every call. Nothing failed when they were missing, so the app worked and was simply insecure. Precedence is framework defaults → `http.cookies.options` → the per-call argument, so opting out stays possible and explicit. `secure` is relaxed only in development, because browsers drop a `Secure` cookie over plain http

  **Upgrading:** a cookie your client-side JavaScript reads now needs `{ httpOnly: false }` stated explicitly. Anywhere you wrote `secure: Application.isProduction` by hand can be deleted — the default already tracks the environment, and the hand-written form wrongly disables `secure` in test and staging

## 4.9.2

### Fixed

- the dev server's generated `.warlock/loader-hook.mjs` no longer ships bare `esbuild` / `get-tsconfig` imports. That file is written into the **consuming app's** directory, so a bare specifier resolves from the app — but both packages are core's own dependencies. npm and yarn hoist flat so it worked by accident; under pnpm's strict layout the dev server died with `ERR_MODULE_NOT_FOUND` for a package the app never imported. Each npm specifier is now rewritten at generation time to an absolute path resolved from core's own install, so no consumer has to declare a phantom dependency

## 4.9.0 - 2026-08-06

### Added

- `warlock dev` keyboard shortcuts — `r` restart, `c` clear, `q` quit, `h` help — armed once the server is ready and listed by `h`. TTY-gated, and `Ctrl+C` keeps working while raw mode is held
- press `u` on the `warlock dev` update notice to update every `@warlock.js/*` dependency, install, and restart the server in place — no Ctrl+C round-trip. Falls back to the printed `npx warlock update` command when the terminal can't deliver keypresses (CI, piped stdin, supervisors)
- `warlock dev` now runs as a supervised pair — a thin parent that owns the terminal and a disposable worker — so restarting replaces the worker instead of stacking a process per restart, and the supervisor never loads config or connectors
- `warlock dev` restarts automatically when `warlock.config.ts` or any `.env*` changes, since neither can be hot-reloaded; opt out with `devServer.restartOnConfigChange: false` for the previous warning
- Bun support in `warlock update` and `warlock add` — `bun.lock` / `bun.lockb` are detected and drive `bun install` / `bun add`
- `warlock dev` recovers from a crash: a worker that dies after running healthily for 5s is replaced automatically, while one that dies during boot is left alone so its error isn't buried under a reprint. Capped at 3 crashes per minute
- `warlock update --dry-run` reports what would change without touching anything, and `--check` does the same but exits `1` when a package is behind — a CI gate for staying current

### Changed

- the dev-server update check remembers npm's answer for 24h in `.warlock/update-check.json`, so a day of restarts costs one lookup instead of one per boot; failed lookups are never cached, and the entry is dropped once an update is applied

### Fixed

- `warlock start` spawns `process.execPath` instead of a bare `node`, which failed with `ENOENT` wherever `node` is not on `PATH` (systemd units, cron, slim containers) and could otherwise pick a different Node version than the one running the CLI
- `warlock add` no longer carries its own package-manager detection that silently produced an undefined install command when the project had no recognised lockfile — it shares the updater's detection
- `build.outDirectory` — the name the docs have used for several releases — is now actually read. Only `build.outdir` ever was, so a config written from the documentation was silently ignored and the bundle still went to `dist/`. Both names now work (`outdir` wins if you set both) and the docs lead with `outdir`
- `warlock update` no longer reports "All @warlock.js packages are already up to date" when it never reached the npm registry — an offline run now says so and changes nothing
- a failed package-manager install during `warlock update` no longer loses the rewritten `package.json`; the CLI still exits non-zero
- the dev server's update check now uses a 5s abort budget instead of 30s, so a hanging network can't leave a pending request behind a running server

## 4.8.1 - 2026-07-21

### Fixed

- `@warlock.js/ai`, `@warlock.js/access`, and `@warlock.js/notifications` declared as optional `peerDependencies` (matching the existing `@warlock.js/herald` pattern) so pkgist's bundler leaves them external instead of vendoring their source into core's own build — a vendored `@warlock.js/ai` copy was a disconnected module instance whose config listeners (e.g. `ai-panoptic`'s dashboard wiring) never received `ai.config(...)` calls routed through the real, separately-installed package

## 4.6.1

### Fixed

- a fatal `uncaughtException` at production boot (e.g. a config file that throws) is no longer swallowed into a silent `exit 0` — bootstrap now wires the crash handler to exit non-zero in production so `warlock start` surfaces the failure; the dev server still logs-and-continues for HMR

## 4.6.0

### Added

- release-hygiene tests: version↔changelog invariant + generator-stub import check
- `router.routeCount()` exposes the number of registered routes as a boot/readiness signal
- `health.addRoutesRegisteredCheck(getRouteCount)` registers a readiness check that reports not-ready when a booted HTTP app has zero routes
- seeders now receive a `{ track }` context — `track(model)`, `track(models[])`, and `track(table, id)` register created records (each call returns its argument so it can be chained inline); `recordsCreated` is auto-derived from the track count
- `seed_records` table (created via the new `SeedRecordsTableMigration`) records every tracked seed reference within the same transaction the seed runs in; only the last run's refs are kept per seeder
- `warlock seed --drop [name]` undoes a seed: deletes its tracked records in reverse run/insertion order inside a transaction, then resets the matching seeds-log rows so `once: true` seeds re-run; scope to one seeder with `--drop=<name>`
- `Seeder.dependsOn` is now resolved — seeders are topologically sorted so dependencies run before dependents, layered over the numeric `order` tie-break; throws `UnknownSeederDependencyError` for a missing dependency and `SeederDependencyCycleError` for a cycle
- seeders receive an injectable clock and a meaningful batch size — `run({ track, now, batchSize })`; `now()` (default `() => new Date()`) drives both seed data and the seeds-log timestamps so historical/back-fill runs are deterministic, and `batchSize` surfaces the seeder's own `batchSize` for `Model.createMany(rows, { batchSize })`
- repository-level aggregation — `aggregate()`, `sum()`, `avg()`, `min()`, `max()`, and `groupBy()` on `RepositoryManager`, each reusing `filterBy` (and its operator-injection guard), `where`, and scopes before the aggregate, exactly like `count()`
- `warlock doctor` — a read-only diagnostics command that runs routes / config / connectors / optional-peers / health / release-hygiene checks and prints a pass/warn/fail report (exits non-zero on any failure, never opens a DB/cache/socket connection)
- `warlock routes` — a read-only command that lists the registered HTTP routes as a verb-colored table (method / path / name / action / middleware-count / source); filter with `--method` / `--path` / `--name`, or emit the normalized rows as JSON with `--json`. Boots app code to register routes but starts no connectors

### Changed

- `Seeder.run` now receives a `SeedContext` (`run(ctx)`) — backward compatible, an existing zero-arg `run()` keeps working unchanged

### Fixed

- route-module load/registration failures are no longer swallowed: a route file that throws on import or registration now surfaces loudly instead of silently 404'ing the whole surface
- `ModuleLoader.loadModule` rethrows after logging (wrapped in a new `ModuleLoadError` carrying the failing file + cause), so a broken module aborts boot and is caught loudly by the HMR batch-reload handler in dev
- `ModuleLoader.loadAll` aggregates per-file failures and throws an `AggregateError` at the end, so one broken module no longer hides the others
- `router.withSourceFile` rethrows the callback error after logging instead of consuming it with a bare `console.log` (the `try/finally` source-file stack cleanup is preserved)

## 4.5.0

### Changed

- dev-server update notice now fires immediately on `warlock dev` — the check is spawned in parallel with server startup instead of awaiting it, so the notice surfaces as soon as npm responds
- raised the update check's npm registry timeout from 2.5s to 30s, so a slow connection no longer drops the notice
- repository lifecycle hooks (`onCreating` / `onCreate` / `onUpdating` / `onSaving` / `onDeleting` / …) now run on `create` / `update` / `delete` — they were defined but never invoked
- `repository.list()` / `all()` now honor the `sortBy`, `sortDirection`, and `purgeCache` options — previously accepted but silently ignored

### Removed

- presigned-upload `maxSize` option — a presigned PUT URL cannot enforce a size cap, so the option was a false guarantee

### Fixed

- `response.sendFile({ filename })` and `response.download()` no longer 500 on non-ASCII file names — the `Content-Disposition` header is now RFC 6266-encoded (a sanitized ASCII `filename` fallback plus an RFC 5987 `filename*=UTF-8''…`), so an Arabic / emoji / UTF-8 download name streams correctly instead of throwing Node's `ERR_INVALID_CHAR`
- local storage paths are contained to their disk root — `../` traversal segments and absolute paths can no longer escape the configured directory
- `storage.putFromUrl` adds SSRF guards — private / loopback / link-local hosts are rejected and the fetched body is size-capped
- S3 / R2 / DigitalOcean Spaces `url()` no longer produces a malformed double-host URL when `urlPrefix` is set
- cloud `deleteDirectory` paginates via the list continuation cursor instead of re-listing the first page
- local-storage metadata cache is invalidated on write / delete — it was serving a stale size / modified-time
- the cloud driver no longer reports a misleading "SDK not installed" error when the AWS SDK is in fact present (driver load race)
- repository `countCached` / `countActiveCached` now cache and return correctly — a `null` cache miss was being returned as the count
- repository `firstCached` / `lastCached` no longer fetch and cache the entire table to return a single row
- repository boolean filters no longer coerce `false` / `0` to `true`
- repository cache keys are now order-independent (stable key serialization)
- router groups restore prefix / name / middleware state via `try/finally` even when the group callback throws
- `router.any()` / `all` routes now match every HTTP verb under the dev server — they previously matched only GET and POST, diverging from production
- the HTTP concurrency limiter releases its slot on every response path (`noContent`, redirect, file, buffer) — a throwing or non-`send` handler no longer leaks a permit and permanently 429s the route
- the cached-response middleware replays a hit through `response.replay()` instead of re-sending an already-sent reply, preserving status and content-type
- `onSent` cache writes in the idempotency and cache middleware are error-handled — a cache-backend failure no longer surfaces as an unhandled rejection
- `X-Forwarded-For` is parsed to its first hop, so IP-filter / rate-limit / idempotency scoping cannot be spoofed with extra header hops
- the `maintenance` middleware allowlist matches request paths that carry a query string
- use-cases run their `after` middleware and broadcast for a `void` handler, and a failed history write no longer fails an otherwise-successful call
- the use-case retry counter reports the correct count on total failure
- the socket connector no longer double-closes the shared HTTP server during graceful shutdown
- the cache connector disconnects its drivers on shutdown — an open Redis connection was left dangling
- generator stubs import `v` / `Infer` from `@warlock.js/seal` (core never re-exported them), so generated models compile and run
- `warlock dev` hot-reloads when a file is emptied or saved with no trailing newline — a stale no-op-change check was silently dropping those saves before they reached HMR

## 4.4.0 - 2026-06-21

### Added

- `Application.onceBooted(cb)` — run a callback once the app is fully booted (fires immediately if already booted)
- `Application.whenBooted()` — promise that resolves with the boot context when the app is fully booted
- `Application.isBooted` — whether the app has finished booting
- `Application.onShutdown(cb)` — run teardown once on shutdown, before connectors stop (mirror of `onceBooted`)
- `Application.isShuttingDown` — whether shutdown has begun
- built-in `/health` (liveness) and `/ready` (readiness) endpoints with a `health` check registry (`health.addCheck`)
- graceful HTTP shutdown — drains in-flight requests on shutdown, bounded by `http.gracefulShutdown.timeout`
- `http.health.*` config to toggle or rename the health endpoints

### Fixed

- connector shutdown no longer reverses the connector list in place (could corrupt order on a repeated shutdown)

## 4.3.0 - 2026-06-21

### Added

- `warlock update` — update every `@warlock.js/*` package in package.json to its latest version (operator preserved), then run the detected package manager's install
- dev-server update notice — `warlock dev` checks npm on start and prints a one-line notice when a newer `@warlock.js/core` is published
- `devServer.checkForUpdates` config flag (default `true`) to toggle the dev-server update notice
- `fetchLatestVersion()` and `isNewerVersion()` registry/version utilities

### Fixed

- `warlock dev --skip-typings` and `--skip-health` long-form flags now work (were silently ignored)

## 4.2.11

### Added

- `lowerStage3Decorators()` — Vite/Vitest plugin that lowers TC39 Stage-3 decorators with esbuild before oxc / the SSR rewrite mangles them; drop it first in `plugins` so model-decorated files load under Vitest 4 / Vite 8.
- `warlock add notifications` — installs `@warlock.js/notifications` (+ the `mail` feature), ejects `config/notifications.ts`, and scaffolds the app-owned `Notification` model + migration (idempotent).
- Notifications connector — a built-in, config-gated connector that lazy-imports `@warlock.js/notifications`, so core keeps no hard dependency on it.

### Changed

- `warlock add test` now scaffolds a `vite.config.ts` that includes `lowerStage3Decorators()`, so a fresh project can test decorated models out of the box.
- `warlock add test` `test` / `test:coverage` scripts now run one-shot (`vitest run`) instead of watch mode — CI-safe by default.
- Bumped `@mongez/reinforcements` to 3.3.0

### Fixed

- `startHttpTestServer` now starts early-phase connectors (database, cache, logger, …) before app modules, then late-phase (http, socket) after — mirroring dev/prod boot order; fixes a `MissingDataSourceError` under the Vitest integration harness.

## 4.2.5

### Added

- `warlock add notifications` now scaffolds the in-app read/dismiss HTTP surface — `routes.ts` + a `notifications.controller.ts` (list / unread-count / mark-read / mark-all-read / clear / delete), gated by `authMiddleware` and recipient-scoped via `inApp`. Pulls `@warlock.js/auth`.

## 4.2.4

### Fixed

- Fix the worker-loader path in the build entry points — a wrong path in 4.2.3 left the worker entry broken (and blocked the 4.2.3 publish for some packages).

## 4.2.3

### Fixed

- Add the worker scripts as build entry points so they ship in the published package.

## 4.2.2

### Fixed

- Add `cli/start` to the build entry points so the `warlock` CLI entry ships in the published package.

## 4.2.1

### Fixed

- Ship the `bin` folder so the `warlock` CLI works from the published package — it was omitted from the 4.2.0 build.

## 4.2.0

### Changed

- `herald-connector` and `http-connector` now log a failed boot-time connection at `log.fatal` (was `log.error`) — an unrecoverable broker connection or HTTP port-bind failure makes "page on fatal only" alerting clean; the HTTP connector flushes logs before `process.exit(1)`. Disconnect / shutdown failures stay at `error`.

## 4.1.15

- Baseline — per-package changelog tracking starts at this version.
