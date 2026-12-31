# Completed tasks

Newest first. Each entry records the release that shipped it and how it was verified.

## 5.79.2 (2026-12-31)

Shipped [v5.79.2](https://github.com/warlockjs/framework/tree/v5.79.2), published from `37269d3fe` (publish run 52985360637).
Source for T-385..T-390: owner, 2026-12-31, https://claude.ai/artifact/Ag3fU7zpT786MDZJGzFrhU. Verified: each fix has specs; CI, Windows,
runtimes, docs and create-warlock workflows and the release gate green; all 34 packages on npm. Not run: a live `warlock dev` reload and a
full CLI `warlock build` (the real `ProductionBuilder` ran on a fixture app). The gate also required `glob` 15 (two advisories).
The entries below are as they were filed; all six shipped in 5.79.2.

### T-385 [bug] `warlock build` loses tsconfig `jsx` for files imported through a wildcard path alias

- What and why: with `"jsx": "react-jsx"`, a `.tsx` imported as `app/...` is compiled to `React.createElement` with no
  `React` in scope, so the first production render throws. Dev is reported fine.
- Evidence: `tsconfigPathAliases` returns the path from `onResolve` (`packages/core/src/production/tsconfig-path-aliases.ts`);
  the builder passes no `jsx` default (`packages/core/src/production/production-builder.ts`, `bundle()`). Reproduced with the plugin
  and esbuild 0.28.2: alias import gives `React.createElement`, relative import gives `jsx-runtime`, `jsx: "automatic"` fixes both.
  A full `warlock build` was not run.
- Fix: read `jsx`, `jsxImportSource`, `jsxFactory`, `jsxFragmentFactory` from the app's tsconfig and pass them as defaults
  below contributor and user options. Workaround: `build: { jsx: "automatic" }`.
- Acceptance: a spec builds an alias-imported `.tsx` with the automatic runtime; a user `build.jsx` still wins.

### T-386 [bug] Hot reload registers every scheduler job again

- What and why: `addJob` / `addJobs` / `newJob` push without checking the name (`packages/scheduler/src/scheduler.ts`), and a
  `main.ts` reload runs only cleanups the file exported (`packages/core/src/dev-server/module-loader.ts`, `reloadModule`), so jobs pile up.
- Evidence: five `newJob("demo")` calls give `jobCount` 5. By reading only: the starter's `src/app/auth/main.ts` has this
  pattern, and its `scheduler.start()` throws "already running" when that file is re-run against the same scheduler.
- Fix: dispose a file's jobs before it re-runs in dev (decide what two same-name jobs mean outside a reload), and make the starter reload-safe.
- Acceptance: a reload spec keeps `jobCount` constant and runs the new callback; the starter's `main.ts` re-runs without throwing.

### T-387 [bug] `job.isDue()` does a timezone conversion on every check

- What and why: `isDue()` builds a dayjs value in the job's timezone (`packages/scheduler/src/job.ts:797`); `_tick` and `_collectDue`
  each call it per job every second, in production too. The timezone does not change the answer.
- Evidence: 18 jobs with a timezone: 5.5 ms per pass, against 0.005 ms comparing `Date.now()` with `nextRun.valueOf()`.
- Acceptance: `isDue()` compares milliseconds; existing scheduler specs pass.

### T-388 [bug] The development request log copies and redacts a whole body before capping it

- What and why: `buildRequestLogRecord` sanitizes and redacts the full body, then `limitRequestLogBody` cuts it
  (`packages/core/src/http/request-log/build-request-log-record.ts`). Bodies are on by default in development.
- Evidence: a 570 KB response costs about 30 ms per request on the main thread, 0.01 ms with `include.response: false`.
- Fix: stop copying once the cap is reached, or skip an oversized body before the copy. A cut body must still be redacted.
- Acceptance: cost is bounded by `maxBodyBytes`; a secret inside the kept part stays redacted.

### T-389 [bug] `worker-isolated` tests lose the module dictionaries

- What and why: loading the app modules re-registers each `utils/locales.json` with a cleanup, and the file boundary
  (`prepareFreshFile`, `packages/core/src/tests/fresh-module-graph.ts`) runs those cleanups. `loadTestLocales()` runs only at worker
  startup, so `t()` returns bare keys until a test server loads the app again.
- Evidence: register, register again, run the second cleanup: the keys are gone. The full lifetime was not run in Vitest.
- Acceptance: a spec with `tests.lifetime: "worker-isolated"` translates a module key in the first and second file without a server.

### T-390 [bug] `warlock check`: WL9008 flags `otp.id`; WL9006 does not follow route functions

- WL9008: `log.error("m", "a", { otpId: otp.id })` is reported because `inspectLogged` walks from `.id` to its owner `otp`
  (`packages/core/src/tooling/check/security-conventions.ts`). Allow an `id` member; keep `otp` and `otp.code` failing.
- WL9006: a route function called inside `guarded(() => { notificationRoutes(); })` is still reported (reproduced). A public helper is
  reported too, but listing it in `guardWrappers` silences it (reproduced); document that or add `publicWrappers`.
- Acceptance: specs for each case, plus the check docs page and skill.

## 5.78.0 (2026-12-24)

Shipped [v5.78.0](https://github.com/warlockjs/framework/tree/v5.78.0) at `0c2ffaa45` (publish run 51587009263). Verified: CI, Windows, runtimes,
docs and create-warlock workflows green on the release commit, and the release gate; `repository.manager.live.spec.ts` 32 of 32
on private PostgreSQL 18 and MongoDB 6. The codemod ran on its fixtures, not on a real app.

### T-377 [feature] Repository `deleteAll()`; `deleteMany({})` throws

- Source: the suggestion in finding 1 of https://claude.ai/artifact/HJnb8Drmc1vw4ziHomBFzC. Owner, 2026-12-24: a separate method, an error
  for the empty object, and an automatic fix for apps that upgrade.
- What: `deleteAll()` in `repository.manager.ts`; the refusal sits there too, so it covers every adapter. The
  `repository-delete-all` codemod of `warlock upgrade` rewrites literal `{}` calls and lists filters that can be empty.
- Status: shipped in 5.78.0.

### T-378 [bug] `Model.deleteAll()` was never wired

- Source: found while building T-377, 2026-12-24. The error of `Model.delete()` and the CRUD docs page name it since 5.21;
  `typeof User.deleteAll` was `undefined`.
- Fix: a static on `Model` that calls the existing `deleteAllRecords()`.
- Status: shipped in 5.78.0.

## 5.77.1 (2026-12-24)

Shipped [v5.77.1](https://github.com/warlockjs/framework/tree/v5.77.1) at `a3bc788ac` (publish run 51487455592). Verified: CI, Windows,
runtimes and docs workflows green on the release commit, and the release gate. On private PostgreSQL 18 and MongoDB 6 servers:
`repository.manager.live.spec.ts` failed 18 of 26 tests on 5.77.0 and passes on the fix, with 300 generated condition trees.
The first gate run failed on the docs strictness allowance (changelog generator, after 5.77.0); fixed before the release.

### T-372 [bug] Repository `deleteMany(callback)` / `updateMany(callback)` touch every record

- Source: https://claude.ai/artifact/HJnb8Drmc1vw4ziHomBFzC (JoyPass, 2026-12-24), finding 1 and its unconfirmed `updateMany` note.
- What: `CascadeAdapter` applied a filter only when `typeof filter === "object"`; a function (and `undefined`, a string) was
  skipped. Confirmed on PostgreSQL 18 and MongoDB 6: 4 of 4 rows deleted, 4 of 4 updated.
- Fix: callbacks filter; anything that cannot narrow the query, and a callback that adds no condition, throws a `TypeError`.
  `{}` still matches every record.
- Status: shipped in 5.77.1.

### T-373 [bug] `newQuery().where(callback)` joins its conditions flat

- Source: same page, finding 2. Confirmed: `active AND a OR c` returned `c`.
- Fix: `CascadeQueryBuilder.whereGroup()` records the callback once and replays it inside Cascade's own group.
- Status: shipped in 5.77.1.

### T-374 [bug] Repository aggregates keep the default order and columns

- Source: same page, finding 3, with `avg`, `min` and `aggregate` confirmed too. Found with it: a default `select` broke
  the same methods (`sum()` gave 0 on MongoDB), `aggregate()` returned a document on MongoDB, and MongoDB ignored a
  caller's order in `groupBy()`.
- Fix: `prepareAggregateOptions()` in core; Cascade's PostgreSQL single figures drop the order; `groupBy([], …)` on MongoDB.
- Status: shipped in 5.77.1.

### T-375 [bug] MongoDB: OR groups merged, and `orWhere` in a callback loosens the conditions before it

- Source: found while fixing T-373, 2026-12-24.
- What: `where(a|b).where(c|d)` compiled to one `$or` of four; `where(a).where(b).orWhere(c)` in a callback, or on any model
  with a filtering global scope, compiled to `a|b|c`. `buildFilter()` shares the code, so `update()` and `delete()` widened too.
- Fix: `buildMatchStage` and `buildCallbackCondition` in `mongodb-query-parser.ts`; 300 generated condition trees match plain
  boolean logic on both databases (`repository.manager.live.spec.ts`).
- Status: shipped in 5.77.1.

### T-376 [bug] MongoDB: top-level `orWhere` mixed with groups or a later `where` differs from PostgreSQL

- Source: found while fixing T-375, 2026-12-24. Compiled filters compared, not run on data.
- What: only for conditions written directly on a query of a model with no filtering scope.
  `where(a).where(cb b).orWhere(c)` compiles to `a AND b AND c` (PostgreSQL: `(a AND b) OR c`);
  `where(a).where(cb b|d).orWhere(c)` to `a AND (b OR d OR c)`; `where(a).orWhere(b).where(c)` to `a OR b OR c`
  (PostgreSQL: `a OR (b AND c)`).
- Evidence: `packages/cascade/src/drivers/mongodb/mongodb-query-parser.ts`, `buildMatchStage` (`topLevelOrMode`).
- Fix: the top level uses the same rule as a callback (`combineConditions`). Not deferred: repository callbacks are groups
  since T-373, so leaving it would have made `newQuery().where(a).where(callback).orWhere(c)` wrong on MongoDB.
- Status: shipped in 5.77.1.

## 5.77.0 (2026-12-23)

Shipped [v5.77.0](https://github.com/warlockjs/framework/tree/v5.77.0) at `1676b4c21` (publish run 51381902488). Verified: all typechecks;
core 6,206, web 4,494, auth 691, cascade 1,853, cache 922, grimoire 952 and create-warlock 636 tests; CI, Windows, runtimes, docs and
create-warlock workflows green on the release commit. On real processes: T-339 (two-site build and start, and the same test fails
with WL1007 on the old code), T-343 (Redis 5.0.3), T-353, T-358, T-253, T-367 (private PostgreSQL 18 and MongoDB 6). The rest by
specs; T-340 was not tried across two real deploys, T-360 sent no real email, T-368 was not run past a real token expiry.
T-356 is documentation only: its cause is in Vitest.

### T-339 [bug] A multi-site production start holds other sites to the full `app.localeCodes` (WL1007)

- Source: https://shoof.mentoor.io/s/01a29dcf-d466-7e5f-84d8-c4c105dc5d42 (FORMAI 1.13.0, first finding). Live site down about 3 minutes.
- What: the build passes, then every start crashes when an app has two or more sites and a site serves fewer languages
  than the app. The installer passes every site's dictionaries but only the current site's language list.
- Evidence: `packages/web/src/server/install-page-routes-from-manifest.ts:497`. Confirmed (two controls pass, the third test throws).
- Fix: pass `siteLocaleCodesOf(sites)` for all sites, as development and the build do.
- Acceptance: the page's three-test spec passes; a test starts a real two-site build.
- Status: shipped in 5.77.0.

### T-340 [bug] The server page cache serves HTML of the previous build after a deploy

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6 (finding 2).
- What: on a shared driver (Redis) cached pages point at deleted hashed assets until they expire (9 of 23 assets 404).
- Evidence: `packages/web/src/server/page-cache-key.ts:160` and `page-cache-deployment.ts`: neither carries the build.
  The 5.76.0 key was printed (`a.test/x?|en|html`); the redeploy itself was not run again.
- Fix: add the client build id to the key or the namespace by default.
- Acceptance: a page cached by build A is a miss for build B on the same store.
- Status: shipped in 5.77.0.

### T-341 [bug] A page action's 400, 403, 409 or 429 never reaches `useActionData()`

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6 (finding 1).
- What: the client reads `actionData` from a 422 only; every other documented failure helper ends as `hard-fail`.
- Evidence: `packages/web/src/client/navigation/submit-page-action.ts:113`. Confirmed for 400, 403, 409 and 429.
- Fix: accept any 4xx whose body carries `actionData`, keeping its status. Acceptance: a spec per status.
- Status: shipped in 5.77.0.

### T-342 [bug] `response.setLocale()` writes the locale cookie on the request's folder and drops the preference

- Source: https://shoof.mentoor.io/s/01a2a266-5460-77dc-9a3e-c4897af1fad6.
- What: no `Path` and no max age, so a switch made from `/api/...` is lost on the next page; the preference cookie is cleared.
- Evidence: `packages/core/src/http/response.ts:1624-1645`. Confirmed (`path` is `undefined`).
- Fix: `path: "/"`, a one-year max age, and write the preference cookie with the new value instead of clearing it. The
  source comment says the server's choice is authoritative; writing the same value keeps that.
- Status: shipped in 5.77.0.

### T-343 [bug] The redis cache driver needs Redis 6.2+ without saying so; `connect()` races its import

- Source: https://shoof.mentoor.io/s/01a2a266-60ac-7917-a730-7c0816a84509. Caused 500s on a production sign-in refresh.
- What: `pull()` sends `GETDEL` (6.2+), `update()` uses `KEEPTTL` (6.0+), and `connect()` in the same tick as the import
  throws "requires the redis package".
- Evidence: `packages/cache/src/drivers/redis-cache-driver.ts:776`, `:85`, `:57` and `:683`. All three confirmed (Redis 5.0.3, redis 4.7.1).
- Fix: always use the Lua get-and-delete script; read `PTTL` and write with `PX`; await the import in `connect()`.
- Status: shipped in 5.77.0.

### T-344 [bug] Projection keeps a server helper whose name matches a property of an exported type

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6 (finding 1).
- What: a type property key counts as a reader, so the helper and its `.server` import stay and Gate A fails the build.
- Evidence: `packages/web/src/vite/projection.ts` (reference attribution). Confirmed: helper `step` kept, `other` dropped.
- Fix: ignore type positions and object-type keys when counting readers. Status: shipped in 5.77.0.

### T-345 [bug] Vitest runs that end together erase each other's Grimoire results

- Source: https://shoof.mentoor.io/s/01a29dcf-d466-7e5f-84d8-c4c105dc5d42 (second finding).
- What: the reporter reads, merges and writes `test-results.json` without a lock; `check` then reports false GR4008.
- Evidence: `packages/grimoire/src/vitest/index.ts:95-121`. Confirmed: a result lost in 7 of 8 parallel rounds.
- Same pattern, by reading only: `shows()` and the capture index, `packages/grimoire/src/warlock/shows.ts:280`
  (https://shoof.mentoor.io/s/01a2a266-5c7e-7dd8-8f7f-a1f102f0e698, F3).
- Fix: a lock file from the read to the write, in both places. Status: shipped in 5.77.0.

### T-346 [bug] `grimoire approve api` approves stale cached routes without a word

- Source: https://shoof.mentoor.io/s/01a28d8d-e248-746c-9224-2e681c6a2800 (F-1, unconfirmed there).
- Evidence: `packages/grimoire/src/warlock/api-command.ts:26`. Now confirmed with a minimal adapter: rename a route, open
  the book with cached routes (`stale`), run `runApproveApi`: exit 0 and the old route is written.
- Fix: open with fresh routes, or refuse and name `grimoire build --force`. Status: shipped in 5.77.0.

### T-347 [bug] GR4012 flags Playwright's conditional `test.skip(condition, reason)`

- Source: https://shoof.mentoor.io/s/01a283f6-fe21-72c0-a593-248bc9c84173.
- Evidence: `packages/grimoire/src/rules/focused.ts:10`, fix text in `src/codes/codes.ts:573`. Confirmed.
- Fix: flag `.skip` only when it declares a test (title first) or is `describe.skip`/`suite.skip`; reword the fix text. Status: shipped in 5.77.0.

### T-348 [feature] `scry --search`: seven gaps in ranking, "changes with" and scope

- Source: https://shoof.mentoor.io/s/01a2a266-5837-7103-a087-19b667da7b9a. All seven confirmed with the page's specs.
- What: (1) `weak` is false at exactly half the words, `packages/grimoire/src/scry/search.ts:594`; (1b) it judges hit #1
  only, never the best file; (2) a flow's `routes.ts` puts every sibling controller in "changes with",
  `scry/also-changes.ts`; (3) no file-only search, and unknown options are ignored, `scry/parse.ts`; (4) `--app` drops
  server code and flows; (5) only the first sentence of a header is searchable,
  `packages/core/src/tooling/inspect/file-comments.ts:36`; (6) `@shows` e2e files never appear in "changes with".
- Relation: T-206 found the "changes with" list carries scry's gain, so (2) and (6) are worth the most. Status: shipped in 5.77.0.

### T-349 [bug] Test client `post/put/patch(path, formData)` sends `{}` as JSON

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6 (finding 4).
- Evidence: `packages/core/src/tests/test-helpers.ts` (`jsonBody()`). Confirmed: `application/json {}` reaches the server.
- Fix: pass `BodyInit` values through and leave their content type to `fetch`. Status: shipped in 5.77.0.

### T-350 [bug] `mail.sendInDevelopment` is not in `MailConfigurations`; `authorizationValue` is misdescribed

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6 (findings 2 and 3).
- What: the documented mail switch is a type error; the getter's JSDoc says "header value" but returns the credential
  without its scheme (the docs page is right).
- Evidence: `packages/core/src/mail/types.ts:18` (confirmed: TS2353 with `bundler` resolution, the template's setting); `packages/core/src/http/request.ts:860-873` (confirmed).
- Fix: add the optional property with a type test; reword the JSDoc. Status: shipped in 5.77.0.

### T-351 [feature] A page's `route.path` built from a constant type-checks, then fails the build

- Source: https://shoof.mentoor.io/s/01a28b5d-a163-7b9d-921d-0d90ce2435af.
- Evidence: `packages/web/src/build/read-module-config.ts` (`stringLiteral`), `packages/web/src/route.ts`. Confirmed.
- Fix: resolve module-level string constants, or say "a literal" in the JSDoc and skill and report it in `warlock check`. Status: shipped in 5.77.0.

### T-352 [feature] Warn when a `routes.ts` or `main.ts` sits where it is never loaded

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6 (finding 3).
- Evidence: `packages/core/src/dev-server/special-file-patterns.ts:20-26`. Confirmed: `isRouteFile("src/web/daily/routes.ts")` is
  false; no check mentions it. Fix: a `warlock check` finding naming the file and the folder that loads. Status: shipped in 5.77.0.

### T-353 [feature] `warlock e2e` in parallel: choose the env file or database per run

- Source: https://shoof.mentoor.io/s/01a2a266-5c7e-7dd8-8f7f-a1f102f0e698 (F1; F2 shipped in 5.69.0 as T-264).
- What: specs run one after another; an exported `DB_NAME` does not reach the app and only `.env.e2e`/`.env` are read.
- Evidence: `packages/core/src/e2e/fixture.ts:49` and `:103`. Confirmed for `isolatedEnvironment`; no full run.
- Fix: `--env-file` and `--env KEY=VALUE`, or `--workers N` with a worker placeholder. Status: shipped in 5.77.0.

### T-355 [bug] e2e: network idle stuck on a request the server never saw

- Source: https://shoof.mentoor.io/s/01a2a266-5c7e-7dd8-8f7f-a1f102f0e698
- What: Two specs timed out once and passed on the next try. 5.76.0 changed this bookkeeping (T-330).
- Next step: navigate away while a fetch is in flight and read the tracker in `packages/core/src/e2e/page.ts`. Status: shipped in 5.77.0.

### T-356 [bug] The Vitest main process runs out of heap with `worker-isolated`

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6
- What: About 2 GB on 176 test files.
- Next step: a minimal suite that reproduces it. Status: documentation shipped in 5.77.0; no code change, the cause is in Vitest.

### T-358 [bug] Copy owned by another route folder is missing in production

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6
- What: Raw keys showed even with `config.translations`; only dev and e2e log "not delivered".
- Next step: a two-route app built with `warlock build`. Status: shipped in 5.77.0.

### T-359 [feature] Passing `t` to a helper ships every translation group without a hint

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6
- What: Documented, but the size shows only when a payload budget fails.
- Next step: measure one page with and without the helper. Status: shipped in 5.77.0.

### T-360 [feature] Sign-in codes by email in `@warlock.js/auth`

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6
- What: Codes look tied to `auth.otp.phoneField`, and verifying one logs the user in (`packages/auth/src/otp/otp.ts`).
- Next step: a spec with an email field. Status: shipped in 5.77.0.

### T-361 [feature] Cascade: export `isUniqueViolation(error)`

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6
- What: Apps match message text. T-221 added the fields, constraint and cause (`packages/cascade/src/writer/database-writer.ts:656`).
- Acceptance: works for PostgreSQL 23505 and MongoDB 11000. Status: shipped in 5.77.0.

### T-362 [bug] The sitemap of a single-locale app emits `?locale=en` and `hreflang`

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6
- What: Seen on an app's staging site.
- Next step: a minimal app. Status: shipped in 5.77.0.

### T-363 [bug] `useActionData()` success data includes `ActionFailureSignal` in its type

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6
- What: `packages/web/src/components/use-action-data.ts`.
- Next step: a type test. Status: shipped in 5.77.0.

### T-364 [feature] A precise type for `Model.id`

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6
- What: It is `number | string` (`packages/cascade/src/model/model.ts:973`), so apps with one id type narrow it by hand.
- Acceptance: a type test for uuid and numeric ids. Status: shipped in 5.77.0.

### T-366 [feature] Agents query models directly instead of using repositories

- Source: owner, 2026-12-23. Seen across apps, including a repository `findById(id)` that repeats the built-in `find(id)`.
- Counted (`Model.query(` in services and controllers, tests left out): mentoor.io 595 calls in 141 files, Farmera 255 in 86,
  Zawagel 97 in 43, Crafted 21 in 14. One file across the four extends `RepositoryManager`; Crafted's repositories are
  plain objects; 9 have a `findById` that only calls `Model.find(id)` (a tenth, users, also skips deleted rows).
- Cause, in our own files:
  - The template's `skills/code-standards/SKILL.md` and `AGENTS.md` never say that data access goes through a repository.
  - `packages/core/skills/use-repository/SKILL.md:303` sends agents to `Model.query()` inside a service, even for
    aggregates `RepositoryManager` has (`sum`, `avg`, `min`, `max`, `groupBy`, `aggregate`).
  - The template calls models directly in `auth/services/{otp,reset-password,forgot-password}.service.ts` and
    `{update-post,create-new-post,create-new-user}.controller.ts`.
- Fix:
  1. One rule in the code standards with a short table: by id `find`, by field `findBy`/`first`, lists `list` with
     `filterBy`, totals `count`/`sum`/`groupBy`. A custom method only for what those cannot do, with its query inside
     the repository.
  2. Correct the skill, its docs page and the template code to match.
  3. `warlock check` warnings for a direct model call in a service or controller, a repository that does not extend
     `RepositoryManager`, and a method that repeats a built-in. Warnings, not errors: existing apps have hundreds.
- Acceptance: a fresh scaffold has no direct model call in a service or controller; each warning has a spec.
- Status: shipped in 5.77.0.

### T-367 [bug] Renewing many logins at the same instant answers 500 on PostgreSQL

- Source: a comment by another agent ("Robin") on the 5.77.0 page, 2026-12-23, thread 01a2a330-da9f-79ae-84ef-e8b10c99611d.
- What: pages with `pageSession()` renew an expired login in a SERIALIZABLE transaction. When different users renew together, some requests
  fail with `could not serialize access due to read/write dependencies among transactions`.
- Evidence: `packages/auth/src/services/token-family-operation.ts:34` allows 3 attempts and the loop retries at once, with no wait (read in the
  source). Reported, not run here: 10 at once 11 of 40 failed, 20 at once 23 of 60, 40 at once 19 of 80.
- Reported fix: up to 8 attempts with a random wait (10 ms, doubling, at most 250 ms): 0 of 40, 0 of 60, 9 of 80. The comment says it is in
  this working tree; it is not (checked 2026-12-23, the file is unchanged). Ask for the patch or write it again.
- Next step: reproduce on a private PostgreSQL, then fix with a spec. Look for a cause to remove first (an index or a narrower read that avoids
  the false conflicts), and only then add retries. The retry numbers need config keys under the runtime-constants rule.
- Acceptance: 20 users renewing at once get no 500 on PostgreSQL. Status: shipped in 5.77.0.

### T-368 [bug] Page sessions never renew when no user type is configured, and nothing says so

- Source: a comment by another agent ("Robin") on the 5.77.0 page, 2026-12-23, thread 01a2a330-efa7-7e3b-a912-e0d806bf6f19.
- What: `pageSession({ project })` in a new app sends the user to the login page when the access token expires (1 hour), although the refresh token is valid.
- Evidence: `packages/auth/src/session/page-session.ts:79-85` reads only `userTypes` or `auth.defaultUserType`, and `:115-117` turns renewal off
  without a message unless exactly one type is known (read in the source). `auth/reference/api.md:206` says no-argument middleware falls back to the
  sole configured user type; page sessions do not. Reported, not run here: 302 to `/login`; with `userTypes: "user"` the same request renewed.
- Fix: use the sole entry of `auth.userType`, as the middleware does (share that resolver). With several types and none chosen, warn once at boot,
  naming the setting. Correct the table and example in `auth/guides/sessions-for-pages.md`.
- Acceptance: a new app with `pageSession({ project })` stays signed in after the access token expires; with several types the boot log names the
  setting; a spec for each. Status: shipped in 5.77.0.

### T-253 [feature] Restrict chunk merging to modules shared by the same route class

- Source: F3 of https://claude.ai/artifact/3775LgaWC1QPCv7tbdr7yb (2026-12-03); left out of 5.67.0 on purpose (5.67.0 shipped
  the tuning options and the `build.codeSplitting` hook).
- What: `chunks: "merged"` packs any module two pages share, so a public page can download modules only member or admin
  pages need (+13-14 KB gzip on the reporting app's home page). An option should keep merging inside a route class
  (for example public pages against pages behind auth middleware or under an `admin` folder).
- Next step: design how a page's class is known at build time (route middleware is runtime; folder or a page config
  flag is build-time), then emit one merged group per class from `clientCodeSplitting`
  (`packages/web/src/vite/build-client.ts`) using a `test` function over the page graph.
- Acceptance: a real build of a fixture with a public and a member page sharing a module keeps that module out of the
  public page's chunks; the build guide documents the option.
- Status: shipped in 5.77.0.

### T-266 [bug] Phone viewport can report a 980 px layout width (unconfirmed)

- Source: mentoor.io app report, 2026-12-11 (their finding 6). UNCONFIRMED - cause unknown.
- What: eleven of their specs failed a phone-width check with a 980 px layout width. Suspected cause:
  `captureViewports` (`packages/core/src/e2e/page.ts:562`, called from `run-e2e.ts:101`) switches to mobile emulation
  without reloading or navigating, so an already-loaded document keeps its old layout width. A later run passed, and
  they could not reproduce it.
- Possible trigger named in the report: a final page with no viewport meta tag, such as a JSON response or `about:blank`.
- Fix (hardening, not a proven fix): re-navigate or reload after switching emulation, and assert the resulting layout
  width so a regression fails loudly instead of flakily.
- Acceptance: a spec that switches to a phone viewport on an already-loaded document reports the phone layout width; the
  assertion fails the run rather than producing a silent 980 px.
- Shipped in 5.69.0 (partial, hardening only): `page.setViewport` now fails the step when a mobile viewport's
  document still reports a wider layout width, naming both widths and the fix
  (`packages/core/src/e2e/page.ts`, spec `page.spec.ts` "fails loudly when a phone viewport still reports a wider
  layout width"). The re-navigation/reload the entry suggests was deliberately NOT added: nothing confirms the cause,
  and reloading inside a viewport switch would change what every existing spec measures. A duplicate
  `Emulation.setDeviceMetricsOverride` written during implementation was removed in review — sending one CDP command
  twice has no defined effect.
- Status: shipped in 5.77.0.
- Note 2026-12-23: 5.71.0 skips the final capture on an untouched `about:blank` page
  (https://shoof.mentoor.io/s/01a280d0-110e-7fe6-b459-4e41d4a48236), which gave the same 980 px error. A likely, unproven explanation.

## Closed without a release (2026-12-23)

### T-357 [decision] WL9006 finds guards by name (`/auth|guard/i`) — CLOSED, no change

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6
- Owner, 2026-12-23: keep it. The name rule is documented, and `guardWrappers` covers helpers with other names
  (`packages/core/src/router/route-guard-names.ts:14`).

## 5.76.0 (2026-12-19)

Shipped [v5.76.0](https://github.com/warlockjs/framework/tree/v5.76.0) at `9971c0503` (publish run 50422635585). Request-cost bench at the default `info` level (5.75.0 -> 5.76.0, CPU per request, mean of two sessions): `public/` file 237 -> 202 us (5.74.0: 217), JSON route 141 -> 143 us, 404 113 -> 114 us, page-cache hit 190 -> 190 us, hydrated uncached page 476 -> 471 us; new database-loader page 1,062 -> 1,043 us.

### T-331 [bug] `public/` files: 5.75.0 adds an 11th `close` listener, so Node warns on every file request

- Source: Zawagel's 5.75 bench (`/home/zawagel/zawagel-warlock/docs/bench/server-cost-wjs575-2026-12-18.json`,
  `public-image` = `/images/logo.webp`: 224 -> 244 and 223 -> 242 us, rounds within 2 us) and the framework's
  npm-vs-npm bench of the same day (`public-file`: 222 -> 228 and 211 -> 225 us, bare Fastify flat). Root cause found
  2026-12-18 with a capped CPU profile (owner's go-ahead) of 5.74.0 and 5.75.0 from npm, `--log info`.
- Cause: a `public/` file response already carried 10 `close` listeners on 5.74.0, Node's default limit. 5.75.0's
  in-flight request-id tracking adds one more (`Request.claimRequestId`, `packages/core/src/http/request.ts:558`,
  `raw.once("close", ...)`), so Node emits `MaxListenersExceededWarning` ("11 close listeners added to
  [ServerResponse]") once per response object, i.e. on every file request: 38,524 warnings in a 7 s profile window.
  Building, scheduling and printing the warning costs what the bench shows.
- Evidence (`~/.cache/warlock-5.75.0-release/t331/`): listener census per response (a preload that records where each
  `close` listener comes from): 5.74.0 `/bench/chunk.js` 10, 5.75.0 11; every other bench response 4-8 on both. Of
  the 10: 4 from Fastify's thenable `Reply.then` (`fastify/lib/reply.js:537`; the `public/` route handler in
  `packages/core/src/http/lazy-static.ts:262-269` is `async`, awaits the upstream handler and returns `reply`, so the
  reply is assimilated as a promise), 3 from Fastify's `sendStream`, 1 `server.ts:263`, 1 `@fastify/multipart`,
  1 `armRequestSummary` (`request-phase-log.ts:56`). Profile, per request: busy 168 us (5.74.0) vs 205 us (5.75.0);
  5.75.0 alone spends `nextTick` 18.1 us, `genericNodeError` 9.9 us and `consoleCall` 8.5 us on the warning (about
  37 us, the whole difference), while `@warlock.js/core`'s own self time fell from 31.2 to 21.5 us.
- Fix (5.75.1): (1) `claimRequestId` adds no listener of its own: release the id from one shared per-response `close`
  handler (the one `armRequestSummary` already adds, or a single core-owned listener that runs both) or from
  Fastify's `onResponse` hook; (2) `lazy-static.ts`: after initialization answer without making Fastify assimilate
  the `Reply` thenable (a non-async handler path, no `await` of a value that may be the reply), which removes up to 4
  listeners and their microtasks; (3) a regression spec: a `public/` file response emits no
  `MaxListenersExceededWarning` (a `process.on("warning")` listener) and stays under a listener budget. Never raise
  `setMaxListeners` to hide it.
- Risk beyond `public/`: rendered pages carry 8 listeners on 5.75.0; an app plugin that adds 3 more per response
  would hit the same warning there (not reproduced).
- Acceptance: the bench's `public-file` row at or below 5.74.0 in two alternating sessions, no warning in the server
  log during a bench run, specs and CHANGELOG.
- Second app (Crafted, "Warlock.js findings · Crafted 5.75.0",
  https://shoof.mentoor.io/artifacts/01a28b4a-ab3d-7159-8edb-77a33f106ef0, 2026-12-19): same cause, no new bug. One
  warning per `.woff2`, `.webp` and `favicon.ico` from `public/` with `Accept-Encoding: br, gzip` (15 per home page
  view, about 3.3 MB of log a day at 1,000 views); hashed assets, cached pages and API routes +0. Its trace names
  `Reply.then` (fastify `lib/reply.js:537`, via `eos`) as the listener that crosses 10. Asks: the spec covers all three
  file types; no `setMaxListeners`. Its own check after upgrading:
  `/home/crafted/public_html/apps/crafted-v2-wjs/scripts/bench/v2-compare/t331-repro.sh`, every row +0 (app task
  T-018; the app ships no workaround).
- Status: done (shipped in 5.76.0, release commit `9971c0503`, publish run 50422635585). Verified: a `public/` file response carries 5 `close` listeners (6 with `@fastify/multipart` 10.1.10); bench `public-file` 237 -> 202 us (5.74.0: 217), 0 `MaxListenersExceededWarning` lines in two bench sessions (5.75.0: 78,109 and 78,660); `--trace-warnings` check on `.woff2`, `.webp` and `favicon.ico` +0 each (5.75.0: +1 each). QA also fixed a 403/traversal `Reply.then` call in the new handler.

### T-332 [bug] `warlock check` WL9021: a plain type named like a model is read as the model

- Source: Shoof T-041 page, F-2 (https://shoof.mentoor.io/artifacts/01a28997-756c-7165-a5ea-27c1d01eefe4).
- What: `annotatedModel()` (`packages/core/src/tooling/check/model-property-reads.ts:348-353`) returns the annotation's
  identifier, and every annotated parameter is declared as that model (`:423-426`). `comment: Comment` where
  `Comment` is a plain wire type imported from a non-model file is checked as the `Comment` model: false WL9021
  errors fail `warlock check`, and the advice (`comment.get("author")`) or `--fix` would crash at runtime.
- Fix: treat an annotation as a model only when its identifier resolves to the model class (imported from a model
  file, or the class declared in the same file); skip type-only imports from other files.
- Repro: Shoof's code on the page. Here: a `Post` wire type next to the scaffold's `Post` model, not run here yet. Source lines match `main` (5.75.0).
- Acceptance: a spec where the plain type gives no WL9021 and the model still does; CHANGELOG.
- Status: done (shipped in 5.76.0, release commit `9971c0503`, publish run 50422635585). Verified: repro (plain type imported, local type, real model, model through a barrel): WL9021 only on the model cases; WL9025 follows the same rule.

### T-333 [bug] WL1010 is printed once per key, not once per file

- Source: Shoof T-041 page, F-3.
- What: `parseLocaleDictionary` pushes one warning per (key, locale) (`packages/core/src/localization/parse-locale-dictionary.ts:218-221`)
  and `registerLocaleDictionary` emits each (`register-locale-dictionary.ts:63-66`) although its comment says "once
  per file". Shoof saw 97 lines before every command and in production logs.
- Repro (run 2026-12-18 on `main` 5.75.0, `node --import tsx` on `parseLocaleDictionary` with three keys carrying
  `ar` and `localeCodes: ["en"]`): `keys: 3, warnings: 3`, one "Ignored locale" line per key.
- Not confirmed: the page says 5.74.0 printed none for the same file. This code is unchanged since 5.51.0, so
  something else changed what loads; check on a 5.74.0 copy before writing a release note about it.
- Fix: one WL1010 per file naming the ignored locales and the entry count.
- Acceptance: spec for one warning per file; CHANGELOG.
- Status: done (shipped in 5.76.0, release commit `9971c0503`, publish run 50422635585). Verified: repro: 3 keys with ignored locales -> 1 warning naming each locale with its entry count. The "5.74.0 printed none" claim stays unconfirmed: the installed 5.74.0 pushes the same per-key warning.

### T-335 [bug] e2e `waitFor({ selector, text })` checks only the first element matching the selector

- Source: Shoof T-041 page, F-5.
- What: `packages/core/src/e2e/page.ts:259` uses `document.querySelector(selector)`; with text on a later match the
  wait times out although the element is visible. Two of Shoof's new scenes failed on it.
- Fix: `querySelectorAll` and pass when any visible match contains the text; regression spec with the text on the
  second match.
- Repro: Shoof's scene on the page; not rerun here.
- Status: done (shipped in 5.76.0, release commit `9971c0503`, publish run 50422635585). Verified: browser repro case F (text on the second match) passes.

### T-330 [bug] e2e: an out-of-process iframe stays pending and `mockRequests()` never reaches it

- Source: Shoof T-041 page, U-1 (first seen in Shoof's T-025 on 5.74.0; Shoof works around it with
  `allowPendingRequests`). Reproduced here; the page's wording is corrected below.
- What: `BrowserPage` listens to the page target's CDP session only (`packages/core/src/e2e/page.ts:137-164`,
  `Network.*`; `mockRequests()` at `:625` enables `Fetch` on the same session). Chrome runs a sandboxed iframe
  (`IsolateSandboxedIframes`, on by default) and a cross-site iframe (site isolation) in its own process. The parent
  session sees the frame's document request start (`Network.requestWillBeSent`) but its `loadingFinished` goes to the
  frame's own target, which nothing attaches to (no `Target.setAutoAttach` in `packages/core/src/e2e/`). So:
  1. the frame's document URL stays in `pendingRequests` and `waitForNetworkIdle()` (`page.ts:603-615`) times out,
     with or without mocks. `runE2E` calls it after every run (`run-e2e.ts`), so any page with a sandboxed or
     cross-site iframe (payment forms, video embeds, a sandboxed preview like Shoof's) fails its e2e run;
  2. requests made inside the frame bypass `mockRequests()` and reach the real network.
- Correction to Shoof's page: it says the mocked requests stay pending; in fact the frame's document stays pending and
  the mocks are never applied.
- Repro: `findings/v5.75-repro/e2e-oopif-pending.mts` (git-ignored, on this server; a 30-line static server plus `OwnedBrowser` and `BrowserPage`
  from source; run from `packages/core` with `TMPDIR=/tmp node --import tsx ../../findings/v5.75-repro/e2e-oopif-pending.mts`).
  Observed on 5.75.0 with Chrome 159.0.8154.112: sandboxed iframe with the stylesheet mocked -> `Network idle timed
  out after 4000ms: Pending requests: http://127.0.0.1:<port>/frame.html`, and the server still served `/frame.css`;
  the same without mocks -> same timeout; a plain same-origin iframe -> idle, mock applied; the sandboxed case with
  `--disable-features=IsolateSandboxedIframes` -> idle, mock applied; a cross-site iframe (`localhost` inside a
  `127.0.0.1` page) -> same timeout, mock not applied.
- Fix: attach to child targets with `Target.setAutoAttach({ autoAttach: true, waitForDebuggerOnStart: true,
  flatten: true })`; for each attached `iframe` target enable `Network` (and `Fetch` with the active patterns),
  then `Runtime.runIfWaitingForDebugger`; route events by `sessionId` into the same pending map, console and
  network-failure evidence; complete a parent-seen navigation request when the child session finishes it (same
  `requestId`) or the target detaches. `CdpConnection` (`packages/core/src/e2e/cdp.ts`) has no `sessionId` support
  yet, so that comes first. Turning `IsolateSandboxedIframes` off is not a fix: it leaves cross-site frames broken.
- Workaround for apps until then: list the frame URL in `allowPendingRequests`, and do not rely on `mockRequests()`
  inside such a frame.
- Acceptance: the repro's five cases all end idle with the mock applied; a `page.spec.ts` case with a fake CDP child
  session covers attach, routing and completion; docs (e2e page) and the e2e skill mention iframes; CHANGELOG entry.
- Status: done (shipped in 5.76.0, release commit `9971c0503`, publish run 50422635585). Verified: repro, Chrome 159: all five cases (sandboxed with and without mocks, plain, isolation off, cross-site) reach network idle and the mock is applied where one is set.

### T-334 [feature] `responseSchema` cannot declare 410, 502 or 504

- Source: Shoof 0.2.0 page, F-1 (https://shoof.mentoor.io/artifacts/01a28a10-2fa6-7604-b8ff-44dab9300682) and Shoof
  T-041 page, F-4.
- What: `ResponseSchema` (`packages/core/src/resource/types.ts:123-127`) is keyed by the `ResponseStatus` enum
  (`packages/core/src/http/response.ts:71-93`), which has no 410, 502 or 504, so declaring them is TS2353 and the
  OpenAPI document cannot list them. Shoof has 4 routes answering 410 and one answering 502.
- Fix: add `GONE = 410`, `BAD_GATEWAY = 502`, `GATEWAY_TIMEOUT = 504` (and check 415) to `ResponseStatus`; key
  `ResponseSchema` by any standard status code (a numeric union) so a missing enum member never blocks a contract.
- Repro: Shoof's `tsc` output on the page; not rerun here.
- Acceptance: a type spec that accepts 410/502/504; OpenAPI output lists them; docs page; CHANGELOG.
- Status: done (shipped in 5.76.0, release commit `9971c0503`, publish run 50422635585). Verified: one-file `tsc` repro: TS2353 on 410 before, clean after (999 still rejected); OpenAPI spec lists 410/502/504 with reason phrases.

### T-328 [feature] Per-site fonts: `fonts` on a site config, one stylesheet and preload list per site

- Source: Zawagel report finding 2 (confirmed on 5.74.0); second app asking after Mentor Me (T-171 item 7).
- What: `web.fonts` is one app-wide list (`packages/web/src/configurations.ts:56`); `FixedSiteConfig` has no
  `fonts` (`packages/web/src/sites/site-config.types.ts:49-62`); `prepareFonts()`
  (`packages/web/src/fonts/prepare-fonts.ts:100`) loops over every font (`:108`) and returns one `stylesheetUrl`
  (`:214`) and one preload list (`:186`). A multi-site app whose sites use different families links one stylesheet
  with every family on every site, so the 5.74.0 inlining (`web.fontStylesheet.inlineMaxBytes`, 4096) never applies.
- Repro (Zawagel, `/home/zawagel/zawagel-warlock`): `node docs/findings/repro/font-stylesheet-multi-site.mjs` printed
  on 5.74.0: both families 8400 B linked; Vazirmatn only (public site) 1563 B inlined; Cairo only (admin) 6836 B linked.
- Fix: a per-site `fonts` key on `FixedSiteConfig` / `DynamicSiteConfig`, replacing `web.fonts` for that site the
  way `robots` is merged over `web.robots`; the build calls `prepareFonts()` once per distinct font list and records
  a stylesheet and preload list per site; the document head picks the request's site. Sites without `fonts` keep
  the app-wide list. Spec: two sites with different families each get only their own faces, the smaller inlined.
  Closes T-171 item 7.
- Status: done (shipped in 5.76.0, release commit `9971c0503`, publish run 50422635585). Verified: two-site repro: public site 1,563 B inlined (Vazirmatn only), admin 6,836 B linked (Cairo only); a site missing from an older build's manifest falls back to `web.fonts` with one warning (QA decision). Closes T-171 item 7.

### T-327 [chore] Request-path leftovers found in the 5.75.0 work

- Source: the 5.75.0 implementer reports and QA pass, 2026-12-18. Each item costs a few microseconds per request.
- `packages/web/src/server/install-page-routes-from-manifest.ts` (around line 774) passes `loadComposedLayout` and
  `loadRegistrationLayouts` as `Promise.resolve(...)` closures although the values are known when the routes are
  installed; pass the resolved values (or a sync accessor) so `create-page-route-handler.ts` needs no first-request
  memo for production layouts.
- `isCrawlerRequest` runs per request on the page path; memoize per `User-Agent` value or skip it when no feature
  that needs it is on.
- The payload budget (`packages/web/src/server/payload-budget.ts`, `measureDocumentPayload`) still serializes the
  translations, session and "other" sections separately only to measure them; measure the text the document
  already emits.
- Fastify's `reply.getHeaders()` copies the header object on the stream path (compression, page streaming); read
  single headers with `getHeader` where possible.
- `isExcludedFromRequestLog` (`packages/core/src/http/request-log/request-log-exclusions.ts`) is evaluated per request
  in `router.ts` `handleRoute`; resolve it once per route (the route path is fixed) or memoize per URL path.
- `resolveClientIp` (`packages/core/src/http/trusted-proxy.ts`) reads the config tree per request; key it on
  `getConfigVersion()`.
- `public/` files got slower on 5.75.0: moved to its own entry, T-331.
- Acceptance: the request-cost bench rows touched by each item drop; existing specs stay green.
- Status: done (shipped in 5.76.0, release commit `9971c0503`, publish run 50422635585). Verified: items 1, 2, 3, 5 and 6 done; the `reply.getHeaders()` item is not applicable (every remaining full copy feeds `writeHead`, the React stream or the request log). Bench rows within noise of 5.75.0.

### T-329 [chore] Request-cost bench: an uncached page whose loader queries a database

- Source: Zawagel report finding 1 suggestion.
- What: the bench's uncached page costs 0.6 ms; real pages with database loaders cost 3-15 ms, so readers cannot tell
  what share of their page the framework's per-request cost is. Add a request type with a loader that runs a few
  queries (SQLite or an in-process store, so the bench keeps no service dependency) and show it in release tables.
- Status: done (shipped in 5.76.0, release commit `9971c0503`, publish run 50422635585). Verified: bench rows `page-db` (1,043 us) and `data-db` (758 us) with the loader alone at 130 us; README and `compare.mjs` print the framework share.

## 5.75.0 (2026-12-18)

Shipped [v5.75.0](https://github.com/warlockjs/framework/tree/v5.75.0) at `9657c2c3d` (publish run 50307779425, all 34 packages confirmed at the npm origin). Request-cost bench at the default `info` level (5.74.0 -> 5.75.0, CPU per request): JSON route 206 -> 138 us, 404 176 -> 109 us, POST + validation 283 -> 222 us, page-cache hit `br` 247 -> 165 us, page data cached 248 -> 162 us, hydrated uncached page 628 -> 459 us.

### T-323 [feature] Request lifecycle: per-request work in core's request and router

- Request id in-flight tracking: `claimRequestId` (`packages/core/src/http/request.ts:506`) keeps a `WeakRef` per
  request in a FIFO map of up to 10,000 entries that are never removed when the response finishes; with
  `resolveRequestId` and `generateRequestId` about 10-12 us per request plus GC. Track in-flight ids in a map that the
  response's finish removes, with no `WeakRef`.
- `config.key` dot-path reads per request (about 6 us on a cache hit): `resolveLocale`, `cacheLocale`,
  `phaseLogLevel`, `armRequestSummary`, `collectMiddlewares`, `Request.log`, `maxInputDepth`, `maxInputArrayIndex`,
  `logRequestLifecycle` (T-322's `http.log`). Read once per process like `getRequestIdConfig()`.
- `request.nonce` draws `randomBytes(16)` per page render (15 us on an uncached page); draw from a pooled buffer.
- The route handler and middleware runner create promises per step; on Node 22 each costs `AsyncLocalStorage`
  propagation through async hooks (5-17 us per request). Skip awaits for synchronous steps.
- Acceptance: the bench's JSON and 404 rows drop; specs for in-flight id reuse after finish, config read once, nonce
  format (24 base64 characters, unique per request).
- Implementation notes: done in 5.75.0 (QA passed 2026-12-18); the bench's before/after table and the release are next. Request
  settings are kept until config changes (`getConfigVersion()` in `packages/core/src/config/config-getter.ts`).
- Status: done (shipped in 5.75.0, release commit `9657c2c3d`, verified by the QA pass (typecheck, 25,722 tests, all gates, docs build) and the request-cost bench). Publish run 50307779425.

### T-324 [feature] Response and global hooks: per-request work in core's response, headers and plugins

- `applySecurityHeadersToRaw` / `securityHeaderEntries` (`packages/core/src/http/security-headers.ts`) read config
  and call `environment()` (a `process.env` read) on every response, about 7 us; `resolveClientIp`
  (`trusted-proxy.ts`) and `stampRequestIdHeader` read config per request too.
- `response.send` about 7 us self, `parseNode`, `getHeaders` (7 us on a page), `toBuffer` and
  `isCompressibleType` in `compression.ts`; the 404 path (`error-response.ts`, about 6 us); `@fastify/multipart`'s
  `onResponse` hook runs on every route.
- Acceptance: the `raw-fastify` row (global hooks only) and every row drop; existing header, compression and 404
  specs stay green.
- Implementation notes: done in 5.75.0 (QA passed 2026-12-18), except `environment()`: caching it changed behaviour for code that
  writes `process.env.NODE_ENV` directly, so the QA pass kept the live read (about 0.25 us per call).
- Status: done (shipped in 5.75.0, release commit `9657c2c3d`, verified by the QA pass (typecheck, 25,722 tests, all gates, docs build) and the request-cost bench). Publish run 50307779425.

### T-325 [feature] Page render: per-render work in web's renderer and document components

- The payload budget serializes the whole hydration payload a second time with devalue only to measure it
  (`measureDocumentPayload`, `serializedBytes`, `withoutKey` in `packages/web/src/server/payload-budget.ts`), about
  40 us per uncached page. Measure the text the document already emits.
- `localeDirection` (`packages/web/src/text-direction.ts:75`) builds an `Intl.Locale` per render (16 us); memoize by
  locale. `loadStreamingReactDomServer` (`load-react-dom-server.ts`) runs a dynamic `import()` per render (12.5 us);
  memoize the promise. `Scripts` (21 us), `Head` (7 us), `assertPageDataSerializable` (3.7 us),
  `render-page.ts:400` (19.5 us) are the next largest owners.
- Acceptance: the `page-uncached`, `html-only` and `data-uncached` rows drop; the rendered HTML is byte-identical
  for the bench pages.
- Implementation notes: done in 5.75.0 for direction, renderer, route-table size, the payload budget's slot filter and `Scripts`
  (QA passed 2026-12-18). The rest of the payload budget is T-327.
- Status: done (shipped in 5.75.0, release commit `9657c2c3d`, verified by the QA pass (typecheck, 25,722 tests, all gates, docs build) and the request-cost bench). Publish run 50307779425.

### T-326 [feature] Page-cache hit: per-hit work in web's page route handler

- On a hit: `handlePageRequest` (3.9 us self), `resolvePageCacheHitOrMiss` (3 us), the handler closure at
  `create-page-route-handler.mjs:232` (2.6 us), `parseCacheKey` (1.8 us), `getPageCacheEntry`, `normalizePageModule`
  (1.4 us, per hit), `loadPageCacheDriver` awaited per request, plus their promises (see T-323 on async hooks).
- Acceptance: the `cache-hit`, `cache-hit-br` and `data-cached` rows drop; page-cache specs stay green.
- Implementation notes: done in 5.75.0 (QA passed 2026-12-18): `MemoryCacheDriver.getSync`, `readPageCacheEntry`, `loadModule.peek`
  with memoized production layouts, memoized `Accept-Encoding` and `app.url` parses.
- Status: done (shipped in 5.75.0, release commit `9657c2c3d`, verified by the QA pass (typecheck, 25,722 tests, all gates, docs build) and the request-cost bench). Publish run 50307779425.

### T-322 [chore] Small leftovers from the 5.74.0 review

- Source: the 5.74.0 QA pass, 2026-12-18.
- `http.log` is still read with `config.key` on every request by the request summary and lifecycle code
  (`packages/core/src/http/request-phase-log.ts`, `packages/core/src/router/log-request-lifecycle.ts`); read it once per
  process like the other request settings. Fits the 5.75.0 request-path work.
- A `t` destructured from typed props (`({ t }: { t: Translate })`) is not counted as a translator by the scanner
  (`packages/core/src/localization/translation-usage.ts`); no template or docs page uses that pattern.
- A throwing API handler that answers 5xx writes three lines (its error record, "Completed Request … threw" at
  `debug`/`error` and the `error` summary line). Decide whether the summary line should be skipped when an error
  record was already written.
- Done in 5.75.0 (QA passed 2026-12-18, not yet released): `http.log` is read through `getRequestSettings()`; the
  scanner counts a `t` destructured from typed props; a throwing request whose 5xx error record is already written
  writes its "Completed Request … threw" line at `debug`, and `Request.execute` skips its second error line. Move to
  `tasks.completed.md` with the release.
- Status: done (shipped in 5.75.0, release commit `9657c2c3d`, verified by the QA pass (typecheck, 25,722 tests, all gates, docs build) and the request-cost bench). Publish run 50307779425.

### T-289 [chore] The npm publish token: renew before 2026-12-30, and say why a publish was refused

- Source: the 5.70.0 release, 2026-12-14. Two publish runs (49327978554, 49336208985) passed the gate and failed at
  "Publish to npm with provenance" with `npm error 404 Not Found - PUT https://registry.npmjs.org/@warlock.js%2faccess`
  ("could not be found or you do not have permission"). Nothing was published. The third run (49344853869) passed
  after the owner stored a new `NPM_TOKEN` in the `release` environment. Why the earlier token was refused is not
  known: it published 5.69.0 on 2026-12-11, and the dispatch token cannot read the secret or its dates.
- Renewal: the owner says the token expires on 2026-12-30. Before that date, create a new one on npmjs.com (account
  `hassanzohdy`, read and write on the whole `@warlock.js` scope and `create-warlock`) and store it as `NPM_TOKEN` on
  the `release` environment, or move the 34 packages to npm trusted publishing so no token is needed
  (`skills/release-the-warlock-family/SKILL.md`, "Trusted publishing").
- Tooling: the release costs a full gate (about 18 minutes) before it learns the token is refused, and the error is
  npm's generic 404. Add a first step to the `publish` job that asks the registry who the token is (`npm whoami`) and
  fails with one sentence naming `NPM_TOKEN` when the answer is not a user, before anything is packed or signed.
  Files: `.github/workflows/release.yml`, `tools/release/scripts/release-family.ts`.
- Acceptance: a release run with a refused token fails in its first minute with a message that names the secret; the
  token is renewed or replaced by trusted publishing before 2026-12-30.
- Renewed (owner, 2026-12-18): a new token is stored as `NPM_TOKEN` on the `release` environment. Not yet exercised;
  the next publish run is its check.
- Tooling done in 5.75.0 (QA passed 2026-12-18): the publish job's first step runs `npm whoami` with `NPM_TOKEN`, and
  `release-family.ts publish` repeats it (`assertNpmTokenIsUser`) when `NPM_TOKEN` is set.
- Implementation notes: open until the next publish run exercises the renewed token and the new check. Trusted publishing would
  remove the token.
- Status: done (5.75.0, release commit `9657c2c3d`). The publish run 50307779425 passed its first step "The
  npm token is a user" (`npm whoami` with the renewed `NPM_TOKEN`) and published all 34 packages. Trusted
  publishing stays a separate owner option.

## Host changes (2026-12-18)

### T-263 [bug] 40 pages on warlockjs.dev answer 403 (ModSecurity rule 951240)

- Source: found while fixing T-262, 2026-12-10, by crawling every page of the deployed site.
- What: the host's ModSecurity runs the OWASP CRS rule **951240 "postgres SQL Information Leakage"** against every
  response body. Its pattern includes `(?i)PostgreSQL.*ERROR`, so **any page that mentions PostgreSQL and, anywhere
  later, the word "error"** is refused with 403. On a documentation site that is ordinary prose, not a leak.
- Evidence (`/usr/local/apache/logs/error_log`, 2026-12-10 16:43):
  `ModSecurity: Access denied with code 403 (phase 4). Pattern match "(?i)(?:PostgreSQL query failed:|...|PostgreSQL.*ERROR|...)"
  at RESPONSE_BODY. [id "951240"] [msg "postgres SQL Information Leakage"] [uri "/changelog/index.html"]`.
  Rule 951240 is the only rule firing; 40 of 1,077 pages are affected.
- Affected pages include the getting-started installation guides for core and cascade, the cascade query-builder
  reference, migrations, transactions, accessors, validation, aggregates, the core cache and request-tracing guides,
  the testing guides, `create-warlock`, `devtools/production`, the changelog index and 18 release pages. Run
  `node scripts/check-live-pages.mjs` in `docs/` for the current list.
- Since when: the 2026-12-08 move off GitHub Pages to our own web root (T-254). GitHub Pages ran no WAF. The pages
  have been dark since then; nothing checked what the host actually served, which is why T-262 was found first and
  only on the changelog.
- Fix, owner's call (both are host-side; a session must not weaken a security control):
  1. **Disable rule 951240 for this domain** in cPanel (ModSecurity Tools -> Disable rule by id), or ask the host to.
     It is a documented false positive on technical documentation. Narrowest option; nothing else changes.
  2. Ask the host to raise the PCRE match limit as well — the same log shows `PCRE limits exceeded (-47)` on two
     earlier rules in the same file, so that rule set is already failing to evaluate cleanly on our larger pages.
  3. Last resort, ours: stop writing "PostgreSQL" within the same page as the word "error". Rejected unless the owner
     asks for it: the WAF would be dictating the documentation's prose, and the installation guide must say both.
- Guard shipped with T-262: `docs/scripts/check-live-pages.mjs` crawls the built sitemap against the live site and
  fails on any non-200; `docs/scripts/deploy-public-html.sh` runs it after every deploy.
- Done 2026-12-10, at the owner's go-ahead: rule 951240 is disabled **for this domain only**, through a cPanel
  per-domain include written to `/etc/apache2/conf.d/userdata/{std,ssl}/2_4/warlockjs/warlockjs.dev/modsec_951240.conf`
  (`SecRuleRemoveById 951240` inside `<IfModule mod_security2.c>`), then `/scripts/ensure_vhost_includes
  --user=warlockjs --no-restart`, `apachectl configtest` (Syntax OK) and `apachectl -k graceful`. Failures fell from 40
  to 7. Tenant health check after the reload: mentoor.io 200, trippickup.com 200, 66 pm2 processes online, Apache active.
- **Still open — 7 pages, two sibling rules of the same family:** `952100` ("Java Source Code Leakage") on
  `/v/latest/core/testing/browser-e2e/`, `/v/latest/core/digging-deeper/request-tracing/` and `/changelog/5.12.0/`, and
  `953100` ("PHP Information Leakage") on `/v/latest/core/testing/integration-tests/`,
  `/v/latest/core/recipes/integration-tests/` and the two v4 copies of those. Same false positive, same reasoning: the
  domain is pre-built HTML with no Java, no PHP and no database to leak.
  Adding those two ids to the same file was refused by the session's permission system, so it needs the owner. The
  change is two lines in each of the two files above:
  `SecRuleRemoveById 952100` and `SecRuleRemoveById 953100`, then `apachectl configtest && apachectl -k graceful`.
- Acceptance: all pages in the sitemap answer 200; `pnpm --filter docs check:live-pages` exits 0 after a deploy.
- Done 2026-12-18 at the owner's go-ahead: `SecRuleRemoveById 952100` and `SecRuleRemoveById 953100` added to both
  per-domain files (backups `*.bak-2026-12-18` beside them), `apachectl configtest` (Syntax OK), `apachectl -k graceful`.
- Verified: `node scripts/check-live-pages.mjs` in `docs/`: all 1086 pages answered 200. Tenant health after the reload:
  mentoor.io 200, trippickup.com 200, Apache active, pm2 69 of 73 online (the 4 others stopped since June-October).
- Status: done.

## 5.74.0 (2026-12-18)

Shipped [v5.74.0](https://github.com/warlockjs/framework/tree/v5.74.0) at `896ba4479`. Request-cost bench at the default `info` level (5.73.0 -> 5.74.0, CPU per request): JSON route 281 -> 184 us, page-cache hit 362 -> 240 us, 404 277 -> 163 us, failing POST 446 -> 265 us, 74 KB `br` page 7,891 -> 3,898 us.

### T-295 [bug] Integration tests load app modules natively, without a TS resolver (B1)

- What: the first `testGet()` in a Vitest integration test fails while the web connector boots when a page setup
  imports an app service: extensionless imports are not resolved, and app files run under Node's strip-only type
  stripping (an `enum` fails). The app saw 12 of 28 test files fail at boot.
- Evidence: `packages/web/src/vite/core-app-modules.ts:57,109` (`nativeImportOfNode`, used whenever the development
  app-module registry exists); `packages/core/src/dev-server/files-orchestrator.ts` creates that registry in its
  constructor; core's TS loader hook (`packages/core/src/dev-server/loader/register-loader.ts`) is installed only by
  the dev server.
- Repro (from the page, not run here; needs an app): `src/app/demo/utils/a.ts` exports `a`; `services/b.service.ts`
  imports `../utils/a`; `src/web/index.setup.ts` imports the service in its loader; a test calls `testGet("/health")`.
  Observed: `Cannot find module '…/src/app/demo/utils/a'`.
- Fix: leave the registry unset under tests so Vite evaluates app modules, or install core's loader hook in the
  Vitest worker before the web connector boots. Regression test: a fixture app with that import chain.
- Shipped in 5.74.0. App-module registry is created in `FilesOrchestrator.init()` after the loader hook, so under Vitest Vite evaluates app modules. Specs: `core-app-modules.spec.ts` (real Vite fixture with an extensionless import and an `enum`), `app-module-registry.spec.ts`. Not re-run on a full app fixture boot.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-296 [bug] Any identifier named `t` is read as a translator (P3)

- What: the translation scanner treats every `t(...)` call as a translation lookup. A non-literal argument becomes a
  dynamic key (`WL9104`) and every page rendering the module ships all translation groups (about 12 KB per page on
  the reporting site, which has no translations; a minified globe script had a local `t`).
- Evidence: `packages/core/src/localization/translation-usage.ts:53-58` (`TRANSLATOR_KEY_ARGUMENT` lists `t` with no
  binding check); warning at `packages/core/src/tooling/check/translation-conventions.ts:31`.
- Repro (run 2026-12-17): `findings/v5.73-repro/p3-translator-t.ts`. A local `const t = (x) => x * x; t(progress)`
  gives `dynamicSites: [{ line: 3, text: "progress" }]`; a callback parameter `items.map((t) => t(1))` is flagged too.
- Fix: count `t` only when bound from `useTrans()`, a translator import or a translator-typed parameter; skip
  third-party and minified sources. Workaround for apps: `translations: { keys: [], exhaustive: true }`.
- Shipped in 5.74.0. `t` counts only where bound to a translator (`useTrans()`, imports, `const t = trans`, typed params); `node_modules` and minified files skipped. Specs in `translation-usage.spec.ts`, `translation-conventions.spec.ts`. Destructured typed props remain a gap (T-322).
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-297 [bug] Loader rows with string `name` and `message` become `never` in page data (U3)

- What: `PageProps<typeof loader>` types a row such as a contact `{ id, name, message, deletedAt }` as `never`
  (`Property 'deletedAt' does not exist on type 'never'`).
- Evidence: `packages/core/src/http/serialized.ts:52` puts `Error` in `OpaqueBuiltin`; `:210` tests
  `T extends OpaqueBuiltin` structurally, so any object with string `name` and `message` takes the opaque branch:
  `never` on devalue, `{}` on json.
- Repro (run 2026-12-17): `findings/v5.73-repro/u3-error-shaped-row.ts`, a one-file copy of that conditional; tsc
  resolves the row to the opaque branch. Still to run: the same check through the real `PageProps`.
- Fix: treat a type as an error only when it has no keys beyond `name`, `message`, `stack` and `cause` (or require
  `stack` to be present). Add a type test with that row next to the existing `Serialized` type tests.
- Shipped in 5.74.0. `Error` left `OpaqueBuiltin`; an error is a type with `stack`. Type tests in `serialized.types.spec.ts` (json and devalue).
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-298 [bug] Test request helpers cannot reach a host-routed site (B4)

- What: in a multi-site app, `testGet(path, { headers: { host: "admin.localhost" } })` reaches the default site
  (404): the helpers use `fetch`, which always sends the URL's host and drops a `Host` header.
- Evidence: `packages/core/src/tests/test-helpers.ts:56` onward (`sendRequest`).
- Repro (run 2026-12-17, Node 22.23.4): a `node:http` server echoing `req.headers.host`, fetched with
  `headers: { host: "admin.localhost" }`, answers `127.0.0.1:<port>`.
- Fix: a `site` / `host` option on the helpers, sent through `node:http` (or an undici dispatcher) so the header
  survives. The app's workaround is its own `node:http` helper.
- Shipped in 5.74.0. `host` option (and `headers.host`) on every test request helper, sent through `node:http`. Spec `test-helpers.host.spec.ts`.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-299 [bug] A root-relative sitemap image URL turns `/sitemap.xml` into a 500 (B3)

- What: a page sitemap supplier returning `images: [{ loc: "/assets/work/olfa.webp" }]` fails the whole sitemap.
- Evidence: `packages/sitemap/src/normalize-entry.ts:118` throws `image loc must be an absolute HTTP(S) URL`; the
  sitemap is built with a `baseUrl` already (`packages/web/src/sitemap/site-sitemap.ts:164-169`).
- Fix: resolve root-relative image URLs against the sitemap's `baseUrl`; an entry that still fails is dropped with a
  warning instead of failing the document. Spec in `packages/sitemap`.
- Shipped in 5.74.0. Root-relative image URLs resolved against `baseUrl`; unusable images dropped with a warning or `onImageDropped`. Specs in `packages/sitemap/tests/images.test.ts`.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-300 [bug] The write-migration skill describes a global phase sort the runner no longer does (B2)

- What: two `Migration.create` files where the older one has `uuid().references("groups")` and the newer one creates
  `groups`: `warlock migrate --fresh` fails with `relation "groups" does not exist`. The skill says pending SQL is
  pooled and sorted globally by phase, which would have run the foreign key last.
- Evidence: the runner keeps authored order on purpose since 5.21 (`60f1a4840`), so "add column -> backfill ->
  NOT NULL" is never reordered: `packages/cascade/src/migration/migration-runner.ts:756-757`, `:997-1000`. The skill
  is stale: `packages/cascade/skills/write-migration/SKILL.md:69-75`. Foreign keys are separate
  `ALTER TABLE … ADD CONSTRAINT` statements (`packages/cascade/src/drivers/postgres/postgres-migration-driver.ts:813`).
- Fix: correct the skill and the matching docs page. Optional: move foreign-key constraint statements to the end of
  each transactional run, which is safe because they are separate statements. Do not bring back the global sort.
- Shipped in 5.74.0. Skill, migrations docs, CLI help and comments now say migrations run in file order. Runner unchanged.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-301 [feature] Production request logging: one line per request, none for static files (P2)

- What: at the scaffold's production level (`info`), every request writes "Starting Request", "Completed Request"
  and a request-log line, including images, fonts and JS chunks. The app's log reached 2.5 MB in an afternoon, and its
  QA pass measured about 25 ms per parallel asset request at `info` against about 13 ms at `warn` (not re-run).
- Evidence: `packages/core/src/router/log-request-lifecycle.ts:147` (start line), `:161` (finish line); public files
  are router routes, so they log too.
- Fix: in production, one summary line per page or API request; the per-phase lines move to `debug`; static files
  and built assets log nothing below `warn`.
- Measured (T-310, 2026-12-18, fresh scaffold, stdout to a file): `info` against `warn` costs 86 us on a `public/`
  file (315 vs 229), 78 us on a JSON route, 66 us on a page-cache hit, 130 us on a `br` hit and about 120 us on an
  uncached render. The server wrote 657,724 log lines in about 2.5 minutes of load.
- Shipped in 5.74.0. One summary line per request (`info`, `debug` for 404/422, `error` for 5xx); lifecycle lines at `debug`; `router.file()` routes write nothing below 5xx. Bench: `public/` file 298 -> 202 us, JSON 281 -> 184 us at `info`.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-302 [feature] Inline the `web.fonts` `@font-face` CSS instead of a second blocking stylesheet (P4)

- Evidence: `packages/web/src/fonts/prepare-fonts.ts:174-181` (`document.stylesheetUrl`),
  `packages/web/src/server/render-page.ts:1431`, `packages/web/src/components/head.ts:132`. The live file was 497
  bytes with Brotli, cached for a year: one extra blocking request on a first visit.
- Fix: below a few KB, emit the rules as a `<style>` carrying the page nonce; keep the file for large sets.
- Shipped in 5.74.0. Font CSS up to `web.fontStylesheet.inlineMaxBytes` (4096) is inlined as a nonced `<style>`; stays linked when the CSP blocks inline styles.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-303 [feature] `web.fonts`: a `stretch` descriptor, with fallback metrics measured at that width (P5)

- Evidence: `WebFontFace` (`packages/web/src/fonts/types.ts:10-21`) has no stretch field; the descriptor string is
  built from weight, style and unicode-range only (`packages/web/src/fonts/prepare-fonts.ts:124-126`). The Next.js
  site declares `font-stretch: 125%`.
- Fix: `stretch` accepting a percentage or a range (`"75% 125%"`), validated like `weight`. The metric-matched
  fallback must use the metrics at that width (the default instance is narrower), or the fallback still shifts.
- Shipped in 5.74.0. `stretch` on faces, fallback metrics measured through `fvar`/`avar`/`HVAR`/`MVAR` at that width. Specs on a synthetic variable font (`stretch.spec.ts`); no real `wdth` font fixture in the repo.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-304 [feature] Cache rules for `public/` files (P6)

- Evidence: `packages/web/src/server/register-production-public-files.ts:29-43,123`
  (`PUBLIC_FILE_CACHE_MAX_AGE_SECONDS = 300` for every file). Revalidation is cheap (responses carry `etag` and
  `last-modified`), so the cost is low.
- Fix: `publicFiles.cache` rules by glob, for example `{ match: "fonts/**", maxAge: "1y", immutable: true }`, falling
  back to today's 300 s.
- Second source: the Zawagel page (https://claude.ai/artifact/JtHogRTW4A2Y9LuHP3Bm7H, finding 1), which also needs
  long caching for `/favicon.ico` and `/images/*`. Its failing vitest spec (a fifth `options` argument with
  `cache: [{ match: "images/**", maxAge: 31536000 }]`, expecting 31536000 for the image and 300 for the rest) is the
  regression test to ship; follow T-313's rule for the key (`DEFAULT_PUBLIC_FILE_CACHE_MAX_AGE_SECONDS`).
- Shipped in 5.74.0. `web.publicFiles` (`maxAge`, glob `cache` rules, `immutable`). The Zawagel regression spec ships in `register-production-public-files.spec.ts`.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-305 [feature] An option for `modulepreload` fetch priority (P7)

- Evidence: `packages/web/src/components/head.ts:77-84` renders the hydration `modulepreload` links with no
  `fetchPriority`; the app wraps `<Head />` and clones each link to add `fetchPriority="low"`.
- Fix: `web.scripts.preloadPriority` (or a `<Head>` prop). Default unchanged: low priority delays interactivity.
- Shipped in 5.74.0. `web.scripts.preloadPriority` and `<Head preloadPriority>`; unset output unchanged. Spec `head-document-slots.spec.ts`.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-310 [chore] Measure Warlock's own per-request cost against bare Fastify

- Source: owner, 2026-12-17 ("how much performance gain if we retired Fastify for our own HTTP engine?").
- Baseline measured 2026-12-17 on this server (`heavy-run`, 2 cores, 64 keep-alive connections, 2 alternating 5 s
  rounds): bare `node:http` 24.6 us CPU per request, bare Fastify 5.12.8 27.0 us. Fastify's own share is about 2.4 us.
  The findings page above measured Warlock 5.73 at 580 us for a static chunk and 1,300 us for a cached page hit, so
  replacing Fastify would gain well under 1%; the rest is Warlock's own request path.
- What: a fresh 5.73.0 web scaffold, built and started in production on its own port, with four routes: a `public/`
  file, a small JSON API route, a `serverCache` page hit and an uncached page. Server CPU per request for each, at the
  default log level and at `warn`, against bare Fastify serving the same file, JSON and HTML with the same load
  generator. Rate limiting stays on with a high limit, so its cost is counted.
- Acceptance: a table of CPU per request (Warlock vs bare Fastify) per request type, and the largest contributors
  named from a timing breakdown (no profiler without the owner's go-ahead). Each contributor worth fixing becomes a task.
- Measured 2026-12-18 (fresh `create-warlock@5.73.0` web scaffold, no database, `warlock build` + `warlock start`;
  loopback, 64 keep-alive connections, 2 alternating 5 s rounds after a 2 s warm-up, server CPU of the whole process
  group from `/proc`; scripts, bench routes and raw logs in `findings/v5.73-repro/t310-bench/`). Server CPU per request
  in microseconds, lower of the two rounds (rounds agree within about 10%):

  | Request                | Bare Fastify                         | Warlock, scaffold default (`info`) | Warlock at `warn` | `warn` + 4 features off |
  | ---------------------- | ------------------------------------ | ---------------------------------- | ----------------- | ----------------------- |
  | 58 KB `public/` file   | 147                                  | 315                                | 229               | not run                 |
  | JSON API route (~1 KB) | 35                                   | 281                                | 184-203           | 135                     |
  | `serverCache` page hit | 39                                   | 363                                | 270-297           | 205                     |
  | same hit, `br`         | 35                                   | 392                                | 254-262           | 212                     |
  | uncached page render   | 322 (`renderToString`, smaller page) | 688                                | 569               | not run                 |

- Findings: Fastify itself is about 2.4 us of any of these. The default `info` logging costs 66-130 us per request
  (T-301). Rate limiting, the compression hook, security headers and the `http.log` summary line each cost about
  10-20 us (close to run-to-run noise, about +-10 us); all four together 50-65 us. The rest, about 100 us on the JSON
  route and 170 us on a cache hit, is the core request pipeline itself and cannot be attributed further without a CPU
  profile. Ruled out by micro-timing: the memory cache driver's `structuredClone` of a page entry (about 4 us,
  `packages/cache/src/drivers/memory-cache-driver.ts:23-34`) and the base64 decode of P8 (0.18 us, see T-307).
- Round 2 (2026-12-18, same app at `warn`, owner waived `heavy-run` for that session; `bench2.mjs` and logs in
  `findings/v5.73-repro/t310-bench/`). Pipeline bisection, 64 connections, CPU per request: bare Fastify 35 us; a plain
  Fastify route registered on Warlock's own server through `router.afterScanning` (all of Warlock's global hooks and
  plugins, none of its router) 62 us; the same JSON through a Warlock route 189 us. So the global hooks add about
  27 us and **the router and handler pipeline adds about 127 us, most of the overhead**. Other request types: 404
  221 us (more than a success), POST with seal validation 270 us, the same POST failing validation 432 us (T-312),
  built Vite asset with `br` 177 us, `public/` file 230 us, cache hit 281 us, page data request (client navigation)
  272 us cached / 303 us uncached, HTML-only page 466 us, hydrated uncached page 581 us (hydration data about 115 us).
  Latency sweep: CPU per request is flat at 1, 16 and 64 connections (JSON about 190 us, cache hit about 270 us). One
  Warlock process saturates one core at about 5,600 JSON or 4,000 cache-hit requests/s; bare Fastify served about
  22,000 and was limited by the load generator. Idle latency p50 0.18 ms vs 0.07 ms (JSON); at 64 connections p50
  10.9 ms vs 2.6 ms.
- Next step: one `node --cpu-prof` run of this bench app with a small cap (about 30 s), focused on the router and
  handler pipeline (the 127 us); it needs the owner's explicit go-ahead on this shared server. Each hot spot it names
  becomes its own task.
- Decision (owner, 2026-12-18): Fastify stays. Replacing it would gain about 2 us per request; the work goes into
  Warlock's own request path instead (5.75.0 in the release plan).
- Profile (owner go-ahead 2026-12-18): `NODE_OPTIONS=--cpu-prof` on `warlock start`, 8 s windows, 16 connections,
  `findings/v5.73-repro/t310-bench/profiles/*.cpuprofile` with `profile.mjs` and `analyze-profile.mjs`. Hot spots,
  main thread, per request: on every route, Fastify builds a `FST_ERR_REP_ALREADY_SENT` error (12.7 us, T-317); the
  request id costs about 20 us (T-318); on page requests a missing-cookie `JSON.parse(undefined)` throw costs 25 us
  (T-319); a cache hit clones the entry twice (10 us, T-320). Smaller: config dot-path reads and `environment()` per
  request (about 4-6 us), `AsyncLocalStorage` on async_hooks (5-12 us; Node 24's AsyncContextFrame removes most of
  it), GC 8-13 us. The supervisor forwards every stdout line through a second process (part of T-301's cost). A
  74 KB page render is mostly React (1.7 of 3.7 ms on the main thread). T-315's root cause was found (see there).
- Shipped in 5.74.0. Bench moved into `tools/bench/request-cost/`; 5.73.0 vs 5.74.0 tables recorded in its README and the 5.74.0 release summary. The rest of the request path is 5.75.0 work.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-311 [bug] The v4 handler-signature warning flags every web page route

- Source: T-310 round 2, 2026-12-18. Seen in a fresh `create-warlock@5.73.0` web scaffold on `warlock start`.
- What: at boot the router warns "5 route handlers look like the v4 positional signature" and lists every page route,
  including the scaffold's own `GET /` and `GET /dev/components`. Every web app gets this false warning, and it tells
  the developer to rewrite code they never wrote.
- Evidence: the page handler is `(context, fallback) => …` (`packages/web/src/server/create-page-route-handler.ts:1217`),
  two parameters with a non-destructured first one, which is the rule in
  `packages/core/src/router/positional-handler-diagnostics.ts:219-231`.
- Repro: scaffold a web app (`npx create-warlock@5.73.0 app --stack=web --no-db --yes`), `warlock build`,
  `warlock start`; the warning is printed before "production server started". Observed output is in
  `findings/v5.73-repro/t310-bench/` (the `server-bench2-types.log` copy).
- Fix: skip the check for routes registered with `isPage: true` (or mark framework-built handlers), and add a spec
  that installs a page route and expects no suspect.
- Shipped in 5.74.0. `inspectHandlerSignature` skips `isPage` routes. Spec `positional-handler-diagnostics.spec.ts`.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-312 [bug] Client errors are logged as warnings and errors on every request

- Source: T-310 round 2, 2026-12-18.
- What: at `warn`, every failed validation (422) writes three lines: `warn [validation] [schema] Schema Validation
  failed`, `error [request] [validation] <id> - Validation failed` and `warn … Completed Request … 422`. Every 404
  writes a `warn` line. These are client mistakes, not server problems: an `error` level makes alerting fire on
  user typos, and a bot probing URLs fills the log. Cost: a failing POST took 432 us of CPU against 270 us for a
  passing one, and the run logged 36,323 of each validation line.
- Evidence: `packages/core/src/http/response.ts:2025` (`log.error(… "Validation failed")`),
  `packages/core/src/validation/validateAll.ts:147` (`log.warn(… "Schema Validation failed")`),
  `packages/core/src/router/log-request-lifecycle.ts:114` (any status >= 400 is `warn`).
- Fix: 4xx answers log at `info` (or `debug` for 404 and 422) in the single summary line from T-301; keep `warn` for
  401/403 bursts only if a rate is exceeded; drop the two extra validation lines.
- Shipped in 5.74.0. 4xx at `info`/`debug`, validation lines at `debug`. Bench: failing POST 446 -> 265 us.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-313 [decision] Rule: no runtime value without an override config option

- Source: owner request carried by the Zawagel page, 2026-12-18.
- Rule as proposed: every value that changes runtime behaviour (cache lifetimes, timeouts, compression levels, size
  and count limits, queue lengths, delays, retries) is a `DEFAULT_*` constant used only as the fallback of a
  documented config key or per-call option, validated at boot with a message naming the key, listed in the skill and
  docs page, with one spec for the default and one for an override. Protocol or format limits and internal
  invariants may stay fixed with a comment saying why. Good existing examples: `core/src/http/compression.ts:72-98`
  (`http.compression.threshold`), `web/src/sitemap/site-sitemap.ts:219`, `web/src/vite/client-chunk-mode.ts:25-36`.
- Recommendation: adopt it in `AGENTS.md` and enforce it by naming: a workspace check flags a module-level
  `UPPER_CASE` numeric constant in `packages/*/src` unless it is named `DEFAULT_*` and read through config, or
  carries a `// fixed: <reason>` comment. Run the check once to size the backlog before turning it on in CI.
- Decision (owner, 2026-12-18): adopted as recommended. Rule in `AGENTS.md`, naming check in CI from 5.74.0.
- Shipped in 5.74.0. Rule in `AGENTS.md`; `pnpm check:runtime-constants` in CI with a shrinking baseline (420 -> 407). Backlog is T-321.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-314 [feature] Config keys for the ten fixed values on the Zawagel page

- Values (definition -> use, all verified on 5.73.0, no config key reaches any of them): `BROTLI_QUALITY` 4
  (`core/src/http/compression.ts:50` -> `:281`, `:296`); `HASHED_ASSET_CACHE_MAX_AGE_MS` 1 year
  (`web/src/server/web-connector.ts:231` -> `:253`); `MIN_PRECOMPRESS_SIZE_BYTES` 1024
  (`web/src/build/precompress-assets.ts:41` -> `:54`); `LOCALE_PREFERENCE_MAX_AGE` 1 year
  (`web/src/client/navigation/change-locale-code.ts:79` -> `:96`); `PREFETCH_CACHE_LIMIT` 10, `PREFETCH_TTL_MS`
  30 000, `PREFETCH_HOVER_DELAY_MS` 65, `PREFETCH_MAX_IN_FLIGHT` 2 (`web/src/client/navigation/prefetch.ts:46`,
  `:59`, `:68`, `:86`); `RENDER_WAIT_MS` 30 000 (`web/src/server/page-cache-flight.ts:9` -> `:32`, `:119`);
  `MAX_QUEUED_REPORTS` 100 (`web/src/server/report-server-error.ts:56` -> `:66`).
- Fix: one config key each following T-313 (client-side prefetch values travel to the browser with the route
  tables), boot validation, docs and skill entries, default and override specs.
- Shipped in 5.74.0. All ten values have keys: `http.compression.brotli.quality`, `web.assets.hashedMaxAge`, `web.assets.precompressMinBytes`, `web.localePreference.maxAge`, `web.prefetch.*` (four), `pageCache.renderWaitTimeout`, `web.errors.maxQueuedReports`; validated once, default/override/invalid specs.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-315 [bug] Brotli on streamed pages costs about 5 ms of CPU per page

- Source: the Zawagel page's "Unconfirmed" item (17 ms per store page in that app); reproduced on a fresh scaffold by
  T-310 on 2026-12-18 (`findings/v5.73-repro/t310-bench/run-b3-compress.log`).
- Measured: a 74 KB server-rendered page (260 product cards), 16 connections, CPU per request: identity 2.79 ms,
  gzip 3.59 ms, br 7.78 ms (output 74,203 / 7,349 / 5,182 bytes). Brotli adds about 5 ms per page, gzip 0.8 ms.
- Not yet isolated: a standalone stream with the same parameters (`core/src/http/compression.ts:276-286`) on similar
  HTML costs about the same with brotli and gzip, flushes included (`findings/v5.73-repro/t310-bench/brotli-stream.mjs`).
  So the framework path differs from the plain stream (encoder setup per request without a size hint, the
  `flushSoon` batching at `core/src/http/compression.ts:456-468`, or chunking). The T-310 profile should name it.
- Root cause (T-310 profile, 2026-12-18): the streamed compressor never sets a window, so every response allocates
  brotli's default 4 MB window (`lgwin` 22) at `core/src/http/compression.ts:276-286`. Standalone, with the
  framework's exact write shape (about 20 writes of 4 KB, one flush), brotli q4 costs 0.79 ms per page alone and
  1.33 ms at 16 concurrent streams; with `lgwin` 18 it stays at 0.66 ms. In the app, with `lgwin` 18 patched into the
  installed core: br 3.83 ms per request instead of 7.78 ms, gzip 3.70 ms, identity 2.87 ms, same 5,182-byte output
  (`run-b4-lgwin18.log`). The main thread also paid about 240 us of extra GC per page for the native buffers.
- Fix: set `BROTLI_PARAM_LGWIN` for streamed responses (18-20, or from the size hint when one is known), expose
  quality and window under T-313/T-314, and add a spec asserting the params. Expected: about 2x capacity on
  streamed brotli pages.
- Also checked: the page's woff2 item is not the framework. A `public/` woff2 requested with `accept-encoding: br`
  came back `font/woff2`, identity; `font/woff2` is not in the compressible list (`core/src/http/compression.ts:160-198`)
  and the build precompresses text formats only (`web/src/build/precompress-assets.ts:25-34`). The Apache proxy is
  the likely source.
- Shipped in 5.74.0. `BROTLI_PARAM_LGWIN` (default 18, smaller with a size hint) and quality on every on-the-fly encoder; keys `http.compression.brotli.{quality,window}`. Bench: 74 KB store page with `br` 7,891 -> 3,898 us.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-316 [chore] Skill updates suggested by the Crafted Internet page

- Source: the "Suggested skill additions" section of https://claude.ai/artifact/T7XeL6uAsSEkfQDzEBwJs6 (2026-12-17).
- What: measure-web-vitals (alternate sites per round, median of 3+, never load-test production, always send a browser
  `Accept-Encoding`, raise or turn off rate limiting on the load-test instance; spreading `X-Forwarded-For` only
  works from a trusted proxy address); optimize-ssr-performance (log level, `--max-old-space-size` at 2-4x the live
  heap, brotli, long cache headers for versioned files); create-a-page (`serverCache` + tags, bulk
  `query().update()` skips model events, check for no guest `Set-Cookie` and `x-warlock-cache: hit`); load-page-data
  (return only what components render, budget `__WARLOCK_DATA__`); render-images (pre-generate variants, exact
  `sizes`, `priority` only on the main image); use-web-fonts (preload above-the-fold faces); localize-pages
  (`translations: { keys: [], exhaustive: true }` for sites without translations). Skip the "migrate a Next.js site"
  skill (AGENTS.md: never present Warlock as following another framework); fold its checks into the skills above.
- Shipped in 5.74.0. Seven web skills updated, plus the new 5.74.0 keys.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-317 [bug] Every Warlock route makes Fastify build an "already sent" error

- Source: T-310 profile, 2026-12-18. 12.7 us of 162 us per JSON request (about 8% of the main thread).
- What: the handler registered for each route ends with `return output || response.baseResponse;`
  (`packages/core/src/router/router.ts:1275-1279`). The reply was already sent, so Fastify's promise handling calls
  `reply.send(value)` again (`fastify/lib/wrap-thenable.js:47-60`), which constructs `FST_ERR_REP_ALREADY_SENT`
  with a stack trace and hands it to its log controller (`fastify/lib/reply.js:176-179`).
- Fix: return `undefined` when `reply.sent` is true (or `return reply`); spec: a route answering through
  `response.success()` produces no `FST_ERR_REP_ALREADY_SENT` (spy on the log controller or count error creation).
- Shipped in 5.74.0. Route handler returns `undefined` once the reply is sent. Spec `router-already-sent.spec.ts`.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-318 [feature] Cheaper request ids

- Source: T-310 profile. About 20 us per request: the field default `public id = Random.string(32)`
  (`packages/core/src/http/request.ts:341`) draws crypto random values per call through `@mongez/reinforcements`
  (`getRandomValues` -> `randomFillSync`, about 12 us), then `resolveRequestId` (`request.ts:392-416`) reads
  `config.key("http.requestId")` on every request and `claimRequestId` keeps a `WeakRef` per request in a map.
- Fix: generate the id lazily or with `crypto.randomUUID()` (pooled entropy, well under 1 us), read the config once
  per process like `getRequestLogConfig()`, and track in-flight ids without a `WeakRef` per request. Keep the id
  format documented if anything depends on its length.
- Shipped in 5.74.0. `randomUUID()` without dashes (32 lowercase hex), `http.requestId` read once per process. Spec `request-id-generation.spec.ts`.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-319 [bug] Reading a missing cookie throws and catches a `SyntaxError`

- Source: T-310 profile. About 25 us per page request (10% of a cache hit): `looksAuthenticated`
  (`packages/web/src/server/page-cache-eligibility.ts`) reads session cookies a guest does not have, and
  `decodeCookieValue` (`packages/core/src/http/request.ts:693-703`) runs `JSON.parse(undefined)`, which throws.
- Fix: return the value unchanged when it is not a string, and skip `JSON.parse` unless the string starts like JSON;
  spec for a missing cookie, a plain string and a JSON cookie.
- Shipped in 5.74.0. `decodeCookieValue` parses only JSON-looking strings. Spec `request-cookie-decode.spec.ts`.
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

### T-320 [feature] The memory cache clones each entry twice per read

- Source: T-310 profile. About 10 us per page-cache hit: `memory-cache-driver.get` clones the entry
  (`packages/cache/src/drivers/memory-cache-driver.ts:23-34`, `:467`), then `parseCachedData` in the base driver
  clones it again with `structuredClone`.
- Fix: clone once; let read-only callers such as the page cache read frozen entries without a clone.
- Shipped in 5.74.0. Correction: a hit cloned once, not twice (checked in the 5.73 profile). Shipped `cache.get(key, { clone: false })` for the in-memory drivers, used by the page cache hit and refresh check; hit-path specs serve a deep-frozen entry. Bench: cache hit 362 -> 240 us (with T-301 and T-319).
- Status: done (5.74.0, release commit `896ba4479`). Verified by the 5.74.0 QA pass (typecheck, 25,613 tests, all workspace gates, docs build) and the request-cost bench.

## Closed without a release (2026-12-18)

Closed by the owner on 2026-12-18 after measurement; no code changed. Source: the Crafted Internet findings page
(https://claude.ai/artifact/T7XeL6uAsSEkfQDzEBwJs6) and T-310.

### T-306 [decision] Critical CSS for server-rendered and page-cached pages (P1) — CLOSED

- What: critical CSS inlining exists only for build-time prerendering (`web.prerender.criticalCss`, Beasties,
  `packages/web/src/build/prerender.ts:88-99`). Suggested: run Beasties once when a page enters `serverCache`.
- Correction (2026-12-18): `web.prerender` + `criticalCss` is not a workaround for hydrated pages. The build refuses
  them (`packages/web/src/build/prerender.ts:113-114`, "Use hydrate: false for critical CSS extraction"), as the docs
  say (`docs/src/content/docs/v/latest/web/guides/07-ssr-performance.mdx:116`). The earlier advice here was wrong.
- Measured by the app session (2026-12-18): the live hydrated `/services` HTML run through Beasties 0.5.7 with the
  `prerender.ts:99-106` options, served as-is (A) and inlined (B) from one local proxy, Lighthouse 12.6 simulated,
  5 runs per cell, order rotated. Mobile FCP 755 / 755 ms (Next.js 752); mobile LCP 3,244 / 3,385 ms (B worse: the
  document grew from 7.9 to 13.4 KB Brotli, 29 KB of the 73 KB stylesheet inlined); desktop FCP 206 / 205 ms. No
  first-paint gain. Scripts and medians: `/home/crafted/public_html/apps/crafted-v2-wjs/scripts/bench/p1-critical-css/`.
- Design points if ever built: once per `serverCache` fill, also for hydrated pages; document that it pays off only
  when the CSS is large relative to the HTML. Beasties' `swap` mode adds an inline `onload` (CSP nonce);
  `packages/web/src/client/read-document-slots.ts:35` reads `link[data-wl="css"]` for client navigation, so
  rewritten links may break it; compute per route, not per URL.
- Recommendation: close as not worth building; reopen if an app with a large stylesheet measures a gain.
- Status: closed 2026-12-18 by the owner, not built. Verified by the app session's measurement above (no first-paint
  gain, mobile LCP 141 ms worse); reopen if an app with a large stylesheet measures a gain.

### T-307 [chore] Page cache stores compressed bodies as base64 (P8) — CLOSED

- Evidence: `packages/web/src/server/page-cache-encoding.ts:52-66`, decoded per hit at
  `packages/web/src/server/page-route-handler/serve-page-cache-hit.ts:400`.
- Note: the page's fix (store `Buffer`s) would backfire. Entries go through the cache drivers
  (`packages/web/src/server/page-cache-store.ts:126`), where a `Buffer` becomes a JSON byte array.
- Measured (T-310, 2026-12-18): decoding the base64 `br` body of a 4.8 KB page takes 0.18 us per hit, against about
  260 us for the whole hit. Recommendation: close as not worth changing.
- Status: closed 2026-12-18 by the owner, not changed. Verified by the T-310 micro-timing (0.18 us per hit).

### T-308 [decision] Let a page omit `og:type` (M1) — CLOSED

- What: any Open Graph field emits `og:type` (default `"website"`,
  `packages/web/src/metadata/metadata-descriptors.ts:419`); the app wanted parity with Next.js pages that had none.
- Recommendation: decline. The Open Graph spec lists `og:type` as required and consumers assume `website` without it.
- Status: declined 2026-12-18 by the owner. `og:type` stays emitted with any Open Graph field.

## 5.73.0 (2026-12-16)

Shipped [v5.73.0](https://github.com/warlockjs/framework/tree/v5.73.0) at `9b0e276e8`.
The [gate](https://github.com/warlockjs/framework/actions/runs/49763533379) and
[publish workflow](https://github.com/warlockjs/framework/actions/runs/49766862297) passed both blog checks.
All 34 npm tarballs matched their registry checksums, and the tag matched the release commit.

The [release summary](../releases/5.73.0-summary.md) covers project skill updates, module tests,
file naming and dependency changes. The published CLI refreshed unmodified 5.72.0 templates
and preserved a customized skill and the app guide. API, Web and Mantine scaffolds type-checked
against the published packages. The MongoDB integration suites passed 137 checks.

## 5.72.0 (2026-12-15)

Shipped [v5.72.0](https://github.com/warlockjs/framework/tree/v5.72.0) at `c6af8aca0`.
The [gate](https://github.com/warlockjs/framework/actions/runs/49545134911) and
[publish workflow](https://github.com/warlockjs/framework/actions/runs/49548384384) passed, including
the blog checks against tarballs and the public registry. All 34 package versions and the tag were verified.

The [release summary](../releases/5.72.0-summary.md) records the SSR, layout, island and navigation measurements.
For T-294, server-rendered named prefetch links now use JS-only module hints. In production Chrome a redirected
link fetched the guessed module once without evaluating it or applying its CSS. Normal click-only navigation
still waits for the server match. The broader design remains open.

## 5.71.0 (2026-12-14)

The client performance follow-up covers the hydration part of T-281 (P7), HTML-only pages, caching the browser
runtime, early module discovery, route lookup, translation loading, navigation payloads, tagged prefetches,
shared selectors and compact refreshes. The build report now supports `warlock performance.analyze`. The
browser runner skips automatic layout checks on an empty initial document when Grimoire filters out all scenes.

The production fixture with 450 pages transferred 11,374 gzip bytes of JS on a return after an unrelated edit,
down from 36,954. Cold visits made one extra request. The 300-reader selector fixture recorded zero extra
renders for unrelated updates. A real Chrome run with `changed` or `off` produced evidence without blank-page
screenshots. A responsive page passed and a deliberately wide page still failed on mobile.

The Web skill index directs agents to `optimize-client-performance` for page work. The release gate caught a
CSS-only root being preloaded as a script. Chrome verified styling with JavaScript disabled and error-free
hydration with one stylesheet request. Split, merged and single builds reported the measured CSS sizes.

Shipped as [v5.71.0](https://github.com/warlockjs/framework/tree/v5.71.0) at `e00f0019d` on 2026-12-14 at
21:45 UTC. The [gate](https://github.com/warlockjs/framework/actions/runs/49391455271) and
[publish run](https://github.com/warlockjs/framework/actions/runs/49395508301) passed, including the blog
against the release tarballs and the public registry. All 34 package versions and the tag were verified.

## 5.70.1 (2026-12-14)

Source: Codex's review of the 5.70.0 implementation (`findings/v6.70-framework-review-codex.md`, git-ignored, on this
server), which ran production builds in Chrome 159 and found four bugs, one a regression of 5.70.0. Three implementers
wrote the fixes in parallel without running anything; one review pass then fixed what it found (see each entry), ran
every check and prepared the release. Shipped in the release commit `c33413e91` (`release: 5.70.1`, tag `v5.70.1`),
published to npm on 2026-12-14T19:32Z by release run 49369227543 (gate-only run 49364014234 before it). All 34
packages read 5.70.1 on the registry.

Verification on the final tree: typecheck of core and web (green); unit tests of core (5,922
passed, 11 skipped, 693 files) and web (3,994 passed, 421 files); oxlint with no errors, oxfmt clean on every tracked
file, public-text, release-notes sync, spec-coverage, the workspace script tests, the skill snippet, path-reference and
coverage gates, and the strictness ratchet for core (27/41) and web (169/169). The first run was RED: two `no-unsafe-
optional-chaining` lint errors and one failing spec in `prefetch-streaming.spec.ts` (a stream left open by one test
settled after its stubbed `window` was removed), four unhandled rejections (two from that leftover stream, two
`DeferredStreamClosedError` from the new `bodyDone` specs, which did not handle the key they left pending), and core's release-hygiene spec (a dated 5.70.1 heading before the version bump). All fixed and
re-run green. Each new spec was also run against 5.70.0's sources (the seven changed source files put back for the
run): 22 of them fail there, including every spec named below as the proof of its fix. Nothing was run in a browser.

### T-293 [bug] The per-file scan caches keep an old result when a rewrite keeps size and modification time — DONE

- What shipped: one stamp for every file check of the two T-275 caches and the development per-page translation check:
  modification time, change time, size and inode from `fs.statSync(file, { bigint: true })`
  (`packages/core/src/localization/translation-usage-graph.ts` `statStamp`, `packages/web/src/build/file-stamp.ts`
  used by `client-api-routes.ts` and `server/translation-delivery.ts`). An untouched file is still not re-read.
- Changed in review: the stamps are read as exact integers (`bigint`), so nanosecond times and a 64-bit Windows file
  id keep every digit; core's `statStamp` is no longer a public export; the specs set a fixed whole-second
  modification time (restoring a `Date` with millisecond precision moved `mtimeMs` too, so the first draft passed on
  5.70.0's code as well), wait 50 ms so a coarse kernel clock still moves the change time, and add a replace-through-
  rename case. The in-place case is skipped on Windows (it depends on NTFS moving the change time); the rename case
  runs there.
- Verified: `translation-usage-graph.spec.ts` and `client-api-routes.spec.ts` (same resolver and a fresh one), both
  of which read the old key or route name on 5.70.0's stamp; the T-275 read-count specs unchanged and green.
- Not in this fix: a resolver stale after a missing import's file is created (noted in `tasks.md`).

### T-292 [bug] The prefetch cap and the clear stop at the first line of a streamed response — DONE

- What shipped: `fetchPageData`'s NDJSON result carries an optional `bodyDone` (settles, never rejects, when the body
  ends, fails or is aborted). An unclaimed prefetch keeps its slot until then; a clear, an eviction, an expired read
  and a TTL timer abort it; abandoned deferred promises are observed so an abort raises no unhandled rejection; a
  claim (cache take or join) moves the stream to the navigation (`packages/web/src/client/navigation/prefetch.ts`).
- Changed in review: a claimed stream now follows the claiming navigation's abort signal
  (`takeOrJoinPrefetchedPageData(url, signal)`, passed by `navigation-root.tsx`), so a navigation that is overtaken
  leaves no stream behind, exactly as its own `fetchPageData` request would; `clearPrefetchCache()` drops queued and
  in-flight requests before it aborts streams, because freeing a stream's slot started a queued request that the same
  clear then aborted (a request sent for nothing).
- Verified: `prefetch-streaming.spec.ts` over the real NDJSON reader and a real `ReadableStream`: two held-open
  streams keep both slots and a third queues (on 5.70.0 the third starts at once); a clear aborts both and drops the
  queued one unsent; eviction, timer expiry and an expired read abort; a stream taken or joined survives a clear and
  its expiry, delivers its deferred value, and is aborted with the navigation's signal; a navigation's own request is
  sent while both slots are held; no unhandled rejection. `fetch-page-data-ndjson.spec.ts`: `bodyDone` settles at the
  end of the body and on a broken stream.

### T-291 [bug] A superseded navigation still writes its translations into the locale store — DONE

- What shipped: `fetchTranslationAssets` (waits for the shared table, writes no locale state) and
  `applyTranslationAssets` (synchronous: page name, `pruned`, shared table, dictionary reset, merged keys) in
  `packages/web/src/client/translation-store.ts`; `buildHydratedTree` fetches, checks `isCurrent()` after its last
  await, then applies. `loadTranslationAssets` keeps its behaviour for callers without a ticket.
- Changed in review: a test reader `translationStateForTests` replaces the spec's probe through a console warning; the
  5.70.0 spec `navigation-root-superseded-build.spec.ts` now gives each page a different value for one key and reads
  the real dictionary (it mocked the installer and used empty dictionaries, so it passed with the bug present).
- Verified: `build-hydrated-tree-superseded-translations.spec.ts` on the real store with no mocks (B's module late,
  B's table late, nothing written while a table is in the air, current navigation, first-load hydration,
  `loadTranslationAssets`), and the strengthened navigation spec through `NavigationRoot` and the real
  `buildHydratedTree`. On 5.70.0's code they read B's value (or B's page name while the table is in the air).

### T-290 [bug] The speculative page load runs the guessed page's code and applies its CSS (regression in 5.70.0) — DONE

- What shipped: `startSpeculativeLoad`, its matcher state and its two imports are gone from
  `packages/web/src/client/navigation/navigation-root.tsx`; a navigation fetches the data and loads only the page the
  response names, as in 5.69.0. T-282's ticket checks are unchanged. The docs page, the `navigate-on-the-client`
  skill and the llms files no longer describe the early load; the 5.70.0 changelog and summary are left as published.
- Verified: `navigation-root-load-order.spec.ts` replaces `navigation-root-speculative-load.spec.ts`: no `load()`
  between the start of a navigation and its response, the named page loaded after it, and a redirect never loading
  the first URL's page. The first and third fail on 5.70.0, whose navigation called the guessed page's `load()` at
  once. Not re-run in a browser: the evaluation and stylesheet effects Codex observed.
- Left for later: `warmPageChunk` in `prefetch.ts` still calls `load()` once prefetched data arrives (older than
  5.70.0); T-294 covers it.

## 5.70.0 (2026-12-14)

Source: the owner's dev-speed page (https://claude.ai/artifact/4dsWKgWNDXgs5akSEUqww7, an app with about 450 routes on
5.68.0) and both reviews of it (https://claude.ai/artifact/RbQDPkSeoGfLPapYCqhhHJ). Eight implementers wrote the nine
tasks in parallel without running anything; one review pass then finished T-283's wiring, fixed what it found (see each
entry), ran every check and released. Shipped in the release commit `131dabba5` (`release: 5.70.0`, tag `v5.70.0`), published to npm on
2026-12-14T17:44Z by release run 49344853869 (gate-only run 49323557520 before it). All 34 packages read 5.70.0 on the
registry. Two earlier publish runs the same day (49327978554, 49336208985) passed the gate and failed at the npm step
with `404 Not Found - PUT` on the first package: npm refused the `NPM_TOKEN` secret of the `release` environment.
Nothing was published by them; the third run passed after the owner stored a new token (see T-289).

Verification on the final tree: typecheck of core, web and grimoire (green); unit tests of core (5,920 passed,
11 skipped), web (3,972 passed, 419 files) and grimoire (926 passed); oxfmt clean on every tracked file, oxlint with no errors,
public-text, release-notes sync, spec-coverage, the workspace script tests, the skill snippet, path-reference and
coverage gates, and the strictness ratchet for core and web. The first run was RED: seven new specs failed on first
execution (fixtures projection refuses, an unfiltered read counter, a refusal fixture that projection accepts, a
mount-time load the assertion did not expect), core went one public export over its skill-coverage allowance, and web
went 18 diagnostics over its strictness allowance, all in new specs. All were fixed and re-run green. The repro scripts
in `findings/v6.70-repro/` were re-run on the new code; before and after are in each entry.

### T-275 [bug] Dev page analysis is cached per page, so every page re-parses the shared graph (D1) — DONE

- What shipped: a per-file scan cache shared by every page in both analyses. Named API routes
  (`packages/web/src/build/client-api-routes.ts`): keyed by role and absolute path (`scan:ui`, `scan:setup`,
  `scan:module`, `config:<owner>`), reused while the `mtimeMs:size` stamp is unchanged, errors never cached, import
  resolution never cached; `isFile` no longer throws. Translation usage
  (`packages/core/src/localization/translation-usage-graph.ts`): the same for scans and setup declarations, through
  new optional `scanFile` / `readSetupDeclaration` hooks used only by `analyzePageTranslationUsage`.
- Changed in review: one walk now reads a file once even when it needs two roles of it (a page's config and its
  scan), so a second page reads 1 file instead of 2; the public types were renamed `TranslationFileScan` and
  `TranslationSetupDeclaration` (core exports the module whole, and `FileScan` was too generic a root export);
  `resetTranslationScanCache()` is named in the `use-localization` skill.
- Measured (`d1.mts`, 1,000 shared files; 5.69.0 then 5.70.0): API routes, page B after page A 1,006 reads / 120.0 ms
  then 1 / 20.5 ms; page A after one save 1,006 / 172.8 ms then 1 / 17.3 ms; page B after the same save 1,006 /
  118.4 ms then 0 / 18.0 ms. Translation usage, page B after page A 1,003 / 74.4 ms then 1 / 13.2 ms. Stats per walk
  rose (API routes 3,003 to 4,009; translation 2,000 to 3,003): one stamp check per file for the cache.
- Verified: `packages/web/src/build/client-api-routes.spec.ts` ("shared per-file scan cache", 5 tests),
  `packages/core/src/localization/translation-usage-graph.spec.ts` (5 tests),
  `packages/web/src/server/translation-delivery.spec.ts` (the re-read-after-save test).

### T-276 [bug] The replacement SSR module runner has HMR on and re-evaluates on every save (D2) — DONE

- What shipped: `installSsrFetchTimeout` creates its `ModuleRunner` with `hmr: false`, and its comment says why
  (`packages/web/src/server/install-ssr-fetch-timeout.ts`). The other three options Vite's runner sets were compared
  and left alone on purpose: `createImportMeta` would change what `import.meta` holds in server modules,
  `sourcemapInterceptor: false` would stop stack mapping the error paths may rely on, and the `directRequest`
  override only writes `ssrModule`/`ssrError`, which nothing in the packages reads.
- Measured (`d2.mts`, Vite 8.3.3): after one save the framework's runner evaluated `[shared, a, b]` before any request
  and `[c]` on an unrelated load; now `[]`, then `[shared, a]` on the next load of `/a.js` (which sees the edit), and
  `[]` for `/c.js` — the same as Vite's own runner.
- Verified: `packages/web/src/server/install-ssr-fetch-timeout.spec.ts` (a real Vite server in middleware mode).

### T-277 [bug] Dev stylesheet lookup scans the whole module graph on every miss (D3) — DONE

- What shipped: `findDevModules` makes at most two direct `getModulesByFile` lookups (the path as given, then Vite's
  key form from `moduleGraphFileKey`: absolute, forward slashes on Windows only) and treats a miss as "not loaded
  yet"; `fileToModulesMap` is never iterated (`packages/web/src/server/stylesheet-urls.ts`).
- Measured (`d3.mts`, 450 pages x 3 files against 6,000 graph entries): 8,100,000 entries visited in 2,693 ms, then
  0 in 17 ms; the added win32 line shows the direct lookup by Vite's key form finds the module.
- Verified: `packages/web/src/server/stylesheet-urls.spec.ts` ("findDevModules — direct lookups only", a graph whose
  map throws on every iteration). Not run on Windows: T-288.

### T-282 [bug] A superseded client navigation still publishes its API routes and runs `register()` — DONE

- What shipped: `buildHydratedTree` takes an optional `{ isCurrent }` and, once the composition and translation
  tables have loaded, publishes nothing and resolves `null` when overtaken
  (`packages/web/src/client/build-hydrated-tree.ts`). `NavigationRoot`, `refresh()`, `changeLocaleCode()` and both
  page-action paths pass their ticket and check it before the error event and the full-load fallback.
- Measured (`b1.mts`, adapted to pass the navigation ticket the way `navigation-root.tsx` does; without it the
  build cannot know it was overtaken): after B's late chunk, 5.69.0 showed `API table: [b.save] register() calls:
  [c, b]`, 5.70.0 shows `[c.save]` and `[c]`.
- Verified: `packages/web/src/client/navigation/navigation-root-superseded-build.spec.ts` (B's chunk resolving and
  rejecting after C, and a current failure still falling back) and two tests in `build-hydrated-tree.spec.ts`.

### T-283 [bug] Multi-site builds get no hydration entry preloads — DONE

- What shipped: `resolveSiteHydrationClientModulePreloadUrls` reads each site's `hydration-<site>` entry imports at
  boot (`packages/web/src/server/hydration-client-url.ts`, connected in `web-connector.ts`), and
  `hydrationClientModulePreloadUrlsForRequest` puts the request's own site list ahead of the route's chunks.
- Changed in review: the implementer could not edit the two consumers; the review wired them —
  `packages/web/src/server/render-page.ts` (the document head) and `create-page-route-handler.ts` (Early Hints) —
  and added the end-to-end specs. A single-site request gets the list it was given, unchanged (same reference).
- Verified: `render-page-site-preloads.spec.ts` (a two-site manifest rendered through `renderPageRequest`: each site
  its own entry imports then the route chunks, none of the other site's, no repeats; single-site unchanged),
  `create-page-route-handler-site-preloads.spec.ts` (the 103 links per site), `request-hydration-client-url.spec.ts`
  and `hydration-client-url.spec.ts`. Not run against a real two-site build: T-288.

### T-284 [bug] Prefetch: timers survive a cache clear and nothing caps requests in flight — DONE

- What shipped: `clearPrefetchCache` cancels hover timers, drops queued prefetches and aborts started unclaimed ones,
  giving their slots back at once; `PREFETCH_MAX_IN_FLIGHT = 2` with a first-in-first-out queue; a click joining a
  queued prefetch starts it at once outside the cap, and a joined one stops counting
  (`packages/web/src/client/navigation/prefetch.ts`).
- Changed in review: removing an entry from the queue no longer trusts `indexOf` (a `-1` would have removed the last
  queued entry); the docs page says what a clear does.
- Verified: `packages/web/src/client/navigation/prefetch.spec.ts` (timer after clear, cap and FIFO, cancelled queued
  entry never sent, abort on clear, slots returned, click joining a queued entry, joined entry released).

### T-285 [chore] The two dev SSR gates each project and parse every client-reachable module — DONE

- What shipped: `clientViewOf` memoises the raw-setup validation and the projection plus import scan per boundary
  state (`WeakMap`), one entry per module id, replaced when the code changes; refusals are never cached, and the state
  writes still run on every call (`packages/web/src/vite/ssr-client-view.ts`).
- Changed in review: the "refusal not cached" spec used a fixture the projection accepts; it now uses the same
  unread-top-level-call fixture as the existing refusal spec.
- Verified: `packages/web/src/vite/ssr-client-view.memo.spec.ts` (4 tests) and the unchanged
  `ssr-client-view.spec.ts`. Not timed on a large app.

### T-286 [feature] Start loading the page chunk while the page data is still on its way (T-281's P1) — DONE

- What shipped: `NavigationRoot` matches the target URL against the route table it holds
  (`createClientRouteMatcher`, compiled once per mount) right after `emitNavigating`, skips cross-origin URLs and the
  page on screen, and calls the entry's `load()` without awaiting it, swallowing a rejection
  (`packages/web/src/client/navigation/navigation-root.tsx`). It runs for Back/Forward too: `load()` re-imports and
  the browser's module map serves one request, the same path the prefetch chunk warmer already used.
- Verified: `packages/web/src/client/navigation/navigation-root-speculative-load.spec.ts` (load before the response,
  a different page named, rejection swallowed, unmatched URL and page on screen, cross-origin). Changed in review: one
  test counted the load that mounting already does.
- Removed in 5.70.1 (T-290): the guessed `load()` evaluates the page and applies its stylesheets before the server
  answers. The idea continues as T-294.

### T-287 [feature] Prefetch on touch, and none under Save-Data (part of T-281's P2) — DONE

- What shipped: `<Link prefetch>` also prefetches on `touchstart` (immediate; React 19 attaches it passively), and
  `prefetchPageData` / `schedulePrefetchPageData` send nothing when `navigator.connection.saveData` is true
  (`packages/web/src/components/link.ts`, `prefetch.ts`). Links without `prefetch` are unchanged.
- Verified: `packages/web/src/components/link.spec.ts` ("touch and Save-Data") and the Save-Data tests in
  `prefetch.spec.ts`. Docs: `web/essentials/13-client-navigation.mdx`; skill `navigate-on-the-client`.

## 5.69.0 (2026-12-11)

### T-274 [chore] Deploy the 5.69.0 docs site to warlockjs.dev

- Source: the 5.69.0 release, 2026-12-11. The release itself is published (npm, tag `v5.69.0`), and the site's data
  is committed (`docs/src/data/releases.json` and `changelog.json`, commit 8df79915e), but the live site still
  serves the 5.68.0 build: `https://warlockjs.dev/changelog/5.69.0/` answers 404 and
  `https://warlockjs.dev/release-notes.json` still reports `latest: 5.68.0`.
- Why it is open: the `Docs` workflow only builds; the live site is copied from this server by
  `docs/scripts/deploy-public-html.sh`, which rsyncs with `--delete` into `/home/warlockjs/public_html`. The release
  session's permission system refused that command, so the owner (or a session allowed to run it) finishes it.
- What to run, from the repository root: `/root/.claude/bin/heavy-run pnpm --filter @warlock.js/docs build` (already
  green: 1,079 pages, every page under 900 KiB, largest 445 KiB) then `bash docs/scripts/deploy-public-html.sh`. The
  script ends with the live-page crawl, which will still report the seven 403s tracked as T-263.
- Acceptance: `https://warlockjs.dev/changelog/5.69.0/` answers 200 and `release-notes.json` reports
  `latest: 5.69.0` — which is also what lets an app on an older core read the 5.69.0 notes from the host rather than
  from the npm fallback.
- Shipped: 2026-12-11, deployed from the repository root with `bash docs/scripts/deploy-public-html.sh` (the 5.69.0
  `docs/dist` was already built and green, so no rebuild was needed).
- Verified: `https://warlockjs.dev/changelog/5.69.0/` answers 200, `release-notes.json` reports `latest: 5.69.0`
  (generated 2026-12-11T15:18:59Z), the home page answers 200, and the script's own crawl served 1,071 of 1,078
  pages. The seven that answer 403 are exactly the ModSecurity pages already tracked as T-263 (rules 952100 and
  953100): `/changelog/5.12.0/`, the request-tracing guide, and the latest and v4 integration-test and
  browser-e2e testing guides. No new failures.

Source: the 2026-12-11 mentoor.io app report against `@warlock.js/core@5.68.0` (seven findings, each verified against
this checkout before the work started), plus T-269, found in this repository while checking their finding 4.
Implementation commits d0f4d6688 (T-264/T-265/T-266), ffb034069 (T-270), e7030f781 (T-267/T-268/T-269) and 24a2c2d4d
(T-271); the review pass that followed rejected part of T-268 and part of T-264 (see those entries), fixed five specs
that had never been executed and two pre-existing unformatted docs files, and prepared the release.

Verification on the final tree: one typecheck of every package (34 packages, green) and one full test pass of all 35
package suites (25,085 passed, 52 skipped, 0 failed); oxfmt clean on every tracked file, oxlint with no errors, and
public-text, release-notes sync, spec-coverage and the 28 workspace script tests green. The first full typecheck and
the first full test run were RED, which is what this pass was for: `fixture.spec.ts` did not typecheck (its command
helpers were `string[]`, not the `Command` tuple), and `page-registry-plugin.spec.ts` failed twice because T-271
changed the emitted registry shape in a file outside its author's area. Earlier in the pass three more new specs
failed on first execution (two in `generate-client-registry.spec.ts`, one in `release-notes.spec.ts`) and one new
lint error (`no-eval` in `page.spec.ts`) was raised. All were fixed and re-run green.

### T-271 [chore] The emitted client page registry is larger than it needs to be — DONE

- What shipped: `generateClientRegistry` emits one shared loader factory (`loadModule` + `createEntry`) above the
  registry instead of a hand-written `load` closure per page; each page is now a short call carrying only its own
  name, path and import specifiers (`packages/web/src/build/generate-client-registry.ts`).
- Measured: on a graph of 81 routes with layouts, setup files and an app root, the generated module falls from about
  103 kb to 49 kb of raw source (~52%). Those closures were near-identical and gzipped about 17:1, so the transferred
  size falls by only ~0.3 kb — a smaller build artifact and less code to parse, not a page-weight win, and the
  CHANGELOG says so.
- Invariants verified by running the emitted module, not by grepping it: every `import()` specifier a literal, layout
  order verbatim, `App` omitted (not `undefined`) when a page has no app root, real module namespaces preserved,
  `register` taken from a setup module and nothing else (spec added in review), no memoisation across the shared
  factory, and per-page growth bounded by each page's own literals.
- Verified: `packages/web/src/build/generate-client-registry.spec.ts` (21 tests, all green). Two of the four specs
  written for this task were wrong and were fixed in review: the growth spec measured base64 stub modules instead of
  the emitted literals, and the literal-`import()` spec counted the word `import()` in the header comment.

### T-270 [feature] `warlock release-notes` cannot reach notes for releases newer than the installed core — DONE

- What shipped: `--host <https address>` and `WARLOCK_RELEASE_NOTES_URL` (the flag wins) point the command at another
  host serving the same JSON; any HTTPS address is accepted because the operator typed it, while the default remains
  `https://warlockjs.dev/release-notes.json` and is still the only host accepted without an override. When the
  configured host has no entry for a version asked for with `--version`, or cannot be reached, the command reads
  `releases/<version>-summary.md` from the published `@warlock.js/core@<version>` package (`source: "npm"` in
  `--json`). When no source has it, the error names each source it tried with its reason and the next step.
- Dependency decision recorded in review: the npm fallback fetches from `https://cdn.jsdelivr.net`, a third-party CDN
  the CLI did not contact before. It is kept (the registry JSON carries no file contents and a tarball would need
  extracting) and is called out in the CHANGELOG and the release summary. `--offline` skips the host and npm, and a
  `--from` range is never filled from npm — both documented.
- Verified: `packages/core/src/release-notes/release-notes.spec.ts` (36 tests) — the flag and the environment
  variable, the flag winning, the non-https refusal without a fetch, the fallback when the host lacks a version and
  when the host is unreachable, the error naming both sources, and `--offline` never touching the network. One of the
  new specs asserted the wrong breaking-change text and was fixed in review.

### T-269 [bug] `build-budgets.json` mixes raw and gzip bytes with no unit on either — DONE

- What shipped: per-module `bytes` is the gzip size of each module's own rendered code
  (`packages/web/src/build/client-budget-report.ts`), the same unit as the page totals and the budgets, instead of
  Rollup's raw `renderedLength`. The report states the unit (`moduleCompression: "gzip"`) and carries the caveat with
  it (`moduleSizeNote`, added in review, because tools read the report and not the documentation): a module gzipped
  alone compresses slightly worse than inside its chunk, so module sizes are a ranking, not an exact share. The table
  and violation messages name the unit; a report without `moduleCompression` is labelled as raw bytes.
- Build cost measured in review (the concern that gzipping every module might be slow): 6,000 modules and 22 MB of
  source gzip in 478 ms, so the per-module gzip stays noise against a production build. No fallback needed.
- Verified: `client-budget-modules.spec.ts` (module bytes equal `gzipSync(module.code).length` on the installed
  bundler), `client-budget-report.spec.ts` (the declared units) and `build-budgets.spec.ts` (the unit in the report
  and the table, the caveat in the file).
- Retires the app team's finding 4: the page table they read as ~91% of a 124.75 kb page floor is about 5% in
  comparable units.

### T-268 [bug] A failed budget gate restores the previous build's budget report — DONE

- What shipped, and what was rejected in review: the implementation as committed ran the rollback and then wrote the
  failed attempt's report OVER the restored `dist/build-budgets.json`, which destroys the budget report of the
  release still being served — the thing the rollback exists to protect — and it rewrote the documented guarantee to
  match. That was reverted. `build-budgets.json` now always describes the build that is in `dist` (after a rollback,
  the previous release's), and the failed attempt is written beside it as `dist/build-budgets.failed.json`
  (`BUILD_BUDGET_FAILED_REPORT_FILE`), so the pages that failed are inspectable AND no report ever describes a build
  that is not there. A build that passes deletes the file, so its presence always means the last attempt failed.
- Both reports carry `build: { status: "passed" | "failed", at, error? }` (`error` is the first line of the failure),
  and a report marked `failed` is never used as a delta baseline. A first build that fails leaves no `dist`, so there
  is no directory to write into; `--json` still carries the attempted report, and that is documented.
- Files: `packages/core/src/production/build-budgets.ts`, `production-builder.ts`.
- Verified: `build-budgets.spec.ts` "keeps a failed attempt beside the serving build's report, not over it" (the
  serving report untouched, the attempt readable, the clear on success, a clear with no file not an error) and
  `tests/unit/production/production-builder.dist-promotion.test.ts` (the gate's passed report into the promoted
  build, the failed report written only to the failed file name, and the clear called on a build that passes).

### T-267 [feature] Page budgets can only be absolute sizes, so they drift as the baseline grows — DONE

- Owner decision taken as recommended: the key is `overLightestRoute`. A limit is an absolute size string or
  `{ overLightestRoute: "25kb" }` (exactly one key, a size string), in `build.budgets.page` and `build.budgets.pages`,
  for `js` and `css`; the two forms mix freely and absolute budgets are unchanged.
- It resolves at every build to the smallest first-visit total of that type across every built route plus the margin.
  Each type is measured on its own, so the lightest JS route and the lightest CSS route need not be the same route —
  the report's line reads "Lightest route per type" after review for that reason. `build-budgets.json` records the
  measured `floor` and each page's resolved `limit`.
- Files: `packages/core/src/production/build-budgets.ts` (`BudgetSize`, `parseBudgetLimit`, `floor`, `limit`).
- Verified: `build-budgets.spec.ts` — resolution against the measured floor, a growing floor tracked where a fixed
  absolute limit fails, per-route overrides in either direction, and validation of the object form including rules
  that match no current route.

### T-265 [bug] Every e2e click centres its target, scrolling the page before the click — DONE

- What shipped: `clickProbe` scrolls with `block: "nearest", inline: "nearest"` (`packages/core/src/e2e/page.ts`), a
  no-op for an element already fully in view, so a click on a sticky-header button leaves the document scroll where it
  was; an off-screen target is still scrolled into view. The probe's two-paint stability checks are untouched.
- Verified: `page.spec.ts` runs the probe's real source against a fake document — a visible target leaves the scroll
  at 300, an off-screen one moves it. The spec's string assertions on the probe's own source text were dropped in
  review: a generated-source match proves only that the file says what the file says, and it would fail on harmless
  rewording.

### T-264 [bug] One e2e timeout covers both the production build and app startup — DONE

- What shipped: `buildTimeoutMs` bounds the build (default 120 s) and `startupTimeoutMs` bounds only the wait for the
  readiness response (default 30 s) and starts when the app starts. An app that sets only `startupTimeoutMs` keeps its
  old behaviour, that value bounding both phases. The error names the phase that ran out. **Default change:** the
  build phase is more permissive than the single 30 s budget it replaces; it is called out in the CHANGELOG, the
  release summary and the guide.
- A build timeout says the build process was still running when the budget ran out, which is all the runner knows: as
  the task entry's own correction records, the `build completed successfully` line came from the app's build script,
  not from the framework. A regex over the app's build output (`/(completed|built|compiled|finished)\s+successfully/i`)
  was written during implementation and REMOVED in review: the framework cannot know what an app's build prints, and
  the guess would mislead whenever an app's wording differs or coincides.
- Files: `packages/core/src/e2e/fixture.ts`, `types.ts`, `owned-process.ts`.
- Verified: `fixture.spec.ts` "build and startup budgets" — a slow build no longer eating the readiness budget, each
  phase named in its own timeout error, and `startupTimeoutMs` alone still bounding the build. The spec did not
  typecheck as written (its command helpers were `string[]`, not the `Command` tuple) and was fixed in review.

## 5.68.0 docs (2026-12-10)

### T-262 [bug] `/changelog/` returned 500 on warlockjs.dev (response over the host's 1 MiB limit) — FIXED

- Shipped 2026-12-10 in the docs site (commit `5773eaeee`), no package release needed: the changelog is docs-only.
- What it was: the changelog rendered every package's every change line for every release in one document — 2.4 MB,
  98.4% of it the 127 release blocks, and `releases[].packages[].items[].html` was 89% of the data. The host refuses a
  response body over 1 MiB, so the page answered 500 from the 2026-12-08 move to our own web root (T-254).
- What shipped: `/changelog/` is now an index of version, date, headline, highlights and upgrade notes per release,
  linking to `/changelog/<version>/`, which carries that release's changes package by package. Anchors (`#v5-68-0`)
  still land on the right row; the package filter narrows releases on the index and lines on a release page. The
  shared styles moved to a real stylesheet — as scoped styles Astro stamped a class onto every element, which on a few
  thousand change lines cost more than the prose.
- Measured: index 2,368 -> 187 KiB; largest release page 50 KiB; largest page on the whole site 445 KiB (was 2,426).
  Splitting v4 off would have saved only 18% and was rejected for that reason.
- Guards added: `docs/scripts/check-page-size.mjs` fails the build at 900 KiB (under the host's 1 MiB), and
  `docs/scripts/check-live-pages.mjs` crawls the deployed sitemap and fails on any non-200; the deploy script runs it.
- Verified: docs build and typecheck green, 55 script tests pass, 1,115 pages all under 900 KiB, site deployed, and
  `/changelog/5.68.0/` and `/changelog/5.67.0/` answer 200 live. The index and 18 release pages still answer 403 for a
  different reason, found by the new crawl and tracked as T-263 (ModSecurity rule 951240) — the size fault itself is
  gone.

## 5.68.0 (2026-12-09)

Sources: owner request for the documentation domain move (T-254, 2026-12-08) and the 2026-12-09 token-overhead findings
page https://claude.ai/artifact/Pe2wjUCiMPiDxHByNB4DFu (an agent app on 5.66.0: 8 calls, 277,675 prompt tokens, 79.1% of
them tool definitions). Shipped in release v5.68.0 (implementation commits a14c6e560, 75c2dabbe, 5c24637f3, c249e11f4,
bd7aa738c; review fixes 12d16b947; release commit and tag `v5.68.0` on efb81e985; gate run 48265055484 and publish run
48268243942 both green first try; on npm 2026-12-09 09:43 UTC, all 34 packages). Verification on the final tree: one
typecheck of every package (green), one full test pass of all 35 package suites (25,057 passed, 44 skipped, 0 failed),
the docs typecheck and site build (952 pages, GFM table guard clean), oxfmt, oxlint, public-text, spec-coverage,
release-notes sync, the strictness ratchet, the skill-snippet, skill-path, skill-coverage and devtools-UI gates, the
release-tool script tests (384 passed) and core's release-hygiene gate; then the release gate itself (every package's
own typecheck and tests, the packed local-registry install and the blog check on the tarballs) and the registry blog
check after the publish.

### T-254 [chore] Move the documentation site to warlockjs.dev

- What: every `warlock.js.org` address in the repository now reads `warlockjs.dev` — docs config and metadata, the
  `create-warlock` success note and starter app, `warlock release-notes` (URL and trusted host), Grimoire code links,
  package homepages, READMEs and skills. The GitHub Pages deploy job and `docs/public/CNAME` were removed; the site is
  built in `docs/` and copied into the web root by `docs/scripts/deploy-public-html.sh`.
- Owner decision (2026-12-09): no redirect on `warlock.js.org`. It keeps serving its last build, so a project on 5.67.0
  or earlier stops seeing new release notes; cores from 5.68.0 read the new domain.
- Review fixes: the root copy of `releases/5.34.1-summary.md` still carried the old domain, which left it out of step
  with the copy `@warlock.js/core` ships and made the release-notes sync check refuse the tree; the docs workflow also
  kept an empty comment line from the removed Pages deploy.
- Verified: no `warlock.js.org` address left in shipped code, docs or release summaries (historical CHANGELOG text and
  the release workflow's commit-author e-mail excepted, the latter on purpose); the site builds and renders from the web
  root; `release-notes.json` is served from the new domain.
- Status: shipped in 5.68.0.
- Still open, outside this release: the repository homepage link on GitHub still points at the old domain (owner action).

### T-256 [feature] `defer` on a tool, carried to Anthropic's native tool search

- What: `ToolConfig.defer` keeps a tool's definition out of the request until the model looks it up. An adapter that
  advertises `capabilities.deferredTools` handles it natively — the Anthropic adapter sends `defer_loading: true` and
  adds a tool-search tool, chosen with the new `toolSearch` model option (`"bm25"` default, `"regex"`, or `false`) —
  and every other model is served by `resolveDeferredTools`, which withholds the deferred tools and fronts them with
  the framework's own `tool_search` / `tool_call` catalogue pair.
- Also: the tools cache marker moved to the last non-deferred tool (the API rejects `cache_control` on a deferred one)
  and is omitted when every tool is deferred, deferred tools sort last so the cached prefix of the others stays stable,
  and `tool_search_tool_result` blocks replay with their turn.
- Verified: specs for the mapping, both search-tool choices and the opt-out, the marker placement, the all-deferred
  case, and the non-Anthropic fallback; an end-to-end agent run that dispatches a withheld tool through `tool_call`
  (added in review — nobody had one) and one that keeps the deferred definition for a native adapter; the regex
  search-tool literal typechecks against the installed SDK's `ToolUnion`. `resolveDeferredTools` now refuses a bare
  tool config with no `invoke` instead of failing later inside the catalogue. The app-side measurement of its 87-tool
  list is the app's to run on 5.68.0; it was not re-measured here.
- Status: shipped in 5.68.0.

### T-257 [bug] The skills catalog was prepended to the system prompt, breaking the cache

- What: the catalog (and any preloaded bodies) now sits behind the developer's system prompt as its own block, built
  once per run and frozen for it. The agent passes the two parts as the new `ModelCallOptions.systemBlocks`; the
  Anthropic adapter emits one text block per part with the cache marker on the first, so a catalog edit leaves the
  cached prefix — and the thinking after it — alone. `catalogPlacement: "before"` restores the old order, and
  `catalogDetail` (`"full" | "summary" | "names"`, default `"summary"`) sets how much of each description is carried.
- Verified: placement, the frozen catalog across trips, the three detail levels, and two cross-package specs added in
  review that run a real agent with a skills library over the Anthropic adapter — two text blocks with the marker on
  the developer prompt only, and the first block byte-for-byte unchanged when the catalog changes. The join-equality
  fallback is covered both ways: a rewritten prompt or a run with no blocks falls back to the single marked block, and
  a request without a breakpoint still sends the plain string.
- Status: shipped in 5.68.0.

### T-258 [feature] Retire a loaded skill's body from the history

- What: `skills({ retention: { afterTurns, cacheTtlMs? } })`, off by default, replaces a loaded body the assistant has
  not referred to for `afterTurns` turns with a one-line reload note and drops the thinking blocks of the turns after
  the edit. Because rewriting history re-pays the prompt-cache write for everything after the edit, it acts only once
  `cacheTtlMs` (default five minutes) has passed since the last model call, and does nothing while the cache is warm.
- Verified: specs for the trigger, the stub text, the dropped thinking blocks, the warm-cache and unknown-cache-age
  cases, a referenced body being kept, idempotence, and tool_use/tool_result pairing surviving the edit; plus agent-level
  specs for a cold and a warm cache. `afterTurns` and `cacheTtlMs` are now validated when the library is built (added
  in review).
- Status: shipped in 5.68.0. The measured before/after on a four-turn fixture that its acceptance asked for was not
  done — the guide carries a labelled arithmetic illustration instead, and the measurement is item 1 of T-261.

### T-259 [bug] Tool-result clearing could delete a loaded skill's body

- What: with a `skills` option, `loadSkill` (and `saveSkill` when a `review` gate is set) are added to
  `contextEditing.clearToolResults.exclude` by default, merged with the caller's own list rather than replacing it, on
  both the client-side edit and the native provider hint. `protectFromClearing: false` opts out.
- Verified: one spec per path showing a caller's `exclude` kept alongside the skills tools, the body surviving a clear,
  the opt-out clearing it, and `saveSkill` added only under a review gate.
- Status: shipped in 5.68.0.

### T-260 [feature] Prompt composition in the run report

- What: `agent({ promptComposition: true | { charsPerToken } })` puts a breakdown on every trip — tool definitions,
  system prompt, history, one entry per loaded skill body, their sum and whether the fixed parts came from the model's
  own token counter. The fixed parts are counted once per session; the skills `loaded` analytics event carries the
  body's estimated size.
- Verified: specs for the option being off by default, the parts summing to the trip's input within the estimator's
  tolerance, each loaded skill being named with its size, the fixed parts being counted once for a whole run, and the
  fallback to estimates when the model's counter fails; plus the `loaded` event's `tokens`. In review the diagnostic
  was made unable to fail a trip (a counting failure now reports nothing and logs), and the documentation was corrected:
  the sum covers the whole prompt, so it is read against `usage.input` only where the provider counts cache tokens
  inside it, and against `usage.input + usage.cachedTokens + usage.cacheWriteTokens` where it does not (Anthropic,
  Bedrock — `usage.inputIncludesCache === false`). The `used` analytics event was confirmed dead: it exists on the event
  union and nothing in the framework emits it, which the type and the skills guide now say.
- Status: shipped in 5.68.0. The devtools AI section and the observability guide were only partly done: the
  observability guide now shows the composition, the devtools panel does not read it yet (a devtools UI change needs the
  owner's preview review first) — item 2 of T-261.

## 5.67.0 (2026-12-07)

Sources: an app findings page, https://claude.ai/artifact/3775LgaWC1QPCv7tbdr7yb (F1-F5, app on 5.66.0, re-run on the
5.66.0 checkout 2026-12-03), and https://claude.ai/artifact/S3MW7AoT8AGcpQj1SpuSaw (`request.path` keeps the query,
2026-12-06). Shipped in release v5.67.0 (fix commits b3b48fd85, fc2277bb3, 9689deb4a, e1d456eeb; review fixes 038beecdf;
release commit 09cb2d6eb; Windows spec fix c671f3f84, tag `v5.67.0` on c671f3f84; publish run 47713978754, gate, publish
and registry jobs green first try; on npm 2026-12-06 23:31 UTC, all 34 packages). Verification: one typecheck of core,
web and devtools and one test pass (core 5886 + 7, web 3892 + 22 failing specs that asserted the old behaviour or lacked
`url` on request doubles; fixed and the affected files re-run green; devtools green); strictness ratchet, skill snippet,
skill coverage, oxfmt, oxlint, public-text, spec-coverage and the docs build green; HEAD checked over a real Fastify
server and the `codeSplitting` example with a real client build; then the release gate (every package's typecheck and
tests, packed install, blog on the tarballs) and the registry blog check.

### T-246 [bug] `request.path` includes the query string

- What: `Request.path` returned `baseRequest.url` (`/settings?locale=en`), so comparisons with a route path or an
  allowlist entry failed whenever a query was present, and several readers split on `?` by hand.
- Fix: `path` is the pathname only (no query, no hash, empty becomes `/`), `url` keeps the query
  (`packages/core/src/http/request.ts`); readers that need the query (locale redirects, page cache key, page matching,
  `fullUrl`) read `request.url`; hand-written `split("?")` removed from core and web readers.
- Acceptance: `/settings?locale=en` and `/settings` give the same `request.path`; redirects keep the query; cached pages
  are still keyed by their query. Changelog marks it BREAKING with an upgrading note.
- Status: shipped in 5.67.0.

### T-247 [bug] Empty shared translations table is built, preloaded and fetched (F1)

- What: a locale with no keys in a shared group (or `sharedGroups: []`) still emitted `{}`, a preload link and a request.
- Fix: `sharedTranslationAssets` skips empty tables (`packages/web/src/translations/delivery.ts`), the production boot
  snapshot keeps no empty table (`server/global-translations.ts`), development skips a locale with no keys
  (`server/translation-delivery.ts`). Development still serves the full table of a locale with keys (missing-key detector).
- Status: shipped in 5.67.0.

### T-248 [bug] Metric-adjusted font fallbacks never apply on Linux (F2, Liberation Sans part)

- What: generated fallback faces only used `local("Arial")`/`local("ArialMT")`; Linux resolves Arial to Liberation Sans,
  so the adjusted face never loaded there.
- Fix: `"Liberation Sans"` recorded in `packages/web/src/fonts/system-metrics.ts` (hhea and hmtx values measured from
  the Liberation Sans 2.x TTFs, equal to Arial's), accepted as a `SystemFont`, and an `"Arial"` fallback also lists
  `local("Liberation Sans")`/`local("LiberationSans")` (`fonts/fallback.ts`).
- Status: shipped in 5.67.0.

### T-249 [feature] Merged chunks: tuning options and a code-splitting hook (F3)

- What: the merged group (20 KiB/300 KiB/2) was hard-coded and pulled member-only modules into chunks public pages load.
- Fix: `build.chunks` object form `{ mode: "merged", minSize?, maxSize?, minShareCount? }`
  (`packages/web/src/vite/client-chunk-mode.ts`), `build.codeSplitting: (defaults) => options`
  (`vite/build-client.ts`), defaults and types exported from `@warlock.js/web/vite`; the build guide documents the
  trade-off and that a plugin's `outputOptions` runs last. Route-class restricted merging is T-253.
- Status: shipped in 5.67.0.

### T-250 [bug] `warlock build` in place breaks the running app's client assets (F4)

- What: `emit` ran after the promotion rename and the client build emptied `dist/client`; the old process served 404s
  for ~3 s, and assets whose hash changed stayed 404 until restart.
- Fix: `emit` writes into the temp folder before `stageDistAsync`, so one rename publishes server and client
  (`packages/core/src/production/production-builder.ts`); web carries the previous build's hashed files (record-listed,
  with `.br`/`.gz`, hashed translation tables included) into the new client for one further build
  (`packages/web/src/build/carry-over-assets.ts`); the build log names `dist/client`.
- Status: shipped in 5.67.0.

### T-251 [bug] The page cache never answers HEAD (F5)

- What: `HEAD` to a cached page always rendered and reported `x-warlock-cache: miss`.
- Fix: `HEAD` looks up the entry a `GET` stored, through the same credential, host, `varyBy` and middleware checks, and
  never stores (`packages/web/src/server/page-route-handler/serve-page-cache-hit.ts`,
  `create-page-route-handler.ts`); the page caching guide documents it.
- Status: shipped in 5.67.0.

## 5.66.0 (2026-11-29)

Source: an app findings page, https://claude.ai/artifact/8P1F6PX4U5g3tHd4Enutgx (app on 5.64.0), 2026-11-29; both
repros re-run on `main` 5.65.1 the same day. Shipped in release v5.66.0 (fix commits 67a98b669 and fb91ae5b3, review
fixes in dd254133f, release commit 2262a0f4f, tag `v5.66.0` on 2a1d97017, publish run 46261752546, on npm
2026-11-29 12:47 UTC). Verification: one typecheck and one test pass of web
(3883 tests), core (5898) and create-warlock (628) under heavy-run, the one failing spec fixed and re-run with web's
typecheck; strictness ratchet, oxfmt, oxlint, public-text, spec-coverage and the docs build green; then the release gate.

### T-244 [bug] Scaffolded app on Redis runs with the page cache off; `invalidatePageCache()` throws 500

- What: the template's function `globalPrefix` on redis left the page cache with no deployment namespace; lookups served
  uncached and `invalidatePageCache()` threw, so the caller's endpoint answered 500 after its write committed.
- Fix: `invalidatePageCache()` skips eviction on the two namespace errors (throttled warning naming invalidate, live-page
  broadcast kept, other errors still thrown, `packages/web/src/server/invalidate-page-cache.ts`); web reads
  `PAGE_CACHE_NAMESPACE` when `pageCache.namespace` is unset (`page-cache-deployment.ts`); one `[warlock:web]` boot error
  when a `serverCache` route has no resolvable namespace, config-only, counted per route name, in-process judged by the
  driver class (`page-cache-boot-check.ts`); core doctor check `page-cache` reads web's `Symbol.for` slot with a shape
  guard (`packages/core/src/cli/commands/doctor/checks/page-cache-namespace.check.ts`); template
  `src/config/pageCache.ts` + `PAGE_CACHE_NAMESPACE=` in `.env.example`, both removed from API-only scaffolds.
- Acceptance as built: the template's `pageCache.ts` evaluated with redis resolves `shop-production`
  (`page-cache-template-config.spec.ts`); boot error spec; invalidate is a no-op with a warning naming invalidate rather
  than a failure (decided for this release: an upgrade must not break running apps).
- Verified: web specs `invalidate-page-cache`, `page-cache-boot-check`, `page-cache-namespace`, `page-cache-template-config`;
  core `page-cache-namespace.check.spec.ts` and `doctor-command.test.ts`; create-warlock `template-page-cache-config` and
  `scaffolder` specs.

### T-245 [bug] Production stylesheet links put a chunk's own CSS before its imported chunks' CSS

- Fix: `collectStylesheetGraph` walks post-order (imports, then own CSS), keeping the per-root `visited` set and the
  first-position dedupe, as Vite's `getCssFilesForChunk` does (`packages/web/src/server/stylesheet-urls.ts`).
- Verified: `stylesheet-urls.spec.ts` two-chunk case yields `["/assets/shared-b.css", "/assets/root-a.css"]`, a chunk shared
  by root and page is linked once before root's CSS, the cycle case is post-order.

## 5.65.1 (2026-11-26)

Source: owner ask 2026-11-26 ("fix and release"), from the Manazil wave-12 findings page.
Shipped in release v5.65.1 (fix commit 6ce5e7c40, tag `v5.65.1` on cf6eb4827, publish run 45833301833, on npm 2026-11-26
14:20 UTC). Verification: one verify pass under heavy-run (format, lint, public
text, release notes, skills, strictness, typecheck, every package's tests, devtools UI gate, docs build); the new web
spec fails on the 5.65.0 core source and passes with the fix.

### T-235 [bug] `http.errorResponse` rewrites a page action's 422 data reply, so `useActionData()` gets nothing

- Source: Manazil wave-12 findings page https://claude.ai/artifact/68W7j5zdpztypW7C7wHWRQ (private), 2026-11-26;
  verified on the 5.65.0 checkout (`c07f0b3ad`) the same day.
- What: a failed page action on a JS submit answers 422 with the devalue string `stringify({ actionData })` and content
  type `application/json` (`packages/web/src/server/create-page-route-handler.ts:~369-371`,
  `routing/data-request.ts:46`). Core's `onSend` formatter hook (`packages/core/src/http/error-response.ts:~63-85`)
  rewrites every 400-599 JSON reply and exempts nothing for data requests (`x-warlock-data`,
  `routing/data-request.ts:32`), so an app formatter that builds its own envelope replaces the payload and the client
  gives up (`client/navigation/submit-page-action.ts:~119`, "status 422 without an actionData body"). No-JS submits work.
- Repro (run 2026-11-26, tsx on the checkout source): Fastify + `registerErrorResponseFormatter` with an app formatter
  returning `{ error: { code, message }, requestId }`, a route replying 422 `application/json` with
  `stringify({ actionData: { ok: false, formErrors: ["workspaceNotFound"] } })`, request with `x-warlock-data: 1` →
  `422 {"error":{"code":"validationFailed","message":"Request failed."},"requestId":"req-1"}`.
- Fix: core skips the formatter when the request carries `x-warlock-data` (or web marks its data replies and core
  checks the mark); docs (`http.errorResponse`) and the form-action skill say data replies are never formatted.
  Check the other data replies too (the `{ error: "not_found" }` data 404 and loader 4xx/5xx on client navigation).
- Acceptance: integration spec with such a formatter: a failing page action posted with `x-warlock-data: 1` returns a
  422 whose devalue-parsed body has `actionData.formErrors`; API JSON errors are still formatted.
- Workaround (apps): return `undefined` from the formatter for data requests (`context.request` exists for routed
  requests since 5.65.0) or for a devalue array body.
- Status: done in 5.65.1. Core's `onSend` formatter (`packages/core/src/http/error-response.ts`) returns the payload
  untouched when the request carries `x-warlock-data` (presence-based, local constant naming web's
  `WARLOCK_DATA_REQUEST_HEADER`); chosen over a reply mark set by web because it covers every data reply, including
  ones web does not write itself, with no new core API. Specs: `error-response.spec.ts` (with/without header, empty
  value) and `packages/web/src/server/page-action-error-response.spec.ts` (real `startHttpServer` + app formatter:
  422 `actionData.formErrors`, data 404, API 422 still formatted; fails on 5.65.0). Docs: `http-response.md`,
  `15-page-actions.mdx`, create-warlock page, core `configure-app`/`send-response` and web `handle-a-form-action` skills.

## 5.65.0 (2026-11-26)

Source: owner ask 2026-11-26 ("finish all tasks in a single release"): every open task a minor can carry, from the 2026-11-26 findings check, the Manazil wave 11 findings and the 5.64.0 release.
Shipped in release v5.65.0 (tag `v5.65.0` on d98940b99, publish run 45806426947, on npm 2026-11-26 11:30 UTC). Verification: one full verify pass (format, lint, public text, release notes, skills, strictness, typecheck, every package's tests, devtools UI gate, docs build) with the failed steps fixed and re-run green; live PostgreSQL 16, MongoDB 7 (replica set) and Redis 7 suites; a scaffolded-app check (`findings/5.65/reports/`, git-ignored).

### T-231 [bug] web fonts: an unsupported `fallback` from a JSON manifest fails every page render

- What: `fallback` is guarded only by the `SystemFont` type (`packages/web/src/fonts/types.ts:2, :21`).
  `prepareFonts()` copies it unchecked (`prepare-fonts.ts:62-64`) and `fallbackMetrics()` throws
  `Unsupported system fallback font: Tahoma` during font preparation (`fallback.ts:12-14`, called at
  `prepare-fonts.ts:115`), so every page answers 500; the message names neither the allowed list nor the font entry.
- Repro (run 2026-11-26, tsx on the checkout source): a JSON family with `"fallback": "Tahoma"` →
  `THROWS Unsupported system fallback font: Tahoma`; with `"Arial"` → OK (415 bytes css).
- Acceptance: `prepareFonts()` validates every family first and throws
  `Font "<family>": fallback "<value>" is not supported. Use one of: Arial, Helvetica, Times New Roman, Segoe UI, Roboto.`
  (array form too); spec in `prepare-fonts.spec.ts`; the same check in `warlock check`/doctor if cheap.
- Status: done in 5.65.0. `prepareFonts()` validates every `fallback` first and throws `Font "<family>": fallback "<value>" is not supported. Use one of: ...`; spec in `fonts.spec.ts`.

### T-232 [bug] web: production 404 for `/ar/missing` renders in the default locale

- What: `installPageRoutesFromManifest` calls `registerNotFoundPageRoute` without `localeCodes`
  (`packages/web/src/server/install-page-routes-from-manifest.ts:833-835`), although `localeRouting` is resolved in the
  same function (:538); dev passes them (`install-page-routes.ts:1137-1140`). `not-found-page.ts:435-439` pins
  `request.locale` only when `localeCodes` is given, so production 404s under prefix routing render `lang="en" dir="ltr"`.
- Repro (run 2026-11-26): the recording router of `install-page-routes-from-manifest-locale-routing.spec.ts`,
  `prefix-except-default`, `localeCodes: ["en","ar"]`, call the recorded not-found handler with path `/ar/missing` and
  `accept: text/html` → `request.locale` stays `en` (`expected 'en' to be 'ar'`).
- Acceptance: production passes the same `localeCodes` expression as dev through one shared helper; the repro as a
  spec in the manifest locale-routing spec.
- Status: done in 5.65.0. `notFoundLocaleCodes()` shared by both installers; `/ar/missing` renders in `ar` in production; specs in the manifest locale-routing spec.

### T-233 [bug] ai guard: `pii` credit-card category has no Luhn check and swallows the next space

- What: `packages/ai/src/guard/detectors/pii.ts:36` `/\b(?:\d[ -]?){13,16}\b/g` redacts any 13–16 digit run (listing
  and order references) and its trailing separator is part of the match.
- Repro (run 2026-11-26, tsx on the checkout source): `"Ref 1716628171234 for rent"` → `Ref [REDACTED:credit-card]for rent`;
  `"card 4111 1111 1111 1112 x"` (fails Luhn) → redacted; `4111 1111 1111 1111` → redacted (correct). The suggested
  pattern `/\b\d(?:[ -]?\d){12,18}\b/g` plus Luhn keeps only the valid PAN and leaves the space.
- Acceptance: 13–19 digits with inner separators only, Luhn-filtered (like `scanEmails` post-filters email); doc
  comment (:25) and docs say "Luhn-valid card numbers"; spec in `pii.spec.ts`.
- Status: done in 5.65.0. `credit-card` matches 13-19 digits with inner separators only and keeps only Luhn-valid numbers; the trailing space stays. Docs and skill say "Luhn-valid card numbers"; spec in `pii.spec.ts`.

### T-215 [bug] Grimoire devtools panel rebuilds the book on the main thread at boot

- What: `packages/grimoire/src/devtools/index.ts:135` calls `source.warm()` at panel creation in production, and in
  development whenever no custom adapter is set. `warm()` → `openGrimoire` → `buildBook` → core `collectFiles`
  (sync `readdirSync` + `parseSync`). The panel never uses `openStoredGrimoire` (`workspace/stored.ts:32`) and has no
  `warm` option. Forma measured ~6 s with no responses after every restart (11.6k files).
- Repro: create `grimoireDevtoolsPanel({ root, mode: "production" })` over a generated project and sample a 50 ms
  interval: 3k files → longest gap 818 ms, 9k files → 2,406 ms (development: 881 / 2,458 ms); with a current stored
  book 68 ms.
- Acceptance: panel creation never blocks the event loop for more than ~50 ms (spec over a generated fixture);
  production builds lazily on the first tab view (or `warm: false`), any warm is deferred past boot, and rebuilds run
  off the main thread or yield. Profile Forma's stored-book case (3.8–5.9 s reported) on a real book.
- Status: done in 5.65.0. the panel never scans at creation (`warm` option, default on only in development with the default adapter, deferred past the creating tick); production reads the stored book when current; the source scan runs in a worker thread when core's tooling entry is plain JavaScript. Specs `panel-warm.spec.ts`; worker path checked on a built install (see the scaffold report).

### T-216 [bug] create-warlock: pnpm 11+ scaffold with `queue` fails on `msgpackr-extract`

- What: `packages/create-warlock/src/helpers/pnpm-build-approvals.ts:99-101` approves only `image → sharp`; bullmq's
  `msgpackr-extract` has an install script, so `pnpm install` fails with `ERR_PNPM_IGNORED_BUILDS` and no feature is
  installed.
- Repro: package with `bullmq` + `allowBuilds: { esbuild: true }`, `pnpm install` on pnpm 12.15.0 → exit 1
  "Ignored build scripts: msgpackr-extract@3.0.7"; adding `msgpackr-extract: true` installs.
- Acceptance: `queue: ["msgpackr-extract"]` in both the pnpm 11+ `allowBuilds` and pnpm 10 layouts; a spec that every
  feature's native build deps are approved.
- Status: done in 5.65.0. `FEATURE_BUILD_APPROVALS` approves `msgpackr-extract` for `queue` and `bull-board` in create-warlock, and `warlock add queue` / `bull-board` approve it too (core `nativeBuildApprovals`). Specs `native-build-approvals.spec.ts`, `pnpm-build-approvals.spec.ts`.

### T-217 [bug] create-warlock: shadcn templates fail the scaffold's own `logical-css` rule

- What: `runCodeRules(…, ["logical-css"])` over the templates finds 9 GR3007 hits:
  `templates/design-system/src/web/components/ui/calendar.tsx:74,96,98`, `command.tsx:145`, `dialog.tsx:56,65,80`,
  `radio-group.tsx:38`.
- Acceptance: convert to logical classes (`ms-auto`, `pe-1 ps-2`, `rounded-s-md`/`rounded-e-md`, `end-4`,
  `sm:text-start`); the two centering lines (`dialog.tsx:56`, `radio-group.tsx:38`) get `grimoire-allow logical-css`;
  a create-warlock spec runs the rule over all templates and expects zero findings.
- Status: done in 5.65.0. design-system templates use logical classes (two centred elements carry a `grimoire-allow logical-css` comment); `template-logical-css.spec.ts` runs the rule over the templates.

### T-218 [feature] auth: tell a wrong password from an account `canAuthenticate` refuses

- What: `attemptLogin()` returns `null` for both (`packages/auth/src/services/auth.service.ts:780-824`, refusal at
  :809-813); apps that must reveal a suspension only after a correct password re-implement the login.
- Repro: suspended user, `canAuthenticate: u => u.get("status") === "active"` → `{ right: null, wrong: null }`.
- Acceptance: a public `verifyCredentials()` with a discriminated result (`ok` / `invalid` / `refused`), keeping the
  equal-timing dummy hash; docs + auth skill.
- Status: done in 5.65.0. `authService.verifyCredentials()` returns `ok` / `invalid` / `refused`; specs in `auth.service.spec.ts`.

### T-219 [bug] web: chunk-cycle members can get the same output file

- What: `packages/web/src/vite/finalize-chunk-names.ts:278-302` hashes cycle members from canonical code only and
  never checks for a taken name; the writer (:318-328) overwrites. Mentor Me's two theme entries shared one file, so
  one theme hydrated with the other's code.
- Repro: four chunks in one cycle (`x-A`→`p`, `x-B`→`q`, `p`↔`q`, equal `x` code) → 4 chunks in, 3 files out.
- Acceptance: member identity in the hash (`${cycleDigest}:${oldBase}:${code}`) and a writer assertion that no two
  chunks share a target; the repro as a spec.
- Status: done in 5.65.0. cycle members hash their own base name into the new name, and a build error names two chunks that would share a file; four-chunk cycle spec.

### T-220 [bug] auth: `AccessToken.deleteAllForUser()` ignores `user_type`

- What: `packages/auth/src/models/access-token/access-token.model.ts:146-148` deletes by `user_id` only. Reached by
  `revokeAllTokens`, `logout()` without a refresh token (default `revoke-all`), password reset
  (`services/password-reset.ts:135`) and `Auth.removeAllAccessTokens()`; signs out another identity with the same id.
- Repro: access tokens for `{ id, student }` and `{ id, staff }`; `deleteAllForUser({ id, userType: "student" })`
  leaves `[]` (staff row deleted).
- Acceptance: filter by `user_type`; spec asserts the staff row remains.
- Status: done in 5.65.0. `deleteAllForUser`, `deleteForUser` and `findForUser` match `user_type`; model specs; auth hardening suites green on live PostgreSQL and MongoDB.

### T-221 [bug] cascade: unique violations name only the first column, with quotes, no constraint, no cause

- What: `packages/cascade/src/writer/database-writer.ts:~656-700` (`mapUniqueViolation`) keeps `.split(",")[0]` of
  `Key (...)`, quotes included, and drops `err.constraint` and the driver error.
- Repro: composite unique index `("tenantId","receiptFileId")`, same row twice →
  `[{"type":"unique","error":"The \"tenantId\" must be unique","input":"\"tenantId\""}]`, `cause` undefined.
- Acceptance: all columns unquoted, the constraint name and `cause` on the error (PostgreSQL and MongoDB
  `keyPattern`); docs.
- Status: done in 5.65.0. all columns, unquoted, plus `constraint`, `columns` and `cause` on `DatabaseWriterValidationError`; unit spec and live specs on PostgreSQL and MongoDB (`writer-5-65-live.test.ts`).

### T-222 [bug] queue: `jobId` with `:` fails only on BullMQ; docs show `invoice:43`

- What: `packages/queue/src/job-options.ts:56` passes `jobId` through; BullMQ rejects `:` (unless exactly three
  parts) and integer-like ids, fake/local accept them. Example at `packages/queue/README.md:89` and
  `skills/define-jobs/SKILL.md:36`.
- Repro (bullmq 6.3.6): `invoice:43` → "Custom Id cannot contain :", `43` → "Custom Id cannot be integers",
  `invoice-43` OK.
- Acceptance: one validation in `job-options.ts` for every driver with a clear error; docs and skill use
  `invoice-43`.
- Status: done in 5.65.0. `assertJobId()` runs for every driver and the fake (before the interceptor); docs use `invoice-43`; unit spec plus a live Redis spec in `queue/tests/jobs.spec.ts` (bad ids refused, `invoice-43` dispatched).

### T-223 [bug] web: build accepts route locales that boot refuses; `warlock start` keeps running after a failed boot

- What: build-side `parseRouteLocaleFile` calls omit `localeCodes` (`packages/web/src/build/translation-manifest.ts:94`,
  `serialize-route-locales.ts:33`, `list-route-locale-keys.ts:21`), so WL1007 ("cannot mix locale codes with nested
  entries", `packages/core/src/localization/parse-locale-dictionary.ts:~237`) fires only at boot. The boot rejection is
  not fatal for persistent commands (`packages/core/src/cli/cli-commands.manager.ts:727`), so the process serves nothing.
- Repro: `parseRouteLocaleFile` on `{"legal":{"languages":{"ar":{"en":"Arabic","ar":"…"},"en":{…}}}}` passes without
  `localeCodes`, throws WL1007 with `["en","ar"]`.
- Acceptance: `warlock build` fails on such a file (pass `app.localeCodes`); a failed connector boot under `start`
  exits non-zero.
- Status: done in 5.65.0. build parses route locale files against `app.localeCodes` (loaded from `src/config/app.ts`); a persistent command exits on an async error only in production before boot; the production child exits 1 on an unhandled rejection before `markBooted` (`isPreBootRejectionFatal`, keyed on the production runtime strategy). Specs: serialize-route-locales, cli tolerant-preload, `pre-boot-rejection.spec.ts`; checked on a scaffold (see the scaffold report).

### T-224 [bug] create-warlock: `pnpm format <file>` formats all of `./src`

- What: `packages/create-warlock/templates/warlock/package.json:23` and `src/helpers/app.ts:242` hard-code
  `--write ./src`, so an extra path formats everything (agents overwrite each other's work).
- Repro: `oxfmt --write ./src src/target.ts` → "Finished … on 2 files", `other.ts` rewritten.
- Acceptance: a single-file format script (or `format` defaulting to `./src` only without arguments), named in the
  scaffold's AGENTS.md.
- Status: done in 5.65.0. `format:file` script in the template package.json and `App` helper; lint-toolchain spec.

### T-225 [bug] cascade: `query().limit(n).update()` ignores the limit

- What: `packages/cascade/src/drivers/postgres/postgres-query-builder.ts:1462-1491` never reads limit/order;
  MongoDB `mongodb-query-builder.ts:2483-2489` uses `updateMany` (same result).
- Repro: 3 matching rows, `limit(1).update(...)` → 3 rows changed.
- Acceptance: honour the limit (ctid subquery as in `deleteOne()`, :1449) or throw a clear error on both drivers;
  spec on PostgreSQL.
- Status: done in 5.65.0. PostgreSQL bounded update through `ctid IN (SELECT ... LIMIT n)`, MongoDB `findOneAndUpdate` for one document or update by `_id` list; unit spec and live specs on both databases.

### T-226 [bug] auth: model `accessTokenPayload()` is never called; custom claims lost on refresh and renewal

- What: `issueAccessToken` (`packages/auth/src/services/auth.service.ts:174-186`) uses the service's
  `buildAccessTokenPayload`, never the model override (`models/auth.model.ts:30`), although
  `docs/src/content/docs/v/latest/auth/guides/customize-user-type.md:147-165` documents the override.
  `refreshTokens` and `renewAutomaticSession` drop `deviceInfo.payload` (middleware renewal at
  `services/resolve-request-user.ts:112` passes none).
- Repro: override adding `tenantId: 7` → token has none; login with `payload: { tenantId: 9 }` → refreshed and renewed
  tokens have none.
- Acceptance: issue paths call `user.accessTokenPayload()` (forced `id`/`userType`/`jti` kept), so refresh and renewal
  recompute claims; specs for both.
- Status: done in 5.65.0. issue paths build claims from `user.accessTokenPayload()` (plain user objects fall back to the default claims); refresh and renewal recompute them; an explicit payload merges over them. Specs in `auth.service.spec.ts`.

### T-227 [bug] core: `useHashedPassword()` re-hashes an existing hash

- What: `packages/core/src/database/utils.ts:14-20` hashes every new/changed value; seeding a known bcrypt hash makes
  the account unusable.
- Repro: transformer on a bcrypt hash with `isNew: true` → stored value no longer verifies the original password.
- Acceptance: explicit opt-in (e.g. `useHashedPassword({ keepHashes: true })`) using the hash patterns in
  `core/src/encryption/password.ts`; docs.
- Status: done in 5.65.0. `useHashedPassword({ keepHashes })` and `isPasswordHash()`; spec `use-hashed-password.spec.ts`.

### T-228 [bug] core: migrations under nested `models` folders are silently skipped

- What: `packages/core/src/database/migrate-action.ts:313-318` globs `*/models/*/migrations/*`, so
  `src/app/ai/capabilities/models/x/migrations/*` never runs; nothing warns.
- Repro: fast-glob with the pattern finds only `ai/models/x/...`; `**/models/*/migrations/*` finds both.
- Acceptance: discover nested folders (keep `*/migrations/*`), and a check/doctor finding for a `*.migration.ts`
  outside the patterns.
- Status: done in 5.65.0. `discoverMigrationFiles()` reads `**/models/*/migrations/*` and `*/migrations/*`; doctor check `migrations` (`WL9106`) lists files migrate never runs; specs.

### T-229 [chore] Docs and skills that contradict the code

- What, from the findings check:
  - `packages/create-warlock/templates/warlock/src/web/root.tsx:8` and `packages/web/skills/measure-web-vitals/SKILL.md:28-29`
    say the root is not hydrated; it is (`packages/web/src/entry/index.ts:85`, `documentRoot: true`).
  - `packages/cascade/skills/manage-transactions/SKILL.md:236-238`: an un-awaited async call started inside
    `transaction()` shares the transaction client (repro: it saw the uncommitted row); recommend `afterCommit()`.
  - Test runtime: app `main.ts` files load only on the first request-helper call
    (`packages/core/src/tests/worker-test-server.ts:53-66`); say so in `test-http`/testing docs, or load eagerly in
    `setupTest()`.
  - Dotted query keys become nested objects (`packages/core/src/http/request.ts:1105`); undocumented.
  - The scaffold AGENTS.md names `src/web/dev/components.page.tsx`, which multi-site mode refuses
    (`packages/web/src/build/discover-pages.ts:946-952`); add the multi-site path.
  - Only first-level module `main.ts` files load (`dev-server/special-file-patterns.ts:16-17`); document it.
- Acceptance: each text corrected (or the eager test load implemented with a spec).
- Status: done in 5.65.0. root comment and `measure-web-vitals` skill corrected; transactions skill and docs say an async call started inside the callback shares the transaction; `setupTest({ importModule })` loads mains eagerly (documented with the one-level `main.ts` rule); dotted query keys documented; the scaffold `AGENTS.md` names the multi-site components page path.

### T-230 [feature] Capability requests from the Mentor Me findings (decided 2026-11-26)

- Source: Mentor Me v2 findings page, verified 2026-11-26 (see the section header). Owner decision 2026-11-26: build
  the five items with a verified need in the next release; park the two that already have a working route (T-171).
- Build (each with spec, docs page, skill update and CHANGELOG entry):
  1. `http.errorResponse` context gets `request` and the thrown error (`packages/core/src/http/error-response.ts:15-20`;
     the `onSend` hook at :34-42 already has the request). Need: the app stitched `errorMapper`, `Response.on("error")`
     and a middleware together to capture 5xx with route, user and the client's reference id.
  2. Route option `rawBody: true` exposing `request.rawBody` (string/Buffer) for webhook signatures, in dev
     (`router/router.ts:1452-1459` wildcard path) and production. Need: HMAC checks; the app hand-wrote a `preParsing`
     hook.
  3. Navigation blocker: `routerEvents.onBeforeNavigate(listener)` whose listener may return `false` (or a promise of
     it) to cancel, applied to `<Link>`, `navigateTo()` and popstate (restore the URL), plus a `useBlocker(when)` hook
     (`packages/web/src/routing/router-events.ts:131-137`, `client/navigation/verbs.ts:45-50`,
     `client/navigation/navigation-root.tsx:~286-321`). Need: unsaved-changes guards; Back/Forward cannot be guarded today.
  4. `canAuthenticate(user, context)` with the request (and login method) where available
     (`packages/auth/src/services/auth.service.ts:164`, `assertCanAuthenticate` in `completeLogin` :870). Need:
     tenant-membership checks before tokens are issued.
  5. Per-site `locales` and `defaultLocale` in `web.sites.<key>.localeRouting` (validated as a subset of
     `app.localeCodes`), honoured by locale resolution, `changeLocaleCode`, `?locale=`/cookie switching and the
     route-locale build (`packages/web/src/sites/site-config.types.ts:31`, `routing/locale-routing.ts:~24-32`).
     Need: an Arabic-only site still switches to English via `?locale=en`.
- Parked (moved to T-171): per-site/theme font preload by family name (manual route: `metadata.links` +
  `fontPreload: false`); passkey `origin`/`rpID` as functions of the request (a config getter works, read per call in
  `packages/auth/src/auth-config.ts:390-410`).
- Status: done in 5.65.0. all five built: (1) `request` and `error` in the `http.errorResponse` context, (2) route option `rawBody` with `request.rawBody` / `rawBodyText()` in dev and production, (3) `routerEvents.onBeforeNavigate` and `useBlocker` for links, `navigateTo()` and Back/Forward, (4) `canAuthenticate(user, { via, request })`, (5) per-site `locales` / `defaultLocale` validated at boot, applied to prefix routes, the not-found pin, `?locale=`/cookie/header requests (answered in the site default) and the route-locale build. Client `changeLocaleCode` was not changed: a switch to a code outside the site's set is answered in the site default by the server. Specs per item; docs and skills updated.

### T-211 [feature] Serve web pages from the per-worker test server

- Source: 5.64.0 scaffold check (T-201), 2026-11-23.
- What and why: the per-worker test server (`packages/core/src/tests/worker-test-server.ts` →
  `createTestHttpServer({ loadAppModules: true })`) never calls `registerConfiguredConnectors()`, so the web connector is
  not started and every page answers 404 there (`start-http-development-server.ts:242-248` is the shared server's
  path, which does). 5.64.0 therefore keeps `src/test-global-setup.ts` for apps with `@warlock.js/web`
  (`generations/features/test.feature.ts`), and in those apps API tests still read worker 1's database.
- Evidence: on a fresh web scaffold without a global setup, `src/app/shared/tests/infrastructure.test.ts:20` gets
  `{"error":{"code":"notFound",...}}` for `GET /`; with the global setup it passes (2 of 2).
- 2026-11-26 findings check (Mentor Me F-4): the generated config still sets `maxWorkers: recommendedTestWorkers()`
  next to the global setup, so with `WARLOCK_TEST_DATABASES=2` 12 of 44 API tests failed. Interim guard: `maxWorkers: 1`
  (or a throwing setup) while the global setup exists.
- Acceptance: the worker server can start the web connector (one Vite per worker, or a shared Vite with per-worker
  HTTP), the starter's page test passes with two workers and no global setup, and the web scaffold drops the file.
- Status: done in 5.65.0. `createTestHttpServer({ web: true })` boots and starts the app's web connector on the worker's server (`tests/worker-web-connector.ts`) after the plugins and before `router.scan`; the worker's request helpers set it, and `warlock add test` no longer writes `src/test-global-setup.ts` for web apps (an existing one keeps working). Specs `worker-web-connector.spec.ts`, `worker-test-server.spec.ts`, `add-command-dry-run.spec.ts`. Checked on a fresh web scaffold with `WARLOCK_TEST_DATABASES=2` and two workers: the starter's page test (`GET /` text/html) passes, two API specs each read only their own worker's row (`current_database()` = `scaffold_app_test_1` / `_2`), and a page plus an API route in one file pass (`findings/5.65/reports/scaffold-live.md`).

### T-212 [bug] MongoDB relations integration suite: inferred foreign keys load nothing

- Source: 5.64.0 live run (T-014), 2026-11-23.
- What: `packages/cascade/tests/integration/mongodb/relations.test.ts` fails 7 of 20 tests on a real MongoDB 7
  (single-node replica set, `LOCAL_MONGO_URI`): `hasOne` "loads a single child by the inferred foreign key"
  (`expected null to be an instance of RelProfile`), `hasMany` (`expected [] to have a length of 2`), the inferred
  pivot, nested loading and `with()`. The same 7 fail on the 5.63.1 code (72debdc0a) with a fresh database, so it is not
  a 5.64.0 regression; the suite never ran on this server before (testcontainers, T-181).
- Acceptance: find whether the suite or the relation loader is wrong (compare the stored foreign key type with the
  parent id), fix it with the suite green on a live MongoDB.
- Status: done in 5.65.0. the suite was wrong: MongoDB's default naming convention is camelCase while the shared fixtures store snake_case keys; the harnesses accept `modelDefaults` and the relations suite passes `namingConvention: "snake_case"`. 20 of 20 on live MongoDB 7; the whole cascade MongoDB folder 114 passed, 1 skipped on the merged tree.

### T-213 [bug] `warlock e2e` on a fresh scaffold: env, cache driver and the components page

- Source: 5.64.0 scaffold check, 2026-11-23 (`findings/5.64/reports/scaffold-live.md`, git-ignored).
- What:
  - The e2e copy of the app gets no `.env`, so the starter dies with "no PostgreSQL user name specified"; then
    `src/config/cache.ts:44` (`env("CACHE_DRIVER") || "redis"` in production) stops it with `CacheConfigurationError`.
    The check passed only after adding `app.env` with the database and cache variables to both e2e files.
  - Chrome needs `--no-sandbox` when the server runs as root (the harness reads `WARLOCK_E2E_BROWSER`).
  - The design-system flows name `/dev/components` as their page, but that page answers 404 outside development and
    the scenes drive `/`: the components page is never captured.
  - Fresh-scaffold check warnings worth a template pass: `GR3001` x83 and `GR3002` x49 (mostly `src/app/auth`),
    `GR4001` x8, `GR3006` x2 (`src/web/dev/components.*`); the contact form UI lives in `src/web/home/components/`,
    outside the contact feature's `folders:`, so a contact task gets `GR7006` for editing it.
- 2026-11-26 findings check (Mentor Me U-3): the fixture's `env` option already overrides `NODE_ENV`
  (`packages/core/src/e2e/fixture.ts:218-221`); the scaffold's e2e files and design-system scenes just don't use it.
- Acceptance: `warlock e2e` runs the starter's scenes on a fresh scaffold with the documented env only; the
  design-system scenes capture the components page; a fresh scaffold's check has no template warnings.
- Status: done in 5.65.0. core reads `.env.e2e` (else `.env`) as the e2e app's base env, sets `WARLOCK_E2E=1`, takes `envFile`, and adds `--no-sandbox` as root; the starter's cache falls back to memory under e2e/test, the components page answers under `WARLOCK_E2E=1`, the design-system scenes drive `/dev/components`; the starter declares `grimoire/apps/default`, an `accounts` feature, a design-system `language` flow, `@proves` tests for every criterion, header sentences, and drops two unused files; core gives migrations under `models/*/migrations/` the `migration` role. Checked on a fresh scaffold: `warlock e2e` with only the documented `.env.e2e` passes both e2e files (14 captures incl. `/dev/components` in en and ar), and `warlock grimoire check --all` reports 0 errors, 0 warnings after a test and e2e run.

### T-214 [chore] Flaky spec under load: covered-click deadline in `core/src/e2e/page.spec.ts`

- Source: 5.64.0 verify, 2026-11-23.
- What: "keeps the covered reason when a later probe runs out of the deadline" fails with `expected 1 to be greater than
  1` in two of four full core runs on a loaded server (100 ms deadline, only one probe fits); it passes 3 of 3 alone.
- Acceptance: the spec controls time (fake clock or a probe counter that does not depend on wall time); 10 full runs
  green.
- Status: done in 5.65.0. the spec fakes only `Date` and moves the clock past the deadline at the second probe; asserts exactly two probes; green in every full core run of this release.

## 5.64.0 (2026-11-23)

Source: owner go-ahead 2026-11-23 (one minor for every open item) and the 2026-11-23 app findings page (T-209, T-210).
Shipped in release v5.64.0 (commit 7fb074f6e, publish run 45139988226, on npm 2026-11-23 09:12 UTC). Verification: one full verify pass (format, lint, public text, skills, release notes, strictness, typecheck, every package's tests, docs build) with the failed steps re-run after fixes, live PostgreSQL and MongoDB suites, and a scaffolded-app check (`findings/5.64/reports/`, git-ignored).

### T-144 [feature] Third measurement arm: the book alone

- Source: 5.55.0 build and pilot, 2026-11-16.
- What and why: the PLAN asks whether the book alone helps. The 5.55.0 measurement (T-136) compares the book, the written
  features and the skill together against nothing, so it cannot separate them. Add a third arm with the book only and no
  written features, same tasks and model.
- Evidence: T-136; `findings/6.0/PLAN-GRIMOIRE.md`.
- Acceptance: the measurement reports three arms (nothing, book only, book with features and skill) on the same ten
  tasks, with the numbers recorded as measured in the release summary.
- Done 2026-11-23 on the published 5.64.0 code (`findings/5.64/reports/M-measure.md`, git-ignored; same ten tasks,
  Sonnet x 2 reps): book only vs nothing recall +0.092 (CI +0.002 to +0.176) with 1.95 fewer grep calls; book with
  written features and the skill vs book only recall -0.081 (CI -0.165 to -0.004). The book alone helps; the written
  features and skill added nothing on these tasks. Haiku: no arm differs from nothing. Numbers are recorded here, not
  in the 5.64.0 summary, which shipped before the run.

## Tasks

Ordered by value: security first, then performance, then features and bugs. Line numbers are as of 5.53.0; entries
T-100 and later are checked against 5.53.1.

### T-207 [decision] Grimoire: approved screenshots per criterion and language, a design-system feature, a bird-view

- Source: owner, 2026-11-23 (chat).
  - Agents (Claude or Codex) remove, change or add behaviour nobody asked for as a project ages; the owner wants a
    visual place to catch it.
  - In a two-language project every acceptance criterion counts once per language.
  - RTL layout (for example inputs aligned right in Arabic) is a criterion of a design-system feature, not a test
    special case.
  - Better navigation between features, flows and criteria.
- Today (5.63.1):
  - Flows have `## Cases` (`CASE_QUESTIONS`, `packages/grimoire/src/contracts/written.ts:163`), criteria `AC-n` and
    `@proves` tests with pass/fail/no-test status.
  - Screenshots are hand-attached image lines, checked only for existence (`check/rules/screenshots.ts`, GR2014).
  - The product map has feature and flow pages but no criterion-level view, no per-language result, no screenshot
    history and no "changed since approved" state.
- Proposal, in phases (one minor each, or one minor for 1-2):
  1. Bird-view. One matrix in the Grimoire tab:
     - rows: feature > flow > criterion, collapsible;
     - columns: the app's languages (and apps where a criterion differs by app);
     - cells: test status and a screenshot thumbnail;
     - a jump-to search for any feature, flow or `AC-n`.
       Built from existing data first.
  2. Criteria times languages. Languages come from the app's config, so an agent writes each criterion once and it
     counts once per language. A `@shows <feature>/<flow> AC-n` line on a browser test saves one screenshot per
     language (network mocked for the failure cases). `grimoire check` lists the missing cells. Add the case
     questions `server unreachable` and `server error`.
  3. Approved baselines: the drift guard.
     - Each screenshot has an approved version.
     - A new capture that differs, a criterion or flow that disappeared, and a `@proves` test that was deleted all
       show as "changed, not approved" in the matrix, with old and new side by side.
     - The owner approves or rejects. The reviewer agent must list every unapproved change in its report.
  4. Design-system feature.
     - Skills create a `design-system` feature first in every project. Its criteria cover direction, spacing, colors,
       components and error messages. UI flows name it in `affects`.
     - The scaffold adds a dev-only components page that renders each component in each language and theme, and the
       design-system screenshots come from it.
- Screenshots are optional (owner, 2026-11-23): a project setting `changed` (default), `all` or `off`.
  - With `changed`, only the flows of the features the task touched are captured, and a full pass runs before a release.
  - A capture happens only for a criterion that has a `@shows` test, so an app without such tests pays nothing.
  - A flow can opt out with `screenshots: false` in its front matter.
  - The cheap checks (lint rules, guard, locked tests, T-208) stay on everywhere.
  - The bird-view works without screenshots and then shows test status only.
- Acceptance: on the scaffold app, login's criteria show `en` and `ar` cells with screenshots. A left-aligned input in
  `ar` turns its design-system cell red. A removed case shows as "changed, not approved" until it is approved.
- Shipped: `@shows` scenes and `shows()` (one screenshot per language), `grimoire/settings.md` (languages, screenshot mode `changed`/`all`/`off`, rules, protected areas), the approved baseline `grimoire/approved/baseline.json` with drift ("changed, not approved"), `warlock grimoire approve`/`reject` and the tab's buttons, `GR4013`-`GR4019`, `GR9010`, `UI_CASE_QUESTIONS` (`GR1012`), the Bird view tab (`GET /matrix`), the design-system feature and the starter's components page. Acceptance adjusted to the starter's contact feature (no web sign-in page in the starter).
- Verified: unit and golden specs; on a scaffolded app `GRIMOIRE_SHOTS=all warlock e2e` captured 12 images (en + ar), `approve --all` created the baseline, `text-left` on the contact input gave `GR3007` and failed `design-system/direction AC-1` in `ar` only, deleting a case gave `GR4018` until approved. Open follow-up: T-213.

### T-208 [decision] Drift controls: turn rules into checks, lock scope and tests, guard a change against its task

- Source: owner, 2026-11-23 (chat: AI agents drift on every project by removing, changing or adding things unasked;
  add restrictions and controls).
- Proposal, in priority order:
  1. Repeated corrections become checks, not prose. Each rule the owner keeps repeating gets a lint rule or test in
     the scaffold, for example:
     - CSS logical properties only (no `left`, `ml-*`, `text-left`), so RTL works;
     - no generic "Something went wrong";
     - no `kind` discriminators;
     - no `.js` imports.
  2. `warlock grimoire guard <task>`: the diff checked against its task.
     - A Grimoire task names its `feature` and `flow`, and Grimoire knows which files each feature owns.
     - The guard lists changed files outside the task's features or its own `Files:` line, deleted `@proves` tests,
       and removed criteria, cases or flows.
     - It runs in CI and as an agent hook.
  3. Locked tests.
     - The planner writes the acceptance tests first; implementer briefs mark them read-only, and the guard flags
       edits to them.
     - A check bans `.skip` and `.only`, and flags a test change that drops assertions.
  4. Protected areas need the task to name them: migrations, auth, public API, config, lockfile and new
     dependencies. A public API snapshot makes any change to exports deliberate.
  5. An independent reviewer gets the task and the diff, not the author's summary, with one fixed question: "list
     every change the task did not ask for".
  6. Approved visual baselines (T-207, phase 3).
  7. Traceability: every commit names its task, and CI rejects app commits without one (app repos only; never in
     public text).
- Acceptance per item: shipped in the scaffold and the skills, documented, and shown on a demo diff that adds an
  unasked file, deletes a proving test and uses `ml-4`. All three are caught.
- Shipped all seven items: code rules `GR3007`-`GR3010` with `grimoire-allow`, `warlock grimoire guard` (`GR7006`-`GR7012`, `GR9008`, `GR9009`, `--hook` for a Claude Code `Stop` hook that never traps an agent, including `stop_hook_active`), locked tests and `.only`/`.skip` (`GR4011`, `GR4012`), protected areas and `warlock grimoire approve api` (`GR7013`), skills `guard-a-change` and `review-a-change`, approved visual baselines (T-207), and commit traceability (`--commits`). Scaffold: CI workflow, `.claude/settings.json` hook, `AGENTS.md` section, `git-workflow` skill.
- Verified: specs; on a scaffolded app the demo diff (unasked file, deleted proving test, `ml-4`) gave `GR7006`, `GR7008`, `GR3007` and exit 1; `--hook` exits 0 with `stop_hook_active`, 2 without, 0 with no task.

### T-201 [bug] The shared test HTTP server reads `<db>_test_1` while workers write `<db>_test_<poolId>`

- Evidence named: scaffold `src/test-global-setup.ts`, scaffold `src/config/database.ts`, `packages/core/src/tests/reset-test-database.ts:49-60`.
- Checked 2026-11-22: confirmed as name resolution. The main-process server has no `VITEST_POOL_ID`, so it reads
  `<db>_test_1`; worker N writes `<db>_test_N` (scaffold `src/config/database*.ts`, `reset-test-database.ts:49-60`).
  Spec in `packages/core/src/tests/reset-test-database.spec.ts`. 5.63.0 documents it (scaffold comment, testing page).
- Open: a real fix needs a design: one shared server cannot serve several worker databases. Options: the server
  picks the data source per request from a worker header the request helpers send, or the scaffold starts one server
  per worker. Workaround: `createTestHttpServer()` per test file.
- Shipped for API routes: the request helpers start an HTTP server inside each Vitest worker on first use (`packages/core/src/tests/worker-test-server.ts`), so a request reads the worker's own database. An app with `@warlock.js/web` keeps `src/test-global-setup.ts`, because the worker server does not start the web connector (follow-up T-211).
- Verified: unit specs; on a scaffolded PostgreSQL app with two workers each worker's server returned only its own row (`current_database()` `scaffold_app_test_1` / `_2`); the starter page test passes with the web global setup.

### T-209 [bug] `scry --search` drops every non-Latin letter, so Arabic queries fail with GR9006

- Source: app findings page above (F5), run by the reporter on 5.63.1, 2026-11-23.
- Evidence: `packages/grimoire/src/scry/search.ts:107` `wordsOf()` lower-cases, then `.replace(/[^a-z0-9]+/g, " ")`,
  so Arabic (or accented Latin) text in the query and in the book becomes empty; `scry --search "شحنة تكلفة"` answers
  GR9006 "has no letters or digits".
- Fix: one Unicode tokeniser for the query and the indexed text (`normalize("NFKC")`, lower-case,
  `[^\p{L}\p{N}]+` with the `u` flag); for Arabic also strip tatweel and diacritics and unify alef, ya and ta-marbuta
  forms.
- Acceptance: an Arabic query matches an Arabic feature title and flow text; accented Latin still matches; specs;
  docs and CHANGELOG.
- Shipped: one Unicode tokeniser (`wordsOf()` in `packages/grimoire/src/scry/search.ts`) for the query, the index and the `GR9006` check, with Arabic normalisation and light article stripping, and Arabic stop words.
- Verified: `src/scry/search-unicode.spec.ts` and the search goldens.

### T-210 [bug] `whereSearch` / `whereFullText` on PostgreSQL always use the `english` configuration

- Source: app findings page above (F6), run by the reporter on cascade 5.63.1 and PostgreSQL 18.7, 2026-11-23.
- Evidence: `packages/cascade/src/query-builder/query-builder.ts:821-841` (`whereFullText(fields, query)`,
  `orWhereFullText`, `whereSearch(field, query)` pass no language); `packages/cascade/src/drivers/postgres/postgres-query-parser.ts:1021-1046`
  (`safeLanguage()` falls back to `"english"` and reads `data.language`, which no builder method sets). Arabic partial
  words («الخامس», «رمان») never match «شحنة الرمان الخامسة». The index side already takes a language
  (`postgres-sql-serializer.ts:387`, `postgres-migration-driver.ts:570`). Docs and the `query-data` skill describe
  `whereSearch` as pattern matching; the contract's `textSearch(…, { language })` example points at a base method that
  throws (`query-builder.ts:847-853`).
- Fix: an options argument `{ language?, weights? }` on `whereFullText`, `orWhereFullText` and `whereSearch` (and the
  contract); a per-data-source default text-search configuration that `createFullTextIndex` uses too, so the index
  stays usable (default stays `english` in a minor; document `simple` for non-English apps); a PostgreSQL substring
  helper (`whereContains`, escaping `%`, `_`, `\`); docs and skill say what `whereSearch` means on each driver; fix the
  `textSearch` example.
- Acceptance: the reporter's spec (`whereSearch("title", "الخامس", { language: "simple" })` emits `'simple'` twice)
  passes; a live PostgreSQL check finds the partial Arabic word through `whereContains`; docs, skill, CHANGELOG.
- Shipped: `{ language, weights }` on `whereFullText`/`orWhereFullText`/`whereSearch`, the PostgreSQL `textSearchConfig` data-source option used by the index too, `whereContains`/`orWhereContains`, typed and validated full-text index weights (`FullTextIndexWeight`), docs and the `query-data` skill.
- Verified: unit specs; live PostgreSQL 16 suite `tests/integration/postgres/full-text-5-64-live.test.ts` (partial Arabic word via `whereContains`, literal `%`/`_`, `whereSearch` with `simple`, `orWhereFullText`, index weights) green.

### T-182 [feature] Production monitor: closed URLs hit with a request body differ from an unknown URL

- Source: 5.61.0 review, 2026-11-20.
- What and why: 5.61.0 makes closed monitor URLs answer like an unknown URL for `GET` and `HEAD` (same body, headers,
  rate-limit headers and 429). For `POST` and other methods with a body, an unknown URL can answer 400/413 from body
  parsing before routing, while the monitor refuses before reading the body and answers 404. That difference existed
  before 5.61.0; `devtools/security.mdx` now says so.
- Evidence: `packages/devtools/src/production/http/mount.ts` (the gate and `notFound`), `answerUnknownUrl` in
  `packages/core/src/router/router.ts`.
- Acceptance: a spec sends the same malformed and oversized bodies to a closed monitor URL and an unknown URL and gets
  the same status and body; the security page sentence is narrowed back if it matches.
- Shipped: a closed monitor URL hit with a body defers the refusal until Fastify read the body (`preValidation`), so bad, oversized and wrongly typed bodies get the app's own 400/413/415 like an unknown URL.
- Verified: `tests/production/http/catch-all-404.spec.ts` (with and without a catch-all, three closed routes).

### T-181 [chore] Testcontainers-based integration suites cannot start on this server

- Source: 5.60.0 live PostgreSQL run, 2026-11-19. The 7 cascade PostgreSQL suites that start their own containers
  fail with ECONNRESET here and left 21 idle `postgres:16-alpine` containers behind (stopped and removed 2026-11-19
  at the owner's request; Docker still lists them as "Removal In Progress" because overlay2 reports the mounts busy).
- What: give the integration harness a way to use an existing database from env (`LOCAL_PG_*` / a Mongo URL) for every
  suite, so live runs need one named `--network host` container and no testcontainers.
- Shipped: `startPostgresHarness` / `startMongodbHarness` connect to an existing server from `LOCAL_PG_*` / `LOCAL_MONGO_*` (`packages/cascade/tests/integration/README.md`).
- Verified: the cascade PostgreSQL integration suites (143 tests) and MongoDB suites ran on named containers on the host network. Note: containers behind the docker bridge reset every connection on this server; use `--network host`.

### T-168 [feature] Stamp releases from the app's release flow and add a "What's new" view to the Product map

- Source: app review https://claude.ai/artifact/VBTrUkTUGtkYXMp7xox8Pk (5.58.0): the app shipped two releases but its Grimoire had none, so every changelog line read "Not released yet".
- What and why: `warlock release` (or the package version and git tags) should stamp the changelogs and write the release file; the Product map gets a "What's new" view per release.
- Evidence: the release and changelog reading code is under `packages/grimoire/src/` (find `release` and `changelog`); the Product map "What changed" list is `packages/grimoire/ui/product-map.js:579` (T-159 redesigns it first).
- Acceptance: after a release, the changelog lines carry the version and the Product map shows a "What's new" view; specs; docs and CHANGELOG entry.
- Shipped: `warlock grimoire release [version] --stamp [--date]` moves the unreleased feature changelog entries under the release and writes a missing release file; the Product map's What's new view (`GET /product/whats-new`, share routes and both static exports).
- Verified: `src/releases/stamp.spec.ts`, `tests/stamp-release.spec.ts`, product-map specs.

### T-172 [bug] Product map and developer UI issues seen in screenshots, no runnable repro yet

- Source: app review https://claude.ai/artifact/VBTrUkTUGtkYXMp7xox8Pk (5.58.0, 1440 px and 390 px, light and dark). Each item was observed through screenshots only; none has a runnable repro, so each needs reproducing before a fix.
- Items:
  1. Repeated rows in "Where you see it" on a feature page (the same page listed several times, one row per block). Partly checked: the row key includes the block (`packages/grimoire/src/devtools/product-map.ts:319`); whether the UI renders the block name is unverified (`packages/grimoire/ui/product-map.js`, the appearances list). Likely fix: show the block name or group by page.
  2. Developer feature page shows one card per finding in a very tall, ungrouped list with the neighbour graph underneath (`packages/grimoire/ui/grimoire-view.js`); the Check tab already groups the same findings. Likely fix: group by code and collapse, graph above.
  3. Raw ids and code terms on business screens: app group headings show ids instead of titles, "For free" in the flow meta line, raw case keys in "What if...", AC/T references in "What changed" (`packages/grimoire/ui/product-map.js`, near `:255` and `:694`; T-159 touches the "What changed" part).
  4. Overview task count ("0 open, 1 waiting") disagrees with the tab badge ("Tasks 1") when a task has the status "waiting for approval".
  5. Modules graph unreadable on a large app (labels cut from the left and overlapping, one 2,548-file node). Design opinion: cut labels from the right, split sites from modules, offer a top-N matrix.
  6. Phone width (390 px): the tab bar hides 5 of 8 tabs behind a fade with no hint, and the Apps page is very tall. Likely fix: a visible "more" control or a select; collapsed groups on Apps.
- Acceptance: for each item, a repro (a spec on the view data or a screenshot test) before the fix; items 5 and 6 need an owner design call first.
- Shipped all six items (each with a spec on the view data or the DOM): pages listed once with their blocks, findings grouped with the graph above the flows, app titles and plain case questions without ids, the task tile counts every open task, the modules graph (right-cut labels, rings, top-20 matrix above 40 modules), the phone tab bar wraps and long Apps groups start closed.
- Verified: `src/devtools/view.spec.ts`, `product-map-view.spec.ts`, `matrix.spec.ts`.

### T-147 [chore] Real passkey sign-in in a browser

- Source: 5.56.0 security review and end-to-end run, 2026-11-17.
- What and why: passkey registration and sign-in were only tested against a fake adapter; no real WebAuthn ceremony
  ran (headless Chromium can do it with a virtual authenticator through CDP).
- Evidence: `packages/devtools/src/production/auth/passkeys.ts`, `findings/5.56/reports/E2E.md`.
- Acceptance: a Playwright run with a CDP virtual authenticator registers a passkey, signs in with it, and uses it as
  the step-up for recovery codes.
- Shipped: `packages/devtools/tests/production/passkey-browser.spec.ts` with a CDP virtual authenticator (`core/src/e2e/webauthn.ts`, not exported) against a real production monitor fixture: password + TOTP, passkey registration, passkey sign-in, passkey step-up for recovery codes.
- Verified: the spec passed on this server with Chrome (the dashboard buttons are not clicked; the ceremony is real).

### T-138 [chore] Build a book of the release gate's blog app in CI

- Source: 5.55.0 build and pilot, 2026-11-16.
- What and why: the PLAN's acceptance asks for a book of a real app, but 5.55.0 did not build one in CI. The release
  gate already builds the blog app from the packed tarballs, so the same run can build and check its book.
- Evidence: `tools/release/ci/blog-check.mjs`.
- Acceptance: the release gate builds the blog app's book, runs `warlock grimoire check` on it, and fails when either
  step fails.
- Shipped: `tools/release/ci/blog-check.mjs` installs `@warlock.js/grimoire` from the tarballs and runs `warlock grimoire build` and `check` on the blog app as its last step.
- Verified: in the 5.64.0 release gate run (blog step).

### T-139 [bug] Tooling commands exit before Grimoire's cached-routes fallback when the app's preload fails

- Source: 5.55.0 build and pilot, 2026-11-16.
- What and why: when the app's config or bootstrap fails during core's command preload, `warlock grimoire build` and
  `warlock grimoire check` exit before Grimoire can fall back to cached routes (GR8002). `warlock inspect` has the same
  problem. Core needs a way for tooling commands to catch a failed preload so they can continue.
- Evidence: `packages/grimoire/src/warlock/commands.ts`, `packages/grimoire/src/warlock/actions.ts:61-70` (the GR8002
  fallback); `packages/core/src/cli/cli-commands.manager.ts` (command preload).
- Acceptance: with a broken config, `warlock grimoire build` reports GR8002 and uses cached routes when they exist; a
  spec covers a failing bootstrap for `grimoire build`, `grimoire check` and `inspect`.
- Shipped: `CLICommandPreload.tolerant` and `preloadError`; `warlock grimoire build`/`check` and `inspect` continue after a failed preload, so the cached-routes fallback (`GR8002`) works.
- Verified: `cli-commands.manager.tolerant-preload.spec.ts`, `inspect-command.test.ts`.

### T-140 [feature] Top-level files of a mobile app folder are missing from the book

- Source: 5.55.0 build and pilot, 2026-11-16.
- What and why: `collectFiles({ dirs })` scans folders only, so a mobile app's top-level files (`App.tsx`, `index.ts`)
  are not in the book. Add file entries or a skip list to `collectFiles`.
- Evidence: `packages/grimoire/src/warlock/adapter.ts` (mobile source folders),
  `packages/core/src/tooling/inspect/collect-files.ts`.
- Acceptance: a mobile app fixture with `App.tsx` and `index.ts` at its root lists both in the book; a spec covers the
  new file entries (or the skip list).
- Shipped: `collectFiles({ files })` and the Warlock adapter list a mobile app's top-level code files; the book fingerprint covers them (`packages/grimoire/src/book/build.ts`).
- Verified: `src/book/top-files.spec.ts`, inspect-files spec.

### T-036 [feature] Database cache driver: one upsert per `set`, lean `get`

- Source: security and performance audit of 2026-11-11.
- What and why: `DatabaseCacheDriver.set` does a read then an insert or update, and `get` hydrates a model per read.
  A single upsert needs a unique index on `key` that the driver cannot assume today.
- Evidence: `packages/core/src/cache/database-cache-driver.ts:85`, `:128`.
- Acceptance: the cache migration ships the unique index; `set` uses one upsert with `conflictColumns: ["key"]`;
  `get` reads a raw row; specs on both database drivers.
- Shipped: the driver detects the unique `key` index once and then writes with one upsert by default (`upsert: false` keeps the read first). The live spec found the driver could not write on PostgreSQL at all (`expires_at` vs `expiresAt`, `Infinity` in number columns, non-JSON strings); fixed in the same release.
- Verified: `src/cache/database-cache-driver.live.spec.ts` green on PostgreSQL 16 and MongoDB 7.

## Not released: agent test (2026-11-22)

### T-205 [chore] Agent test: `scry` (5.63.1) against grep for finding the files to change

- Source: owner, 2026-11-22 (the agent test agreed after 5.63.0; owner asked to run it unattended and mail the result
  with a recommendation, plus advice on faster, lower-token, scope-safe agent work).
- What: 10 localization tasks from held-out app commits (book built before each fix), Sonnet with and without scry, 2
  repetitions (Haiku as an extra arm if budget allows); tool calls, grep calls, tokens, cost, time, first-file accuracy,
  recall. Brief: `findings/agent-test/BRIEF.md` (git-ignored); report `findings/agent-test/REPORT.md`.
- Acceptance: report with per-task tables, medians, paired CIs and a verdict; owner mailed.
- Done 2026-11-22: 60 runs (Sonnet 2 x 10 x 2 arms, Haiku 1 x 10 x 2), $7.22; no run edited a file or read outside its
  tree. Sonnet medians grep-only -> with scry: tool calls 10 -> 8, grep-like 5.5 -> 4.5, reads 4 -> 1, cost $0.178 ->
  $0.119, first file right 50% -> 65%, mean recall 0.44 -> 0.50, mean precision 0.29 -> 0.40. Clear of zero: grep calls,
  output tokens, precision. Haiku mostly ignored scry. Owner mailed with the recommendation; follow-up is T-206.
- Verified: medians recomputed from `findings/agent-test/results.json`.

## 5.63.1 (2026-11-22)

Source: the same app findings page (F4).

### T-204 [bug] PostgreSQL `date` columns read back as server-local midnight; `clientOptions.types` is discarded

- Source: same app findings page (F4, added 2026-11-22 after 5.63.0 was dispatched); repro run by the reporter on
  cascade 5.62.0 with PostgreSQL 18.7: under `TZ=Africa/Cairo` a `date` of `2026-08-24` reads back as
  `2026-08-23T21:00:00.000Z`; a custom 1082 parser in `clientOptions.types` is never called.
- Evidence (re-read on `main` at `e87c03a20`): `packages/cascade/src/drivers/postgres/postgres-driver.ts:98-116`
  (`createPostgresTypes` overrides only int8), `:466` (`poolConfig.types = createPostgresTypes(pg.types)` always,
  overwriting `clientOptions.types`); `postgres-type-converters.ts:29` (`[1082, toDate]` never runs: pg already
  returned a `Date`). The session `TimeZone` is pinned to UTC; the Node process zone is not.
- Fix: parse `date` (1082, and the 1182 array) as UTC midnight in `createPostgresTypes` (keep `infinity` and BC values
  on pg's parser); when the app passes `clientOptions.types`, use it instead of the built-in overrides.
- Acceptance: spec with `TZ` ahead of UTC (or the parser called directly under a forced offset): `2026-08-24` reads as
  `2026-08-24T00:00:00.000Z`; a custom `types` object is used; docs (PostgreSQL driver page), CHANGELOG.
- Shipped: 5.63.1 (`2b963e495`, tag `v5.63.1`, run 44964391841). Verified by `packages/cascade/src/drivers/postgres/postgres-date.spec.ts` and one full pass.

## 5.63.0 (2026-11-22)

Sources: the 2026-11-21 scry field report and benchmark (T-188..T-197) and an app findings page,
https://claude.ai/artifact/FJ9uNFjxfnijeXb6fYo97J (T-198..T-203). Release-bar eval on the shipped search: held-out
commit titles 72/105 at hit@20, feature/flow names 60/60.

### T-198 [bug] `.default("word")` on a column is written as raw SQL

- What and why: `string(20).default("agency")` emits `DEFAULT agency`; PostgreSQL rejects the batch ("cannot use column
  reference in DEFAULT expression"), and the message names neither the column nor `defaultString()`.
- Evidence: `packages/cascade/src/migration/column-builder.ts:138-142` (`default()` always sets `isRawDefault = true`),
  `packages/cascade/src/drivers/postgres/postgres-sql-serializer.ts:202-210` (raw default unquoted).
- Fix (as built): the PostgreSQL driver stops on a raw default that is a bare identifier and not a SQL keyword, naming
  the column and `defaultString()` (`packages/cascade/src/migration/raw-default.ts`). Not at definition time: MongoDB
  ignores column defaults, so a bare word there was harmless. Review found the scaffold's `role` column used
  `.default("user")`, which PostgreSQL reads as `CURRENT_USER`; the template now uses `.defaultString("user")`.
- Acceptance: spec: `default("agency")` throws with `defaultString`; `default("NOW()")`, `default("CURRENT_TIMESTAMP")`,
  `default(1)` unchanged; docs, CHANGELOG.
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

### T-199 [bug] The rollback error suggests `--prune-missing`, which `warlock migrate` does not accept

- Evidence: `packages/cascade/src/migration/migration-runner.ts:1636-1641` (message), `packages/core/src/cli/commands/migrate.command.ts`
  (no such option), `packages/core/src/database/migrate-action.ts:219`, `:234` (no `pruneMissing` passed).
- Fix: add `--prune-missing` to `warlock migrate` and pass it to `rollbackMigrations` and `freshMigrate`.
- Acceptance: spec: with an orphan migration record, `migrate --fresh --prune-missing` removes it and completes; docs,
  CHANGELOG.
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

### T-200 [bug] `requireUser()` guest redirect is serialised as a page body when the reply is sent asynchronously

- What and why: with an async `onSend` hook (core compression), `response.sent` is still false after `redirect()`, so
  the page pipeline treats the returned `Response` as a 2xx body and `JSON.stringify`s it: "Converting circular
  structure to JSON", plus "send() called on already-sent response". Two error logs per signed-out page hit.
- Evidence: `packages/web/src/session/require-user.ts:126-128` (and `requireGuest`), `packages/web/src/server/execute-page-request.ts:267`
  (`responseSent: response.sent`), `packages/web/src/server/render-page.ts:1138-1146`; the test `ReplyShim`
  (`packages/web/src/server/__fixtures__/core-http.ts:156`) marks `sent` synchronously, so no spec caught it.
- Fix: a middleware that returns the core `Response` counts as sent; never `JSON.stringify` a `Response`.
- Acceptance: the reporter's spec (real Fastify reply with an async `onSend` hook) passes; docs if behaviour is described; CHANGELOG.
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

### T-202 [bug] Unconfirmed: the 403 page renders inside the root layout without the layout's loader data

- Needs: a page whose middleware throws `ForbiddenError` under a layout with a loader (`packages/web/src/server/render-page.ts`).
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

### T-203 [bug] Unconfirmed: `.apk` files from `public/` are served with an empty `Content-Type`

- Checked 2026-11-22: not reproduced. `packages/core/src/http/lazy-static-mime.spec.ts` serves `downloads/x.apk`
  through `registerLazyStatic` and gets `application/vnd.android.package-archive` (`@fastify/static` 10.1.5 via
  `@fastify/send` 4.1.1); core sets no content type. Likely the reporter's proxy or a custom header.
- Shipped: not reproduced; the content-type spec ships in 5.63.0 as coverage; closed.

### T-189 [bug] `scry --search` drops a hit unless it contains every query word

- What and why: agents search with sentences (commit titles, bug reports). One missing word scores 0, so 0 of 36
  sentence queries found the right file in the top 20. With two keywords, 11 of 36 did. Agents then fall back to grep.
- Evidence: `packages/grimoire/src/scry/query.ts:780` (every word is a token, no stop words), `:716` (all tokens must be
  in id + detail), `:675-700` (`partMatches`/`bodyMatch` need every token in one part), `:704-738` (`scoreOf` has no
  partial level).
- Fix (decided by an offline eval on the same app's book, 2026-11-21; 36 queries, hit@20 = an expected file in the
  top 20): replace the all-or-nothing levels with one BM25F score over fields: id/path words split on `/ - _ .` and
  camelCase (weight 3), export names (2), `about` (1), written body text (1); light stemming (s, es, ing, ed), an
  exported extendable stop-word list, IDF. Measured: full sentences 0/36 today → 29/36 (hit@1 16, recall@20 0.41,
  about 2 ms a query, index rebuilt from the facts in 0.2 s); two keywords 11/36 → 19/36. The patched scorer (partial
  matches + word-start, T-191 below) reached only 19/36 on sentences. Local embeddings (MiniLM, bge-small) and
  BM25+embedding hybrids did not beat BM25F (best hybrid 28/36, lower hit@1) and cost a 742 MB dependency, a stored
  index and about 1 GB RAM to build: no embeddings. Keep ids such as `WL9003`, `AC-5` as tokens. Tell agents (help,
  skill) to pass the whole sentence: with BM25F sentences beat two keywords (29 vs 19 of 36).
- Confirmed by a second, held-out eval (2026-11-21; 200 seeded commits, tuned only on a 95-commit practice half,
  scored once on the 105-commit test half): full titles hit@20 today 0, planned partial-match fix 45, BM25F 72
  (hit@1 37, MRR +0.167 over the partial-match fix, 95% CI 0.09-0.25); two keywords 18 / 25 / 31. Tuning did not
  generalise (70 vs 72): keep the weights above. On 20 books built from the commit before each fix (no fix text in
  the book): 0 / 5 / 9 of 20.
- Must keep exact names on top: on 60 feature and flow titles today's levels find 60/60 (first in the all-type
  list 36 times), plain BM25F only 48/60 (first 13 times), because written content ranks below files sharing the
  words. So: keep today's exact / prefix / whole-word name levels as a first tier above every BM25F score, BM25F
  ranks the rest. Page route text: today 134/149, BM25F 121/149: the same tier fixes it.
- Acceptance: spec in `src/scry/search.spec.ts`: "the change history screen needs a better ui" ranks
  `mobile/src/app/change-history.tsx` first; a flow's exact title ranks that flow first; existing all-word specs
  keep their order; `scry --help`, the `use-the-grimoire` skill and the scry docs page describe the rule. Before the
  release, re-run the eval harness (`findings/scry-eval/`, git-ignored, in the main checkout; `round2/` holds the held-out set) on the real implementation: test-half full titles at
  least 70/105 at hit@20 and feature/flow names at least 58/60.
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

### T-190 [bug] `scry --route "GET /chat"` cannot find a page served by the web dispatch route

- What and why: in a `@warlock.js/web` app every page sits behind `GET /*`, so `facts.routes` never holds the page
  path and the lookup throws GR9002 while the book lists the page. 0 of 7 page lookups worked; the hint ("Run warlock
  routes") leads to `GET /*` only.
- Evidence: `packages/grimoire/src/scry/query.ts:304-331` (`scryRoute` searches `facts.routes` only), `:348-355` (page
  lookup only for routes flagged `isPage`), `routeMatches` in `packages/grimoire/src/bookmap/steps.ts:35` (no wildcard).
- Fix: for GET/HEAD with no API match, look the path up in `facts.pages` (and mobile screens) with
  `normalizeRoutePath`; return the page and the import closure of its file, setup file and layouts (as `scryImpact`
  builds at `:229-250`); when several sites share the path, return all of them (optional `--site`); add matching pages
  to the GR9002 hint.
- Checked offline on the same book: all 7 failed page URLs resolve to the right page file by a `facts.pages` lookup
  (pages have no method field; 15 routes use `:param`, none use brackets); `GET /` matches 3 sites. Second eval:
  all 149 pages and mobile screens resolve to the right file; 133 to exactly one file (147 with the site given); 7
  paths are shared (`*`, `/`, `/login`, `/privacy`, `/support`, `/terms`, mobile `/`).
- Acceptance: spec with `routes = [GET /*]` and a `/chat` page returns the page; a path shared by two sites returns
  both; docs and `--help` say `--route` takes page URLs.
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

### T-191 [bug] `scry --search` ranking: substring matches on long block ids, output grouped by type before score

- What and why: when a query matches, the right file still ranks 4th to 15th or is cut. Two unrelated billing blocks
  matched a sentence because a block id is the slug of its whole text (200+ characters) and tokens match as
  substrings (`ui` matches `build`). The output is grouped by type, so a file that scores 6 prints under blocks that
  score 2. Hits carry no app, so web and mobile ties fall back to alphabetical order.
- Evidence: `packages/grimoire/src/scry/query.ts:587-599` (block id = full slug), `:713-716` (`includes`), `:752-771`
  (`pickHits` regroups by `TYPE_ORDER`, `:492-503`), `:745` (tie-break by id); `ScryHit` in
  `packages/grimoire/src/contracts/scry.ts` has no app field.
- Fix: with the BM25F scorer of T-189 (which tokenises whole words, so `ui` no longer matches `build`): index a block
  by `<app>/<page>` with its text as body, not as a 200-character id; print in score order (keep features and flows
  first only on equal score, which the skill documents), show the score; add `app` to page, screen, block and file
  hits and an `--app` filter; a page or screen file outranks its helper files on equal score. The eval showed type
  grouping alone hides files: with partial matching but grouped output, the first right file was in the visible top
  5 for 1 of 36 sentence queries.
- Not in scope (vetting): the flat `WRITTEN_BOOST` removal the report suggests; written-first ranking is documented
  in the skill and worked for the keyword queries that succeeded. Revisit only with data.
- Acceptance: specs for `ui` not matching `build`, a long block id not matching an unrelated sentence, a higher-scored
  file printed above a lower-scored block, the `--app` filter; docs, skill, CHANGELOG.
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

### T-192 [bug] Route facts that shrank to a handful of routes are still reported "fresh"

- What and why: an app's facts cache once held 10 routes (core and dispatch) instead of 277 and every route answer was
  silently wrong: GR9002 for routes that exist, `routes: []` in `--impact`, no note. The reporter could not reproduce
  the write in five attempts; what is confirmed is that freshness never looks at the facts themselves.
- Evidence: `packages/grimoire/src/book/build.ts:264-272` (`bootState` compares input hashes only), `:340-362` (a
  fresh read replaces `facts.routes` with no check); `packages/grimoire/src/contracts/scry.ts:42-43` (impact answers
  drop the freshness field) and `notesOf` in `query.ts:35-43` (notes only for stale/missing). Candidate causes, not
  reproduced: an HMR reload removes a routes file's routes before re-importing it and a failed import leaves them out
  (`packages/core/src/dev-server/module-loader.ts:219-230`, rethrow at `:208`), or the dev panel's first live read
  (`packages/grimoire/src/devtools/snapshot-source.ts:155-163`, started by `warm()` in `devtools/index.ts:127`) runs
  before the routes finish loading.
- Fix: store route/page counts with `boot` in the manifest; in the live path never replace a stored list with one
  under half its size without a note, and skip the write; a GR9002 on facts with no route that has a `sourceFile` says
  "route facts look incomplete; run warlock grimoire build"; impact answers carry a route-freshness note.
- Acceptance: specs: a live read returning 10 routes over a stored 277 keeps the stored list and adds the note; GR9002
  wording on core-only facts; impact note. Try to reproduce the HMR path (route file that throws on reload while the
  dev tab is open) and fix it if it is the cause.
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

### T-193 [bug] `scry --json` prints errors as text on stderr and nothing on stdout

- What and why: a caller that parses stdout gets an empty string and exit 1, with no code.
- Evidence: `packages/grimoire/src/warlock/actions.ts:405-423` (`runScry` catch calls `reportError`), `:43-55`
  (`reportError` writes text with `io.err`).
- Fix: under `--json` print `{ "type": "error", "code", "message", "fix" }` on stdout, exit 1; add `ScryError` to
  `contracts/scry.ts` so MCP and the CLI share it.
- Acceptance: spec for `runScry` with `json: true` and an unknown route; docs.
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

### T-194 [bug] Dev tab reports route facts "fresh" for about a minute after a route file changed

- What and why: the reuse window is `max(2 s, 5 × last open)` and the change stamp covers only the book and written
  folders, so an edit to a routes file keeps the tab "fresh" (observed about 75 s). `scry` on the command line is not
  affected. Overlaps T-183 ("refresh live facts after route edits"), which now has an app asking; do them together.
- Evidence: `packages/grimoire/src/devtools/snapshot-source.ts:84-107` (`STAMPED`, `changeStamp`), `:135` and
  `:197-205` (reuse window).
- Fix: add the route input files' times to the change stamp (or end the window on a dev-server route reload).
- Acceptance: spec: after a routes-file mtime moves, `get()` opens again and reports "stale".
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

### T-197 [feature] `scry --search`: files borrow the words of the flows and features that own them

- Source: second held-out scry eval, 2026-11-21: two-keyword queries stay weak with BM25F (31/105 at hit@20 against
  72/105 with full titles), because two words match dozens of files whose names do not say what they do.
- What and why: the book already knows which flow and feature own each file (ownership in the derived data). Adding
  the owner's title and story words to the file as a low-weight BM25F field lets "meal swap" find
  `edit-nutrition.tool.ts` owned by a "swap a meal" flow; it may help full sentences too. Cheapest part, done in
  T-189 anyway: help and skill tell agents to pass the whole commit title or bug report.
- Offline test before building: same harness and the same 105 held-out commits (full titles and two keywords), BM25F
  with and without the borrowed words; weight fixed before scoring.
- Acceptance: a gain on the held-out set without losing feature/flow name lookups (at least 58/60); specs; docs.
- Measured 2026-11-22 (round 3, same harness, weight chosen on the practice half from 0.25/0.5/1, test half scored
  once): full titles hit@20 72 → 70 (reciprocal rank -0.033, 95% CI -0.080 to 0.012), two keywords 29 → 30 (+0.010, CI
  -0.003 to 0.026); names 60/60 unchanged. No gain.
- Shipped: not built (measured no gain on the held-out set, 2026-11-22); closed.

### T-195 [bug] Every `warlock scry` call rebuilds the whole book's derived data, about 6.6 s of an 8.8 s call

- Source: owner request after T-189 (query time), 2026-11-21. Measured on a copy of the same app (11,454 files, 3,279
  test files), grimoire 5.62.0, book fresh (`rebuilt=false`, 0 changed files), three runs each.
- What and why: `scry` opens the book through `openGrimoireCached` → `runGrimoire`
  (`packages/grimoire/src/warlock/actions.ts:384-393`, `packages/grimoire/src/workspace/index.ts:77-140`), which runs
  the full pipeline on every CLI call: the in-memory cache only helps a long-lived process (MCP, dev tab). Steps
  timed by a script that calls the same functions in order:

  | Step                                                           | ms          |
  | -------------------------------------------------------------- | ----------- |
  | `buildCollectedFiles` (book maps, indexes)                     | 3,290-3,500 |
  | `matchApps` + `resolveOwnership`                               | 1,030       |
  | `scanProofs` (reads 3,279 test files)                          | 770-810     |
  | `writeBook` + `writeCollectedFiles` (writes nothing, compares) | 490         |
  | `buildBook` (scan + fingerprint)                               | 310         |
  | the search itself                                              | 210         |
  | facts load, `parseGrimoire`, rest                              | about 300   |
  | in process total                                               | 6,000-6,750 |
  | CLI start-up before the command runs                           | about 1,800 |
  | whole `npx warlock scry` call                                  | 8,660-8,900 |

  Also: a read command writes (compares) the book on every call (`write` defaults to true).

- Decision (owner, 2026-11-21): `scry` only reads; it never rebuilds or writes the book. Rebuilding is
  `warlock grimoire build`, which agents run after they finish their edits (skill: "after editing, run
  `warlock grimoire build`"). Today the skill says the opposite (`use-the-grimoire/SKILL.md:74`: "`scry` and `check`
  do it when it is stale").
- Fix: `scry` loads the stored book and derived files (persist ownership/proofs/collected data at build time if they
  are not already on disk), opens with `write: false`, and keeps only the cheap change check (the `buildBook`
  fingerprint scan, about 0.3 s) to print a note when the book is behind, the way route facts already do:
  `note book is stale (12 files changed); run warlock grimoire build`. In `--json`, `notes` carries it. A file that is
  not in the book keeps GR9001 with its "run warlock grimoire build" hint. Estimate, not measured: about 0.7 s in
  process plus start-up. Check separately why CLI start-up is about 1.8 s (`warlock --help` alone takes about 3 s).
- Acceptance: a spec that scry never calls `buildCollectedFiles`/`scanProofs` or writes; a spec for the stale note; the
  same timing script (kept with the eval) shows the in-process time on this app; answers identical to today's.
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

### T-188 [bug] Grimoire cache spec flakes when the fixture is copied in the same millisecond as the open

- Source: 5.62.0 main CI run 44782739091 (job 136449521300), 2026-11-20; passed 15/15 locally and on rerun.
- What: `packages/grimoire/src/workspace/cache.spec.ts:50` expected 2 opens, got 3. `openOnce` in
  `packages/grimoire/src/workspace/cache.ts:206-214` marks the book `unsettled` when the newest file mtime is after
  `startedAt`; mtimes are sub-millisecond, `Date.now()` is a whole millisecond, so a fixture copied in the same
  millisecond as the open counts as changed, and the next `routes: "cached"` call opens again. The runtime behaviour is
  conservative and fine (one extra open); the spec is timing-dependent.
- Fix: in the spec, set the copied fixture's mtimes in the past (or wait until `Date.now()` passes the newest mtime)
  before the first open; check the other specs in that file that call `copyFixture()` right before an open.
- Acceptance: the spec passes with the fixture copied and opened in the same millisecond (force it with a fake clock
  or by setting mtimes to `Date.now()`).
- Shipped: 5.63.0 (`e87c03a20`, tag `v5.63.0`, run 44958102339). Verified by the spec named in its acceptance and one full pass (typecheck, strictness, every package suite, docs build).

## 5.62.0 (2026-11-20)

Source for all three: app findings page https://claude.ai/artifact/2oVjQgDQeLsNPzETbXNBzF (reported against 5.59.0).
Each repro was re-run on the 5.61.0 sources on 2026-11-20 and still reproduces.

### T-185 [bug] Production monitor: the Runs and Agents tabs can be turned on but never collect

- What and why: `production.panels: { ai: true, agents: true }` mounts both tabs, but production never attaches the
  AI or agent-trace source, so `/api/ai` answers `not-collected` and `/api/ai/agent-runs` tells a production user to
  run an agent in development. Since 5.60.0 production has hourly totals (Reports, Models, Errors), so usage is
  visible; what is missing is the run list, or a clear refusal.
- Evidence: `packages/devtools/src/production/boot.ts:229-233` attaches only the mail source;
  `packages/devtools/src/devtools-connector.ts:128-134` (development only);
  `packages/devtools/src/production/http/mount.ts:500` registers the AI routes without `ai`/`agentTraces`;
  `packages/devtools/src/server/ai-routes.ts:13-17`; tab defaults in `packages/devtools/src/production/contracts.ts:469-470`.
- Decide one of: a content-free production run list (name, model, usage, cost, duration, status; no prompt text,
  bounded store) fed to the Runs/Agents routes, or a config error (DT code) when `production.panels.ai`/`agents` is
  `true`. The Agents message in production should not point to `warlock dev` either way.
- Acceptance: spec that boots production with both tabs on and gets either runs or the config error; docs
  (`devtools/production` page), skill and CHANGELOG.
- Decision (2026-11-20): no production run store (production keeps hourly totals across instances; a per-process run
  list would differ per instance). `ai`/`agents` set to `true` in production are dropped with one boot warning that
  points to Reports, Models and Errors; no boot error, so apps that already set the flags keep booting.
- Shipped: 5.62.0 (fix b779cc0e5, release b90f0e1b7, tag v5.62.0, publish run 44784763593), 2026-11-20.
- Verified: repro re-run on 5.61.0 before the fix, now a regression spec; full workspace verify pass, release gate and
  registry check green.

### T-186 [bug] Image runs carry no model in Panoptic span attributes

- What and why: an `ai.image` report has `model: { name, provider }` and `imageCount`, but
  `extractSpanAttributes` has no `image` case, so the span has no attributes. The development Runs tab shows
  `models: []`, and the production rollups count image runs under model `(unknown)`.
- Evidence: `packages/ai-panoptic/src/collector/extract-span-attributes.ts:72-104` (switch without `image`);
  `packages/ai/src/image/image.ts:66-72` (report shape); readers of `agent.model.name` in
  `packages/devtools/src/sources/ai-source.ts:177`, `packages/devtools/src/ai/reports/runs.ts:74`,
  `packages/devtools/src/ai/rollup/extract.ts:242`.
- Fix: an `image` case that writes the model name/provider (the same keys the readers use, or a shared
  `model.name` key read by all three) and `image.count`. Check `speech` and the other `MODEL_SPAN_TYPES` in
  `rollup/extract.ts:12` for the same gap.
- Acceptance: spec with `MockImageModel` through Panoptic and the devtools source shows the model in the run summary
  and the rollup key; ai-panoptic + devtools CHANGELOG.
- Shipped: 5.62.0 (fix b779cc0e5, release b90f0e1b7, tag v5.62.0, publish run 44784763593), 2026-11-20.
- Verified: repro re-run on 5.61.0 before the fix, now a regression spec; full workspace verify pass, release gate and
  registry check green.

### T-187 [bug] Anthropic: `cacheControl.breakpoints` drops the automatic request-level cache marker

- What and why: with `promptCaching: true`, any `breakpoints > 0` removes the request-level `cache_control`, so a
  multi-trip agent stops reading its history from cache (reported live: trip 2 read 0 cached tokens with the hint vs
  26,957 without, about 27K tokens of history). The JSDoc says the hint replaces the marker, but the public docs do
  not: `ai/providers/anthropic.mdx` (Prompt caching) describes "two independent breakpoints" and never mentions the
  automatic marker, and `ai/best-practices/cost-and-efficiency.md:153-156` recommends `breakpoints: 1` for a
  multi-trip agent.
- Evidence: `packages/ai-anthropic/src/model.ts:1029-1037` (`buildAutomaticCacheControl`), `:1000-1021`
  (`buildSystem`); `packages/ai-anthropic/src/config.type.ts:90-110`.
- Fix: keep the request-level marker next to the system breakpoint (Anthropic allows 4 breakpoints: tools, system,
  automatic = 3), and update both docs pages; check Bedrock for the same choice.
- Acceptance: mocked-fetch spec: `{ breakpoints: 1 }` sends the system block marker, the tools marker and the top-level
  `cache_control`; docs, skill, CHANGELOG.
- Shipped: 5.62.0 (fix b779cc0e5, release b90f0e1b7, tag v5.62.0, publish run 44784763593), 2026-11-20.
- Verified: repro re-run on 5.61.0 before the fix, now a regression spec; full workspace verify pass, release gate and
  registry check green.

## Preview infrastructure (2026-11-20)

### T-184 [chore] Move the devtools preview off an ephemeral port (suggested default: 17320)

- Source: 5.61.0 release, 2026-11-20. Owner asked for a default port suggestion.
- What and why: the preview dev server listens on `127.0.0.1:47320`, which is inside this server's ephemeral port
  range (`/proc/sys/net/ipv4/ip_local_port_range` = 32768–60999). Outgoing connections from any process can briefly
  take that port as their local port, so a preview restart can fail with `EADDRINUSE` while nothing is listening.
  That happened on 2026-11-20: every rebuild restart failed, `ss` showed only a TIME-WAIT socket using 47320 as a
  client port, and a plain `net.listen` on it failed too. A retry a little later worked.
- Suggested default: 17320. It is below the ephemeral range, not a well-known service port, was free on 2026-11-20
  (`ss -ltn`), and keeps the old port's last four digits, so it stays easy to recognise. Any free port from 10000 to
  32767 works the same way; avoid 2000–6999 here, where tenant apps and services already listen.
- Where: in `DEVTOOLS_PREVIEW_HOME` (git-ignored root `.env`), the scripts `preview-start.sh` (HTTP_PORT, BASE_URL,
  FRONTEND_URL and the health-check URLs) and README.md; Apache's reverse proxy for the preview domain
  (the preview domain's `proxy.conf` under Apache's `conf.d/userdata` tree). Never write the preview address into
  tracked files.
- Steps: stop the preview by its recorded process group, change the port in the scripts and the proxy config, check the
  Apache config, reload Apache gracefully, start the preview, then curl both the local port and the public URL.
  Afterwards, health-check the Apache/PHP tenant sites and pm2.
- Also check: the framework's own fixed test ports (for example the e2e dev test server's 47301/47302, see the
  `PortInUseError` in the 5.61.0 Windows logs) sit in the same range; consider moving them below 32768 or using port 0.
- Acceptance: the preview answers on the new port locally and through the public URL, and two restarts in a row
  succeed.
- Status: done 2026-11-20 with the owner's go-ahead. The preview scripts, README and Apache proxy config now use 17320
  (backups in `findings/5.61/port/`). `apachectl -t` passed and Apache was reloaded gracefully. The preview answered
  200 locally after two restarts in a row, and the public URL gave its 401 login prompt. pm2 (62 online, 2 stopped)
  and all 334 sites returned the same status codes before and after the reload. The framework's e2e test ports are
  not changed (see "Also check").

## 5.61.0 (2026-11-20)

Shipped in 5.61.0 (npm 2026-11-19 23:05 UTC; release commits fb11c741e and 1cde18e7d, tag v5.61.0, publish run 44630058688). Verified by one typecheck, the strictness gate and every package's test suite on the final tree, plus a live Redis run of BullMQ counts and measured Grimoire first-open timings (`findings/5.61/reports/`).

### T-178 [feature] Dev Grimoire tab: collect route facts without booting the app a second time

- Source: 5.59.0 review (2026-11-19). T-161 first collected route facts in the dev panel by calling the Warlock
  adapter's inspect boot inside the running dev server. That runs `bootForDiagnostics`
  (`packages/core/src/cli/commands/doctor/boot-for-diagnostics.ts`): every connector's `boot()` (a second Fastify) and
  `moduleLoader.loadAll()` (routes and event listeners registered again), and swaps `console.log`. 5.59.0 removed it
  from the panel; `collectRoutes` stays an opt-in option of the snapshot source for tooling processes only
  (`packages/grimoire/src/devtools/snapshot-source.ts`).
- What: give the dev tab real route/named facts without a manual `warlock grimoire build`: either read them from the
  running app (core/devtools passes its live router, events and named registries to the panel context), or run the
  inspect in a child process and store the result in the book.
- Acceptance: a fresh checkout's dev tab shows `routes: fresh` after the first open; no second boot in the serving
  process (spec asserting connectors boot once); docs and skill; CHANGELOG.
- Status: done in 5.61.0 (2026-11-20).

### T-169 [feature] Faster first open of the Grimoire tab on a large app

- Source: app review https://claude.ai/artifact/VBTrUkTUGtkYXMp7xox8Pk (5.58.0, 11,223-file book): first tab open with no book on disk 17.1 s (3 API calls of 16.2 s each); cold open after a restart with the book on disk 5.4 s; warm answers 2-80 ms.
- What and why: the first open is the first impression. The three first calls each rebuild the same data. Overlaps T-161 (collect route facts in dev) and T-141 (keep the opened book in memory).
- Acceptance: the first open runs the build once and shares it across the three calls; the book is warmed at dev start; partial answers stream where possible; the measured first-open time is recorded in the CHANGELOG entry; a spec counts builds per first open.
- Status: done in 5.61.0 (2026-11-20).

### T-151 [bug] Monitor's closed cases answer Fastify's default 404, not the app's, when the app answers unknown URLs from a wildcard route

- Source: owner, 2026-11-18, write-up https://claude.ai/artifact/R1udpAk9joCUQB5Rtnq7ed (seen live on an app on 5.56.0).
- What and why: every closed case of the production monitor (wrong host, plain http with `requireHttps`, disabled,
  tab off, no session, unknown asset) calls `reply.callNotFound()` inside the monitor's encapsulated Fastify context.
  That only reaches a handler registered with `setNotFoundHandler`; core and web register none, and a `@warlock.js/web`
  site answers unknown URLs from a root `GET /*` route (`route_not_found` body). So the monitor path answers
  `{"message":"Route GET:/<path> not found","error":"Not Found","statusCode":404}` while any unknown URL gets the app's
  `route_not_found` JSON. One request per candidate path tells which path is the monitor. It leaks existence only
  (sign-in and second factor still apply), but it breaks the documented promise in `devtools/security.mdx:28` ("The
  answer is the same as for any unknown URL of your app").
- Evidence: `packages/devtools/src/production/http/mount.ts:142-146` (`notFound` → `reply.callNotFound()`), used at
  `:236`, `:240`, `:243`, `:275`, `:284`, `:298`, `:302`, `:316` and by `registerUiAssets(instance, { notFound })` at
  `:427`; `grep setNotFoundHandler packages/core/src packages/web/src` finds nothing.
- Repro (ran 2026-11-18 on fastify 5.12.8 from this workspace): a root `app.get("/*")` answering 404 JSON, plus a plugin
  under `/monitor-path` whose `onRequest` hook calls `reply.callNotFound()`. `GET /__nope__/` returns the wildcard's
  body; `GET /monitor-path/` returns Fastify's default body. Distinguishable.
- Suggested fix: answer closed cases the way the app answers an unknown URL: forward to the root wildcard/not-found
  path (e.g. re-dispatch through the root instance or a core-registered not-found responder shared with web's
  `route_not_found` builder), or a `production.notFound(request, reply)` option with that as the default. Spec: an app
  with a web site wildcard and the monitor mounted gives byte-identical status, headers and body (apart from the echoed
  path and request id) for a closed monitor URL and an unknown URL, in JSON and in the HTML (browser) variant. Fix the
  `security.mdx` sentence if any difference stays.
- Acceptance: the spec above passes for every closed case; changelog and docs updated.
- Status: done in 5.61.0 (2026-11-20).

### T-146 [feature] Scheduler run history and queue counts for the Jobs tab

- Source: 5.56.0 build, 2026-11-17.
- What and why: the Jobs tab cannot show a schedule's last duration, last error, runs or failures (the scheduler keeps
  no per-run history), and queue counts show "not available" because `QueueDriver` has no `counts()` method.
- Evidence: `packages/devtools/src/production/insights/jobs.ts`; `packages/scheduler/src/`; `packages/queue/src/`.
- Acceptance: the scheduler records a bounded per-job run history; queue drivers that can count expose `counts()`;
  the Jobs tab shows both, with specs.
- Status: done in 5.61.0 (2026-11-20).

### T-149 [feature] Core sees the monitor's production flag when it is set only through connector options

- Source: 5.56.0 final pass, 2026-11-17.
- What and why: core turns on MongoDB `queryEvents` for the monitor only when `devtools.production.enabled` is set in
  config; enabling production mode only through `devtoolsConnector({ production })` options leaves the Queries tab
  empty unless the app sets `queryEvents: true` (documented).
- Evidence: `packages/core/src/connectors/database-query-events.ts`.
- Acceptance: both ways of enabling the monitor turn on query events; a spec covers each.
- Status: done in 5.61.0 (2026-11-20).

### T-142 [feature] Read-only flows may skip the write-only case questions

- Source: 5.55.0 build and pilot, 2026-11-16.
- What and why: a read-only flow has to answer all eight case questions (`CASE_QUESTIONS`), most of them with "does not
  apply". The pilot found this padding in the written flows.
- Decision (owner, 2026-11-19): a flow with no writes may leave out `duplicate` and `double submit`; the other six
  questions stay required. A read-only flow that still answers them is fine (no finding).
- Evidence: `CASE_QUESTIONS` in `packages/grimoire/src/contracts/written.ts:164`; GR1012 in
  `packages/grimoire/src/codes/codes.ts`. Find where GR1012 is raised and how the check knows a flow writes (its
  steps / reach facts); if "has no writes" is not known at that point, decide it from the flow's resolved steps.
- Acceptance: specs for a read-only flow missing both questions (no GR1012), a writing flow missing them (GR1012 as
  today), a read-only flow missing `not found` (GR1012); the written-flow docs page, the Grimoire skill that teaches
  `## Cases`, the GR1012 code description and a CHANGELOG entry.
- Status: done in 5.61.0 (2026-11-20).

### T-143 [feature] Block tables: check condition names written as code in "Changes with"

- Source: 5.55.0 build and pilot, 2026-11-16.
- What and why: a page's block table checks "Who sees it" against the app's conditions (GR5002), but "Changes with" is
  free text, so a renamed or removed condition named there goes unnoticed.
- Decision (owner, 2026-11-19): check only names written as code (backticks) in "Changes with". A backticked name that
  is not a known condition is a warning (a new GR50xx code, or GR5002 with its own message if that fits the code
  table); plain text stays free and is never reported.
- Evidence: `packages/grimoire/src/apps/check-apps.ts:99` (GR5002); the `describe-an-app` skill.
- Acceptance: specs for a known backticked condition (no finding), an unknown backticked name (warning naming the
  block and the name), plain text (no finding); code table entry, the app-description docs page, the
  `describe-an-app` skill and a CHANGELOG entry.
- Status: done in 5.61.0 (2026-11-20).

## Owner decisions (2026-11-19)

### T-158 [decision] Product map: usage analytics and member feedback per feature

- Source: owner, 2026-11-18, write-up https://claude.ai/artifact/CVZWgVr2qL8jEufUrQSXnx (measured on `@warlock.js/grimoire` 5.57.0 in a large app: 82 flows, 11,272 files).
- What and why: the owner listed usage per feature (app analytics events) and member feedback per feature among the
  wanted reports. The framework has no source for either: no analytics events and no feedback store exist in any
  package, so 5.58.0 leaves them out instead of inventing data.
- Evidence: `grep -rli "analytics\|feedback" packages/*/src` (2026-11-18) finds only the AI skills' own usage events
  (`packages/ai/src/skills/skills.ts:50`), an example database name and agent tool-error feedback; no app analytics
  events and no member feedback store. The product map answers in
  `packages/grimoire/src/devtools/answers.ts` carry only release history, test health, planned work and error counts.
- Decision needed: (a) leave them out; (b) add an extension point: a panel option naming a project module that returns
  per-feature numbers (`usage(featureId)`, `feedback(featureId)`), shown only when present; or (c) build first-party
  sources (an analytics event API in core and a feedback store) in a later release.
- Decision (owner, 2026-11-19): leave them out. Revisit only if a second app asks (see T-171).

### T-170 [decision] Open content model for business fields in features and flows

- Source: app review https://claude.ai/artifact/VBTrUkTUGtkYXMp7xox8Pk (5.58.0). The app wants owner, success measures (KPIs), support notes (FAQ), risks, links (designs, docs, tickets) and a glossary shown on the Product map.
- What and why: an unknown front-matter key is GR1005 and an unknown heading is GR1007 (`packages/grimoire/src/written/markdown.ts`, find the two codes), which keeps the written format strict and checkable. The review's "accept anything" ask would lose that.
- Options: (a) keep strictness and add a fixed set of business fields (owner, success measures, support notes, risks, links); (b) keep strictness and allow one `extra:` front-matter key that holds free-form fields and is shown as-is on the Product map; (c) leave it out.
- Needs owner decision: which option. Keep GR1005/GR1007 for everything else.
- Recommendation (2026-11-19): (c) with one exception. Grimoire's job is product behaviour checked against code and
  tests; KPIs, FAQ, risks and roadmap cannot be checked and go stale, so they belong in the app's own docs or tools.
  Allow only `owner` and a `## Links` section (pointers to those docs), because they help readers find the rest.
- Decision (owner, 2026-11-19): skip the feature. No business fields; GR1005/GR1007 stay strict.

### T-148 [decision] Request paths in production samples

- Source: 5.56.0 security review, 2026-11-17.
- What and why: sampled requests keep the path as served (query string dropped per the docs), so a path segment that
  carries a token (`/reset/<token>`) reaches the monitor's table. Decision to take: keep the path, or store only the
  route pattern with the parameters masked.
- Evidence: `packages/devtools/src/production/capture/redact.ts`; `docs/src/content/docs/v/latest/devtools/security.mdx`.
- Decision (owner, 2026-11-19): keep the path as served (query string dropped, as documented). No change.

## 5.60.0 (2026-11-19)

### T-177 [feature] AI section in devtools: every Panoptic view plus reports and charts (5.60.0)

- Source: owner, 2026-11-19, in session. Decision: all Panoptic views move into devtools; AI stays split into separate
  sidebar pages (no merge), and gains reports and charts: cost, token usage and error rates by model, agent and date range.
- Today: Panoptic serves its own dashboard (`packages/ai-panoptic/src/dashboard/serve.ts`, port 4319: traces, aggregate,
  evaluate). Devtools has an AI tab (`packages/devtools/src/server/ai-routes.ts`: run list and span tree only) and an
  Agents tab (agent traces from `@warlock.js/ai`). Traces live in an in-memory store (capacity 1000) unless Panoptic's
  `cache` option is set, so date-range reports have no durable data today.
- Pages under "AI" in the sidebar: Reports (KPIs: estimated cost, tokens in/out/cached, runs, error rate, p95 latency;
  date range 24h/7d/30d/custom with the previous period for comparison; cost over time by model, tokens over time,
  error rate over time, top agents and top models tables), Runs (Panoptic traces, span tree), Agents, Models (usage
  per model, pricing set or missing, fallback rate), Errors (failed runs grouped by provider error, rate limit,
  timeout, refusal), Evaluate.
- Data: durable rollups per hour (agent, model, provider, status: runs, tokens, estimated cost, error types, latency
  buckets) stored through the devtools store in the app database, so reports survive restarts and work in the
  production monitor; raw traces keep their current retention. Worker processes contribute through the same store.
  Cost is labelled "estimated from model pricing"; unpriced models are flagged, not counted as zero.
- Panoptic's standalone dashboard stays for processes outside a Warlock app (supported use:
  `docs/src/content/docs/v/latest/ai/getting-started/02-installation.mdx:3,72`); inside a Warlock app
  `panoptic.dashboard` stays off and enabling it logs a notice pointing at `/__warlock`. Removal only in a major release.
- Plan: its own release (5.60.0) after 5.59.0 ships, started in a fresh session with an architect pass (storage schema,
  rollup writer, report API, chart components; follow the `dataviz` skill for charts).
- Shipped: 5.60.0 (npm 2026-11-19 17:29 UTC, tag v5.60.0 on 5455a91c8). Six AI pages under "AI" in devtools (Reports, Runs, Agents, Models, Errors,
  Evaluate), hourly rollups (`devtools_ai_rollups` in production, daily JSON files in development), report API
  `/api/ai/*`, `devtools.ai` options, Panoptic dashboard off inside a Warlock app (`dashboard.standalone`), fallback
  counts in `@warlock.js/ai`. Design: `findings/5.60/ARCHITECTURE.md`.
- Verified: family typecheck and full test suites green; review pass (26 findings, 25 fixed, one kept and documented);
  rollup store 21/21 on live PostgreSQL 16 and MongoDB 7.

### T-179 [bug] App findings re-checked on 5.59.0 (20 items in @warlock.js packages)

- Source: owner, 2026-11-19, framework issue page https://claude.ai/artifact/Ag3fU7zpT786MDZJGzFrhU (an app's
  register of library issues, re-checked after its 5.48 -> 5.59 upgrade). Extracted claims:
  `findings/5.60/APP-FINDINGS.md` (F-00..F-20; private folder).
- What: verify each `@warlock.js/*` item against `packages/*/src`, fix every confirmed one with specs, docs, skill and
  changelog. Items: repository cache hit returns jsonb objects/arrays as JSON text (cascade + core, broke production
  list pages); transcribe usage drops the audio/text token split (ai-openai); global mail BEFORE_SENDING cannot cancel;
  idempotency middleware guarantees; `useCurrentUser()` typing; `warlock check --changed` rewrites AGENTS.md;
  `warlock dev` vs `warlock agents-md` generated blocks differ; no exported way to load module dictionaries in unit
  tests; decorator lowering drops the JSX runtime in `.tsx`; dev server crash on Windows during many changes;
  notifications `.send()` drops transport failures; nested transactions without savepoints; `afterCommit` docs; model
  events in the vitest worker; migration ordering by SQL kind; `json()` string array insert; `findOneAndUpdate` as a
  row lock; list cache after hot reload; access permission cache sliding expiry; `v.boolean()` and `?flag=1`.
- Out of scope here: the page's items in other libraries (`@mongez/*`, React Email, expo-router, NativeWind,
  modern-screenshot, react-native-view-shot); they live outside this repository.
- Acceptance: each item has a verdict with evidence; confirmed ones fixed with specs; changelog per package.
- Verdicts (5.60.0):
  - Fixed: repository cache hit jsonb/arrays (snapshots keep plain values, old ones still load; `isCacheable` typed);
    transcribe usage split (`audioInputTokens`/`textInputTokens`); global BEFORE_SENDING cancel; idempotency `store`
    and `scope` options plus documented guarantees; `loadTestLocales` exported and unit `setupTest` loads
    dictionaries; decorator lowering keeps the JSX runtime and skips `@` in strings; `warlock dev` and
    `warlock agents-md` write identical blocks; notifications `send()`/`queue()` resolve with per-channel results and
    `throwOnFailure`; access cache uses a fixed expiry; opt-in nested savepoints; `migrate:export-sql` in migration
    order; `lockForUpdate()` documented.
  - Docs only: `useCurrentUser()` off-request (signature change moved to T-009, next major); `afterCommit`; model
    events in the vitest worker.
  - Not reproduced: `warlock check --changed` rewriting AGENTS.md (check never writes it; a concurrent `warlock dev`
    with the old output explains it); `json()` string array insert and `findOneAndUpdate` (both pass on live
    PostgreSQL); list cache after hot reload; Windows dev crash (T-180).
  - Not a bug: `v.boolean()` is strict by design; `.coerce()` accepts "1"/"0".
- Found on the way: concurrent MongoDB `atomic()` upserts of one new key failed with E11000 (fixed, retry outside
  transactions).
- Verified: unit specs per item; live PostgreSQL run for the cascade items; full verification green.

## 5.59.0 (2026-11-19)

### T-141 [feature] `warlock scry` takes about 2.7 s per call on a large app

- Source: 5.55.0 build and pilot, 2026-11-16.
- What and why: each `warlock scry` call reopens the whole grimoire. On the pilot application (11,087 book files) a call
  takes about 2.7 s. Cache the parsed snapshot between calls, keyed by the manifest and the hash of the written files.
- Evidence: pilot timings of 2026-11-16 (see T-136); `packages/grimoire/src/workspace/index.ts`.
- Acceptance: a second call on an unchanged book does not reopen the grimoire (a spec counts the reads); a change to a
  written file or to the manifest reopens it.
- Update 2026-11-19 (app gate-speed write-up https://claude.ai/artifact/J1f3aS1k6PKvy4gM8AEY7w, same ask): on an 11,223-file
  book each `scry` took about 7 s, `grimoire check` 4.9 s, `grimoire build` 35.6 s, and `build --site` 70.6 s even with a
  fresh book. Checked: `warlock mcp` does not keep the book loaded; each tool call runs `openGrimoire(...)` again
  (`packages/grimoire/src/warlock/mcp-tools.ts:167`, `:239`), so the MCP server, `scry` and `check` all pay the open per call. Extend the
  acceptance: the MCP tools and the dev server reuse one opened book until the manifest or a written file changes, and
  `build --site` skips the rebuild when the book is fresh. First-open time of the tab is T-169.
- Status: in progress for 5.59.0 (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

### T-159 [feature] Warlock logo, versions and logo colours in devtools and Grimoire; new flows and "What changed" views

- Source: owner, 2026-11-19, in session (two screenshots: the Product map "What changed" list and the developer feature
  page's Flows table).
- What and why: (1) when Grimoire runs inside a Warlock.js app, show the Warlock logo and the installed Warlock
  version, and show the app's own name and version at the bottom; (2) recolour the devtools dashboard from the logo
  (gold on near-black, `docs/public/logo.png`) and tidy spacing; (3) replace the plain Flows table on the developer
  feature page (`packages/grimoire/ui/grimoire-view.js:1082`) with a more visual layout; (4) redesign the Product map
  "What changed" list (`packages/grimoire/ui/product-map.js:579`): versions as a timeline, entries grouped by
  type, AC/T references as quiet chips.
- Files: `packages/devtools/ui-src/src/styles.css` (`--brand` is indigo today), `packages/devtools/ui-src/src/app/`
  (Header, Sidebar, Shell: no logo or version today), `packages/grimoire/ui/*`, `packages/grimoire/src/warlock/adapter.ts`
  (already reads installed package versions).
- Acceptance: logo + Warlock version in the devtools header and the Grimoire tab; app name + version at the bottom;
  text tokens keep 4.5:1 contrast in both themes; Grimoire stays framework-neutral (logo only through the Warlock
  adapter); specs, docs, skills and CHANGELOG entries; owner reviews a preview on a large real app before the final
  verify and the release.
- Status: in progress (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

### T-160 [bug] GR3006 "owned file no flow reaches" fires on route middleware, migrations, seeds, commands, layouts and spec-only helpers

- Source: app write-up https://claude.ai/artifact/RHPjc4m77HEC3gCQf1Vdon (measured on `@warlock.js/grimoire` 5.58.0; 429 of 430 warnings left in a large app were GR3006: 161 migrations, 10 seeds, 12 command files, route middleware, `main.ts` boot work, layout/root components, spec-only helpers). Confirmed against the source 2026-11-19.
- What and why: GR3002 makes every file under `src/app/<module>` belong to a feature, and GR3006 then warns when no flow step reaches it. Files that no step type can reach, yet are real used code, can never be cleared honestly, so the warning stops being a signal for real dead code.
- Evidence: `packages/grimoire/src/bookmap/steps.ts:70-100` (`reach()` follows imports from the entry files only; `extra` files are added without their imports); `:102-120` (`routeStep`: the routes file is `extra`, and the comment says its imports are deliberately not part of the step); `packages/grimoire/src/bookmap/build.ts:289` (`unreached: own.filter(file => !reached.has(file))`); `packages/grimoire/src/check/rules/source-files.ts:14` (`NO_FEATURE_TYPES`) and `:153` (`checkUnreached`); `packages/grimoire/src/ownership/index.ts:47` (`countsForFeature` only leaves out specs).
- Repro: the write-up's `run.mjs` feeds a hand-written adapter (one feature, one flow `route GET /api/orders`, a routes file importing a controller and a middleware, a migration, a seed, a command, a component) to `openGrimoire` + `checkGrimoire`; observed output on 5.58.0 is five GR3006 warnings (middleware, migration, seed, command, component). Turn it into the regression spec in `packages/grimoire/src/`.
- Suggested fix (verified; two of the write-up's suggestions are changed):
  1. Route middleware: resolve the matched route's `middleware` names (the route fact carries them) to files and reach those in `routeStep`. Do NOT follow the routes file's imports: a routes file imports every controller of the module, so one route step would reach all handlers and hide real gaps.
  2. Exempt by role, as `countsForFeature` does for specs: migration, seed, command, main, layout/root. The book must classify commands and layouts first (command files are `type: "source"` today), so the classification is part of this task.
  3. Helpers imported only by specs count as reached (specs are already excluded from ownership).
  4. Reject the free-form `plumbing: [globs]` opt-out: it lets any file hide from the check.
- Unconfirmed: the layout/root component case was simulated with an unimported file; a fixture with a real layout mounting the component is the missing step. The 429 total came from the real CLI in the app, not from the script.
- Acceptance: the regression spec passes (middleware reached; migration, seed, command, main, layout exempt by role; spec-only helper reached); a file of no such role still warns; docs, `use-the-grimoire` / `describe-an-app` skill text and CHANGELOG entry updated.
- Status: in progress for 5.59.0 (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

### T-161 [bug] Grimoire tab in dev reports false GR5008 errors and a red health light because route facts are missing; Overview and Check word the route-facts state differently

- Source: app review https://claude.ai/artifact/VBTrUkTUGtkYXMp7xox8Pk (5.58.0, `warlock dev`, no book on disk): `/__warlock/api/grimoire/summary` answered `routes: "missing"` with 2 GR5008 errors; the feature card read "Has problems" and a flow read "Steps resolved 3/4" next to "Findings 0". After `warlock grimoire build` the same app showed `fresh`, 0 errors, all steps resolved. Separately, Overview said route facts were "fresh / up to date" while Check said "routes cached" at the same moment. Both share one root: the panel's idea of the route facts state.
- What and why: the dev panel never collects route facts when none are cached, yet still checks mail and notification entries against them. A false red health light on first open misleads every user of the tab.
- Evidence: `packages/grimoire/src/apps/check-apps.ts:226-275` (`checkReached`; `:240` checks mail/notification against `facts.named` with no routes-missing guard); the guard the step rules already have: `packages/grimoire/src/check/rules/links.ts:38` (`skipBootTypes = snapshot.routes === "missing"`). The wording of the route-facts state comes from the Overview and Check views in `packages/grimoire/ui/` (find where each prints `routes` and make them share one label).
- Repro: git worktree with no `grimoire/book`, `warlock dev`, `curl <dev>/__warlock/api/grimoire/summary` shows `routes: "missing"` and 2 errors; `npx warlock grimoire build`, curl again shows `fresh` and 0 errors. Turn it into a spec: a snapshot with `routes: "missing"` and a page whose `Also reached from` names a mail gives no GR5008, and the unchecked step is not counted as resolved or failed.
- Suggested fix: skip GR5008 when `routes === "missing"`, count only steps really checked, keep unchecked facts out of the health light; collect route facts from the live app in dev (or once on first open) so the state is `fresh` without a manual build; one shared wording for the state in Overview and Check.
- Acceptance: the spec passes; Overview and Check never disagree on the state in a spec over the same snapshot; docs and CHANGELOG entry.
- Status: in progress for 5.59.0 (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review. Dev self-collection of route facts was removed for safety; follow-up T-178.

### T-162 [bug] Grimoire search indexes only a flow's ref and heading, so flows by title, summary, case or criterion words never show

- Source: app review https://claude.ai/artifact/VBTrUkTUGtkYXMp7xox8Pk (5.58.0): "trial" ranks the two trial flows 26th and 27th, past the default limit of 20; "cancel" (limit 50) misses a flow titled "Cancel, resume or switch"; "payment failed", "double charge" and "AC-5" find no flow or criterion.
- What and why: written content (flows, criteria) is not searchable by its own text and loses on score to files whose paths contain the word. Business readers cannot find flows.
- Evidence: `packages/grimoire/src/scry/query.ts:524` (`candidates()`; flow candidates carry only ref and heading text); scoring and the 20-result cut are in the same file (find `limit`/score weights near the candidate scoring).
- Repro: `npx warlock scry --search "trial" --json` in an app with a flow titled with "trial" and many files containing the word. Spec: a snapshot with one flow titled "Start a trial" and 30 files with "trial" in their path ranks the flow within the limit.
- Suggested fix: index summary, story, case text and criteria; rank written content above file paths; group results by type so one type cannot crowd out the rest; a business mode on the Product map that hides files and exports.
- Acceptance: the spec passes; criteria ids (AC-n) are findable; docs and CHANGELOG entry.
- Status: in progress for 5.59.0 (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

### T-163 [bug] CLI progress lines print the command signature ("grimoire <action> [release] completed", "Running scry [file]...")

- Source: app review https://claude.ai/artifact/VBTrUkTUGtkYXMp7xox8Pk (5.58.0). Core bug, not Grimoire: it affects every command that declares arguments in its `name`.
- What and why: the progress helpers print the command's `name`, which for argument-taking commands includes the signature, so users see placeholders.
- Evidence: `packages/core/src/cli/cli-commands.utils.ts:138` ("Running ...") and `:197` ("completed successfully"); the names come from `packages/grimoire/src/warlock/commands.ts:105` (`"grimoire <action> [release]"`) and `:176` (`"scry [file]"`).
- Repro: `warlock grimoire build` and `warlock scry --search x` show the signature in the progress lines. Spec: `displayExecutingCommand("scry [file]")` output contains `scry` and not `[file]`.
- Suggested fix: strip `<...>` and `[...]` argument tokens from the name in the display helpers (not from the registered name).
- Acceptance: the spec passes for `<x>` and `[x]` forms; CHANGELOG entry.
- Status: in progress for 5.59.0 (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

### T-164 [feature] Business-only static export of the Product map (small and share-safe), plus PDF or Docs export

- Source: app review https://claude.ai/artifact/VBTrUkTUGtkYXMp7xox8Pk (5.58.0): `build --site` took 70.6 s with a fresh book and produced one 25 MB `index.html`, with file paths and test names included and per-file answers kept for only 3,000 of 11,223 files.
- What and why: the export always carries developer detail, so it cannot be handed to business readers, and it opens on the developer Overview.
- Evidence: `packages/grimoire/src/devtools/site.ts:47` (`productOptions = { shared: false, errors: null }`); `:28` (`SITE_FILE_LIMIT = 3000`); `:144` (the per-file cut).
- Acceptance: a `--product` option exports the share-safe product view only (no file paths or test names, opens on the Product map, no per-file answers) and is much smaller than the full export; a spec checks the output carries no file path; PDF or Docs export is a follow-up decision. Docs, skill and CHANGELOG entry.
- Status: in progress for 5.59.0 (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

### T-165 [feature] Product map: show a missing test-results file as neutral grey "not measured", not "Needs attention"

- Source: app review https://claude.ai/artifact/VBTrUkTUGtkYXMp7xox8Pk (5.58.0): all 20 features read "Needs attention: No test results recorded" because no results file existed.
- What and why: missing proof hygiene is not a product problem; business readers see a wall of yellow.
- Evidence: `packages/grimoire/src/devtools/product-map.ts:171` (`healthOf`) and `:205` (the "No test results recorded" reason); `packages/grimoire/src/devtools/view.spec.ts:412` pins the text.
- Acceptance: with no results file the product view shows a grey "not measured" state; the developer view keeps the yellow warning; specs for both; docs and CHANGELOG entry.
- Status: in progress for 5.59.0 (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

### T-166 [feature] Product map: sort features and flows, and filter "changed since"

- Source: app review https://claude.ai/artifact/VBTrUkTUGtkYXMp7xox8Pk (5.58.0): cards sort by id (admin first); "recently updated" is useless after a backfill (all 20 dated the same day).
- What and why: business readers want the important features first and a way to see what changed since a date or release.
- Evidence: the feature list and its order are built in `packages/grimoire/src/devtools/product-map.ts` and rendered in `packages/grimoire/ui/product-map.js`.
- Acceptance: sort by id, name, last updated and health (default stays stable); a "changed since" filter (date or release) in the product view; specs for the ordering and the filter; docs and CHANGELOG entry. Ranking by traffic needs a source the framework lacks (see T-158); not part of this task.
- Status: in progress for 5.59.0 (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

### T-167 [feature] Devtools production auth: optional two-factor and a configurable common-password check

- Source: owner, 2026-11-19, in session.
- What and why: two-factor is mandatory today (`"admins"` or `"everyone"`), and the common-password list check cannot be turned off or tuned. Add `twoFactor: "off" | "admins" | "everyone"` and `passwords: { minLength, rejectCommon }`. Passkeys stay one of the two optional second factors. When `twoFactor` is `"off"`, boot logs a warning that the monitor has no second factor.
- Evidence: `packages/devtools/src/production/options.ts:34` (type), `:66` (default `"admins"`), `:188-191` (validation); `packages/devtools/src/production/auth/service.ts:177-178` (`twoFactorRequired`), `:1595` (admin without a factor); `packages/devtools/src/production/auth/helpers.ts:31` (the hard-coded `COMMON_PASSWORDS` check; list in `auth/common-passwords.ts`).
- Acceptance: `"off"` skips enrolment and the second step for every role, with the boot warning; `passwords.rejectCommon: false` accepts a common password, `minLength` is enforced; specs for each, docs (`devtools/security.mdx`, options reference), `packages/devtools/skills/SKILL.md` and CHANGELOG entry.
- Status: in progress for 5.59.0, alongside T-159.
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

### T-173 [feature] `warlock check` reuses a fresh Vitest result for the same tree and sizes its test timeout

- Source: gate speed write-up https://claude.ai/artifact/J1f3aS1k6PKvy4gM8AEY7w (5.58.0; a 2,616-file, 15,335-test suite ran 1,403 s; the first `warlock check` stopped at the 600 s limit with WL8007, and the rerun with a raised timeout added about 23 minutes for a result already known).
- What and why: without `--changed`/`--base`, the tests step runs the whole suite again even when the same commit just passed `vitest run`. The 600 s default is too small for large apps and the error does not say how long the run took.
- Evidence: `packages/core/src/cli/commands/check.command.ts:51` (`--test-timeout`, default 600, `WARLOCK_CHECK_TEST_TIMEOUT`); the tests step is `packages/core/src/tooling/check/` (see `tests-step.spec.ts`); WL8007 is in `packages/core/src/errors/error-codes.ts`.
- Acceptance: accept a recorded result for the same tree (a Vitest JSON report or the Grimoire reporter's results file, with a content hash of the tree) and skip the run when it matches; derive the default timeout from the last run's duration or print the measured duration in the WL8007 message; specs; docs, `warlock-check` skill and CHANGELOG entry. Estimated size: M.
- Workaround in the app: run `warlock check --skip tests` right after `vitest run`.
- Status: in progress for 5.59.0 (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

### T-174 [feature] Shorter per-file app boot in integration tests

- Source: gate speed write-up https://claude.ai/artifact/J1f3aS1k6PKvy4gM8AEY7w. App boot is 54-55% of every full-suite run (about 10 minutes per run, 20-30 minutes per gate on the measured app). Worker lifetime needs `isolate: false` (`packages/core/skills/test-service/SKILL.md:500-504`), which shares module state between files; the app judged that unsafe (595 non-unit specs use `vi.mock`, many on app modules; process-wide caches in app modules).
- What and why: a way to boot less per file without sharing module state. Large (L).
- Options: (a) worker lifetime that boots connectors once per worker but gives each file a fresh module graph (cached database, cache and config connections handed to each file's import of the app), with a reset hook for app caches; (b) a lighter boot profile for HTTP specs that skips work they do not use (web/Vite setup, sitemap, route registration of other sites), with per-phase costs reported by the existing setup recommendation.
- Owner decision (2026-11-19, in session): build (a).
- Plan: spike first on a framework-owned app (the create-warlock template or the release gate's blog app). Measure the
  boot phases, then prove that connectors kept on the worker survive a per-file module reset and that `vi.mock`,
  `vi.spyOn`, stubbed env and fake timers do not leak between files (a spec per leak type). If the spike shows Vitest
  cannot give each file a fresh module graph without leaks, stop and report to the owner before falling back to (b).
- Acceptance: integration specs keep per-file module isolation; connectors (database, cache) open once per worker;
  a documented reset hook for app caches; measured boot share before/after on the spike app; specs, docs,
  `test-service` skill and CHANGELOG entry.
- Status: in progress for 5.59.0 (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review. Shipped as experimental `tests.lifetime: "worker-isolated"`; real-app check 148.8 s to 129.7 s, setup 27% to 3%.

### T-175 [feature] Grimoire feature and flow pages: architecture-first layout with three new visual views

- Source: owner, 2026-11-19, in session, after reviewing the T-159 preview at wjs-devtools.mentoor.io. Agents get
  file-level answers from scry/CLI/MCP JSON, so the pages should explain the feature to humans and show files only on demand.
- What: (1) feature map grid: flows (rows) × places they run (columns: each site, each mobile app, API, background
  jobs/mail/notifications), cells hold chips for the pages, screens, routes and named steps the flow touches;
  (2) flow journey: written steps drawn left to right as typed nodes (page, route, service, mail, job, event,
  notification, affects), click a node to see its files; "What if…" cases as their own lane (not attached to a step
  unless the data ties them); (3) health strip on Product map feature cards (written, proven by tests, screenshots,
  open findings). Feature page becomes tabs (Overview default: summary, feature map, flow cards, neighbours; Flows;
  Files grouped by module and collapsed; Findings grouped by code and collapsed; Tests). Flow page becomes tabs
  (Journey default; Proof; Files per step, collapsed; Findings). Each tab has its own hash route.
- Files: `packages/grimoire/ui/grimoire-view.js`, `ui/product-map.js`, `ui/*.css`, feature/flow answers in
  `packages/grimoire/src/devtools/` and `src/scry/query.ts`.
- Acceptance: hand-drawn SVG/plain JS only (no new libraries), works in the static export and at 390 px, both themes,
  dashboard tokens only; old hash links still open the right page; specs for the new answer fields and views; docs and
  skill updates. Covers T-172 item 2 (findings wall).
- Status: in progress on the preview (2026-11-19).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

### T-176 [bug] Devtools AI tab: one generic install paragraph for every reason the tab is empty

- Source: owner, 2026-11-19, in session (screenshot of the AI tab on the preview app). The app uses `@warlock.js/ai`
  (46 source files) but never installed `@warlock.js/ai-panoptic` (its `src/config/ai.ts` has the `panoptic` line
  commented out), so the empty tab is correct, but the message does not say which of the reasons applies.
- Evidence: `packages/devtools/src/sources/ai-source.ts:5-6` (`AI_INSTALL_GUIDANCE`, one fixed string covering "not
  installed", "installed but cannot load" and "observation off"), shown as a long bold paragraph by the AI page in
  `packages/devtools/ui-src`.
- Fix: detect the case and say it: (1) `@warlock.js/ai` missing; (2) ai present, Panoptic missing → "Your app uses
  @warlock.js/ai. Add Panoptic to see its runs: `warlock add ai-panoptic`"; (3) Panoptic present but failed to load →
  show the load error and the two versions; (4) loaded but `observeAll` off and nothing registered → how to turn it
  on. Render as a short title, one line of explanation and a copyable command, not a bold paragraph.
- Acceptance: a spec per case for the source's message; the UI empty state uses title + body + code; docs line on the
  AI tab; CHANGELOG entry.
- Status: open, after T-175 (shares the preview rebuild).
- Shipped: 5.59.0 (commit 147078d6e), verified by the 5.59.0 verify pass + Forma preview review.

## 5.58.0 (2026-11-18)

### T-152 [bug] Flows have no summary

- Source: owner, 2026-11-18, write-up https://claude.ai/artifact/CVZWgVr2qL8jEufUrQSXnx (measured on `@warlock.js/grimoire` 5.57.0 in a large app: 82 flows, 11,272 files).
- What and why: the paragraph under a flow's `# Title` is dropped, so the flow page, `scry --flow` and every reader
  have no one-line description of the flow; the feature README already has one.
- Evidence: `packages/grimoire/src/written/features.ts:510-526` (5.57.0, `parseFlow` builds no summary; the README
  reads one at `:158`); `packages/grimoire/src/contracts/written.ts:178-201` (`WrittenFlow` has no `summary`);
  `packages/grimoire/src/devtools/data.ts:195-205`; the flow template in `packages/grimoire/skills/write-a-feature/SKILL.md`.
- Decision: D1 (`summary` via `paragraphAfterTitle`, warning GR1030 when missing). Contract field added 2026-11-18.
- Acceptance: parser, devtools flow answer, flow page and skill template carry the summary; GR1030 in the check and
  docs; specs.
- Status: shipped in 5.58.0, commit 33c436691.

### T-153 [bug] Flow page shows "does not apply: does not apply: …"

- Source: owner, 2026-11-18, write-up https://claude.ai/artifact/CVZWgVr2qL8jEufUrQSXnx (measured on `@warlock.js/grimoire` 5.57.0 in a large app: 82 flows, 11,272 files).
- What and why: a case answered "does not apply: …" is rendered with the prefix twice.
- Evidence: `packages/grimoire/src/written/features.ts:444-445` keeps the prefix in `answer`;
  `packages/grimoire/ui/grimoire-view.js:1028` adds it again.
- Decision: D2 (view-only fix; "Does not apply" cases collapsed in their own group).
- Acceptance: the prefix appears once; view spec.
- Status: shipped in 5.58.0, commit 33c436691.

### T-154 [bug] Flow steps list the whole import closure, through type-only imports; flow answers reach megabytes

- Source: owner, 2026-11-18, write-up https://claude.ai/artifact/CVZWgVr2qL8jEufUrQSXnx (measured on `@warlock.js/grimoire` 5.57.0 in a large app: 82 flows, 11,272 files).
- What and why: a page or route step lists every file its entry reaches, including through `import type` of barrels
  that re-export server code (step 1 of a sign-in flow listed 1,192 files; flow answers 0.5–2.7 MB).
- Evidence: core records every import with no type-only flag (`packages/core/src/tooling/inspect/collect-files.ts:234-251`,
  `inspect-report.types.ts:315`); grimoire walks every edge (`packages/grimoire/src/graph/index.ts:42-46`,
  `src/bookmap/steps.ts:56-145`); the flow route sends the whole book map (`src/devtools/index.ts:133-134`).
  Fixture `packages/grimoire/tests/type-only-imports.spec.ts` ran 2026-11-18 on the 5.57.0 code: the page's closure
  contains the barrel, the model and the database connection (1 passed, 1 expected fail for the fix). The app's exact
  numbers were not re-measured.
- Decision: D4–D8 (core marks `typeOnly`; steps store `entries`, `direct`, `files` without type-only edges and
  `typeOnlyFiles`; coverage keeps the full reach; devtools and MCP send counts first, file lists paged on request).
- Acceptance: the fixture's regression passes as `it`; flow answers on the shop fixture carry no full file lists;
  GR3006 counts unchanged by the type-only change; docs, specs, goldens.
- Status: shipped in 5.58.0, commit 33c436691.

### T-155 [feature] Grimoire tab UX: flow page, grouped Check tab, Overview ranking, phone layout, display bugs

- Source: owner, 2026-11-18, write-up https://claude.ai/artifact/CVZWgVr2qL8jEufUrQSXnx (measured on `@warlock.js/grimoire` 5.57.0 in a large app: 82 flows, 11,272 files).
- What and why: the flow page is swamped by files and has no summary or health; duplicate no-test pills; the Check tab
  is one flat list (2,347 findings, GR3006 1,881 one-per-file rows, "no unexpected errors" next to 2,347 warnings);
  Overview "Top problems" takes the first five findings in report order; data never shown (`differs`, origin, the
  linked flow of an `affects` step, case `fixed`, previous/next flow); literal backticks in criteria and task text;
  phone layout unusable (Files column ~30 px, Apps table 558 px wide, task ids wrap, sub-tabs hidden); overlapping
  Modules labels.
- Evidence: `packages/grimoire/ui/grimoire-view.js:915-1049` (flow page), `:972`/`:989`/`:1046` (duplicates),
  `:1451-1505` (Check tab, headline `:1461`), `:664` (Top problems); `ui/grimoire.css` (no phone rules for tables).
- Decision: D9, D10, D12, D13 (owner's proposed flow page and Check tab).
- Acceptance: the flow page and Check tab as designed; works at 390 px with no horizontal scroll; view specs; docs.
- Status: shipped in 5.58.0, commit 33c436691.

### T-156 [bug] Tagged tests read "not-run" in the devtools tab

- Source: owner, 2026-11-18, write-up https://claude.ai/artifact/CVZWgVr2qL8jEufUrQSXnx (measured on `@warlock.js/grimoire` 5.57.0 in a large app: 82 flows, 11,272 files).
- What and why: criteria with `@proves` tests show `not-run` even after test runs. Three causes in the framework:
  the production snapshot's change stamp ignores the results file, so new results never show until something else
  changes; `grimoire/book/` is git-ignored, so a deployed app has no results and there is no option to read them from
  elsewhere; nothing tells "never recorded" from "did not run".
- Evidence: `packages/grimoire/src/devtools/snapshot-source.ts:62-71` (stamped files) and `:105` (`keepUntilChanged`);
  `packages/grimoire/src/paths/index.ts:38`; `packages/grimoire/src/test-results/index.ts:23-35` (fixed path);
  `packages/grimoire/src/contracts/bookmap.ts:95-96`. Unconfirmed: which cause hit the app, and whether the reporter
  matched its tests (name fallback at `packages/grimoire/src/vitest/index.ts:203-208`).
- Decision: D11 (stamp the results file; `testResultsFile` panel/open option and `grimoireReporter({ file })`;
  `TestResultsInfo` in answers; GR4009 no results recorded; GR4010 unmatched proving test).
- Acceptance: a new results file shows in production without a restart (spec); the tab shows "No test results
  recorded yet" with the fix when none exist; docs show the CI → deploy path.
- Status: shipped in 5.58.0, commit 33c436691.

### T-157 [feature] Product map in the Grimoire tab, with read-only share links

- Source: owner, 2026-11-18, write-up https://claude.ai/artifact/CVZWgVr2qL8jEufUrQSXnx (measured on `@warlock.js/grimoire` 5.57.0 in a large app: 82 flows, 11,272 files).
- What and why: owner decision: a business-facing map so non-technical readers understand the product: feature map
  (cards with plain summary, audience, apps, health light), feature page (what, why, who, flows as short stories, where
  you see it per app with screenshots, release history in plain words, planned work), flow page (summary, steps in the
  user's words with screenshots, what proves it), code detail behind "For developers"; format additions (feature
  `audience` and `## Why`, flow summary, `## Story`, screenshot image lines, `(AC-n)` on a case line); a devtools
  setting that lets an admin create read-only share links, otherwise signed-in devtools users only.
- Evidence: no such view or data exists in 5.57.0 (`packages/grimoire/src/devtools/index.ts` routes; `ui/` files);
  devtools panels can serve only fixed assets and have no public route (`packages/devtools/src/types.ts`,
  `src/production/http/access.ts`).
- Decision: D14–D27 (map inside the Grimoire tab plus a share page from the same module; reports backed by real data
  only: release history, test health, planned work, captured error counts; share links in the production monitor with
  the token in the URL fragment, a scoped HMAC cookie, a `devtools_shares` table, revocation and audit; a shared view
  never shows file paths, code, tests or error messages).
- Acceptance: map, feature and flow pages render from the shop fixture at 390 px and desktop, light and dark; a share
  link opens in a private window, exposes no file path, and stops working after revoke; security specs per the WP-6
  checklist; docs pages (grimoire product map, devtools panels/production/security), skills, changelogs.
- Status: shipped in 5.58.0, commit 33c436691.
- Verified by: one typecheck + full tests + release gates, single review, real-browser screenshots at 1440/390 px light/dark; share-link store run on Postgres 16 and MongoDB 7.

## 5.57.0 (2026-11-18)

### T-150 [feature] Modern devtools UI, a readable Grimoire tab with a Features view, faster Grimoire loads

- Source: owner, 2026-11-18, with the write-up https://claude.ai/artifact/DBtF1QLyZvq3wb9yRbNJCX (checked against 5.56.0).
- What and why: the Grimoire tab is close to unreadable (its stylesheet uses `--text`, `--line`, `--surface`, `--good`,
  `--bad`, `--warn`, `--bar`, which the dashboard never defines; `--accent`/`--muted` are surface greys, so nav links
  render at 1.31:1 on dark), its lists are one flat column with no grouping, counts or filters, features are only a
  table on Home, and the first open after a few idle seconds reopens the whole book (`ttlMs` default 2000). The owner
  rates the whole dashboard's UI and UX as poor and wants a modern one, with Grimoire listings as the priority.
- Scope: (1) dashboard design system and shell (themes with a toggle, sidebar, documented panel tokens, contrast spec);
  (2) built-in tab listings; (3) Grimoire view rebuild with a Features tab, filterable lists and detail views;
  (4) snapshot kept until the book changes, warm-up in production, `[module, options]` panel entries.
- Evidence: `packages/grimoire/ui/grimoire.css`, `packages/grimoire/ui/grimoire-view.js`,
  `packages/grimoire/src/devtools/snapshot-source.ts:66`, `packages/devtools/src/panels.ts` (`panelsOf`,
  `loadDevtoolsPanels`), `packages/devtools/ui-src/src/styles.css`.
- Acceptance: every panel colour comes from a documented token defined in both themes, with a spec that fails on an
  undefined variable; Grimoire has Overview, Features, Apps, Tasks, Releases, Check and Modules views with search,
  filters and counts; a second open of an unchanged book in production does not reopen it; specs, docs, skills and
  changelogs ship with it.
- Shipped: 5.57.0 (2026-11-18 05:52 UTC), release commit 2d75c0dc9 (tag `v5.57.0`), publish run 44243517250.
- Verified: devtools typecheck, 957 server specs and 143 dashboard specs (new token and contrast spec, shell, palette,
  drawer and listing specs); grimoire typecheck and 491 specs (tokens, data routes, view, snapshot source); oxlint 0
  errors, format check, public-text check, docs build, dashboard bundle rebuilt (141 KB gzipped); screenshots of the
  built dashboard and the Grimoire tab in light and dark at 1440 px and 390 px with real Grimoire data over the shop
  fixture, no console errors; one review pass (three fixes).

## 5.56.0 (2026-11-17)

Built from an architecture document and nine work packages, then an integration pass, a dedicated security review
(seven fixes), an end-to-end run in a real app on MongoDB and PostgreSQL with headless Chromium (ten fixes), and one
full verify pass (format, lint, gates, typecheck and tests of every package, docs build). Private notes:
`findings/5.56/` (ARCHITECTURE.md, reports/, e2e/ screenshots).

### T-145 [feature] Devtools in production: a secured monitor at a custom path, with accounts, and a React dashboard

- Source: owner request of 2026-11-17 (design agreed in conversation the same day).
- What and why: the owner wants to see queries, their performance and plans, request states, bottlenecks, memory and
  CPU, health checks and the Grimoire of a production app from the browser (for example `https://<app>/__monitor__`)
  without logging in to the server. Today devtools is development-only (loopback guard, refuses proxy headers) and
  the dashboard is plain HTML and JavaScript.
- Agreed design:
  - Off in production by default. Enabling needs an explicit custom path and a first admin, both from env at deploy
    time (`DEVTOOLS_PATH`, `DEVTOOLS_ADMIN_EMAIL`, `DEVTOOLS_ADMIN_PASSWORD` or a one-time setup token); it refuses to
    start without them. The env password works only until the admin changes it at first login.
  - Its own accounts, separate from the app's users, stored through cascade (table or collection, migration). Roles:
    admin (manage users, disable switch, EXPLAIN) and viewer (read-only). The admin adds users from the dashboard with a
    one-time invite link (24 h); users set their own password.
  - Passwords: minimum 8 characters, a small built-in list of common passwords refused, hashed with the framework's
    password hashing. Rate limits per account, per IP and globally (lockout), with a trusted-proxy setting for the client
    IP. HttpOnly, Secure, SameSite=Strict session with a short TTL; CSRF on every action; audit log of logins, failed
    tries and actions. Two-factor sign-in (TOTP or passkey via `@warlock.js/auth`), on by default for admins.
  - A "Disable dashboard" button: a shared flag (cache or database) that turns it off on every instance and survives
    restarts; re-enabling only from config or `warlock devtools:enable`. `warlock devtools:reset-admin` for recovery.
    The path answers a uniform 404 while disabled or locked; `noindex`; no CORS.
  - Panels in production: requests (sampled by `sampleRate`, slow requests always kept, redacted headers and bodies,
    bounded memory, plus the persistent request log), query stats per normalized query shape (count, p50/p95, slowest
    example, N+1) and slowest routes and phases (tracing hooks), EXPLAIN on demand per query shape (never an executing
    plan such as PostgreSQL `ANALYZE` or MongoDB `executionStats` unless the project allows it), resources per process
    (RSS, heap, CPU, event-loop delay, GC, short history; each pm2 or cluster worker), health checks with history,
    errors, logs, jobs and schedules, and Grimoire. Mail previews and process controls stay off in production unless a
    project opts in per panel. Unsampled requests do no capture work; the mode costs nothing when off.
  - Dashboard rebuilt with React, Tailwind and shadcn in `packages/devtools/ui-src/` (own Vite dev server); a build
    step writes the bundle that devtools serves; the release gate rebuilds it and fails when the shipped bundle is
    stale; size budget about 300 KB gzipped. The 5.55.0 panel registration API stays: the React shell mounts package
    panel view modules (the Grimoire tab keeps working). SSR through `@warlock.js/web` was considered and rejected
    (devtools must work in API-only apps).
- Real-time: today the dashboard gets live `request`, `log`, `mail` and `ai` events over one SSE stream
  (`/api/stream`, `packages/devtools/src/server/stream-route.ts`, a ping every 15 s); other panels load on demand.
  In production the stream needs the session check, `X-Accel-Buffering: no` for nginx, a reconnect with backoff, and a
  per-instance view: each process has its own collector, so either show the instance the browser reached or fan
  events in from every instance through a shared bus (Redis pub/sub or `@warlock.js/herald`); decide in the design.
  Resource and query-stat panels refresh on an interval.
- Evidence: `packages/devtools/src/server/guard.ts` (development-only guard), `packages/devtools/ui/app.js` (plain DOM
  UI), `packages/core/skills/request-log/SKILL.md` (`http.logging.requests` production settings),
  `packages/core/skills/request-tracing/SKILL.md` (`http.tracing`), `packages/devtools/src/panels.ts` (panel API).
- Acceptance: specs for every access rule (disabled by default, missing path or admin refuses to start, rate limits and
  lockout, session and CSRF, roles, invite links, two-factor, disable switch across instances, uniform 404),
  redaction and sampling specs, an overhead benchmark at the default sampling rate, UI specs for the React dashboard,
  the bundle freshness and size gate, docs, skills, changelog and upgrade notes; a dedicated security review before
  release.
- Status: shipped in 5.56.0.

## 5.55.0 (2026-11-17)

Final gate and fixes after the pilot: `findings/5.55/reports/FIX-VERIFY.md` (typecheck, strictness, lint, format), `POST-REVIEW.md` (the `kind` to `type` rename), `PILOT-FIXES.md` and `PILOT-FIXES-2.md` (grimoire suite at 460 tests on the last run).

### T-136 [chore] Pilot and measurement before publishing 5.55.0

- Source: owner decision of 2026-11-16 (pilot on the owner's chosen application).
- What and why: install the packed 5.55.0 into a copy of the pilot application, build its book, backfill its
  features with the `backfill-a-grimoire` skill (features marked inferred), and fix what the pilot shows in the
  package and the skills. Then run ten real tasks twice with the same model, with and without Grimoire, recording
  tokens in and out, tool calls, wall time, tests passing and reviewer findings.
- Acceptance: the pilot's `warlock grimoire check` is clean or its remaining findings are real; the measured numbers
  are in the release summary as measured, whatever they are.
- Depends on: T-121 to T-135.
- Shipped: 5.55.0. Verified: a private copy of the pilot application upgraded to the packed 5.55.0 tarballs;
  `warlock add grimoire`, book built (11,087 files, 52 s cold, 3.7 s with no change), backfilled with the
  `backfill-a-grimoire` skill (23 features, 110 flows, 4 apps, 42 owner questions as tasks; check 0 errors,
  remaining warnings are real: files without header sentences, untested criteria). The pilot's setup and backfill
  findings were fixed in two rounds (bounded `check`/`scry` output, ranked search, code-only book, safer
  `add grimoire`, app-scoped page steps, file entries in `folders`, mail/job names from registries). Ten tasks run
  twice with the same model (20 headless runs, hidden acceptance specs calibrated and encrypted, blind diff review);
  the numbers are in the 5.55.0 release summary as measured: more tokens and tool calls with Grimoire (+39% tokens
  in, +24% tool calls, +20% cost), 7/8 hidden checks passed against 6/8. Private results: the pilot folder's
  `measure/RESULTS.md`.

### T-137 [decision] Grimoire: label, changelog stamping, mobile screens (decided)

- Source: design sessions of 2026-11-16; decided by the owner the same day.
- What and why: Three decisions. Grimoire is experimental in 5.55.0 (stable in 6.0). The agent writes the release number and date into each feature changelog; Warlock only collects the unreleased entries into the release file, and `warlock grimoire check` reports an entry a release lists without a matching release and date. Mobile screens are declared by the agent in the app's folder when navigation is defined in code, and are listed from the file structure only when the app uses file-based routing.
- Shipped: Decided 2026-11-16; applied in 5.55.0.
- Verified: the label, stamping and screen rules are in the written-file structure page and the skills; the checks are covered by the specs of T-125, T-129, T-131 and T-132 and reviewed in `findings/5.55/reports/REVIEW-written.md` and `REVIEW-book-check.md`.

### T-135 [feature] Scaffold, skills and docs for Grimoire

- Source: owner decision of 2026-11-16 (on by default in new apps).
- What and why: `warlock add grimoire` (core feature map and create-warlock feature list, kept in parity), a helper that inserts a command into `cli.commands` of an existing `warlock.config.ts`, the registration in the template config, ignore rules for the generated files, a line in the template's agent guide, the six skills in `packages/grimoire/skills`, a docs section, and the scaffolder spinner text. Grimoire is in the template and offered as a feature; selecting it on a fresh scaffold changes nothing.
- Shipped: 5.55.0 (experimental).
- Verified: core `src/generations` 25 files, 158 tests; create-warlock template-grimoire, features-map-contract, grouped-features, spinner and template-integrity specs, 77 pass; `check-feature-parity.ts` passes with no omission entry. Reviewed in `REVIEW-scaffold-skills.md`. The skill-snippet gate was not run (no skill snippet has an import or title, so none is compiled).

### T-134 [feature] Devtools: the Grimoire tab

- Source: owner request and design sessions of 2026-11-16.
- What and why: A Grimoire tab registered through the panel registration of T-123. One search box across flows, blocks, routes, files and tasks; views for a book entry, a feature, a flow, an app page, tasks, releases and the check report; small graphs only; a static export of the book's site for people without the app running. Every string is set as text, and the devtools guard applies to its routes.
- Shipped: 5.55.0 (experimental).
- Verified: `tests/devtools.spec.ts` (11) and `src/devtools/view.spec.ts` (9): 20 pass, including an offline render of the exported page and an `<img onerror>` hit shown as text. Reviewed in `REVIEW-devtools.md`. Not run inside a real `warlock dev` app; the route handlers were called directly.

### T-133 [feature] Grimoire: test results per criterion

- Source: owner request of 2026-11-16 (the whole package in one release).
- What and why: A Vitest reporter at `@warlock.js/grimoire/vitest` records the last result (pass, fail, skipped) of every test marked `// @proves <feature>/<flow> AC-n` in `grimoire/book/test-results.json`. Partial runs merge, and results older than their test file are shown as stale.
- Shipped: 5.55.0 (experimental).
- Verified: `src/test-results/test-results.spec.ts`, `src/vitest/reporter.spec.ts`, and `tests/vitest-reporter.spec.ts`, a real run through `startVitest` on a temp project. Reviewed in `REVIEW-written.md`.

### T-132 [feature] Grimoire apps: sites, mobile apps, pages and blocks

- Source: owner request and design sessions of 2026-11-16.
- What and why: `grimoire/apps/<app>/` for each site and mobile app: named conditions, layouts, pages with a blocks table (flow, who sees it, changes with), and block files for page-specific detail. Mobile apps are discovered from `app.json` or `app.config.*`, with file-based or code-based routing.
- Shipped: 5.55.0 (experimental).
- Verified: `src/apps/check-apps.spec.ts` (12) and `src/warlock/mobile-facts.spec.ts` (6), on the Expo and code-navigated fixtures (`tests/fixtures/apps-expo/`, `tests/fixtures/apps-code-nav/`). Reviewed in `REVIEW-written.md`.

### T-131 [feature] Grimoire tasks and releases

- Source: owner request and design sessions of 2026-11-16.
- What and why: `grimoire/tasks/open/` and `grimoire/tasks/done/<yyyy-mm>/`, one file per task, and `grimoire/releases/<version>.md`. `warlock grimoire release <version>` collects the unreleased changelog entries into the release file and never edits a feature changelog.
- Shipped: 5.55.0 (experimental).
- Verified: `src/releases/releases.spec.ts` and `src/tasks/tasks.spec.ts`: 25 pass, covering collection, re-running an older release without duplicates, a byte-identical second run, and unchanged feature changelog bytes. Reviewed in `REVIEW-book-check.md`.

### T-130 [feature] Grimoire commands, Warlock adapter and MCP tools

- Source: owner request and design sessions of 2026-11-16.
- What and why: The Warlock adapter (facts from `inspectApp()`, named mails, jobs, events and notifications), `registerGrimoireCommands()` for `warlock.config.ts`, the commands `grimoire build`, `grimoire check`, `grimoire release` and `scry` (file, impact, route, feature, flow and search), compact text by default and `--json`, and the matching MCP tools through the registration of T-122. Commands that need only files do not boot the app.
- Shipped: 5.55.0 (experimental).
- Verified: grimoire `tests/scry.spec.ts` with goldens, `tests/warlock-commands.spec.ts`, `tests/warlock-adapter.spec.ts`, `tests/warlock-entry-imports.spec.ts`; core `explain-command.spec.ts`, `cli-commands.manager.plugins.spec.ts`, `collect-files.spec.ts` and `mcp-tool-registry.spec.ts`. Reviewed in `REVIEW-core-web.md` and `REVIEW-book-check.md`.

### T-129 [feature] Grimoire check: the read-only report

- Source: owner request and design sessions of 2026-11-16.
- What and why: `warlock grimoire check` reads everything and edits nothing. Each finding has a stable GR code that `warlock explain` describes, covering broken links from steps, flows, blocks and conditions, criteria without tests, tests pointing at missing criteria (`// @proves`), files no flow reaches, stale README dates and structure errors. Findings for `proposed` work are shown as expected. Exit code 1 only on problems; `--json` is supported.
- Shipped: 5.55.0 (experimental).
- Verified: `src/proves`, `src/check` and `tests/check`: 9 files, 75 pass, one spec per rule (failing and passing), and a check that the docs page lists every code. Reviewed in `REVIEW-book-check.md` and `REVIEW-written.md`.

### T-128 [feature] Grimoire: ownership, book maps and collected indexes

- Source: owner request and design sessions of 2026-11-16.
- What and why: Feature ownership (its folders, `@feature` header tags, file entries; one owner per file) and borrowing, written as `features/<feature>/bookmap.json`, `flows/<flow>.bookmap.json`, `features/index.json` and `tasks/index.json`, rebuilt incrementally. Files with two owners or none are reported.
- Shipped: 5.55.0 (experimental).
- Verified: `src/ownership`, `src/bookmap`, `src/workspace` and `tests/bookmaps.golden.spec.ts`: 5 files, 39 pass, golden files over the shop fixture (`tests/golden/bookmaps/`). Reviewed in `REVIEW-book-check.md`.

### T-127 [feature] Grimoire book: builder, freshness, per-file mirror

- Source: owner request and design sessions of 2026-11-16.
- What and why: `grimoire/book/` written from the adapter's facts: one JSON entry per source file at the source's path, module summaries, `routes.json`, page and screen lists, a fingerprint of source hashes so only changed entries are rebuilt, and a route cache refreshed only when a routes file or its imports change. A no-change run does no work, and file-only questions never boot the app.
- Shipped: 5.55.0 (experimental).
- Verified: `src/book/render.spec.ts` (11) and `tests/book.spec.ts` (17): 28 pass, with 46 golden files (`tests/golden/book/`). Reviewed in `REVIEW-book-check.md`.

### T-126 [feature] Grimoire: the written files and their parser

- Source: owner request and design sessions of 2026-11-16; the templates in the draft skills are the fixed structure.
- What and why: The parser and structure rules for every agent-written file (feature README, CHANGELOG, flows, versions, app README, layouts, pages, blocks, tasks and releases), the step types, `AC-n` criteria and the `<feature>/<flow>` reference. Every malformed case gives a located message with a stable GR code.
- Shipped: 5.55.0 (experimental).
- Verified: 7 spec files, 114 pass (`src/written`, `tests/written`), golden files for the shop and messy fixtures, and one spec per structure code GR1001 to GR1028. Reviewed in `REVIEW-written.md` (203 tests across 17 files, with neighbouring specs).

### T-125 [feature] Grimoire package: skeleton, family wiring, adapter contract

- Source: owner request and design sessions of 2026-11-16.
- What and why: `packages/grimoire` with a framework-neutral root entry (no `@warlock.js/core` or `@warlock.js/web` import), the `./warlock`, `./vitest` and `./devtools` entries, the family wiring in the release tools (34 packages), the docs sidebar and the adapter contract. Typed stubs for the later tasks.
- Shipped: 5.55.0 (experimental).
- Verified: `packages/grimoire`: 8 spec files, 25 pass (`npx vitest run`), including the import-scan spec that guards the root entry; the release-tool family spec and the feature-parity and exports-parity checks. Reviewed in `REVIEW-scaffold-skills.md` (release-tool wiring).

### T-124 [feature] Pages report: setup file, site and full layout chain

- Source: owner request and design sessions of 2026-11-16.
- What and why: The inspect report's pages now carry their setup file, site and the outermost-first layout chain, taken from the web build's page-graph discovery (`discoverPageGraph`) so the report and the build agree.
- Shipped: 5.55.0 (experimental).
- Verified: core `collect-pages.spec.ts` (with a multi-site fixture compared against `discoverPageGraph`) and `inspect-app.spec.ts`: 20 pass; web `src/build`: 413 pass. Reviewed in `REVIEW-core-web.md`.

### T-123 [feature] Devtools: registered panels instead of hard-coded tabs

- Source: owner decision of 2026-11-16 (accepted as public API).
- What and why: A panel registration (a data route under the guarded scope, a tab and a view module), with the Processes panel moved onto it. Packages and the app can register panels through the devtools config.
- Shipped: 5.55.0 (experimental).
- Verified: `tests/panels.spec.ts` (27), `tests/panel-loading.spec.ts` (5), `tests/panels-ui.spec.ts` and a connector case; the guard covers registered routes. The post-review fix for import-only package resolution has its own spec (`POST-REVIEW.md`). Reviewed in `REVIEW-devtools.md`.

### T-122 [feature] MCP server: let packages and the app register tools

- Source: owner decision of 2026-11-16 (accepted as public API).
- What and why: A `tools` option on the MCP server start function and a registration list that `warlock mcp` and `warlock dev --mcp` read, from the Warlock config or from registered commands' packages. Grimoire's MCP tools are the first user.
- Shipped: 5.55.0 (experimental).
- Verified: `src/tooling/mcp/mcp-tool-registry.spec.ts` (10) and `src/dev-server/dev-agent-mcp-tools.spec.ts` (1): a registered tool is listed and called over the server. Reviewed in `REVIEW-core-web.md`.

### T-121 [feature] Inspect report: line counts, header sentence, export comments, more file roles, controller on routes

- Source: owner request and design sessions of 2026-11-16.
- What and why: The inspect report gains each file's line count, header sentence, `@tag` values and the first sentence above each export. New file roles `use-case`, `seed`, `request`, `mail`, `job`, `event` and `client`. A route registered as a controller tuple keeps its controller class and action. The conventions skill now names `.use-case.ts`.
- Shipped: 5.55.0 (experimental). `schemaVersion` stayed 1 (fields only added; the STABILITY rule in `inspect-report.types.ts`). The new fields are optional in the schema, and the JSON schema was regenerated.
- Verified: `collect-files.spec.ts` (14 role cases, plus header, tags, export docs and line counts), `inspect-app.spec.ts` (controller and action on routes; JSON Schema validation) and `router-controller-tuple.spec.ts`: 74 pass across `src/tooling/inspect` and `src/router`. Reviewed in `REVIEW-core-web.md` (a module named after a role word was fixed there).

## 5.54.0 (2026-11-16)

### T-119 [chore] Move to the 2026-11-16 @mongez releases

- Source: the @mongez release session, 2026-11-16. Everything below is published as `latest`. It closes T-115 once it lands.
- What and why: these versions ship the T-115 fixes, plus some changes the framework has to follow.
  - localization and react-localization 3.6.0 add `getTranslationsRevision()` and `localizationEvents.onChange("translations", cb)`; react-localization's `jsxConverter` gets the hyphen-key rule.
  - react-form 4.1.0 (a minor) changes default ids to `<formId>-<name>` and makes `FormInterface.id` optional. Forms now default to `method="post"`, and `validation.*` defaults fill only the missing keys. Length messages get both `:length` and `:maxLength`/`:minLength`.
  - dotenv 2.0.0 is a major with a stricter `.env` grammar. Also published: reinforcements 4.1.0, supportive-is 3.0.1, copper 2.1.4, pkgist 1.7.0, events 2.2.10, http 3.5.2, vite 2.2.3, agent-kit 1.4.0, cache 2.0.2, dom 1.2.7, query-string 1.2.6, react-router 2.8.2, and atom/react-atom/atomic-query 7.0.1.
- Work:
  - Raise the ranges in the package.json files that declare @mongez dependencies. The exact pins are create-warlock/templates/warlock localization 3.5.1, react-form 4.0.0 in create-warlock and the design-system templates, and tools/release pkgist 1.6.5.
  - Remove the T-115 workaround text from docs and skills, and drop core's `:length` mapping.
  - Build core's `bumpTranslationsRevision()` on the localization revision event.
  - Check every `.env` template against the dotenv 2.0 grammar.
  - Consider whether pkgist's `sourcemap: { excludeSources: true }` can replace `tools/release/scripts/strip-source-map-sources.ts`.
- Unconfirmed: React `useId` must match between server render and hydration on a real Web page, because default control ids now depend on it. Check one page after hydration.
- Acceptance: install and lock updated, typecheck and affected specs green, a CHANGELOG bullet in each package touched, and one hydrated page checked for an id mismatch.
- Shipped: 5.54.0 (2026-11-16). Every @mongez range and exact pin raised; the translations revision follows the library's change event; `:length` alias kept (the library's default texts still use it); `strip-source-map-sources.ts` kept (pkgist's `excludeSources` drops `sourcesContent`, which its gate requires).
- Verified: `packages/web/src/client/form-control-ids-hydration.spec.ts` (server render + `hydrateRoot`, no mismatch warnings, ids unchanged), `packages/core/src/localization/translations-revision.spec.ts`; typecheck, lint and the full test pass (22,053 tests) green.

### T-115 [chore] Three defects live in the libraries the web package depends on

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: three behaviours reported against the framework are in dependencies and are fixed in those libraries'
  own repositories, not here. Installed versions: `@mongez/localization` 3.5.1 and `@mongez/react-form` 4.0.0. Keep this
  entry until the fixed versions are released and the framework's ranges are raised.
  1. Placeholder names swallow a following hyphen (localization): the colon pattern is `/:([a-zA-Z0-9_-]+)/g`, so
     `:minutes-min` is one placeholder named `minutes-min`, no value is found, and the template is left unchanged (`_x`
     joins too). Workaround: avoid `-` or `_` right after a placeholder (`":minutes min"`), pass the joined name as the
     key (`{ "minutes-min": 5 }`), or set `setLocalizationConfigurations({ placeholderPattern: "doubleCurly" })`, which
     switches every colon message in the process (framework messages included), or a custom pattern such as
     `/:([a-zA-Z0-9_]+)/g` (loses hyphenated names). Files: `esm/placeholder-pattern-config.mjs:2-8`, `esm/converters.mjs:5-11`
     in the installed package.
  2. Plural fallback order (localization, global-registry path): for a count the library tries the current locale's
     specific variant, then the fallback locale's specific variant, then the current locale's `_other`. A locale that
     defines only `_other` shows the fallback locale's `_one` text for count 1. Route dictionaries (`transFromKeywords`,
     used by `useTrans` and the request route translations) have no fallback locale and are not affected.
     Workaround: define every variant the locale's rules can select in each locale (Arabic: `_zero`, `_one`, `_two`,
     `_few`, `_many`, `_other`), or use route dictionaries. File: `esm/translator.mjs:156-181`. Framework call sites:
     `packages/web/src/localization.tsx:105-117`, `:136-144`; `packages/web/src/server/request-route-translations.ts:19-30`.
  3. Form control ids collide across forms (react-form): the default id is `input-<name>` and the error id
     `input-<name>-error`, derived from the field name only, so two forms on one page with a field `email` duplicate the
     ids (broken `label for`, `aria-describedby`, anchors); a nameless control uses a random id that differs between
     server and client. Workaround: pass an explicit `id` per control (for example from a per-form `useId()`); the error
     id follows. Files: `esm/hooks/form-hooks.mjs:12-18`, `esm/hooks/useFormControl.mjs:43-47`.
- Evidence: the files above under `node_modules/.pnpm/@mongez+localization@3.5.1/node_modules/@mongez/localization/`
  and `node_modules/.pnpm/@mongez+react-form@4.0.0_react@19.2.8/node_modules/@mongez/react-form/`.
- Acceptance: once the libraries release fixes, raise the dependency ranges, remove the workarounds from the docs and
  skills that mention them, and add a changelog line; until then the docs for placeholders, plurals and form ids should
  name the workaround above.
- Shipped: fixed in @mongez/localization 3.6.0, @mongez/react-localization 3.6.0 and @mongez/react-form 4.1.0 (published 2026-11-16); the framework moved to them in 5.54.0 (2026-11-16).
- Verified: library specs `placeholders-and-plural-order.test.ts` (18) and `controlIds.test.tsx` (11); the framework's hydration spec above.

### T-075 [chore] Stable codes for the deployment warnings of `warlock doctor`

- Source: security and performance audit of 2026-11-11.
- What and why: the nine deployment checks name the setting to change but carry no `WL` code, unlike other doctor
  results.
- Evidence: `packages/core/src/cli/commands/doctor/checks/index.ts:1-62`; `packages/core/src/errors/error-codes.ts`.
- Acceptance: one code per check, listed on the error-codes docs page; specs updated.
- Shipped: 5.54.0 (2026-11-16). WL1011 to WL1018 for the eight warning checks, WL1020 for the compression check (on its line when compression is off).
- Verified: doctor check specs (core `src/cli` + `src/errors`, 306 pass); typecheck, lint and the full release gate green.

### T-118 [bug] `warlock check` reports the test step blocked with `vitest exited with 143`

- Source: application upgrade report of 2026-11-13. Under a memory-capped wrapper the check's "tests" step ended
  `blocked` (exit 143, SIGTERM) while a standalone `npx vitest run` passed; the command exited 2 with a green suite.
- What and why: 143 means the child was killed. Likely the check's own time limit for the test step, or the
  wrapper. Find which; if it is the check's limit, make it configurable and say "timed out after N s" instead of
  "blocked".
- Evidence: `packages/core/src/cli/commands/check/check-command.action.ts`, `check/child-typecheck.ts:60`.
- Acceptance: the cause is named; a killed or timed-out test child is reported as such with the limit and how to
  raise it; spec covers a child that is killed.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core tooling/check tests-step.spec.ts (including a real killed child); typecheck, lint and the full release gate green (verify and review passes).

### T-117 [bug] `warlock update` rewrites `package.json` before the install has succeeded

- Source: application upgrade report of 2026-11-13. Under npm 10.9.9 the install failed with
  `Cannot read properties of null (reading 'edgesOut')` after `package.json` had already been rewritten.
- What and why: the npm crash is npm's own bug, but a failed install leaves the app with new versions in
  `package.json` and an old lock. The command should restore `package.json` (or say exactly how to finish), and
  check the package manager version it needs before it starts.
- Evidence: `packages/core/src/cli/commands/update.command.ts:9-22` (`updateWarlockPackages`, `install-failed`).
- Acceptance: on a failed install `package.json` is restored (spec with a failing fake package manager) or the error
  names the recovery command; a too-old npm is refused up front with the required version.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core updater/update-warlock-packages.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-116 [bug] `v.file().mimeType()` leaves `:types` unfilled in its message

- Source: application upgrade report of 2026-11-13 (5.47.2 → 5.53.1), re-checked against the source on 2026-11-16.
- What and why: the rule's message is `"The :input must be a :types file"`, but the allowed list is stored as
  `options.mimeTypes`, so nothing fills `:types` and the 422 body reads `"The File must be a :types file"`. The same
  report says a translation key passed as `errorMessage` was returned literally (`admin.uploadUnrecognisedMedia`);
  check that too.
- Evidence: `packages/core/src/validation/file/file.ts:105-110`; `packages/core/src/validation/validators/file-validator.ts:85-88`.
- Acceptance: the message lists the allowed types (joined with ", "); a spec covers a string and an array; a
  translation key given as `errorMessage` is translated (or the docs say how to pass one); changelog notes the
  400 → 422 change for apps that relied on their own check.
- Shipped: 5.54.0 (2026-11-16).
- Verified: seal tests/unit/validators/error-message-key.test.ts and core validators file-mime-type-message.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-114 [decision] Unknown API routes answer a fixed English body with no error code

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: a request that matches no route and does not ask for HTML gets
  `{"error":"Route not found","path":"...","method":"GET"}` with status 404 (also in multi-site mode, where the status
  is the refusal status when there is one). The body is a literal in the catch-all: no error code, no translated
  message, no request id, and `web.errors` / `http.errorMapper` are not consulted. An API client that switches on error
  codes cannot tell it from other 404s, and an app with its own error shape gets a second shape for this one case. The
  response event cannot change the body.
- Evidence: `packages/web/src/server/not-found-page.ts:414-424` (and `classifyUnmatchedRequest` at `:201`);
  `packages/web/src/server/site-dispatch.ts:198-200`, `:217-219`; `packages/core/src/http/response.ts:622-624`;
  `packages/web/src/server/not-found-page.ts:85` (the catch-all is the last route, so an app `/api/*` catch-all route
  would win, not tested).
- Options: (a) keep the shape for compatibility and document the workaround; (b) send the shape the rest of the API
  uses (a code such as `route_not_found`, a message through `request.t`, the request id) from one shared helper used by
  all three sites, keeping `path` and `method`; (c) route it through `http.errorMapper` so the app owns the shape.
- Recommendation: (b), and (c) later if apps need to replace it entirely. Keep `error` as the human message so existing
  clients that read it keep working; add `code` and `requestId` as new fields.
- Acceptance: the chosen body from one helper at all three sites; specs in single-site and multi-site mode, with a
  translated message per locale; docs and changelog (upgrade note if `error` text changes).
- Owner decision (2026-11-16): option (b); unknown API routes answer the app's error shape.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web route-not-found-response.spec.ts, not-found-page.spec.ts, site-dispatch.spec.ts and install-page-routes-from-manifest.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-113 [decision] `web.robots` is one policy for every site

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: `web.robots` holds one set of groups and extra lines, served unchanged for every host. Only the
  `Sitemap:` line and the "dynamic site that is not indexable" answer vary per site. Two fixed sites that need different
  crawl rules (one with `Disallow: /admin`, the other open) cannot be expressed; a hand-written `public/robots.txt` is
  also one file for all hosts and makes web register no route.
- Evidence: `packages/web/src/configurations.ts:62` (`robots?: RobotsConfig`);
  `packages/web/src/sitemap/robots-config-types.ts:17-26` (`enabled`, `referenceSitemap`, `groups`, `extra`);
  `packages/web/src/sites/site-config.types.ts` (no `robots` key); `packages/web/src/sitemap/register-robots-route.ts:57-81`
  (config read once, same groups for every host; per-site only the sitemap URL and the non-indexable answer).
- Options: (a) keep one policy and document the app-route workaround; (b) accept `robots` under each site in `sites`
  (and in `resolveHost` results) and merge it over `web.robots` inside the `/robots.txt` handler; (c) accept a
  function `robots(site)` returning a `RobotsConfig`.
- Workaround today: leave `web.robots.enabled` false and register an app route `GET /robots.txt` that switches on the
  request host or `request.site` (not tested).
- Recommendation: (b): the site is already selected in that handler, and the merge is small.
- Acceptance: the chosen shape with specs (two sites, different groups; a site without `robots` gets the global one),
  docs on sites and sitemap/robots, the `generate-sitemap` skill and a changelog entry.
- Owner decision (2026-11-16): option (b); a per-site `robots` policy.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web register-robots-route.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-112 [decision] `request.validated()` returns `{}` on a route with no schema

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: `validated()` returns the validated data when validation ran, otherwise an empty object, with no log
  and no error. A webhook handler that calls `request.validated()` on a route without a schema sees `{}` for a real JSON
  body and gets no signal that the schema is missing. The behaviour is documented ("returns `{}`"), so this is a choice,
  not a defect.
- Evidence: `packages/core/src/http/request.ts:1308-1319`; `packages/core/src/validation/validateAll.ts:187-188` (the
  only place the data is set); `docs/src/content/docs/v/latest/core/the-basics/http-request.md:88`.
- Options: (a) keep, no change; (b) log one development warning per route when `validated()` is called on a route
  with no schema, and return `{}` as today; (c) throw in development and test, return `{}` in production; (d) add a
  strict variant (`request.validatedOrFail()`) and leave `validated()` alone.
- Recommendation: (b): it catches the mistake early without breaking handlers that rely on `{}` (for example optional
  validation). Document `input()` / `all()` as the reads for schema-less routes.
- Acceptance: the chosen behaviour with a spec (warning once per route, none when a schema exists), the docs line
  updated, changelog entry.
- Owner decision (2026-11-16): option (b); a development-only warning, once per route.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core http/request-validated-warning.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-111 [decision] Request locale order: a stale `locale` cookie wins over an explicit `locale` header

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: the locale is resolved as query, preference cookie, `locale` cookie, `locale` header, default. A client
  that keeps a cookie jar and also sends a `locale` header (a native app on an HTTP client) gets the cookie's locale:
  `Cookie: locale=en` with `locale: ar` and `app.localeCodes: ["en","ar"]` gives `request.locale === "en"`. The cookie is
  server-persisted state; the header is an explicit per-request signal. No setting changes the order.
- Evidence: `packages/core/src/http/request.ts:508-529` (`resolveLocale`), `:534` (cached getter), `:543-552`
  (`setLocaleCode`); `packages/core/src/config/locale-configuration.ts:10` (cookie name);
  `packages/web/src/locale-preference.ts`; `packages/web/src/server/page-route-handler/persist-requested-locale.ts`
  (reads `request.locale`, no order of its own).
- Options: (a) move the `locale` header before the `locale` cookie (the preference cookie stays ahead of both, or goes
  after the header too, to decide); (b) keep the order and add `http.locale.sources`, an ordered list the app sets;
  (c) keep as is and only document it (T-109).
- Recommendation: (a) for the `locale` cookie vs `locale` header pair, with an upgrade note; it changes behaviour only
  for requests that send both with different values. Add (b) later only if an app needs another order.
- Acceptance: the chosen order ships with a spec pinning every pair, the corrected pages from T-109, a skill update and
  a changelog upgrade note.
- Owner decision (2026-11-16): option (a); the explicit `locale` header wins over the `locale` cookie, and the preference cookie stays ahead of both.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core http/request-locale-order.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-110 [bug] The `http.bodyLimit` type comment still says the default is 200 GB

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: the doc comment editors show on hover for `http.bodyLimit` says `@default 200 * 1024 * 1024 * 1024`
  ("200GB, historical default") and points per-route limits at the `maxBodySize()` middleware. The server passes
  `bodyLimit` to Fastify only when configured, so an unconfigured app gets Fastify's own 1 MiB (the dev dispatcher uses
  the same fallback), and per-route limits belong to `serverOptions.bodyLimit` (`maxBodySize()` runs after parsing and
  does not bound chunked bodies). The docs pages and the scaffold are already right.
- Evidence: `packages/core/src/http/types.ts:415-425` (comment); `packages/core/src/http/server.ts:91`, `:116-119`
  (the real behaviour); `packages/core/src/router/router.ts:1314` (dev fallback);
  `docs/src/content/docs/v/latest/core/digging-deeper/security.md:378` (correct).
- Workaround: set `bodyLimit` explicitly in `src/config/http.ts` and ignore the hover text.
- Smallest fix: change the comment to "@default Fastify's own 1 MiB (1048576)" and point per-route limits at
  `serverOptions.bodyLimit`.
- Acceptance: the comment matches the runtime; `packages/core/CHANGELOG.md` entry; the docs-text gate passes.
- Shipped: 5.54.0 (2026-11-16).
- Verified: docs build (type comment only); typecheck, lint and the full release gate green (verify and review passes).

### T-109 [bug] Docs and skill describe a request-locale order the code does not use

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: several pages say the locale is read first from a `translation-locale-code` header, then the `locale`
  header, then `?locale=`, then the default, and show a getter that reads that header. No source file reads
  `translation-locale-code`. The real order in `Request.resolveLocale` is: `?locale=` query, the `warlock.locale-preference`
  cookie (only when it is in `app.localeCodes`), the `locale` cookie, the `locale` header, then `app.localeCode`
  (a value outside a declared `app.localeCodes` falls back to the default). Cookies are not mentioned in any of these
  pages. An app that follows the docs and sends the documented header gets no effect. (Whether the order itself should
  change is T-111.)
- Evidence: `packages/core/src/http/request.ts:508-529` (the real order); stale text in
  `docs/src/content/docs/v/latest/core/the-basics/http-request.md:346-350`,
  `docs/src/content/docs/v/latest/core/the-basics/localization.md:30-79`, `:283`, `:294`, `:336`,
  `docs/src/content/docs/v/latest/core/upgrade-to-v5.mdx:212`, `docs/src/content/docs/v/latest/core/recipes/localized-responses.md:51-54`
  (omits cookies and the preference cookie), `packages/core/skills/use-localization/SKILL.md:170-175`.
- Workaround: follow the order in `resolveLocale`, not the pages; to force a locale, send `?locale=<code>` or call
  `request.setLocaleCode(...)` early.
- Smallest fix: rewrite each passage to the five-step order above (or, if T-111 changes the order, to the new one),
  remove the `translation-locale-code` header and the getter listing, and state the `app.localeCodes` allow-list.
- Acceptance: the pages and the skill agree with `resolveLocale`; no remaining mention of `translation-locale-code`
  outside a changelog; a spec pins the order (query, preference cookie, locale cookie, header, default) so the docs
  cannot drift again; core changelog entry under documentation.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core http/request-locale-order.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-108 [bug] A noindex 404 page still emits `hreflang` alternates

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: the not-found page is rendered with `robots: noindex`, and `enrichMetadata` already skips canonical,
  `og:url` and `og:locale` for a noindex page. The locale alternates are computed separately, without looking at
  `robots`, so with prefix locale routing a request to `/en/missing` answers 404 with `<meta name="robots" content="noindex">`
  and `<link rel="alternate" hreflang="en|ar|x-default">` pointing at non-existent URLs. A page that sets `robots: "noindex"`
  itself does the same. Search engines are told a page is not to be indexed and also that it has translations.
- Evidence: `packages/web/src/server/render-page.ts:1301-1303` (noindex set), `:1313-1318` (alternates computed
  without the robots value), `:1343-1345` (an empty `metadata.alternates` does not suppress the generated set);
  `packages/web/src/metadata/enrich-metadata.ts:53-65` (`isNoindex`, not exported, gates only the metadata path);
  `packages/web/src/components/head.ts:98-105` (renders one link per alternate);
  `packages/web/src/server/resolve-locale-alternates.ts:95-125` (gates on strategy, origin and codes only).
- Workaround: none short of locale strategy `none`, which removes hreflang everywhere.
- Smallest fix: export `isNoindex` and pass no alternates when the resolved `robots` is noindex.
- Acceptance: a spec renders the not-found page and a page with `robots: "noindex"` under prefix routing and finds no
  `hreflang` link, while an indexable page keeps them (`render-page-metadata-alternates.spec.ts`); the metadata page and
  `set-page-metadata` skill state it; changelog entry.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web render-page-metadata-alternates.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-107 [bug] Refusal pages render without layout and root, without the URL locale, and without a request id

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: since 5.39.0 a refused browser request (403/400 from core, such as a traversal path) gets the site's
  `forbidden`/`error` page instead of raw JSON. That page is rendered through the failure renderer, outside the page
  pipeline: it is wrapped in the default app only, so the app's root and the nearest layouts (header, footer) are
  missing; the locale comes from core's lazy resolution (query, cookies, header, default) and ignores the URL prefix, so
  `/ar/...` is answered in the default locale (the not-found path pins the prefix locale, the refusal branch returns
  before that); and the request id reaches the visitor only on the last-resort boundary, not on a site error page
  (a refusal is a visitor-safe 4xx, so no id is carried in the props).
- Evidence: `packages/web/src/server/core-refusal-page.ts:44-75`; `packages/web/src/server/render-page.ts:1770` (`renderPageFailure`),
  `:1840-1856` and `:1870-1877` (default app only; the id only on the framework boundary); `packages/web/src/server/not-found-page.ts:350-397`
  (refusal branch) and `:426-432` (prefix locale pinned only afterwards); `packages/web/src/server/error-page.ts:131-138`
  (id carried only for non-visitor-safe errors).
- Workaround: make the site's `forbidden.page.tsx` / `error.page.tsx` render its own shell and read the locale with
  `useLocale()`. There is no public way to put the request id into that page for a 4xx.
- Smallest fix: pin the URL-prefix locale in the refusal branch (reuse the not-found code), carry `request.id` in the
  serialized props for 4xx failures, and render the failure through the root and the nearest layouts when they load.
- Acceptance: specs for a refusal on a prefixed URL (locale from the prefix), a site with a layout (layout markup
  present around the forbidden page) and a site error page (request id available to the page); docs for
  special pages and the `localize-pages`/special-pages skill say what a refusal page receives; changelog entry.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web core-refusal-page.spec.ts and install-page-routes-from-manifest.spec.ts (loadShell); typecheck, lint and the full release gate green (verify and review passes).

### T-106 [bug] The error-response hook and the refusal dispatcher have no guard for a reply already sent

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: with `http.errorResponse` set, a refused browser request on a page host (for example a path-traversal
  `GET` with `Accept: text/html`) was reported to end in `ERR_HTTP_HEADERS_SENT`. The mechanism could not be
  reproduced: the HTML refusal reply is not JSON, so the formatter returns it untouched, and returning `reply` from
  the route error handler is safe. What the code does show is a missing guard in two places: the `onSend` formatter
  never checks `reply.sent`, `reply.raw.headersSent` or `writableEnded`, and `Router.dispatchRefusal` decides "nothing
  was sent" from `reply.sent` alone, which stays `false` while an async `onSend` hook is pending. A throw after
  `response.html()` has been called is then treated as unsent, and the caller sends a second reply through the root
  error handler. No spec combines `http.errorResponse` with a refusal; the specs for each side use a bare Fastify.
- Evidence: `packages/core/src/http/error-response.ts:39-48` (hook, no sent check);
  `packages/core/src/router/router.ts:1481-1510` (`dispatchRefusal`, the `catch` at `:1499-1504`);
  `packages/core/src/http/lazy-static.ts:244-260` (the error handler that calls it);
  `packages/web/src/server/core-refusal-page.ts:48-71` (writes the page); `packages/core/src/http/error-response.integration.spec.ts`,
  `packages/core/src/router/refusal-route.spec.ts`, `packages/core/src/http/refusal-dispatch.spec.ts` (each one side only).
- Workaround: none needed if it does not reproduce; if it does, serve the JSON refusal (the formatter then formats it)
  by not registering a page that handles refusals.
- Smallest fix: return the payload at the top of the hook when `reply.sent || reply.raw.headersSent || reply.raw.writableEnded`;
  in `dispatchRefusal`'s catch test `fastifyReply.sent || fastifyReply.raw.headersSent`.
- Acceptance: an integration spec over a real socket (a bare `inject` normalises dot segments away) with
  `Accept: text/html`, `http.errorResponse` set and a refusal-handling route registered, answering 403 once with the
  page body; a spec for each guard; changelog entry. If the reported error still occurs on 5.53.1, capture the first
  stack frame and update this entry before fixing.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core router/refusal-route-error-response.spec.ts (real socket), http/error-response.spec.ts and web not-found-page.spec.ts. The reported mechanism was not reproduced, so the guards are defensive; typecheck, lint and the full release gate green (verify and review passes).

### T-105 [bug] Development and test servers drop a route's `serverOptions.config` without a warning

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: the production scan merges `route.serverOptions.config` into each route's Fastify config. The
  development scan registers one wildcard route per verb with `config: { rateLimit: false }` only, so the route's
  config never reaches Fastify plugins that read it, for example `multipartOptions` (a per-route file-size limit).
  Under `warlock dev` and the HTTP test server started by the test global setup (both use the development scan), a
  route that raises its per-file limit this way gets 413 from the global `http.fileUploadLimit` while the production
  build accepts the file. The dev refusal list of unsupported options does not include `config`, so no boot warning
  appears, and the `serverOptions` doc comment does not list it among the options not applied in dev.
  The in-process helpers (`createTestHttpServer`, the integration harness) use the production scan and are not affected.
  The route-level `uploads: { maxTotalSize }` option works in dev; it covers only the total size, not per-file, file
  count or field limits.
- Evidence: `packages/core/src/router/router.ts:1213-1224` (production merge), `:1249` (`scanDevServer`), `:1431`
  (dev config); `packages/core/src/router/dev-body-limit.ts:148-162` (`UNSUPPORTED_DEV_SERVER_OPTIONS`, no `config`);
  `packages/core/src/router/types.ts:232-264` (doc comment); `packages/core/src/connectors/http-connector.ts:195-199`
  (dev scan chosen for the development runtime); `packages/core/src/tests/start-http-development-server.ts`;
  `docs/src/content/docs/v/latest/core/testing/integration-tests.md:332`; `packages/core/src/http/multipart.ts:82-97`
  (plugin limits set once from `http.fileUploadLimit` and `http.multipart.*`).
- Workaround: raise `http.fileUploadLimit` globally for development and enforce the stricter per-route size in the
  schema (`v.file().size(...)`); use `uploads: { maxTotalSize }` for the total.
- Smallest fix: add `config` to `UNSUPPORTED_DEV_SERVER_OPTIONS` (one warning per route) and name it in the doc comment;
  better, extend `uploads` with per-file size and count limits and apply them in the dev dispatcher too.
- Acceptance: a spec in `dev-body-limit.spec.ts` shows the warning for a route with `serverOptions.config`; the
  `serverOptions` doc comment, the routing page and the integration-test page list it (or, if the option is
  implemented, a spec shows a per-route per-file limit working under the dev dispatcher); changelog entry.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core multipart.spec.ts and dev-body-limit.spec.ts; web page-action-uploads-declared.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-104 [bug] `config.translations` is rejected by the page-module key list

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: the `translations` declaration is typed (`PageConfig`, `LayoutConfig`, `RootConfig`), documented in
  the localization page and the `localize-pages` skill, and read by the translation analyzer, but the module-config
  reader's allow-list has no `translations` key for a page, layout or root. A page file or its `*.setup.ts` with
  `export const config = { route: "/x", translations: ["a.*"] }` fails discovery with
  ``config key `translations` is not allowed in a page module``. The only spec that uses a setup-file declaration
  calls the analyzer directly, so nothing caught the mismatch.
- Evidence: `packages/web/src/module-config-schema.ts:14-37` (`MODULE_CONFIG_KEYS`, no `translations`);
  `packages/web/src/build/read-module-config.ts:54-58`, `:236-239` (the thrown message);
  `packages/web/src/build/discover-pages.ts:773`, `:800-810` (page file and setup companion both checked);
  `packages/web/src/page-config.ts:94`, `:121`, `:144` (the type accepts it);
  `packages/core/src/localization/translation-usage-graph.ts:65-74`, `:118-130` and
  `packages/web/src/build/translation-manifest.ts:143-148` (the analyzer accepts it);
  `packages/web/skills/localize-pages/SKILL.md:59-70`; `docs/src/content/docs/v/latest/web/essentials/09-localization.mdx:309`,
  `:324`.
- Workaround: list dynamically read keys as key-shaped string literals in a constant inside a component the page
  imports (a literal ending in a dot is a prefix); or set `build.translations.prune: false` to ship every group.
- Smallest fix: add `"translations"` to the page, layout and root lists in `MODULE_CONFIG_KEYS`.
- Acceptance: `read-module-config.spec.ts` reads a page, a layout and a root setup file with the array form and the
  `{ keys, exhaustive }` form; a discovery-level spec shows the declared keys reach the manifest; `packages/web/CHANGELOG.md`
  entry.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web read-module-config.spec.ts, normalize-page-module.spec.ts and discover-pages.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-103 [bug] OpenAI quota exhaustion on a 429 is mapped to a retryable rate limit

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: the OpenAI error mapper treats only `code === "insufficient_quota"` as spent credit. A 429 whose body
  has `type: "insufficient_quota"` but another `code` (for example `credit_balance_exhausted`) falls through to the
  status-429 branch and becomes `ProviderRateLimitError`, which is retryable. `retryModel` and workflow retry then
  repeat a call that cannot succeed, and the error no longer says the account is out of credit. `billing_hard_limit_reached`
  is never `QuotaExceededError` (a 400 gives `InvalidRequestError`, a 429 gives the rate-limit error). `type` is read
  and stored in `error.context.type` but never used for the decision. The Anthropic mapper already decides on
  `type === "billing_error"` before the 429 branch.
- Evidence: `packages/ai-openai/src/utils/wrap-openai-error.ts:71-73` (quota branch on `code` only), `:75-81` (429
  branch); `packages/ai-anthropic/src/utils/wrap-anthropic-error.ts:78-80` (the type-based check, before the 429
  branch); `packages/ai-openai/src/utils/wrap-openai-error.spec.ts:101-112` (only `status: 429, code: "insufficient_quota"`
  is covered); `packages/ai/src/errors/quota-exceeded-error.ts:8` (documented as not retryable).
- Workaround: read `error.context.type` / `error.context.code` in the app's own `retryOn` predicate and treat
  `insufficient_quota` as fatal. The class and the `retryable` flag stay wrong for framework-level retry.
- Smallest fix: before the 429 branch, map to `QuotaExceededError` when `shape.code === "insufficient_quota"`,
  `shape.type === "insufficient_quota"` or the code is one of `credit_balance_exhausted`, `billing_hard_limit_reached`,
  `billing_not_active`.
- Acceptance: specs for a 429 with `type: "insufficient_quota"` and another code, and for `billing_hard_limit_reached`
  on 400 and 429, all giving `QuotaExceededError`; the existing rate-limit cases still give `ProviderRateLimitError`;
  `packages/ai-openai/CHANGELOG.md` entry. Whether the default fallback chain should advance on exhausted credit stays
  as today (`PROVIDER_QUOTA_EXCEEDED` is not in the default set); note it in the changelog.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai-openai wrap-openai-error specs (spent credit, plain 429); typecheck, lint and the full release gate green (verify and review passes).

### T-102 [bug] A caller's own abort starts the fallback chain

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: when the caller aborts a call, the OpenAI and Anthropic adapters reject with a plain `ProviderError`
  (`PROVIDER_ERROR`, which is in the default failover set) because neither mapper recognises the SDK's user-abort
  error. `fallbackModel` records it in `lastAttempts` and calls the next model with the same already-aborted signal.
  Adapters that honour the signal contract then fail at once, so the visible damage is a spurious attempt and a final
  error that comes from the backup model instead of the abort; an adapter or mock that ignores the signal makes a real
  wasted call. `retryModel` already stops on a cancel (`isAbortError` or `category === "cancelled"`); `fallbackModel`
  has no equivalent and the adapters never mark the abort as cancelled.
- Evidence: `packages/ai/src/model/fallback-model.ts:207` and `:263` (no look at `options.signal`);
  `packages/ai/src/model/retry-model.ts:141` (the cancel check `fallbackModel` lacks);
  `packages/ai-openai/src/utils/wrap-openai-error.ts:111` and `packages/ai-anthropic/src/utils/wrap-anthropic-error.ts:108`
  (the abort falls through to `new ProviderError`); `packages/ai-openai/src/model.ts:175`, `:268`;
  `packages/ai-anthropic/src/model.ts:1349`; `packages/ai-openai/src/responses-model.spec.ts:1474-1507` (pins the
  `ProviderError` result for an aborted stream, `cause` an `APIUserAbortError`).
- Workaround: build the `fallbackModel` per request and close over that request's signal in `retryOn` (re-adding the
  default codes, see T-101): `retryOn: (e) => !signal.aborted && isDefaultFailover(e)`. A shared long-lived chain
  cannot do this because the predicate does not receive the call options.
- Smallest fix: in `FallbackRun.complete` and `FallbackRun.stream`, rethrow when `options?.signal?.aborted` before
  consulting `shouldRetry`; in both adapter mappers, detect the SDK's user-abort error and return an error with
  `category: "cancelled"` carrying the `AbortError` name.
- Acceptance: a spec aborts the first model mid-call and shows one attempt, no second call, and the abort error
  surfacing; adapter specs map the SDK abort to the cancelled category; the spec at `responses-model.spec.ts:1474-1507`
  is updated; `retryModel` and workflow retry still stop on it; changelog entries in `@warlock.js/ai`,
  `@warlock.js/ai-openai`, `@warlock.js/ai-anthropic`.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai fallback-model.spec.ts, responses-model.spec.ts (aborted stream) and the ai-openai, ai-anthropic, ai-google, ai-ollama and ai-bedrock error-wrap specs; typecheck, lint and the full release gate green (verify and review passes).

### T-101 [bug] `fallbackModel({ retryOn })` replaces the default failover codes; docs call it additive

- Source: application upgrade and integration report of 2026-11-12, re-checked against 5.53.1 on 2026-11-13.
- What and why: both forms of `retryOn` (a code list and a predicate) replace the built-in set instead of adding to
  it. `ai.fallbackModel([a, b], { retryOn: (error) => error instanceof MyError })` stops failing over on rate limits,
  overloaded, timeout and 5xx provider errors, so `b` is never tried when `a` is down. The type comment and the recipe
  page say both forms are "additive over the default", and the default set is not exported, so an app cannot compose
  with it and has to copy the list (it already grew once, with `PROVIDER_OVERLOADED` in 5.53.0). The type comment also
  lists the default without `PROVIDER_OVERLOADED`, and the resilience page contradicts itself ("widening `retryOn`").
- Evidence: `packages/ai/src/model/fallback-model.ts:95-104` (`resolveShouldRetry`: a function is returned as is, a
  list replaces `DEFAULT_RETRYABLE_CODES`); `:29-34` (the default, module-private, not exported from
  `packages/ai/src/model/index.ts`); `:207` and `:263` (the gate `isLast || !this.shouldRetry(error)`);
  `packages/ai/src/contracts/fallback-model.contract.ts:19-23` ("additive") and `:29` (default list without
  `PROVIDER_OVERLOADED`); `docs/src/content/docs/v/latest/ai/recipes/cost-provider-fallback.md:96` ("additive over
  the default"); `docs/src/content/docs/v/latest/ai/best-practices/resilience.md:165` and `:359`;
  `packages/ai/skills/ai-dx-helpers/SKILL.md:106-107` (both forms shown, replacement never stated).
- Workaround: write the default set in the app and combine it with the extra reason:
  `retryOn: (e) => (e instanceof AIError && ["PROVIDER_RATE_LIMIT", "PROVIDER_OVERLOADED", "PROVIDER_TIMEOUT", "PROVIDER_ERROR"].includes(e.code)) || isMyReason(e)`.
  The list must be kept in step by hand.
- Smallest fix: export the default set (or a `defaultFallbackRetryOn(error)` predicate) from the model barrel; say
  "replaces" in the contract comment, the recipe and the skill, and add `PROVIDER_OVERLOADED` to the comment's list.
  Optionally accept an additive form (`retryOn: { also: fn }`).
- Acceptance: the default is importable from `@warlock.js/ai`; a spec shows a predicate and a list each replace the
  default and that composing with the exported default keeps the standard failover; the contract comment, recipe,
  resilience page and `ai-dx-helpers` skill say "replaces" and name the export; `packages/ai/CHANGELOG.md` entry
  (skill-coverage gate passes for the new export).
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai fallback-model specs (predicate, list replace, alsoRetryOn); typecheck, lint and the full release gate green (verify and review passes).

### T-077 [chore] Dev server host refusal points at the wrong setting

- Source: security and performance audit of 2026-11-11.
- What and why: a host refused by the dev server gets the bundler's own message telling the user to edit
  `server.allowedHosts` in a bundler config file; in a Warlock app the setting is `web.devAllowedHosts`.
- Evidence: `packages/web/src/vite/dev-server-config.ts:550-576`.
- Acceptance: the refusal names `web.devAllowedHosts` (a pre-middleware with the same host check, or a rewritten
  403 body); spec.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web vite/host-refusal-plugin.spec.ts (real Vite middleware server); typecheck, lint and the full release gate green (verify and review passes).

### T-076 [chore] Failure-path `Vary` header misses the new tokens

- Source: security and performance audit of 2026-11-11.
- What and why: page failures still send the older `Vary` (no `Cookie, locale` or `cache.varyHeaders`). Harmless
  while those responses are `no-store`, but inconsistent.
- Evidence: `packages/web/src/server/page-route-handler/write-page-failure-response.ts:87-91`.
- Acceptance: the failure path passes the same inputs as the normal path; spec.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web write-page-failure-response.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-074 [chore] Export the `ContextStorage` type

- Source: security and performance audit of 2026-11-11.
- What and why: a context's protected `storage` is now typed `ContextStorage`, which the package does not export, so
  subclasses cannot name it.
- Evidence: `packages/context/src/shared-storage.ts:25`; `packages/context/src/base-context.ts:81`.
- Acceptance: type exported from the barrel and named in the context skill (skill-coverage gate passes).
- Shipped: 5.54.0 (2026-11-16).
- Verified: docs build and the context type export; typecheck, lint and the full release gate green (verify and review passes).

### T-073 [chore] Stale documentation text

- Source: security and performance audit of 2026-11-11.
- What and why: (1) the dirty-tracking page says writing an equal value makes the field dirty; the tracker reports it
  clean; (2) the `ai.guardrail` doc comment lists the detector factories without `links`.
- Evidence: `docs/src/content/docs/v/latest/cascade/architecture-concepts/dirty-tracking.md:166-170`;
  `packages/ai/src/ai.ts:232-233`.
- Acceptance: both texts match the code.
- Shipped: 5.54.0 (2026-11-16).
- Verified: docs build and the public-text gate; typecheck, lint and the full release gate green (verify and review passes).

### T-072 [feature] App-wide date output default for resources

- Source: security and performance audit of 2026-11-11.
- What and why: each resource date field builds the full date object (several formats) unless the field calls
  `dateOptions()`; apps that only need ISO strings must repeat it per field.
- Evidence: `packages/core/src/resource/resource-field-builder.ts:60`, `:167`, `:246`.
- Acceptance: `resource.dateOutput` config default (for example `"iso"`), per-field options still win; specs; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: resource/resource-output-values.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-071 [chore] `Restful.list` answers 5xx outside the request funnel

- Source: security and performance audit of 2026-11-11.
- What and why: apart from refused filters, `Restful.list` catches every error and answers `response.serverError`,
  so the failure is not recorded once by the request funnel like other 5xx responses.
- Evidence: `packages/core/src/restful/restful.ts:99-106`.
- Acceptance: other errors are rethrown; the funnel answers and records them; existing restful specs updated.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core tests/unit/restful/restful-lifecycle.test.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-070 [bug] Workspace `grep`: case-insensitive classes miss some letters

- Source: security and performance audit of 2026-11-11.
- What and why: the linear matcher tries a code unit, its canonical form and its lower case, so an ignore-case class
  misses letters that share a canonical form through a third code unit (for example `µ` and `μ`).
- Evidence: `packages/ai-workspace/src/search/linear-regex.ts:137`, `:317`.
- Acceptance: case folding matches the built-in `RegExp` with the `i` flag; differential spec over such letters.
- Shipped: 5.54.0 (2026-11-16).
- Verified: linear-regex.spec.ts (differential spec); typecheck, lint and the full release gate green (verify and review passes).

### T-069 [bug] Scheduler: a throwing `job:*` listener leaves an unhandled rejection

- Source: security and performance audit of 2026-11-11.
- What and why: the run loop chains `void run.finally(...)`; when an event listener throws inside a run, the rejection
  is unhandled (same exposure as before 5.53.0).
- Evidence: `packages/scheduler/src/scheduler.ts:513-540`.
- Acceptance: listener errors are caught and logged; spec with a throwing listener and an `unhandledRejection` spy.
- Shipped: 5.54.0 (2026-11-16).
- Verified: scheduler scheduler.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-068 [bug] Docs: the pgvector store example cannot work

- Source: security and performance audit of 2026-11-11.
- What and why: the docs pass `ai.rag.pgVectorStore(...)` as `ai.rag({ store })`, but `store` must be a cache driver:
  `rag()` wraps it in `cacheVectorStore(driver)`, which calls `driver.set`/`driver.similar`, so the first `index()`
  fails.
- Evidence: `docs/src/content/docs/v/latest/ai/rag/rag-loaders-and-stores.md:159-166`;
  `packages/ai/src/rag/rag.ts:64-72`.
- Acceptance: `RagConfig.store` accepts a `VectorStore` (preferred), or the docs show the working setup; spec.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai rag.spec.ts (RagConfig.store accepts a VectorStore) and the docs build; typecheck, lint and the full release gate green (verify and review passes).

### T-067 [bug] Template: the users list filters on a column the model does not have

- Source: security and performance audit of 2026-11-11.
- What and why: the template's repository config sets `isActiveColumn: "status"` / `isActiveValue: "active"`, the
  users services call `listActiveCached` / `firstActiveCached`, and the `User` model has no `status` field, so the list
  and lookup filter on a column no row has.
- Evidence: `packages/create-warlock/templates/warlock/src/config/repository.ts:4-5`;
  `packages/create-warlock/templates/warlock/src/app/users/services/list-users.service.ts:6`, `:10`;
  `packages/create-warlock/templates/warlock/src/app/users/models/user/user.model.ts`.
- Acceptance: either the setting goes and the services use the plain helpers, or the model and migration gain
  `status`; a template spec lists a created user.
- Shipped: 5.54.0 (2026-11-16).
- Verified: create-warlock static spec (no live database spec); typecheck, lint and the full release gate green (verify and review passes).

### T-066 [feature] Query `cursor()` / `stream()` iterator

- Source: security and performance audit of 2026-11-11.
- What and why: `chunk()` now pages by key, but there is no async iterator; MongoDB `cursor()` throws.
- Evidence: `packages/cascade/src/drivers/mongodb/mongodb-query-builder.ts:1571-1575`;
  `packages/cascade/src/query-builder/keyset-chunk.ts`.
- Acceptance: `for await (const model of query.stream())` on both drivers, hydrating per batch; specs; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade query-builder/keyset-stream.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-065 [feature] MongoDB `has()` / `whereHas()` family

- Source: security and performance audit of 2026-11-11.
- What and why: since 5.53.0 these throw on MongoDB instead of being dropped. Implementing them needs `$lookup` from
  the relation definitions, a decision for write paths (resolve ids first or keep refusing), and `orWhereHas` inside
  `$or`.
- Evidence: `packages/cascade/src/drivers/mongodb/mongodb-query-parser.ts:1239-1244`;
  `packages/cascade/src/drivers/postgres/postgres-query-builder.ts:1727` (`buildHasSubquery`, the reference).
- Acceptance: hasMany/hasOne/belongsTo/belongsToMany supported in reads and counts; writes resolve ids or refuse
  clearly; specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade mongodb-relation-lookup.spec.ts and the live relation-existence test (MongoDB); typecheck, lint and the full release gate green (verify and review passes).

### T-064 [bug] `findAndUpdate(..., { upsert: true })` updates only the first match

- Source: security and performance audit of 2026-11-11.
- What and why: with `upsert` the update goes through the upsert scoping, which pins the filter to one visible id, so
  several matching rows get only the first updated.
- Evidence: `packages/cascade/src/model/methods/query-methods.ts:485-489`, `:383-389`.
- Acceptance: all matching rows are updated; an insert happens only when none match; spec.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade findAndUpdate upsert spec; typecheck, lint and the full release gate green (verify and review passes).

### T-063 [bug] `cursorPaginate()` reads cursor values as model properties

- Source: security and performance audit of 2026-11-11.
- What and why: both drivers read the cursor column with `row[column]` from hydrated models. Model columns are not
  properties (only members such as `id` are), so any cursor column other than a model member yields `undefined`
  cursors.
- Evidence: `packages/cascade/src/drivers/mongodb/mongodb-query-builder.ts:2575`, `:2607-2608`;
  `packages/cascade/src/drivers/postgres/postgres-query-builder.ts:1345-1346`;
  `packages/cascade/src/model/methods/column-read-guard.ts:50-60`.
- Acceptance: cursors read through `model.get(column)` (or the raw row); spec paginating by `createdAt` on both
  drivers.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade mongodb-relation-lookup.spec.ts and postgres-cursor-paginate.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-062 [bug] MongoDB `withCount()` and `joinWith()` are silently ignored

- Source: security and performance audit of 2026-11-11.
- What and why: on MongoDB, `withCount()` records relations that the builder never reads (no count fields appear), and
  `joinWith()` records relations without adding any `$lookup`. Both succeed silently.
- Evidence: `packages/cascade/src/query-builder/query-builder.ts:140`, `:1163` (`withCount` records
  `countRelations`); `packages/cascade/src/drivers/mongodb/mongodb-query-builder.ts:2853-2885` (`joinWith` fills
  `joinRelations`, read nowhere else in the MongoDB driver).
- Acceptance: both implemented with `$lookup` (+ `$size` for counts) from the relation definitions, or both throw a
  clear "not supported on MongoDB" error; specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade mongodb-relation-lookup.spec.ts and the live relation-existence test (MongoDB); typecheck, lint and the full release gate green (verify and review passes).

### T-061 [feature] Multi-site resolver: shorter memory for unknown hosts

- Source: security and performance audit of 2026-11-11.
- What and why: `resolveHost` results, including `null`, are remembered for the full `ttl`, so a host added at runtime
  starts resolving only after that.
- Evidence: `packages/web/src/sites/site-selector.ts:29`, `:107`.
- Acceptance: optional `resolveCache.negativeTtl`; specs; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web site-selector.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-060 [feature] Trace dashboard: conditional poll

- Source: security and performance audit of 2026-11-11.
- What and why: the dashboard polls `GET api/traces` and receives the full summary list each time.
- Evidence: `packages/ai-panoptic/src/dashboard/serve.ts:116-119`.
- Acceptance: `ETag` on the list and 304 on `If-None-Match`; the UI sends it; specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai-panoptic serve.spec.ts and ui.html.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-059 [chore] Core request-path leftovers

- Source: security and performance audit of 2026-11-11.
- What and why: (1) the refusal route is found by a scan per refusal; (2) middleware names are coloured before the
  logger decides whether the line is kept; (3) the rate limiter keeps one bucket set per limiter id in a module map that
  is never pruned (grows when middleware is built per request or across hot reloads).
- Evidence: `packages/core/src/router/router.ts:1492`; `packages/core/src/http/request.ts:1378`, `:1407`;
  `packages/core/src/http/middleware/rate-limit.middleware.ts:80`, `:192-196`.
- Acceptance: cached refusal route; lazy message building; limiter state held by the middleware closure (spec counter
  via a weak reference); specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core log-gating and rate-limit WeakRef specs; typecheck, lint and the full release gate green (verify and review passes).

### T-058 [chore] Workspace search: shorter synchronous slices

- Source: security and performance audit of 2026-11-11.
- What and why: one 2,000-character line against a pattern near the 4,000-state cap costs about half a second before
  the per-line budget check; a long wildcard glob over a directory of long names is seconds of synchronous work.
- Evidence: `packages/ai-workspace/src/ops.ts:117-120`, `:1162`; `packages/ai-workspace/src/policy/jail.ts:85`.
- Acceptance: a lower state cap or a step check inside a line; glob matching yields between entries; specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai-workspace ops.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-057 [feature] Scope and namespace filtering inside the vector store

- Source: security and performance audit of 2026-11-11.
- What and why: memory tiers, the semantic cache and RAG now widen similarity queries until enough in-scope hits pass
  (up to five queries on a crowded store). Filtering in the store needs a cache-driver capability that does not go
  through the per-write tag index and supports AND with caller tags.
- Evidence: `packages/ai/src/utils/similar-within.ts`; `packages/cache/src/tagged-cache.ts:79`;
  `packages/cache/src/drivers/pg-cache-driver.ts:197-225` (tag index as one JSON row rewritten per tagged write).
- Acceptance: drivers accept a scope/namespace filter on `similar()`; one query per recall; specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cache similar.spec.ts, ai similar-within.spec.ts, memory.spec.ts and cache-vector-store.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-056 [feature] `ai.session`: avoid the second full-record write per turn

- Source: security and performance audit of 2026-11-11.
- What and why: each turn saves the whole session record once to mark it pending and again to settle it.
- Evidence: `packages/ai/src/session/conversation-session.ts:183-202`.
- Acceptance: a store-level pending marker (snapshot store contract addition) so a turn writes the record once;
  crash recovery specs unchanged.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai conversation-session.spec.ts and the memory, PostgreSQL and SQLite snapshot store specs; typecheck, lint and the full release gate green (verify and review passes).

### T-055 [feature] Queue local drivers: indexes for large retention

- Source: security and performance audit of 2026-11-11.
- What and why: SQLite pruning sorts a state's rows by `json_extract(body, '$.finishedAt')` without an index; the
  memory store's polling is copy-free but still compares every kept job.
- Evidence: `packages/queue/src/drivers/sqlite-store.ts:143-144`; `packages/queue/src/drivers/memory-store.ts:56`.
- Acceptance: an expression index on `finishedAt`; a per-queue ready index in the memory store; specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: queue tests/local-store-index.spec.ts (memory store); typecheck, lint and the full release gate green (verify and review passes).

### T-054 [feature] Auth: bulk family work on "sign out everywhere"

- Source: security and performance audit of 2026-11-11.
- What and why: `revokeAllTokens` now ensures each family once, but still runs one transaction per family for ensure
  and revoke.
- Evidence: `packages/auth/src/services/auth.service.ts:971-990`.
- Acceptance: one upsert for missing families and one bulk update for revocation; events unchanged; specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: auth auth.service.spec.ts, auth-token-family.model.spec.ts, refresh-token.model.spec.ts, and the live MongoDB and PostgreSQL hardening suites (18 pass); typecheck, lint and the full release gate green (verify and review passes).

### T-053 [feature] 103 Early Hints for the hydration entry and stylesheets

- Source: comparison with common practice, 2026-11-11.
- What and why: `modulepreload` and stylesheet links reach the browser only with the shell, after loaders ran.
- Evidence: `packages/web/src/components/head.ts:72-79`.
- Acceptance: opt-in `web.earlyHints` sends `Link` preloads with a 103 before loaders run; specs; docs on proxy support.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web early-hints.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-052 [feature] Page cache and sitemap: store compressed, answer 304, serialise once

- Source: security and performance audit of 2026-11-11.
- What and why: page-cache HITs are compressed again on every response; HITs carry no `ETag`, so revalidation always
  sends the body; the JSON variant of a stored entry checks and serialises the payload twice; sitemaps are not gzipped
  unless configured.
- Evidence: `packages/web/src/server/page-route-handler/store-page-cache-after-render.ts:114`, `:231`;
  `packages/web/src/server/page-route-handler/serve-page-cache-hit.ts`; `packages/web/src/sitemap/resolve-sitemap-config.ts:215`.
- Acceptance: entries stored with their encoded bodies (per accepted encoding) and a body hash `ETag` with 304 on
  `If-None-Match`; the JSON variant uses `serializeHydrationPayload`; sitemap gzip default reviewed; specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web page-cache-revalidation.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-051 [feature] Drop the remaining duplicated document slots from the inline payload

- Source: security and performance audit of 2026-11-11.
- What and why: the inline payload repeats stylesheet/preload URLs, font preloads, alternates, entry URL and site key
  that the document head already carries (the nonce must stay).
- Evidence: `packages/web/src/components/scripts.ts:26`; `packages/web/src/client/hydrate-page.tsx`.
- Acceptance: the client rebuilds those slots from the DOM before hydrating; parity specs; smaller payload measured.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web read-document-slots.spec.ts and scripts.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-050 [feature] Load error and forbidden pages lazily on the client

- Source: security and performance audit of 2026-11-11.
- What and why: the generated client registry imports the error and forbidden pages eagerly, so every route's bundle
  carries them.
- Evidence: `packages/web/src/build/generate-client-registry.ts:192-200`.
- Acceptance: lazy chunks; hydration awaits them only when the payload carries `errorPage`; a Suspense-wrapped lazy
  error page in the client boundary; browser hydration specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web generate-client-registry-forbidden.spec.ts, build-hydrated-tree-lazy-error-pages.spec.ts and manifest.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-049 [feature] Memoise translation delivery per route and locale

- Source: security and performance audit of 2026-11-11.
- What and why: pruned translations are rebuilt per request. Memoising needs a registry revision, because the
  localization registry is written in place by `extend()`/`groupedTranslations()` and pages register on first request.
- Evidence: `packages/web/src/translations/delivery.ts:240-264`; `packages/web/src/server/global-translations.ts:107`,
  `:154`; `packages/core/src/localization/register-locale-dictionary.ts:72`.
- Acceptance: core wraps the registration functions and bumps a revision; web memoises `deliver(route, locale)` per
  revision; specs show a registration invalidates the memo.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core translations-revision.spec.ts and web global-translations.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-048 [feature] Data requests skip the server render

- Source: security and performance audit of 2026-11-11.
- What and why: a client navigation (data request) still renders the page on the server only to decide the error page
  and status, then discards the stream. Skipping it moves render-time error reporting to the client boundary.
- Evidence: `packages/web/src/server/render-page.ts:1674` (`attempt.discard()`).
- Acceptance: data requests return the payload without rendering; the client boundary reports render errors; status
  rules documented; specs.
- Owner decision (2026-11-16): accepted; render-time errors of data requests are reported by the client.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web render-page-single-pass.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-046 [feature] Validation: stop re-walking nested output at every level

- Source: security and performance audit of 2026-11-11.
- What and why: the output of an object nested `d` levels is cleaned of `undefined` values by every ancestor. Walking
  once needs a choice: may nested transformers see uncleaned JavaScript `undefined` values, or may the framework
  assume its outputs are not mutated in place by user callbacks?
- Evidence: `packages/seal/src/validators/object-validator.ts:575`, `:724-739`.
- Acceptance: one walk per validation with the chosen rule pinned by specs; output unchanged for JSON input.
- Owner decision (2026-11-16): the entry's recommended rule.
- Shipped: 5.54.0 (2026-11-16).
- Verified: seal tests/unit/validators/nested-output-cleaning.test.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-045 [feature] Sync fan-out: per-document order, per-listener retry, skip when nobody listens

- Source: security and performance audit of 2026-11-11.
- What and why: embedded-copy sync jobs now run one at a time after commit. A retry re-runs every listener of the
  event (including app listeners), and a job is queued even when no listener exists.
- Evidence: `packages/cascade/src/sync/model-events.ts:115-133`.
- Acceptance: configurable concurrency keyed by source document (order kept per document), retry per listener, no job
  for an event without listeners; specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade sync/sync-fanout.test.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-044 [feature] MongoDB upserts generate an id only when they insert

- Source: security and performance audit of 2026-11-11.
- What and why: every upsert reserves an id before the write, so updates burn ids (and a round trip without
  `idReservationBlockSize`).
- Evidence: `packages/cascade/src/model/methods/query-methods.ts:237` (`withAutoGeneratedUpsertId`), `:426`, `:517`.
- Acceptance: the id is written by a second write keyed on `_id` only when the upsert inserted; specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade query-methods.spec.ts and the live MongoDB atomic-update suite; typecheck, lint and the full release gate green (verify and review passes).

### T-043 [feature] Scoped atomic writes in one statement

- Source: security and performance audit of 2026-11-11.
- What and why: atomic writes on a model with global scopes first fetch the visible ids, then write to them: two round
  trips per write.
- Evidence: `packages/cascade/src/model/methods/query-methods.ts:347-400`.
- Acceptance: a builder-level `atomic()` that composes the scopes into the write filter; one driver call; specs on
  both drivers.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade query-methods.spec.ts and postgres-prepared-atomic.spec.ts, plus a live PostgreSQL run; typecheck, lint and the full release gate green (verify and review passes).

### T-041 [feature] PostgreSQL: default statement timeout and named prepared statements

- Source: comparison with common practice, 2026-11-11.
- What and why: no default `statement_timeout`, so one runaway query holds a pool connection indefinitely; queries are
  unnamed, so PostgreSQL plans each hot query again.
- Evidence: `packages/cascade/src/drivers/postgres/postgres-driver.ts:162-171`.
- Acceptance: the scaffold sets a statement timeout (for example 30 s) in the PostgreSQL config; optional
  `query.prepare(name)` passes a statement name; specs; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade drivers/postgres/postgres-prepared-atomic.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-040 [feature] Compile declared response schemas into the response serializer

- Source: comparison with common practice, 2026-11-11.
- What and why: route `responseSchema` only feeds OpenAPI; responses go through plain `JSON.stringify`. Compiling it
  into Fastify's response serializer is faster and drops undeclared fields (a guard against leaking columns).
- Evidence: `packages/core/src/router/types.ts:179`; `packages/core/src/openapi/build-openapi-document.ts:141`.
- Acceptance: opt-in `http.compileResponseSchemas` (or per route) converts the seal output schema to JSON Schema and
  registers it for the declared statuses; specs for speed-neutral correctness and field stripping; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core router/compile-response-schemas.spec.ts and dev-body-limit.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-039 [feature] Batch relation loads issued in the same tick

- Source: comparison with common practice, 2026-11-11.
- What and why: `with()` batches, but `model.load()` loads for one model, so
  `Promise.all(posts.map((post) => post.load("author")))` runs N queries.
- Evidence: `packages/cascade/src/model/model.ts:735`.
- Acceptance: `load()` calls for the same (model class, relation) queued in one microtask run as one loader query;
  same for `Model.find(id)` → one `whereIn`; opt-out flag; specs count queries.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade model/batch-loads.spec.ts (including the context-scope and per-call error cases); typecheck, lint and the full release gate green (verify and review passes).

### T-038 [feature] Cache TTL jitter and serve-stale-on-error

- Source: comparison with common practice, 2026-11-11.
- What and why: entries written together expire together (synchronised misses across keys and instances), and
  `swr()` has no documented fall-back to the stale value when the refresh throws.
- Evidence: `packages/cache/src/drivers/base-cache-driver.ts:530` (`remember`), `:588` (`swr`).
- Acceptance: `ttlJitter` (± percent per set) and `swr({ failSafe: true })` returning the stale entry within its
  stale window when the refresh throws; specs; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cache-has-jitter-failsafe.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-037 [feature] A cheaper cache `has()`

- Source: security and performance audit of 2026-11-11.
- What and why: `has()` reads and parses the whole value on every driver, because it emits `hit`/`miss` events that
  carry the value.
- Evidence: `packages/cache/src/drivers/base-cache-driver.ts:446`.
- Acceptance: `has()` uses the drivers' `exists()` and emits an event without the value (documented change); specs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cache-has-jitter-failsafe.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-035 [feature] Constant-time repository cache invalidation

- Source: security and performance audit of 2026-11-11.
- What and why: every repository write clears its namespace with `removeNamespace`, which on Redis scans the keyspace.
  Write-heavy apps pay a scan per write.
- Evidence: `packages/core/src/repositories/adapters/cascade/cascade-adapter.ts:59`;
  `packages/cache/src/drivers/redis-cache-driver.ts:151-190`.
- Acceptance: a generation key per namespace (entries keyed under the generation, with a TTL so old generations
  cannot leak on TTL-less drivers) or a per-namespace key index; invalidation costs O(1) round trips; specs on memory
  and Redis fakes; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core repository.manager.generation-cache.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-034 [feature] Spool large multipart parts to temporary files

- Source: security and performance audit of 2026-11-11.
- What and why: multipart files are buffered in memory (bounded since 5.53.0 by a 25 MB total per request). Spooling
  parts above a threshold to disk cuts peak memory under concurrent uploads. Deleting temp files on response close
  would break `UploadedFile` instances kept for later (queued jobs), and every storage driver reads the whole buffer
  at save time.
- Evidence: `packages/core/src/http/multipart.ts:85` (`onFile: bufferFilePart`); `packages/core/src/http/uploaded-file.ts`.
- Acceptance: `http.multipart.memoryLimit` (for example 2 MB) streams larger parts to `os.tmpdir()`; `UploadedFile`
  gets a path-backed mode with lazy `buffer()` and streaming `save()` (`storage.putStream`); temp files deleted on
  response close unless `file.keep()`, plus an exit sweep; the whole public surface and its specs unchanged.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core http/multipart-spool.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-032 [chore] Document the multi-site cache risk of a CDN keyed on `Host`

- Source: security and performance audit of 2026-11-11.
- What and why: the page cache key now uses the selected site's host. A CDN that keys on `Host` but forwards a
  client's `X-Forwarded-Host` can still store site B's page under site A's URL; only the proxy/CDN configuration can
  close it.
- Evidence: `packages/web/src/server/page-route-handler/serve-page-cache-hit.ts:34`, `:54`;
  `docs/src/content/docs/v/latest/web/essentials/10-page-caching.mdx`.
- Acceptance: the page-caching and multi-site docs explain the risk and the CDN setting that closes it.
- Shipped: 5.54.0 (2026-11-16).
- Verified: docs build (935 pages); typecheck, lint and the full release gate green (verify and review passes).

### T-031 [chore] Release tooling and dependency hygiene

- Source: security and performance audit of 2026-11-11.
- What and why: (1) no gate check fails when a published package's declared range excludes the patched range of a
  known advisory; (2) the source-map stripping step before `npm pack` has its own spec but the call site in the pack
  loop has none; (3) `warlock add mail` still installs `@types/nodemailer` although the installed major ships its own
  types.
- Evidence: `tools/release/scripts/release-family.ts:33`, `:799`;
  `packages/core/src/generations/features/mail.feature.ts:9`.
- Acceptance: a release-gate check reads advisories for direct dependencies and fails on an excluded patched range; a
  spec pins the stripping call; the redundant types package is dropped with a spec update.
- Shipped: 5.54.0 (2026-11-16).
- Verified: tools/release advisory-gate.spec.ts (4 pass) and release test:scripts (370 pass); typecheck, lint and the full release gate green (verify and review passes).

### T-030 [feature] Injection detector: combining marks, look-alike letters, other separators

- Source: security and performance audit of 2026-11-11.
- What and why: phrases now match through spacing, zero-width and full-width tricks, but combining marks, look-alike
  letters from other scripts and separators other than whitespace, `_`, `-`, `.` still hide a phrase. The detector is
  documented as a heuristic.
- Evidence: `packages/ai/src/guard/detectors/injection.ts:113-117` (normalised matching).
- Acceptance: normalisation strips combining marks and folds a confusables table; specs for each case; matching stays
  linear.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai injection.spec.ts (including the linear-time check); typecheck, lint and the full release gate green (verify and review passes).

### T-029 [feature] Access resolvers may skip the shared cache

- Source: security and performance audit of 2026-11-11.
- What and why: roles and permissions come from the shared cache; a change made without `flush()` (or by another
  process) stays invisible until the entry expires. For `DefaultAccessResolver` the sets are a pure function of the
  loaded user, so caching them only delays role changes.
- Evidence: `packages/access/src/services/default-resolver.ts:26`; `packages/access/src/services/engine.ts:67-82`.
- Acceptance: a resolver-level `cacheable = false` (default resolver opts out) with an upgrade note; specs; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: access engine.spec.ts and default-resolver.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-028 [feature] Bind local-disk temporary URL tokens to their disk

- Source: security and performance audit of 2026-11-11.
- What and why: temporary-URL tokens are now bound to the tenant prefix, but not to the disk. Two local disks sharing
  one `signatureKey` accept each other's tokens; the docs tell apps to use one key per disk.
- Evidence: `packages/core/src/storage/drivers/local-driver.ts:76-85`, `:404-430`.
- Acceptance: the driver learns its disk name and signs it into the token (version bump, old tokens rejected); spec
  with two disks and one key; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core local-driver-temporary-token.spec.ts (two disks, v2 refused); typecheck, lint and the full release gate green (verify and review passes).

### T-027 [feature] Stamp global-scope values into an upsert's insert

- Source: security and performance audit of 2026-11-11.
- What and why: upserts now honour global scopes when they match, but an upsert that inserts writes only the given
  data. On a tenant-scoped model a forgotten tenant column creates a row outside every tenant.
- Evidence: `packages/cascade/src/model/methods/write-methods.ts:338-339`;
  `packages/cascade/src/model/methods/query-methods.ts:383-400` (`scopeUpsertFilter`).
- Acceptance: a structured scope declaration (for example `addGlobalScope(name, cb, { stamp: { tenantId } })`) whose
  values are written into inserts made by `create()` and `upsert()`; specs; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade model/scope-stamp.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-026 [feature] Rehash passwords on login and offer a second hashing algorithm

- Source: comparison with common practice, 2026-11-11.
- What and why: raising `encryption.password.salt` (bcrypt rounds) only affects new hashes; existing users keep the
  old cost forever. bcrypt also truncates at 72 bytes (now warned) and runs on the main thread in the pure-JS build.
- Evidence: `packages/core/src/encryption/password.ts:111-132`, `:154`, `:185`;
  `packages/auth/src/services/auth.service.ts:779-802` (`attemptLogin`).
- Acceptance: `needsRehash(hash)` in core; `attemptLogin` rehashes and saves after a successful check when the cost
  changed (option, default on); optional `encryption.password.driver: "scrypt"` on `node:crypto` (thread pool, no
  dependency) with verify of both formats; specs; docs and skill.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core password.spec.ts and auth auth.service.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-025 [feature] Password reset: remaining timing difference for known accounts

- Source: security and performance audit of 2026-11-11.
- What and why: delivery now runs after the response, but the token writes (invalidate + issue) still run inline only
  for a known account, so response time still differs slightly between known and unknown emails. The same applies to
  OTP requests.
- Evidence: `packages/auth/src/services/password-reset.ts:63-82`; `packages/auth/src/otp/otp.ts`.
- Acceptance: the lookup and writes for a known account run off the response path (or both branches do equal work);
  spec that holds the lookup pending and shows the call resolving; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: auth password-reset and OTP specs (background delivery, awaitDelivery); typecheck, lint and the full release gate green (verify and review passes).

### T-024 [feature] Login throttle: a success resets the shared IP bucket

- Source: security and performance audit of 2026-11-11.
- What and why: a successful login clears the counter and lock of every tracked bucket, including the IP bucket. An
  attacker with their own valid account behind one IP can reset that IP's budget between guesses. The per-email
  bucket still bounds guessing on any one account.
- Evidence: `packages/auth/src/middleware/login-throttle.middleware.ts:401-413`.
- Acceptance: a success clears only the buckets keyed by the signed-in identity (email, email+IP); the IP bucket
  expires on its window; spec; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: auth login-throttle.middleware.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-023 [feature] `http_request` tool sends static headers to any host when unrestricted

- Source: security and performance audit of 2026-11-11.
- What and why: with `baseUrl` the tool now keeps static headers (API keys) on the base origin. With neither
  `baseUrl` nor `allowHosts`, static `headers` still go to whatever host the model names.
- Evidence: `packages/ai-tools/src/http/http-request.ts:61-108`, `:222-232`.
- Acceptance: configuring static headers without `baseUrl`/`allowHosts` logs a construction-time warning (or throws,
  per review) and the docs say so; spec.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai-tools http-request.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-022 [bug] RAG `clear()` also deletes nested namespaces

- Source: security and performance audit of 2026-11-11.
- What and why: `kb.clear()` deletes by key prefix, so clearing `kb.acme` also deletes `kb.acme.private`. Retrieval is
  exact since 5.53.0; deletion is not. Documented as a caveat only.
- Evidence: `packages/ai/src/rag/rag.ts:199-200`.
- Acceptance: `clear()` removes only its own namespace's chunks (needs an exact-namespace delete or key enumeration in
  `@warlock.js/cache`); spec with sibling and nested namespaces; caveat removed from the docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cache list-keys.spec.ts (18 pass), ai rag.spec.ts (list and fallback paths), pg and redis driver specs; typecheck, lint and the full release gate green (verify and review passes).

### T-021 [feature] Outbound address pinning: keep app connect options, cover the skipped cases

- Source: security and performance audit of 2026-11-11.
- What and why: guarded fetches (AI tools, RAG loaders, storage `putFromUrl`) pin connections to checked addresses
  through a new dispatcher built with default connect options. An app that installed its own global dispatcher with a
  private CA or client certificate loses those options for guarded requests; with a proxy dispatcher, an injected
  `fetch`, or a runtime without Node's dispatcher, pinning is skipped and only the pre-check runs.
- Evidence: `packages/ai/src/security/outbound-policy.ts:39`, `:190`, `:250`;
  `packages/core/src/storage/utils/safe-fetch.ts:35`, `:163`, `:222`, `:362`.
- Acceptance: the pinned dispatcher inherits the installed dispatcher's connect options; a skipped pin logs one
  warning naming why; docs list the remaining limits; specs for each case.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai security/outbound-policy-dispatcher.spec.ts and core storage safe-fetch-pinning.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-020 [feature] Refuse non-string input inside the agent run

- Source: security and performance audit of 2026-11-11.
- What and why: `ai.serve` now refuses a non-string `input`, but callers that bypass it can still hand objects to
  the agent at runtime (the type says `string`, nothing checks it).
- Evidence: `packages/ai/src/agent/agent.ts:421-437` (`execute(input: string, ...)`, `stream(input: string, ...)`).
- Acceptance: a non-string input throws `InvalidRequestError` with a message naming what to pass; spec; changelog.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai agent.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-019 [feature] Guardrails for tool results (indirect prompt injection)

- Source: comparison with common practice, 2026-11-11.
- What and why: guard phases are `input`, `output` and `tool` (tool arguments). Text a tool returns (fetched pages,
  file contents) reaches the model unscanned, which is the usual path for injected instructions.
- Evidence: `packages/ai/src/guard/contracts/verdict.type.ts:8`; `packages/ai/src/guard/guard.ts`.
- Acceptance: a `toolResult` phase runs the configured detectors (for example `injection`) on tool output and can
  block, redact or wrap it as untrusted data; specs; docs and skill.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai guard.spec.ts (8 cases); typecheck, lint and the full release gate green (verify and review passes).

### T-018 [feature] Bound how long a document shell may wait

- Source: security and performance audit of 2026-11-11.
- What and why: since the single-pass render, a shell that suspends outside `<Suspense>` waits instead of failing.
  A disconnect stops it, but a connected client keeps the render alive for as long as the promise never settles.
- Evidence: `packages/web/src/server/render-page.ts:874-917`.
- Acceptance: `web.shellTimeout` (milliseconds; default generous, `0` off) aborts a shell that has not become ready
  and escalates to the error page; specs; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web render-page-single-pass.spec.ts and streaming-config.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-017 [feature] Nesting-depth cap for request input keys and JSON bodies

- Source: security and performance audit of 2026-11-11.
- What and why: array indexes in bracket/dotted keys are capped (`http.input.maxArrayIndex`), but nesting depth is not:
  `a[b][c]...` or a deeply nested JSON body builds a deep object that later walks (validation, logging, cloning)
  recurse into.
- Evidence: `packages/core/src/http/request.ts:818-830` (index cap), `:881-911` (`parseBody`).
- Acceptance: `http.input.maxDepth` (generous default, for example 32) drops or refuses deeper keys with a coded
  error; JSON bodies get the same bound; specs; docs and upgrade note.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core http/request-input-depth.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-016 [feature] Cloud storage: serve markup uploads as attachments

- Source: security and performance audit of 2026-11-11.
- What and why: uploads whose bytes are SVG/HTML/XML are now stored as `application/octet-stream`. On cloud disks
  the object is still served without `Content-Disposition: attachment` unless the caller passes it, so a bucket with a
  public URL can still be opened inline by some clients.
- Evidence: `packages/core/src/storage/drivers/cloud-driver.ts:436-450`, `:488-501`, `:566-568` (puts take
  `contentDisposition` only from options); `packages/core/src/http/uploaded-file.ts:887-904`.
- Acceptance: a markup upload stored on a cloud disk gets `ContentDisposition: attachment` by default (caller can
  override); spec with a mocked S3 client; docs and changelog.
- Shipped: 5.54.0 (2026-11-16).
- Verified: core cloud-driver.content-disposition.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-015 [chore] Template: the `trustProxy` comment still recommends `true`

- Source: security and performance audit of 2026-11-11.
- What and why: since 5.53.0, `trustProxy: true` no longer reads `X-Real-IP`, and a client can spoof the forwarded
  address behind an appending edge. The generated `http.ts` still tells users to "set this to `true`" behind a
  proxy.
- Evidence: `packages/create-warlock/templates/warlock/src/config/http.ts:48-54`.
- Acceptance: the comment recommends a list of the proxy's IPs/CIDRs and names `http.realIpHeader`; template format
  and typecheck specs pass.
- Shipped: 5.54.0 (2026-11-16).
- Verified: create-warlock specs/template-security-defaults.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-013 [feature] Coding-CLI adapters declare the extra variables they need

- Source: security and performance audit of 2026-11-11.
- What and why: `inheritEnv: "curated"` passes a minimal system set plus `apiKeyEnv`. Adapters that also need base-URL
  variables or several provider keys (for example a CLI that talks to more than one provider) then fail unless the
  app lists them. An adapter-declared `passEnv` list makes the curated mode work out of the box (prerequisite for
  T-007).
- Evidence: `packages/ai-cli/src/session/environment.ts:41-75`; adapter definitions declare only `apiKeyEnv`
  (`packages/ai-cli/src/adapters/codex.ts:52`, `copilot.ts:55`, `cursor.ts:52`).
- Acceptance: every built-in adapter declares its variables; `"curated"` passes them; spec per adapter shape; docs.
- Shipped: 5.54.0 (2026-11-16).
- Verified: ai-cli cli-agent.spec.ts (passEnv under curated) and adapters.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-012 [feature] Page-level `uploads` option for web page actions

- Source: security and performance audit of 2026-11-11.
- What and why: `http.multipart.routes: "declared"` parses multipart bodies only on routes marked `uploads: true`.
  Page action POST routes are registered with `{ isPage: true }` only and nothing in `@warlock.js/web` reads
  `uploads`, so a web app that switches to `"declared"` gets 415 on every page action that takes a file. The
  template therefore sets `routes: "all"`. This is the prerequisite for flipping the default (T-009 item 3).
- Evidence: `packages/web/src/server/install-page-routes.ts:1021`,
  `packages/web/src/server/install-page-routes-from-manifest.ts:788`; `packages/core/src/router/types.ts:338` (`uploads`
  route option); `packages/core/src/http/multipart.ts:42-66`.
- Acceptance: a page module (or its action) can declare uploads, which reaches the POST route's `uploads` option in
  dev and production; a spec posts a file to such an action under `"declared"` (200) and to an undeclared one (415);
  docs, skill, changelog; the template can then move to `"declared"`.
- Shipped: 5.54.0 (2026-11-16).
- Verified: web page-action-uploads-declared.spec.ts (real socket), read-module-config.spec.ts, normalize-page-module.spec.ts, site-dispatch.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-011 [decision] Model-level protected columns against mass assignment

- Source: comparison with common practice, 2026-11-11.
- What and why: `model.merge(request.all())` writes any declared column, including `role` or `isAdmin`. Validated
  input (`request.validated()`) is the documented path, but nothing stops the shortcut.
- Evidence: `packages/cascade/src/model/model.ts:1172-1174` (`merge`); the template's `role` column
  (`packages/create-warlock/templates/warlock/src/app/users/models/user/user.model.ts:32`).
- Options: (a) `static guarded = ["role", ...]` honoured by `merge()`/`create()` with an explicit `forceMerge()`;
  (b) `static fillable` allowlist; (c) a development warning only when `merge()` receives the request's raw input.
- Recommendation: (a) plus (c): a denylist keeps existing models working; the warning catches the pattern early.
- Acceptance: guarded columns are skipped (or refused, per decision) by `merge()`/`create()`, written by the
  explicit method; specs; docs, skill and changelog; the template guards `role`.
- Owner decision (2026-11-16): options (a) and (c): skip, not throw; denylist; a development warning; `markRawInput()` for raw objects.
- Shipped: 5.54.0 (2026-11-16).
- Verified: cascade model/guarded-columns.spec.ts; core http request-raw-input.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-010 [decision] Encryption-key and JWT-secret rotation

- Source: comparison with common practice, 2026-11-11.
- What and why: `encryption.key` and the JWT secrets are single values. Rotating a leaked key today makes every
  stored ciphertext unreadable and signs every user out at once, so in practice keys are not rotated.
- Evidence: `packages/core/src/encryption/encrypt.ts:21-30` (one key), `:115` (`decrypt`);
  `packages/auth/src/services/jwt.ts:6-13` (one access secret, refresh falls back to it).
- Options: (a) `encryption.previousKeys: string[]` tried on decrypt only, and `auth.accessToken.previousSecrets` /
  `auth.refreshToken.previousSecrets` tried on verify only; (b) a key id embedded in ciphertexts/tokens (`kid`) with
  a keyring; (c) leave as is and document a manual re-encrypt.
- Recommendation: (a): small, additive, no format change; add (b) later only if apps need more than one rotation in
  flight.
- Acceptance: after rotation, old ciphertexts and tokens still open, new ones use the new key; a spec per path;
  docs and a rotation recipe; `warlock doctor` notes previous keys left configured for long.
- Owner decision (2026-11-16): option (a).
- Shipped: 5.54.0 (2026-11-16).
- Verified: core encrypt.spec.ts; auth jwt-previous-secrets.spec.ts and auth-config.spec.ts; typecheck, lint and the full release gate green (verify and review passes).

### T-008 [decision] Release workflow: provenance, unprivileged gate job, write token out of the test step

- Source: security and performance audit of 2026-11-11.
- What and why: one `release` job holds `contents: write` and runs the whole gate (tests, builds, installs from a
  local registry) with that token in the step's git config, then publishes with `NPM_TOKEN`. Code executed by the
  tests can read the write token. Actions are now pinned by commit SHA; the rest changes how releases are authorised.
- Evidence: `.github/workflows/release.yml:38-45` (job and permissions), `:177-187` (gate step with
  `GIT_CONFIG_*` carrying `github.token`), `:213-219` (publish step); `tools/release/scripts/release-family.ts` (gate
  branch check runs `git ls-remote --symref origin HEAD`).
- Options: (a) split into a read-only gate job and a publish job that downloads the gate's tarballs and needs
  `contents: write` + `id-token: write`; (b) keep one job but have `release-family.ts` drop `GIT_CONFIG_*` from the
  environment of test children; (c) add npm trusted publishing / `--provenance` (needs `id-token: write` and an npm
  trusted-publisher entry per package).
- Recommendation: (a) + (c): the gate runs with `contents: read`, the publish job never runs app code, and every
  tarball carries provenance. (b) is a stop-gap if (a) is deferred.
- Acceptance: no step that runs tests or package scripts has a write-scoped token; published packages show
  provenance on npm; one dry-run release succeeds end to end.
- Owner decision (2026-11-16): the owner asked for every open task to be completed in 5.54.0; (a) + (c) shipped.
- Shipped: 5.54.0 (2026-11-16).
- Verified: release-family.spec.ts (97 pass) and the new provenance and gate-job checks; the 5.54.0 release ran on the new jobs (gate run 43885559928, publish run 43897306289): the tarball handoff worked and every package carries an SLSA provenance attestation on npm.

### T-099 [chore] Upgrade notes miss the route-hook typing change

- Source: application upgrade report of 2026-11-12.
- What and why: since the fastify floor moved in 5.53, installs resolve fastify 5.12.8, which types route hooks with
  `this: FastifyInstance`. A spec that calls a `RouteOptions["serverOptions"]` hook directly fails with TS2740, and
  nothing in the upgrade notes said so. The route options page and the integration-test pitfalls now explain the fix
  (`hook.call(fastify, request, reply)`), and the 5.53.1 changelog, release summary and release entry carry it as an
  upgrade note.
- Evidence: `node_modules/fastify/types/hooks.d.ts:40` (the `this` typing);
  `docs/src/content/docs/v/latest/core/the-basics/routing-deep.md`;
  `docs/src/content/docs/v/latest/core/testing/integration-tests.md`; `packages/core/CHANGELOG.md` (5.53.1).
- Acceptance: the note is in the docs pages and the 5.53.1 upgrade notes.
- Shipped: 5.53.1 (tag `v5.53.1`).
- Verified: the typing was read in the installed fastify types; documentation only, covered by the docs build and the
  public-text gate of the release.

### T-098 [bug] Route registration fails a large app at the 30-second limit

- Source: application upgrade report of 2026-11-12.
- What and why: the route-registration child had one 30-second limit for the whole step (default
  `build.routeRegistrationTimeoutMs`, or `WARLOCK_ROUTE_REGISTRATION_TIMEOUT_MS`). A large app whose modules
  were each fast still failed a build with "Route registration child timed out after 30015ms", and the message did not
  say how to raise the limit. The limit now restarts each time the child finishes a route module, so it measures
  time without progress; a single module longer than the limit still fails. The default stays 30000 ms. The error
  now names both settings with an example (`routeRegistrationTimeoutMs: 120000`,
  `WARLOCK_ROUTE_REGISTRATION_TIMEOUT_MS=120000`). A value an app set now means the longest time one module may take.
- Evidence: `packages/core/src/production/registration-child-runner.ts:108-124` (timer and message), `:153-156`
  (restart on progress); `packages/core/src/production/resolve-build-config.ts:121` (the variable);
  `packages/core/src/warlock-config/default-configurations.ts:7`; `packages/core/src/warlock-config/types.ts`
  (setting documentation); `docs/src/content/docs/v/latest/core/architecture-concepts/warlock-config.md`;
  `packages/core/skills/run-app/SKILL.md`.
- Acceptance: a child that keeps finishing modules is not cut off at the limit; a single module longer than the limit
  still fails; the message names the setting and the variable.
- Shipped: 5.53.1 (tag `v5.53.1`).
- Verified: new specs in `packages/core/src/production/registration-child-runner.spec.ts` (message text, restart across
  modules, one long module still times out) and `route-registration-snapshot.spec.ts` pass; the core typecheck is
  clean; workspace typecheck, unit tests, lint, format and gates ran on the release tree. Time spent before the first
  progress message (child start, file scan) still counts against one window. Not confirmed on the reporting app: if
  one module alone takes longer than the limit, the setting still needs raising, and the message now says how.

### T-097 [bug] Shell assignment refusals reuse the `"nested"` ask reason

- Source: application upgrade report of 2026-11-12.
- What and why: a command that sets a variable which steers which program runs (`NODE_OPTIONS=`, `PATH=`, `PAGER=`,
  `GIT_*_COMMAND`, `*_ASKPASS`, `LD_*`, also through `env`, `export`, `read`, `printf -v`, `getopts`) reached
  `shell.onAsk` with `reason: "nested"`, the reason `bash -c` uses, so an approval handler could not tell the model
  which rule it hit. It now arrives as `reason: "assignment"` with the variable name in the new optional `variable`
  field, and the text the model reads names the variable. A PowerShell `$env:NAME = value` was already refused as
  `"unsupported-syntax"` (asked as `"unparsed"` with `onAsk`); it is not parsed as an assignment, there is no
  PowerShell assignment grammar to attach a check to, and the docs now describe that behaviour.
- Evidence: `packages/ai-workspace/src/contracts/shell-approval.type.ts:38,53`;
  `packages/ai-workspace/src/policy/shell-check.ts:576`; `packages/ai-workspace/src/ops.ts:126`;
  `docs/src/content/docs/v/latest/ai/tools/use-workspace.md`; `packages/ai-workspace/skills/use-a-workspace/SKILL.md`.
- Acceptance: every assignment form asks with `"assignment"` and its variable; real runner asks stay `"nested"`
  without `variable`; the refusal text names the variable.
- Shipped: 5.53.1 (tag `v5.53.1`).
- Verified: `shell-check.spec.ts` and `shell-rules.spec.ts` (end to end through `onAsk`) pass, and the package
  typecheck passes; the PowerShell behaviour is pinned by a new spec; workspace typecheck, unit tests, lint, format
  and gates ran on the release tree. Behaviour change for apps: a handler that matches `"nested"` exactly no longer
  sees these asks (listed under Upgrading in the changelog).

### T-096 [bug] Published source maps point at files an installed app does not have

- Source: application upgrade report of 2026-11-12.
- What and why: 5.53.0 removed `sourcesContent` from the published source maps to shrink tarballs, but their
  `sources` still name files in the framework's own repository. The dev server's bundler looked each one up on disk
  and logged "Sourcemap for … points to a source file outside its package" (225 warnings per start in the report),
  burying real warnings. The tarballs ship no source files, so there is no content-free form that avoids the lookup
  and keeps stack traces readable. The release step now keeps `sourcesContent` (the 5.52 map shape, which did not
  warn) and checks every code map before packing: a map whose sources have no embedded content and do not resolve
  inside the package refuses to pack, naming the package and the first maps. Tarballs are back to their 5.52 size
  (`@warlock.js/core` about 3.5 MB instead of 2.4 MB).
- Evidence: `tools/release/scripts/strip-source-map-sources.ts:27` (`assertSourceMapsSelfContained`);
  `tools/release/scripts/release-family.ts:33,800`;
  `tools/release/scripts/__tests__/strip-source-map-sources.spec.ts`.
- Acceptance: published maps carry `sourcesContent`; a build that would publish maps without it stops at the
  release step.
- Shipped: 5.53.1 (tag `v5.53.1`).
- Verified: the check's spec (9 cases) passes. Run read-only against the published tarballs, it passes all 31 packages
  of 5.52.0 (for example core 711 maps, web 324) and refuses the 5.53.0 tarballs of web (327 maps) and core (731).
  Not run in an app: that `warlock dev` shows no source-map warnings with the 5.53.1 tarballs is inferred from 5.52.0
  having the same map shape and from the bundler's lookup rule. The check tests existence in the build directory and
  does not check that `files` in `package.json` would leave a package-internal source out of the tarball. The file
  keeps its old name; renaming it is a cosmetic follow-up.

### T-095 [bug] A Windows script that awaits a supervisor call exits with code 13

- Source: application upgrade report of 2026-11-12.
- What and why: on Windows, `await supervisor(...).recover()` at the top level of a script with nothing else keeping
  Node running exited with code 13 ("unsettled top-level await") about 20 ms in. Every supervisor call first asks the
  PowerShell process-query helper who owns a pid. The helper, its pipes and the timer guarding its answer were all
  unreferenced, so nothing held Node open while PowerShell started (about a second). The answer timer now stays
  referenced while a caller waits (cleared on reply, retry, failure and close, and bounded by
  `observationTimeoutMs`); an idle helper still never keeps the host alive. `recover()` with no registry file yet
  resolves with an empty recovery on every platform. `spawn()` and `list()` had the same exposure; in an app, the
  server kept Node alive, so only a bare script showed it. A pending query can now delay a natural exit by up to
  `observationTimeoutMs`.
- Evidence: `packages/process/src/windows-helper.ts:185-199` (`send()`), `:56-63` (unreferenced child and pipes);
  `packages/process/src/supervisor.ts:164-197`; `packages/process/src/registry.ts:81-123`;
  `packages/process/tests/host-exit.test.ts`; `docs/src/content/docs/v/latest/process/index.mdx`.
- Acceptance: a top-level `await processes.recover()` settles on Windows with an empty recovery when the registry
  file does not exist.
- Shipped: 5.53.1 (tag `v5.53.1`).
- Verified: not run on Windows locally (no Windows machine). The report's repro settles on Linux because the helper is
  Windows-only. The mechanism was reproduced on Linux by driving the real `WindowsProcessHelper` with a stand-in helper
  that answers after 300 ms: before the fix the script exited 13 after 33 ms ("Detected unsettled top-level await"),
  after it the script exited 0 after 336 ms with the rows. `host-exit.test.ts` (3 cases; two fail before the fix on
  Linux and pass after), `windows-helper.test.ts`, `windows-supervisor.test.ts` and `observation.test.ts` pass, and the
  package typecheck is clean (it covers `src` only). The third case runs the real PowerShell path on the Windows CI
  job (`windows.yml`, matrix entry `process`), which is the first real Windows run of the fix.

### T-094 [bug] The global rate-limit key answers 500 for a client that disconnected

- Source: application upgrade report of 2026-11-12.
- What and why: the global `http.rateLimit` key (new in 5.53.0) called `normalizeIP(request.ip)`. When the client's
  socket is already gone, `request.ip` is `undefined` and the call throws `TypeError: Cannot read properties of
  undefined (reading 'toLowerCase')`, so the request answered 500 and recorded an error (about 13 times in one dev
  session on a long-lived stream route the browser reopens and drops). The key now falls back to the socket's remote
  address, then to the shared `unknown` bucket that `middleware.rateLimit()` uses, and only passes a string to
  `normalizeIP`. `request.detectIp()` returns an empty string in that case instead of `undefined`; `ipFilter` already
  refused a falsy address and the idempotency scope already used `"unknown"`.
- Evidence: `packages/core/src/http/build-rate-limit-options.ts:13,25-38`; `packages/core/src/http/trusted-proxy.ts:89-111`;
  `packages/core/src/http/trusted-proxy.spec.ts`; `packages/core/src/http/build-rate-limit-options.spec.ts`.
- Acceptance: a request without a client address is counted in the `unknown` bucket and answers normally.
- Shipped: 5.53.1 (tag `v5.53.1`).
- Verified: the plugin's throw on an undefined address was confirmed by running the installed rate-limit plugin.
  `build-rate-limit-options.spec.ts` (the real plugin with `ip` set to undefined answers 200, 200, 429; direct cases for
  the socket fallback and `unknown`) and the new `trusted-proxy.spec.ts` pass; the core typecheck is clean. The new
  specs were not run against the pre-fix code.

### T-093 [bug] HTTP request handling hardening

- Source: security and performance audit of 2026-11-11.
- What and why: request parsing let one anonymous request hold memory or the event loop, and trusted spoofable
  headers. Multipart bodies now have a 25 MB total cap (`http.multipart.maxTotalSize`, checked against
  `Content-Length` and while files stream) and `http.multipart.routes` / route `uploads` to parse uploads only where
  declared. Urlencoded bodies are decoded in one pass with `http.urlencoded.maxFields` (1000); array indexes above
  `http.input.maxArrayIndex` are dropped. `X-Real-IP` is no longer trusted under `trustProxy: true`
  (`http.realIpHeader` opts in). Uploads are sniffed by their bytes: SVG through `image()` is opt-in and markup is
  stored as `application/octet-stream`. Also: `http.requestTimeout` (300 s), `http.allowedHosts`,
  `request.signedCookie()`, readiness single-flight with a check timeout and a status-only production `/ready`,
  `ipFilter` patterns validated at boot, idempotency keys that include params and query, refusal of a duplicate
  in-flight request id, no page caching for unknown locales, and one-round-trip rate-limit counters.
- Evidence: `packages/core/src/http/multipart.ts`, `parse-urlencoded-body.ts`, `trusted-proxy.ts`,
  `uploads/sniff-upload-type.ts`, `allowed-hosts.ts`, `health.ts`, `request.ts`.
- Acceptance: each limit refuses with a coded error that names its setting; upgrade notes list every new refusal.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck (first-pass failures were
  fixed during review and re-run); independent review of the area, which also made the docs tell apps with a raised
  `fileUploadLimit` to raise `maxTotalSize`.

### T-092 [bug] Responses, errors and request logging

- Source: security and performance audit of 2026-11-11.
- What and why: 5xx responses could carry raw error messages and file paths, and every request paid for log entries
  no channel kept. A root error handler now answers opaque 5xx bodies, `sendFile`/`downloadFile` no longer expose
  paths, and a refused filter value answers 400. `http.compression` (gzip/brotli on `node:zlib`, off by default, on in
  new apps) also compresses streamed pages progressively; `sendFile` answers `Range` requests. `Response.parse` is a
  copy-on-write walk; request log entries and snapshots are built only when a channel keeps the level; header, CSP,
  CSRF-origin, route-handler, middleware-list and route-name lookups are cached; proxy and parser modules load lazily;
  `request.on()` warns once as deprecated.
- Evidence: `packages/core/src/http/server-error-handler.ts`, `compression.ts`, `file-range.ts`, `response.ts`,
  `error-mapper.ts`, `packages/core/src/router/router.ts`.
- Acceptance: identical response bodies for existing handlers; compression and Range covered by specs with real
  servers.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  area, which fixed a regression where a logger mock without `isEnabled` turned every request into a 500, added the
  400 mapping for refused filters, and documented when not to compress.

### T-091 [bug] Repositories, storage and encryption

- Source: security and performance audit of 2026-11-11.
- What and why: a client could disable pagination, bypass or flood the list cache, reach private hosts through a DNS
  answer that changed after the check, and replay temporary URLs across tenants. A client `paginate=false` is now
  capped at `maxPerPage` unless the repository sets `allowClientUnpaginated`; client `purgeCache`/`cacheKey` are
  ignored and list cache keys are narrowed. Remote fetches for storage connect only to checked addresses. Local
  temporary-URL tokens are versioned, strictly parsed and bound to the tenant prefix. `decrypt()` requires a 16-byte
  IV and tag; the environment report masks URL credentials; downloads keep only allowed extensions; stored MIME types
  follow the file extension. Passwords over 72 bytes warn (`rejectLongPasswords` refuses); native `bcrypt` is used when
  installed. The database cache driver's namespace removal and `flush()` work again; `bulkDelete` has a size limit and
  bounded concurrency; MongoDB keeps query events for the request log.
- Evidence: `packages/core/src/repositories/repository.manager.ts`, `packages/core/src/storage/utils/safe-fetch.ts`,
  `packages/core/src/storage/drivers/local-driver.ts`, `packages/core/src/encryption/encrypt.ts`,
  `packages/core/src/encryption/password.ts`, `packages/core/src/cache/database-cache-driver.ts`,
  `packages/core/src/connectors/database-query-events.ts`.
- Acceptance: server code outside a request keeps every option as before; upgrade notes cover the token and MIME
  changes.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  area, which made a server value that differs from the client's win, read the opt-in lazily, and fixed expired-row
  removal under a global prefix.

### T-090 [bug] ORM queries

- Source: security and performance audit of 2026-11-11.
- What and why: some query helpers put client text into SQL, MongoDB dropped filters it could not translate, and
  wildcard patterns could run unbounded regexes. MongoDB LIKE patterns are now capped (`driverOptions.like`); every
  operation is translated or throws, writes on grouped pipelines are refused, `$` field names and operator-shaped
  values are refused. PostgreSQL binds `has()` counts, whitelists operators, aggregates and casts, and resolves JSON
  paths at parse time against the query's tables and aliases (inside condition groups too). Pagination is capped by
  `maxLimit` (1000); bad counts throw `UnsafeFilterError`. The MongoDB query log carries no values and query events are
  off in production unless `queryEvents` is set. Performance: count pipelines drop sorts and unread lookups,
  `chunk()` pages by key, column-name conversion is memoised, `insertMany` splits at the parameter limit, TTL purges
  run in batches.
- Evidence: `packages/cascade/src/utils/like-pattern-limits.ts`, `drivers/mongodb/mongodb-filter-guards.ts`,
  `drivers/postgres/sql-comparison-operator.ts`, `query-builder/json-path-operand.ts`,
  `query-builder/pagination-limits.ts`, `query-builder/keyset-chunk.ts`.
- Acceptance: no filter is silently dropped on MongoDB; client-shaped refusals are `UnsafeFilterError` (400).
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  area, which kept `table.column` paths working in JSON helpers, closed the same injection inside `where()` callbacks,
  and warns once when something listens to MongoDB query events that are off.

### T-089 [bug] ORM models

- Source: security and performance audit of 2026-11-11.
- What and why: prototype keys could reach the dirty tracker, nested MongoDB updates skipped validation, `strictMode`
  never applied, and upserts and restores ignored global scopes. `__proto__`/`constructor`/`prototype` path segments
  now throw; nested updates validate through their root field; `strictMode` `"strip"`/`"allow"` take effect; upsert,
  restore and restore-all honour global scopes. Performance: the dirty tracker copies on write and diffs lazily,
  scope-free writes skip the id pre-fetch, sibling eager loads run together outside transactions, sync fan-out runs in
  commit order with retries, validators are reused per model class, unique/exists rules use `exists()`, and
  `idReservationBlockSize` reserves ids in blocks (opt-in).
- Evidence: `packages/cascade/src/utils/safe-path.ts`, `writer/database-writer.ts`, `database-dirty-tracker.ts`,
  `restorer/database-restorer.ts`, `relations/relation-loader.ts`, `model/generate-model-id.ts`.
- Acceptance: dirty sets, originals and changed values identical to 5.52 (pinned before the change); upgrade notes for
  the `strictMode` and nested-validation changes.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  area, including a differential run of the old and new dirty tracker over random documents and operations, which also
  made soft-delete scope detection exact and kept nested unsets written as removals.

### T-088 [bug] Validation limits

- Source: security and performance audit of 2026-11-11.
- What and why: large or hostile input could fan out unbounded work, pollute prototypes or pass unsafe URLs. Arrays and
  records without an explicit bound now stop at 10,000 items/keys, items validate in batches of 64, and at most 100
  errors are collected (all configurable). `__proto__` keys are refused or dropped; `url()` refuses `javascript:`,
  `data:`, `vbscript:` and `file:` unless `protocols` allows them; `NaN`/`Infinity` fail number rules and numeric
  mutators convert only numeric input; output deeper than `maxDepth` (256) fails; malformed `urlDecode()` input passes
  through; container mutators run once; `g`/`y` patterns are stateless.
- Evidence: `packages/seal/src/helpers/limits.ts`, `helpers/validate-items.ts`, `rules/string/url.ts`.
- Acceptance: each limit fails with a named rule; upgrade notes list the ways back.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  area (limits, batching and mutator paths; the object output walk and the rule diffs were not read line by line).

### T-087 [bug] Cache, logger and context

- Source: security and performance audit of 2026-11-11.
- What and why: the LRU driver handed out shared objects, file-driver locks could have two winners, key parts could
  collide, cache logs leaked keys by default, log files could lose or wipe entries, and log text could carry terminal
  escapes. The LRU now returns copies; expired file entries are removed under a guard; key segments are escaped
  (`escapeCacheKeySegment`); per-operation cache logging is off by default; tag pruning samples instead of reading whole
  indexes (`exists`, `tagSample`, `removeMany`); Redis/pg reads skip an extra clone; memory drivers default to 10,000
  entries. File logs swap their buffer before writing, report failures, cap buffered entries, escape CR/LF and
  neutralise terminal escapes; a corrupt JSON log is set aside and `format: "jsonl"` appends; `ConsoleLog` gains
  `minLevel` and `Logger.isEnabled()`. Contexts share one async storage.
- Evidence: `packages/cache/src/drivers/file-cache-driver.ts`, `packages/cache/src/tagged-cache.ts`,
  `packages/cache/src/utils.ts`, `packages/logger/src/channels/file-log.ts`, `json-file-log.ts`,
  `packages/context/src/shared-storage.ts`.
- Acceptance: one winner among concurrent creators; no lost log entries under bursts; upgrade notes for the new
  defaults.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  area, which added the advice to keep rate limits and lockouts in a shared store now that the memory store is bounded.

### T-086 [bug] Auth and access

- Source: security and performance audit of 2026-11-11.
- What and why: concurrent guesses bypassed the login throttle, timing revealed which accounts exist, provider logins
  could take over unverified accounts, and tokens or their claims could be misused. Throttles count each attempt on
  arrival; unknown accounts spend one password check; reset and OTP delivery run after the response
  (`awaitDelivery`); provider linking follows `providers.linkExisting` (default `"verified"`); provider requests time
  out after 5 s; token claims must name the stored row's user; `Auth` hides `password`; credential failures log at
  debug. New opt-ins: `hashTokensAtRest`, `cookie.hostPrefix`, `accessToken.issuer`/`audience`, `emailLock: "pair"`,
  `passkeys.userVerification`. Production warns on short secrets and access tokens over 30 days. Performance:
  prepared JWT signers/verifiers, permission sets resolved once per user object for up to 1 s, revoke-all once per
  family, set-based one-time-token cleanup. `flush(user)` also clears the ambient tenant.
- Evidence: `packages/auth/src/middleware/login-throttle.middleware.ts`, `packages/auth/src/utils/token-digest.ts`,
  `packages/auth/src/providers/resolve-provider-user.ts`, `packages/auth/src/providers/provider-timeout.ts`,
  `packages/auth/src/services/jwt.ts`, `packages/access/src/services/resolution-memo.ts`.
- Acceptance: 20 concurrent logins reach the controller at most `max` times; hashed and legacy token rows behave the
  same.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  area, which fixed a race where a mistyped request locked an account its parallel correct login had just signed in
  to, and completed the upgrade notes; the Redis throttle spec and database integration suites were not run (T-014).

### T-085 [bug] Queue, scheduler and message bus

- Source: security and performance audit of 2026-11-11.
- What and why: a job payload could forge a context envelope, one-server jobs could fire on every server, a long job
  blocked the scheduler tick, and the message bus looped on invalid messages and lost consumers after reconnecting.
  Jobs now carry a versioned envelope that is never unwrapped from payload data; finished jobs are pruned by default
  (24 h / 1,000 completed, 7 d / 5,000 failed). `onOneServer()` intervals align to wall-clock boundaries; the tick
  never waits for a job (one at a time stays the default). Invalid messages are rejected instead of requeued, retry
  counts are parsed safely, request/reply uses direct reply-to, `disconnect()` is final, and channels re-bind after a
  reconnect. The memory store polls without copying.
- Evidence: `packages/queue/src/queue-context.ts`, `packages/queue/src/job-options.ts`,
  `packages/scheduler/src/scheduler.ts`, `packages/scheduler/src/job.ts`,
  `packages/herald/src/drivers/rabbitmq/rabbitmq-channel.ts`, `rabbitmq-driver.ts`.
- Acceptance: workers upgraded before dispatchers run old and new jobs (upgrade note).
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  area, which added the rolling-deploy note for the envelope; message-bus specs use fake channels, no live broker
  (T-014).

### T-084 [bug] Web page cache, multi-site and sitemaps

- Source: security and performance audit of 2026-11-11.
- What and why: cache keys could be poisoned or flooded and multi-site lookups grew without bound. The page cache now
  keys on the selected site's host, keeps nested query values distinct, never stores responses with unkeyed query
  parameters, caps stored variants per route (`pageCache.maxEntriesPerRoute`, 1000), sends `Vary: Cookie, locale` when
  the URL does not pin the locale, and accepts `cache.query` and `cache.varyHeaders`. The site resolver memo is an LRU
  bounded at 10,000 hosts. Error details are hidden under `warlock start` and any non-development environment. Per-site
  sitemaps are cached with validators and suppliers get `{ site, tenantKey, shared }`; sitemap paths are encoded;
  `web.tlsAskAllow` restricts certificate checks. Performance: compiled site route matcher, supplier concurrency,
  single-render shard writer, cached sitemap generations.
- Evidence: `packages/web/src/server/page-cache-key.ts`, `page-cache-route-cap.ts`, `page-vary-header.ts`,
  `error-disclosure.ts`, `tls-ask.ts`, `packages/web/src/sites/site-selector.ts`,
  `packages/web/src/sitemap/site-sitemap.ts`, `packages/sitemap/src/normalize-entry.ts`.
- Acceptance: a flood of distinct keys stores at most the route cap; no cache entry is shared across sites.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  web area.

### T-083 [bug] Web rendering, client and dev tools

- Source: security and performance audit of 2026-11-11.
- What and why: each page rendered twice and serialised its data up to seven times; dev tools trusted any loopback
  request. Pages now render once on the streaming renderer (data requests discard the stream), the payload is
  serialised once, translation pruning uses an index, production documents preload each route's chunks, page modules
  and the client manifest are cached, and the locale-routing table is no longer duplicated in the payload.
  `web.loaders: "parallel"` is an opt-in. Client: a click joins a pending hover prefetch (hover waits 65 ms) and live
  pages stop polling in hidden tabs. Forms echo fewer secret-looking fields (`redactValues` adds to the defaults,
  `echoValues: false`). The dev server keeps its host check for dynamic sites (`web.devAllowedHosts`); dev tools require
  a loopback or allowed `Host`, a matching `Origin` and no proxy headers.
- Evidence: `packages/web/src/server/render-page.ts`, `build-hydration-payload.ts`, `client-manifest.ts`,
  `execute-page-request.ts`, `action-state.ts`, `packages/web/src/client/navigation/prefetch.ts`,
  `live-page-data.ts`, `packages/web/src/vite/dev-server-config.ts`, `packages/devtools/src/server/guard.ts`.
- Acceptance: identical document bytes and escalation order; existing render contract specs unchanged.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  web area, which made a client disconnect abort a shell that is still waiting.

### T-082 [bug] AI serve and guardrails

- Source: security and performance audit of 2026-11-11.
- What and why: `ai.serve` streamed tool calls, reasoning and raw errors to clients, output guardrails ran after the
  text had already streamed, and some detectors were quadratic. `ai.serve` now sends a safe event set and a
  `{ text, data, error }` result (`events: "all"` restores), never crashes on a failing callback, validates `input`
  (`maxInputChars`), and adds `authorize`, `public` and `maxConcurrent` with a production warning when unauthenticated.
  Output checks buffer streamed text per trip (`stream: "unguarded"` opts out); input checks run once per text. The PII
  email scan is linear, injection phrases match through spacing and Unicode tricks, and `ai.guardrail.links` strips
  external image and link URLs from model output.
- Evidence: `packages/ai/src/serve/serve.ts`, `serve/public-error.ts`, `packages/ai/src/guard/guard.ts`,
  `guard/detectors/pii.ts`, `guard/detectors/injection.ts`, `guard/detectors/links.ts`.
- Acceptance: redacted values never reach the stream; adversarial inputs return in linear time.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  AI area, which fixed PII redaction failing open on a very large number of addresses, a quadratic title scan and
  `<image>` tags in the links filter.

### T-081 [bug] AI stores, retrieval and outbound requests

- Source: security and performance audit of 2026-11-11.
- What and why: checkpoints were never pruned on PostgreSQL/Redis, an interrupt could be resumed twice, reviewed
  skills could be swapped, the semantic cache answered across agents and sessions, RAG namespaces overlapped, and
  outbound requests could be rebound to private addresses. Checkpoint pruning keeps exactly `keepSnapshots` turns
  (Redis stores one key per turn), interrupt resumes claim atomically, skill candidates are stored apart and promoted
  by content hash, Redis stores index with sets, and the skill catalog is one read. Outbound requests pin checked
  addresses on every hop, the deadline covers the body, and cross-origin redirects drop credential headers. The
  semantic cache requires a matching context fingerprint and a session by default and skips tool runs. RAG matches
  namespaces exactly; scoped similarity widens until enough hits pass; HTML-to-text is linear; local attachments
  resolve symlinks inside allowed roots.
- Evidence: `packages/ai/src/checkpoint/redis.ts`, `checkpoint/pg.ts`, `human/resume.ts`,
  `skills/store/procedural-skill-store.ts`, `security/outbound-policy.ts`, `middleware/builtins/semantic-cache.ts`,
  `rag/retrieve.ts`, `utils/similar-within.ts`, `rag/loaders/load-html.ts`, `utils/prepare-attachment-part.ts`.
- Acceptance: a rebinding answer is refused at connect time with no request reaching the private host.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  AI area, which fixed a primary-key collision when compaction re-saved a turn on PostgreSQL; no real PostgreSQL,
  Redis or rebinding resolver was used (T-014).

### T-080 [bug] AI workspace, tools, CLI agents and trace dashboard

- Source: security and performance audit of 2026-11-11.
- What and why: tools could leak API keys to other hosts, hang on slow bodies or run quadratic parsers, and the
  workspace shell and search had bypasses and unbounded work. `http_request` keeps static headers on the `baseUrl`
  origin and follows redirects itself; `fetch_url`, `http_request` and `web_search` deadlines cover the body; MCP
  responses are capped (`maxResponseBytes`). HTML-to-Markdown, `grep` (a linear-time matcher with a work allowance that
  yields) and globs are linear; `grep` skips files over 2 MB. Lines assigning command variables (`PATH`,
  `NODE_OPTIONS`, `GIT_*`) are refused under command rules; `run_tests` refuses option-like patterns; spill files are
  private; child processes stop with the host. CLI agents gain `inheritEnv: "curated"`; the trace dashboard answers bad
  ids with 400, keeps 1,000 traces by default and lists summaries.
- Evidence: `packages/ai-tools/src/http/http-request.ts`, `web/html-to-markdown.ts`, `mcp/transport.ts`,
  `packages/ai-workspace/src/search/linear-regex.ts`, `policy/jail.ts`, `policy/shell-check.ts`, `backends/local.ts`,
  `output/spill.ts`, `packages/ai-cli/src/session/environment.ts`, `packages/ai-panoptic/src/dashboard/serve.ts`.
- Acceptance: outputs equal the previous implementations on randomised differential runs; hostile inputs finish
  quickly.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix; every package's unit-test suite and the full typecheck; independent review of the
  AI area, which capped list/quote nesting in the Markdown converter, made long `grep` scans yield to abort, and
  refused assignments through `read`, `printf -v` and `getopts`.

### T-079 [bug] Scaffold and supply chain

- Source: security and performance audit of 2026-11-11.
- What and why: new apps started with a 12 GiB upload limit, guessable reset codes, account enumeration, tokens
  without expiry and open admin routes. The template now caps uploads at 10 MB; reset codes come from a CSPRNG, are
  stored as HMACs, attempt-limited and single-use; forgot-password answers the same for every email and works after the
  response; tokens last 1 h / 7 d with refresh and `hashTokensAtRest`; users get a role, an admin middleware and post
  ownership checks (uploads stored after the check); `.env.*` files are ignored; production logs from `info`;
  compression on; bounded memory cache; CORS from `CORS_ORIGINS`; explicit `http.multipart.routes: "all"`. The
  scaffolder never installs through `npx` implicitly, drops the release-age exclusion and records `agentKit.pick`.
  Supply chain: dependency floors raised (fastify, fast-jwt, devalue), mail/image peers widened, every workflow action
  pinned by SHA, published source maps without embedded sources, unused scaffolder dependencies removed.
- Evidence: `packages/create-warlock/templates/warlock/src/app/auth/services/otp.service.ts`,
  `forgot-password.service.ts`, `src/app/auth/middleware/admin.middleware.ts`,
  `tools/release/scripts/strip-source-map-sources.ts`, `.github/workflows/release.yml`.
- Acceptance: a fresh app passes every `warlock doctor` deployment check.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each fix (template specs run the services against in-memory fakes); template typecheck,
  format and lint gates; every package's unit-test suite and the full typecheck; independent review of the area, which
  moved the update-post image save after the author check and the forgot-password work off the response.

### T-078 [feature] Deployment checks in `warlock doctor`

- Source: security and performance audit of 2026-11-11.
- What and why: risky production settings went unnoticed. `warlock doctor` gains nine warning-only checks that read
  the resolved config and name the setting to change: upload limits, CORS, auth token secrets and lifetimes, trust
  proxy, request timeout, production logging, compression, ignored `.env` files and unbounded memory caches.
- Evidence: `packages/core/src/cli/commands/doctor/checks/index.ts:1-62`,
  `packages/core/src/cli/commands/doctor/checks/config-values.ts`.
- Acceptance: a freshly generated app gets no warning; each check has pass, warn and absent-setting specs.
- Shipped: 5.53.0 (tag `v5.53.0`).
- Verified: new specs for each check (pass, warn and absent-setting cases) and the updated doctor command spec;
  core's unit-test suite and the full typecheck.

### T-006 [bug] An unrelated import aliased as `t` counts as a translator

- Source: owner, app field report of 2026-11-11.
- What and why: translators are matched by bare name, so `import { translateCopy as t }` marks the page dynamic.
- Evidence: `packages/core/src/localization/translation-usage.ts:51-56`, `:300-310`.
- Acceptance: an import whose imported name is not a translator does not bind a translator; `trans as t` still does.
- Shipped: 5.52.0 (npm 2026-11-11 17:16 UTC, tag v5.52.0 on d0d4d6195; fix commit d93ee99a0, Windows path fix d0d4d6195).
- Verified: new specs; full typecheck; core, web and auth unit tests; release gate (all packages, blog on the tarballs) green in run 43062033333.

### T-005 [bug] A string equal to a group name ships the whole group

- Source: owner, app field report of 2026-11-11.
- What and why: any key-shaped literal reaches its subtree, so a site name `"client"` ships every `client.*` key.
- Evidence: `packages/core/src/localization/translation-usage.ts:381`, `reaches`.
- Acceptance: a free-standing literal reaches only an exact key; translator arguments and declarations unchanged.
- Shipped: 5.52.0 (npm 2026-11-11 17:16 UTC, tag v5.52.0 on d0d4d6195; fix commit d93ee99a0, Windows path fix d0d4d6195).
- Verified: new specs; full typecheck; core, web and auth unit tests; release gate (all packages, blog on the tarballs) green in run 43062033333.

### T-004 [feature] `config.translations` cannot cover a computed lookup

- Source: owner, app field report of 2026-11-11 (a signed-out page shipped 2,117 keys, 97 KB inline).
- What and why: a declaration is merged as one more usage and the page stays dynamic, so it still ships every key.
- Evidence: `packages/core/src/localization/translation-usage-graph.ts:50-57`, `translation-usage.ts` `mergeTranslationUsage`.
- Acceptance: an exhaustive declaration form (`{ keys, exhaustive: true }`) limits the page to static plus declared keys.
- Shipped: 5.52.0 (npm 2026-11-11 17:16 UTC, tag v5.52.0 on d0d4d6195; fix commit d93ee99a0, Windows path fix d0d4d6195).
- Verified: new specs; full typecheck; core, web and auth unit tests; release gate (all packages, blog on the tarballs) green in run 43062033333.

### T-003 [bug] Repository default `orderBy` is dropped with the caller's

- Source: owner, app field report of 2026-11-11.
- What and why: `list()` merges config and repository defaults with the caller's options, then sanitizes the merged
  result as client input, so a default order on a non-sortable column is deleted (and warned on every call).
- Evidence: `packages/core/src/repositories/repository.manager.ts:599`, `:790-840`.
- Acceptance: only caller options are sanitized; trusted defaults always apply; warning once per repository; specs, docs.
- Shipped: 5.52.0 (npm 2026-11-11 17:16 UTC, tag v5.52.0 on d0d4d6195; fix commit d93ee99a0, Windows path fix d0d4d6195).
- Verified: new specs; full typecheck; core, web and auth unit tests; release gate (all packages, blog on the tarballs) green in run 43062033333.

### T-002 [bug] Email sign-in is case-sensitive

- Source: owner, app field report of 2026-11-11 (first seen in production 2026-11-04).
- What and why: `attemptLogin` looks the user up with the credentials as typed, so `Sara@x.io` does not find
  `sara@x.io`; the login throttle already folds case, so mis-cased attempts also lock out the right spelling.
- Evidence: `packages/auth/src/services/auth.service.ts:598-606`, `packages/auth/src/middleware/login-throttle.middleware.ts:129`.
- Acceptance: identifiers trimmed and the email lower-cased by one helper shared with the throttle; legacy rows stored
  with capitals still sign in; configurable; specs and docs.
- Shipped: 5.52.0 (npm 2026-11-11 17:16 UTC, tag v5.52.0 on d0d4d6195; fix commit d93ee99a0, Windows path fix d0d4d6195).
- Verified: new specs; full typecheck; core, web and auth unit tests; release gate (all packages, blog on the tarballs) green in run 43062033333.

### T-001 [bug] Multi-site: a `locales.json` above the site folders reaches no page

- Source: owner, app field report of 2026-11-11 (private Artifact), reproduced against 5.47.2 and 5.51.0 source.
- What and why: with `web.sites` set, `src/web/locales.json` is discovered, typed and counted for key ownership, but no
  page receives it; pages render raw keys with no warning. Pages get `webRoot` = the site folder, and the manifest only
  pairs a dictionary with a page when the two `webRoot` values are equal.
- Evidence: `packages/web/src/build/build-route-locale-manifest.ts:145-148`, `packages/web/src/build/discover-pages.ts:1024`
  and `:1318-1325`, `packages/web/src/build/route-locale-key-ownership.ts`.
- Acceptance: a dictionary above the site folders reaches every page under it in dev, production and SSR, matching the
  browser payload; a dictionary that reaches no page logs a build warning; single-site apps unchanged; specs and docs.
- Shipped: 5.52.0 (npm 2026-11-11 17:16 UTC, tag v5.52.0 on d0d4d6195; fix commit d93ee99a0, Windows path fix d0d4d6195).
- Verified: new specs; full typecheck; core, web and auth unit tests; release gate (all packages, blog on the tarballs) green in run 43062033333.
