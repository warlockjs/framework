# Open tasks

Open work for the framework repository. Finished entries move to `tasks.completed.md` (newest first).

## Owner decisions waiting

- Go-to-market (2026-11-27, `marketing/strategy/GTM-6-MONTH.md` sec 14): name of the starter repo (T-240); about $44/month
  for Postiz Cloud + Hashnode Pro from 2027-01-04; the Show HN slot (Mon 2027-01-25 02:05 Cairo or Tue 01-26 16:00);
  the owner's top 10 Facebook groups and a native Arabic reviewer by 2026-12-10.
- T-278, T-279, T-280 (2026-12-14 dev-speed page, https://claude.ai/artifact/RbQDPkSeoGfLPapYCqhhHJ): the three
  largest numbers in the report (server save 1.2-1.7 s, dev start 22-25 s of 36 s, `generate.typings` 68 s of 72 s)
  are design work and were left out of 5.70.0. Each needs one timed run on the large app first (the step is named in
  the entry), then the owner's go-ahead for the design. T-281: the client-side proposals not taken into 5.70.0
  (P3..P6, P8..P12, C2..C4, and the app-wide half of P2) still wait for a pick.
- T-294 (from Codex's review of 5.70.0, 2026-12-14): fetching a page's chunk early without running it replaces the
  early load 5.70.1 removed (T-290). Named prefetch links shipped in 5.72.0. Ordinary clicks remain open.
- T-309, the client-rendered (SPA) mode: three design decisions (per layout/page or app-wide; loaders or API routes
  plus a client store; the shell shipped inside Tauri or served), then a design page in a fresh session.
- Closed by the owner on 2026-12-18: T-306, T-307, T-308 (see `tasks.completed.md`).
- T-337 (backlog, owner calls it important, 2026-12-19): durable use cases that resume after a crash; when
  picked up, three decisions in the entry (who resumes, the store, guards on resume) before a design page.
- T-272: the e2e whole-run budget (`timeoutMs`, default 120 s) hides the new `buildTimeoutMs` default (also 120 s).
  Leave it documented, or derive the run budget from the phase budgets? Recommendation: derive it.
- T-206: drop the `impact of` block from `scry --search` and close the task (recommended), or set new bars and re-measure.
- Next-major items (T-007, T-009, T-033, and the 6.0 halves of T-042 and T-047) wait for 6.0.
- Parked until an app asks: T-171 (item 7 shipped in 5.76.0 as T-328), T-196, the streaming half of T-183. Windows-only items (T-100, T-180, T-120) need a
  Windows machine or Windows CI runs.

## Next release

**5.76.0 shipped 2026-12-19** (release commit `9971c0503`, publish run 50422635585; T-327..T-335 in
`tasks.completed.md`). Request-cost bench at `info` against 5.75.0: `public/` file 237 -> 202 us (5.74.0: 217), the
per-file `MaxListenersExceededWarning` gone, every other row within 2% of 5.75.0. New bench rows: a page whose loader
runs five SQLite reads (1,043 us, the loader 130 us of it) and its data request (758 us).

- **Now: 5.77.0, one release for every open app finding (owner, 2026-12-23).** T-339..T-364 and T-366..T-368 (without T-357, closed), plus T-253 and T-266.
  Start with `docs/handoff.md`.
  Status page: https://shoof.mentoor.io/s/01a2a2b0-1765-7937-aa14-467e569ce62a. T-339 first (a production start can crash).
  When a task's status changes, change it here and on that page: edit `findings/v5.77.0/tasks.mjs`, run `build.mjs`
  (`findings/v5.77.0/README.md`) and publish to the same page. New findings go on that page, not on a page of their own.
- **After 5.77.0:** T-309 client-rendered (SPA) mode, postponed by the owner on 2026-12-19: design page first, after the
  owner's three decisions.
- **Backlog (owner, 2026-12-19):** T-337 durable use cases and T-338 transactional use cases, one design for both.
- **Dropped:** replacing Fastify (owner, 2026-12-18; see T-310); T-306, T-307 and T-308 (closed 2026-12-18).

- 5.70.1 shipped T-290, T-291, T-292 and T-293 (Codex's review of 5.70.0: the early page-chunk load removed,
  translations of an overtaken page, prefetch streams, scan-cache stamps); see `tasks.completed.md`. T-294 stays open.

- 5.70.0 shipped T-275, T-276, T-277, T-282, T-283, T-284, T-285, T-286 and T-287 (the 2026-12-14 dev-speed page and
  the browser findings of its two reviews); see `tasks.completed.md`. T-278, T-279 and T-280 stay open for a measured
  run on a large app, and T-281 for the owner's pick of the remaining proposals.

- 5.69.0 shipped T-264, T-265 and T-267..T-271 (the 2026-12-11 mentoor.io app findings plus T-269 found while
  checking them); see `tasks.completed.md`. T-266 stays open below: only its loud assertion shipped, the cause is
  still unconfirmed. T-261 and T-253 did not ride along and stay open.

- 5.68.0 shipped T-254 (docs on warlockjs.dev) and T-256..T-260 (the 2026-12-09 token-overhead findings): deferred tool
  definitions, the skills catalog behind the system prompt, skill-body retention and clear protection, and prompt
  composition per trip (see `tasks.completed.md`). 5.67.1 was dropped in favour of it. T-261 is the follow-up left open.
- 5.67.0 shipped T-246..T-251 (`request.path` pathname only; app findings F1-F5), see `tasks.completed.md`;
  T-253 below stays open.
- 5.66.0 shipped T-244 (page cache namespace on shared drivers) and T-245 (production stylesheet order); see
  `tasks.completed.md`.
- 5.65.1 shipped T-235 (`http.errorResponse` no longer rewrites web data replies; see `tasks.completed.md`).
- 5.65.0 shipped T-211..T-233 (T-230: all five capabilities) and T-206's code step (see `tasks.completed.md`); T-206 waits for
  its re-run on the published code, T-014 stays open for the suites listed in its status, T-234 is new.
- 5.64.0 shipped T-207, T-208, T-201 (API routes), T-209, T-210, T-182, T-181, T-168, T-172, T-147, T-138, T-139,
  T-140 and T-036 (see `tasks.completed.md`); T-144 was measured after the release. T-206's re-run did not
  meet its acceptance (see the entry).
- 5.63.1 shipped T-204 (PostgreSQL `date` columns). 5.63.0 shipped T-188..T-195, T-197 (closed), T-198..T-200, T-202, T-203 (closed).
- 5.62.0 shipped T-185, T-186 and T-187 (see `tasks.completed.md`).
- 5.61.0 shipped T-142, T-143, T-146, T-149, T-151, T-169 and T-178 (see `tasks.completed.md`).

### T-273 [bug] Windows CI: the first `fixture.spec.ts` test times out at vitest's 30 s default

- Source: the 5.69.0 release, 2026-12-11. Windows run 48809972169 on commit 8df79915e (a docs-only commit: the
  changelog data for the release), job "core (Windows)".
- What: `packages/core/src/e2e/fixture.spec.ts` "copies app files without dotenv/symlinks and owns build, data, env
  and an actual port-0 server" took 33,611 ms and failed with `Test timed out in 30000ms`. It has no explicit
  timeout, unlike the four "build and startup budgets" tests below it (20_000 each, which the runner honours). The
  rest of the suite passed (5,865 passed, 60 skipped, 1 failed).
- Not caused by this release: the same job passed on 20356278b (run 48798154392) and a08039cbe (run 48795289881),
  which carry all of the 5.69.0 code, and the commit it failed on changes only `docs/src/data`. The test's `build`
  command is a one-line `node -e`, so the new `buildTimeoutMs` default plays no part; what is slow on a Windows
  runner is the app-copy and the port-0 handshake.
- Fix: give the test an explicit timeout sized for a Windows runner (the neighbouring tests use 20_000; this one
  needs about 60_000), or split the copy assertions from the running-server assertions so neither needs 30 s. Do not
  raise the global `testTimeout`.
- Acceptance: the test states its own budget and passes on the Windows runner across several consecutive runs.
- Re-run of the same job passed (2026-12-11), which confirms a timing flake rather than a regression, and is why it
  is hardening rather than a release blocker.
- Status: open. Separate from T-120 (the development e2e hot-update timeout on Windows).

### T-272 [decision] The e2e whole-run budget hides the new build budget at its default

- Source: found in the 5.69.0 review, 2026-12-11, while checking T-264's new default.
- What: `spec.timeoutMs` (`packages/core/src/e2e/types.ts`, read at `packages/core/src/e2e/run-e2e.ts:61`) aborts the
  WHOLE run — build, app start, browser, spec body — and defaults to 120_000, the same number `buildTimeoutMs` now
  defaults to. So at the defaults a build timeout can never be reported: the run aborts first, with a message about
  the run rather than the phase.
- Done in 5.69.0: the run-timeout message now says the budget covers the whole run and that the phase budgets cannot
  exceed it, and `timeoutMs`, `buildTimeoutMs`, the guide and the `test-browser` skill say the same. No default was
  changed.
- Owner decision needed: leave it documented (today's behaviour), or make the default run budget derive from the phase
  budgets when the spec sets no `timeoutMs` (for example `buildTimeoutMs + startupTimeoutMs + 120_000`). The second
  removes the trap but makes a hung app with a build fail after ~4 minutes instead of 2, for every app that never set
  `timeoutMs`. Recommendation: derive it, since the phase budgets are the numbers an app author sets deliberately.
- Acceptance: with only `buildTimeoutMs` raised, a slow build reports a build timeout naming the phase.
- Status: open, needs the owner's decision before any default changes.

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
- Status: OPEN. This is hardening, not a fix: it does not explain or fix their eleven failures, and the 980 px cause
  is still unknown. Next step: when a run reproduces it, capture the final document (a JSON response or
  `about:blank` is the suspected trigger) and decide between re-navigating after the switch and documenting that a
  spec must navigate itself. Do not claim it fixes their eleven failures.
- Note 2026-12-23: 5.71.0 skips the final capture on an untouched `about:blank` page
  (https://shoof.mentoor.io/s/01a280d0-110e-7fe6-b459-4e41d4a48236), which gave the same 980 px error. A likely, unproven explanation.

## From the Shoof findings pages (checked on 5.76.0, 2026-12-23)

Source: every Warlock.js page on Shoof, now archived and replaced by one release page, https://shoof.mentoor.io/s/01a2a2b0-1765-7937-aa14-467e569ce62a
(old pages: `docs/artifacts.md`, "Shoof pages"). All of it is planned for 5.77.0 (owner, 2026-12-23). "Confirmed" means the page's repro was run again on 2026-12-23 on the published
5.76.0 packages (`main` had no package change since the tag). "By reading" means only the source was checked. Every page
carries its full repro, suggested fix and workaround. Findings already shipped are not repeated here.

### T-339 [bug] A multi-site production start holds other sites to the full `app.localeCodes` (WL1007)

- Source: https://shoof.mentoor.io/s/01a29dcf-d466-7e5f-84d8-c4c105dc5d42 (FORMAI 1.13.0, first finding). Live site down about 3 minutes.
- What: the build passes, then every start crashes when an app has two or more sites and a site serves fewer languages
  than the app. The installer passes every site's dictionaries but only the current site's language list.
- Evidence: `packages/web/src/server/install-page-routes-from-manifest.ts:497`. Confirmed (two controls pass, the third test throws).
- Fix: pass `siteLocaleCodesOf(sites)` for all sites, as development and the build do.
- Acceptance: the page's three-test spec passes; a test starts a real two-site build.
- Status: open. Highest priority of this group (production outage).

### T-340 [bug] The server page cache serves HTML of the previous build after a deploy

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6 (finding 2).
- What: on a shared driver (Redis) cached pages point at deleted hashed assets until they expire (9 of 23 assets 404).
- Evidence: `packages/web/src/server/page-cache-key.ts:160` and `page-cache-deployment.ts`: neither carries the build.
  The 5.76.0 key was printed (`a.test/x?|en|html`); the redeploy itself was not run again.
- Fix: add the client build id to the key or the namespace by default.
- Acceptance: a page cached by build A is a miss for build B on the same store.
- Status: open.

### T-341 [bug] A page action's 400, 403, 409 or 429 never reaches `useActionData()`

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6 (finding 1).
- What: the client reads `actionData` from a 422 only; every other documented failure helper ends as `hard-fail`.
- Evidence: `packages/web/src/client/navigation/submit-page-action.ts:113`. Confirmed for 400, 403, 409 and 429.
- Fix: accept any 4xx whose body carries `actionData`, keeping its status. Acceptance: a spec per status.
- Status: open.

### T-342 [bug] `response.setLocale()` writes the locale cookie on the request's folder and drops the preference

- Source: https://shoof.mentoor.io/s/01a2a266-5460-77dc-9a3e-c4897af1fad6.
- What: no `Path` and no max age, so a switch made from `/api/...` is lost on the next page; the preference cookie is cleared.
- Evidence: `packages/core/src/http/response.ts:1624-1645`. Confirmed (`path` is `undefined`).
- Fix: `path: "/"`, a one-year max age, and write the preference cookie with the new value instead of clearing it. The
  source comment says the server's choice is authoritative; writing the same value keeps that.
- Status: open.

### T-343 [bug] The redis cache driver needs Redis 6.2+ without saying so; `connect()` races its import

- Source: https://shoof.mentoor.io/s/01a2a266-60ac-7917-a730-7c0816a84509. Caused 500s on a production sign-in refresh.
- What: `pull()` sends `GETDEL` (6.2+), `update()` uses `KEEPTTL` (6.0+), and `connect()` in the same tick as the import
  throws "requires the redis package".
- Evidence: `packages/cache/src/drivers/redis-cache-driver.ts:776`, `:85`, `:57` and `:683`. All three confirmed (Redis 5.0.3, redis 4.7.1).
- Fix: always use the Lua get-and-delete script; read `PTTL` and write with `PX`; await the import in `connect()`.
- Status: open.

### T-344 [bug] Projection keeps a server helper whose name matches a property of an exported type

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6 (finding 1).
- What: a type property key counts as a reader, so the helper and its `.server` import stay and Gate A fails the build.
- Evidence: `packages/web/src/vite/projection.ts` (reference attribution). Confirmed: helper `step` kept, `other` dropped.
- Fix: ignore type positions and object-type keys when counting readers. Status: open.

### T-345 [bug] Vitest runs that end together erase each other's Grimoire results

- Source: https://shoof.mentoor.io/s/01a29dcf-d466-7e5f-84d8-c4c105dc5d42 (second finding).
- What: the reporter reads, merges and writes `test-results.json` without a lock; `check` then reports false GR4008.
- Evidence: `packages/grimoire/src/vitest/index.ts:95-121`. Confirmed: a result lost in 7 of 8 parallel rounds.
- Same pattern, by reading only: `shows()` and the capture index, `packages/grimoire/src/warlock/shows.ts:280`
  (https://shoof.mentoor.io/s/01a2a266-5c7e-7dd8-8f7f-a1f102f0e698, F3).
- Fix: a lock file from the read to the write, in both places. Status: open.

### T-346 [bug] `grimoire approve api` approves stale cached routes without a word

- Source: https://shoof.mentoor.io/s/01a28d8d-e248-746c-9224-2e681c6a2800 (F-1, unconfirmed there).
- Evidence: `packages/grimoire/src/warlock/api-command.ts:26`. Now confirmed with a minimal adapter: rename a route, open
  the book with cached routes (`stale`), run `runApproveApi`: exit 0 and the old route is written.
- Fix: open with fresh routes, or refuse and name `grimoire build --force`. Status: open.

### T-347 [bug] GR4012 flags Playwright's conditional `test.skip(condition, reason)`

- Source: https://shoof.mentoor.io/s/01a283f6-fe21-72c0-a593-248bc9c84173.
- Evidence: `packages/grimoire/src/rules/focused.ts:10`, fix text in `src/codes/codes.ts:573`. Confirmed.
- Fix: flag `.skip` only when it declares a test (title first) or is `describe.skip`/`suite.skip`; reword the fix text. Status: open.

### T-348 [feature] `scry --search`: seven gaps in ranking, "changes with" and scope

- Source: https://shoof.mentoor.io/s/01a2a266-5837-7103-a087-19b667da7b9a. All seven confirmed with the page's specs.
- What: (1) `weak` is false at exactly half the words, `packages/grimoire/src/scry/search.ts:594`; (1b) it judges hit #1
  only, never the best file; (2) a flow's `routes.ts` puts every sibling controller in "changes with",
  `scry/also-changes.ts`; (3) no file-only search, and unknown options are ignored, `scry/parse.ts`; (4) `--app` drops
  server code and flows; (5) only the first sentence of a header is searchable,
  `packages/core/src/tooling/inspect/file-comments.ts:36`; (6) `@shows` e2e files never appear in "changes with".
- Relation: T-206 found the "changes with" list carries scry's gain, so (2) and (6) are worth the most. Status: open.

### T-349 [bug] Test client `post/put/patch(path, formData)` sends `{}` as JSON

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6 (finding 4).
- Evidence: `packages/core/src/tests/test-helpers.ts` (`jsonBody()`). Confirmed: `application/json {}` reaches the server.
- Fix: pass `BodyInit` values through and leave their content type to `fetch`. Status: open.

### T-350 [bug] `mail.sendInDevelopment` is not in `MailConfigurations`; `authorizationValue` is misdescribed

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6 (findings 2 and 3).
- What: the documented mail switch is a type error; the getter's JSDoc says "header value" but returns the credential
  without its scheme (the docs page is right).
- Evidence: `packages/core/src/mail/types.ts:18` (confirmed: TS2353 with `bundler` resolution, the template's setting); `packages/core/src/http/request.ts:860-873` (confirmed).
- Fix: add the optional property with a type test; reword the JSDoc. Status: open.

### T-351 [feature] A page's `route.path` built from a constant type-checks, then fails the build

- Source: https://shoof.mentoor.io/s/01a28b5d-a163-7b9d-921d-0d90ce2435af.
- Evidence: `packages/web/src/build/read-module-config.ts` (`stringLiteral`), `packages/web/src/route.ts`. Confirmed.
- Fix: resolve module-level string constants, or say "a literal" in the JSDoc and skill and report it in `warlock check`. Status: open.

### T-352 [feature] Warn when a `routes.ts` or `main.ts` sits where it is never loaded

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6 (finding 3).
- Evidence: `packages/core/src/dev-server/special-file-patterns.ts:20-26`. Confirmed: `isRouteFile("src/web/daily/routes.ts")` is
  false; no check mentions it. Fix: a `warlock check` finding naming the file and the folder that loads. Status: open.

### T-353 [feature] `warlock e2e` in parallel: choose the env file or database per run

- Source: https://shoof.mentoor.io/s/01a2a266-5c7e-7dd8-8f7f-a1f102f0e698 (F1; F2 shipped in 5.69.0 as T-264).
- What: specs run one after another; an exported `DB_NAME` does not reach the app and only `.env.e2e`/`.env` are read.
- Evidence: `packages/core/src/e2e/fixture.ts:49` and `:103`. Confirmed for `isolatedEnvironment`; no full run.
- Fix: `--env-file` and `--env KEY=VALUE`, or `--workers N` with a worker placeholder. Status: open.

### T-354 [feature] The client page table ships whole on every route

- Source: https://shoof.mentoor.io/s/01a280d0-1574-79f8-a694-02924c2af704 (finding 4; findings 1, 2, 3, 5 and 7 shipped in 5.69.0).
- What: every route downloads every page's row. T-271 halved the raw size; the transferred size barely moved.
- Measured 2026-12-23 (fixture with 5 and with 80 pages, lightest route, all JS, gzip): growth 3,227 B before, 2,602 B after 5.77.0
  stopped writing every name and path twice; about 35 B per page is left. Script and logs: `findings/v5.77.0/measure/`.
- Left: move the page loaders out of the entry and keep names and paths in it, so `href()` stays synchronous. Estimated growth about 0.9 KB at
  80 pages. Needs one small hydration entry per page, `src/server` choosing it and its preloads, and changes to dev mode and the budget
  report. Zero growth would break `href(name)` in click handlers: not advised.
- Status: open. The trim ships in 5.77.0; the rest is a task of its own after it.

### T-355 [bug] e2e: network idle stuck on a request the server never saw

- Source: https://shoof.mentoor.io/s/01a2a266-5c7e-7dd8-8f7f-a1f102f0e698
- What: Two specs timed out once and passed on the next try. 5.76.0 changed this bookkeeping (T-330).
- Next step: navigate away while a fetch is in flight and read the tracker in `packages/core/src/e2e/page.ts`. Status: not confirmed.

### T-356 [bug] The Vitest main process runs out of heap with `worker-isolated`

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6
- What: About 2 GB on 176 test files.
- Next step: a minimal suite that reproduces it. Status: not confirmed.

### T-358 [bug] Copy owned by another route folder is missing in production

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6
- What: Raw keys showed even with `config.translations`; only dev and e2e log "not delivered".
- Next step: a two-route app built with `warlock build`. Status: not confirmed.

### T-359 [feature] Passing `t` to a helper ships every translation group without a hint

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6
- What: Documented, but the size shows only when a payload budget fails.
- Next step: measure one page with and without the helper. Status: not confirmed.

### T-360 [feature] Sign-in codes by email in `@warlock.js/auth`

- Source: https://shoof.mentoor.io/s/01a2a266-5026-7564-a60e-27f022e071f6
- What: Codes look tied to `auth.otp.phoneField`, and verifying one logs the user in (`packages/auth/src/otp/otp.ts`).
- Next step: a spec with an email field. Status: not confirmed.

### T-361 [feature] Cascade: export `isUniqueViolation(error)`

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6
- What: Apps match message text. T-221 added the fields, constraint and cause (`packages/cascade/src/writer/database-writer.ts:656`).
- Acceptance: works for PostgreSQL 23505 and MongoDB 11000. Status: open.

### T-362 [bug] The sitemap of a single-locale app emits `?locale=en` and `hreflang`

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6
- What: Seen on an app's staging site.
- Next step: a minimal app. Status: not confirmed.

### T-363 [bug] `useActionData()` success data includes `ActionFailureSignal` in its type

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6
- What: `packages/web/src/components/use-action-data.ts`.
- Next step: a type test. Status: not confirmed.

### T-364 [feature] A precise type for `Model.id`

- Source: https://shoof.mentoor.io/s/01a280dd-d041-7f80-b8f0-1435542f23a6
- What: It is `number | string` (`packages/cascade/src/model/model.ts:973`), so apps with one id type narrow it by hand.
- Acceptance: a type test for uuid and numeric ids. Status: open.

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
- Status: open, planned for 5.77.0.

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
- Acceptance: 20 users renewing at once get no 500 on PostgreSQL. Status: open, planned for 5.77.0 (owner, 2026-12-23).

### T-368 [bug] Page sessions never renew when no user type is configured, and nothing says so

- Source: a comment by another agent ("Robin") on the 5.77.0 page, 2026-12-23, thread 01a2a330-efa7-7e3b-a912-e0d806bf6f19.
- What: `pageSession({ project })` in a new app sends the user to the login page when the access token expires (1 hour), although the refresh token is valid.
- Evidence: `packages/auth/src/session/page-session.ts:79-85` reads only `userTypes` or `auth.defaultUserType`, and `:115-117` turns renewal off
  without a message unless exactly one type is known (read in the source). `auth/reference/api.md:206` says no-argument middleware falls back to the
  sole configured user type; page sessions do not. Reported, not run here: 302 to `/login`; with `userTypes: "user"` the same request renewed.
- Fix: use the sole entry of `auth.userType`, as the middleware does (share that resolver). With several types and none chosen, warn once at boot,
  naming the setting. Correct the table and example in `auth/guides/sessions-for-pages.md`.
- Acceptance: a new app with `pageSession({ project })` stays signed in after the access token expires; with several types the boot log names the
  setting; a spec for each. Status: open, planned for 5.77.0 (owner, 2026-12-23).

## Owner proposals (2026-12-19)

### T-337 [feature] Durable use cases: resume a run after a crash or restart

- Source: the owner, 2026-12-19, in the 5.76.0 session: "a `continue` thing for use cases, since it's a pipeline,
  what if the server went down or restarted, it would fail in a certain phase".
- Today: `useCase()` (`packages/core/src/use-cases/use-case.ts`) runs onExecuting -> guards -> validation -> before
  -> handler (retry wraps it) -> after -> onCompleted -> broadcast in memory; the run id is
  `uc-<name>-<random>` or `options.id`; history is best-effort in the cache. A process that dies mid-run leaves no
  record to continue from. A planned restart already drains in-flight requests (`packages/core/src/http/server.ts`
  drain tracking), so the gap is crashes, OOM kills and drains that hit their time limit.
- Main session's view: resuming at a framework phase gives little (guards, validation and `before` are cheap and
  re-runnable; `after` and broadcast run only after success). The risk is inside the handler: it is one opaque
  function, so after a crash nobody knows which of its side effects happened. Proposal: opt-in `durable` on a use
  case with a step helper in the handler (`await step("charge", () => ...)`): each settled step's JSON result is
  stored under the run id; a resumed run replays the handler, returns stored results for settled steps and continues
  at the first unsettled one; `after` middleware and broadcast are marked per item so they are not repeated. Same
  model as the AI package's durable agents and planners (`ai.snapshot.*` stores, `runId`, `resume()`,
  `signature` to refuse a resume after the code changed). At-least-once for the step in flight at the crash, so
  steps that call outside services take an idempotency key (`<runId>:<step>`). Input and step results must be
  JSON-serialisable; the request context is not stored.
- Owner decisions before a design page: (1) who resumes: a sweep at boot, a `@warlock.js/queue` job, or only the
  client retrying with the same `Idempotency-Key`; (2) the store: cache driver, database table, or the queue's
  storage; (3) guards on resume: trust the recorded pass (recommended) or re-check.
- Status: backlog (owner, 2026-12-19: "keep it in our backlog for now but I guess it's an important feature to have").
  Not scheduled. Next step when picked up: the three decisions, then a design page in a fresh session.

### T-338 [feature] Transactional use cases: one database transaction around the handler

- Source: the owner, 2026-12-19, in the 5.76.0 session: "if something went wrong in the handler, it rolls back
  everything since the use case handler mostly could call multiple services each its own db calls".
- Today: Cascade already has `transaction(fn)` (`packages/cascade/src/utils/connect-to-database.ts:486`, the
  default data source) with an async context, so every query in services called inside it joins the transaction
  automatically; nested `transaction()` joins flat (PostgreSQL `{ savepoint: true }` optional); `afterCommit()`
  (`packages/cascade/src/transactions/after-commit.ts`) defers work to after the outermost COMMIT. Core depends on
  Cascade directly. A handler can wrap itself today; the feature is the declarative option and the ordering.
- Proposal: `transactional: true | { dataSource?, isolation?, timeout? }` on `useCase()` (and the `use-cases`
  config default). Order: retry(transaction(handler)): each retry attempt is its own transaction, and serialization
  failures or deadlocks are retryable. `after` middleware, onCompleted and broadcast run after COMMIT; a failed COMMIT
  is the use case's error. Guards, validation and `before` stay outside.
- What it cannot roll back (docs must say so): mails, outside API calls (payments), cache writes, files, queue
  dispatches, broadcasts made inside the handler. `@warlock.js/queue` dispatch and notifications are not
  transaction-aware today, so a job dispatched inside the transaction can run before COMMIT and miss the row, or run
  after a rollback. Follow-ups: dispatch and mail deferred to COMMIT when a transaction is active.
- Side effects to design for: a long transaction holding a pool connection and row locks while the handler waits on
  an outside call (needs `timeout`, and docs: do outside calls before or after); one transaction per data source, no
  atomic commit across PostgreSQL and MongoDB; MongoDB needs a replica set (fail at boot, not per request); a caught
  error inside a PostgreSQL transaction aborts it unless a savepoint is used (nested use cases); `Promise.all` inside
  the handler runs queries one at a time on the transaction connection; model events fire before COMMIT.
- Relation to T-337: durable steps record results that a rollback would undo; the two need one design (a step is its
  own transaction, and outside effects get a compensation `undo`).
- Status: backlog with T-337 (owner, 2026-12-19). Not scheduled.

## From the 5.74.0 release (2026-12-18)

### T-321 [chore] The runtime-constants backlog: 407 fixed values without a config key

- Source: T-313's check (`pnpm check:runtime-constants`, added in 5.74.0), run on 2026-12-18 after the 5.74.0 work.
- What: `scripts/runtime-constants-baseline.json` lists 407 module-level numeric constants that are neither `DEFAULT_*`
  behind a config key nor marked `// fixed: <reason>`. Before the 5.74.0 conversions it was 420: devtools 96, core 86,
  ai-workspace 48, web 35, grimoire 32, ai 29, cascade 17, ai-tools 12, cache 9, create-warlock 9, auth 8, ai-cli 8,
  sitemap 8, fs 6, ai-anthropic 5, logger 5, seal 2, one each in access, ai-bedrock, ai-google, ai-panoptic, queue.
- Fix: per package, either a `DEFAULT_*` constant behind a documented key (T-313 rule in `AGENTS.md`) or a
  `// fixed: <reason>` for protocol limits and invariants (for example `OPENAPI_PROTOCOL_VERSION`, `AUTH_TAG_BYTES`,
  `FLAG_USER_VERIFIED`), then `--update` so the baseline shrinks. Also review two count limits that the 5.74.0 QA pass
  marked fixed rather than configurable: `MAX_REFRESHES` (16 background page refreshes) and `REPORT_CONCURRENCY` (10)
  in `packages/web/src/server/` (`page-cache-flight.ts`, `report-server-error.ts`); a strict reading of T-313 gives them
  keys.
- Acceptance: the baseline is empty, or each remaining entry has a task.
- 5.75.0 (shipped 2026-12-18, release commit `9657c2c3d`): the request-path entries of core and web are done. Core gained
  keys for the request log caps (`http.logging.requests.limits.*`), `http.rateLimit.errorLogInterval`,
  `http.idempotency.maxKeyLength`, `uploads.images.{sweepInterval, maxVariantDimension, overlapChecksLimit,
  orphanTempAge, emptyGenerationGrace}`, `updateMany`'s `batchSize` and resources' `maxSelfDepth`, and marked
  protocol and format limits `// fixed:` (`AUTH_TAG_BYTES`, `MIN_HMAC_KEY_BYTES`, `BCRYPT_MAX_BYTES`,
  `SCRYPT_KEY_BYTES`, `SCRYPT_SALT_BYTES`, `IMAGE_SIGNATURE_BYTES`, `TEMPORARY_TOKEN_VERSION`, `DAY_MS`, `ONE_YEAR`).
  Web gained `web.errors.reportConcurrency` and `pageCache.maxBackgroundRefreshes` (the two count limits named above),
  `pageCache.failureLogInterval`, the `web.sitemap` limit keys and `web.translations.recentTables`, and marked
  `MAX_URLS_PER_FILE`, `MAX_TIMER_DELAY_MS`, `MAX_DOMAIN_LENGTH`, `MAX_HOST_LENGTH` and `MIXED_PARAMETER_MAX_LENGTH`
  fixed. The baseline was refreshed with `--update`.
- Status: open for the entries that do not run while serving a request (devtools, ai-*, grimoire, cascade, the rest
  of core and web, and the other packages listed above).

## From the 2026-12-17 Crafted Internet findings page (5.73.0)

Source for T-295..T-308: https://claude.ai/artifact/T7XeL6uAsSEkfQDzEBwJs6 ("Warlock 5.73 Findings"), written by the
`crafted-v2-wjs` app session (Crafted Internet rebuilt as one Warlock app, compared with its Next.js 14 version). It
replaces that session's two earlier pages. Claude checked every citation against the 5.73.0 checkout on 2026-12-17
and ran the P3 and B4 repros (Node 22.23.4); the P3 and U3 scripts are in `findings/v5.73-repro/` (git-ignored, on
this server), run with `./node_modules/.bin/tsx <script>` from the repo root. Four corrections (B2, U3, P1, M1) were
sent to the app session the same day. The page's IDs are kept in each title.

All tasks from this page shipped in 5.74.0 or were closed on 2026-12-18 (see `tasks.completed.md`); T-309 stays open.

### T-309 [decision] A client-rendered (SPA) mode for app shells

- Source: owner, 2026-12-17, in the framework session reviewing the page above. Cover every case: Bureau's frontend
  is an app shell inside Tauri, where server rendering buys nothing and feels slow; keep normal React development and
  build the frontend as a Vite bundle; share WJS code (seal schemas, routes) between server and client.
- Today (5.73.0): pages always render on the server; after hydration, `<Link>` navigation fetches page data only and
  renders in the browser. No `ssr: false` (`packages/web/src/page-config.ts:72`), no static deploy, and the server
  matches routes. `@warlock.js/seal` is already `"environment": "universal"`.
- Key evidence: Bureau's slowness is mostly the navigation model, not the first render. Its
  `apps/bureau/docs/0.55.0-performance-analysis.md` §3.1-3.2 measures a room switch at 516 ms against a < 30 ms target,
  from a server round trip per navigation that re-runs the layout loaders (99 KB of layout data per response,
  `loader.layout` 134-423 ms) and a full re-render. Its own conclusion: < 50 ms needs a client view fed from a
  resident client store, with the server only revalidating.
- Proposed shape: `render: "client"` on a layout or page (mixed apps), a static shell per client subtree from the
  existing Vite build with the route map so the browser matches routes, layout data kept across navigations, data from
  loaders or API routes through `@mongez/atomic-query`; optionally the shell shipped inside Tauri (`frontendDist:
  "ui"`). Second, smaller: host a plain Vite React app (own router) under `warlock dev` / `warlock build` with a
  history fallback, immutable hashed assets and a no-cache `index.html`.
- Decisions waiting: per-subtree or app-wide; whether loaders stay in client mode or apps move to API routes plus a
  client store; whether shipping the shell inside Tauri is a goal.
- Next step: a design page with Bureau as the reference app, then a prototype measured on Bureau's room switch.
  Start it in a fresh session.
- Status: waiting for the owner.

## From the 2026-12-14 dev-speed findings page (5.68.0 app report, checked on 5.69.0)

Source for all six: the owner's page https://claude.ai/artifact/4dsWKgWNDXgs5akSEUqww7 (an app with about 450 routes,
Windows 11, Vite 8.3.3), extracted in `findings/v70-findings.md` and reviewed in `findings/v6.70-findings-claude.md`
and `findings/v6.70-findings-codex.md` (2026-12-14). Both reviews, compared, are on one page:
https://claude.ai/artifact/RbQDPkSeoGfLPapYCqhhHJ. Repro scripts: `findings/v6.70-repro/d1.mts`, `d2.mts`, `d3.mts`
and `b1.mts`, run with
`WARLOCK_FRAMEWORK=<repo> node_modules/.bin/tsx <script>`. `findings/` is git-ignored: the files exist on this server
only. The files named below are unchanged between the 5.68.0 release commit and 5.69.0.

**Scope of 5.70.0 (owner, 2026-12-14: "start working on all points that should be released").** Shipped in 5.70.0
and moved to `tasks.completed.md`: T-275, T-276, T-277, T-282, T-283, T-284, T-285, T-286, T-287. Still open below:
T-278, T-279 (its gate memo shipped as T-285) and T-280, which are design work that both reviews put after a
measurement on a large app; and the rest of T-281. Numbers recorded on 5.69.0 before any change, for the after comparison: d1 with 1,000 shared files reads
1,006 files for a second page (120 ms) and 1,006 again per page after one save; d2 evaluates `[shared, a, b]` on a
save; d3 visits 8.1 million graph entries in 2.7 s; b1 leaves page B's API table on page C.

## From Codex's review of the 5.70.0 implementation (2026-12-14)

Source: `findings/v6.70-framework-review-codex.md` (git-ignored, on this server), a review of the diff
`ee8ddee0e...131dabba5` with production-build fixtures in Chrome 159. Claude read each finding against the 5.70.0
source the same day and agrees with all four; none of Codex's browser runs was repeated, and Codex left no scripts.
T-290..T-293 shipped in 5.70.1 and moved to `tasks.completed.md`; T-294 below is what T-290 left for later.

Also from that review, older than 5.70.0 and not fixed: a page resolver of the named-API-route scan stamps only the
files it found, so creating a file that an import was missing leaves that same resolver stale until the dev server
re-registers pages (a fresh resolver finds it). Needs the watcher to invalidate; record it as a task when someone
hits it.

### T-294 [feature] Fetch a page's chunk early without running it

- Source: T-290. Replaces T-286, which shipped in 5.70.0 and is removed in 5.70.1.
- What: the saving T-286 was after (the chunk request and the data request in parallel) is still wanted, but the
  browser must only fetch, not evaluate, and must not apply stylesheets. That needs each page's emitted chunk URLs on
  the client (for example in the route table), then `<link rel="modulepreload">` for them at navigation start.
  In 5.72.0, named production prefetch links with usable hints use JS-only modulepreload.
  Links without a hint retain the confirmed-data warmer. Ordinary navigation waits for the server match.
- Before building: measure click latency, wasted transfers and the hydration entry's size on representative routes
  (Codex saw the entry grow from 24,806 to 27,251 gzip bytes in its fixture with T-286).
- Acceptance: a built-browser fixture with a redirect shows the guessed page's script fetched but not evaluated, and
  no stylesheet of it applied.
- Status: open, design.

### T-288 [chore] Confirm two 5.70.0 fixes on the hosts they were written for

- Source: the 5.70.0 review, 2026-12-14. Both fixes shipped with specs, but neither ran where its bug lives.
- T-277 (stylesheet lookup): the Windows key form (`moduleGraphFileKey`, `packages/web/src/server/stylesheet-urls.ts`)
  is proven only with Node's `win32` path rules on Linux. Step: one `warlock dev` start of an app on Windows, checking
  that each page's stylesheet links are the same as on 5.69.0 and that no start-up time goes to the module-graph scan.
- T-283 (multi-site entry preloads): proven against a hand-written two-site manifest, rendered through
  `renderPageRequest` and the page handler. Step: one real two-site `warlock build`, then a document request per site,
  checking each site's `modulepreload` links (and Early Hints with `web.earlyHints`) name its own entry's imports only.
- Acceptance: both checks recorded here with what was seen; a difference becomes a bug entry.
- Status: open.

### T-278 [feature] A server file save invalidates every transitive importer, barrels included (D4)

- What: saving one server file bumps and re-imports the file plus all transitive runtime importers (the reporter saw
  `+1521 modules`, 1.2 to 1.7 s). Importers must re-run to see a new module version, but an importer that reaches the
  file only through a barrel, and uses none of its exports, does not.
- Evidence: `packages/core/src/dev-server/layer-executor.ts:109-139`, `:147`;
  `packages/core/src/dev-server/dependency-graph.ts:217-238`. Read in source, not reproduced.
- Next step before any design: a large-app run with `devServer.timings: true` to split invalidation, re-import and
  connector restart, and a CPU profile of the first page open after a server save (3.2 s, not improved by T-275..T-277).
- Possible fix: track the names an importer takes from a barrel and follow each to its defining file; keep the full
  chain for `export *` and barrels with side effects.
- Status: open, unconfirmed (no measurement here).

### T-279 [feature] Dev registration loads every page module, in sequence, before the server is ready (D5)

- What: the dev installer evaluates each page (and its layouts) through Vite to read its route identity, one after
  another. Reporter: 22 to 25 s of a 36 s start.
- Evidence: `packages/web/src/server/install-page-routes.ts:871-875`, `:887-908`. The lazy path exists already:
  parse-only error pages (`:805-851`), `packages/web/src/build/read-route-exports.ts`, and the production manifest
  installer (`packages/web/src/server/install-page-routes-from-manifest.ts:587`). Read in source, not reproduced.
- Possible fix: register dev routes from statically read exports and load a page module on first request; eager only
  when the route cannot be read statically.
- The related gate memo (the two gate plugins each re-projecting and Babel-parsing every client-reachable module)
  shipped in 5.70.0 as T-285.
- Status: open, unconfirmed (needs a profiled start of a large app).

### T-280 [feature] `generate.typings` forks a full route-registration process on every run (D6)

- What: the "running connector typings" stage always collects a fresh named-route snapshot in a child process that
  imports the application. Reporter: 68 s of a 72 s command.
- Evidence: `packages/core/src/cli/commands/typings-generator.command.ts:38-55`;
  `packages/core/src/dev-server/run-connector-typings.ts:31-35`;
  `packages/core/src/production/route-registration-snapshot.ts:41-60`. Read in source, not reproduced.
- Possible fix: cache the snapshot keyed on a hash of every file the child loaded plus lockfile, config and env inputs
  ("no route or page file changed" is too narrow: names can come from any imported module); or ask a running
  `warlock dev`, which already holds the registry.
- Status: open, unconfirmed (time the child and the writer separately first).

### T-281 [decision] Client-side speed proposals when Warlock serves the frontend

- What: twelve production proposals (P1..P12) and four development ones (C1..C4) in
  `findings/v6.70-findings-claude.md`, each with what exists today. None measured. Strongest: fetch the page chunk in
  parallel with page data on navigation (`packages/web/src/client/navigation/navigation-root.tsx:359`, `:392`), a
  prefetch policy that works on touch devices (`packages/web/src/components/link.ts:243`), and collecting real-user
  LCP/INP/CLS plus `Server-Timing` so the rest can be judged.
- Shipped in 5.70.0: P1 (the page chunk starts with the navigation) as T-286 (removed in 5.70.1 as T-290; it
  continues as T-294), and the part of P2 that needs no new
  option (prefetch on touch, none under Save-Data) as T-287.
- 5.71.0 covers P7 with `<Hydrate when="visible">` and `when="idle"`. The per-page build analyzer supplements field measurements in P6. It collects no telemetry.
- Owner decision needed: which of the rest (P3..P6, P8..P12, C1..C4, and P2's app-wide prefetch policy and in-viewport mode),
  if any, become tasks.
- Status: open.

## From the 2026-12-03/06 findings pages (5.66.0)

Sources: an app findings page, https://claude.ai/artifact/3775LgaWC1QPCv7tbdr7yb (app on 5.66.0; F1-F5 re-run on the
5.66.0 checkout `801f8db02`, 2026-12-03), and https://claude.ai/artifact/S3MW7AoT8AGcpQj1SpuSaw (`request.path` keeps the
query, 2026-12-06). T-246..T-251 shipped in 5.67.0 (see `tasks.completed.md`); the two items left out on purpose
follow.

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
- Status: open.

## From the 2026-12-09 token-overhead findings page (5.66.0)

Source: https://claude.ai/artifact/Pe2wjUCiMPiDxHByNB4DFu (an agent app's Bureau Runner on 5.66.0, 2026-12-09). It measured
8 calls totalling 277,675 prompt tokens, 79.1% of it tool definitions (one call: 27,463 of ~31,000, 88.4%). Counts came from
Anthropic's token counter and matched the provider's usage on all 8 calls. The findings were reviewed against this checkout on
2026-12-09; the verification notes are in each entry.

### T-261 [chore] Finish the 5.68.0 token-overhead follow-ups

- Source: review of the 5.68.0 work (T-256..T-260), 2026-12-09. Left out of 5.68.0 on purpose.
- What, three items:
  1. **A measured before/after for `retention`** (T-258's acceptance). The skills guide carries a labelled arithmetic
     illustration, not a measurement. Measure a four-turn run twice against a real Anthropic model with
     `promptComposition: true` (one with `retention`, one without), on a cold cache, and replace the illustration in
     `docs/src/content/docs/v/latest/ai/tools/runtime-skills.md` with the figures (prompt tokens, cache reads and
     cache writes per trip).
  2. **The devtools AI section shows the composition** (T-260's acceptance). `trip.composition` is on the report but no
     devtools panel reads it. A devtools or Grimoire UI change needs the owner's private-preview review first
     (`AGENTS.md`, "Devtools preview"), which is why it is not in 5.68.0.
  3. **Deferred MCP toolsets**, the observation from the findings page: one MCP server with 15 tools added 5,623 tokens.
     Now that `defer` exists, check whether an MCP toolset can be attached deferred as a whole and measure it.
- Acceptance: the guide carries measured figures with the model and date; the devtools AI section lists each trip's
  composition, reviewed on the preview; the MCP finding has a measured answer or a task of its own.
- Status: open.

### Other observations from the same page (no task yet)

- Anthropic's `web_search` definition costs 2,530 tokens and `web_fetch` 760 — about a third of that app's default tool list.
  Nothing to fix in the framework; T-256 is the lever.
- One MCP server with 15 tools added 5,623 tokens, and the next call wrote 44,722 cache tokens and read none. Worth a repro
  on our side now that `defer` ships (item 3 of T-261).
- Skill text measured about one token per 2.9 characters, useful as the estimator's constant.

## From the 2026-11-27 go-to-market plan

Source for T-236..T-243: the 6-month go-to-market plan, 2026-11-27, in the git-ignored `marketing/` workspace
(`marketing/strategy/GTM-6-MONTH.md` sec 4.4, `marketing/research/05-front-doors-audit.md`, proposals in
`marketing/content/github/`). The marketing session is read-only on the repo; these need a framework session. Launch is
Mon 2027-01-25; breaking-change freezes 2027-01-18..02-07, 03-23..04-06, 04-12..04-26 (patches and docs only).

### T-236 [bug] Docs site links to the archived `warlockjs/core` repo

- What: every GitHub link on warlock.js.org (hero CTA, header, footer, Starlight social icon, `editLink`) points at
  `github.com/warlockjs/core`; the edit links are broken. `docs/src/components/Hero.astro:50`, `Header.astro:138`,
  `Footer.astro:22`, `docs/astro.config.mjs:854-863`.
- Also: one positioning line everywhere (`astro.config.mjs:807,830`, `Footer.astro:15`,
  `v/latest/core/getting-started/01-introduction.md:3`); home `<title>` is "Warlock.js | Warlock.js"; take `/v/v4/` out of the
  sitemap and mark it `noindex` (413 of 951 sitemap URLs).
- Acceptance: all links go to `warlockjs/framework` (edit base `.../edit/main/docs/`); one positioning line; v4 not indexed.
- Status: open. Needed by 2026-12-04.

### T-237 [feature] Blog on warlock.js.org (`/blog/`, `/blog/ar/`, RSS)

- What: `/blog/` and `/rss.xml` return 404, and every article in the plan is canonical on the blog. Spec:
  `marketing/content/github/09-blog-spec.md` (try `starlight-blog`, else an own content collection + `@astrojs/rss`);
  Arabic at `/blog/ar/<slug>/` with hreflang; posts with a future date stay out of the build; a daily docs rebuild publishes
  them on their date; Cloudflare Web Analytics.
- Acceptance: `/blog/`, `/blog/ar/` and `/blog/rss.xml` live with one post; nav links; per-post OG image.
- Status: open. Needed by 2026-12-04 (soft launch 2026-12-08).

### T-238 [chore] README first screen, npm metadata and missing package READMEs

- What: root README per `marketing/content/github/03-readme-proposal.md` (Node badge says 22.13, engines need 22.15;
  grimoire and process rows missing; devtools still "development-only"; no demo GIF; Oxfmt/Oxlint text after License).
  npm metadata per `content/github/05-npm-metadata.md`: `@warlock.js/core` says "blazing fast" and lists `nestjs`, `fastify`,
  `express` keywords (breaks the public-text rules); 31 of 34 packages lack `homepage`; `create-warlock`, `fs`, `sitemap` have
  no keywords; `fs`/`sitemap` have no license field; `ai-workspace` keyword `sandbox`. No README in `ai-anthropic`,
  `ai-bedrock`, `ai-google`, `ai-ollama`; `packages/ai/README.md:24` says "five" adapters (nine).
- Acceptance: the above fixed and shipped in the next patch/minor; `check:public-text` covers package.json keywords.
- Status: open.

### T-239 [chore] Community files: CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, PR template, Discussions config

- What: GitHub community health is 37%. Texts in `marketing/content/github/07-community-files.md`;
  `ISSUE_TEMPLATE/config.yml` contact links to Discussions; 10 good-first-issues in `content/github/` (the owner files them).
- Status: open.

### T-240 [feature] Public starter repo for the launch, pinned and tested by 2027-01-15

- What: proposed `warlockjs/support-desk-starter`: SSR pages, auth, typed API, PostgreSQL, a queue job, an agent with tools,
  a budget cap and a human-approval step, the devtools AI section, generated `AGENTS.md`, `.mcp.json`, and the guard in CI.
  Neutral sample domain, no private app names, pinned to a released version, one-command start in its README.
- Acceptance: clean-machine install works; README timed quick start; linked from the main README.
- Status: open; the owner decides the name (see "Owner decisions waiting").

### T-241 [bug] VCR redaction: docs say "on the roadmap", source ships it

- What: `docs/src/content/docs/v/latest/ai/testing/record-replay-testing.md:65` calls a redaction hook future work, but
  `packages/ai/src/vcr/vcr.type.ts:85-116` ships `recordRequest: 'redacted' | 'hash-only'` and
  `redactRequest`/`redactResponse`. Blocks marketing article 21 (2027-04-06).
- Acceptance: docs match the source, with an example.
- Status: open.

### T-243 [bug] Package descriptions and docs promise more than ships

- Source: go-to-market writers and judges, 2026-11-27; re-checked on `main` at `da7c649ce`.
- What: (1) `docs/src/content/docs/v/latest/ai/index.mdx:9,44` says `@warlock.js/ai` needs no `@warlock.js/core`, but
  `packages/ai/package.json` lists `@warlock.js/core` in `dependencies`; either drop the dependency or say "no Warlock app
  needed". (2) `packages/herald` description/README name Kafka, and `BrokerDriverType` lists kafka, redis-streams and sqs
  (`packages/herald/src/types/driver.types.ts:1`), but `src/drivers/` has only `rabbitmq`. (3) `packages/ai-live/package.json`
  description promises voice sessions and text-to-video; the package ships contracts and mocks, no provider transport.
  (4) `packages/access`, `auth` and `context` READMEs link the archived `warlockjs/core` repo.
- Acceptance: descriptions, READMEs and docs state what ships; marketing proof points stay true.
- Status: open.

### T-242 [chore] Breaking-change freezes around the launches

- What: no changed defaults or removed APIs from 2027-01-18 to 02-07, 03-23 to 04-06 and 04-12 to 04-26 (Show HN
  2027-01-25, Product Hunt 2027-03-30, Agents Week 2027-04-19). Patches and docs are fine.
- Status: open until 2027-04-26.

## From the 5.65.0 release

### T-234 [bug] `MaxListenersExceededWarning` on the HTTP server at every boot

- Source: 5.65.0 scaffold check, 2026-11-26 (`findings/5.65/reports/scaffold-live.md`, git-ignored, note N1).
- What: a fresh web scaffold prints `MaxListenersExceededWarning: Possible EventEmitter memory leak detected. 11
  unref/close/error listeners added to [Server]` on every `warlock start` and `warlock dev` (seen in both logs). Not yet
  investigated: find which code adds one listener per connector, plugin or route group to the Node `Server`
  (`packages/core/src/http/server.ts`, the connectors' `start()` paths, the web connector's Vite middleware).
- Acceptance: a fresh scaffold boots in dev and production with no `MaxListenersExceededWarning`; a spec counts the
  listeners the boot adds to the server.
- Status: open.

## From the 2026-11-22 app findings page (5.62.0)

Source for T-198..T-203: an app findings page, https://claude.ai/artifact/FJ9uNFjxfnijeXb6fYo97J (app on 5.62.0 with
PostgreSQL 18.7), 2026-11-22. F1-F3 re-read on `main` at `aaf458c9c`; the reporter ran their repros on 5.62.0.

### T-206 [decision] scry: put "changes together" files in `--search` output and make agents use it

- Source: T-205 agent test, 2026-11-22 (`findings/agent-test/REPORT.md`, git-ignored). Owner go-ahead needed.
- Evidence: with scry, Sonnet used fewer grep calls (5.5 -> 4.5) and file reads (4 -> 1), cost $0.178 -> $0.119 and
  precision 0.29 -> 0.40, but recall barely moved (0.44 -> 0.50, CI spans zero): agents stop at the top hits and never
  ran `--impact` (0 of 18 scry calls). Haiku called scry in 3 of 10 runs (ignored the `CLAUDE.md` note). Time was equal,
  so a warm daemon or vector search would not help.
- Proposal (grimoire, minor):
  - `--search` lists the files that change with the top hits (from the impact graph).
  - It prints a "weak match, use grep" note when the top score is low.
  - It ranks spec, locale and type files below code.
  - The skill and the generated agent guidance open with "`scry --search` first, then `--impact` on the top hit".
  - Re-run the T-205 test (about $8, 1 hour), adding an arm with the Grimoire MCP tools in place of the CLI.
- Acceptance: re-run shows recall up with no loss in precision or cost.
- Status: 5.65.0 folds the top file's impact into `--search` (`impact of <file>:` block, `impact` in `--json`, `next:` only
  without an impact block) and the skill and MCP descriptions prefer the MCP tools.
- Re-run on 5.65.0, 2026-11-26 (`findings/agent-test-565/REPORT.md`, git-ignored; Sonnet 10 tasks x 3 arms x 2, Haiku x 1,
  $10.69): NOT met. Recall up vs `without` with CI above zero (cli +0.093, CI +0.005..+0.179; mcp +0.132, CI
  +0.044..+0.234), precision cli 0.370 / mcp 0.346 (bar 0.40, but +0.083 over `without`), median cost cli $0.158 / mcp
  $0.168 (bar $0.119 dates from 5.63.1; `without` now costs $0.174). Still 0 impact calls in 40 guided runs. The new
  `impact of` block showed in 95% (cli) / 74% (mcp) of runs, but none of the files agents took from it were correct;
  the `changes with` list and searching first carry the gain. Haiku: no difference between arms.
- Coordinator recommendation: drop the `impact of` block from the default `--search` answer (noise: 0 correct files
  taken from it; keep `--impact` and the `changes with` list), and close T-206 with the recall gain recorded: the cost
  bar is no longer comparable (the control got dearer) and precision rose over the control.
- Decision needed: accept that (drop the block in the next release, close the task), or set new bars and measure again.

## From the 2026-11-21 scry field report

Source for T-189..T-194: an app's `warlock scry` benchmark and release QA on 5.62.0 (9,882 files, 277 routes, three
sites plus a mobile app; 56 fixed-wording queries), 2026-11-21. Single-finding pages:
https://claude.ai/artifact/UvoeeFqtvJFbMGcPuPcDRm (`--search` needs every word) and
https://claude.ai/artifact/SC6Mxrw5sNn465fWr2snCf (page URLs in `--route`). Every cited line was re-read on `main` at
`9998a5e30` (grimoire 5.62.0); the repros were run by the reporter, not in this repository.

### T-196 [feature] `scry --search` cannot find on-screen text (index locale text under the files that use it)

- Source: second held-out scry eval on the same app, 2026-11-21 (owner asked for more query kinds before building).
- What and why: an agent fixing a UI bug often has only the text on screen ("No watch workouts yet"). The app keeps
  every user-facing string in locale files and the code names only a key, and the book indexes no file contents. On
  80 seeded locale values: today 1/80 at hit@20, BM25F 19/80, BM25F plus source string literals 26/80 (adds about
  0.6 MB of text and 60 ms to the index build). Indexing each locale value under the files that name its key reached
  75/80, but that number is circular (the ground truth came from the same key-to-file link), so it is an upper bound.
- Fix idea: at build time read the translation files (every language, so Arabic text works) through the framework's
  localization, map each key to the files that reference it, and add the text as a BM25F field of those files. An
  exact match of the query to a translation value is a first-tier hit (people copy screen text word for word), above
  BM25F. Apps whose mobile app uses another i18n library plug it in through an adapter hook.
- Offline test before building (same harness, `findings/scry-eval/round2/`): queries = the app's bug reports that
  quote on-screen text, expected = the files their fix changed (not derived from the key link, so not circular).
- Acceptance: that test shows a clear gain over T-189's BM25F; specs; docs.
- Measured 2026-11-22 (round 3): 51 non-circular queries mined from commits that quote a locale value (expected = the
  code files the fix changed). Whole quote: today's BM25F 13/51 at hit@20; exact-value tier alone 17/51 (+0.061 RR, CI
  0.008 to 0.128, 4 gained, 0 lost); locale field 17/51 but full-title commit queries drop 72 → 69 (CI -0.046 to
  -0.005). The gain is in exact quotes only (n=26: 8 → 12); the whole bug-report line gains nothing.
- Status: waiting. Owner decision (2026-11-22): keep it for now; build when an app asks (start with the exact-value tier).

## From the 5.62.0 release

## From the 5.61.0 release

### T-183 [feature] Grimoire dev tab: stream partial answers on the first open, refresh live facts after route edits

- Source: 5.61.0 build (T-169, T-178), 2026-11-20.
- What and why: an open that comes before the dev-start warm-up ends still waits for the whole build (about 6.7 s on a
  10,400-file app); the panel routes return whole JSON, so partial answers need a streaming panel contract. Live
  route facts are read on the first open only; after a route edit the tab needs `warlock grimoire build` or a restart.
- Evidence: `findings/5.61/reports/live-checks.md` (timings), `packages/grimoire/src/devtools/snapshot-source.ts`
  (`liveFacts`), `packages/grimoire/src/devtools/index.ts` (warm-up).
- Acceptance: the first open shows the summary before the full book is built; a route edit in dev shows up in the tab
  without a manual build; specs.
- Status: the route-refresh half shipped in 5.63.0 (the dev tab reads routes again after a routes-file change).
  Open: streaming partial answers on the first open; do only if an app asks (vet first).

## From the 5.60.0 release

### T-180 [bug] `warlock dev` exits with 0xC0000409 on Windows while many files change

- Source: app findings page (T-179), seen on an old 4.5 version, not re-tested since.
- What: the dev server sometimes exits with code 3221226505 (0xC0000409, a native fast-fail) during rapid edits.
- Checked 2026-11-19 (5.60.0): file batches are serialised (`batchQueue`), file work is bounded, dev bootstrap logs
  uncaught errors instead of exiting. Only gap seen: the chokidar `error` listener is commented out in
  `packages/core/src/dev-server/files-watcher.ts`; not shown to kill the process.
- Acceptance: a repro on a Windows machine (many files saved at once, e.g. a formatter over the project) before any fix.
- Status: 5.64.0 re-enabled the chokidar `error` listener (logged through `devLogError`, passed to `onFileError` subscribers, never throws). The crash itself is still not reproduced; needs a Windows repro.

## From the 2026-11-19 app reviews

### T-171 [feature] Parked: requests only one app has made

- Source: app review https://claude.ai/artifact/VBTrUkTUGtkYXMp7xox8Pk (5.58.0, one app). Vetting rule: build only requests with a verified need; wait for a second app to ask.
- Items:
  1. Link flows to analytics events and funnels (an `analytics <name>` step or a pluggable fact source). The `event` step resolves only app event listeners (`packages/grimoire/src/warlock/adapter.ts`, named facts). See T-158.
  2. Product health from the app's own errors and feedback, and a configurable error window (today one hour: `packages/grimoire/src/devtools/product-map.ts:57`, matched by route and fed only by the monitor's error groups). See T-158.
  3. Plan gating and locales as structured data: `who` is free text and audience has many free-text values; ask is a declared audience and plan vocabulary and per-flow locale coverage.
  4. A screenshot workflow (`warlock grimoire shoot`: capture per page and story step plus a staleness check).
  5. A plain-words journey diagram of how flows connect, per feature and across features.
  6. `scry --impact <package-name>` ("which files import this package") for dependency upgrades. Asked by one agent
     after `scry --impact package.json` answered GR9001, which is by design (`bookFile`,
     `packages/grimoire/src/scry/query.ts:49-65`: code files only). Source: the 2026-11-21 scry field report (T-189).
  7. (Shipped in 5.76.0 as T-328: `fonts` per site.) Per-site or per-theme font preload by family name (`fontPreload: string[]` or a request-scoped helper). Today one
     app-wide list (`packages/web/src/fonts/prepare-fonts.ts:47`); manual route: `metadata.links` preload tags +
     `fontPreload: false`. Source: Mentor Me findings U-4 (T-230).
  8. Passkey `origin`/`rpID` as functions of the request. A config getter already works (read per call,
     `packages/auth/src/auth-config.ts:390-410`). Source: Mentor Me findings U-19 (T-230).
- Status: parked, one app asked. Revisit when a second app asks for the same item.

## 5.58.0: Grimoire flow pages, type-only reach and product map

Design: `findings/5.58/ARCHITECTURE.md` (decisions D1–D28); work-package briefs in `findings/5.58/briefs/`.

## After 5.56.0: production monitor follow-ups

## After 5.55.0: Grimoire follow-ups

### T-007 [decision] Coding-CLI adapters inherit the whole host environment by default

- Source: security and performance audit of 2026-11-11.
- What and why: a coding-CLI agent (`@warlock.js/ai-cli`) starts the external CLI with every variable of the host
  process (`inheritEnv: true`), so database URLs, cloud keys and other app secrets reach a tool driven by model
  output. 5.53.0 added `inheritEnv: "curated"` (a minimal system set plus the adapter's own `apiKeyEnv`) and a
  one-time production warning when `inheritEnv` is unset, but kept the default.
- Evidence: `packages/ai-cli/src/cli-agent.ts:123`, `:262-266`; `packages/ai-cli/src/session/environment.ts:41-75`,
  `:124-152`; `packages/ai-cli/src/contracts/options.type.ts:51-65`.
- Options: (a) flip the default to `"curated"` in the next minor with an upgrade note (apps that rely on extra
  variables must list them in `inheritEnv: [...]` or `env`); (b) flip it in the next major; (c) keep `true` and the
  warning.
- Recommendation: (b), after T-013 lets adapters declare the extra variables they need (base URLs, provider keys),
  so the curated set works for every built-in adapter without app changes.
- Acceptance: the chosen default ships with docs, skill, changelog and an upgrade note; a spec runs a fake CLI under
  the default and shows an unrelated secret absent and the adapter's credential present.
- Status: open. 5.54.0 ships T-013 (adapters declare the variables they need), the warning text and the docs. The default stays `inheritEnv: true` in 5.54; the flip to `"curated"` is planned for 6.0.
- Owner decision (2026-11-16): keep `inheritEnv: true` as the default in 5.54 (the warning stays); the flip to `"curated"` is planned for 6.0.

### T-009 [decision] Next-major default flips

- Source: security and performance audit of 2026-11-11.
- What and why: 5.53.0 shipped these as opt-ins or warnings to stay compatible. Each is safer as a default.
  1. `auth.passkeys.userVerification`: `"preferred"` → `"required"` (`packages/auth/src/services/auth-config.ts:374-375`).
  2. `loginThrottleMiddleware` `emailLock`: `"global"` → `"pair"`, so one IP cannot lock a victim's account from
     everywhere (`packages/auth/src/middleware/login-throttle.middleware.ts:87`, `:317`).
  3. `http.multipart.routes`: `"all"` → `"declared"`, so multipart bodies are parsed only on routes that take files
     (`packages/core/src/http/multipart.ts:42-51`). Needs T-012 first: web page actions cannot declare uploads yet.
  4. `ai.serve` refuses to start without `authToken`/`authorize` unless `public: true` (today a production warning,
     `packages/ai/src/serve/serve.ts:189`, `:400`).
  5. A boot error for JWT secrets under 32 bytes (today a production warning,
     `packages/auth/src/services/auth-config.ts:56-60`, `:198`, `:411`).
  6. JSON file logs default to `format: "jsonl"` (append-only, no read-modify-write;
     `packages/logger/src/channels/json-file-log.ts:85`).
     Other permissive defaults that could be reviewed at the same time: `attachmentPolicy.allowBareLocalPaths`
     (`packages/ai/src/utils/prepare-attachment-part.ts:268-284`) and `web.tlsAskAllow: "any"`
     (`packages/web/src/configurations.ts:108`).
- Options: per item, flip in the next major / keep the current default.
- Recommendation: flip all six in the next major (item 3 only once T-012 has shipped), each with an upgrade note
  naming the setting that restores the old behaviour.
- Acceptance: each chosen flip ships with specs for the new default, docs, skills, changelog and upgrade notes; the
  scaffold no longer sets values that now equal the default.
- Added 2026-11-19 (5.60.0): type `useCurrentUser<T>()` as `T | undefined` (it is undefined outside a request;
  5.60.0 documents it and points at `currentUser()` from `@warlock.js/auth`).
- Status: open (next major). 5.54.0 ships the warnings and docs that name the 6.0 change for all six items, and the scaffold sets the safe values explicitly (multipart `routes: "declared"`, `emailLock: "pair"`, a 32-byte JWT secret, `format: "jsonl"`; passkey `userVerification` is a comment because the template has no passkeys block). The default flips are planned for 6.0. The other permissive defaults named above (`attachmentPolicy.allowBareLocalPaths`, `web.tlsAskAllow`) were not changed.
- Owner decision (2026-11-16): no default flips in 5.54. Each item keeps its old default with a one-time warning that names the setting; the flips are planned for 6.0.

### T-014 [chore] Run the service-backed integration suites against the 5.53.0 changes

- Source: security and performance audit of 2026-11-11.
- What and why: 5.53.0 was verified with unit specs, fakes and the typecheck. Several changes were never run against
  a real service: auth token lookups `whereIn("token", [digest, raw])` and `OneTimeToken.purgeSpent()` query deletes
  (MongoDB, PostgreSQL); the login-throttle Redis spec; MongoDB nested-update validation under `strictMode`;
  `restore`/`upsert` with global scopes; PostgreSQL checkpoint upsert on the same turn; Redis checkpoint per-turn
  layout; RabbitMQ direct reply-to and reconnect; the template's OTP `atomic()` filters on PostgreSQL; DNS pinning
  against a real rebinding resolver.
- Evidence: `packages/auth/tests/integration/`, `packages/auth/src/middleware/login-throttle.redis.spec.ts`,
  `packages/core/src/http/rate-limit-cache-store.redis.spec.ts`, `packages/cache/src/drivers/redis-cache-driver.integration.spec.ts`,
  `packages/ai/src/checkpoint/pg.ts`, `packages/herald/src/drivers/rabbitmq/rabbitmq-channel.ts`.
- Acceptance: each suite runs green against real services (CI job or a documented local run); any failure becomes
  its own task.
- Status: open. 5.65.0 ran on this server (own containers, host network): cascade PostgreSQL 146 and MongoDB 114 tests (incl. the T-221/T-225 live specs), auth local hardening suites on PostgreSQL and MongoDB 18/18, login-throttle Redis 3/3, rate-limit Redis store 2/2, Redis cache driver 6/6, AI checkpoint stores on PostgreSQL 4/4 and Redis 3/3 (new live specs), herald RabbitMQ direct reply-to and reconnect 2/2 (new live spec), queue on Redis 133/133. Not run: the auth `postgres/token-models` suite (testcontainers only; no local-env variant), DNS pinning against a real rebinding resolver (`safeFetch` uses `dns.lookup`, so a local resolver cannot be injected cheaply; the unit spec drives a rebinding lookup stub), MongoDB nested-update validation under `strictMode`, `restore`/`upsert` with global scopes and the template OTP `atomic()` filters on PostgreSQL (no live spec exists for them).

### T-033 [decision] Captured messages: text-only `content` for multipart messages

- Source: security and performance audit of 2026-11-11.
- What and why: with `captureMessages`, a multipart message stores its parts flattened to JSON in `content` and the
  original parts in `contentParts`, so attachments are stored twice and every turn re-reads them.
- Evidence: `packages/ai/src/agent/agent.ts:2759` (`captureMessages`);
  `packages/ai/src/contracts/result/execution-report.type.ts:17-24` (documented shape).
- Options: (a) `content` holds only the text parts when `contentParts` is set (documented shape change, minor with an
  upgrade note); (b) the same in the next major; (c) keep the shape.
- Recommendation: (b), unless no app reads `content` of multipart messages, then (a).
- Acceptance: the chosen shape with specs, docs and an upgrade note; session restore still rebuilds messages.
- Status: open (6.0). 5.54.0 ships no shape change; the change is planned for the next major.
- Owner decision (2026-11-16): option (b), the shape change in the next major. Not in 5.54.

### T-042 [feature] ORM hydration hot path

- Source: security and performance audit of 2026-11-11.
- What and why: per hydrated row the model resolves its driver twice, allocates `events` and `loadedRelations`
  eagerly, captures every string to restore undeclared date strings, and PostgreSQL sets one `WeakMap` entry per row
  for column types. Making `events`/`loadedRelations` lazy changes the model's own keys, so it needs care.
- Evidence: `packages/cascade/src/model/methods/hydration-methods.ts:14-39`; `packages/cascade/src/model/model.ts:668`,
  `:684`, `:707`; `packages/cascade/src/drivers/postgres/postgres-driver.ts:339`, `:736`, `:1846`.
- Acceptance: date keys computed once per model class; driver resolved once per result set; column types attached
  once per result; lazy `events`/`loadedRelations` only if serialisation and own-key specs stay identical; specs.
- Status: open. 5.54.0 ships date keys computed once per class, the driver resolved once per result set (`Model.hydrate(row, driver)`), and PostgreSQL column types attached once per result. Left for 6.0: lazy `events` and `loadedRelations`. Both are public enumerable own fields (`packages/cascade/src/model/model.ts:709`, `:725`), so a lazy version drops them from `Object.keys` and spread; keeping them as own keys saves nothing. `packages/cascade/src/model/model-own-keys.spec.ts` pins the current own keys, JSON and snapshot output for that change.

### T-047 [feature] Validation: synchronous rules where possible (next major)

- Source: security and performance audit of 2026-11-11.
- What and why: every rule and mutator is `async` and the public types require promises, so each field pays microtask
  hops per rule. A sync path needs `MaybePromise` types and explicit error ordering, which breaks plugins that call
  `rule.validate(...).then(...)`.
- Evidence: `packages/seal/src/types/rule-types.ts:47`; `packages/seal/src/types/mutator-types.ts:16`.
- Acceptance: rules/mutators typed `T | Promise<T>`, built-in rules sync, errors collected per index so their order
  does not depend on timing; specs; upgrade guide.
- Status: open (next major). 5.54.0 ships only the non-breaking part: rule and mutator loops skip `await` when a rule returns a non-promise, and the public types are unchanged. Left for 6.0: `MaybePromise` rule and mutator types, synchronous built-in rules, per-index error collection, and the upgrade guide.

### T-100 [bug] `warlock generate.typings` reported to hang on Windows

- Source: application upgrade report of 2026-11-12 (Windows 11, Node 24.15.0); the same report says it happened before
  and after 5.53.
- What and why: on Windows, the package scripts that run `warlock generate.typings` (the typecheck and the build) stop
  at that step. The team typechecks with `tsc --noEmit` directly and builds without the step. No further detail came
  with the report. Not confirmed from the source: the command does not reach the supervisor code fixed in 5.53.1
  (T-095). It runs `filesOrchestrator.initializeAll()`, `typeGenerator.generateAll()` and the connectors' typings
  (which fork the route-registration child and run web's `build.typings` hook). The scaffolded `recover()` call runs
  only in `Application.onValidateBoot`, which `generate.typings` never runs. Every step on the path is bounded or
  shared with paths that work on the reporting machine (`warlock build` and `warlock dev`), and a successful run ends
  through `exitAfterFlush(0)`, so a lingering handle cannot keep it open.
- Evidence: `packages/core/src/cli/commands/typings-generator.command.ts:30-52` (the action);
  `packages/core/src/production/registration-child-runner.ts:108-124,153-156` (timeout and restart on progress);
  `packages/core/src/cli/cli-commands.manager.ts:52,326` (`exitAfterFlush`);
  `packages/web/src/build/contribution.ts:382-411` (web's `typings` hook);
  `packages/web/src/build/load-web-build-config.ts:70` (`loadWebBuildConfig`);
  `packages/core/src/dev-server/type-generator.ts:51` (`listRouteLocaleKeysForTypeGeneration`);
  `packages/core/src/generations/features/process.feature.ts:27` (the scaffolded `recover()` call).
- Candidate causes, most likely first:
  1. The registration child is slow and the command prints nothing while it waits. The same app needed a 180-second
     limit for route registration (T-098), the limit now restarts on every module, so with a raised limit the total
     time is unbounded, and the child's output is shown only on failure. A run of several minutes with no output reads
     as a hang.
  2. Web's `build.typings` hook, which only `generate.typings` runs. `loadWebBuildConfig()` bundles `src/config/web.ts`
     with its app imports and imports the result in the CLI process; app code that runs at import (a database or cache
     client, a top-level await) can block it there. `warlock build` loads it too, so this ranks lower.
  3. `listRouteLocaleKeysForTypeGeneration()` imports `@warlock.js/web/build` into the CLI process. `warlock dev`
     does the same, so it is the least likely.
- How to settle it on a Windows machine, in the app:
  - Watch which files change. `generateAll` writes `.warlock/typings/*.d.ts`; web's hook writes
    `.warlock/typings/web-routes.d.ts` last. If the first group updates and the last never does, the hang is in the
    connector step. In Task Manager, a second `node.exe` child with CPU time still moving means the registration child is
    still importing (candidate 1).
  - Run `set WARLOCK_ROUTE_REGISTRATION_TIMEOUT_MS=30000` and then `npx warlock generate.typings`. A timeout error that
    names a module confirms candidate 1.
  - Run `node --inspect node_modules/@warlock.js/core/bin/warlock.js generate.typings`, attach the Chrome DevTools
    inspector, pause after a minute and read the stack. Or preload
    `--import data:text/javascript,setInterval(()=>console.error(Date.now(),process.getActiveResourcesInfo()),10000)`
    to print what the process is waiting on: a `ChildProcess` or `Pipe` points to candidate 1, a `TCPWrap` points to
    app code in candidate 2.
- Acceptance: the cause is identified on a Windows machine and either fixed with a spec (or, for candidate 1, the
  command prints progress and the child's output while it waits), or closed as an app-side import.
- Status: open (partly). 5.54.0 adds stage progress, a 15-second heartbeat, `WARLOCK_DEBUG_TYPINGS=1` with live child output, and a child-process spec. The cause is not found in source; it still needs a run on a Windows machine (the steps above).
- Owner decision: none; needs someone with a Windows machine to run the steps above.

### T-120 [bug] Windows CI: the development e2e test times out waiting for a hot update

- Source: main CI, Windows workflow, 2026-11-14 and 2026-11-16 (runs on commits with no web change also failed).
- What and why: `packages/core/tests/integration/e2e/web-development.test.ts` ("development regression: shared") fails on
  Windows about one run in four: `waitFor {"selector":"h1","text":"Revision 2"}` or `{"selector":"button","text":"Count 1"}`
  times out after 30 s, so an edit is not reflected in the browser in time. A re-run passes. Each failure emails the owner
  and makes main look red after a release.
- Evidence: Windows job logs of runs on f1af13d90 (2026-11-14), df75c43e5, ba5bf3e6a and 9c57b53a9 (2026-11-16); the
  evidence screenshots the test writes under `.warlock/e2e/web-development/shared/run-*`.
- 2026-11-20 (5.61.0 release commit fb11c741e, Windows run 44621635918): 4 of 4 attempts failed in this file: "shared"
  timed out on "Count 1" (twice) and "Revision 2", and "development regression: identifiers" failed twice with
  `expected undefined to be '_R_16_'` (an input's `dataset.hookId` read right after a click, before hydration set it).
  The identifiers failure had not been seen before. The 5.61.0 runtime diff touches no client or dev hot-update code,
  and the file passes 3 of 3 on Linux. Both failures point to slow hydration on the Windows runner. The workflow
  uploads no artifacts, so no browser console was available: upload `.warlock/e2e` on failure first.
- Acceptance: the cause is named (file-watch latency on Windows, a missed update, or the wait itself); the test passes in
  20 consecutive Windows runs, or waits on the update event instead of a fixed timeout; the identifiers checks wait for
  hydration before reading `dataset` values.
- Status: 5.64.0: the test waits for React hydration (`__reactProps$`) before clicking and reading `dataset`, polls the server for the new revision before the browser wait, and `windows.yml` uploads `.warlock/e2e` on failure. The 5.71.0 [Windows run](https://github.com/warlockjs/framework/actions/runs/49375786878) on `853ca50b0` timed out at Revision 2. The server logged an SSR reload but the browser log lacked the second hot update. The retry passed, as did [the release commit](https://github.com/warlockjs/framework/actions/runs/49389813893). Keep watching for 20 consecutive green runs. 5.76.0 release commit `9971c0503` (Windows run 50417636857, attempt 1, 2026-12-19): `#layout-revision` text "1" timed out; the page's Vite HMR WebSocket failed at load with `net::ERR_NO_BUFFER_SPACE` on the runner and the `localhost:5173` fallback was refused, so no hot update reached the page. Attempt 2 passed. Checked against the 5.76.0 e2e change (child-target auto-attach): the page itself is never paused and the test page has no iframes.

### T-255 [feature] Rebuild the docs site on our own framework with a new design (later)

- Source: owner, 2026-12-08. Do not start until the owner says so.
- What: the docs site is Astro + Starlight. Rebuild it on Warlock.js itself (the framework's web layer, SSR/static output
  served from `public_html` or the app server), with a new, modern design, and keep every URL (`/v/latest/...`, `/v/v4/...`,
  `llms*.txt`, `release-notes.json`, `og.png`, changelog) working.
- Next step: inventory what Starlight provides today (search, versions, sidebar, MDX components, mermaid, llms generation,
  changelog generator) and decide which become framework features; design mock-ups for the owner; migration plan for
  `docs/src/content`.
- Acceptance: written plan and design approved by the owner before any code.
- Status: open, later.
