---
name: ai-dx-helpers
description: "Configure @warlock.js/ai developer-experience helpers for call token/cost measurement, batching, fallback, evaluation, SLOs, and supervisor middleware."
---

# DX helpers — batch, fallback, eval, SLO, supervisor middleware

A grab-bag of additive 4.3.0 helpers. Each is independent — load the section you need.

## `ai.measure(options)` and `ai.measure.diff(before, after)`

Measure the input carried by a call without generating or executing tools. Use the same configured model and representative messages for comparisons:

```ts
import { ai, type ModelContract, type ToolConfig } from "@warlock.js/ai";

declare const model: ModelContract;
declare const tools: ToolConfig<unknown, unknown>[];

const messages = [{ role: "user" as const, content: "Find the refund policy" }];
const skills = ai.skills({
  name: "support",
  sources: [{ type: "directory", path: "./agent-skills" }],
});
const before = await ai.measure({
  model,
  tools,
  system: "Help customers find documentation.",
  messages,
  skills,
});
const after = await ai.measure({
  model,
  tools,
  toolSchemas: "compact",
  system: "Find documentation.",
  messages,
  skills,
});
console.log(before.parts.tools, before.total);
console.log(ai.measure.diff(before, after).total); // signed after minus before
```

The standalone `measure` export has the same `.diff`. Reports expose `parts.messages/system/skills/tools`, `total`, `model`, `provider`, and `probe`. Each part has `tokens`, `source: "native" | "estimate"`, and optional `costUSD`. Attribution adds messages → system → catalogue → tools and parts sum to the total. Native counts may use the network; explicit `count-unsupported` switches the entire report to estimates. Other provider errors propagate. `estimate: { charsPerToken, attachmentTokens, perMessageTokens }` tunes heuristics, not a tokenizer.

`system` is resolved text; `skills` is catalogue text or a library with `catalogPrompt()`. No bodies or library tools are auto-added. Include exposed library tool configs in `tools` and already loaded bodies in the supplied input when those belong to the actual call. Avoid duplicating system/catalogue text in `messages`. Without messages (including `[]`), a `.` user probe supplies counting context and is included in `parts.messages`, with `probe: true`.

USD uses the model's uncached input pricing only; unknown prices stay absent. It excludes output, cache adjustments and hosted-tool fees. A diff omits USD if either side is unpriced and retains both reports so their provenance can be inspected.

```sh
warlock ai measure --model "$MODEL_ID" --tools ./measure-tools.ts --system ./system.md --skills ./agent-skills --json
```

The Core command lazily loads AI. Unqualified IDs use OpenAI Responses; `openai:<id>`, `anthropic:<id>`, and `google:<id>` use the respective installed adapters and environment API keys. `--model-module ./models.ts` accepts `model`, `default`, or `resolveModel(id)` for custom providers and configured pricing. Tools modules export `tools` or a default array. CLI measurement always uses the explicit probe, reads catalogue metadata only, and imports module top-level code. JSON owns stdout. Use API messages for actual turn measurements.

## `ai.batch(executable, items, options?)` — fan-out a dataset

Runs the SAME executable (agent / workflow / supervisor / tool — anything `ExecutableContract`) N times, once per item, with bounded concurrency and per-item retry. Aggregates into the unified `ExecuteResult` envelope so a batch slots into cost dashboards exactly like a single run.

```ts
const result = await ai.batch(summarizer, articles, {
  concurrency: 4, // default = items.length (all at once); <=0 → serial
  retry: { attempts: 3, backoff: "exponential" }, // workflow RetryConfig, applied per item
  onItem: (item) => log.info("batch", "item", "settled", { index: item.index }),
  signal: AbortSignal.timeout(120_000),
  sessionId: "ingest-2026-06-19", // lineage onto every child report
  name: "summarize-articles",
});

console.log(`${result.report.succeeded}/${result.report.total} ok`);
console.log(`${result.usage.total} tokens total`);

for (const item of result.items) {
  if (item.status === "completed") console.log(item.index, item.result?.data);
  else console.warn(item.index, item.error?.code, "after", item.attempts, "attempts");
}
```

**Isolation.** Items are independent — one item's failure (after its retries) never cancels a sibling, and **the batch never rejects as a whole** (`result.error` stays undefined). Failures live on each `BatchItemResult` (`status: "completed" | "failed" | "cancelled"`, `error`, `attempts`). `result.data` is the positional array of successful items' `.data` with `undefined` in failed/cancelled slots. Usage rolls up bottom-up (batch has zero own cost); each item's report attaches under `report.children[]` in original order. An `onItem` throw is swallowed — a progress hook never breaks the batch.

## `ai.retryModel(model, policy?)` — retry in place

Wraps one model and retries transient failures with backoff before the error surfaces. `RetryPolicy`: `attempts` (3), `baseMs` (500), `backoff`, `maxDelayMs` (30000), `jitter` (max multiplier), `retryOn` (codes or predicate), `honorRetryAfter` (`true` | `false` | `{ maxMs }`), `offline: { budgetMs, maxDelayMs }` (DNS/unreachable failures on a separate budget), `maxTimeouts`, `onRetry({ attempt, delayMs, cause, budget })`. Streams retry only before the first content chunk. Put it first in an `ai.fallbackModel` chain.

```ts
const model = ai.retryModel(openai.model({ name: "gpt-5.6" }), { attempts: 5, jitter: 1.2 });
```

## `agent({ diagnostics: { cacheFingerprint: true } })` — why did the cache miss

Hashes the system prompt, tools and message prefix per trip (`trip.promptFingerprint`, `report.promptFingerprint`) and emits `agent.trip.cache-miss-cause` `{ tripIndex, segments, cachedTokens, expectedCachedTokens }` when a trip loses the cache the previous trip built and the request changed. `segments` is a list of `"system" | "tools" | "messages" | "options"`. Never fires on the first trip; hashes only.

## `agent({ promptComposition: true })` — where the input tokens go

Adds `trip.composition` to every trip: `{ tools, system, history, skills: [{ name, tokens }], total, source }`. Tools and system are counted once per session (the model's own `countTokens` when it has one, else an estimate; `source` says which); history and skill sizes are estimates. `total` covers the whole prompt, cached parts included, so read it against `usage.input` where the provider counts cache tokens inside it and against `usage.input + usage.cachedTokens + usage.cacheWriteTokens` where it does not (`usage.inputIncludesCache === false`, as on Anthropic and Bedrock) — within the estimator's tolerance, never for equality. `{ charsPerToken }` tunes the estimate. The skills `analytics` `loaded` event carries `tokens`.

## `ai.fallbackModel(models, options?)` — ordered model failover

A drop-in `ModelContract` that wraps an ordered list and advances to the next model only on a **transient** provider error.

```ts
const model = ai.fallbackModel([
  openai.model({ name: "gpt-4o" }),
  anthropic.model({ name: "claude-3-5-sonnet" }),
]);

const agent = ai.agent({ model }); // hand it anywhere a model goes

// custom retry predicate or code list:
ai.fallbackModel([primary, backup], { retryOn: ["PROVIDER_RATE_LIMIT", "PROVIDER_TIMEOUT"] });
ai.fallbackModel([primary, backup], { retryOn: (error) => error instanceof ProviderError });

// retryOn REPLACES the default set (both forms). To keep the default and add a reason:
ai.fallbackModel([primary, backup], { alsoRetryOn: (error) => error instanceof MyQuotaError });
ai.fallbackModel([primary, backup], {
  retryOn: (error) => isDefaultFallbackRetryable(error) || error instanceof MyQuotaError,
});
```

Default retryable codes (exported as `DEFAULT_FALLBACK_RETRY_CODES`; `isDefaultFallbackRetryable(error)` tests them): `PROVIDER_RATE_LIMIT`, `PROVIDER_OVERLOADED`, `PROVIDER_TIMEOUT`, `PROVIDER_ERROR`. Auth / invalid-request / context-length / content-filter re-throw immediately (they'd fail identically downstream — retrying only burns budget). Identity/capabilities/pricing front the primary model. Usage aggregates across attempted models. A caller's own abort (aborted `signal`, abort error, `cancelled` category) never advances the chain. Inspect `model.lastAttempts` for the failed models of the most recent call.

**Streaming caveat:** `stream()` can only fail over while no chunk has been emitted yet — once the first `delta` / `tool-call` reaches the consumer, a mid-stream failure propagates instead of restarting. It advances _instantly_ (no backoff) — pair with a backoff middleware if you want delay.

## `agent.eval(options)` + `ai.eval.*` scorers — evaluate an agent

Run a suite of cases through `agent.execute()` and score each.

```ts
const report = await myAgent.eval({
  cases: [
    { name: "capital", input: "Capital of Egypt?", expected: "Cairo" },
    { name: "tone", input: "Comfort an upset user." }, // judge-scored
  ],
  scorers: [ai.eval.contains()], // default scorers for cases w/o their own
  judge: { agent: judgeAgent, rubric: "Score 1.0 only if empathetic." }, // LLM-as-judge fallback
  passThreshold: 0.5, // default
  onFailure: (caseResult) => snapshot(caseResult),
});

expect(report.passed).toBe(true); // true only when EVERY case passed
report.passRate;
report.meanScore;
report.cases; // drill-down
```

Built-in scorers on `ai.eval.*`: `exact()` (trimmed, case-insensitive; structured compared by canonical JSON), `contains()` (substring), `predicate(fn)` (arbitrary boolean assertion), `judge(config)` (LLM-as-judge). Scorer precedence per case: the case's own `scorers` → suite `scorers` → synthesized judge. A case with NONE throws at author time. A case passes only when the agent did not error AND every scorer passed.

## Vitest matchers + `ai.mockRouter` — test report trees

```ts
import { registerAiMatchers } from "@warlock.js/ai";
registerAiMatchers(); // once per test file (idempotent)

expect(await supervisor.execute(input)).toRouteTo("critic"); // dispatched the named intent
expect(await supervisor.execute(input)).toConverge(); // terminated cleanly on own decision
expect(await workflow.execute(input)).toPassStep("draft"); // named step completed
expect(await agent.execute(input, { output: schema })).toOutputShape(schema); // data validates
```

The pure verdict functions (`matchConverge`, `matchOutputShape`, `matchPassStep`, `matchRouteTo`) and `AiMatchers` ship eagerly with no `vitest` coupling; only `registerAiMatchers` lazily imports `vitest` (a devDependency), so importing `@warlock.js/ai` in production never pulls in `vitest`.

`ai.mockRouter(decisions, options?)` builds a deterministic `route` callback that replays a canned sequence — one decision per supervisor iteration — for testing supervisors without an LLM router:

```ts
import { ai, END } from "@warlock.js/ai";
import type { AgentContract } from "@warlock.js/ai";

declare const writer: AgentContract;
declare const critic: AgentContract;

ai.supervisor({
  name: "draft-then-review",
  intents: { writer, critic },
  route: ai.mockRouter(["writer", "critic", END]),
});

// branch on state, repeat the last decision until done:
ai.mockRouter(["research", (ctx) => (ctx.state.summary ? END : "research")], {
  onExhausted: "repeat",
});
```

A decision is a literal `Next` (intent name / fan-out array / `END`) or a predicate over the live `RouteContext`. On exhaustion: `"end"` (default — terminate), `"throw"` (test failure), `"repeat"` (replay last). For a scripted LLM, use `MockSDK` (script the model output) and `mockAgent({ name, responses })` for fixed-response capabilities.

## Scripted tool calls and cancellation in `MockSDK`

A `MockModelResponse` with non-empty `toolCalls` and no `finishReason` finishes with `"tool_calls"`, so the agent runs the scripted tools; an explicit `finishReason` always wins. The mock honours `signal` like a real adapter — an aborted signal rejects, an abort during `delay` rejects at once, and `stream()` stops between chunks.

```ts
import { MockSDK } from "@warlock.js/ai";

const mock = MockSDK({
  responses: [{ content: "", toolCalls: [{ id: "c1", name: "lookup", input: { sku: "A-1" } }] }],
});
const model = mock.model({ name: "mock" });

const first = await model.complete([{ role: "user", content: "stock?" }]);
// first.finishReason === "tool_calls"

const controller = new AbortController();
controller.abort();
await model.complete([{ role: "user", content: "again" }], { signal: controller.signal }).catch(
  (error: unknown) => error, // DOMException "AbortError"
);
```

## Adapter signal contract — `verifyModelSignalContract`

Honouring `ModelCallOptions.signal` is part of the model adapter contract: a pre-aborted call rejects, and aborting mid-call rejects **and** cancels the HTTP request, for `complete()` and `stream()`. Every first-party adapter package runs this helper in `src/signal-contract.spec.ts`; run it for a custom adapter. It serves an ephemeral `127.0.0.1` port that accepts requests and never answers, and throws an `Error` naming the failed check.

```ts
import { verifyModelSignalContract } from "@warlock.js/ai";
import { OpenAISDK } from "@warlock.js/ai-openai";

const report = await verifyModelSignalContract({
  createModel: ({ baseURL }) =>
    new OpenAISDK({ apiKey: "test", baseURL, maxRetries: 0 }).model({ name: "gpt-4o-mini" }),
  // protocol: "http2" for HTTP/2 clients (Bedrock), methods: ["complete"] to narrow, timeoutMs: 5000
});
// report.checks → [{ method, scenario: "before-call" | "in-flight", requests, error }, …]
```

## SLO / cost budget contracts — `ai.middleware.budget({ contract })`

On top of the legacy `maxTokens` / `maxCostUSD` caps, declare a run-level SLO as data, with one global reaction:

```ts
const guard = ai.middleware.budget({
  pricing: { "gpt-4o": { input: 2.5, output: 10 } }, // ModelPricing, USD / 1M
  contract: {
    maxCostUSD: 0.05,
    maxLatencyMs: 8_000, // wall-clock from first execute.before to each trip.after
    maxTokens: 40_000,
    onViolation: "fallback", // "abort" (default) hard-stops; "fallback" records a signal + continues
    fallback: (violation) => routeToCheaperModel(violation.dimension),
  },
});
```

Every clause is optional (a contract with no caps is inert). `onViolation: "abort"` throws `BudgetExceededError` at the next trip boundary; `"fallback"` does NOT abort — it records a typed `BudgetContractViolation` and fires `fallback`, letting the run continue (the middleware can't itself swap models). A latency breach has no `BudgetUnit` — its numbers surface via the error's `context.dimension`. `maxCostUSD` needs a price for the running model (budget `pricing` entry, or the model's own `ModelPricing`); an unpriced model fails closed before the first call unless `onUnpriced: "allow"`. Add `reserve: { outputTokens }` to refuse a trip before it is sent when its worst case would cross a cap (see the `attach-ai-middleware` topic).

Read a recorded fallback signal in an outer middleware's `execute.after`:

```ts
import { readBudgetFallbackSignal } from "@warlock.js/ai";
import type { MiddlewareExecuteContext } from "@warlock.js/ai";

declare const ctx: MiddlewareExecuteContext; // inside a middleware hook or callback
declare function rerunOnCheaperModel(): Promise<void>;

const signal = readBudgetFallbackSignal(ctx.state); // pass the middleware name as 2nd arg if non-default
if (signal?.dimension === "cost") await rerunOnCheaperModel();
```

## Supervisor-level middleware

The `middleware: AgentMiddleware[]` array on `ai.supervisor({...})` fires each middleware's optional `supervisor` hook map (`before` / `after` / `onError`) ONCE around the entire `execute()` / `stream()` / `resume()` run — the supervisor-level peer of an agent's `execute`-level middleware.

```ts
ai.supervisor({ name: "support", router, intents, middleware: [auditTrail] });
```

Same onion semantics as the agent pipeline: `before` runs top-down (return a `SupervisorResult` to short-circuit, throw to abort), `after` / `onError` run bottom-up. A middleware without a `supervisor` hook map is skipped — so the same builtin objects (budget, guardrail, …) can be registered on agents AND on the supervisor, each declaring whichever level applies. Each needs a unique `name` (its `ctx.state` namespace).

## `ai.systemPrompt.fromFile(path)`

Build a system prompt by reading a file **once, synchronously, at construction** — the file's UTF-8 contents seed one instruction block, so placeholders inside resolve at `resolve()` time and the result forks with further `.persona()` / `.instruction()` calls.

```ts
const prompt = ai.systemPrompt.fromFile("./prompts/support-agent.md");
const localized = prompt.instruction("Respond in {{language|English}}.");
localized.resolve({ language: "Arabic" });
```

One-shot by design (never re-read on `resolve()`). Throws `InvalidRequestError` when the file can't be read — a typo in the path fails loudly at construction instead of producing an empty prompt. `SystemPrompt.fromFile(path)` and `ai.systemPrompt.fromFile(path)` are identical.

## Auto-adapt executables in `tools: []`

An agent's `tools` array accepts a raw executable primitive (`AgentContract` / `WorkflowInstance` / `SupervisorContract` / orchestrator) directly — it is auto-adapted into a `ToolContract` at factory time. The tool manifest is derived from the executable's `name` + `description` + (optional) `inputSchema`; dispatch flows through its `execute()`.

```ts
const support = ai.supervisor({
  name: "support",
  inputSchema: v.object({ message: v.string() }),
  router,
  intents,
});

const concierge = ai.agent({
  model,
  tools: [support, billingWorkflow, lookupTool], // no .asTool() needed
});
```

`.asTool()` still works and takes precedence when you need a custom name / schema per use. For a supervisor/orchestrator, declaring `inputSchema` on the config is what lets it drop straight into `tools: []`.

## See also

- The `run-ai-agent` topic — `agent.eval`, `tools: []`, the agent the helpers wrap
- The `run-supervisor` topic — `ai.router` / `ai.fanOut` / supervisor `middleware` / `mockRouter`
- The `attach-ai-middleware` topic — budget / guardrail / semanticCache basics
- The `write-system-prompt` topic — `systemPrompt.fromFile` in context
- The `pick-ai-provider` topic — `fallbackModel` wraps these adapters; cost-truth tokens
