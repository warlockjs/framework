import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { ToolDispatchMode } from "../contracts/agent/agent-options.type";
import type { AgentSnapshot } from "../contracts/agent/agent-snapshot.type";
import type { AttachmentPolicy } from "../contracts/attachment-policy.type";
import type { CompleteEvent } from "../contracts/events/complete-event.type";
import type { AgentEventMap } from "../contracts/events/event-map.type";
import type { UsageEvent } from "../contracts/events/usage-event.type";
import type { AgentMiddleware } from "../contracts/middleware";
import type { ModelCallOptions, ModelContract } from "../contracts/model.contract";
import type { SnapshotStore } from "../contracts/orchestrator/snapshot-store.contract";
import type { Placeholders } from "../contracts/placeholders.type";
import type { StreamingToolGuardConfig } from "../contracts/streaming-tool-guard-config.type";
import type { SystemPromptContract } from "../contracts/system-prompt.contract";
import type { ToolSchemaMode } from "../contracts/tool.contract";
import type { FlowObserveOption } from "../observe/resolve-observers";
import type { SkillsConfig } from "../skills/contracts/skills-config.type";
import type { SkillsContract } from "../skills/contracts/skills.contract";
import type { AgentToolEntry } from "../tool/executable-as-tool";
import type { AgentCompactionConfig } from "./compaction.type";
import type { JudgeConfig } from "./judge-config.type";
import type { AgentContextEditingConfig } from "./context-editing.type";
import type { AgentStopWhen } from "./stop-turn.type";
import type { AgentTraceOptions } from "../trace/agent-trace.type";
import type { ActWhenAskedConfig, AgentBackstop, ToolRefusalOption } from "./tool-use-contract";

/**
 * Map of factory-level event handlers. Every key is optional; handlers
 * registered here fire on every `execute()` / `stream()` call made
 * through this agent, before instance-level and per-call handlers.
 */
export type AgentEventHandlers = Partial<{
  [K in keyof AgentEventMap]: (payload: AgentEventMap[K]) => void;
}>;

/**
 * Configuration passed to `agent()` to create an AgentContract instance.
 *
 * @example
 * const config: AgentConfig<{ answer: string }> = {
 *   model: openai.model({ name: "gpt-4o" }),
 *   systemPrompt: "You are a helpful assistant.",
 *   tools: [searchTool, calculatorTool],
 *   placeholders: { language: "English" },
 *   maxTrips: 5,
 *   modelOptions: { temperature: 0.2 },
 * };
 *
 * @example
 * // With a SystemPromptContract instance
 * const config: AgentConfig = {
 *   model: myModel,
 *   systemPrompt: systemPrompt
 *     .persona("You are Alex, a TypeScript expert")
 *     .instruction("Always respond in {{language|English}}"),
 *   placeholders: { language: "Arabic" },
 * };
 */
export type AgentConfig<TOutput = unknown> = {
  /**
   * Stable identifier for this agent. Optional — when absent, the
   * factory synthesizes a deterministic anonymous fingerprint
   * (`anon_<provider>_<model>[_<tool>+...]`) used for logs and trace
   * attribution.
   *
   * **Required at real boundaries:** boundaries that depend on *stable*
   * agent identity (workflow signature drift detection when used as a
   * step's `agent`, `agent.asTool()` wrapper) throw `WorkflowError` /
   * `ToolError` if the agent is still anonymous. Pass a name whenever
   * the agent will be composed into a higher-level primitive.
   */
  name?: string;
  /**
   * Short natural-language summary of what this agent does — the "when
   * would a router pick this?" line. Used by `ai.supervisor()`'s router
   * prompt and by `agent.asTool()` as the default tool description.
   * Optional at the agent level; entries in a supervisor's `agents` map
   * may override it per-use.
   */
  description?: string;
  /**
   * Dev-curated version string for this agent — free-form (semver,
   * date, hash, anything). Stored on every report node this agent
   * produces so trip-archive consumers can distinguish runs of "agent
   * X v2.1" from "agent X v2.2" even when name + signature are
   * identical.
   *
   * Bump when you change behavior in a way that matters to stored
   * reports — prompt rewrite, model swap, tool list change. The
   * framework neither parses nor compares it; signature drift
   * detection remains independent.
   */
  version?: string;
  /** The model to use for LLM calls */
  model: ModelContract;
  /**
   * System prompt for the agent. A plain string is treated as a single instruction.
   * A SystemPromptContract gives full builder control with placeholder support.
   */
  systemPrompt?: SystemPromptContract | string;
  /**
   * Tools exposed to the LLM during execution.
   *
   * Accepts both shapes interchangeably:
   * - A built `ToolContract` — from `ai.tool(...)` or an explicit
   *   `.asTool(...)` wrapper on an executable.
   * - A raw executable primitive (`AgentContract` / `WorkflowInstance`
   *   / `SupervisorContract`) — auto-adapted into a `ToolContract` at
   *   factory time. The tool manifest is derived from the executable's
   *   `name` + `description` + (optional) `inputSchema`; dispatch flows
   *   through its `execute()`. `.asTool()` remains fully supported and
   *   takes precedence when you need a custom name / schema per use.
   */
  tools?: AgentToolEntry<any, any>[];
  /**
   * Factory-level trust-boundary policy for attachments (S1). Governs
   * server-side attachment I/O: remote-text fetch is default-deny, a
   * permitted fetch runs through the shared `OutboundPolicy`
   * (scheme/host/private-IP/max-bytes/timeout), and local reads honor an
   * `allowedRoots` sandbox. A per-call `AgentExecuteOptions.attachmentPolicy`
   * overrides this. Omit to keep the safe defaults.
   */
  attachmentPolicy?: AttachmentPolicy;
  /**
   * Attach a runtime skills library. Accepts the {@link SkillsContract}
   * returned by `ai.skills(...)` or a raw {@link SkillsConfig} (the agent
   * passes it to `skills()` for you). When set the agent owns the skills
   * runtime flow at execute time: it places the always-injected metadata
   * catalog (and, under `inject`, the preloaded bodies) behind the
   * developer's system prompt as its own cacheable block
   * (`catalogPlacement: "before"` restores the older order),
   * auto-registers the `loadSkill` tool (plus
   * `saveSkill` only when a `review` gate is configured), and threads the
   * run id so `maxLoadsPerRun` is enforced per execution.
   *
   * Omitted ⇒ no skills behavior; the agent runs byte-for-byte as today.
   */
  skills?: SkillsContract | SkillsConfig;
  /** Placeholder values merged into system prompt templates */
  placeholders?: Placeholders;
  /**
   * Maximum number of LLM trips before aborting with an error.
   * Prevents infinite tool-call loops. Defaults to 10.
   */
  maxTrips?: number;
  /**
   * Opt-in run diagnostics. `cacheFingerprint: true` hashes the system
   * prompt, tools and message prefix of every trip (report
   * `promptFingerprint`) and emits `agent.trip.cache-miss-cause` when a
   * trip loses the cache the previous one built and the request changed.
   * Hashes only; off by default.
   */
  diagnostics?: { cacheFingerprint?: boolean };
  /**
   * Report what each trip's input is made of (`LLMTrip.composition`): the
   * tool definitions and system prompt, counted once per session with the
   * model's own counter when it has one (Anthropic's is free), the history
   * size of the trip, and the name and tokens of each loaded skill. The
   * history and skill sizes are estimates; `charsPerToken` tunes them
   * (default 4). Off by default.
   *
   * @example
   * ai.agent({ model, tools, skills, promptComposition: true });
   */
  promptComposition?: boolean | { charsPerToken?: number };
  /** Opt-in history compaction before model trips; disabled when omitted. */
  compaction?: AgentCompactionConfig;
  /**
   * Provider-neutral context editing: clear old tool results before each
   * model call, without a summarising call. Uses the provider's native
   * feature when the model advertises one (Anthropic). Runs before
   * `compaction`. Disabled when omitted.
   */
  contextEditing?: AgentContextEditingConfig;
  /**
   * Names of tools that end the run once they have succeeded. After the
   * trip's tool calls run, the agent makes no further model call: the trip
   * is recorded with `finishReason: "tool_stop"`, `result.text` is the text
   * the model wrote beside the calls, and usage covers only the calls made.
   * A failed call never stops the run. Combine with `stopWhen` for rules
   * that depend on the call's input or output; a tool can also declare
   * `endsTurn` itself.
   *
   * @example
   * agent({ model, tools: [postMessage, search], stopAfterTools: ["post_message"] });
   */
  stopAfterTools?: string[];
  /**
   * Called after each trip's tool calls ran. Return `true` to end the run
   * without another model call (`finishReason: "tool_stop"`). Throwing
   * counts as `false` and is logged.
   *
   * @example
   * agent({
   *   model,
   *   tools,
   *   stopWhen: ({ toolCalls }) => toolCalls.some((call) => call.name === "park_turn"),
   * });
   */
  stopWhen?: AgentStopWhen;
  /**
   * Base model call options sent on every trip of every run. A run's
   * `AgentExecuteOptions.modelOptions` is shallow-merged over these for
   * that run only (per-call keys win; nested objects such as
   * `providerOptions` are replaced, not merged).
   */
  modelOptions?: ModelCallOptions;
  /**
   * How many times one run may recover from a response cut off by the
   * output token cap (`finishReason: "length"`) by sending a continue
   * turn. Default `0`: a cut-off final response ends the run with an
   * `AgentIncompleteError` and `report.status: "incomplete"`.
   *
   * Each continuation is a normal trip (counted against `maxTrips`). The
   * partial text is kept in the conversation and joined with the
   * continuation's text in `result.text`. A tool call the model was still
   * writing is discarded, never executed, and the continue turn tells the
   * model it did not run. A full context window (`"context_exceeded"`) is
   * never continued. Per-call `AgentExecuteOptions.continueOnOutputLimit`
   * wins.
   */
  continueOnOutputLimit?: number;
  /**
   * Default Standard Schema for structured output. Bakes the output
   * contract into the agent's identity for agents whose shape never
   * varies per call (title generators, intent classifiers, routers).
   * `execute()` / `stream()` callers can still pass `options.output`
   * to override for a single run — call-site fully replaces this,
   * no merging.
   */
  output?: StandardSchemaV1<TOutput>;
  /**
   * Judge-safe preset for structured-output judges (LLM-as-judge graders,
   * verdict classifiers) running on models that may emit *corrupted* JSON —
   * notably the Amazon Nova family, which wraps verdicts in fenced
   * ` ```json ` blocks, prepends an explanation paragraph, or trails the
   * object with commentary.
   *
   * `true` (or a {@link JudgeConfig} object) turns on three behaviors at
   * once:
   * 1. **Repair** — a couple of re-ask attempts by default
   *    ({@link JudgeConfig.repairAttempts}) when the verdict fails to parse
   *    or validate, bounded by `maxTrips`. The caller's per-call
   *    `options.repair` still wins when explicitly set.
   * 2. **Lenient verdict parsing** — tolerates fenced ` ```json ` blocks,
   *    leading / trailing prose, and minor malformations by extracting the
   *    first balanced JSON object / array from the response (via
   *    `extractJsonLenient`) instead of the strict `extractJsonPayload`.
   * 3. **Never throws on a parse miss** — `execute()` already attaches
   *    errors to `result.error` rather than throwing; the preset hardens
   *    that into a guarantee: even an unparseable verdict yields a
   *    well-formed result (`result.error` populated, `result.data`
   *    undefined) so a flaky judge degrades gracefully instead of crashing
   *    the surrounding flow.
   *
   * **Trade-off — resilience over strictness.** The lenient slice can in
   * principle recover JSON the strict parser would (correctly) reject, so
   * only enable it where a tolerant parse is wanted (judges / classifiers
   * over Nova-class models). Leave it off for normal structured output,
   * where a hard parse failure is a useful signal that the prompt or model
   * needs fixing rather than papering over.
   *
   * Off by default — when omitted the agent parses strictly and never
   * auto-enables repair, byte-for-byte as before.
   */
  judge?: boolean | JudgeConfig;
  /**
   * Factory-level event handlers. Fire before instance-level `.on()`
   * additions and before per-call `options.on` handlers on every
   * `execute()` / `stream()` call.
   */
  on?: AgentEventHandlers;
  /**
   * Agent-level middleware pipeline. Each middleware may hook any
   * subset of three levels: `execute` (wraps the whole run), `trip`
   * (wraps each LLM round-trip), `tool` (wraps each tool dispatch).
   *
   * Registration order is execution order — `before` hooks run
   * top-down, `after` / `onError` run bottom-up (onion model).
   * Canonical install order: `[cache, budget, guardrail, observability]`.
   *
   * See `AgentMiddleware` for the full contract.
   */
  middleware?: AgentMiddleware[];
  /**
   * Opt-in stream-time guard that recovers a tool call when the model
   * emits its structured input as **text** in the content channel
   * instead of as a structured tool-call. Off when absent (faithful
   * relay); `{}` enables it with defaults. Per-call
   * `AgentExecuteOptions.streamingToolGuard` overrides this on a single
   * `execute()` / `stream()` call. See {@link StreamingToolGuardConfig}
   * for the full contract — limitations, latency tradeoff, matcher
   * tier.
   */
  streamingToolGuard?: StreamingToolGuardConfig;
  /**
   * How the tool calls of one trip are dispatched: `"concurrent"`
   * (default — all calls of the trip run at once) or `"sequential"`
   * (each awaited before the next) or `"ordered"` (consecutive `readOnly`
   * tools run together, any other tool runs alone, in request order).
   * Results reach the model in request
   * order either way. Per-call `AgentExecuteOptions.toolDispatch` wins.
   */
  toolDispatch?: ToolDispatchMode;
  /**
   * Upper bound on how many tool calls of one trip run at the same time
   * under `toolDispatch: "concurrent"` (and per group of `readOnly` calls under
   * `"ordered"`). Default `4`. A model (or a prompt
   * injected into its context) can request many calls in one turn; this
   * caps the processes, requests and memory they can claim at once.
   * Further calls start as earlier ones settle. Results reach the model in
   * request order regardless. Per-call
   * `AgentExecuteOptions.maxConcurrentTools` wins.
   */
  maxConcurrentTools?: number;
  /**
   * How tool input schemas are sent to the model on every trip:
   * `"full"` (default) or `"compact"` — annotations stripped, const
   * unions collapsed, validation unchanged. Measure the saving with
   * `ai.tools.measure(tools, { model, mode: "compact" })`. Per-call
   * `AgentExecuteOptions.toolSchemas` wins. See {@link ToolSchemaMode}.
   *
   * @example
   * ai.agent({ model, tools: [search, fetchPage], toolSchemas: "compact" });
   */
  toolSchemas?: ToolSchemaMode;
  /**
   * Per-trip usage callback. Fires once after every LLM round-trip
   * (initial trip, continuation trips after tool results, repair
   * trips) with a flat `{ runId, tripIndex, model, provider, usage,
   * timestamp }` payload — pre-packaged so cost-ledger code can write
   * one row per trip without joining identity from elsewhere.
   *
   * Sync or async. Errors thrown inside the hook are swallowed so
   * consumer bugs cannot crash the agent loop.
   *
   * Distinct from the existing `agent.trip.completed` event — that
   * event still fires for general subscribers; `onUsage` is the
   * dedicated cost-attribution surface.
   */
  onUsage?: (event: UsageEvent) => void | Promise<void>;
  /**
   * Per-execution completion callback. Fires once at the end of every
   * `agent.execute()` / `agent.stream()` call — completed, failed,
   * cancelled. Receives the full `AgentResult` plus pre-extracted
   * `runId` and end-to-end `durationMs`. Audit-log code subscribes
   * here to write one `ai_runs` row per execution with the (redacted)
   * report.
   *
   * Sync or async. Errors thrown inside the hook are swallowed.
   *
   * Distinct from the existing `agent.completed` event — both fire.
   */
  onComplete?: (event: CompleteEvent<TOutput>) => void | Promise<void>;
  /**
   * Persist the full multi-turn message array onto
   * `AgentReport.messages`. Off by default — the captured conversation
   * can be large and may contain sensitive content (full prompts, tool
   * inputs/outputs). When omitted the report carries no `messages` field
   * and the agent runs byte-for-byte as before. Required for panoptic
   * full-history capture.
   */
  captureMessages?: boolean;
  /**
   * Observability for this flow. Additive and gated — when omitted, the
   * flow follows the global observe-all flag (off unless an
   * observability tool turned it on), so behavior is unchanged by
   * default.
   *
   * - `true` → route this flow's completed report to the globally
   *   registered observers, even when observe-all is off.
   * - `false` → opt this flow out entirely, even when observe-all is on.
   * - an `Observer` object → a flow-local collector; only this flow's
   *   report is routed, and only to it. Core types this as the
   *   structural `Observer` (NOT a panoptic-specific type) so core stays
   *   panoptic-agnostic; a panoptic flow-local collector implements
   *   `Observer` and can be passed directly.
   *
   * Observer errors are swallowed — they never break the run.
   */
  observe?: FlowObserveOption;
  /**
   * Tool-use contract: when the user's turn matches one of the `intents`
   * and the model answers without calling a required tool, the agent
   * re-prompts once with a hint (configurable) instead of accepting an
   * offer where an action was asked for.
   *
   * Omitted ⇒ no re-prompt; the agent runs byte-for-byte as before.
   *
   * @example
   * actWhenAsked: {
   *   intents: [/\b(swap|replace|add|remove)\b/i],
   *   requiredTools: ["update_plan"],
   * }
   */
  actWhenAsked?: ActWhenAskedConfig;
  /**
   * What to do when a tool refuses a call (a schema validation error, or a
   * result with `refused: true` / `ok: false` and a reason). With
   * `"retry-once-with-hint"`, if the model then answers without calling a
   * tool again, the agent sends one retry prompt quoting the refusal
   * reason. An object sets the retry count, the hint and the refusal rule.
   *
   * Omitted or `"off"` ⇒ the refusal is fed back to the model as before and
   * nothing more happens.
   */
  onToolRefusal?: ToolRefusalOption;
  /**
   * Deterministic checks around the model turn. Each backstop's `detect`
   * runs before the first call (`phase: "before"`) or after the model's
   * final answer (`phase: "after"`, the default); when it returns true,
   * `run` acts, and may return a `prompt` to send the model as an extra
   * user message (an after-phase prompt re-prompts, once per backstop).
   * Errors are logged and skipped.
   */
  backstops?: AgentBackstop[];
  /**
   * Record a per-turn trace of this agent's runs (system prompt, tools
   * offered, tool calls, results, refusals, re-prompts, usage and cost) in
   * the shared `agentTraces` store, which devtools and `warlock ai trace`
   * read. Default: on in development, off under test and in production.
   * `true` records everywhere; `false` never; an object tunes text,
   * redaction and the store.
   */
  trace?: boolean | AgentTraceOptions;
  /**
   * Opt-in durable mid-run crash-resume. When set, the agent checkpoints
   * its state to a {@link SnapshotStore} after every settled trip, so a
   * `agent.resume(runId)` after a crash re-hydrates the completed trips +
   * tool calls + usage and continues the trip loop from the next trip —
   * never re-issuing a completed trip's model call or re-invoking its
   * tools.
   *
   * Absent ⇒ no persistence, zero behavior change: the trip loop starts
   * at trip 0, never writes a snapshot, and runs byte-for-byte as today.
   *
   * - `store` — the snapshot store to persist to. Optional; falls back to
   *   `ai.config({ defaultSnapshotStore })` when omitted. When neither is
   *   set, snapshot writes silently skip and `resume()` throws.
   * - `deleteOnComplete` — drop the snapshot once the run terminates
   *   successfully. Default `false` (keep it, so a completed-run resume
   *   short-circuits to the stored result and the snapshot stays for audit).
   *
   * **Idempotency caveat.** A crash mid-trip re-runs that trip's tools on
   * resume; side-effectful tools (charging a card, sending an email) must
   * be idempotent — the same caller-responsibility boundary the supervisor
   * and workflow primitives already document.
   */
  durable?: {
    /** Snapshot store to persist to. Falls back to the global default. */
    store?: SnapshotStore<AgentSnapshot>;
    /** Drop the snapshot on successful completion. Default `false`. */
    deleteOnComplete?: boolean;
  };
};
