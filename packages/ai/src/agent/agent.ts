import type { StandardSchemaV1 } from "@standard-schema/spec";
import { log, type Logger } from "@warlock.js/logger";
import type {
  AgentContract,
  AgentEventHandler,
  AgentEventMap,
  AgentExecuteOptions,
  AgentResult,
  BaseReport,
  CapturedMessage,
  CompleteEvent,
  FinishReason,
  LLMTrip,
  Message,
  MiddlewareExecuteContext,
  MiddlewareState,
  MiddlewareToolContext,
  MiddlewareTripContext,
  ModelCallOptions,
  ModelResponse,
  ModelToolCallRequest,
  PromptComposition,
  ProviderContentBlock,
  StreamContract,
  StreamEventBody,
  StreamingToolGuardConfig,
  ToolCall,
  ToolContext,
  ToolDispatchMode,
  ToolEventMeta,
  Usage,
  UsageEvent,
  WithoutIdentity,
} from "../contracts";
import {
  AgentCancelledError,
  AgentExecutionError,
  AgentIncompleteError,
  AgentMaxTripsError,
  AIError,
  InvalidRequestError,
  SchemaValidationError,
  type AgentIncompleteReason,
} from "../errors";
import type { AgentContract as AgentContractType } from "../contracts/agent/agent.contract";
import type { AgentResumeOptions } from "../contracts/agent/agent-options.type";
import type { AgentSnapshot, AgentSnapshotStatus } from "../contracts/agent/agent-snapshot.type";
import type { EvalOptions, EvalReport } from "../contracts/agent/eval.type";
import { runEval } from "../eval/eval-runner";
import { runPipeline } from "../middleware";
import { notifyObservers } from "../observe/resolve-observers";
import { skills } from "../skills";
import { LOAD_SKILL_TOOL_NAME } from "../skills/load-skill-tool";
import type { SkillsContract } from "../skills/contracts/skills.contract";
import { resolveCatalogueCall } from "../tool/catalogue";
import { invokeMemoized, resolveToolMemoize, type MemoEntry } from "../tool/memoize";
import { resolveDeferredTools } from "../tool/deferred-tools";
import { normalizeAgentTools } from "../tool/executable-as-tool";
import { isProviderTool } from "../tool/provider-tool";
import type { ToolContract, ToolInvokeResult } from "../tool/tool";
import { compactToolSchemas } from "../tool/tool-schemas";
import { isToolResultContent } from "../tool/tool-result-content";
import {
  captureChildReport,
  computeCost,
  extractJsonLenient,
  extractJsonPayload,
  generateRunId,
  mapWithConcurrency,
  mergeUsage,
  safeJsonParse,
  stampReportLineage,
} from "../utils";
import {
  clearOldToolResults,
  nativeContextEditingHint,
  resolveRule,
  retireUnusedSkillBodies,
  withExcludedTools,
  validateContextEditing,
} from "./context-editing";
import type { AgentContextEditingConfig } from "./context-editing.type";
import { composePrompt, countFixedPromptParts, type FixedPromptParts } from "./prompt-composition";
import { compactAgentMessages, isUserMessageIndex, validateCompaction } from "./compaction";
import type { AgentCompactionRecord } from "./compaction.type";
import type { AgentConfig } from "./agent-config.type";
import { JUDGE_DEFAULT_REPAIR_ATTEMPTS, type JudgeConfig } from "./judge-config.type";
import { buildAgentInputMessages } from "./agent-input-builder";
import { logAgentEvent } from "./agent-log-event";
import { createAgentStream, type StreamController } from "./agent-stream";
import { agentEventToStreamEvent } from "./agent-to-stream-event";
import { JsonStreamGuard } from "./json-stream-guard";
import { PromptFingerprintTracker } from "./prompt-fingerprint";
import { computeAgentSignature } from "./signature";
import { AgentTraceRecorder, resolveTraceOptions } from "../trace/agent-trace-recorder";
import {
  defaultActHint,
  defaultRefusalHint,
  matchesIntent,
  refusalReason,
  requiredToolsCalled,
  resolveRefusalConfig,
  type AgentBackstop,
  type BackstopOutcome,
  type BackstopPhase,
  type BackstopTurn,
  type ToolUseContractEvent,
} from "./tool-use-contract";
import { deleteAgentSnapshot, loadAgentSnapshotForResume, persistAgentSnapshot } from "./snapshot";
import { modelContextWindow } from "./token-trigger";

const LOG_MODULE = "ai.agent";

/** Default cap on a trip's concurrently running tool calls. */
const DEFAULT_MAX_CONCURRENT_TOOLS = 4;

/**
 * Continue turn sent after a response was cut off mid-text by the output
 * token cap (`continueOnOutputLimit`).
 */
const CONTINUE_AFTER_TEXT_PROMPT =
  "Your previous response was cut off because it reached the output token limit. " +
  "Continue exactly where it stopped, without repeating anything you already wrote.";

/**
 * Continue turn sent after a response was cut off while the model was
 * writing a tool call. The partial call is discarded, so the model is told
 * it never ran.
 */
const CONTINUE_AFTER_TOOL_CALL_PROMPT =
  "Your previous response was cut off by the output token limit while you were writing a tool call. " +
  "That tool call was discarded and did not run. Continue from where you stopped and issue the call again; " +
  "if its input is large, split the work across several smaller calls.";

/** A model tool call matched to the tool that will run it (`undefined` when unregistered). */
type ResolvedToolCall = {
  tool: ToolContract | undefined;
  request: ModelToolCallRequest;
};

/** One settled tool dispatch: its record plus the tool-result message for the next trip. */
type DispatchedToolCall = {
  record: ToolCall;
  message: Message;
};

/**
 * Internal post-normalization view of an `AgentConfig`. The public
 * `tools` field accepts both built `ToolContract`s and raw executables
 * (`AgentToolEntry[]`); by the time the runtime sees the config every
 * entry has been adapted to a `ToolContract`, so `Execution` works
 * against this narrowed shape and never has to re-discriminate.
 */
type ResolvedAgentConfig<TOutput> = Omit<AgentConfig<TOutput>, "tools" | "skills"> & {
  tools?: ToolContract<unknown, unknown>[];
  /**
   * The skills library resolved once at factory time from the public
   * `skills` option (a {@link SkillsContract} or a raw `SkillsConfig`).
   * `undefined` when the agent has no skills attached — the execute path
   * then behaves byte-for-byte as today.
   */
  skillsLib?: SkillsContract;
  /**
   * Structural drift fingerprint computed once at factory time from the
   * agent's identity-defining fields (model + provider + sorted tool
   * names + maxTrips + output + version). Stamped on every durable
   * snapshot and compared on `resume()`. Always present so the resume
   * path never re-derives it.
   */
  signature: string;
};

/** Epoch ms of the newest message that carries a timestamp, when any does. */
function latestMessageTime(messages: Message[]): number | undefined {
  let latest: number | undefined;

  for (const message of messages) {
    const time = message.timestamp ? new Date(message.timestamp).getTime() : Number.NaN;

    if (Number.isFinite(time) && (latest === undefined || time > latest)) latest = time;
  }

  return latest;
}

/**
 * Duck-type a value as a {@link SkillsContract} (vs a raw `SkillsConfig`).
 * A contract exposes the agent-facing methods; a config is a plain spec.
 * Checking `catalogPrompt` is sufficient to discriminate the two shapes.
 */
function isSkillsContract(value: unknown): value is SkillsContract {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as SkillsContract).catalogPrompt === "function"
  );
}

/**
 * Detect abort-flavored errors surfaced by SDK HTTP layers — the
 * DOM `AbortError`, axios `ERR_CANCELED`, node-fetch's own
 * `AbortError`. Used to classify them as cancellation rather than
 * generic agent-execution failures.
 */
function isAbortLike(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;

  const e = err as { name?: unknown; code?: unknown };

  return e.name === "AbortError" || e.code === "ERR_CANCELED" || e.code === "ABORT_ERR";
}

/**
 * Readable synthetic name for agents constructed without an explicit
 * `name`. Format: `anon_<provider>_<model>[_<tool1>+<tool2>+...]` —
 * deterministic (same config → same name across restarts) and
 * human-readable in logs / workflow snapshots.
 *
 * Keeps drift detection honest for the `ai.agent({ model })`
 * one-liner without punishing it with a hashed id nobody can read.
 */
function synthesizeAgentName<T>(config: AgentConfig<T>): string {
  const provider = (config.model as unknown as { provider?: string })?.provider ?? "unknown";
  const model = config.model?.name ?? "unknown";
  const tools = (config.tools ?? [])
    .map((tool) => tool.name)
    .sort()
    .join("+");

  const base = `anon_${sanitize(provider)}_${sanitize(model)}`;
  return tools ? `${base}_${sanitize(tools, { keepPlus: true })}` : base;
}

function sanitize(value: string, opts: { keepPlus?: boolean } = {}): string {
  const allowed = opts.keepPlus ? /[^a-zA-Z0-9._+-]/g : /[^a-zA-Z0-9._-]/g;
  return value.replace(allowed, "-");
}

/**
 * Authoring-time check on the middleware array. Throws an
 * `AgentExecutionError` with `context: { authoring: true }` the
 * moment an invalid entry is found — the agent factory surface is
 * where config bugs should surface, not ten trips into a run.
 *
 * Validates:
 * - Every entry is a non-null object with a non-empty string `name`.
 * - No two entries share the same `name` (would silently collide on
 *   `ctx.state` keys and produce impossible-to-debug behavior).
 *
 * Does NOT validate that hook maps contain callable functions —
 * that would catch late-binding bugs but also reject legitimate
 * patterns like `before` being conditionally `undefined`. Runtime
 * dispatch handles missing hooks safely.
 */
function validateMiddleware(middleware: ReadonlyArray<unknown> | undefined): void {
  if (!middleware || middleware.length === 0) {
    return;
  }

  const seen = new Set<string>();

  for (let index = 0; index < middleware.length; index++) {
    const entry = middleware[index];

    if (!entry || typeof entry !== "object") {
      throw new AgentExecutionError(
        `middleware[${index}] must be an object; received ${entry === null ? "null" : typeof entry}`,
        { context: { authoring: true, index } },
      );
    }

    const name = (entry as { name?: unknown }).name;

    if (typeof name !== "string" || name.length === 0) {
      throw new AgentExecutionError(`middleware[${index}] must have a non-empty string "name"`, {
        context: { authoring: true, index },
      });
    }

    if (seen.has(name)) {
      throw new AgentExecutionError(
        `duplicate middleware name "${name}" — each middleware needs a unique name so ctx.state keys do not collide`,
        { context: { authoring: true, index, name } },
      );
    }

    seen.add(name);
  }
}

/**
 * Normalize the public `judge` flag (`boolean | JudgeConfig | undefined`)
 * into a resolved {@link JudgeConfig} or `undefined` when the preset is
 * off. `true` ⇒ all defaults (`{}`); a partial config fills missing fields
 * from the defaults; `false` / absent ⇒ `undefined` (judge mode off).
 */
function resolveJudgeConfig(judge: boolean | JudgeConfig | undefined): JudgeConfig | undefined {
  if (!judge) {
    return undefined;
  }

  const base = judge === true ? {} : judge;

  return {
    repairAttempts: base.repairAttempts ?? JUDGE_DEFAULT_REPAIR_ATTEMPTS,
  };
}

/**
 * The type says `string`, but nothing stops a caller that bypasses it (an
 * untyped request body, a cast) from handing the agent an object, which would
 * be stringified into the prompt unseen. Refuse it with a message that names
 * what to pass.
 */
function assertStringInput(input: unknown, method: "execute" | "stream"): void {
  if (typeof input !== "string") {
    throw new InvalidRequestError(
      `agent.${method}() expects the input as a string, got ${input === null ? "null" : typeof input}. Pass the prompt text (use JSON.stringify for structured data).`,
    );
  }
}

/**
 * Creates an executable AI agent from the given configuration.
 *
 * The agent runs a bounded trip loop: each trip calls the model, dispatches
 * any requested tool calls, then loops until the model stops or `maxTrips`
 * is reached. Each `execute()` / `stream()` call spawns a fresh internal
 * `Execution` instance — the factory itself holds no state across calls.
 *
 * `execute()` never throws for a run failure — the error is attached to the
 * returned result under `result.error`. A non-string `input` is a programming
 * error and is refused up front with an `InvalidRequestError` (`execute()`
 * rejects, `stream()` throws). `stream()` surfaces errors both on the terminal
 * `error` stream event and via the `stream.result` promise.
 *
 * @example
 * const myAgent = agent({
 *   model: openai.model({ name: "gpt-4o" }),
 *   systemPrompt: "You are a helpful assistant.",
 *   tools: [searchTool],
 * });
 *
 * const result = await myAgent.execute("What is the capital of Egypt?");
 *
 * @example
 * const stream = myAgent.stream("Write a haiku about Cairo.");
 *
 * for await (const event of stream) {
 *   if (event.type === "streaming") process.stdout.write(event.delta);
 * }
 *
 * const result = await stream.result;
 */
export function agent<TOutput = unknown>(config: AgentConfig<TOutput>): AgentContract<TOutput> {
  // Authoring-time validation of the middleware array. Rejects two
  // classes of bug that would otherwise surface as opaque failures
  // mid-execution: (a) entries that aren't proper middleware
  // objects (null, undefined, missing `name`), and (b) two
  // middlewares sharing the same `name`, which would silently
  // collide on `ctx.state` keys. Fail fast, fail loud — per the
  // authoring-time rules in `domains/ai/conventions/errors.md`.
  validateMiddleware(config.middleware);
  validateCompaction(config.compaction);
  validateContextEditing(config.contextEditing);

  // Resolve the agent's identity. Explicit `name` wins; otherwise we
  // synthesize a DETERMINISTIC fingerprint from the config's
  // identity-defining fields (model + provider + tool names). Same
  // config across process restarts produces the same synthetic name,
  // so workflow signature drift detection stays honest for agents
  // composed into workflows without explicit names.
  const isAnonymous = !config.name || typeof config.name !== "string";

  // Auto-adapt any raw executable (agent/workflow/supervisor) dropped
  // into `tools: []` into a `ToolContract` before the name is
  // synthesized — `synthesizeAgentName` reads `config.tools[].name`,
  // so the fingerprint must see the normalized entries. Built
  // `ToolContract`s (from `.asTool()` / `ai.tool()`) pass through
  // untouched, so this is a no-op for the existing surface.
  const tools = normalizeAgentTools(config.tools);
  const name = isAnonymous ? synthesizeAgentName({ ...config, tools }) : (config.name as string);

  // Resolve the `skills` option to a `SkillsContract` ONCE, here, so every
  // `execute()` / `stream()` call reuses the same library (and its
  // `review`-gated saveSkill exposure). A raw `SkillsConfig` is handed to
  // `skills()`; an already-built contract passes through. Absent ⇒ no skills.
  const skillsLib = config.skills
    ? isSkillsContract(config.skills)
      ? config.skills
      : skills(config.skills)
    : undefined;

  // Drift fingerprint for durable resume — computed once over the
  // resolved identity (model + provider + sorted tool names + maxTrips +
  // output + version). Cheap FNV-1a; stamped on every snapshot and
  // compared on `resume()`. Computed unconditionally (whether or not
  // `durable` is set) so the value is stable and the resume path is free.
  const signature = computeAgentSignature({
    name: isAnonymous ? undefined : name,
    version: config.version,
    model: { name: config.model?.name, provider: config.model?.provider },
    tools,
    maxTrips: config.maxTrips,
    output: config.output,
    compaction: config.compaction,
  });

  const resolvedConfig: ResolvedAgentConfig<TOutput> = {
    ...config,
    name,
    tools,
    skillsLib,
    signature,
  };

  // Instance-level handlers registered via `.on()`. Stored here
  // (factory-scope) so every `execute()` / `stream()` call on this
  // agent sees the same set. Each event name gets its own Set so
  // `off()` can remove a specific handler without disturbing others.
  const instanceHandlers = new Map<
    keyof AgentEventMap,
    Set<AgentEventHandler<keyof AgentEventMap>>
  >();

  function on<K extends keyof AgentEventMap>(event: K, handler: AgentEventHandler<K>): () => void {
    const existing = instanceHandlers.get(event);
    const bucket = existing ?? new Set<AgentEventHandler<keyof AgentEventMap>>();

    if (!existing) {
      instanceHandlers.set(event, bucket);
    }

    bucket.add(handler as AgentEventHandler<keyof AgentEventMap>);

    return () => off(event, handler);
  }

  function off<K extends keyof AgentEventMap>(event: K, handler: AgentEventHandler<K>): void {
    const bucket = instanceHandlers.get(event);

    if (!bucket) {
      return;
    }

    bucket.delete(handler as AgentEventHandler<keyof AgentEventMap>);

    if (bucket.size === 0) {
      instanceHandlers.delete(event);
    }
  }

  const agentContract: AgentContractType<TOutput> = {
    name,
    isAnonymous,
    description: config.description,
    signature,
    async execute(
      input: string,
      options?: AgentExecuteOptions<TOutput>,
    ): Promise<AgentResult<TOutput>> {
      assertStringInput(input, "execute");

      return new Execution<TOutput>(
        resolvedConfig,
        input,
        options,
        undefined,
        instanceHandlers,
      ).run();
    },

    stream(
      input: string,
      options?: AgentExecuteOptions<TOutput>,
    ): StreamContract<AgentResult<TOutput>> {
      assertStringInput(input, "stream");

      const { controller, stream } = createAgentStream<AgentResult<TOutput>>();

      const execution = new Execution<TOutput>(
        resolvedConfig,
        input,
        options,
        controller,
        instanceHandlers,
      );

      void execution.run();

      return stream;
    },

    async resume(
      runId: string,
      options?: AgentResumeOptions<TOutput>,
    ): Promise<AgentResult<TOutput>> {
      // Load the persisted snapshot and run the drift check (throws
      // AgentDriftError on a structural mismatch unless `{ force: true }`).
      const snapshot = await loadAgentSnapshotForResume({
        durable: resolvedConfig.durable,
        agentName: name,
        signature,
        runId,
        options: options as AgentResumeOptions<unknown> | undefined,
      });

      // A completed / cancelled / failed snapshot already settled — there
      // is nothing left to run. Rebuild the final result from the stored
      // state and short-circuit so resume is idempotent (mirrors the
      // supervisor "resume is a no-op and returns the final state").
      // `running` is the only status the trip loop re-enters.
      const execution = new Execution<TOutput>(
        resolvedConfig,
        snapshot.input,
        { ...options, runId } as AgentExecuteOptions<TOutput>,
        undefined,
        instanceHandlers,
        snapshot,
      );

      return execution.run();
    },

    on,
    off,

    eval<TEval = TOutput>(options: EvalOptions<TEval>): Promise<EvalReport<TEval>> {
      return runEval<TEval>(agentContract as unknown as AgentContract<TEval>, options);
    },
  };

  return agentContract;
}

/**
 * Config for the `ai.agent.judge(...)` helper — every `AgentConfig` field
 * except `judge` itself (the helper sets it). Callers tune resilience by
 * passing a {@link JudgeConfig} as the second argument instead.
 */
export type JudgeAgentConfig<TOutput = unknown> = Omit<AgentConfig<TOutput>, "judge">;

/**
 * Build a judge-safe agent — sugar for `agent({ ...config, judge })`.
 *
 * Use this for LLM-as-judge graders and verdict classifiers running on
 * models that may emit corrupted structured output (e.g. the Amazon Nova
 * family). The returned agent parses verdicts leniently (tolerates fenced
 * ` ```json ` blocks + surrounding prose), auto-enables a couple of repair
 * re-asks, and never throws on a parse miss — surfacing `result.error` with
 * `result.data` left undefined so a flaky judge degrades gracefully.
 *
 * See {@link AgentConfig.judge} for the full behavior + the resilience-over-
 * strictness trade-off.
 *
 * @param config - Any agent config (model, system prompt, output schema, …).
 * @param judge - Optional fine-tuning ({@link JudgeConfig}); defaults to `true`.
 *
 * @example
 * const grader = ai.agent.judge({
 *   model: nova.model({ name: "amazon.nova-pro-v1:0" }),
 *   systemPrompt: "Grade the answer. Respond with JSON only.",
 *   output: verdictSchema,
 * });
 *
 * const result = await grader.execute(prompt);
 * if (result.error) {
 *   // graceful default — the judge couldn't produce a clean verdict
 * }
 */
function judgeAgent<TOutput = unknown>(
  config: JudgeAgentConfig<TOutput>,
  judge: JudgeConfig | boolean = true,
): AgentContract<TOutput> {
  return agent<TOutput>({ ...config, judge });
}

// Attach the judge helper to the `agent` factory so it surfaces as
// `ai.agent.judge(...)` (the `Ai` namespace exposes `agent` as
// `typeof agent`, which now carries this property). Done as a typed
// property assignment rather than `Object.assign` so the generic
// signature is preserved for callers.
agent.judge = judgeAgent;

/**
 * Name → handler-set map shared between the `agent()` factory and its
 * per-call `Execution`. Each `.on()` registration mutates this map;
 * every `Execution` reads from the same reference so additions and
 * removals take effect mid-flight.
 */
type InstanceHandlerMap = Map<keyof AgentEventMap, Set<AgentEventHandler<keyof AgentEventMap>>>;

/**
 * Per-call driver that owns the full lifecycle of a single
 * `agent.execute()` or `agent.stream()` invocation.
 *
 * **Role.** An `Execution` is the short-lived state container and phase
 * orchestrator for one agent run. The public `agent()` factory stays purely
 * functional — all mutable bookkeeping (trips, tool calls, usage totals,
 * message history, terminal error, parsed output) lives here so each call
 * gets a fresh, isolated instance.
 *
 * **Responsibility.**
 * - Owns: building the initial message list, driving the bounded trip loop,
 *   dispatching tool calls safely, parsing the final output against the
 *   caller's schema, emitting lifecycle events (to both the user handler
 *   and, in stream mode, the `StreamController`), and producing the
 *   `AgentResult`.
 * - Does NOT own: how the model produces responses (delegated to
 *   `ModelContract.complete` / `ModelContract.stream`), how tools execute
 *   (delegated to `ToolContract.invoke`), the async-queue plumbing for
 *   streaming (delegated to `createAgentStream`), or any cross-call state
 *   (factory-level concerns live in `agent()`).
 *
 * Streaming mode is opt-in via the fourth constructor argument: pass a
 * `StreamController` and every event is mirrored into it while model calls
 * are driven via `model.stream()` instead of `model.complete()`. The public
 * contract of `execute()` says it never throws — `Execution` enforces that
 * by funneling every unexpected error into `this.error` and returning a
 * well-formed result regardless of what went wrong.
 *
 * Not exported — consumers interact only with the `agent()` factory (see
 * §4.2 of code-style.md — "per-call execution state across phases").
 *
 * @example
 * // Non-streaming — inside agent.execute():
 * const result = await new Execution(config, input, options).run();
 *
 * @example
 * // Streaming — inside agent.stream():
 * const { controller, stream } = createAgentStream();
 * void new Execution(config, input, options, controller).run();
 * return stream;
 */
class Execution<TOutput> {
  private readonly trips: LLMTrip[] = [];
  private readonly compactions: AgentCompactionRecord[] = [];
  /** Present only with `diagnostics.cacheFingerprint`. */
  private cacheTracker?: PromptFingerprintTracker;
  private readonly toolCalls: ToolCall[] = [];
  private readonly silentToolCalls = new Set<string>();
  /** Results of `memoize` tools in this run, keyed by tool + arguments. */
  private readonly toolMemo = new Map<string, MemoEntry>();
  private readonly usage: Usage = { input: 0, output: 0, total: 0 };
  private readonly messages: Message[] = [];
  private inputMessageIndex: number | undefined;
  private warnedClearAlways = false;
  /** Resolved system-prompt text sent to the model, captured for the report. */
  private systemPrompt?: string;
  /**
   * Registry name of the named `SystemPromptContract` this run resolved, when
   * the prompt carried a `meta.name`. Stamped onto the report so observers can
   * attribute the run to a specific registered prompt. Absent for raw-string,
   * anonymous-contract, or absent prompts.
   */
  private promptName?: string;
  /** Registry version label paired with {@link Execution.promptName}. */
  private promptVersion?: string;
  /** Trips answered after at least one `fallbackModel()` failover. */
  private fallbackTrips = 0;
  private readonly maxTrips: number;
  private readonly startedAt: Date;
  private readonly start = performance.now();
  /**
   * Stable run id. A caller-supplied `options.runId` wins (load-bearing
   * for durable resume — the snapshot key must stay constant across the
   * crash); otherwise a fresh id is generated. When `resumeFrom` is set
   * its `runId` is authoritative so the resumed run writes back to the
   * same key.
   */
  private readonly runId: string;
  private readonly logger: Logger = log;
  /**
   * Event names whose handler already threw once this run — so the
   * isolate-but-surface warning for a broken handler fires at most once
   * per event type, never spamming the log on a hot event (token
   * deltas, tool calls). See {@link surfaceHandlerError} (C5).
   */
  private readonly warnedHandlerEvents = new Set<string>();
  private readonly middleware: ReadonlyArray<
    NonNullable<AgentConfig<TOutput>["middleware"]>[number]
  >;
  private readonly middlewareState: MiddlewareState = new Map();
  /**
   * Set while the current trip's streamed text is held back for a
   * `trip.bufferStream` middleware; `runTripThroughPipeline` emits the
   * approved text once the pipeline returns.
   */
  private tripTextHeld = false;
  /**
   * The agent's own tools plus this run's skill tools (`loadSkill`, and
   * `saveSkill` when a review gate is configured). Built once per execution
   * because `loadSkillTool` closes over a per-run counter enforcing
   * `maxLoadsPerRun` — one tool instance per run = one budget per run. When
   * no skills library is attached this is just `config.tools`.
   */
  private readonly effectiveTools: ToolContract<unknown, unknown>[];
  /**
   * `config.contextEditing` with the skills tools added to the clear-exclude
   * list (unless `skills.protectFromClearing` is `false`).
   */
  private readonly contextEditing?: AgentContextEditingConfig;
  /** Epoch ms of the last model call this run made, for the skill-retention cache check. */
  private lastModelCallAt?: number;
  /** The system prompt split into stable and catalog blocks, when the skills catalog sits behind it. */
  private systemBlocks?: string[];
  /** The fixed prompt parts, counted once for this session (`promptComposition`). */
  private fixedPromptParts?: Promise<FixedPromptParts>;
  /** The composition of the trip now in flight, attached to its record. */
  private tripComposition?: PromptComposition;
  /** Lazily built compact-schema copies of `effectiveTools` — see `toolsForModel`. */
  private compactTools?: ToolContract<unknown, unknown>[];

  /** Per-turn trace of this run; absent when tracing is off. */
  private readonly recorder?: AgentTraceRecorder;
  /** Re-prompts sent for `actWhenAsked` this run. */
  private actReprompts = 0;
  /** Retry prompts sent after tool refusals this run. */
  private refusalRetries = 0;
  /** Refusals not yet answered by a retry or a later success of the same tool. */
  private pendingRefusals: Array<{ tool: string; reason: string; input: unknown }> = [];
  /** Backstops that already ran this run. */
  private readonly backstopsRun = new Set<AgentBackstop>();
  /** Scratch state shared by this run's backstops. */
  private readonly backstopState: Record<string, unknown> = {};
  /** Label for the next trip's input when the contract queued a re-prompt. */
  private nextTripInput?: string;

  private error?: AIError;
  /**
   * Continue turns this run has sent after an output-cap cut-off, bounded
   * by `continueOnOutputLimit`. Seeded from the resumed trips so a durable
   * resume keeps the same budget.
   */
  private continuations = 0;
  private data?: TOutput;
  private responseSchema?: Record<string, unknown>;
  /**
   * Resolved judge-safe preset for this run, or `undefined` when the
   * `judge` flag is off. When set, output parsing is lenient (tolerates
   * fenced blocks + surrounding prose) and repair auto-defaults to the
   * configured attempt count.
   */
  private readonly judgeConfig?: JudgeConfig;

  public constructor(
    private readonly config: ResolvedAgentConfig<TOutput>,
    private readonly input: string,
    private readonly options?: AgentExecuteOptions<TOutput>,
    private readonly streamController?: StreamController<AgentResult<TOutput>>,
    private readonly instanceHandlers?: InstanceHandlerMap,
    private readonly resumeFrom?: AgentSnapshot,
  ) {
    this.maxTrips = config.maxTrips ?? 10;
    this.middleware = config.middleware ?? [];
    this.judgeConfig = resolveJudgeConfig(config.judge);

    // Resolve the run id: a resumed run reuses the snapshot's key so it
    // writes back to the same record; otherwise a caller-supplied
    // `options.runId` wins (durable callers pass a stable key), else a
    // fresh id is generated. `startedAt` likewise restores from the
    // snapshot so the resumed report spans the whole run, not just the tail.
    this.runId = resumeFrom?.runId ?? options?.runId ?? generateRunId("agent");
    this.startedAt = resumeFrom ? new Date(resumeFrom.startedAt) : new Date();

    // Seed the accumulators from the snapshot on resume — re-hydrate the
    // assembled conversation, the completed trips, the dispatched tool
    // records, the running usage, and the resolved prompt/schema metadata.
    // Pushing directly into `this.trips` (rather than re-running `runTrip`)
    // is what keeps a resume from re-emitting completed trips' lifecycle
    // events or re-invoking their tools — the loop later starts at
    // `this.trips.length`. When `resumeFrom` is absent every accumulator
    // stays empty, so the non-durable path is byte-for-byte unchanged.
    if (resumeFrom) {
      this.messages.push(...resumeFrom.messages);
      // A persisted index is trusted only while it still points at a user
      // message; otherwise re-derive it as for snapshots that predate it.
      this.inputMessageIndex = isUserMessageIndex(this.messages, resumeFrom.inputMessageIndex)
        ? resumeFrom.inputMessageIndex
        : findExecutionInputIndex(this.messages, this.input);
      this.trips.push(...resumeFrom.trips);
      this.continuations = resumeFrom.trips.filter((trip) => trip.finishReason === "length").length;
      this.compactions.push(...(resumeFrom.compactions ?? []));
      this.toolCalls.push(...resumeFrom.toolCalls);
      mergeUsage(this.usage, resumeFrom.usage);
      this.systemPrompt = resumeFrom.systemPrompt;
      this.responseSchema = resumeFrom.responseSchema;
      this.promptName = resumeFrom.promptName;
      this.promptVersion = resumeFrom.promptVersion;
    }

    // Build this run's skill tools once with this run's id so the
    // per-run `maxLoadsPerRun` counter (closed over inside `loadSkillTool`)
    // is scoped to exactly this execution. `tools(runId)` already returns
    // `loadSkill` always and `saveSkill` only when a review gate is wired,
    // so no special-casing is needed here. `normalizeAgentTools` is a
    // passthrough for already-built `ToolContract`s — called for uniformity.
    const skillTools = config.skillsLib
      ? (normalizeAgentTools(config.skillsLib.tools(this.runId)) ?? [])
      : [];

    // Tools marked `defer: true` are withheld behind a catalogue, or passed
    // through (deferred last) when the model defers them natively.
    // A withheld tool is dispatched through the catalogue's `tool_call`
    // identity, which `resolveCatalogueCall` already resolves, so the
    // catalogue itself needs no field here.
    const resolvedTools = resolveDeferredTools([...(config.tools ?? []), ...skillTools], {
      native: config.model.capabilities?.deferredTools === true,
    });

    this.effectiveTools = resolvedTools.tools as ToolContract<unknown, unknown>[];

    // The skills tools must survive tool-result clearing, or an early skill
    // read is among the first results to go.
    this.contextEditing =
      skillTools.length > 0 && config.skillsLib?.settings?.protectFromClearing !== false
        ? withExcludedTools(
            config.contextEditing,
            skillTools.map((entry) => entry.name),
          )
        : config.contextEditing;

    const traceOptions = resumeFrom ? undefined : resolveTraceOptions(config.trace);

    if (traceOptions) {
      this.recorder = new AgentTraceRecorder({
        runId: this.runId,
        agent: config.name ?? config.model.name,
        version: config.version,
        model: { name: config.model.name, provider: config.model.provider },
        sessionId: options?.sessionId,
        input,
        options: traceOptions,
      });
    }
  }

  /**
   * Base middleware context shared by every level. `state` is the
   * single mutable bag threaded through `execute`, `trip`, and `tool`
   * hooks for the lifetime of this execution — fresh per `execute()`
   * call, never reused across runs.
   */
  private buildExecuteContext(): MiddlewareExecuteContext {
    return {
      agent: {
        name: this.config.name ?? this.config.model.name,
        isAnonymous: !this.config.name,
      },
      model: {
        name: this.config.model.name,
        provider: this.config.model.provider,
        pricing: this.config.model.pricing,
      },
      input: this.input,
      options: this.options as AgentExecuteOptions<unknown> | undefined,
      state: this.middlewareState,
      signal: this.options?.signal,
      streaming: !!this.streamController,
    };
  }

  /**
   * Entry point for a single agent execution. Wraps the real work
   * (`runCore`) in the `execute`-level middleware pipeline, then
   * emits the terminal `agent.completed` / `agent.error` events and
   * closes the stream (if any) with the post-pipeline result — so
   * middleware that short-circuits or transforms the final result
   * still produces a well-formed public outcome.
   *
   * Must never throw: any error that escapes the pipeline is
   * converted into an `AgentResult` with `error` populated before
   * returning, preserving the `agent.execute()` public contract.
   */
  public async run(): Promise<AgentResult<TOutput>> {
    const context = this.buildExecuteContext();

    let result: AgentResult<TOutput>;

    try {
      result = (await runPipeline(
        this.middleware,
        "execute",
        context,
        () => this.runCore(),
        this.logger,
      )) as AgentResult<TOutput>;
    } catch (thrown) {
      this.error = this.toAIError(thrown);
      result = this.buildResult();
    }

    if (this.recorder) {
      const status = result.report.status;

      this.recorder.finish({
        status:
          status === "failed" || status === "cancelled" || status === "incomplete"
            ? status
            : "completed",
        usage: result.usage,
        error: result.error,
      });
    }

    if (result.error) {
      this.emit("agent.error", { error: result.error });
    }

    this.emit("agent.completed", { result });

    // Fire the `onComplete` hook with a flat payload (runId +
    // durationMs pre-extracted) for audit-log consumers. Awaited but
    // errors swallowed so consumer bugs cannot crash the agent or
    // interfere with the result returned to the caller.
    await this.fireCompleteHook(result);

    // Route the finished report to any resolved observers (F1/F3).
    // Gated by `config.observe` + the global observe-all flag; a no-op
    // when nothing resolves. Observer errors are swallowed inside
    // `notifyObservers`, so they never break the run — mirroring the
    // onUsage / onComplete hook policy.
    await notifyObservers(this.config.observe, result.report);

    // Auto-nest into the enclosing orchestration run when this agent
    // executed inside a supervisor/orchestrator/team intent callback
    // (an ambient `RunFrame` is installed). Captures this report onto
    // the callback's `children[]` and relinks its lineage — so an
    // `agent.execute(...)` called directly inside a `run()` callback
    // shows up nested with its tools, instead of being lost as a
    // separate top-level execution. No-op for standalone runs.
    captureChildReport(result.report);

    this.streamController?.end(result);

    return result;
  }

  /**
   * Inner body wrapped by the `execute`-level pipeline. Drives the
   * full lifecycle — build messages → emit starting → run trip loop
   * → parse output → build result. Catches any unexpected throw and
   * funnels it into `this.error` so the returned result is always
   * well-formed; `execute`-level `after` hooks receive the result,
   * with `error` populated when things went wrong.
   */
  private async runCore(): Promise<AgentResult<TOutput>> {
    // Completed-run short-circuit. A resume of a snapshot whose run
    // already COMPLETED re-runs nothing — the stored trips ARE the
    // result. Rebuild the final result from the re-hydrated accumulators
    // and return, so resume is idempotent (mirrors the supervisor
    // "resume is a no-op and returns the final state"). A `failed` or
    // `cancelled` snapshot is intentionally NOT short-circuited — those
    // are exactly the runs a caller resumes to retry the remaining work
    // after fixing the cause, so they re-enter the trip loop below.
    if (this.resumeFrom && this.resumeFrom.status === "completed") {
      return this.rebuildResumedResult(this.resumeFrom);
    }

    try {
      // On resume the conversation is already hydrated from the snapshot,
      // so skip the (re)build of the initial messages AND the
      // `agent.starting` emit — those belong to the original run. A fresh
      // run (resumeFrom absent) takes the normal path unchanged.
      if (!this.resumeFrom) {
        await this.buildInitialMessages();

        this.emit("agent.starting", { input: this.input });

        await this.runBackstops("before", undefined, 0);
      }

      await this.runTripLoop();

      const parseOutcome = await this.parseOutput();

      if (parseOutcome === "failed" && this.resolveRepairAttempts() > 0) {
        await this.runRepairLoop();
      }
    } catch (thrown) {
      this.error = this.toAIError(thrown);
    }

    // Terminal checkpoint — persist the final state so a completed-run
    // resume short-circuits to the stored result, then optionally drop
    // the snapshot when `deleteOnComplete` is set and the run succeeded.
    // No-op when `durable` is absent.
    await this.checkpoint(this.resolveSnapshotStatus());

    if (!this.error && this.config.durable?.deleteOnComplete) {
      const outcome = await deleteAgentSnapshot({
        durable: this.config.durable,
        runId: this.runId,
      });

      if (!outcome.ok) {
        this.logger.warn(LOG_MODULE, "snapshot.delete.failed", "durable snapshot delete failed", {
          runId: this.runId,
          error: outcome.error instanceof Error ? outcome.error.message : String(outcome.error),
        });
      }
    }

    return this.buildResult();
  }

  /**
   * Resolve the system prompt (string or `SystemPromptContract`), merge
   * placeholders from config + execute options, inject a structured-output
   * instruction when the caller wants typed output but the model can't
   * enforce it natively, prepend any conversation history, and append the
   * user input. Produces the initial `messages` array the first trip sends
   * to the model. Runs exactly once per execution.
   */
  private async buildInitialMessages(): Promise<void> {
    const { messages, responseSchema, systemPrompt, promptName, promptVersion } =
      await buildAgentInputMessages({
        config: this.config,
        input: this.input,
        options: this.options,
      });
    this.messages.push(...messages);
    this.responseSchema = responseSchema;
    this.systemPrompt = systemPrompt;
    this.promptName = promptName;
    this.promptVersion = promptVersion;

    await this.injectSkills();
    // The input builder appends the execution input after caller history;
    // skill injection may prepend a system message, so record the index last.
    this.inputMessageIndex = this.messages.length - 1;
  }

  /**
   * Add the skills library's contribution to the system prompt — the
   * always-injected metadata catalog, then (only under `inject`) the
   * preloaded skill bodies — behind the developer's resolved system prompt
   * (in front of it with `catalogPlacement: "before"`). Never replaces the
   * developer prompt.
   *
   * No-op when no skills library is attached. `catalogPrompt` returns `""`
   * when nothing is in scope and `preload` returns `[]` when `inject` is
   * omitted (the default), so adding them is a no-op in those cases too.
   *
   * Awaited inside `buildInitialMessages`, which runs inside `runCore`'s
   * try/catch — a source/embedder failure funnels into `this.error` like
   * any other build failure, no new error handling needed.
   */
  private async injectSkills(): Promise<void> {
    const lib = this.config.skillsLib;

    if (!lib) {
      return;
    }

    const catalogBlock = await lib.catalogPrompt(this.input);
    const preloaded = await lib.preload(this.input);

    const blocks: string[] = [];

    if (catalogBlock) {
      blocks.push(catalogBlock);
    }

    for (const record of preloaded) {
      if (record.body) {
        blocks.push(record.body);
      }
    }

    if (blocks.length === 0) {
      return;
    }

    const skillsBlock = blocks.join("\n\n");
    const developerPrompt = this.systemPrompt;

    // Default: the catalog goes behind the developer's prompt as its own
    // block, so editing a skill leaves the stable prefix (and its cache)
    // alone. The block is built once here and stays as it is for the whole
    // run; `placement: "before"` restores the older order.
    const placement = lib.settings?.catalogPlacement ?? "after";
    const merged = !developerPrompt
      ? skillsBlock
      : placement === "before"
        ? `${skillsBlock}\n\n${developerPrompt}`
        : `${developerPrompt}\n\n${skillsBlock}`;

    if (developerPrompt && placement === "after") {
      this.systemBlocks = [developerPrompt, skillsBlock];
    }

    this.systemPrompt = merged;

    const firstMessage = this.messages[0];

    if (firstMessage?.role === "system") {
      firstMessage.content = merged;
    } else {
      this.messages.unshift({ role: "system", content: merged });
    }
  }

  /**
   * Drive sequential trips up to `maxTrips`. Each trip may stop the loop
   * naturally (model returned a non-tool-call finish), abort it (model
   * threw), or continue it (model requested tools). When the loop exits
   * after the cap without a natural stop, records a "Max trips exceeded"
   * error so the caller can distinguish runaway tool loops from a real result.
   */
  private async runTripLoop(): Promise<void> {
    // Start at the resumed offset, not 0. On a fresh run `this.trips`
    // is empty so this is `0` and the loop behaves exactly as before; on
    // a resume the already-settled trips are skipped entirely — their
    // model calls and tool dispatches are never re-issued.
    // A resumed run whose last trip ended it (tool_stop) has nothing left to do.
    if (this.trips[this.trips.length - 1]?.finishReason === "tool_stop") {
      return;
    }

    for (let tripIndex = this.trips.length; tripIndex < this.maxTrips; tripIndex++) {
      if (this.options?.signal?.aborted) {
        this.error = this.makeCancelledError();
        return;
      }

      const tripInput =
        tripIndex === 0
          ? this.input
          : (this.nextTripInput ??
            (isContinuedFinish(this.trips[tripIndex - 1]?.finishReason)
              ? "[continue]"
              : "[tool results]"));

      this.nextTripInput = undefined;
      const outcome = await this.runTrip(tripIndex, tripInput);

      if (outcome === "error" || outcome === "stop") {
        return;
      }
    }

    const lastTrip = this.trips[this.trips.length - 1];

    if (lastTrip?.finishReason === "tool_calls" || lastTrip?.finishReason === "pause_turn") {
      this.error = new AgentMaxTripsError("Max trips exceeded", {
        maxTrips: this.maxTrips,
      });
    }
  }

  /**
   * Execute one round-trip to the model. Aggregates usage into the running
   * total, dispatches any requested tool calls, appends the assistant +
   * tool-result messages for the next trip, and records an `LLMTrip`.
   * Returns an outcome that tells `runTripLoop` whether to continue, stop,
   * or abort.
   */
  private async runTrip(
    tripIndex: number,
    tripInput: string,
  ): Promise<"continue" | "stop" | "error"> {
    this.emit("agent.trip.started", { tripIndex, input: tripInput });

    this.traceTurnStart(tripIndex, tripInput);

    const tripStartedAt = new Date();
    const tripStart = performance.now();

    let response: ModelResponse;

    try {
      response = await this.runTripThroughPipeline(tripIndex);
    } catch (thrown) {
      this.error = this.toAIError(thrown);

      const failedTrip: LLMTrip = {
        index: tripIndex,
        input: tripInput,
        output: "",
        finishReason: "error",
        startedAt: tripStartedAt.toISOString(),
        endedAt: new Date().toISOString(),
        duration: performance.now() - tripStart,
        usage: { input: 0, output: 0, total: 0 },
        error: this.error,
      };

      this.trips.push(failedTrip);

      this.recorder?.endTurn(failedTrip);

      this.emit("agent.trip.completed", { trip: failedTrip });
      this.emit("agent.error", { error: this.error });

      // Persist the failed trip too, so a resume sees it in the ledger
      // and the terminal checkpoint records the run as `failed`. The
      // trip's model call already threw — there is no tool side effect to
      // double-count here. No-op when `durable` is absent.
      await this.checkpoint("failed");

      return "error";
    }

    // Attach per-trip cost breakdown using the model's pricing table
    // (when configured). Done at the framework boundary so stored trip
    // records carry historical cost — Panoptic and other archive
    // consumers never re-derive against today's pricing, and the
    // input/output/cached split stays queryable without joining to a
    // pricing table at all.
    if (response.usage.cost === undefined) {
      response.usage.cost = computeCost(response.usage, this.config.model.pricing);
    }

    // Roll the trip into the agent total via the shared all-channel merge
    // (was missing reasoningTokens / cacheWriteTokens). `response.usage.cost`
    // is computed just above, so the cost lane merges identically.
    mergeUsage(this.usage, response.usage);
    this.lastModelCallAt = Date.now();

    // Fire the `onUsage` hook with a flat, pre-packaged payload so
    // cost-ledger code receives stable identity (runId, model+provider)
    // without joining from elsewhere. Awaited but errors swallowed.
    await this.fireUsageHook(tripIndex, response.usage);

    const fingerprinted = this.cacheTracker?.finish(response.usage);

    if (fingerprinted?.cacheMiss) {
      this.emit("agent.trip.cache-miss-cause", { tripIndex, ...fingerprinted.cacheMiss });
    }

    // A response cut off by the output cap or the context window has no
    // complete answer. Any tool call it carries may have truncated input,
    // so it is never dispatched.
    const truncation = resolveTruncation(response.finishReason);
    const truncatedToolCalls =
      truncation && response.toolCalls && response.toolCalls.length > 0
        ? response.toolCalls
        : undefined;

    const serverToolCalls = response.serverToolCalls ?? [];
    const isToolCallTrip =
      response.finishReason === "tool_calls" &&
      (Boolean(response.toolCalls?.length) || serverToolCalls.length > 0);

    // A paused turn (Anthropic `pause_turn`, long-running server tools)
    // resumes by sending the assistant turn back unchanged — so it is
    // replayed into the history and the loop continues, within maxTrips.
    const isPausedTrip = response.finishReason === "pause_turn";

    const tripToolCalls: ToolCall[] = [];
    let stoppedByTools = false;

    if (isToolCallTrip) {
      this.messages.push({
        role: "assistant",
        content: response.content,
        toolCalls: [...(response.toolCalls ?? []), ...serverToolCalls],
        ...(response.blocks ? { blocks: response.blocks } : {}),
      });

      // Hosted continuations never enter function dispatch or application tool hooks.
      for (const call of serverToolCalls) {
        this.messages.push({ role: "tool", toolCallId: call.id, content: call.result });
      }
      if (response.toolCalls?.length) {
        tripToolCalls.push(...(await this.dispatchToolCalls(response.toolCalls, tripIndex)));
        stoppedByTools = await this.toolsEndTheRun(tripToolCalls, response.content, tripIndex);
      }
    } else if (isPausedTrip) {
      this.messages.push({
        role: "assistant",
        content: response.content,
        ...(response.blocks ? { blocks: response.blocks } : {}),
      });
    }

    const trip: LLMTrip = {
      index: tripIndex,
      input: tripInput,
      output: response.content,
      finishReason: stoppedByTools ? "tool_stop" : response.finishReason,
      startedAt: tripStartedAt.toISOString(),
      endedAt: new Date().toISOString(),
      duration: performance.now() - tripStart,
      usage: response.usage,
      ...(this.tripComposition ? { composition: this.tripComposition } : {}),
      ...(fingerprinted ? { promptFingerprint: fingerprinted.fingerprint } : {}),
      ...(response.providerMetadata ? { providerMetadata: response.providerMetadata } : {}),
      toolCalls: tripToolCalls.length > 0 ? tripToolCalls : undefined,
      ...(truncatedToolCalls ? { truncatedToolCalls } : {}),
      ...(response.blocks ? { blocks: response.blocks } : {}),
    };

    const continued = truncation ? this.queueContinuation(truncation, response, tripIndex) : false;

    if (truncation && !continued) {
      this.error = new AgentIncompleteError(
        truncation === "output_limit"
          ? "The model's response was cut off by the output token limit"
          : "The conversation filled the model's context window before the response finished",
        {
          reason: truncation,
          tripIndex,
          continuations: this.continuations,
          context: {
            finishReason: response.finishReason,
            ...(truncatedToolCalls
              ? { truncatedToolCalls: truncatedToolCalls.map((call) => call.name) }
              : {}),
          },
        },
      );
    }

    this.tripComposition = undefined;
    this.trips.push(trip);

    if ((response.fallbackAttempts ?? 0) > 0) {
      this.fallbackTrips += 1;
    }

    this.recorder?.endTurn(trip);

    this.emit("agent.trip.completed", { trip });

    // Per-trip durable checkpoint. Sits AFTER the trip push + the
    // `agent.trip.completed` emit and AFTER every tool this trip
    // requested has been dispatched (the block above) — the only point
    // where `messages`, `trips`, `toolCalls`, and `usage` are mutually
    // consistent. Swallow-and-log: a failed checkpoint never aborts the
    // run, it only loses resume-ability from here. No-op when `durable`
    // is absent.
    await this.checkpoint("running");

    if (truncation) {
      return continued ? "continue" : "error";
    }

    if (isPausedTrip) {
      return "continue";
    }

    if (!isToolCallTrip) {
      // Opt-in tool-use contract: backstops, refusal retry and
      // act-when-asked may queue one more trip instead of ending the run.
      if (await this.queueContractReprompt(response, tripIndex)) {
        return "continue";
      }

      return "stop";
    }

    // Terminate the trip loop when EVERY tool call this trip is
    // `mode: "silent"`. Silent tools don't feed their result back
    // to the model — the prose the model streamed alongside the
    // tool call IS the final reply. The "all" rule is load-bearing:
    // if any feedback tool was called too, its result still needs
    // to round-trip, so we must continue.
    //
    // Composite (`asTool`-wrapped) tools never set `mode: "silent"`
    // in v1 — silent-composite mechanics are deferred per plan
    // 2026-05-07-silent-tools.md (Q4). They behave as feedback.
    if (stoppedByTools && serverToolCalls.length === 0) {
      return "stop";
    }

    const allSilent =
      serverToolCalls.length === 0 &&
      (response.toolCalls ?? []).every((request) => this.silentToolCalls.has(request.id));

    return allSilent ? "stop" : "continue";
  }

  /**
   * Whether the tool calls a trip just ran end the run: a successful call
   * to a tool listed in `stopAfterTools` or declaring `endsTurn`, or
   * `stopWhen` returning `true`. Failed calls never trigger the tool-level
   * rules. A throwing `endsTurn` / `stopWhen` counts as `false`.
   */
  private async toolsEndTheRun(
    calls: readonly ToolCall[],
    text: string,
    tripIndex: number,
  ): Promise<boolean> {
    const stopNames = this.config.stopAfterTools;
    const stopWhen = this.config.stopWhen;

    for (const call of calls) {
      if (call.error) continue;

      if (stopNames?.includes(call.name)) return true;

      const endsTurn = this.effectiveTools.find((entry) => entry.name === call.name)?.endsTurn;

      try {
        if (
          endsTurn === true ||
          (typeof endsTurn === "function" &&
            endsTurn({ input: call.input as never, output: call.output as never }))
        ) {
          return true;
        }
      } catch (thrown) {
        this.logger.warn(LOG_MODULE, "endsTurn.error", "a tool's endsTurn threw and was ignored", {
          runId: this.runId,
          tool: call.name,
          error: thrown instanceof Error ? thrown.message : String(thrown),
        });
      }
    }

    if (!stopWhen) return false;

    try {
      return Boolean(
        await stopWhen({
          tripIndex,
          toolCalls: calls,
          text,
          usage: this.usage,
          messages: this.messages,
        }),
      );
    } catch (thrown) {
      this.logger.warn(LOG_MODULE, "stopWhen.error", "stopWhen threw and was ignored", {
        runId: this.runId,
        tripIndex,
        error: thrown instanceof Error ? thrown.message : String(thrown),
      });

      return false;
    }
  }

  /**
   * After a response cut off by the output cap, append the continue turn
   * when `continueOnOutputLimit` allows another one and a trip is left
   * under `maxTrips`. Returns whether the run continues.
   *
   * The partial text is replayed as an assistant turn (with its provider
   * blocks when nothing was cut off mid-call) followed by a user turn
   * asking the model to continue. A tool call that was being written is
   * dropped from the history — it never ran — and the continue turn says
   * so. An empty partial turn is not replayed: providers reject empty
   * assistant messages. A full context window is never continued.
   */
  private queueContinuation(
    truncation: AgentIncompleteReason,
    response: ModelResponse,
    tripIndex: number,
  ): boolean {
    if (truncation !== "output_limit") {
      return false;
    }

    if (this.continuations >= this.resolveContinueOnOutputLimit()) {
      return false;
    }

    // `tripIndex + 1` trips will exist once this one is recorded.
    if (tripIndex + 1 >= this.maxTrips) {
      return false;
    }

    const cutMidToolCall = response.toolCalls !== undefined && response.toolCalls.length > 0;

    if (response.content.length > 0) {
      this.messages.push({
        role: "assistant",
        content: response.content,
        ...(response.blocks && !cutMidToolCall ? { blocks: response.blocks } : {}),
      });
    }

    this.messages.push({
      role: "user",
      content: cutMidToolCall ? CONTINUE_AFTER_TOOL_CALL_PROMPT : CONTINUE_AFTER_TEXT_PROMPT,
    });

    this.continuations++;

    this.logger.warn(LOG_MODULE, "output.continuing", "response hit the output limit; continuing", {
      runId: this.runId,
      tripIndex,
      continuation: this.continuations,
      cutMidToolCall,
    });

    return true;
  }

  /** Record the start of a turn in the agent trace. No-op when tracing is off. */
  private traceTurnStart(tripIndex: number, tripInput: string): void {
    if (!this.recorder) return;

    try {
      this.recorder.startTurn(tripIndex, tripInput, this.messages, this.buildModelCallOptions());
    } catch {
      // Tracing never fails a run.
    }
  }

  /**
   * Record a settled tool call in the trace and, when `onToolRefusal` is
   * on, track refusals the model has not yet answered with a valid call.
   */
  private noteToolCall(record: ToolCall): void {
    const refusalConfig = resolveRefusalConfig(this.config.onToolRefusal);
    const reason = refusalReason(record, refusalConfig?.isRefusal);

    this.recorder?.toolCall(record, reason);

    if (!refusalConfig) return;

    if (reason) {
      this.pendingRefusals.push({ tool: record.name, reason, input: record.input });
    } else if (record.status !== "failed") {
      this.pendingRefusals = this.pendingRefusals.filter((refusal) => refusal.tool !== record.name);
    }
  }

  /** Log a tool-use contract action and put it in the trace. */
  private recordContractEvent(event: ToolUseContractEvent): void {
    this.recorder?.contractEvent(event);

    this.logger.info(LOG_MODULE, `contract.${event.type}`, "tool-use contract acted", {
      runId: this.runId,
      ...event,
    });
  }

  /**
   * After a model answer that would end the run, decide whether the
   * tool-use contract wants one more trip. Order: backstops (always run,
   * for their side effects), then a retry after an unanswered tool
   * refusal, then `actWhenAsked`. Queues the hint as a user message and
   * returns true when a trip should follow. Does nothing, and returns
   * false, when none of the options is configured.
   */
  private async queueContractReprompt(
    response: ModelResponse,
    tripIndex: number,
  ): Promise<boolean> {
    const { actWhenAsked, backstops } = this.config;
    const refusalConfig = resolveRefusalConfig(this.config.onToolRefusal);

    if (!actWhenAsked && !refusalConfig && !backstops?.length) return false;

    const backstopPrompt = await this.runBackstops("after", response.content, tripIndex);

    // `tripIndex + 1` trips will exist once this one is recorded.
    if (tripIndex + 1 >= this.maxTrips) return false;

    let hint: string | undefined;

    if (backstopPrompt) {
      hint = backstopPrompt;
    } else if (
      refusalConfig &&
      this.refusalRetries < refusalConfig.retries &&
      this.pendingRefusals.length > 0
    ) {
      const refusal = this.pendingRefusals[this.pendingRefusals.length - 1];

      if (refusal) {
        hint =
          resolveHint(refusalConfig.hint, { ...refusal, tripIndex }) ??
          defaultRefusalHint(refusal.tool, refusal.reason);

        this.refusalRetries++;
        this.pendingRefusals = [];
        this.recordContractEvent({
          type: "refusal-retry",
          tripIndex,
          tool: refusal.tool,
          reason: refusal.reason,
          hint,
        });
      }
    } else if (
      actWhenAsked &&
      this.actReprompts < (actWhenAsked.maxReprompts ?? 1) &&
      matchesIntent(this.input, actWhenAsked.intents) &&
      !requiredToolsCalled(this.toolCalls, actWhenAsked.requiredTools, actWhenAsked.require)
    ) {
      hint =
        resolveHint(actWhenAsked.hint, {
          input: this.input,
          reply: response.content,
          requiredTools: actWhenAsked.requiredTools,
          tripIndex,
        }) ?? defaultActHint(actWhenAsked.requiredTools);

      this.actReprompts++;
      this.recordContractEvent({
        type: "act-reprompt",
        tripIndex,
        requiredTools: [...actWhenAsked.requiredTools],
        hint,
      });
    }

    if (!hint) return false;

    if (response.content.length > 0) {
      this.messages.push({ role: "assistant", content: response.content });
    }

    this.messages.push({ role: "user", content: hint });
    this.nextTripInput = "[contract hint]";

    return true;
  }

  /**
   * Run the backstops of one phase whose `detect` fires. Each backstop runs
   * at most once per run, so a re-prompted answer does not repeat its side
   * effect. A `prompt` returned from a `"before"` backstop is added to the
   * conversation here; from an `"after"` backstop it is returned for the
   * caller to send as a re-prompt. A throwing backstop is logged and skipped.
   */
  private async runBackstops(
    phase: BackstopPhase,
    reply: string | undefined,
    tripIndex: number,
  ): Promise<string | undefined> {
    const prompts: string[] = [];

    for (const backstop of this.config.backstops ?? []) {
      if ((backstop.phase ?? "after") !== phase || this.backstopsRun.has(backstop)) continue;

      const name = backstop.name ?? "backstop";
      const turn: BackstopTurn = {
        phase,
        runId: this.runId,
        input: this.input,
        ...(reply !== undefined ? { reply } : {}),
        tripIndex,
        toolCalls: this.toolCalls,
        messages: this.messages,
      };

      try {
        if (!(await backstop.detect(turn))) continue;

        this.backstopsRun.add(backstop);

        const outcome = (await backstop.run({
          ...turn,
          agent: this.config.name ?? this.config.model.name,
          state: this.backstopState,
        })) as BackstopOutcome | undefined;
        const prompt =
          outcome && typeof outcome.prompt === "string" && outcome.prompt.length > 0
            ? outcome.prompt
            : undefined;

        this.recordContractEvent({
          type: "backstop",
          tripIndex,
          name,
          phase,
          prompted: prompt !== undefined,
        });

        if (prompt) prompts.push(prompt);
      } catch (thrown) {
        this.logger.warn(LOG_MODULE, "backstop.error", "a backstop threw and was skipped", {
          runId: this.runId,
          backstop: name,
          error: thrown instanceof Error ? thrown.message : String(thrown),
        });
      }
    }

    if (prompts.length === 0) return undefined;

    const joined = prompts.join("\n\n");

    if (phase === "before") {
      this.messages.push({ role: "user", content: joined });

      return undefined;
    }

    return joined;
  }

  /**
   * Resolve how many continue turns one run may send after output-cap
   * cut-offs: per-call option, then agent config, then `0`. Anything that
   * is not a non-negative integer counts as `0`.
   */
  private resolveContinueOnOutputLimit(): number {
    const limit = this.options?.continueOnOutputLimit ?? this.config.continueOnOutputLimit;

    return limit !== undefined && Number.isInteger(limit) && limit > 0 ? limit : 0;
  }

  /**
   * Route `getModelResponse` through the `trip`-level middleware
   * pipeline. `trip.before` hooks can short-circuit the trip by
   * returning a synthetic `ModelResponse` (semantic cache hit).
   * `trip.after` hooks can transform the response before the trip
   * record is built or any tool calls are dispatched. `trip.onError`
   * hooks can recover from provider failures (fallback chain).
   */
  private async runTripThroughPipeline(tripIndex: number): Promise<ModelResponse> {
    const retention = this.config.skillsLib?.settings?.retention;

    if (retention) {
      const record = retireUnusedSkillBodies(retention, this.messages, {
        tripIndex,
        skillToolName: LOAD_SKILL_TOOL_NAME,
        lastCallAt: this.lastModelCallAt ?? latestMessageTime(this.messages),
      });

      if (record) {
        this.logger.debug(LOG_MODULE, "skills.retired", "retired unused skill bodies", {
          runId: this.runId,
          ...record,
        });
      }
    }

    const editing = this.contextEditing;
    const editRule = resolveRule(editing);

    if (editing && editRule && !this.editsContextNatively()) {
      const callOptions = this.buildModelCallOptions();
      if (editRule.afterTokens === undefined && !this.warnedClearAlways) {
        this.warnedClearAlways = true;
        this.logger.warn(
          LOG_MODULE,
          "context.edit.always",
          "contextEditing.clearToolResults has no afterTokens, so it rewrites the history on every trip and defeats prompt caching; set afterTokens",
          { runId: this.runId },
        );
      }

      const record = await clearOldToolResults(
        editRule,
        this.messages,
        callOptions,
        tripIndex,
        modelContextWindow(this.config.model),
      );

      if (record) {
        this.logger.debug(LOG_MODULE, "context.edited", "cleared old tool results", {
          runId: this.runId,
          ...record,
        });
        this.emit("agent.context.edited", {
          tripIndex,
          clearedResults: record.clearedResults,
          tokensBefore: record.inputTokens,
          tokensAfter: record.tokensAfter,
        });
      }
    }

    if (this.config.compaction) {
      const callOptions = this.buildModelCallOptions();
      const outcome = await compactAgentMessages(
        this.config.compaction,
        this.messages,
        callOptions,
        tripIndex,
        this.inputMessageIndex,
        modelContextWindow(this.config.model),
      );
      if (callOptions.signal?.aborted) throw this.makeCancelledError();
      // An unknown window repeats every trip; record it once per run.
      const repeatedSkip =
        outcome.record?.reason === "unknown-window" &&
        this.compactions.some((entry) => entry.reason === "unknown-window");
      if (outcome.record && !repeatedSkip) this.compactions.push(outcome.record);
      if (outcome.messages) {
        this.messages.splice(0, this.messages.length, ...outcome.messages);
        this.inputMessageIndex = outcome.inputMessageIndex;
      }
    }
    const context: MiddlewareTripContext = {
      ...this.buildExecuteContext(),
      tripIndex,
      messages: this.messages,
    };

    this.tripTextHeld = false;

    const response = (await runPipeline(
      this.middleware,
      "trip",
      context,
      () => this.getModelResponse(tripIndex),
      this.logger,
    )) as ModelResponse;

    // The streamed text was held for a `bufferStream` middleware: release
    // what its `trip.after` approved (possibly rewritten) as one delta.
    if (this.tripTextHeld) {
      this.tripTextHeld = false;

      if (response.content) {
        this.emit("agent.trip.streaming", { delta: response.content, tripIndex });
      }
    }

    return response;
  }

  /**
   * Whether streamed text must wait for `trip.after`: some middleware
   * checks or rewrites the response text (an output guardrail) and set
   * `trip.bufferStream`. Emitting deltas first would hand the consumer
   * text the check later redacts or rejects.
   */
  private holdsStreamedText(): boolean {
    return this.middleware.some((entry) => entry.trip?.bufferStream === true);
  }

  /** Whether the model edits context itself, so the agent only passes the hint. */
  private editsContextNatively(): boolean {
    return (
      this.contextEditing?.native !== false &&
      this.config.model.capabilities?.nativeContextEditing === true
    );
  }

  /**
   * The function-tool list as sent to the model (provider tools travel
   * separately as `providerTools`), with their
   * schemas compacted when `toolSchemas` (per call, else agent config) is
   * `"compact"`. Compacted copies are built once and reused; dispatch
   * and validation always use the originals.
   */
  private toolsForModel(
    functionTools: ToolContract<unknown, unknown>[],
  ): ToolContract<unknown, unknown>[] {
    const mode = this.options?.toolSchemas ?? this.config.toolSchemas ?? "full";

    if (mode !== "compact") {
      return functionTools;
    }

    this.compactTools ??= compactToolSchemas(functionTools);

    return this.compactTools;
  }

  /**
   * Exact call options shared by preflight compaction and generation.
   * `ai.providerTool()` entries travel as `providerTools` (sent verbatim
   * by the adapter they name), never as function tools; they stay in
   * `effectiveTools` so client-run provider tools dispatch by name.
   */
  private buildModelCallOptions(): ModelCallOptions {
    const functionTools = this.effectiveTools.filter((entry) => !isProviderTool(entry));
    const providerTools = this.effectiveTools.filter(isProviderTool);
    const runOptions = this.runModelOptions();
    const nativeEditing =
      this.contextEditing && this.editsContextNatively()
        ? nativeContextEditingHint(this.contextEditing, modelContextWindow(this.config.model))
        : undefined;

    return {
      ...(nativeEditing ? { contextEditing: nativeEditing } : {}),
      ...(this.systemBlocks ? { systemBlocks: [...this.systemBlocks] } : {}),
      ...this.config.modelOptions,
      ...runOptions,
      tools: this.toolsForModel(functionTools),
      ...(providerTools.length > 0
        ? {
            providerTools: [
              ...(runOptions.providerTools ?? this.config.modelOptions?.providerTools ?? []),
              ...providerTools.map(({ provider, definition }) => ({ provider, definition })),
            ],
          }
        : {}),
      ...(this.responseSchema ? { responseSchema: this.responseSchema } : {}),
      ...(this.options?.signal ? { signal: this.options.signal } : {}),
    };
  }

  /**
   * This run's `AgentExecuteOptions.modelOptions`, minus the fields the run
   * owns (`tools`, `signal`, `responseSchema`). Shallow: a nested object
   * replaces the agent's value for the whole key.
   */
  private runModelOptions(): ModelCallOptions {
    const perCall = this.options?.modelOptions;

    if (!perCall) {
      return {};
    }

    const { tools: _tools, signal: _signal, responseSchema: _responseSchema, ...rest } = perCall;

    return rest;
  }

  /**
   * With `promptComposition`, split the trip about to be sent into its
   * parts. The fixed parts (tools, system prompt) are counted on the first
   * trip and reused after that; a counting failure falls back to estimates
   * inside `countFixedPromptParts`, so it never fails the trip.
   */
  private async recordComposition(options: ModelCallOptions): Promise<void> {
    const setting = this.config.promptComposition;

    if (!setting) return;

    const charsPerToken = typeof setting === "object" ? setting.charsPerToken : undefined;

    this.fixedPromptParts ??= countFixedPromptParts(
      this.config.model,
      this.systemPrompt,
      options,
      charsPerToken,
    );

    try {
      this.tripComposition = composePrompt(
        await this.fixedPromptParts,
        this.messages,
        charsPerToken,
      );
    } catch (error) {
      // A diagnostic never fails a trip: report nothing for it instead.
      this.fixedPromptParts = undefined;
      this.tripComposition = undefined;
      this.logger.debug(LOG_MODULE, "composition.failed", "prompt composition unavailable", {
        runId: this.runId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Produce the `ModelResponse` for the current trip. In non-streaming
   * mode, delegates straight to `model.complete()`. In streaming mode,
   * drains `model.stream()` while emitting `streaming` events per delta
   * and accumulates the chunks into the same `ModelResponse` shape, so the
   * rest of the trip pipeline (tool dispatch, trip record, usage
   * aggregation) stays identical between the two modes.
   */
  private async getModelResponse(tripIndex: number): Promise<ModelResponse> {
    const baseOptions = this.buildModelCallOptions();

    await this.recordComposition(baseOptions);

    if (this.config.diagnostics?.cacheFingerprint) {
      this.cacheTracker ??= new PromptFingerprintTracker(this.config.model.name);
      this.cacheTracker.begin(this.messages, baseOptions);
    }

    if (!this.streamController) {
      return this.config.model.complete(this.messages, baseOptions);
    }

    // `agent.stream()` surfaces reasoning, tool-argument and mid-stream
    // usage chunks as events, so ask for all of them unless the caller
    // set `streamChunks` in `modelOptions` (e.g. `false` to keep the
    // event volume down).
    const callOptions: ModelCallOptions =
      baseOptions.streamChunks === undefined ? { ...baseOptions, streamChunks: true } : baseOptions;

    let content = "";
    let finishReason: FinishReason = "stop";
    let fallbackAttempts: number | undefined;
    let usage: Usage = { input: 0, output: 0, total: 0 };
    let blocks: ProviderContentBlock[] | undefined;
    let providerMetadata: ModelResponse["providerMetadata"];
    let serverToolCalls: ModelResponse["serverToolCalls"];
    const toolCalls: ModelToolCallRequest[] = [];
    const recoveredCalls: ModelToolCallRequest[] = [];
    // Output checks run in `trip.after`; until then the text stays in
    // `content` (`runTripThroughPipeline` releases the approved text).
    const holdText = this.holdsStreamedText();
    this.tripTextHeld = holdText;

    const guardConfig = this.resolveStreamingToolGuard();
    const guard = guardConfig
      ? new JsonStreamGuard({
          tools: this.effectiveTools as ReadonlyArray<ToolContract<unknown, unknown>>,
          maxBufferBytes: guardConfig.maxBufferBytes,
          onSafeDelta: (delta) => {
            content += delta;

            if (!holdText) {
              this.emit("agent.trip.streaming", { delta, tripIndex });
            }
          },
          onRecoveredCall: (request) => {
            recoveredCalls.push(request);
          },
        })
      : undefined;

    for await (const chunk of this.config.model.stream(this.messages, callOptions)) {
      // Mid-stream abort — break out cleanly instead of continuing to
      // consume the iterator. The underlying fetch is already
      // cancelled via `signal` forwarded in callOptions; this covers
      // adapters that don't honor signal natively and keeps mock
      // models consistent under cancellation tests.
      if (this.options?.signal?.aborted) {
        throw this.makeCancelledError();
      }

      if (chunk.type === "delta") {
        if (guard) {
          await guard.feed(chunk.content);
        } else {
          content += chunk.content;

          if (!holdText) {
            this.emit("agent.trip.streaming", { delta: chunk.content, tripIndex });
          }
        }

        continue;
      }

      if (chunk.type === "tool-call") {
        toolCalls.push({
          id: chunk.id,
          name: chunk.name,
          input: chunk.input,
          ...(chunk.providerMetadata ? { providerMetadata: chunk.providerMetadata } : {}),
        });

        continue;
      }

      if (chunk.type === "reasoning") {
        // No output check inspects reasoning, so it is not streamed while
        // the trip's text is held for one.
        if (!holdText) {
          this.emit("agent.trip.reasoning", { delta: chunk.delta, tripIndex });
        }
        continue;
      }

      if (chunk.type === "tool-args") {
        this.emit("agent.tool.streaming", {
          callId: chunk.callId,
          name: chunk.name,
          delta: chunk.delta,
          tripIndex,
        });
        continue;
      }

      if (chunk.type === "usage") {
        this.emit("agent.trip.usage", { usage: chunk.usage, tripIndex });
        continue;
      }

      // Read the terminal fields only from `done`; any chunk type this
      // version does not know is ignored rather than mistaken for it.
      if (chunk.type === "done") {
        finishReason = chunk.finishReason;
        usage = chunk.usage;
        blocks = chunk.blocks;
        providerMetadata = chunk.providerMetadata;
        serverToolCalls = chunk.serverToolCalls;
        fallbackAttempts = chunk.fallbackAttempts;
      }
    }

    if (guard) {
      await guard.finalize();
    }

    // Dedupe synthesized calls against real ones the provider streamed
    // structurally — the model occasionally emits BOTH channels for
    // the same call (real tool-call chunk + narrated JSON envelope).
    // Real wins; the synthesized duplicate is dropped so dispatch
    // doesn't run twice. See plan 2026-05-22 §Q5.
    const dedupedRecovered = recoveredCalls.filter(
      (recovered) => !isDuplicateToolCall(recovered, toolCalls),
    );

    const mergedToolCalls = [...toolCalls, ...dedupedRecovered];

    // When the guard recovered any calls but the model reported a
    // natural `"stop"`, override to `"tool_calls"` so the agent's
    // dispatch loop (`runTrip` → `isToolCallTrip`) actually fires.
    // Without this the guard silently suppresses the leaked JSON but
    // never dispatches the real action — chips never render.
    const resolvedFinishReason: FinishReason =
      dedupedRecovered.length > 0 && finishReason === "stop" ? "tool_calls" : finishReason;

    return {
      content,
      finishReason: resolvedFinishReason,
      ...(providerMetadata ? { providerMetadata } : {}),
      ...(serverToolCalls ? { serverToolCalls } : {}),
      ...(fallbackAttempts ? { fallbackAttempts } : {}),
      usage,
      toolCalls: mergedToolCalls.length > 0 ? mergedToolCalls : undefined,
      // Recovered (guard-synthesized) calls have no provider block, so a
      // verbatim replay would drop them — keep blocks only when none were added.
      ...(blocks && dedupedRecovered.length === 0 ? { blocks } : {}),
    };
  }

  /**
   * Resolve the effective `streamingToolGuard` for this trip.
   * Per-call options win over the agent-level config when the key is
   * explicitly present on options (including the explicit `undefined`
   * "disable for this call" form). Returns `undefined` when no guard
   * should run.
   */
  private resolveStreamingToolGuard(): StreamingToolGuardConfig | undefined {
    if (
      this.options !== undefined &&
      Object.prototype.hasOwnProperty.call(this.options, "streamingToolGuard")
    ) {
      return this.options.streamingToolGuard;
    }

    return this.config.streamingToolGuard;
  }

  /**
   * Dispatch every tool call one trip requested. By default the calls run
   * concurrently (`toolDispatch: "concurrent"`), at most
   * `maxConcurrentTools` at a time — a model that emits several
   * `tool_use` blocks in one turn expects them executed in parallel.
   * `toolDispatch: "sequential"` awaits each call before the next and
   * appends its result before the next call starts, so tool middleware
   * sees earlier results of the same turn (the 5.29 behaviour). Either
   * way the tool-result messages and `ToolCall` records are appended in
   * the order the model requested them, so adapters can group all results
   * of the turn into a single provider message.
   *
   * `toolDispatch: "ordered"` keeps parallel reads and still honours
   * dependencies: consecutive `readOnly` tools run together, any other
   * tool runs alone after every earlier call finished and before any
   * later call starts.
   */
  private async dispatchToolCalls(
    requests: ModelToolCallRequest[],
    tripIndex: number,
  ): Promise<ToolCall[]> {
    if (this.resolveToolDispatch() === "sequential") {
      const records: ToolCall[] = [];

      for (const request of requests) {
        const { record, message } = await this.dispatchToolCall(request, tripIndex);

        this.toolCalls.push(record);
        this.messages.push(message);
        this.noteToolCall(record);
        records.push(record);
      }

      return records;
    }

    const dispatched =
      this.resolveToolDispatch() === "ordered"
        ? await this.dispatchOrdered(requests, tripIndex)
        : await mapWithConcurrency(requests, this.resolveMaxConcurrentTools(), (request) =>
            this.dispatchToolCall(request, tripIndex),
          );

    for (const { record, message } of dispatched) {
      this.toolCalls.push(record);
      this.messages.push(message);
      this.noteToolCall(record);
    }

    return dispatched.map(({ record }) => record);
  }

  /**
   * `"ordered"` dispatch. Every call is resolved first, in request order
   * (so catalogue calls are classified by the tool they resolve to and
   * `tool` middleware starts in request order). Unregistered tools fail at
   * once. The rest is split into segments: a run of consecutive `readOnly`
   * calls (concurrent, capped by `maxConcurrentTools`) or one call that
   * is not `readOnly`, executed alone. Results come back in request order.
   */
  private async dispatchOrdered(
    requests: ModelToolCallRequest[],
    tripIndex: number,
  ): Promise<DispatchedToolCall[]> {
    const resolvedCalls = await Promise.all(
      requests.map((request) => this.resolveToolCall(request)),
    );
    const results = new Array<DispatchedToolCall>(requests.length);

    type Segment = { readOnly: boolean; indexes: number[] };
    const segments: Segment[] = [];

    for (let index = 0; index < requests.length; index++) {
      const resolved = resolvedCalls[index] as ResolvedToolCall;

      if (!resolved.tool) {
        results[index] = await this.dispatchToolCall(
          requests[index] as ModelToolCallRequest,
          tripIndex,
          resolved,
        );
        continue;
      }

      const readOnly = resolved.tool.readOnly === true;
      const last = segments[segments.length - 1];

      if (readOnly && last?.readOnly) {
        last.indexes.push(index);
      } else {
        segments.push({ readOnly, indexes: [index] });
      }
    }

    for (const segment of segments) {
      const settled = await mapWithConcurrency(
        segment.indexes,
        segment.readOnly ? this.resolveMaxConcurrentTools() : 1,
        (index) =>
          this.dispatchToolCall(
            requests[index] as ModelToolCallRequest,
            tripIndex,
            resolvedCalls[index] as ResolvedToolCall,
          ),
      );

      segment.indexes.forEach((index, position) => {
        results[index] = settled[position] as DispatchedToolCall;
      });
    }

    return results;
  }

  /**
   * Look up the registered tool for a request; a catalogue call resolves
   * to its target. A failed resolution yields a tool whose invoke throws,
   * so the ordinary failure path reports it and no target ever runs.
   */
  private async resolveToolCall(request: ModelToolCallRequest): Promise<ResolvedToolCall> {
    let registeredTool = this.effectiveTools.find((tool) => tool.name === request.name);

    if (!registeredTool) return { tool: undefined, request };

    try {
      const resolved = await resolveCatalogueCall(registeredTool, request, this.options?.signal);

      if (resolved) {
        // Resolve identity before hooks: policy, HITL, budgets and tracing
        // receive the actual target and its raw input, just as for a direct call.
        return { tool: resolved.tool, request: resolved.request };
      }
    } catch (error) {
      // Resolution failed before execution. Use the ordinary failure path;
      // a loader failure or malformed meta-call must never execute a target.
      registeredTool = {
        ...registeredTool,
        invoke: async () => {
          throw error;
        },
      };
    }

    return { tool: registeredTool, request };
  }

  /**
   * Resolve the tool-dispatch strategy: per-call option, then agent
   * config, then `"concurrent"`.
   */
  private resolveToolDispatch(): ToolDispatchMode {
    return this.options?.toolDispatch ?? this.config.toolDispatch ?? "concurrent";
  }

  /**
   * Resolve how many tool calls of one trip may run at once: per-call
   * option, then agent config, then {@link DEFAULT_MAX_CONCURRENT_TOOLS}.
   * Anything that is not a positive integer falls back to the default.
   */
  private resolveMaxConcurrentTools(): number {
    const limit = this.options?.maxConcurrentTools ?? this.config.maxConcurrentTools;

    return limit !== undefined && Number.isInteger(limit) && limit > 0
      ? limit
      : DEFAULT_MAX_CONCURRENT_TOOLS;
  }

  /**
   * Dispatch a single tool call requested by the model. Looks up the tool
   * by name, invokes it via the safe `ToolContract.invoke` entry, and
   * emits the right lifecycle event (`tool-called` on success,
   * `tool-calling-failed` when the tool is unregistered or invoke returned
   * an error). Returns the `ToolCall` record together with the matching
   * tool-result message; `dispatchToolCalls` appends both in request
   * order. Never throws.
   */
  private async dispatchToolCall(
    initialRequest: ModelToolCallRequest,
    tripIndex: number,
    preResolved?: ResolvedToolCall,
  ): Promise<DispatchedToolCall> {
    this.silentToolCalls.delete(initialRequest.id);
    const { tool: registeredTool, request: toolCallRequest } =
      preResolved ?? (await this.resolveToolCall(initialRequest));

    if (!registeredTool) {
      const error = new AgentExecutionError(`Tool not registered: ${toolCallRequest.name}`, {
        context: { toolName: toolCallRequest.name, tripIndex },
      });

      const nowIso = new Date().toISOString();

      const record: ToolCall = {
        runId: generateRunId("tool"),
        rootRunId: this.runId,
        name: toolCallRequest.name,
        type: "tool",
        status: "failed",
        startedAt: nowIso,
        endedAt: nowIso,
        duration: 0,
        usage: { input: 0, output: 0, total: 0 },
        children: [],
        callId: toolCallRequest.id,
        tripIndex,
        input: toolCallRequest.input,
        error,
        ...(toolCallRequest.recoveredFrom ? { recoveredFrom: toolCallRequest.recoveredFrom } : {}),
      };

      const message: Message = {
        role: "tool",
        toolCallId: toolCallRequest.id,
        content: JSON.stringify({ error: error.message }),
      };

      // Stub meta — there's no real tool to describe. Carries the
      // requested name for log correlation and an explanatory
      // description so consumers don't see an empty string.
      this.emit("agent.tool.failed", {
        tool: {
          name: toolCallRequest.name,
          description: "(unregistered tool — no description available)",
        },
        callId: toolCallRequest.id,
        input: toolCallRequest.input,
        error,
        tripIndex,
      });

      return { record, message };
    }

    if (registeredTool.mode === "silent") this.silentToolCalls.add(toolCallRequest.id);

    // Build the lightweight event meta once. Resolves `action` to a
    // string here so consumers receive plain data rather than having
    // to re-evaluate a callback on every event.
    const toolMeta: ToolEventMeta = {
      name: registeredTool.name,
      description: registeredTool.description,
      action: resolveToolAction(registeredTool, toolCallRequest.input),
    };

    this.emit("agent.tool.calling", {
      tool: toolMeta,
      callId: toolCallRequest.id,
      input: toolCallRequest.input,
      tripIndex,
    });

    const toolContext: MiddlewareToolContext = {
      ...this.buildExecuteContext(),
      tripIndex,
      messages: this.messages,
      tool: {
        name: registeredTool.name,
        description: registeredTool.description,
        mode: registeredTool.mode,
      },
      callId: toolCallRequest.id,
      request: toolCallRequest,
    };

    // Thread the run's cancellation signal and the model's call id into the
    // ctx handed to the tool's `invoke`: composite tools (asTool-wrapped
    // agent/workflow/supervisor) abort their nested run when the outer agent
    // is cancelled (C2), and a tool can tell concurrent calls apart. The
    // caller's `toolCtx` (artifacts bag, etc.) is preserved.
    const runSignal = this.options?.signal;
    const dispatchToolCtx: ToolContext = {
      artifacts: this.options?.toolCtx?.artifacts ?? {},
      ...this.options?.toolCtx,
      ...(runSignal ? { signal: runSignal } : {}),
      callId: toolCallRequest.id,
    };

    let invokeResult: ToolInvokeResult<unknown>;
    let memoHit = false;
    const dispatchTool = registeredTool;

    try {
      const memoize = resolveToolMemoize(dispatchTool.memoize);

      invokeResult = (await runPipeline(
        this.middleware,
        "tool",
        toolContext,
        async () => {
          if (!memoize) {
            return dispatchTool.invoke(toolCallRequest.input, dispatchToolCtx);
          }

          const memoized = await invokeMemoized({
            toolName: dispatchTool.name,
            version: dispatchTool.version,
            input: toolCallRequest.input,
            option: memoize,
            runMemo: this.toolMemo,
            sessionId: this.options?.sessionId,
            invoke: () => dispatchTool.invoke(toolCallRequest.input, dispatchToolCtx),
          });

          memoHit = memoized.hit;

          return memoized.result;
        },
        this.logger,
      )) as ToolInvokeResult<unknown>;
    } catch (thrown) {
      // A `tool`-level middleware hook threw. The real invoke never
      // throws (it funnels errors into `result.error`), so only a
      // middleware abort or a bug reaches this branch. Synthesize a
      // failed-invoke record so the tool-call trace stays consistent.
      const error = this.toAIError(thrown);
      const nowIso = new Date().toISOString();
      const emptyUsage: Usage = { input: 0, output: 0, total: 0 };

      const failedRunId = generateRunId("tool");
      invokeResult = {
        error,
        usage: emptyUsage,
        report: {
          runId: failedRunId,
          rootRunId: failedRunId,
          name: registeredTool.name,
          version: registeredTool.version,
          type: "tool",
          status: "failed",
          startedAt: nowIso,
          endedAt: nowIso,
          duration: 0,
          usage: emptyUsage,
          children: [],
        },
      };
    }

    // The agent-level ToolCall record merges the tool's own invocation
    // report with agent-side enrichments (tripIndex, input, output,
    // error). When the underlying tool was an `asTool`-wrapped
    // composite, its inner report becomes the sole child of this
    // ToolCall — preserving the full nested tree while keeping this
    // node's own `type` as `"tool"` (from the agent's POV it *was* a
    // tool dispatch).
    const innerReport = invokeResult.report;
    const isComposite = innerReport.type !== "tool";

    const record: ToolCall = {
      runId: innerReport.runId,
      rootRunId: this.runId,
      name: toolCallRequest.name,
      version: registeredTool.version,
      type: "tool",
      status: innerReport.status,
      startedAt: innerReport.startedAt,
      endedAt: innerReport.endedAt,
      duration: innerReport.duration,
      usage: invokeResult.usage,
      children: isComposite ? [innerReport] : innerReport.children,
      callId: toolCallRequest.id,
      tripIndex,
      input: toolCallRequest.input,
      output: invokeResult.data,
      error: invokeResult.error,
      ...(toolCallRequest.recoveredFrom ? { recoveredFrom: toolCallRequest.recoveredFrom } : {}),
      ...(memoHit ? { memoized: true as const } : {}),
    };

    // Roll child usage into the agent's accumulator. Leaf tools
    // contribute zero; `asTool`-wrapped composites contribute the
    // full cost of the inner agent/workflow/supervisor run.
    // All-channel merge so an asTool-wrapped composite that used prompt-cache
    // or reasoning tokens carries those counts into the parent total too.
    mergeUsage(this.usage, invokeResult.usage);

    const message: Message = {
      role: "tool",
      toolCallId: toolCallRequest.id,
      content: invokeResult.error
        ? JSON.stringify({ error: invokeResult.error.message })
        : isToolResultContent(invokeResult.data)
          ? structuredClone(invokeResult.data.content)
          : JSON.stringify(invokeResult.data ?? null),
    };

    if (invokeResult.error) {
      this.emit("agent.tool.failed", {
        tool: toolMeta,
        callId: toolCallRequest.id,
        input: toolCallRequest.input,
        error: invokeResult.error,
        tripIndex,
      });
    } else {
      this.emit("agent.tool.called", { ...record, callId: toolCallRequest.id, tool: toolMeta });
    }

    return { record, message };
  }

  /**
   * Parse the final trip output against the user-supplied schema (if any).
   * Failures populate `this.error` but never throw. Returns an outcome the
   * caller uses to decide whether self-repair is worth attempting:
   *
   * - `"skipped"` — no schema, or a prior trip-level error already set
   *   `this.error` (model crash, max trips). Not repairable; the failure
   *   isn't a parse problem the model can fix by re-asking.
   * - `"failed"` — schema present, output text either failed JSON.parse
   *   or failed `~standard.validate`. Repairable via `runRepairLoop`.
   * - `"success"` — parsed and validated; `this.data` populated.
   *
   * Under the judge-safe preset (`judge: true`) the JSON extraction is
   * lenient — it tolerates fenced ` ```json ` blocks plus leading /
   * trailing prose by slicing the first balanced object / array out of the
   * response. Never throws regardless of preset: a parse / validation miss
   * sets `this.error` and returns `"failed"`, leaving `this.data`
   * undefined for the graceful-default path.
   */
  private async parseOutput(): Promise<"success" | "failed" | "skipped"> {
    const schema = this.options?.output ?? this.config.output;

    if (!schema || this.error) {
      return "skipped";
    }

    const text = this.finalTurnText() ?? "";

    if (!text) {
      return "skipped";
    }

    // Under the judge-safe preset, parse leniently: tolerate fenced blocks
    // AND surrounding prose by slicing the first balanced JSON object /
    // array out of the response. Normal agents keep the strict
    // `extractJsonPayload` (fence-only) so genuine malformations still fail
    // loudly rather than being papered over.
    const payload = this.judgeConfig ? extractJsonLenient(text) : extractJsonPayload(text);
    const sentinel = Symbol("parse-failed");
    const parsed = safeJsonParse<unknown>(payload, sentinel);

    if (parsed === sentinel) {
      this.error = new SchemaValidationError("Failed to parse model output as JSON", {
        context: { text },
      });
      return "failed";
    }

    const validation = await (schema as StandardSchemaV1<TOutput>)["~standard"].validate(parsed);

    if (validation.issues) {
      const summary = validation.issues.map((issue) => issue.message).join("; ");
      this.error = new SchemaValidationError(summary, {
        issues: validation.issues,
      });
      return "failed";
    }

    this.data = validation.value;
    return "success";
  }

  /**
   * Resolve how many repair re-asks this run should perform after a parse
   * failure. Per-call `options.repair` wins when explicitly set (preserving
   * the existing surface). Otherwise the judge-safe preset supplies its
   * default attempt count — so `judge: true` enables repair without the
   * caller also having to pass `repair`. Returns `0` when neither applies,
   * which leaves the historical "no repair unless asked" behavior intact.
   */
  private resolveRepairAttempts(): number {
    if (this.options?.repair) {
      return this.options.repair.maxAttempts ?? 1;
    }

    if (this.judgeConfig) {
      return this.judgeConfig.repairAttempts ?? JUDGE_DEFAULT_REPAIR_ATTEMPTS;
    }

    return 0;
  }

  /**
   * Opt-in self-repair loop for `output` schema failures. Triggered only
   * when repair attempts remain (`resolveRepairAttempts() > 0`) and
   * `parseOutput()` returned `"failed"`.
   *
   * Each attempt:
   * 1. Pushes the bad assistant response into `this.messages` (so the
   *    model can see what it just produced).
   * 2. Pushes a corrective user message naming the validation/parse error.
   * 3. Runs another trip — counted against the same `maxTrips` cap as
   *    normal trips so a stuck model can't loop forever.
   * 4. Re-parses. Stops on success, on a trip-level error, or when
   *    either `maxAttempts` or `maxTrips` is exhausted.
   *
   * Resets `this.error` and `this.data` before each attempt so the final
   * outcome (success or last failure) is what surfaces to the caller.
   */
  private async runRepairLoop(): Promise<void> {
    const maxAttempts = this.resolveRepairAttempts();

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (this.trips.length >= this.maxTrips) {
        return;
      }

      const lastTrip = this.trips[this.trips.length - 1];
      const badResponse = lastTrip?.output ?? "";
      const failureReason = this.error?.message ?? "unknown validation failure";

      this.error = undefined;
      this.data = undefined;

      this.messages.push({
        role: "assistant",
        content: badResponse,
        ...(lastTrip?.blocks ? { blocks: lastTrip.blocks } : {}),
      });

      this.messages.push({
        role: "user",
        content: [
          `Your previous response failed validation: ${failureReason}.`,
          "Respond again with valid JSON only — no prose, no markdown fences, no commentary.",
        ].join(" "),
      });

      const tripIndex = this.trips.length;

      this.logger.warn(LOG_MODULE, "repair.attempting", "retrying after validation failure", {
        attempt: attempt + 1,
        maxAttempts,
        reason: failureReason,
      });

      let outcome = await this.runTrip(tripIndex, "[repair attempt]");

      // A repair answer cut off by the output cap and continued spans
      // several trips; finish it before re-parsing.
      while (
        outcome === "continue" &&
        this.trips[this.trips.length - 1]?.finishReason === "length"
      ) {
        outcome = await this.runTrip(this.trips.length, "[continue]");
      }

      if (outcome === "error") {
        return;
      }

      const parseOutcome = await this.parseOutput();

      if (parseOutcome === "success") {
        return;
      }
    }
  }

  /**
   * Build the final `AgentResult` snapshot from accumulated state
   * (trips, tool calls, data/error, usage, timing).
   *
   * Pure — no side effects. `run()` owns terminal event emission and
   * stream closure so the post-pipeline result (possibly transformed
   * or short-circuited by an `execute`-level middleware) is what
   * flows out to consumers and listeners.
   *
   * Trips, tool calls, status, and timing live under `report` so the
   * root stays focused on the four things callers reach for most:
   * `data`, `text`, `usage`, `error`.
   */
  private buildResult(): AgentResult<TOutput> {
    const finalTrip = this.trips[this.trips.length - 1];
    const endedAt = new Date();

    const agentName = this.config.name ?? this.config.model.name;
    const status: BaseReport["status"] = this.error
      ? this.error instanceof AgentCancelledError
        ? "cancelled"
        : this.error instanceof AgentIncompleteError
          ? "incomplete"
          : "failed"
      : "completed";

    const report = {
      runId: this.runId,
      rootRunId: this.runId,
      name: agentName,
      version: this.config.version,
      type: "agent" as const,
      status,
      // Stamp the terminal error onto the report so the observe path — which
      // sees only the report, never the result envelope — surfaces WHY a
      // failed/cancelled run ended. Spread conditionally so a completed run
      // stays byte-for-byte as before.
      ...(this.error ? { error: this.error } : {}),
      startedAt: this.startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      duration: performance.now() - this.start,
      usage: this.usage,
      children: this.toolCalls,
      model: {
        name: this.config.model.name,
        provider: this.config.model.provider,
      },
      trips: this.trips,
      ...(this.trips.at(-1)?.promptFingerprint
        ? { promptFingerprint: this.trips.at(-1)!.promptFingerprint }
        : {}),
      ...(this.compactions.length ? { compactions: this.compactions } : {}),
      systemPrompt: this.systemPrompt,
      // Prompt-version linkage. When the agent resolved a *named* prompt (one
      // registered in `ai.prompts`), stamp its `name` / `version` so observers
      // (e.g. Panoptic) can group/filter runs by the exact prompt version that
      // produced them. Spread conditionally so unnamed / raw-string prompts
      // leave the report byte-for-byte as before.
      ...(this.promptName
        ? { promptName: this.promptName, promptVersion: this.promptVersion }
        : {}),
      // Failover count, only when a `fallbackModel()` chain answered a trip
      // after an earlier model failed.
      ...(this.fallbackTrips > 0 ? { fallbackTrips: this.fallbackTrips } : {}),
      // Opt-in full-history capture (F2). When `captureMessages` is set,
      // normalize the real assembled turn array (assistant turns with
      // toolCalls + tool-result turns) onto the report. Off ⇒ field
      // absent, so the report is byte-for-byte as before.
      ...((this.options?.captureMessages ?? this.config.captureMessages)
        ? { messages: this.captureMessages() }
        : {}),
    };

    // Stamp lineage on the assembled tree exactly once per run.
    // Rewrites any inner self-roots from composite children to this
    // run's id, stamps `reportSchemaVersion` on the root, and
    // propagates `sessionId` to every node.
    stampReportLineage(report, {
      rootRunId: this.runId,
      sessionId: this.options?.sessionId,
    });

    return {
      type: "agent",
      data: this.data,
      text: this.finalTurnText(),
      // Only a single-trip run's blocks are safe to replay on their own: a
      // thinking block is signed against every turn before it, and a
      // multi-trip run's intermediate tool turns are not part of `text`.
      // An applied compaction also changes the original history; replay its
      // real conversation through `captureMessages` → `report.messages`.
      ...(this.trips.length === 1 &&
      !this.compactions.some((record) => record.type === "applied") &&
      finalTrip?.blocks
        ? { blocks: finalTrip.blocks }
        : {}),
      report,
      usage: this.usage,
      error: this.error,
    };
  }

  /**
   * Map the run's terminal outcome to the persisted snapshot status.
   * A cancelled error reads as `"cancelled"`, any other error as
   * `"failed"`, otherwise `"completed"`. An incomplete run (cut-off final
   * response) persists as `"failed"`, so `resume()` retries its last trip
   * instead of returning the cut-off answer.
   */
  private resolveSnapshotStatus(): AgentSnapshotStatus {
    if (!this.error) {
      return "completed";
    }

    return this.error instanceof AgentCancelledError ? "cancelled" : "failed";
  }

  /**
   * Build and persist an {@link AgentSnapshot} from the current
   * accumulators. The per-trip and terminal checkpoints both route
   * through here. Reuses {@link captureMessages} to normalize the live
   * `Message[]` into JSON-safe form so the snapshot round-trips through
   * any store backend.
   *
   * No-op (returns immediately) when `durable` is absent — the common
   * non-durable path stays free. A failed persist is logged and
   * swallowed (never aborts the run), matching the supervisor / workflow
   * checkpoint policy.
   */
  private async checkpoint(status: AgentSnapshotStatus): Promise<void> {
    if (!this.config.durable) {
      return;
    }

    const outcome = await persistAgentSnapshot({
      durable: this.config.durable,
      runId: this.runId,
      agentName: this.config.name ?? this.config.model.name,
      signature: this.config.signature,
      version: this.config.version,
      input: this.input,
      systemPrompt: this.systemPrompt,
      responseSchema: this.responseSchema,
      promptName: this.promptName,
      promptVersion: this.promptVersion,
      messages: this.captureMessages() as unknown as Message[],
      ...(this.config.compaction && this.inputMessageIndex !== undefined
        ? { inputMessageIndex: this.inputMessageIndex }
        : {}),
      trips: this.trips,
      ...(this.compactions.length ? { compactions: this.compactions } : {}),
      toolCalls: this.toolCalls,
      usage: this.usage,
      status,
      startedAt: this.startedAt.toISOString(),
    });

    if (!outcome.ok) {
      this.logger.warn(LOG_MODULE, "snapshot.persist.failed", "durable snapshot persist failed", {
        runId: this.runId,
        status,
        error: outcome.error instanceof Error ? outcome.error.message : String(outcome.error),
      });
    }
  }

  /**
   * Text of the run's final assistant turn. A turn the provider paused
   * (`pause_turn`) and the agent resumed — or one cut off by the output
   * cap and continued (`continueOnOutputLimit`) — arrives in segments, one
   * trip each, and every continuation carries only its new content — so
   * the turn's text is the earlier segments' output followed by the final
   * trip's. Without a pause or cut-off this is the final trip's output.
   */
  private finalTurnText(): string | undefined {
    const last = this.trips.length - 1;
    const finalTrip = this.trips[last];

    if (!finalTrip) {
      return undefined;
    }

    let start = last;

    while (start > 0 && isContinuedFinish(this.trips[start - 1]?.finishReason)) {
      start--;
    }

    if (start === last) {
      return finalTrip.output;
    }

    return this.trips
      .slice(start, last + 1)
      .map((trip) => trip.output)
      .join("");
  }

  /**
   * Rebuild the final {@link AgentResult} from a COMPLETED snapshot
   * WITHOUT re-running anything. Used by the completed-run resume
   * short-circuit: the persisted trips / tool calls / usage are the
   * authoritative outcome, so a resume of a settled run re-returns that
   * outcome idempotently. Re-derives `this.data` from the final trip
   * output against the schema (cheap, no model call) so the rebuilt
   * result carries the same structured payload the original produced.
   *
   * Only reached for a `completed` snapshot — `failed` / `cancelled`
   * snapshots re-enter the trip loop to retry the remaining work instead.
   */
  private async rebuildResumedResult(_snapshot: AgentSnapshot): Promise<AgentResult<TOutput>> {
    await this.parseOutput();

    return this.buildResult();
  }

  /**
   * Normalize the accumulated runtime `Message[]` into the JSON-safe
   * {@link CapturedMessage}[] persisted on `AgentReport.messages` (F2).
   * Flattens `ContentPart[]` content to a string, and forwards
   * `toolCalls` (assistant turns) / `toolCallId` (tool-result turns)
   * only when present so the captured shape stays lean. Called only when
   * `captureMessages` is enabled.
   */
  private captureMessages(): CapturedMessage[] {
    return this.messages.map((message) => {
      const captured: CapturedMessage = {
        role: message.role,
        content:
          typeof message.content === "string" ? message.content : JSON.stringify(message.content),
      };

      if (typeof message.content !== "string") {
        captured.contentParts = message.content;
      }

      if (message.toolCalls !== undefined) {
        captured.toolCalls = message.toolCalls;
      }

      if (message.toolCallId !== undefined) {
        captured.toolCallId = message.toolCallId;
      }

      if (message.blocks !== undefined) {
        captured.blocks = message.blocks;
      }

      if (message.compaction !== undefined) {
        captured.compaction = message.compaction;
      }

      return captured;
    });
  }

  /**
   * Normalize any thrown value into an `AIError`. `AIError` instances
   * pass through untouched; provider-adapter SDK errors are caught by
   * the adapter and already arrive typed, so this branch mainly
   * handles runtime crashes (TypeError, ReferenceError) inside
   * model.complete / model.stream and non-Error values (`throw "bad"`).
   */
  private toAIError(thrown: unknown): AIError {
    if (thrown instanceof AIError) {
      return thrown;
    }

    // Classify abort-flavored errors (DOMException "AbortError",
    // node-fetch's `FetchError` with name "AbortError", `ERR_CANCELED`
    // from the OpenAI SDK's axios-ish layer) as cancelled instead of
    // a generic exec failure so callers can route retries correctly.
    if (isAbortLike(thrown)) {
      return this.makeCancelledError();
    }

    const message = thrown instanceof Error ? thrown.message : String(thrown);

    return new AgentExecutionError(message, { cause: thrown });
  }

  /**
   * Build the typed cancelled error that both the trip-loop guard
   * and the mid-stream guard emit. Captures the abort reason when
   * one was supplied to `controller.abort(reason)` so logs and
   * telemetry can see what cancelled the run.
   */
  private makeCancelledError(): AgentCancelledError {
    const reason = this.options?.signal?.reason;
    const reasonText = reason === undefined ? "" : String(reason);

    return new AgentCancelledError("agent execution cancelled", {
      cause: reason,
      cancelledAt: new Date().toISOString(),
      reason: reasonText,
    });
  }

  /**
   * Fire a single event through all three subscription tiers in order
   * — factory → instance → per-call — and mirror it into the
   * `StreamController` when streaming is active. A throwing user
   * handler must never crash the agent, so every dispatch is wrapped
   * in `safeCall`. Stream events are converted from the internal
   * `AgentEventMap` payload to the public `StreamEvent` shape because
   * some of them differ (e.g. the tool-called payload vs stream
   * event).
   */
  private emit<K extends keyof AgentEventMap>(
    event: K,
    payload: WithoutIdentity<AgentEventMap[K]>,
  ): void {
    // Inject run identity once, here, so every subscription tier and
    // the stream see it. `rootRunId === runId` for a standalone run;
    // nested propagation lands in a follow-up.
    const fullPayload = {
      ...payload,
      runId: this.runId,
      rootRunId: this.runId,
    } as AgentEventMap[K];

    this.logEvent(event, fullPayload);

    const onError = (error: unknown) => this.surfaceHandlerError(event, error);

    const factoryHandler = this.config.on?.[event] as AgentEventHandler<K> | undefined;

    if (factoryHandler) {
      safeCall(factoryHandler, fullPayload, onError);
    }

    const bucket = this.instanceHandlers?.get(event);

    if (bucket) {
      for (const handler of bucket) {
        safeCall(handler as AgentEventHandler<K>, fullPayload, onError);
      }
    }

    const perCallHandler = this.options?.on?.[event] as AgentEventHandler<K> | undefined;

    if (perCallHandler) {
      safeCall(perCallHandler, fullPayload, onError);
    }

    if (this.streamController) {
      const body = this.toStreamEvent(event, fullPayload);

      if (body) {
        this.streamController.push({
          runId: this.runId,
          rootRunId: this.runId,
          ...body,
        });
      }
    }
  }

  /**
   * Surface an isolated event-handler failure (C5). A throwing user
   * handler never crashes the agent — that isolation is preserved — but
   * total silence is the wrong default: a broken `on` handler would
   * otherwise disappear from production with no signal. Routed to the
   * structured logger (matching the `onUsage` / `onComplete` policy) and
   * warned at most once per event type so a hot event can't spam the log.
   */
  private surfaceHandlerError(event: keyof AgentEventMap, error: unknown): void {
    if (this.warnedHandlerEvents.has(event as string)) return;
    this.warnedHandlerEvents.add(event as string);

    this.logger.warn(LOG_MODULE, "event.handler.error", "an event handler threw and was isolated", {
      runId: this.runId,
      event: event as string,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  /**
   * Emit a structured log line for a lifecycle event. The action
   * string mirrors the event name with the `agent.` prefix stripped
   * (`agent.trip.started` → `trip.started`) so log grep filters and
   * event handlers read the same vocabulary. Level mapping follows
   * the convention documented on `@warlock.js/logger`'s `Logger`.
   */
  private logEvent<K extends keyof AgentEventMap>(event: K, payload: AgentEventMap[K]): void {
    const agentName = this.config.name || this.config.model.name;
    logAgentEvent(
      this.logger,
      {
        module: `${LOG_MODULE}.${agentName}`,
        maxTrips: this.maxTrips,
        modelName: this.config.model.name,
        totalUsage: this.usage,
        totalDurationMs: performance.now() - this.start,
        trips: this.trips,
        toolCalls: this.toolCalls,
      },
      event,
      payload,
    );
  }

  private toStreamEvent<K extends keyof AgentEventMap>(
    event: K,
    payload: AgentEventMap[K],
  ): StreamEventBody | undefined {
    return agentEventToStreamEvent(event, payload);
  }

  /**
   * Invoke the `onUsage` hook (when configured) with a flat payload
   * carrying stable identity. Awaits the handler so async ledger
   * writes complete before the next trip starts; swallows any throw
   * so consumer bugs cannot crash the agent. Sync handlers wrapped
   * via `Promise.resolve()` so the await is safe in either case.
   */
  private async fireUsageHook(tripIndex: number, tripUsage: Usage): Promise<void> {
    const handler = this.config.onUsage;
    if (!handler) return;

    const event: UsageEvent = {
      runId: this.runId,
      tripIndex,
      model: {
        name: this.config.model.name,
        provider: this.config.model.provider,
      },
      usage: { ...tripUsage },
      timestamp: new Date().toISOString(),
    };

    try {
      await Promise.resolve(handler(event));
    } catch (err) {
      this.logger.warn(LOG_MODULE, "onUsage.hook.error", "onUsage handler threw", {
        runId: this.runId,
        tripIndex,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Invoke the `onComplete` hook (when configured) once at the end
   * of every run. Receives the full `AgentResult` plus pre-extracted
   * `runId` and `durationMs`. Same swallow-and-log error policy as
   * `fireUsageHook`.
   */
  private async fireCompleteHook(result: AgentResult<TOutput>): Promise<void> {
    const handler = this.config.onComplete;
    if (!handler) return;

    const event: CompleteEvent<TOutput> = {
      result,
      runId: this.runId,
      durationMs: performance.now() - this.start,
    };

    try {
      await Promise.resolve(handler(event));
    } catch (err) {
      this.logger.warn(LOG_MODULE, "onComplete.hook.error", "onComplete handler threw", {
        runId: this.runId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

/**
 * Decide whether a guard-synthesized tool call duplicates a real one
 * the provider already streamed structurally. Match key is
 * `name + key-sorted JSON of input` so identical calls (regardless of
 * argument key order) collapse, but two legitimate calls to the same
 * tool with different inputs still both dispatch.
 */
function isDuplicateToolCall(
  recovered: ModelToolCallRequest,
  realCalls: ReadonlyArray<ModelToolCallRequest>,
): boolean {
  const recoveredKey = `${recovered.name}|${stableStringify(recovered.input)}`;

  for (const real of realCalls) {
    const realKey = `${real.name}|${stableStringify(real.input)}`;

    if (realKey === recoveredKey) {
      return true;
    }
  }

  return false;
}

/**
 * `JSON.stringify` variant that sorts object keys at every nesting
 * level so structurally-equal inputs serialize to identical strings.
 * Used only for dedupe-key comparison; never surfaces to consumers.
 */
function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, val) => {
    if (val !== null && typeof val === "object" && !Array.isArray(val)) {
      const source = val as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};

      for (const key of Object.keys(source).sort()) {
        sorted[key] = source[key];
      }

      return sorted;
    }

    return val;
  });
}

/**
 * Resolve a re-prompt hint (a string or a builder) to text. A builder
 * that throws, or an empty result, yields `undefined` so the caller
 * falls back to the default hint.
 */
function resolveHint<TContext>(
  hint: string | ((context: TContext) => string) | undefined,
  context: TContext,
): string | undefined {
  try {
    const text = typeof hint === "function" ? hint(context) : hint;

    return text ? text : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Invoke a user-supplied event handler without letting exceptions
 * escape the agent. A throw is isolated (it never crashes the agent)
 * but no longer silent: the optional `onError` surfaces it — the agent
 * routes it to its structured logger, matching the swallow-and-log
 * policy of the `onUsage` / `onComplete` hooks (C5).
 */
function safeCall<T>(
  handler: (payload: T) => void,
  payload: T,
  onError?: (error: unknown) => void,
): void {
  try {
    handler(payload);
  } catch (error) {
    onError?.(error);
  }
}

/**
 * Resolve a tool's `action` declaration into a plain string for
 * inclusion in `ToolEventMeta`. Static strings pass through;
 * function-shaped actions are invoked with the model's raw,
 * pre-validation input (before `execute`'s schema validation runs).
 *
 * Defensive: if the user's callback throws, swallow and return
 * `undefined` rather than crashing the agent — UI strings are not
 * worth aborting an LLM dispatch over.
 */
function resolveToolAction(
  tool: ToolContract<unknown, unknown>,
  input: unknown,
): string | undefined {
  if (tool.action === undefined) return undefined;
  if (typeof tool.action === "string") return tool.action;
  try {
    return tool.action(input);
  } catch {
    return undefined;
  }
}

/** Locate the original input in older snapshots that predate its persisted index. */
function findExecutionInputIndex(messages: Message[], input: string): number | undefined {
  let found: number | undefined;
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index];
    if (message?.role !== "user") continue;
    const text =
      typeof message.content === "string"
        ? message.content
        : message.content.find((part) => part.type === "text")?.text;
    if (text !== input) continue;
    // Older snapshots lack provenance. An ambiguous match cannot safely pin
    // the execution input, so automatic compaction remains disabled for it.
    if (found !== undefined) return undefined;
    found = index;
  }
  return found;
}

/**
 * Whether a trip ending with this finish reason is followed by a trip
 * that continues the same assistant turn: a provider pause, or an
 * output-cap cut-off the agent continued. A cut-off the agent did not
 * continue ends the run, so it is never followed by another trip.
 */
function isContinuedFinish(finishReason: FinishReason | undefined): boolean {
  return finishReason === "pause_turn" || finishReason === "length";
}

/** Map a finish reason to the way the response was cut off, if it was. */
function resolveTruncation(finishReason: FinishReason): AgentIncompleteReason | undefined {
  if (finishReason === "length") {
    return "output_limit";
  }

  if (finishReason === "context_exceeded") {
    return "context_window";
  }

  return undefined;
}
