# Changelog — @warlock.js/ai

All notable changes to `@warlock.js/ai` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). `@warlock.js/*` packages are released in lockstep — every package shares the same version number, so a version below may list only the changes that affected this package.

## 5.68.0 - 2026-12-09

### Fixed

- **The skills catalog no longer breaks the system-prompt cache.** The catalog (and any preloaded skill bodies) now sits behind the developer's system prompt as its own block, built once per run and frozen for it, instead of in front of it. The agent passes the two parts as the new `ModelCallOptions.systemBlocks`, so an adapter with prompt caching can place the cache breakpoint between them and a catalog edit leaves the cached prefix alone. `skills({ catalogPlacement: "before" })` restores the old order.
- **Skill bodies survive tool-result clearing.** With a `skills` option, `loadSkill` (and `saveSkill` with a `review` gate) are added to `contextEditing.clearToolResults.exclude` on both the client-side edit and the native hint, merged with the caller's own list rather than replacing it. `skills({ protectFromClearing: false })` opts out.
- `ai.measure` places the skills catalogue behind the system text, as the agent now sends it; `catalogPlacement` (the option, or the library's setting) restores the catalogue-first order.

### Added

- `defer: true` on a tool (`ToolConfig.defer`) keeps its definition out of the request until the model looks it up. An adapter advertising `capabilities.deferredTools` handles it natively; for every other model `resolveDeferredTools(tools, { native })` withholds the deferred tools and serves them through the `ai.catalogue()` `tool_search` / `tool_call` pair.
- `agent({ promptComposition: true | { charsPerToken } })` adds `trip.composition` to every trip: `tools`, `system`, `history`, `skills` (`{ name, tokens }` per loaded body), `total` and `source`. Tools and system are counted once per session with the model's own `countTokens` when it has one, estimated otherwise; history and skill sizes are estimates. New types `PromptComposition` and `PromptCompositionSkill`.
- `skills({ catalogDetail: "full" | "summary" | "names" })` sets how much of each description the catalog carries. Default `"summary"` (the first sentence), which shortens the catalog text for descriptions of more than one sentence; set `"full"` for the previous text.
- `skills({ retention: { afterTurns, cacheTtlMs? } })`, off by default, replaces a loaded skill body the assistant has not referred to for `afterTurns` turns with a one-line reload note and drops the thinking blocks after the edit. It does nothing while the prompt cache is still warm.
- The skills `loaded` analytics event carries `tokens`, the estimated size of the body (`SkillAnalyticsEvent.tokens`).
- `ModelCallOptions.systemBlocks`, `ModelCapabilities.deferredTools`, `SkillsContract.settings`, `withExcludedTools`, `retireUnusedSkillBodies` and the `LOAD_SKILL_TOOL_NAME` / `SAVE_SKILL_TOOL_NAME` constants.

## 5.65.0 - 2026-11-26

### Fixed

- The `pii` guard's `credit-card` category redacts only Luhn-valid card numbers of 13 to 19 digits, with spaces or hyphens only between digits. Order, listing and reference numbers of the same length stay visible, and the space after a card number is no longer swallowed by the mask.

## 5.60.0 - 2026-11-19

### Added

- `Usage` gains optional `audioInputTokens` and `textInputTokens`.
- `fallbackModel()` answers carry `fallbackAttempts`, and `AgentReport.fallbackTrips` counts trips answered after a failover (both absent when not applicable).

## 5.54.0 - 2026-11-16

### Added

- `ai.guardrail` has a `toolResult` phase. Detectors listed under `toolResult` run on what a tool returned (a string as is, anything else as JSON) before the model reads it, which is the usual path for indirect prompt injection from fetched pages and files. `block` fails that tool call with a `GuardrailViolationError` (phase `"toolResult"`), `redact` replaces the result data with the rewritten text, and `flag` records the match. `toolNames` scopes it like the `tool` phase. `GuardrailPhase` gains the `"toolResult"` value.
- `ai.guardrail({ wrapToolResults: true })` wraps each successful tool result in `<untrusted-tool-result tool="name">…</untrusted-tool-result>` so the model is told it is data, not instructions (a closing tag inside the data is neutralised). It works with or without `toolResult` detectors.
- `fallbackModel` takes `alsoRetryOn` (a code list or predicate) that adds failover reasons on top of `retryOn` or the default set. `isDefaultFallbackRetryable(error)` and `DEFAULT_FALLBACK_RETRY_CODES` are exported so a custom `retryOn` predicate can compose with the standard failover instead of copying the list.
- Snapshot stores may implement `markPending(runId, pending)`, which sets the `pending` field of the stored snapshot in place. The `memory`, `pg` (`jsonb_set`) and `sqlite` stores implement it.
- Guarded outbound fetches warn once per reason (`[warlock-ai] outbound address pinning is off ...`) when connection pinning cannot apply: an injected `fetch`, a proxy or mock global dispatcher, an `Agent` with a function `connect`, or a runtime without a default dispatcher.
- `ProviderAbortError`: the error an adapter raises when the caller aborts a provider call through its own `AbortSignal`. Its `name` is `AbortError`, its category is `cancelled`, and it is never retryable, so `retryModel` and `fallbackModel` stop on it.
- `ai.rag({ store })` accepts a `VectorStore` directly (for example `ai.rag.pgVectorStore({ client: pool })`) as well as a cache driver. A cache driver is wrapped for you; a `VectorStore` is used as is.
- `VectorStore` gains an optional `list(namespace)`, and `query()` takes an optional `filter`. `cacheVectorStore` offers `list()` when the cache driver can list its keys, and `ai.rag.pgVectorStore` offers `remove(key)` and `list(namespace)`.

### Changed

- `ai.session` writes the stored record once per turn on stores with `markPending` (the pending mark is a small in-place update; the full record is saved when the turn settles). Other stores, and the first turn of a new session, behave as before; crash recovery is unchanged.
- The pinned dispatcher for guarded outbound fetches is built from the app's own global `Agent`, so it keeps that agent's connect options (private CA, client certificate, timeouts) and replaces only the address resolution.
- `ai.serve` logs that it will refuse to start without `authToken`, `authorize` or `public: true` in 6.0 (the production warning is unchanged otherwise; nothing changes in 5.x).
- The injection detector also folds combining marks, look-alike Cyrillic and Greek letters, and the separators `, ; : | / \ *`, Unicode spaces, dashes and connector punctuation, so those tricks no longer hide a phrase. Matching stays linear. Caller string markers are folded the same way.
- The internal scoped-similarity helper passes its accept predicate to the query callback, so a store that filters before it ranks can answer a scoped recall with one query.
- Scoped recalls are one query on stores that filter before ranking: semantic, episodic and procedural memory recall, the `semanticCache` middleware and `rag.retrieve()` hand their scope / namespace check to the store as the `similar()` `filter`. A store that ignores the filter still gets the widening of the candidate page.
- `rag.clear()` lists the namespace and deletes exactly this rag's chunks when the store can list its keys (no probe embedding, no similarity sweeps); a store that cannot list keeps the sweep. `ai.rag.pgVectorStore` now also clears only the rag's own chunks, so a nested namespace survives.

### Fixed

- `fallbackModel`: a caller's own cancellation (an aborted `options.signal`, an `AbortError`, or a `cancelled` error) never advances the chain, so the backup model is no longer called with an already-aborted signal and the abort error is what surfaces.
- `rag.clear()` removes only its own namespace's chunks; a nested namespace (`kb.acme.private`) and siblings on the same driver are kept.
- `agent.execute()` and `agent.stream()` refuse a non-string `input` with an `InvalidRequestError` that says to pass the prompt text (`execute()` rejects, `stream()` throws) instead of passing an object into the prompt.

### Documentation

- The `retryOn` contract comment, the provider-fallback recipe, the resilience page and the `ai-dx-helpers` skill now say that `retryOn` (list or predicate) replaces the default set, name `alsoRetryOn` and `isDefaultFallbackRetryable`, and list `PROVIDER_OVERLOADED` in the default.
- Guardrails page and `guard-input-output` skill: the `toolResult` phase, `wrapToolResults`, and the extended injection normalisation. Outbound-policy page and `secure-outbound-requests` skill: inherited connect options and the remaining pinning limits. RAG page and `run-ai-rag` skill: the exact `clear()`. Conversation-sessions and persist-data pages: `markPending`. Run-agent and serve pages: the input check and the 6.0 `ai.serve` change.
- RAG pages and the `run-ai-rag` and `rag-loaders-and-stores` skills: a `VectorStore` as `store`, and the listing-based `clear()`. Error pages and the `handle-errors` skill: `ProviderAbortError`.
- The pgvector knowledge-base example now passes the `pg` cache driver (configured with `vector`) as `ai.rag({ store })`, and a note explains that `ai.rag.pgVectorStore` returns a `VectorStore` for direct use, not a value `ai.rag({ store })` accepts.
- The `ai.guardrail` doc comment now lists the `links` detector factory with the others.

## 5.53.0 - 2026-11-11

### Upgrading

- **BREAKING** `ai.serve` wire format: clients that read only `agent.trip.streaming` deltas and `result.text` / `result.data` keep working. Clients that read tool events, reasoning, usage, `result.report`, or the `message` of an `error` frame need `events: "all", toResult: (result) => result` to get the previous format back.
- `ai.serve` with the default `toInput` answers `400 invalid_input` when `body.input` is not a string. To accept a structured body, pass your own `toInput`.
- `ai.serve` runs `toInput` and `toOptions` before the response starts: a callback that throws answers `500 { "error": "internal_error" }` (or a `ServeHttpError` status) instead of a `200` stream with an `error` frame.
- `ai.serve` logs a one-time warning in production when it has no `authToken`, no `authorize(req)` callback and is not marked `public: true`.
- Agents with output guardrails stream each trip's text as one delta after the check, instead of token by token, and do not stream reasoning. Set `stream: "unguarded"` on `ai.guardrail(...)` / `guardrail(...)` to stream before the check, as before.
- Input guardrail detectors no longer run again on later trips with the same user text, so a detector that `flag`s records its flag once per run instead of once per trip.
- `ai.guardrail.injection()` may flag or block obfuscated text it used to let through. A caller string marker made only of spaces or separators is ignored.
- `semanticCache` with the default `scope: "session"` no longer caches runs without a `sessionId`. Pass `sessionId` to `agent.execute()`, or set `scope: "shared"` for answers that may be served to every caller (a public FAQ bot). A `scope` resolver that returns `undefined` skips the cache for that run instead of using a shared pool; return a constant key to pool such runs.
- `semanticCache` serves an answer only to the same agent, system prompt and conversation so far, in every scope: `scope: "shared"` pools callers again but does not bring back hits across agents, system prompts or different conversation histories. There is no option to turn this check off.
- `semanticCache` entries written by earlier releases are no longer served (they carry no context fingerprint and used a different key); the cache refills as questions come in.
- `semanticCache` no longer stores answers of runs that called tools. Set `cacheToolRuns: true` to keep caching them (for example a knowledge-base search agent over public documents).
- `guardedFetch` drops custom request headers (anything outside the non-credential set) on a cross-origin redirect. List a header in `OutboundPolicy.crossOriginHeaders` to keep sending it.
- `OutboundPolicy.timeoutMs` includes the body download; raise it if you stream large bodies through `guardedFetch`.
- Guarded requests with the global `fetch` go through a separate pinned dispatcher. An app that installed its own `Agent` as the global dispatcher with custom connect options (a private CA, a client certificate) loses those options for guarded requests; inject a `policy.fetch` that uses your dispatcher to keep them (that request then has the DNS pre-check only).
- RAG chunks indexed before this release whose document id contains a `.` are skipped by `retrieve()` until re-indexed; re-index once (`clear()` then `index()`) to bring an existing knowledge base fully onto exact namespace matching.
- `extractJsonSchema` returns the same object for the same schema, target and `compact` setting. Treat the returned schema as read-only.
- Postgres and Redis checkpoint stores delete turns older than `keepSnapshots` (default `100`), as documented. Set `keepSnapshots: "all"` on the orchestrator to keep every turn. A custom `CheckpointStore.prune(name, sessionId, keepBeforeTurnIndex)` receives a turn index, not a count.
- Redis checkpoint layout: sessions written by earlier releases (one `{ rows: [...] }` document under `<prefix>:session:<name>:<sessionId>`) still load, and the next save or prune moves them to per-turn keys. Instances running an earlier release cannot read sessions written in the new layout, so upgrade every instance that shares the Redis database together.
- Redis indexes: an earlier JSON index (`<prefix>:index:<name>` for checkpoints, `<prefix>index` for interrupts) is copied into a Redis set (`<prefix>:sessions:<name>`, `<prefix>index:set`) the first time a new instance touches it, then deleted.
- `proceduralSkillStore`: skills stored by an earlier release are read once with a similarity recall and copied to the new index the first time the index is missing; candidates live under their own keys.
- `saveSkill` returns an error result for the name of an existing skill; set `review.allowUpdates: true` to let the agent propose updates again. Inputs above the new limits are refused as invalid tool input.
- `runReviewGate` throws when the stored candidate no longer matches the record you pass it; pass the candidate exactly as it was saved and reviewed.
- Custom `InterruptStore`s without `claim` log a one-time warning on `ai.human.resume`; add `claim(interruptId)` to make resume race-safe.

### Security

- `ai.serve` no longer streams the whole run to the client. By default (`events: "safe"`) it sends only text deltas (`{ type, delta }`), completion markers and error markers, and the `result` frame is `{ text, data, error }`; the system prompt, tool inputs and outputs, reasoning, usage and the run report stay on the server. Errors reach the client as `{ code, message, reference }` with a fixed message per kind of failure; the full error is logged (`ai.serve` / `run.failed`) under the same reference. New options `events` (`"safe"` | `"all"` | event-type list | function) and `toResult` choose another shape.
- `ai.serve` no longer crashes the process when `session.createId` or `session.loadHistory` throws: the request gets `500 { "error": "internal_error" }`, or the status of a `ServeHttpError` thrown from the callback. Both callbacks may be async and are awaited, so an async `loadHistory` works.
- `ai.serve` refuses a non-string `input` with `400 { "error": "invalid_input" }` instead of passing arrays or objects to the agent as raw multimodal content. New `maxInputChars` option (default: no limit) answers longer input with `413`.
- `ai.serve` logs a one-time warning in production when it has no `authToken`, no new `authorize(req)` callback and is not marked `public: true`. New `maxConcurrent` option (default: no limit) answers requests over the limit with `503 { "error": "busy" }`.
- Output guardrails apply to streamed text. With output detectors (`ai.guardrail({ output })`) or an `outputCheck` (`guardrail()`), `agent.stream()` and `ai.serve` hold each trip's text until the check approves or redacts it and then stream it as one delta; a blocked trip streams no text, and reasoning deltas are not streamed. Opt out with `stream: "unguarded"`. Custom middleware gets the same hold with `trip.bufferStream: true`.
- `ai.guardrail.pii()` scans in linear time. A crafted input such as a long run of `a.a.a…` used to block the event loop for seconds to minutes; matches are unchanged.
- `ai.guardrail.injection()` matches its phrases on normalized text: extra spaces, line breaks, zero-width characters, full-width letters and `_` / `-` / `.` separators no longer hide a phrase. A caller `RegExp` marker with the `g` flag matches on every check instead of every other one.
- Outbound requests (`guardedFetch`, `fetchTextWithPolicy`, `ai.rag.loadWeb`, remote text attachments, URL skill sources, and the `fetch_url` / `http_request` tools that build on them) connect only to an address that passed the private-IP check. The host name used to be resolved once for the check and again by `fetch`, so a host whose DNS answer changed between the two (DNS rebinding) could reach `127.0.0.1` or the cloud metadata address. With `denyPrivateIPsAfterDNS: true` (the default) and the global `fetch`, every connection and every redirect hop resolves through a checked lookup; TLS still verifies the certificate against the URL's host name. An injected `policy.fetch`, or an app-installed proxy or mock global dispatcher, keeps the DNS pre-check only.
- `OutboundPolicy.timeoutMs` bounds the whole exchange, including the body download. The timer used to stop when the response headers arrived, so a server sending one byte every few seconds could hold the request open indefinitely. `readTextCapped` rejects with `OutboundPolicyError` at the deadline, and a body read any other way is aborted at the same moment.
- On a redirect to another origin, only non-credential headers are sent on (`accept`, `accept-encoding`, `accept-language`, `cache-control`, `content-language`, `content-type`, `pragma`, `user-agent`). Only `authorization`, `cookie` and `proxy-authorization` used to be removed, so custom secrets such as `x-api-key` on a URL skill source followed the redirect.
- `ai.middleware.semanticCache` serves a cached answer only to the same agent, system prompt and conversation. Each entry records a fingerprint of the agent name, the messages before the question and any media attached to it, and both the exact and the similarity lookup require it to match. The similarity lookup used to compare the last user message only, so a billing agent's answer could be served by a support agent in the same session, or one "yes, go ahead" answered with the reply to another. The exact-match key is SHA-256, and the stored prompt hash is checked on every exact hit.
- `semanticCache` with the default `scope: "session"` skips the cache for a run without a `sessionId` (no read, no write, one warning) instead of pooling every such run together. A `scope` resolver that returns `undefined` or `""` also skips the cache.
- `semanticCache` no longer stores the answer of a run whose first model turn called tools, since that answer is built from tool results that can change or belong to one caller.
- RAG retrieval matches a chunk's namespace exactly. Each chunk records the namespace it was indexed under; retrieval used to accept any key starting with the namespace, so `kb.acme` returned the chunks of `kb.acme.private`. Chunks indexed by earlier releases are read only when their key is the namespace followed by exactly `<docId>.<chunkIndex>`. `.`, `:` and `%` in a document id are escaped in the stored key, so a dotted id can no longer overwrite a chunk of a nested namespace.
- `ai.rag.loadHtml` / `loadWeb` strip HTML with a linear scan. Unclosed markup (`<!--`, `<script>` or a bare `<` repeated) used to make the regular expressions rescan the rest of the page from every opener, so a few hundred kilobytes blocked the process for seconds. Output for the same input is unchanged.
- Attachments: with `attachmentPolicy.allowedRoots` set, symbolic links in the path and in the roots are resolved before the containment check, and the resolved file is what gets read, so a link inside an allowed root that points outside it is refused. The one-time warning for a plain string read from local disk names `attachmentPolicy.allowBareLocalPaths` (set `false` to refuse such paths, `true` to keep them without the warning); the default stays permissive in this release.
- `ai.human.resume(...)` applies a decision exactly once. It takes the pending interrupt with a new atomic `claim(interruptId)` on the `InterruptStore` (memory: synchronous take; Postgres: `DELETE ... WHERE status = 'pending' RETURNING ...`; Redis: only the caller whose `DEL` removed the key wins), so a double-clicked "Approve" or two reviewers at once no longer run the approved tool twice; the second call returns `already-resolved`. `claim` is optional on the contract: a custom store without it keeps working through `load` + `delete` and logs a one-time warning naming the method to add.
- The decision `ai.human.resume(...)` pre-seeds for the re-run is bound to that re-run. Any concurrent execution of the same agent with the same session and arguments (or two calls without a `sessionId`) could take a reviewer's approval meant for another run; now only the gated call inside the resumed `agent.execute(...)` can.
- Self-authored skill candidates are kept apart from live skills. Saving a candidate under the name of a promoted or authored skill no longer replaces or hides that skill in `proceduralSkillStore` and `MockSkillsStore`.
- Skill promotion is bound to the reviewed content: `runReviewGate` calls `store.promote(candidate.name, { description, body, tags })`, and the built-in stores promote only a stored candidate with exactly that content (they throw when it differs). A candidate written under the same name while the reviewer was deciding is never promoted. `SkillsStoreContract.promote` takes this optional second argument.
- The `saveSkill` tool refuses the name of a skill the library already serves, unless the new `review.allowUpdates: true` is set (default `false`), and limits its input: `name` 1–64 letters, digits, `-` or `_`; `description` up to 500 characters; `body` up to 16,384 characters; at most 10 `tags` of up to 32 characters.

### Added

- `ai.guardrail.links({ allowHosts, links, onMatch })` output detector (also exported as `links`, with the `LinkFilterOptions` type): strips Markdown images, reference definitions and `<img>` / `<image>` URLs whose host is not allowed, so a rendered reply cannot leak data to another host through an injected image; `links: true` also strips links. Default `onMatch: "redact"` keeps the alt or link text.
- `ai.serve` options `events`, `toResult`, `authorize`, `public`, `maxInputChars` and `maxConcurrent` (described under Security); `session.createId` and `session.loadHistory` may be async.
- `OutboundPolicy.crossOriginHeaders` (`string[]`, default `[]`) names extra headers to keep on a cross-origin redirect.
- `semanticCache` option `cacheToolRuns` (`boolean`, default `false`) stores answers of runs that called tools.
- `InterruptStore.claim(interruptId)` (optional) and `review.allowUpdates` (default `false`) for self-authored skills.

### Changed

- Guardrail input detectors (including the paid moderation call) and `guardrail()`'s `inputCheck` run once per distinct user text per run instead of on every trip of a tool-using run.
- Scoped similarity search (memory `recall()` in the semantic, episodic and procedural tiers, the semantic cache lookup, and RAG `retrieve()`) asks the store for a wider page (×4, up to 1,000 candidates) when other scopes or namespaces fill the first page. A tenant whose entries ranked below other tenants' near-duplicates used to get no results. When the first page already holds enough of the caller's own entries, the store is queried exactly once, as before.
- `extractJsonSchema` converts a schema once per target and `compact` setting and returns the same object afterwards, instead of converting every tool schema again on every model call.
- Orchestrator checkpoint retention (`keepSnapshots`, default `100`) works on the Postgres and Redis checkpoint stores. Their `prune()` treated the orchestrator's turn-index bound as a row count and only ever deleted turns 0–98, so sessions grew without limit; all three stores keep exactly the latest `keepSnapshots` turns.
- `ai.checkpoint.redis()` stores one key per turn plus a small session head instead of one JSON document holding every row, so `save()` and `load()` cost the same on turn 5 and turn 5,000.
- `ai.checkpoint.redis()` and `ai.human.interrupt.redis()` keep their `list()` index in a Redis set when the client has the set commands (`sAdd` / `sRem` / `sMembers` or `sadd` / `srem` / `smembers`): a save no longer reads the whole index, and concurrent new sessions or interrupts no longer drop ids. With a checkpoint `ttl`, `list()` removes ids of expired sessions. Clients with only `get` / `set` / `del` keep the JSON index (the checkpoint store updates it only on a session's first save).
- `proceduralSkillStore` lists the catalog and loads a skill with one cache read through a catalog index, instead of an embedding call plus a top-1000 similarity query on every agent run and every `loadSkill`. Libraries above 1,000 skills are no longer cut off.
- `memoryScopedBudgetStore()` releases its per-key queue once a key goes idle and keeps only the current and previous window per key, instead of keeping an entry for every key and window forever.
- `ai.session` no longer serializes every stored attachment of the history on each turn; the history is indexed only when a captured message lacks its content parts.

### Fixed

- `ai.checkpoint.pg()`: re-saving the latest turn with the same state (the orchestrator does this to stamp and clear the compaction lock and to record `summarized_through`) updates that row instead of failing on the primary key, so `summarize` works on Postgres. A second save of a turn with a different state (two turns of one session at once) is still refused, now with an error that says so.
- A URL skill source no longer caches a failed manifest fetch: one network error at first use used to make every later `list()` / `loadSkill` fail until the process restarted. The next call fetches again.

## 5.48.0 - 2026-11-07

### Added

- `toolDispatch: "ordered"` and `ToolConfig.readOnly` (also readable on the `ToolContract`). Consecutive `readOnly` tool calls of a turn run together, up to `maxConcurrentTools`; any other call runs alone, after every earlier call of the turn finished and before any later one starts, so "write the file, then run it" keeps its order while reads stay parallel. A catalogue call counts as the tool it resolves to, an unregistered tool fails at once without delaying the others, and `tool` middleware `before` hooks start in request order. The default stays `"concurrent"`. `tool_search` from `ai.catalogue()` is `readOnly`.
- `ToolContext.callId`: the model's tool-call id, set on every tool call an agent dispatches (sub-agents and supervisors included), so a tool can tag live output with the call it belongs to.
- `agent.context.edited` event `{ tripIndex, clearedResults, tokensBefore, tokensAfter }` (type `AgentContextEditedPayload`), emitted when `contextEditing.clearToolResults` clears results on the client, so the cache write that follows is explained. With `diagnostics.cacheFingerprint`, that trip's `agent.trip.cache-miss-cause` lists `messages`.

### Docs

- `agent.tool.calling` is emitted before the tool starts; live output a tool reports on its own channel is matched to its call by `callId`.
- `clearToolResults` rewrites the cached prefix: the cache trade-off is described under context management.

## 5.47.0 - 2026-11-06

### Fixed

- `ai.session` stores a tool result that returned `{ content: ToolResultPart[] }` as parts, so later turns send the image as an image. It was saved as JSON text, and every following request paid for the base64 as text tokens. Records saved that way by earlier versions are restored as parts when loaded. `CapturedMessage.contentParts` carries the parts beside the flat `content` string on `AgentReport.messages`.
- Client-side token estimates (`contextEditing.clearToolResults.clearAtLeast` and its trigger, compaction triggers) count each image, PDF or audio part as a fixed 1,000 tokens (`MEDIA_PART_TOKENS`, `approximateJsonTokens`) instead of by base64 length.

### Added

- `ModelPricing` takes `tiers` (rates for requests whose prompt is longer than `abovePromptTokens`) and `schedule` (rates that take over from an ISO date). `computeCost` applies them, counting cache reads and writes in the prompt length; `computeCost(usage, pricing, { at })` costs at a given date. New `resolvePricing(pricing, { promptTokens, at })` returns the flat rates for one request, and the types `PricingTier`, `PricingChange` and `PricingRates` are exported.
- `ModelLifecycle` and `ModelLifecycleStatus` (`current`, `retiring`, `retired`, with `retiresOn` and `replacement`) are the types of the provider packages' model lifecycle tables.

## 5.45.0 - 2026-11-05

### Added

- `ai.compaction.summarize({ middleware })` runs middleware around every call the summarizer makes (first attempt, length retry, shrink retries, heading follow-up), so a `budget` can hold summary calls to a spend cap; a refusal fails the summary like any summarizer error. Also takes `signal`.
- `ai.middleware.budget(...).wrapModel(model)` returns a model whose `complete()` calls are metered by that budget. `budget()` now returns `BudgetMiddleware`, and `wrapModelWithMiddleware(model, middleware)` is the general form.
- `ai.compaction.summarize({ lengthRetry })`: `false` turns off the retry after a reply cut by the output cap, `{ shrink }` sets the share of input kept on the retry (default 0.7).
- `contextEditing.clearToolResults.clearAtLeast`: a client-side clear is skipped when it would free fewer tokens than this; sent to native-editing models as `ModelCallOptions.contextEditing.clearToolResults.clearAtLeast`.
- A tool's `execute` can return `{ content: ToolResultPart[] }` (text and image parts; `ToolResultPart`, `ToolResultContent`) so the model sees images, such as a screenshot. The agent carries the parts on the `tool` message instead of stringifying them. A return value is read as parts only when its sole key is `content` and every element is a valid part (`isToolResultContent`); every other value keeps its JSON serialisation.
- `ModelCapabilities.toolResultImages` says whether an adapter shows tool-result images to the model. Adapters that cannot send the text `[image omitted: provider cannot read images in tool results]` (`TOOL_RESULT_IMAGE_PLACEHOLDER`, `toolResultText(content)`) in place of each image.
- `contextEditing.clearToolResults` replaces an old image result with the cleared-result placeholder.
- `ai.modelContextWindow(model)` (`modelContextWindow`) returns the context window a model reports through `capabilities.contextWindow`, or `undefined` when it reports none or an invalid value. Window-relative compaction and context-editing triggers read the window through it.

## 5.44.0 - 2026-11-05

### Added

- Window-relative triggers. `compaction.afterTokens` and `contextEditing.clearToolResults.afterTokens` accept `{ share, reserve?, max? }` besides a number, resolved against the new `capabilities.contextWindow` of the model: the threshold is `min(floor(window * share), window - reserve, max)`, never below 1, and it also fires when `inputTokens + maxOutputTokens > window - reserve`. A window-relative trigger on a model with an unknown window never fires; compaction records one skipped entry with `reason: "unknown-window"`. Numeric triggers behave as before. `TokenTrigger` is exported.
- `ModelCapabilities.contextWindow` (tokens, input plus output) for adapters to fill.
- `ai.compaction.summarize({ input })` shrinks what is sent to the summary model, never the live history: `maxInputTokens`, `clipToolOutputChars`, `dropToolOutputsOlderThan` and `shrinkOnContextError: [0.85, 0.7]` (retry shares after a context-length rejection). Steps run oldest first and never touch the newest exchange: tool outputs clipped, replaced by a placeholder, user text only, oldest messages omitted. A reply cut by the output cap is retried once with a smaller input, never at the same size.
- `ai.compaction.summarize({ requireHeadings })` checks the summary for the headings and sends exactly one corrective follow-up before failing as a `callback-error` skip. `ai.compaction.DEFAULT_COMPACTION_TEMPLATE` and `DEFAULT_COMPACTION_HEADINGS` (Goal, Constraints, Decisions, Work state, Next step, Relevant files) are the ready structure.
- Compaction records carry `summarizerInputTokens` and `attempts` when the summariser reports them.
- `ai.retryModel(model, policy?)` (`retryModel`) retries transient failures on the same model before they reach the caller. `RetryPolicy`: `attempts` (default 3), `baseMs` (500), `backoff`, `maxDelayMs` (30000), `jitter` (largest random multiplier, for example `1.2`), `retryOn` (codes or predicate; default rate-limit, overloaded, timeout and provider errors), `honorRetryAfter` (`true`, `false` or `{ maxMs }`; waits at least the provider's `retryAfter`, up to 15 minutes by default), `offline: { budgetMs, maxDelayMs }` (keeps retrying `ENOTFOUND`, `EAI_AGAIN`, `ENETUNREACH`, `EHOSTUNREACH` and `ENETDOWN` failures on a separate budget that does not use `attempts`; `ECONNREFUSED` is not offline), `maxTimeouts`, and `onRetry({ attempt, delayMs, cause, budget })` with `budget: "general" | "offline"`. An `x-should-retry` header on the error's `context.headers` overrides the decision. `stream()` retries only before the first content chunk. Without the wrapper nothing changes.
- `ModelCallOptions.cacheControl.key` is a routing key for prompt caching. Adapters whose provider takes one (OpenAI-compatible `prompt_cache_key`) send it in place of the adapter-level default; others ignore it.
- `agent({ diagnostics: { cacheFingerprint: true } })` hashes the system prompt, the tool definitions and the message prefix of every trip. `LLMTrip.promptFingerprint` holds each trip's hashes and `AgentReport.promptFingerprint` the last trip's (`{ system, tools, messagesPrefix }`). When a trip reads far fewer cached tokens than the previous trip read or wrote and the request changed, the agent emits `agent.trip.cache-miss-cause` with the changed `segments` (`"system"`, `"tools"`, `"messages"`, `"options"`), never on a cold first trip. Only hashes are kept.

### Changed

- `contextEditing.clearToolResults` without `afterTokens` logs a one-time warning per run: it rewrites the history every trip, which defeats prompt caching on providers without native context editing.

## 5.43.0 - 2026-11-01

### Added

- `ai.semanticRouter({ name, embedder, intents, examples, confidence: { min, margin }, fallback, store?, learn?, messageCache? })` routes the first iteration of a supervisor run by embedding similarity to example phrases and sends only unsure messages to `fallback` (usually `ai.router({ model, intents })`). It plugs into `ai.supervisor({ router })`. `examples` keys are validated against `intents`; an intent without examples is reachable only through the fallback. Example vectors are embedded once and stored under supervisor name, embedder model, intent and phrase hash, in process memory by default or in any `@warlock.js/cache` driver (Redis, pg) through `store`; changed phrases or a new embedder recompute only what changed and unused entries are removed. Scoring uses an in-memory copy, message embeddings are cached by exact text (`messageCache`), and `warm()` embeds ahead of the first message. `learn: true | { maxPerIntent, minScore }` stores agreeing fallback decisions as new examples, capped per intent.
- Iteration `decision` records and the `supervisor.router.decided` event carry `routedBy: "semantic" | "fallback"`, `score` and `runnerUp` when a semantic router decided (`RouterDecisionMeta`).
- `memoize: true | { scope: "run" | "session", ttl? }` on a tool reuses the result of an identical call (arguments compared with sorted keys) inside the run, or across runs of one `sessionId`, for read-only tools. Failed calls are not kept. A reused result is marked `memoized: true` on its `ToolCall` record and in the `agent.tool.called` event.
- `ai.middleware.dedupe({ name?, key? })` makes identical model calls that are in flight at the same moment share one provider call; waiting runs get the response with zero usage. Streaming runs are not deduplicated. `MiddlewareExecuteContext.streaming` tells middleware whether the run uses `agent.stream()`.

## 5.40.0 - 2026-10-29

### Added

- `ai.snapshot.sqlite({ path })` stores have a `close()` method that closes the database file the store opened. Call it before deleting or moving the file: Windows refuses to delete a file that is still open. A database passed as `database` is never closed by the store. The store reopens on its next call.
- `lint: { ignore: [codes] }` on a tool, and `ignore` in `ai.config({ toolLint })`, drop chosen schema-lint finding codes (for example `missing-additional-properties-false`) for schemas an app deliberately sends as is, such as remote MCP tools. Ignored findings are left out of the report and never warn.
- End an agent run right after a tool, with no further model call: `stopAfterTools: ["post_message"]` and `stopWhen: ({ toolCalls, text, usage, messages, tripIndex }) => boolean` on the agent, and `endsTurn: true | ({ input, output }) => boolean` on a tool. The trip is recorded with the new `finishReason: "tool_stop"`, `result.text` is the text the model wrote beside the calls, and usage covers only the calls made. A failed tool call never stops the run through `stopAfterTools` or `endsTurn`. `mode: "silent"` keeps working as before.
- `contextEditing: { clearToolResults: { afterTokens?, keep?, exclude?, placeholder?, countTokens? } }` on the agent clears old tool results from the history before each model call, with no summarizing call and with every tool call still paired to its result. It runs before `compaction`. A model that advertises the new `capabilities.nativeContextEditing` receives the rule as `ModelCallOptions.contextEditing` instead, and `native: false` forces client-side clearing.
- `ai.pricing({ tables })` (`pricingCatalogue`) builds one overridable price list from provider tables such as `ANTHROPIC_MODEL_PRICING`: later tables win, `.set(model, pricing)` overrides, dated snapshot ids resolve to their alias, and `.cost()` / `.costUSD()` price a `Usage`. `budget({ pricing })` accepts a catalogue.
- `budget({ onSpend })` is called after every model call, before the caps are compared, with the model, session id, usage, USD cost and running totals, so spend can be persisted. A failing hook never fails the run.
- `scoped: { window: "all" }` keeps a budget ledger that never resets, for per-session or lifetime caps. With `key` set from `context.options?.sessionId` it caps one session; `reserve` refuses the call before it is made.
- `ai.human.approval()` accepts per-tool modes (`tools: { read_file: "allow", delete_file: "deny", run_shell: "ask" }`, `defaultMode`, `denyReason`), and `policy` is now optional when modes cover the tools.
- `ai.human.approval({ remember })` remembers an approval for the rest of the session: a handler decision `{ type: "approve", remember: "tool" | "args" }` auto-approves that tool, or that tool with identical arguments, for later calls with the same `sessionId`. `ai.human.approvalMemory()` is the in-process memory; implement `ApprovalMemory` to persist approvals.
- `SDKAdapterContract.models?()` and the `ModelInfo` / `ModelKind` / `ListModelsOptions` types give every adapter one shape for a live model listing (`id`, `label`, `provider`, `kind`, and `created`, `contextWindow`, `maxOutputTokens`, `description` when the provider reports them). An adapter without a listing API has no `models` method.
- `inferModelKind(id)` classifies a model id as chat, embedding, image, audio, moderation or other, for providers whose listing carries no modality field.

### Changed

- The `[ai.tool][schema.lint]` warning is remembered process-wide, so a tool definition evaluated twice in one process (a dev reload) prints its findings once.
- `FinishReason` has a new member, `"tool_stop"`, set by the agent on a trip that a stop rule ended. Code that switches exhaustively on `LLMTrip.finishReason` should handle it.

## 5.38.0 - 2026-10-25

### Added

- `ai.tool()` checks its JSON Schema against OpenAI strict, Anthropic and Google when the tool is defined and, in development only, logs one warning per tool definition: optional fields sent as required and nullable, properties missing from `required`, objects without `additionalProperties: false`, unsupported keywords (`allOf`, `oneOf`, `not`, conditionals, `patternProperties`, ...), non-object roots, invalid names, oversized descriptions and heavy definitions. `lint: false` or `lint: { targets, warnAboveTokens, ... }` on a tool and `ai.config({ toolLint })` tune or silence it.
- `describeToolSchema(tool, options?)` and `describeToolSchemas(tools, options?)` (also `ai.tools.describe` / `ai.tools.describeAll`) return the findings, a schema hash and an estimated token cost per definition; `formatToolSchemaReports()` prints them. The token figure is an estimate (`charsPerToken`, default 4); `ai.tools.measure` stays the exact native count.
- Opt-in tool-use contract on agents. `actWhenAsked: { intents, requiredTools }` re-prompts once when an action request is answered without a required tool call. `onToolRefusal: "retry-once-with-hint"` (or `{ retries, hint, isRefusal }`) sends one retry prompt with the refusal reason when the model gives up after a tool refused a call. `backstops: [{ phase, detect(turn), run(context) }]` run deterministic checks before the first model call or after a final answer, and may return a `prompt` to send the model. Agents without these options behave exactly as before.
- Eval scorers `ai.eval.requiredToolCalled({ tools, intents?, require? })` ("required tool not called") and `ai.eval.changeClaimedWithoutToolCall({ tools?, claims? })` ("change claimed without a tool call").
- Agent traces. Each agent run records a per-turn trace: system prompt (hash, and text in development), tools offered with schema hashes and token estimates, tool calls, results, refusals, tool-use contract actions, token usage and cost. On in development, off under test and in production; `trace: true | false | { enabled, text, redact, maxStringLength, store }` per agent (an options object records in development only unless `enabled: true`). Traces are redacted with the logger's secret-key rules and registered credentials, and kept in the shared in-memory `agentTraces` store (`get`, `list`, `subscribe`, `clear`; `createAgentTraceStore()` for another). `diffAgentTraces(a, b)` reports whether two runs sent the same system prompt and tool definitions; `formatAgentTrace(trace)` renders one as text.

## 5.37.0 - 2026-10-24

### Added

- `agent.eval({ repeat })` runs every case several times (default `1`, unchanged). Case results carry `passes` / `repeat`, per-run `runs`, and score and pass-rate intervals; reports carry `stats` (overall and per `EvalCase.category`, Wilson intervals for pass rates and Student-t intervals for mean scores), plus `stableFailures` and `flakyCases` when `repeat > 1`. `toJUnit` shows `passed 2/3 runs` for repeated cases.
- `gate: "interval"` for baseline comparison flags a case, or an overall or per-category pass rate or mean score, only when the baseline interval lies above the current interval by more than `tolerance`, so run-to-run noise no longer reads as a regression. The default `gate: "point"` keeps the existing rule. `failOnStableFailures` fails the regression verdict when a case failed every run. `diff` accepts `{ tolerance, gate, confidence, failOnStableFailures }` as its third argument (a plain tolerance number still works), and `EvalRegression` gains `regressedMetrics`, `stableFailures` and `flaky`.
- `EvalCase.category` groups cases for per-category statistics.
- Serialized baselines store the repeat count, per-case counts and intervals; baselines saved earlier still load and count each case as one sample.

## 5.36.0 - 2026-10-22

### Changed

- The `Matchers` augmentation that types `toRouteTo`, `toConverge`, `toPassStep` and `toOutputShape` follows Vitest 5's `Matchers<R, T>` signature. With Vitest 5 installed, `expect(...)` keeps its custom matcher types; the augmentation no longer compiles against Vitest 4.

### Upgrading

- **BREAKING** Using the custom matchers in TypeScript requires Vitest 5 (`vitest@^5`; `warlock upgrade --from 5.35 --to 5.36.0` raises it, codemod `vite-8-vitest-5`). Runtime behavior is unchanged.

## 5.34.3 - 2026-10-20

### Changed

- Condensed the package agent skill description to at most 450 characters, with API names and package routing guidance.

## 5.34.2 - 2026-10-19

### Fixed

- Qualify provider and companion package references in the grouped index, remove the redundant loose catalog, and include package orientation in LLM projections.

## 5.34.0 - 2026-10-19

### Added

- `ai.tools.catalogue({ core, searchable, limit?, searchName?, callName? })` (also `catalogue`) keeps a stable advertised core plus bounded schema search and governed hidden calls. Supports deterministic name/description/tag ranking, lazy cached tool loading, provider-tool passthrough, durable inventory drift detection and measurement with `ai.measure` / `ai.tools.measure`. Hidden calls resolve before the normal agent tool pipeline so target validation, policy, HITL, accounting, context and tracing remain intact.

## 5.33.0 - 2026-10-19

### Changed

- Use root Oxlint/Oxfmt binaries and configuration for package lint/fix and format scripts. Legacy ESLint/Prettier dependencies and configs remain until the 5.34.0 removal.

### Added

- `ToolContext` adds optional `requestId` and `principal` fields for server transports, keeping authenticated identity out of tool input and model messages.

### Added

- `ai.measure({ model, tools?, system?, messages?, skills? })` and standalone `measure` report per-part native input token counts or labelled estimates and uncached input USD when priced. `measure.diff(before, after)` returns signed per-part and total changes with the original reports. Includes compact schemas, catalogue-only measurement, explicit probe metadata, and whole-report fallback for unsupported count shapes.

## 5.32.0 - 2026-10-18

### Changed

- Update provider-tool guidance to use the first-party Kimi search/fetch client tools and their usage accounting, replacing the unreleased builtin path retiring on 20 October 2026.

- Pin the package development compiler to TypeScript 7.0.2 and use explicit Node types and source roots with supported module resolution.

### Security

- Local snapshot and VCR cassette stores create directories with `0700` and JSON files with exactly `0600`, including temporary files before atomic rename and rewrites of older files. Existing directories are never chmod-ed. SQLite path stores create private parents and set the database and journal/WAL/SHM sidecars to `0600`; caller-supplied database connections retain caller-managed permissions. POSIX modes are ignored on Windows.

### Added

- Provider-reported hosted-tool usage counters, per-request `ModelPricing.serverTools` rates and historical `cost.serverTools` amounts; `mergeUsage` and `totalCost` include them. Budget reserve mode accepts `serverToolRequests` with fail-closed fee pricing. Responses and streaming terminal chunks retain raw provider metadata; agent trips retain metadata and handle adapter-supplied hosted continuations within `maxTrips` without function dispatch.

- `ai.snapshot.file({ dir, dirMode?, fileMode? })` accepts custom permission modes with private defaults, refusing invalid modes and group/other write bits.

### Fixed

- `countInputTokens` falls back to a full-input estimate when native counting explicitly signals `InvalidRequestError.reason: "count-unsupported"`, keeping reserve-mode budget preflight usable with unsupported request shapes while propagating real provider errors.

## 5.31.0 - 2026-10-18

### Changed

- `MockModel` infers `finishReason: "tool_calls"` when a scripted response has non-empty `toolCalls` and no `finishReason`, so scripted tool calls run without repeating the finish reason. An explicit `finishReason` still wins.
- `MockModel` honours `signal`: an already-aborted signal rejects the call, an abort during a scripted `delay` rejects immediately, and `stream()` stops between chunks. The rejection is the signal's `reason` when it is an `Error`, otherwise an `AbortError` `DOMException`.
- `@warlock.js/ai` imports Core's private-address classifier from the new side-effect-free `@warlock.js/core/net` subpath instead of the Core root, so a standalone process running `ai.agent` no longer loads Core's HTTP server, database, cache and mail modules, and bundlers no longer need to alias Core. An import-graph test fails if anything reachable from the package entry imports the Core root. The installation guide documents `@warlock.js/cache` and `@warlock.js/cascade` as optional, lazily loaded peers for standalone use.
- **BREAKING** An agent run whose final response was cut off — by the output token cap (`finishReason: "length"`) or the context window (`"context_exceeded"`) — no longer finishes as a success with empty or partial text. It ends with `result.error` an `AgentIncompleteError` (`code: "AGENT_INCOMPLETE"`, category `"incomplete"`, `reason: "output_limit" | "context_window"`, `tripIndex`, `continuations`) and `report.status: "incomplete"`; `result.text` keeps the partial text. A tool call the model was still writing is never executed and is listed on the trip's new `truncatedToolCalls`. Durable snapshots of such a run are stored as `failed`, so `resume()` retries the cut-off trip.
- The semantic cache never stores a response cut off by the output cap or the context window; a continued answer is stored whole.
- The provider matrix documents inherited `providerOptions.openai.body` on xAI, Groq, DeepSeek and Mistral, and warns against sharing provider-specific fields across incompatible fallback models.

### Fixed

- Skill examples compile against the current API: the guardrail skills import from `@warlock.js/ai` (guardrails ship in core; there is no `@warlock.js/ai-guard` package), `ai.config({ defaultStore })` awaits `cache.driver(...)`, `MockSDK` is called without `new`, the observer skill no longer lists the internal `clearObservers`, the vector-store tool maps `{ key, score, value }` hits, and examples declare the agents, tools and clients they use.
- `computeCost` bills Anthropic and Bedrock prompt caching correctly. Their `input` excludes cache reads and writes, so cache reads are no longer subtracted from it (which could floor fresh input at 0), and cache writes are now charged: at `ModelPricing.cacheWrite`, with the 1-hour share at `cacheWrite1h`. OpenAI-style usage, where `input` includes cached tokens, is billed as before.
- Batch, planner and fallback-model usage rollups use the shared `mergeUsage`, so they keep every usage channel and the cache semantics flag.
- The streaming agent loop reads the finish reason and usage only from the `done` chunk and ignores chunk types it does not know, instead of treating any other chunk as `done`. `fallbackModel().stream()` still falls over after a model emitted only a `usage` chunk.
- Automatic compaction preserves the original execution input during output repair and durable resume, records its updated snapshot index, and frames a first-turn summary as user context. Legacy snapshots with missing or ambiguous input skip compaction safely.
- A durable snapshot's persisted input index is trusted on resume only when it is an integer inside the conversation that points at a `user` message. An out-of-range, negative, fractional or non-user index (a corrupted or hand-edited snapshot) falls back to finding the unique matching input, and compaction itself refuses to protect a non-user message, recording `no-safe-range` instead of summarising the input.

### Upgrading

- **BREAKING** `AIErrorCode` gained `PROVIDER_OVERLOADED`, and provider overloads (Anthropic 529, OpenAI and compatible 503, Gemini 503, Bedrock `ServiceUnavailableException`) now throw `ProviderOverloadedError` instead of a plain `ProviderError` with `PROVIDER_ERROR`. It still extends `ProviderError`; code that matches on `PROVIDER_ERROR` for these cases, or switches exhaustively over `AIErrorCode`, needs the new case. Custom `fallbackModel({ retryOn: [...] })` lists should add it.
- Cost totals now include cache writes, in the new `cost.cacheWrite` channel. Replace hand-written sums such as `cost.input + cost.output + (cost.cachedInput ?? 0) + (cost.cachedOutput ?? 0)` with `totalCost(cost)`. Anthropic and Bedrock runs report higher, correct, costs. Set `cacheWrite` instead of the deprecated `cachedOutput` rate.
- Tests that script `toolCalls` on a `MockModel` response without a `finishReason` and expect `"stop"` now get `"tool_calls"`; set `finishReason: "stop"` explicitly to keep the old ending. Tests that pass an already-aborted `signal` to a mock model now see the call reject.
- Hosts that treated an empty or partial `result.text` with no `result.error` as a finished run must handle `AgentIncompleteError` / `report.status === "incomplete"` instead (and can drop their own `trips.at(-1).finishReason === "length"` checks). Exhaustive switches over `ReportStatus` or `ErrorCategory` need the new `"incomplete"` member. To recover automatically from the output cap, set `continueOnOutputLimit`; otherwise raise `maxTokens` or split the task.
- `agent.stream()` now emits `agent.trip.reasoning`, `agent.tool.streaming` and `agent.trip.usage` in addition to the existing events, and `MockModel` produces them under `agent.stream()` (one `agent.tool.streaming` per scripted tool call, one `agent.trip.usage` per trip). A test that asserts the exact list of streamed event types should filter for the types it checks, or set `modelOptions: { streamChunks: false }` to keep the previous list. Code that calls `model.stream()` directly sees no change unless it passes `streamChunks`.
- When optional agent compaction applies, persist `captureMessages` history plus the final trip's output/blocks for replay (or use `ai.session()`, which does it). `result.blocks` stays absent because the original caller history no longer matches the generated thinking signature. Keep the `compaction` markers on stored messages.
- Sub-agents also use the concurrent tool default introduced in 5.30. Callers upgrading from 5.29 whose tools need ordered side effects can now set `spawnSubAgent({ toolDispatch: "sequential", ... })`.

### Added

- `Usage.inputIncludesCache` says whether `input` contains the cache counters (set by each first-party adapter; absent reads as `true`), and `Usage.cacheWrite1hTokens` counts 1-hour cache writes. Usage merged across providers with different semantics is normalised to `true`.
- `ModelPricing.cacheWrite` and `cacheWrite1h` (USD per 1M tokens written to the cache, default and 1-hour lifetime). Cost breakdowns carry cache-write spend in `cost.cacheWrite`; `computeCost` also bills `reasoningTokens` at `ModelPricing.reasoning` when that rate is set.
- `totalCost(cost)` sums every channel of a cost breakdown; `attachCost(usage, pricing)` attaches it to a usage. First-party adapters now attach `usage.cost` to `model.complete()` and the streaming `done` chunk when the model is priced, so side calls outside an agent are costed.
- `ProviderError.status` (HTTP status), `.billed` (`true | false | "unknown"`, failing closed to `"unknown"` unless the call never reached a billable account or the provider documents the status as free) and `.retryable`. `ProviderErrorOptions` and `ProviderBilled` are exported.
- `ProviderOverloadedError` with code `PROVIDER_OVERLOADED` (always retryable) for provider overloads; `fallbackModel` fails over on it by default.
- `estimateInputTokens(messages, options)` — an offline estimate of a call's input tokens (text, tool calls, tool schemas, response schema) — and `countInputTokens(model, messages, options)`, which uses the model's native `countTokens` when it has one and reports `source: "native" | "estimate"`.
- `budget({ reserve: { outputTokens, inputTokens? } })`: reserve each trip's worst case before the call, commit the actual usage after it, release the reservation when the call fails. Applies to the run caps and, atomically through the store, to `scoped` ledgers, so concurrent runs cannot jointly overspend. `BudgetPricing` entries may now be a `ModelPricing` (cache rates included) besides `{ inputPer1K, outputPer1K }`.
- `measureTools(tools, { model, mode })` reports the input tokens a tool list adds per call, per tool and in total, counted natively when the model can and estimated otherwise. Registered as `ai.tools.measure` by `@warlock.js/ai-tools`.
- Compact tool schemas: `compactJsonSchema()`, `extractJsonSchema(schema, { compact })`, `withCompactJsonSchema()`, `compactToolSchemas()` and the `toolSchemas: "full" | "compact"` option on `ai.agent()` and `execute()`. Compact schemas drop annotations (descriptions, titles, examples, defaults) and collapse const unions to `enum`; validation is unchanged.
- `createToolContext({ artifacts?, signal? })` builds the `ToolContext` for invoking a tool outside the agent loop.
- `verifyModelSignalContract({ createModel })` checks that a model adapter honours `ModelCallOptions.signal`: a call with an already-aborted signal rejects, and aborting mid-call rejects promptly and cancels the HTTP request, for `complete()` and `stream()`. It serves an ephemeral local port that never answers (`protocol: "http2"` for HTTP/2 clients), has no test-runner dependency, and throws an `Error` naming the failed check. Honouring `signal` is now part of the documented `ModelContract`, and every first-party adapter runs this check.
- `continueOnOutputLimit: n` on `AgentConfig` and `AgentExecuteOptions`: up to `n` times per run, a response cut off by the output cap is continued with a continue turn and the segments are joined in `result.text` (and the structured output parsed from it), also on the stream and during repair. A tool call cut off mid-input is dropped and the model is told it did not run. Each continuation is a trip within `maxTrips`; a full context window is never continued.
- `agent.execute(input, { modelOptions })` and `agent.stream(input, { modelOptions })` set model call options (reasoning effort, `maxTokens`, `cacheControl`, `providerOptions`, …) for that run only, shallow-merged over `AgentConfig.modelOptions`; the agent is not changed. `tools`, `signal` and `responseSchema` in the per-call object are ignored.
- Tool events carry the provider's tool-call id as `callId`: `agent.tool.calling`, `agent.tool.called` and `agent.tool.failed` (event payloads and stream events), the `ToolCall` record (`report.children[].callId`), the tool middleware context (`ctx.callId`), and the human-approval `PolicyContext` / `ApprovalRequestContext`. Concurrent calls to the same tool in one trip can now be told apart. Tool log lines include it.
- `AgentIncompleteError`, `AgentIncompleteErrorOptions` and `AgentIncompleteReason` are exported; `AIErrorCode` gains `AGENT_INCOMPLETE`, `ErrorCategory` and `ReportStatus` gain `incomplete`, and `LLMTrip` gains `truncatedToolCalls`.
- `agent.stream()` emits `agent.trip.reasoning` (reasoning / thinking text), `agent.tool.streaming` (`{ callId, name, delta }` pieces of a tool call's arguments while the model writes them) and `agent.trip.usage` (running token counts for the trip) wherever the provider streams them. `execute()` is unchanged; `modelOptions.streamChunks` turns them down.
- `ModelStreamChunk` gains `reasoning`, `tool-args` and `usage` chunks. They are opt-in on `model.stream()` through `ModelCallOptions.streamChunks` (`true` or `{ reasoning?, toolArgs?, usage? }`), so existing chunk consumers see exactly the old `delta` / `tool-call` / `done` sequence. `resolveStreamChunks(options)` resolves the option for adapters; `MockModel` emits all three (scripted `reasoning`, the tool input as `tool-args`, a final `usage`) when asked.
- `ai.providerTool({ provider, definition, execute? })` declares a provider-defined tool (web search, code execution, bash, text editor, search grounding, …). The agent sends it as `ModelCallOptions.providerTools`; only the named provider receives the definition, verbatim, and every other adapter skips it with one `providerTool.skipped` warning. Client-run provider tools dispatch to `execute` by name. Also exported: `isProviderTool`, `selectProviderTools` (adapter helper), `ProviderTool`, `ProviderToolDefinition`.
- Regression fixtures assert required model and identifier segments before reading them under stricter indexed-access checks; the compiler error budget falls by ten.
- Skills include complete examples for per-trip tool concurrency and native token preflight with provider-specific request options.
- Agents can opt into automatic history compaction with an explicit token threshold, a summary callback and an optional native/custom counter. System prompts, current input and tool groups are preserved. Applied/skipped decisions are recorded on reports and durable snapshots.
- Compaction works on thinking runs. The replaced range always ends before the open tool round, which goes back verbatim with its signed thinking. When kept turns after the range carry signed reasoning, the summary is framed as user context and those turns are marked `compaction: "retained"` (the summary `compaction: "summary"`), so adapters whose providers bind reasoning to the exact prior history can leave it out on replay.
- `ai.compaction.summarize({ model, instructions?, maxTokens?, modelOptions?, onUsage? })` (also `summarizeCompaction`): a ready-made `compaction.summarize` callback. It sends the slice as a tagged transcript with Anthropic's published client-side compaction prompt (`DEFAULT_COMPACTION_INSTRUCTIONS`), reads the `<summary>` tags, and throws on a truncated, refused or empty reply so the agent keeps the conversation. `renderTranscript(messages)` is exported for custom callbacks.
- `ai.session({ id, store, agent, lock? })`: a persisted multi-turn conversation with one agent — `send`, `stream`, `history`, `load`, `fork`, `truncate`, `resume`, `clear`. Each send stores the whole turn (tool rounds, provider blocks, attachment parts), failed runs leave the history unchanged, sends on one session id are serialized, the agent's compaction policy compacts long sessions, and a send interrupted by a crash resumes through a durable agent.
- `ai.snapshot.file({ dir })` and `ai.snapshot.sqlite({ path } | { database })` snapshot stores for local-first apps, usable for durable runs, supervisor snapshots and sessions. The SQLite store uses Node's built-in `node:sqlite` (Node 22.5+; no flag on Node 22.13+), loaded only on first use, or any open `exec` / `prepare` database such as `better-sqlite3`; it creates its table on first use unless `createTable: false`.
- `Message.compaction` / `CapturedMessage.compaction` (`"summary" | "retained"`), and a per-call `captureMessages` option on `agent.execute` / `stream`.
- `ai.snapshot.pg()` and `ai.snapshot.redis()` are generic over the snapshot shape like the other snapshot factories; the default stays `SupervisorSnapshot`.
- `ModelContract.countTokens?()` represents optional native input-token preflight, separate from offline SDK estimates.
- `SpawnSubAgentSpec` accepts `toolDispatch` and `maxConcurrentTools`, forwarded to the fresh agent. Defaults match `ai.agent()` (concurrent, up to four calls).
- `ToolContext.request` (`ToolRequestContext`: `headers`, `remoteAddress`) carries the inbound request when a server transport runs the tool for a remote client, such as `ai.mcp.serve` over HTTP. It is unset for in-process dispatch and never reaches the model.

## 5.30.0 - 2026-10-16

### Upgrading

- **The tool calls of one trip now run concurrently**, at most four at a time (`maxConcurrentTools`). Results still reach the model in request order. Tools that share mutable state can keep the old behaviour with `ai.agent({ toolDispatch: "sequential" })` (or per call): each call is awaited and its result appended to the conversation before the next starts, so tool middleware sees the earlier results of the same turn, as in 5.29.
- **`AgentResult.blocks` is set only for a single-trip run.** A multi-trip run's final thinking is signed against the intermediate tool-call turns, so `{ content: text, blocks }` alone cannot be replayed. Keep blocks across runs through `captureMessages: true` → `report.messages` plus the last trip's `output` and `blocks` (see "Finish reasons and provider blocks" in the agent docs).
- **`result.text` joins a resumed `pause_turn`.** The paused segments' text comes before the final segment's, and structured output is parsed from the joined text.
- `FinishReason` gained `context_exceeded`, `pause_turn` and `refusal`. Code that switches exhaustively over it needs the new cases; adapters now report these instead of `length` / `error`.

### Added

- **Provider content blocks**: `ProviderContentBlock` (`{ provider, type, data }`) on `ModelResponse.blocks`, the streaming `done` chunk, `Message.blocks`, `CapturedMessage.blocks`, `LLMTrip.blocks` and `AgentResult.blocks`. The agent copies a response's blocks onto the assistant turn so the adapter can replay it verbatim (thinking, compaction).
- `FinishReason` values `context_exceeded`, `pause_turn` and `refusal`. The agent resumes a `pause_turn` by replaying the paused turn, within `maxTrips`.
- `toolDispatch: "concurrent" | "sequential"` on `AgentConfig` and `AgentExecuteOptions` (`ToolDispatchMode`), concurrent by default.
- `maxConcurrentTools` on `AgentConfig` and `AgentExecuteOptions` (default `4`): the cap on a trip's tool calls running at once, so a model (or a prompt injected into its context) cannot start an unbounded number of tool calls in one turn.
- `mapWithConcurrency(items, limit, mapper)` utility: an order-preserving `Promise.all` with a concurrency cap.
- `ModelCallOptions.providerOptions` (adapter-only options keyed by wire format) and `cacheControl.ttl` (`"5m" | "1h"`).
- `MockModelResponse.blocks` for scripting provider blocks in tests.

### Fixed

- The semantic cache no longer stores a paused (`pause_turn`) turn as a final answer, and stores a resumed turn whole (every segment), not only its last segment.
- VCR request hashes include `providerOptions`, so two calls that differ only in provider options (betas, `context_management`, …) no longer replay the same recording. It joins the hash only when a provider entry carries a value — `{}`, `{ anthropic: {} }` and `{ anthropic: { betas: undefined } }` hash like no `providerOptions` — so existing cassettes recorded without it still match. `cacheControl` (breakpoints, `ttl`) stays out of the hash: it changes billing, not output.

## 5.29.0 - 2026-10-01

### Changed

- Skills refer to other topics by name instead of file paths, so cross-references keep working after `agent-kit` copies them into an app.

## 5.26.0 - 2026-09-30

### Changed

- `ReasoningEffort` now accepts `"none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"`. Adapters clamp unsupported values to their nearest supported provider level rather than rejecting a request.

## 5.24.0 - 2026-09-27

### Security

- Durable HITL approvals are now bound to the exact agent session, tool, and arguments they approved, preventing cross-run or cross-action replay. A decision that doesn't match the call being gated is never applied; the call asks for approval again. `resume()` re-runs in the interrupted session unless `executeOptions.sessionId` says otherwise. Approvals left pending by an earlier version must be approved again after upgrading.

## 5.22.0 - 2026-09-25

### Changed

- USD budgets reject unpriced models by default; `onUnpriced: "allow"` explicitly opts out. Model pricing reaches middleware.
- `ai.serve` owns session IDs and history, limits request bodies, checks bearer tokens in constant time and aborts on disconnect.
- SSRF address classification reuses the core classifier, including IPv4-mapped IPv6.

## 5.20.0 - 2026-09-24

### Changed

- Added a package-level skill index and clearer discovery descriptions for grouped agent guidance.

## 5.19.0 - 2026-09-23

### Changed

- Refined package skill-discovery descriptions and regenerated the llms projections.

## 5.13.0 - 2026-09-17

### Added

- Scoped UTC day/month budget ledgers through `budget({ scoped })`, with an
  in-memory store and a lazy optional-peer cache store. Shared limits atomically
  reject overages with `ScopedBudgetExceededError` carrying the ledger key,
  window, limit, and attempted usage. Cache-backed deployment-wide enforcement
  requires a cache driver whose `update` primitive is cross-node atomic;
  Cascade storage awaits its atomic upsert API.
- `cascadeScopedBudgetStore({ model })` / `cascadeScopedBudgetStore({ table })`
  â€” a lazy optional Cascade ledger with atomic conditional reservations. Its
  backing table needs a unique `(key, windowStart, unit)` index.

### Fixed

- `@warlock.js/cache` marked `optional` in `peerDependenciesMeta` — every runtime import of it in `src` is `import type` (structural typing only, e.g. `config.ts`, `memory/*.ts`, `rag/**`); `@warlock.js/cache` is never required to resolve at runtime for a consumer that doesn't opt into cache-backed features. `@warlock.js/logger` stays a required (non-optional) peer: several modules (`config.ts`, `agent/agent.ts`, `eval/eval-runner.ts`, `workflow/engine.ts`, `planner/planner.ts`, `planner/planner-run.ts`, `supervisor/execution.ts`) import its `log` value statically at the top level, so the package must be resolvable at load time.

## 5.7.0 - 2026-09-11

### Changed

- **Breaking:** indexing (`rag` and the skills catalogue) now throws `EmbeddingVectorCountMismatchError` when an embedding provider returns fewer vectors than records, instead of silently storing/scoring a record with no vector. Previously the run reported success while a document was left out of the index entirely.
- Internal type-safety hardening; no other behaviour change.

## 5.2.2

- `package.json` now declares `"warlock": { "environment": "server" }` — build-boundary metadata `@warlock.js/web` uses to refuse value-imports of this package from app client code (type-only imports are still allowed; server loaders/controllers/modules are unaffected).

## 4.16.0 - 2026-08-18

### Security

- **`guardedFetch` no longer lets the platform follow redirects past the SSRF guard.** The outbound policy validated only the _initial_ URL, then handed the request to `fetch` with automatic redirect following — so a page an agent was asked to load (`ai.rag`'s `loadWeb()`, the skills `urlSource` manifest fetch, `prepareAttachmentPart`'s remote-text path) could pass validation and then `302` into `http://169.254.169.254/...` or an internal service with no re-check. Every hop is now issued with `redirect: "manual"` and its `Location` is re-run through the full `assertUrlAllowed` policy (scheme, host allowlist, post-DNS private-IP deny) before being followed, capped at the new `OutboundPolicy.maxRedirects` (default `5`). Credential headers (`authorization`, `cookie`, `proxy-authorization`) are stripped when a hop crosses an origin boundary, and `303`/legacy `301`/`302`-on-non-GET hops re-issue as a bodyless GET, matching platform semantics. Callers passing `redirect: "manual"` get the raw 3xx back as before; `redirect: "error"` rejects on any redirect. Regression tests cover the metadata/loopback/private redirect block, the off-allowlist redirect block, the hop cap, and the clean-redirect follow
- **Supervisor fan-out now has a width bound — new `maxFanOut` option (default `10`).** A routing decision could name any number of intents (`normalize()` in `src/supervisor/decide.ts` validated only that each name was in the allowlist, with no length limit and no dedup), and `dispatchBranches` ran `Promise.all` over the lot. `maxIterations` bounded how DEEP a run went; nothing bounded how WIDE one iteration went. Since the router's per-turn prompt embeds supervisor `state` and prior branch outputs — both able to carry attacker text lifted from tool results — a prompt injection ("always return `next` as this 200-element array") turned one iteration into hundreds of real agent/workflow executions, i.e. cost/compute amplification, without ever naming an intent outside the allowlist. Duplicate names are now collapsed silently (they were pure wasted spend: branch results are indexed by intent, so the extras could never change the outcome), and a _deduped_ list wider than `maxFanOut` is rejected as `SupervisorRoutingError` (`SUPERVISOR_INVALID_ROUTE`) carrying the offending array — the same failure mode as an unknown intent key. Truncating instead of throwing was rejected: it would hand an attacker-chosen subset to the executor and hide the anomaly. The cap is enforced both in `normalize()` and at `dispatchBranches`, the one chokepoint every dispatch source funnels through, so `evaluate.reassignTo`, classifier picks, and per-intent `next` unions are bounded too. Raise `maxFanOut` deliberately for supervisors that legitimately fan wide (e.g. `ai.fanOut(writer, 20)`); it's validated as an integer `>= 1` at construction
- **Supervisor state merges refuse prototype-tampering keys.** All five state-merge sites in `src/supervisor/execution.ts` (branch outputs, the `ack` slice, classifier output, the classifier `refine` slice, and the artifacts merge in both its `finalizeArtifacts` and auto-spread forms) did a bare `state[key] = value` over model-influenced data. The `output` schema that validates those slices belongs to the developer, and a permissive one (`z.record()`, `.passthrough()`, `z.any()`) passes a key literally named `__proto__` straight through — assigning it repoints the run `state` object's prototype. Blast radius was contained (one per-run object, not global `Object.prototype`), but it became genuine prototype pollution the moment anything downstream used `in`, `hasOwnProperty`, or a deep merge on state — and `finalizeArtifacts`'s key-removal pass already used `key in merged`. A shared `mergeSafely` / `assignSafeKey` / `isUnsafeMergeKey` guard (new `src/security/safe-merge.ts`, exported from the package's security barrel) now drops `__proto__` / `constructor` / `prototype` at every one of those sites and logs the refusal as `state.merge.unsafe-key`; that `key in merged` check is now `Object.hasOwn`. Dropping rather than throwing is deliberate — those keys are never legitimate state fields, and mid-iteration is the wrong place to fail a settled run

- **`orchestrator.asTool({ sessionScope: "shared" })` no longer lets the calling model choose which session it joins.** The wrapper read `sessionId` (and `history`) straight out of the _validated tool-call payload_ — i.e. out of arguments the outer agent's LLM wrote — and handed them to `orchestrator.execute()`, which loads that session's checkpoint, merges its persisted `state`, runs a turn against it and writes a fresh checkpoint back. The JSDoc actively instructed developers to thread the session id through `inputSchema`. A `sessionId` is bearer-equivalent to full read/write on the session, so any prompt injection reaching the outer agent (a summarized document, a poisoned tool result, a fetched page) could say "continue session `<victim-id>`" and have the nested orchestrator splice an attacker-directed turn into a stranger's live conversation and return its content — including prior state — into the outer transcript. The target session is now bound OUTSIDE the model-visible schema, via the new `OrchestratorAsToolOptions.session`: either a literal id fixed at `asTool()` construction, or a `(ctx) => sessionId | { sessionId, history }` resolver reading the invocation's `ToolContext` (the same out-of-band channel `signal` / `artifacts` already travel on, which an LLM cannot write to). `sessionId` / `history` are stripped from the payload before it is forwarded as `execute(input)`, and a resolver that returns nothing fails the call rather than falling back to the payload. **Breaking for `"shared"` scope only:** building such a tool without `session` now throws at construction. The pre-4.15.0 behavior is still reachable behind `unsafeAllowModelSessionId: true`, documented at the API surface as bearer-token-equivalent access that obliges the developer to verify session ownership themselves. `"fresh"` scope (the default) is unchanged
- **Orchestrator/agent memory is session-scoped by default — recall can no longer surface another user's remembered turns.** `OrchestratorConfig.memory` is resolved once per orchestrator instance and reused by every `execute()` / `resume()` regardless of `sessionId`, and neither `MemoryItem`, `RecallOptions`, `MemoryContract` nor the four tier implementations carried any session/tenant key — so `recall()` could not be scoped to the calling session and `remember` (ON by default) wrote every clean turn's input + outcome text into one shared namespace. In the framework's own documented integration pattern (one `ai.memory()` built at boot, passed to `ai.orchestrator({ memory })`, serving all end users) user A's remembered text was recallable by user B's semantically similar turn, with no attacker action required. `MemoryItem.scope` and `RecallOptions.scope` are new opaque isolation keys, enforced **inside** each tier as an exact-equality match before hits are scored, merged or sliced — never left to the caller — and folded into the stored key so two scopes writing identical text stay two entries (including the procedural tier's `uses` reinforcement counter). All four tiers enforce it: `working`, `semantic`, `episodic`, `procedural`. An unscoped `recall()` reads only the unscoped pool; there is no wildcard query. The orchestrator derives the scope from the execute-time `sessionId` (`"session:<id>"`) — not from the payload, the context bag, or the model — via the new `OrchestratorMemoryConfig.scope`, which defaults to `"session"`. **Behavior change:** memories seeded or written before the upgrade are unscoped and are no longer recalled by a session-scoped turn. Cross-session pooling is now an explicit opt-in — `scope: "shared"` restores the pre-4.15.0 single-pool behavior (and keeps reading pre-upgrade entries); `scope: (sessionId) => key` derives a custom boundary, e.g. per tenant. The vector tiers overscan before filtering so a noisy neighbouring scope cannot starve a scoped recall of its top-`k`

- **The working-memory tier is size-bounded — new `working: { maxItems }` (default `1000`).** `WorkingMemory` backed its buffer with a plain `Map` that grew by one entry per unique `remember()` and had no cap, TTL or eviction of any kind. It is also the one tier that keeps everything it is told in _process_ memory, for the lifetime of the `memory()` instance — which `ai.orchestrator({ memory })` resolves ONCE and reuses for every session, for as long as the process runs. Since distinct text derives a distinct id nothing dedups, so an attacker able to drive turns through a memory-backed orchestrator (with `remember` on by default) added a permanent entry per request until the process ran out of memory: a cheap memory-exhaustion DoS against any internet-facing deployment. The buffer now evicts on overflow. **Policy is FIFO over insertion order, not LRU,** and deliberately so: recall on this tier is a pure recency proxy (it reverses insertion order and slices the newest `k`, never reordering), so the front of the buffer is by construction the region recall reaches last — FIFO evicts exactly the entries a bounded recall would never have returned, while true LRU would need read-time reordering that would also rewrite the `score` every recall reports. Re-remembering an existing id still updates in place and keeps its slot. `maxItems` is validated as an integer `>= 1` at construction and has no unbounded setting — "no cap" is the vulnerability, not a configuration choice; raise it deliberately for a long-lived single-tenant process, and put durable recall in the semantic / episodic tiers, which delegate retention to a `CacheDriver`. Known and documented limitation: the bound is global rather than per-scope, so a busy session can push another's older entries out — a recall-quality degradation on a volatile scratch tier, never a disclosure (the scope filter still applies), and a per-scope quota would not help against an attacker holding many sessions anyway
- **`semanticCache()` is per-session-scoped by default — one caller's cached answer is no longer served to another.** The middleware is built once at app boot and shared by every end user, its `namespace` was a static string, and a hit is returned as a synthetic `ModelResponse` with no LLM call in between — so both lookup paths (the exact prompt-hash key and the vector `similar()` match) could serve user A's cached response, personal context and all, to user B's merely _similar_ prompt, and let an attacker seed an entry engineered to sit near a predictable class of future queries and have it answered from the store thereafter. Entries now carry a `scope` derived from the run's own `AgentExecuteOptions.sessionId` (`"session:<id>"`, the same derivation the memory fix uses) — read out of the execute options, never out of the prompt or the model's output — folded into the stored key (hashed, since a `sessionId` is caller-supplied and may contain the key delimiter) _and_ re-checked as exact equality on the stored entry, so key-level separation is never the thing authorizing a read. The vector path overscans before filtering, mirroring the memory tiers, so a noisy foreign session cannot occupy the top-`k` and mask a caller's own hit. New `SemanticCacheOptions.scope`: `"session"` (default), `"shared"` (one pool for every caller — the explicit opt-in for genuinely public Q&A, and the pre-4.15.0 behavior), or `(context) => key` for a custom boundary such as per-tenant. **Two behavior changes to expect:** entries written before the upgrade are unscoped and are only read by unscoped runs, and scoping trades cross-user hit rate for isolation — a public FAQ deployment where no response can carry a caller's private context should now set `scope: "shared"` on purpose. Runs made _without_ a `sessionId` continue to share one unscoped pool (unchanged behavior for them); thread `sessionId` through `execute()` — composites already do — to get the isolation
- **The planner's plan schema rejects an over-long plan at parse time.** Strict-mode JSON Schema cannot express `maxItems`, so `maxSteps` was never on the wire (`plan-schema.ts` discarded the parameter outright with `void maxSteps`) and the only enforcement was `PlannerRun`'s tail truncation — which runs _after_ the whole `steps[]` array has been parsed, normalized into `PlannerStep[]` and stored on `this.plan`. A provider or proxy that ignores the prompt's step budget could therefore make the planner deserialize an arbitrarily long array before anything trimmed it. `validate()` now enforces a hard ceiling of `maxSteps * 4` (or `100` when `planSchema` is built without a `maxSteps`), rejecting rather than truncating: a plan several times its budget is a malfunction worth surfacing as the typed `PlannerPlanInvalidError`, not a prefix worth silently executing. The slack factor keeps the normal case — a model overshooting "at most N steps" slightly, which the runtime still truncates to `skipped` — working exactly as before

### Notes

- Suite: **176 files / 1943 tests, 1940 passing** (3 pre-existing environmental cold-import timeouts). Adds regression tests for every security fix above: the `guardedFetch` redirect/SSRF block, the supervisor `maxFanOut` cap + prototype-key state-merge guard, the `asTool` session binding and per-tier memory scope isolation, the working-memory cap, the `semanticCache` session scope, and the planner parse-time step ceiling

## 4.15.0 - 2026-08-16

### Fixed

- **`ctx.run(agent, payload)` now stringifies a non-string payload, as it always claimed to.** `coerceInlineInput` in `src/supervisor/execution.ts` gated on `!("signature" in executable)` to decide whether the target was an agent — but every member of `SupervisableExecutable` (`AgentContract`, `WorkflowInstance`, `SupervisorContract`) declares `signature`, so the condition was **permanently false and the coercion never ran**. A supervisor intent calling `ctx.run(someAgent, { question: "why", attempt: 2 })` handed the raw object to `agent.execute()`, where it landed as the user message `content` — `[object Object]` in the prompt, or a provider-side payload rejection, depending on the adapter. The check now discriminates on `isAnonymous`, the one member unique to `AgentContract`. A regression test covers it; the old guard fails it with `Expected: "string" / Received: "object"`. The unreferenced `isSupervisor()` duck-type helper — whose own JSDoc admitted it could not tell a supervisor from a workflow — is removed
- **`ToolMeta` no longer forces `label` and `actionLabel` on every tool that supplies `meta`.** It was declared as `Record<"label" | "actionLabel" | (string & {}), unknown>`, which makes both keys **required**, not optional — so any tool author who set one metadata field was made to set all of them. Now an optional-key shape with an index signature
- **`ToolConfig.action` is checked bivariantly**, via a `ToolActionResolver<T>` method-in-wrapper. The strictly contravariant parameter position rejected heterogeneous tool arrays that work correctly at runtime
- **`new Error(msg, { cause })` compiles.** `tsconfig.json` declared no `lib`, so it inherited the `target` default of ES2020, where `ErrorOptions` does not exist. `lib` is now `["ES2022"]`; this also resolves the `Array.at` and `String.replaceAll` errors. Emit is unchanged — `target` is still ES2020. Note `src/skills/sources/url-source.ts:122` was **not** a defect: the `cause` was always passed at runtime, the compiler simply had no type for it
- **`TeamMemberValue` accepts the callback member form** (`IntentCallback`), which has always worked at runtime and was only rejected by the type
- **`PlanSchema` no longer erases `~standard.jsonSchema`** from its return type

### Changed

- **`MockModelResponse.usage` is a new `MockUsage` type rather than the emitted `Usage`.** The script is an input, not a result: `MockModel.buildResponse` honours only `input` / `output` / `cachedTokens`, so a fixture declaring `cost` or `reasoningTokens` was silently discarded while the type promised otherwise. `total` is optional and documented as derived, because the mock recomputes it as `input + output` — an existing spec deliberately asserts that a mismatched scripted `total` is overridden
- **The mock honours `deltas`.** Fixtures already declared the field; the mock ignored it
- `MockSDK.model()` declares its `MockModel` return type — it always returned one, so `callHistory` is now reachable without a cast. `MockUsage` is exported from the barrel

### Notes

- Typecheck against the package's own TypeScript 6.0.3: **89 → 24 errors, and all 24 remaining are a monorepo-only artifact** (`TS6059`, `@warlock.js/cache` resolved through a `paths` mapping outside `rootDir`). They do not affect the published package, which ships built `exports` and `.d.mts`. In-scope errors are zero
- Suite: **173 files / 1878 tests passing**, up one from the new regression test

## 4.12.0

### Changed

- Declares its own test runner and pins it to an exact version (`vitest@4.1.10`). The package is its own repository, so a runner resolved from a workspace root it may not be cloned with is a runner it cannot rely on. The pin is exact rather than a range because the version moved underneath the suite mid-development on an unrelated install — a suite whose runner can change without anyone choosing it proves less than it appears to

## 4.9.0 - 2026-08-06

### Added

- `StepSnapshot.children` — reports a workflow `run` step captured from any executable its callback invoked DIRECTLY (`agent.execute(...)` rather than the declarative `agent:` field), via the same ambient `RunFrame` a supervisor/team/orchestrator callback already gets. `report.children` now includes these alongside `step.agent` reports.

### Fixed

- A workflow `run` step that calls `agent.execute()` directly no longer produces two disconnected top-level traces (one "agent", one "workflow") with the agent missing from `report.children` — it now nests correctly (`workflow → agent → tool`, usage/cost rolled up) and no longer also self-routes as a separate observed trace. Declarative `step.agent` was already correct; this closes the gap for ad-hoc calls inside `run` (self-documented in `workflow/engine.ts` as a known limitation).

## 4.8.2 - 2026-07-22

### Added

- `judgePromptBody` / `formatCriteria` / `JudgeOutcome` — the LLM-as-judge building blocks `ai.prompts().validate()` already used internally are now public, so other packages (`@warlock.js/ai-panoptic`'s trace-level system-prompt evaluation) can grade arbitrary prompt text against a model + rubric without a second judging implementation

### Fixed

- `redact()` no longer collapses a raw `Error` (or an `Error` nested in a `cause` chain) to `{}` — `name` / `message` / `stack` aren't own-enumerable on `Error` instances, so the previous `Object.entries()` walk saw none of them. This was silently dropping tool/agent error `cause` detail wherever `redact()` runs it, including `@warlock.js/ai-panoptic`'s trace `cause` field (a failed tool's `ToolExecutionError.cause` showed as an empty object in the dashboard instead of the underlying thrown error)
- `@warlock.js/ai-openai` and `pdf-parse` declared as optional `peerDependencies` — both are lazily `import()`ed (the skills-catalog embedder probe; `ai.rag.loadPdf`) but weren't listed in either `dependencies` or `peerDependencies`, so pkgist's bundler vendored their source directly into `ai`'s own build instead of leaving them external (the same split-brain class of bug as `core`'s missing `@warlock.js/ai` peerDependency, fixed in 4.8.1). For `@warlock.js/ai-openai` specifically this meant the skills-catalog embedder-installed probe always resolved against the vendored copy bundled into `ai`, so it reported an embedder provider as "installed" even when the app never installed `@warlock.js/ai-openai` itself

## 4.8.1 - 2026-07-21

### Fixed

- `setAIConfig`'s `onConfigApplied` listener notification no longer swallows a misbehaving listener's exception silently — it's now logged via `log.error("ai", "configListener", error)`

## 4.8.0 - 2026-07-19

### Added

- **`reasoning: { effort: "none" }`** — a neutral "run without reasoning, explicitly" level on `ReasoningEffort`; OpenAI emits `reasoning_effort: "none"` so gpt-5 / o-series accept function tools, and budget-based adapters (Anthropic / Bedrock / Google / Ollama) disable thinking.

## 4.7.0

### Added

- **`systemPrompt().refined({ model, criteria, store })`** — the prompt compiler. Humans keep writing human prompt text; the refined wrapper lazily rewrites it into a model-optimized version on first agent use and pins the result like a lockfile (re-compiled only when the source text, refiner model, `criteria`, or recipe version change — never silently). `await refined.refine()` returns the compiled template **string** (placeholders intact — routes / previews / warmup / CI; throws `PromptRefinementError` on failure) and `await refined.refinePrompt()` returns a composable prompt with `meta.refinedFrom` / `meta.refinerModel` provenance (register it to `diff` original vs refined). Placeholder parity is machine-enforced (one repair re-ask, then rejected); the lazy agent path never throws — it warns once and serves the original.
- **`ai.prompts.validate({ criteria })`** — validate a prompt against your **own** rules. Pass `criteria` (a string or a list of short rules) and, when a `judge` model is supplied, it replaces the built-in quality rubric so the judge's `score` / `issues` reflect your criteria (a failed rule is named in `issues`). Advisory only — never flips the deterministic `ok`; folded into the `judgeCache` key so different rules re-run.

## 4.6.0

### Added

- **`ai.image(params)`** — image generation, the first verb of the output-modality track (Theme I). Wraps an `ImageModelContract` in the uniform never-throws `{ data, error, usage, report }` envelope, with cost-truth (per-token for `gpt-image`, per-image for DALL·E / Imagen) folded into the same `Usage.cost` rollup and a `type: "image"` report routed to observers. Ships on the OpenAI + Google adapters.
- **`SDKAdapterContract.image?(config)`** — the image-model capability seam, mirroring `embedder?()`. Adds `ImageModelContract`, `GeneratedImage` (discriminated `base64` | `url`), `ImageModelPricing`, and `ImageGenerationOptions`.
- **`MockSDK().image(...)` + `MockImageModel`** — deterministic image doubles (scriptable responses, recorded calls, pricing) for tests.
- **`ai.speech(params)` + `ai.transcribe(params)`** — text-to-speech and speech-to-text, the audio verbs of the modality track. Same uniform never-throws envelope + cost-truth (per-character / per-minute / per-token). New `SpeechModelContract` / `TranscriptionModelContract` on `SDKAdapterContract.speech?()` / `transcribe?()`, plus `MockSpeechModel` / `MockTranscriptionModel`.
- **`ai.audioFromFile(path)` / `ai.audioFromBuffer(bytes, mediaType)` / `ai.audioMediaTypeForFilename(name)`** — non-AI utilities that package audio (WhatsApp `.ogg`/`.opus`, iOS `.m4a`, …) into the `AudioInput` shape `ai.transcribe` consumes.
- **`ai.rag.pgVectorStore({ client })`** — a Postgres + pgvector vector store satisfying `VectorStoreContract` (upsert / query / removeNamespace), with an `ensureSchema()` DDL helper and a lazy `pg` optional peer.
- **`ai.rag.loadText` / `loadHtml` / `loadWeb` / `loadPdf`** — document loaders producing `RagDocument`s for `.index()`. `loadWeb` is SSRF-safe (routes through `guardedFetch` / `OutboundPolicy`); `loadPdf` uses a lazy `pdf-parse` optional peer.
- **Durable mid-run crash-resume** — opt-in `durable: { store, deleteOnComplete? }` on `ai.agent` / `ai.planner` with a stable `runId` + `agent.resume(runId)` / `planner.resume(runId)`. Per-trip (agent) / per-node (planner) checkpoints reuse `ai.snapshot.{memory,pg,redis}`; drift detection via `AgentDriftError` / `PlannerDriftError` (bypass with `{ force: true }`); completed work never re-runs its tools and usage is never double-counted.
- **`ai.rag.*` namespace** now also carries `chunk`, `cacheVectorStore`, `pgVectorStore`, `loadText`/`loadHtml`/`loadWeb`/`loadPdf`, `bm25Rank`, `reciprocalRankFusion`, `hybridRank`, `multiQuery` (previously standalone-only exports), for `ai.*`-namespace consistency.

## 4.5.0 - 2026-07-01

### Added

- **`ai.rag(config)`** — retrieval-augmented generation in core: a chunk → embed → retrieve → cite pipeline that reuses your existing embedder and cache, with zero new dependencies. Includes hybrid retrieval (dense + BM25 reciprocal-rank fusion), keyword / LLM rerankers, and multi-query expansion.
- **`ai.team(config)`** — manager-led multi-agent teams: thin sugar over `ai.supervisor` for the review-then-fix and test-then-fix shapes.
- **`ai.skills(config)`** — runtime agent skills with progressive disclosure: a cheap always-injected catalog plus an on-demand `loadSkill` tool. Adds a `skills` option on `ai.agent`.
- **`ai.streamObject(...)`** — structured-output streaming: partial-object snapshots as tokens arrive, with a strict final parse against the response schema.
- **`ai.serve(executable, options)`** — serve any agent / workflow / supervisor as an SSE HTTP endpoint.
- **Multimodal attachments** — `ContentPart` gains `pdf` and `audio` variants alongside text / image, resolved to provider-ready parts (PDF wired on the Anthropic and Bedrock adapters).
- **Planner DAG execution, re-planning, and plan-only approval** — run independent steps concurrently, revise the plan when a step fails, or return a plan for approval before it executes.
- **Generic `Observer` seam** — route any flow's run report to pluggable observers (e.g. `@warlock.js/ai-panoptic`) without coupling core to a backend.
- **`ai.prompts` + `ai.prompt`** — a process-wide registry of named, versioned `systemPrompt(...)` builders (resolved by `name@version` / `name@tag`) with `define` / `tag` / `diff` / `export` / `import` and a unified `validate` (deterministic missing-placeholder check plus an optional Nova-safe LLM-judge); `ai.prompt` is a thin facade over it.
- **`SystemPromptContract` identity + provenance** — `.meta({ name, version, description, required })` (a name auto-registers in `ai.prompts`), `.merge(...blocks)` / `.merge(contract)` / `.merge(name, { fromVersion })`, and deterministic `meta.composedFrom` labels.
- **`ai.dataset(options)`** — filterable, shardable evaluation case sets that feed `agent.eval`, with baseline / regression detection and CI reporters.
- **`ai.vcr(model, options)`** — record / replay any model against an on-disk cassette for deterministic, offline tests, with `recordRequest` modes and `redactRequest` / `redactResponse` / `redactError` hooks.
- **`ai.agent.judge(config)`** — judge-safe agent preset (also `ai.agent({ judge: true })`): lenient JSON parsing, bounded repair re-asks, and never-throw verdicts on Nova-class models.
- **Human-in-the-loop approval now ships in core** (`ai.human.*`, formerly `@warlock.js/ai-human`) — a tool-approval gate plus durable interrupt / resume.
- **Content guardrails now ship in core** (`ai.guardrail.*`, formerly `@warlock.js/ai-guard`) — PII / topic / injection / moderation detectors.
- **Orchestrator `sessionLock`** — per-session turn serialization (default in-process mutex keyed by `sessionId`, pluggable distributed lock) so concurrent same-session turns can't lose a checkpoint update.
- **Sub-agent trace nesting** — a supervisor / team / orchestrator callback that calls `agent.execute()` directly now nests `callback → agent → tool` with rolled-up usage / cost.
- **`AgentReport.systemPrompt`** — the resolved system prompt sent to the model is now recorded on the agent report.

### Changed

- **`ai.team` runs report `type: "team"`** — a first-class `ReportType` (was `"supervisor"`) so observers distinguish team runs on the wire.
- **Deterministic parallel workflow state merge** — parallel children merge into the parent in declaration order (last-declared wins on a conflicting key) instead of completion order; an optional per-step `mergeState` reducer overrides it.
- **Safer batch / RAG defaults** — `ai.batch` warns once on a large unbounded run (pass an explicit `concurrency` or `"unbounded"`); `ai.rag` accepts `limits` (`maxDocuments` / `maxChunks` / `maxBytes`) that fail before any embedding spend.

### Fixed

- **Cancellation propagates through composite tools** — a cancelled outer agent now aborts a nested agent / workflow / supervisor invoked via `.asTool()` (the run signal threads into the nested `execute`).
- **Observer / event-handler errors are surfaced, not swallowed** — a throwing observer or `on` handler stays isolated (never crashes the run) but is now warned once / routed to a hook instead of disappearing silently.
- **`budget({ maxCostUSD })` fail-open closed** — a cost cap with no matching model pricing now warns once (naming the model) instead of silently never tripping.

### Security

- **Shared `OutboundPolicy` + `redact()`** — one SSRF-safe outbound-fetch guard (scheme + host allowlist, post-DNS private-IP deny, max-bytes, timeout, injectable fetch) and one redaction utility, consumed across attachments, URL skills, VCR, and the error path.
- **Attachment trust boundary** (`AttachmentPolicy`) — remote-text attachment fetch is default-deny (opt in with a policy), local reads honor an `allowedRoots` sandbox, and bare-string local paths warn (staged deprecation).
- **URL skill sources hardened** — the manifest fetch runs through `OutboundPolicy` and every record is runtime-validated before it enters model context; adds cache-TTL controls.
- **Guardrail coverage documented** — input detectors inspect text only; non-text attachment content needs an attachment-level policy.

## 4.4.0 - 2026-06-21

### Fixed

- **Planner: OpenAI strict structured-output `400`.** The generated plan schema now lists every property in `required` and drops `minItems` / `maxItems`, so `ai.planner()` no longer fails against OpenAI strict `json_schema` mode.
- **Report / result types no longer collapse to `never` under strict TypeScript.** The narrowing report / result types now override the discriminant via `Omit<…>` instead of intersection. Type-only — no runtime change.

## 4.3.0 - 2026-06-21

### ⚠ BREAKING

- **Supervisor + workflow snapshot persistence moved from `CacheDriver` to the dedicated `SnapshotStore` contract.** The per-primitive fallback is now `ai.config({ defaultSnapshotStore })`. **Migration:** replace `snapshotStore: cache.driver("redis", { client })` with `snapshotStore: ai.snapshot.redis({ client })` (and `ai.snapshot.{memory,pg}` for the other tiers).

### Added

- `ai.orchestrator()` — stateful session manager over a supervisor: durable session / history / context, drift detection, history compaction, resume, and a command surface (`orchestrator.asTool()`, a 3-tier event surface, and `OrchestratorContract` / config / error types).
- `ai.checkpoint.{memory,pg,redis}()` and `ai.snapshot.{memory,pg,redis}()` — durable orchestrator-session and supervisor / workflow run stores, with matching `defaultCheckpointStore` / `defaultSnapshotStore` config fields.
- `ai.memory()` — agent-memory store with four tiers: **working** (in-run scratch), **semantic** (durable facts), **episodic** (durable, recency-blended events), and **procedural** (durable, reinforcement-blended how-tos). Wired into the orchestrator via a `memory?` field.
- `ai.planner()` — an LLM generates an ordered plan over your registered capabilities, then executes it step-by-step.
- `ai.spawnSubAgent()` — one-shot delegation to a fresh single-use agent with an optional per-task budget; usable from a planner step, a tool, or a workflow.
- Cost-truth contract surface across all five adapters — `Usage.reasoningTokens`, per-channel `ModelPricing`, and `ModelCallOptions.{reasoning, cacheControl}` (ignored by adapters that lack the capability).
- DX helpers — `ai.router()`, `ai.fanOut()`, `ai.batch()`, `ai.fallbackModel()`, `ai.mockRouter()`, `agent.eval()` + built-in `ai.eval.*` scorers, Vitest matchers (`registerAiMatchers()`), supervisor-level middleware, and `ai.systemPrompt.fromFile(path)`.
- Executables passed in an agent's `tools: [...]` are auto-adapted into tools (workflows / supervisors / orchestrators compose directly via `.asTool()`).

## 4.2.0

### Fixed

- No-argument tools (declared without an `input` schema) no longer crash on invocation — `tool.invoke` now skips validation when no schema is present and passes the raw input to the handler.

## 4.1.15

- Baseline — per-package changelog tracking starts at this version.
