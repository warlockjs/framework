# Open tasks

Open work for the framework repository. Finished entries move to `tasks.completed.md` (newest first).

## Owner decisions waiting

- Go-to-market (2026-11-27, `marketing/strategy/GTM-6-MONTH.md` sec 14): name of the starter repo (T-240); about $44/month
  for Postiz Cloud + Hashnode Pro from 2027-01-04; the Show HN slot (Mon 2027-01-25 02:05 Cairo or Tue 01-26 16:00);
  the owner's top 10 Facebook groups and a native Arabic reviewer by 2026-12-10.
- T-263: rule 951240 is now disabled for warlockjs.dev and 33 of the 40 dark pages are back. Seven still answer 403
  from two sibling rules, 952100 and 953100, on the testing, request-tracing and integration-test guides. Adding those
  two ids to the same per-domain file was refused by the session's permission system, so the owner runs it or grants
  the permission; the entry has the exact two lines.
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
- T-289: the npm publish token expires on 2026-12-30. Renew it (or move to npm trusted publishing) before the next
  release after that date; the entry has the steps.
- T-272: the e2e whole-run budget (`timeoutMs`, default 120 s) hides the new `buildTimeoutMs` default (also 120 s).
  Leave it documented, or derive the run budget from the phase budgets? Recommendation: derive it.
- T-206: drop the `impact of` block from `scry --search` and close the task (recommended), or set new bars and re-measure.
- Next-major items (T-007, T-009, T-033, and the 6.0 halves of T-042 and T-047) wait for 6.0.
- Parked until an app asks: T-171, T-196, the streaming half of T-183. Windows-only items (T-100, T-180, T-120) need a
  Windows machine or Windows CI runs.

## Next release

**Release plan (proposed 2026-12-18; owner's go-ahead 2026-12-18, T-313 adopted, 5.74.0 in progress).** Two minors instead of one, so the bug fixes
apps are waiting on do not wait for the profile, and each release carries its own measured before/after table from
the T-310 bench (`findings/v5.73-repro/t310-bench/`).

- **5.74.0, fixes and quick wins (no profile needed), in this order:** T-313 rule and check first (the config work
  follows it); the T-310 bench moved into the repo and the 5.73.0 "before" table recorded; T-301 + T-312 logging;
  T-315 brotli window fix plus the quality and window keys; the profile quick wins T-317, T-318, T-319, T-320;
  T-304 + T-314 config keys; bugs T-295, T-296, T-297, T-298, T-299, T-300, T-311; T-302, T-303, T-305; T-316 skill
  updates; then one verify pass, the "after" table in the release notes, release. Expected on default settings: about
  35% less CPU on JSON routes, about 28% on cache hits, about 50% on streamed brotli pages (estimates in T-310).
- **5.75.0, request-path speed:** the rest of the router and handler pipeline (Request/Response objects per
  request, hook chain, config reads; target about 40 us of today's 127); global hooks and per-feature costs; the hydration payload; before/after table.
  Target: JSON routes about 80-100 us and cache hits about 100-120 us, about 3x today's capacity per core.
- **Separate, later:** T-309 client-rendered mode (design page first).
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
- Status: 33 of 40 pages fixed and live. The last 7 wait on the two extra rule ids.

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
- Status: open. Suggested order: core and web first (they run per request), then the rest by package.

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
- Status: open, low priority; take with 5.75.0.

## From the 2026-12-18 Zawagel hard-coded values page (5.73.0)

Source: https://claude.ai/artifact/JtHogRTW4A2Y9LuHP3Bm7H ("Warlock.js Hard-Coded Values"), written by the Zawagel
beta app session (`/home/zawagel/zawagel-warlock`, repro files in its `docs/findings/repro/`). Claude checked every
citation against 5.73.0 on 2026-12-18; all match. Its finding 1 (`public/` files fixed at 300 s) is T-304; the page's
failing vitest spec for it is the regression test T-304 should ship.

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
- Status: in progress for 5.74.0.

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
- Status: open. Do it with T-304 so all of these ship under one rule.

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
- Status: open.

## From the 2026-12-17 Crafted Internet findings page (5.73.0)

Source for T-295..T-308: https://claude.ai/artifact/T7XeL6uAsSEkfQDzEBwJs6 ("Warlock 5.73 Findings"), written by the
`crafted-v2-wjs` app session (Crafted Internet rebuilt as one Warlock app, compared with its Next.js 14 version). It
replaces that session's two earlier pages. Claude checked every citation against the 5.73.0 checkout on 2026-12-17
and ran the P3 and B4 repros (Node 22.23.4); the P3 and U3 scripts are in `findings/v5.73-repro/` (git-ignored, on
this server), run with `./node_modules/.bin/tsx <script>` from the repo root. Four corrections (B2, U3, P1, M1) were
sent to the app session the same day. The page's IDs are kept in each title.

**Proposed scope of the next minor (recommended 2026-12-17, not started):** T-295..T-305, plus T-311 and T-312 found by T-310 on 2026-12-18. T-306, T-307 and
T-308 were closed by the owner on 2026-12-18.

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
- Status: open. Confirmed in the code path; the app repro was not rebuilt here.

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
- Status: open.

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
- Status: open.

### T-298 [bug] Test request helpers cannot reach a host-routed site (B4)

- What: in a multi-site app, `testGet(path, { headers: { host: "admin.localhost" } })` reaches the default site
  (404): the helpers use `fetch`, which always sends the URL's host and drops a `Host` header.
- Evidence: `packages/core/src/tests/test-helpers.ts:56` onward (`sendRequest`).
- Repro (run 2026-12-17, Node 22.23.4): a `node:http` server echoing `req.headers.host`, fetched with
  `headers: { host: "admin.localhost" }`, answers `127.0.0.1:<port>`.
- Fix: a `site` / `host` option on the helpers, sent through `node:http` (or an undici dispatcher) so the header
  survives. The app's workaround is its own `node:http` helper.
- Status: open.

### T-299 [bug] A root-relative sitemap image URL turns `/sitemap.xml` into a 500 (B3)

- What: a page sitemap supplier returning `images: [{ loc: "/assets/work/olfa.webp" }]` fails the whole sitemap.
- Evidence: `packages/sitemap/src/normalize-entry.ts:118` throws `image loc must be an absolute HTTP(S) URL`; the
  sitemap is built with a `baseUrl` already (`packages/web/src/sitemap/site-sitemap.ts:164-169`).
- Fix: resolve root-relative image URLs against the sitemap's `baseUrl`; an entry that still fails is dropped with a
  warning instead of failing the document. Spec in `packages/sitemap`.
- Status: open.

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
- Status: open. The page's suggested fix (apply the global sort) is wrong; the app session was told.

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
- Status: open.

### T-302 [feature] Inline the `web.fonts` `@font-face` CSS instead of a second blocking stylesheet (P4)

- Evidence: `packages/web/src/fonts/prepare-fonts.ts:174-181` (`document.stylesheetUrl`),
  `packages/web/src/server/render-page.ts:1431`, `packages/web/src/components/head.ts:132`. The live file was 497
  bytes with Brotli, cached for a year: one extra blocking request on a first visit.
- Fix: below a few KB, emit the rules as a `<style>` carrying the page nonce; keep the file for large sets.
- Status: open.

### T-303 [feature] `web.fonts`: a `stretch` descriptor, with fallback metrics measured at that width (P5)

- Evidence: `WebFontFace` (`packages/web/src/fonts/types.ts:10-21`) has no stretch field; the descriptor string is
  built from weight, style and unicode-range only (`packages/web/src/fonts/prepare-fonts.ts:124-126`). The Next.js
  site declares `font-stretch: 125%`.
- Fix: `stretch` accepting a percentage or a range (`"75% 125%"`), validated like `weight`. The metric-matched
  fallback must use the metrics at that width (the default instance is narrower), or the fallback still shifts.
- Status: open.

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
- Status: open.

### T-305 [feature] An option for `modulepreload` fetch priority (P7)

- Evidence: `packages/web/src/components/head.ts:77-84` renders the hydration `modulepreload` links with no
  `fetchPriority`; the app wraps `<Head />` and clones each link to add `fetchPriority="low"`.
- Fix: `web.scripts.preloadPriority` (or a `<Head>` prop). Default unchanged: low priority delays interactivity.
- Status: open.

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
- Status: profiled; T-315 and T-317..T-320 are the findings. The rest of the pipeline (Request/Response objects,
  hooks, config reads) is 5.75.0 work.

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
- Status: open.

### T-317 [bug] Every Warlock route makes Fastify build an "already sent" error

- Source: T-310 profile, 2026-12-18. 12.7 us of 162 us per JSON request (about 8% of the main thread).
- What: the handler registered for each route ends with `return output || response.baseResponse;`
  (`packages/core/src/router/router.ts:1275-1279`). The reply was already sent, so Fastify's promise handling calls
  `reply.send(value)` again (`fastify/lib/wrap-thenable.js:47-60`), which constructs `FST_ERR_REP_ALREADY_SENT`
  with a stack trace and hands it to its log controller (`fastify/lib/reply.js:176-179`).
- Fix: return `undefined` when `reply.sent` is true (or `return reply`); spec: a route answering through
  `response.success()` produces no `FST_ERR_REP_ALREADY_SENT` (spy on the log controller or count error creation).
- Status: open. Goes into 5.74.0.

### T-318 [feature] Cheaper request ids

- Source: T-310 profile. About 20 us per request: the field default `public id = Random.string(32)`
  (`packages/core/src/http/request.ts:341`) draws crypto random values per call through `@mongez/reinforcements`
  (`getRandomValues` -> `randomFillSync`, about 12 us), then `resolveRequestId` (`request.ts:392-416`) reads
  `config.key("http.requestId")` on every request and `claimRequestId` keeps a `WeakRef` per request in a map.
- Fix: generate the id lazily or with `crypto.randomUUID()` (pooled entropy, well under 1 us), read the config once
  per process like `getRequestLogConfig()`, and track in-flight ids without a `WeakRef` per request. Keep the id
  format documented if anything depends on its length.
- Status: open. Goes into 5.74.0.

### T-319 [bug] Reading a missing cookie throws and catches a `SyntaxError`

- Source: T-310 profile. About 25 us per page request (10% of a cache hit): `looksAuthenticated`
  (`packages/web/src/server/page-cache-eligibility.ts`) reads session cookies a guest does not have, and
  `decodeCookieValue` (`packages/core/src/http/request.ts:693-703`) runs `JSON.parse(undefined)`, which throws.
- Fix: return the value unchanged when it is not a string, and skip `JSON.parse` unless the string starts like JSON;
  spec for a missing cookie, a plain string and a JSON cookie.
- Status: open. Goes into 5.74.0.

### T-320 [feature] The memory cache clones each entry twice per read

- Source: T-310 profile. About 10 us per page-cache hit: `memory-cache-driver.get` clones the entry
  (`packages/cache/src/drivers/memory-cache-driver.ts:23-34`, `:467`), then `parseCachedData` in the base driver
  clones it again with `structuredClone`.
- Fix: clone once; let read-only callers such as the page cache read frozen entries without a clone.
- Status: open. Goes into 5.74.0.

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
- Status: open.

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
- Status: open. Fits the same change as T-301.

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
- Status: open. The renewal is the owner's step; the tooling step is ours.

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
