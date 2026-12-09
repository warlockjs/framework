# Open tasks

Open work for the framework repository. Finished entries move to `tasks.completed.md` (newest first).

## Owner decisions waiting

- Go-to-market (2026-11-27, `marketing/strategy/GTM-6-MONTH.md` sec 14): name of the starter repo (T-240); about $44/month
  for Postiz Cloud + Hashnode Pro from 2027-01-04; the Show HN slot (Mon 2027-01-25 02:05 Cairo or Tue 01-26 16:00);
  the owner's top 10 Facebook groups and a native Arabic reviewer by 2026-12-10.
- T-206: drop the `impact of` block from `scry --search` and close the task (recommended), or set new bars and re-measure.
- Next-major items (T-007, T-009, T-033, and the 6.0 halves of T-042 and T-047) wait for 6.0.
- Parked until an app asks: T-171, T-196, the streaming half of T-183. Windows-only items (T-100, T-180, T-120) need a
  Windows machine or Windows CI runs.

- T-254: the `warlock.js.org` redirect needs a Cloudflare rule (see the entry); say who has Cloudflare access for that zone.

## Next release

- 5.68.0 (minor, in progress): one release carrying everything open — T-254 (domain move to warlockjs.dev, code already
  in the tree) and T-256..T-260 (the 2026-12-09 token-overhead findings). Owner asked for a single release and a mail when
  it is out (2026-12-09). 5.67.1 was dropped in favour of this one.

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

### T-256 [feature] `defer` on a tool, carried to Anthropic's native tool search

- Source: finding 1 of the page above. Verified: `packages/ai-anthropic/src/utils/to-anthropic-tools.ts:22` sends only
  `name`, `description`, `input_schema` per tool, so no tool can be deferred; `@anthropic-ai/sdk` 0.129.0 (the installed
  version) carries `Tool.defer_loading` and `tool_search_tool_bm25` / `tool_search_tool_regex` on the **GA** Messages API
  (`resources/messages/messages.d.mts:2524,2697`), so no `betas` flag is needed.
- What: a per-tool `defer` option on `ai.tool()` / `ToolConfig`, as one vendor-neutral switch:
  - Anthropic: map `defer: true` to `defer_loading: true` and add a tool-search tool (`bm25` default, `regex` opt-in) when
    any attached tool is deferred.
  - Every other adapter: deferred tools are withheld from the request and served through the framework's own
    `ai.catalogue()` search/call pair (`packages/ai/src/tool/catalogue.ts`), which already exists and already hides tools
    behind `tool_search` / `tool_call`. The option becomes the single front door; the catalogue stays for callers that want
    lazy loaders and custom ranking.
- Watch out: Anthropic rejects `cache_control` on a deferred tool, and `packages/ai-anthropic/src/model.ts:1190` puts the
  tools cache marker on the **last** mapped tool. The marker must move to the last non-deferred tool, and deferred tools must
  sort after the non-deferred ones so the cached prefix stays stable. `server_tool_use` / `*_tool_result` replay already
  handles search blocks (`packages/ai-anthropic/src/utils/provider-blocks.ts`); `tool_search_tool_result` needs to join the
  known block types.
- Acceptance: specs for the mapping, the marker placement and the non-Anthropic fallback; the reporting app's 87-tool list
  measures at or below its 23-listed-tool figure; `define-ai-tool` and `use-web-and-http-tools` skills plus the tools guide
  document `defer`; CHANGELOG entry.
- Status: open (owner approved the unified-option shape, 2026-12-09).

### T-257 [bug] The skills catalog is prepended to the system prompt, breaking the cache

- Source: finding 2 of the page above. Verified: `packages/ai/src/agent/agent.ts:1021-1038` (`injectSkills`) builds
  `${catalog + preloaded bodies}\n\n${systemPrompt}` and rewrites the leading system message, so the catalog sits in front of
  the developer prompt. `packages/ai-anthropic/src/model.ts:1016-1022` emits the system prompt as **one** text block with one
  `cache_control` marker, so any catalog edit invalidates the whole system prefix (and the thinking after it on models that
  keep thinking blocks). Measured cost: 1,191 tokens per call for 10 skills at full description, 731 with first sentences,
  117 with names only.
- What:
  - Put the catalog **after** the developer's system prompt (new default, opt-out for the old order), and emit the stable
    prompt and the catalog as two blocks so the cache breakpoint lands between them.
  - Freeze the catalog for the life of a run; deliver later changes as a message at the end of the conversation rather than
    a prefix rewrite.
  - A `catalogDetail: "full" | "summary" | "names"` option on `SkillsConfig`
    (`packages/ai/src/skills/contracts/skills-config.type.ts`), default `"summary"` (first sentence).
- Acceptance: specs for placement, the frozen catalog and the three detail levels; a cache spec showing a catalog edit no
  longer changes the system prefix before the breakpoint; skills guide and CHANGELOG updated.
- Status: open.

### T-258 [feature] Retire a loaded skill's body from the history

- Source: finding 3 of the page above. Verified: a `loadSkill` result is an ordinary tool message and is resent on every
  later trip; two skills loaded on call 5 cost 17,720 tokens over calls 5-8 (679 and 3,751 tokens per later call). The
  framework already owns history rewriting — `packages/ai/src/agent/context-editing.ts` replaces old tool results with a
  placeholder and keeps an `exclude` list — so this is ours to do.
- What: a retention rule under the `skills` option: drop a skill body that has not been used for N turns, replace it with a
  one-line note naming the skill and how to reload it, and drop the thinking blocks after the edit point (Anthropic's rule).
- Watch out: the economics only work when the cache has already expired — rewriting history pays the cache-write price for
  everything after the edit. The page's break-even is about 19 x H / S later calls (H = history tokens after the skill,
  S = skill tokens), so the rule must be off by default and must check the cache age before editing, exactly as the existing
  context editing does with its token trigger.
- Acceptance: specs for the trigger, the stub text, the thinking drop and the "cache still warm ⇒ do nothing" case; a
  measured before/after on a 4-turn fixture in the skills guide; CHANGELOG entry.
- Status: open.

### T-259 [bug] Tool-result clearing can delete a loaded skill's body

- Source: finding 4 of the page above. Verified: `packages/ai/src/agent/context-editing.ts:110,130` honours
  `clearToolResults.exclude`, and `nativeContextEditingHint` (line 78) forwards it to Anthropic's `clear_tool_uses`
  `excludeTools`, but nothing adds `loadSkill` to that list, so an early skill read is among the first results cleared and
  the member has to read the skill again.
- What: when the `skills` option is set, add the skills library's tool names (`loadSkill`, and `saveSkill` when a review
  gate is set) to the clear-exclude list by default, both for the framework edit and the native hint. A caller's explicit
  `exclude` is merged, not replaced; an opt-out flag for callers that want skills cleared.
- Acceptance: a spec per path (framework edit, native hint) showing `loadSkill` survives clearing; the context-editing guide
  states the default; CHANGELOG entry.
- Status: open.

### T-260 [feature] Prompt composition in the run report

- Source: finding 5 of the page above. Verified: reports carry input / output / cache-read / cache-write per trip and no
  breakdown; `ai.measure` can count the parts but needs the inputs rebuilt by hand, and the skills `loaded` / `used`
  analytics events carry no size (`packages/ai/src/skills/contracts/skills-config.type.ts`, `SkillAnalyticsEvent`).
- What: an option that counts the fixed parts (tool definitions, system prompt) once per session and reports them, plus the
  per-trip history size and the name and token size of each loaded skill. Anthropic's token counter is free, and the adapter
  already exposes `countTokens` (`packages/ai-anthropic/src/model.ts:450`).
- Acceptance: a spec asserting the breakdown sums to the reported input tokens within the estimator's tolerance; devtools AI
  section and the observability guide show the composition; `loaded` / `used` events carry `tokens`; CHANGELOG entry.
- Status: open.

### Other observations from the same page (no task yet)

- Anthropic's `web_search` definition costs 2,530 tokens and `web_fetch` 760 — about a third of that app's default tool list.
  Nothing to fix in the framework; T-256 is the lever.
- One MCP server with 15 tools added 5,623 tokens, and the next call wrote 44,722 cache tokens and read none. Worth a repro
  on our side once T-256 lands (deferred MCP toolsets).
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
- Status: 5.64.0: the test waits for React hydration (`__reactProps$`) before clicking and reading `dataset`, polls the server for the new revision before the browser wait, and `windows.yml` uploads `.warlock/e2e` on failure. Not yet checked on Windows: watch the next Windows runs (20 green runs closes it).

### T-254 [chore] Move the documentation site to warlockjs.dev

- Source: owner, 2026-12-08.
- What: every `warlock.js.org` address in this repository now reads `warlockjs.dev` (docs config, create-warlock final
  success note and starter app, core release-notes URL and trusted host, grimoire codes link, package homepages, READMEs,
  skills). The site builds with `pnpm run build` in `docs/` and is copied into `/home/warlockjs/public_html` by
  `docs/scripts/deploy-public-html.sh`. The GitHub Pages deploy job and `docs/public/CNAME` were removed.
- Owner decision (2026-12-09): **no redirect for now.** `warlock.js.org` stays as it is and keeps serving its last
  build; the js.org zone is not ours to manage and the owner wants the new domain proven first. Revisit only when the
  owner asks. Consequence, accepted: the Pages deploy job is gone, so `warlock.js.org/release-notes.json` freezes at
  5.67.0 and `npx warlock release-notes` on cores up to 5.67.0 stops seeing newer releases. Cores from this release on
  read the new domain.
- Still open:
  - Update the repository homepage link on GitHub to the new domain (the issue template's contact link already reads
    `https://warlockjs.dev/`).
  - `.github/workflows/release.yml:119,288` still set `git config user.email "release@warlock.js.org"`. Left alone on
    purpose while the old domain stays alive — it is only the release commit's author identity and is never delivered.
- Acceptance: `npm create warlock` ends with `https://warlockjs.dev`; the site renders from `public_html`; no
  `warlock.js.org` address in shipped code or docs (historical CHANGELOG text excepted).
- Status: code and CHANGELOGs changed, site deployed from `public_html`, shipping in 5.68.0.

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
