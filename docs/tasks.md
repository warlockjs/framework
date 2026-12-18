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
- T-328 (Zawagel 5.74 report, 2026-12-18): per-site fonts are planned in the single 5.76.0 release (2026-12-19); the
  owner has not said yes or no to fonts explicitly.
- Next-major items (T-007, T-009, T-033, and the 6.0 halves of T-042 and T-047) wait for 6.0.
- Parked until an app asks: T-171 (item 7 now T-328, asked by a second app), T-196, the streaming half of T-183. Windows-only items (T-100, T-180, T-120) need a
  Windows machine or Windows CI runs.

## Next release

**5.75.0 shipped 2026-12-18** (release commit `9657c2c3d`, publish run 50307779425; T-289, T-322..T-326 and the
request-path half of T-321 in `tasks.completed.md`). 5.74.0 shipped earlier the same day. Both releases carry a
measured before/after table from the request-cost bench (`tools/bench/request-cost`). 5.75.0 against 5.74.0 at `info`:
JSON route 206 -> 138 us, 404 176 -> 109 us, cache hit `br` 247 -> 165 us. The plan's target (JSON 80-100 us, cache
hit 100-120 us) was not fully reached.

- **5.76.0, one release (owner, 2026-12-19: "It will be a single release"; no separate 5.75.1).** Scope: the 5.75.0
  regressions and bugs T-331 (`public/` files: the 11th `close` listener and the per-request Node warning), T-332
  (WL9021 false positive), T-333 (WL1010 once per file), T-335 (e2e `waitFor` any match); T-330 (e2e out-of-process
  iframes: CDP sessions in `cdp.ts`, then auto-attach); T-334 (`responseSchema` for any status, 410/502/504);
  T-328 per-site fonts (taken as in scope with the single release; drop it here if the owner says otherwise);
  T-327 request-path leftovers; T-329 the database-page bench row.
  - Order: each implementer reproduces its finding first (the repro becomes the spec), then fixes it with docs, skill
    and CHANGELOG. Implementer areas that do not share files: core HTTP (T-331), core check tooling (T-332), core
    localization (T-333), core e2e (T-335 and T-330: both in `page.ts`), core response types and OpenAPI (T-334),
    web fonts (T-328), request-path leftovers in core and web (T-327, avoiding the T-331 files), bench (T-329).
  - Then one QA agent: typecheck, lint, format, all tests, workspace gates, docs build, the request-cost bench
    against 5.75.0 from npm (two alternating sessions; `public-file` must be at or below 5.74.0, no
    `MaxListenersExceededWarning` in the server log), release notes with the table, gate run, publish run.
- **After 5.76.0:** T-309 client-rendered (SPA) mode, postponed by the owner on 2026-12-19 (design page first, after
  the owner's three decisions).
- **Dropped:** replacing Fastify (owner, 2026-12-18; see T-310); T-306, T-307 and T-308 (closed 2026-12-18).

- 5.70.1 shipped T-290, T-291, T-292 and T-293 (Codex's review of 5.70.0: the early page-chunk load removed,
  translations of an overtaken page, prefetch streams, scan-cache stamps); see `tasks.completed.md`. T-294 stays open.

- 5.70.0 shipped T-275, T-276, T-277, T-282, T-283, T-284, T-285, T-286 and T-287 (the 2026-12-14 dev-speed page and
  the browser findings of its two reviews); see `tasks.completed.md`. T-278, T-279 and T-280 stay open for a measured
  run on a large app, and T-281 for the owner's pick of the remaining proposals.

- 5.69.0 shipped T-264, T-265 and T-267..T-271 (the 2026-12-11 mentoor.io app findings plus T-269 found while
  checking them); see `tasks.completed.md`. T-266 stays open below: only its loud assertion shipped, the cause is
  still unconfirmed. T-261, T-252 and T-253 did not ride along and stay open.

- 5.68.0 shipped T-254 (docs on warlockjs.dev) and T-256..T-260 (the 2026-12-09 token-overhead findings): deferred tool
  definitions, the skills catalog behind the system prompt, skill-body retention and clear protection, and prompt
  composition per trip (see `tasks.completed.md`). 5.67.1 was dropped in favour of it. T-261 is the follow-up left open.
- 5.67.0 shipped T-246..T-251 (`request.path` pathname only; app findings F1-F5), see `tasks.completed.md`; T-252 and
  T-253 below stay open.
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

## From the 5.75.0 profile (2026-12-18)

Source for T-323..T-326 (shipped in 5.75.0, see `tasks.completed.md`) and T-327: one capped `--cpu-prof` run of a fresh `create-warlock@5.74.0` bench app at `--log warn`
(owner's go-ahead 2026-12-18), 16 connections, 30 s of load over five request types
(`tools/bench/request-cost/profile.mjs`, `analyze-profile.mjs`; profiles in
`~/.cache/warlock-request-cost-bench/profiles/5.74.0-warn/`). Main-thread busy time per request under the profiler:
JSON 146 us, 404 157 us, cache hit 222 us, POST + validation 228 us, hydrated uncached page 647 us. Of the JSON
route, about 21 us is the socket write (`writev`) and 8 us GC; the rest is spread thinly, so each fix below is a few
microseconds and the release takes them all. Line numbers are 5.74.0 `esm/*.mjs` unless a `src` path is given.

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
- Status: open; candidates for the next speed release.

## From the 2026-12-18 Shoof T-041, Shoof 0.2.0 and Zawagel 5.75 pages

Sources: Shoof's "Warlock.js findings · Shoof 0.2.0" (https://shoof.mentoor.io/artifacts/01a28a10-2fa6-7604-b8ff-44dab9300682),
"Warlock.js findings · Shoof T-041" (https://shoof.mentoor.io/artifacts/01a28997-756c-7165-a5ea-27c1d01eefe4,
its U-1, filed unconfirmed) and Zawagel's "Warlock 5.75 Benchmark"
(https://shoof.mentoor.io/artifacts/01a289be-b0eb-71a7-a0f5-edc12128f590). Checked by the framework session on
2026-12-18 against `main` (5.75.0).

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
- Status: open; source confirmed (the local run was dropped: the 5.76.0 implementer reproduces it first).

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
- Status: open, confirmed.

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
- Status: open; source confirmed (the 5.76.0 implementer reproduces it first).

### T-335 [bug] e2e `waitFor({ selector, text })` checks only the first element matching the selector

- Source: Shoof T-041 page, F-5.
- What: `packages/core/src/e2e/page.ts:259` uses `document.querySelector(selector)`; with text on a later match the
  wait times out although the element is visible. Two of Shoof's new scenes failed on it.
- Fix: `querySelectorAll` and pass when any visible match contains the text; regression spec with the text on the
  second match.
- Repro: Shoof's scene on the page; not rerun here.
- Status: open; source confirmed (the local run was dropped: the 5.76.0 implementer reproduces it first).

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
- Status: open, confirmed. Candidate for 5.76.0.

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
- Status: open, cause confirmed. In 5.76.0 (owner, 2026-12-19: one release, no 5.75.1).

## From the 2026-12-18 Zawagel field report (5.74.0)

Source for T-328 and T-329: https://claude.ai/artifact/7foJghEoChj3gpH3EFTKB2 ("Warlock 5.74 on Zawagel"), written by
the Zawagel app session (a two-site app: Arabic children's library + admin, PostgreSQL, about 30 pages). Checked by
the framework session on 2026-12-18: citations match `main`, and the font repro was run on 5.74.0 with the output
quoted below. The report's other finding is information: on pages that query a database and render React (3-15 ms
of CPU each) the 5.74.0 saving of about 0.1 ms per request is within noise; it shows on `public/` files (329 -> 235
us, -29%) and 404s. Release notes should say where the per-request gains show (API routes, cached pages, static
files) and where they do not.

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
- Status: open; proposed for the minor after 5.75.0.

### T-329 [chore] Request-cost bench: an uncached page whose loader queries a database

- Source: Zawagel report finding 1 suggestion.
- What: the bench's uncached page costs 0.6 ms; real pages with database loaders cost 3-15 ms, so readers cannot tell
  what share of their page the framework's per-request cost is. Add a request type with a loader that runs a few
  queries (SQLite or an in-process store, so the bench keeps no service dependency) and show it in release tables.
- Status: open.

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

### T-252 [feature] Font fallback metrics for DejaVu Sans and other Linux defaults

- Source: F2 of https://claude.ai/artifact/3775LgaWC1QPCv7tbdr7yb (2026-12-03); left out of 5.67.0 on purpose.
- What: a Linux desktop whose default sans is DejaVu Sans (or Nimbus Sans, Noto Sans) gets no adjusted fallback face;
  5.67.0 covers only Liberation Sans (the face Arial resolves to). No DejaVu Sans font file is installed on the build
  server, so its metrics could not be measured.
- Next step: install the DejaVu Sans TTFs (regular, bold, oblique, bold oblique) on a machine, measure them with
  `readFontMetrics` (`packages/web/src/fonts/read-metrics.ts`), add a `"DejaVu Sans"` record to `fonts/system-metrics.ts`
  and the `SystemFont` union, and decide whether a `"Helvetica"`/`"Arial"` fallback should also list it (its widths differ
  from Arial's, so it needs its own adjusted face rather than an extra `local()` source). Alternatively accept a custom
  `{ family, local, metrics }` fallback entry.
- Acceptance: a spec with the measured record; the fonts guide lists the new name; the generated CSS carries one adjusted
  face per fallback.
- Status: open.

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
  7. Per-site or per-theme font preload by family name (`fontPreload: string[]` or a request-scoped helper). Today one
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
- Status: 5.64.0: the test waits for React hydration (`__reactProps$`) before clicking and reading `dataset`, polls the server for the new revision before the browser wait, and `windows.yml` uploads `.warlock/e2e` on failure. The 5.71.0 [Windows run](https://github.com/warlockjs/framework/actions/runs/49375786878) on `853ca50b0` timed out at Revision 2. The server logged an SSR reload but the browser log lacked the second hot update. The retry passed, as did [the release commit](https://github.com/warlockjs/framework/actions/runs/49389813893). Keep watching for 20 consecutive green runs.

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
