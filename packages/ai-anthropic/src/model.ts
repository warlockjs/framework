import {
  AIError,
  computeCost,
  InvalidRequestError,
  resolveStreamChunks,
  safeJsonParse,
  selectProviderTools,
  type Message,
  type ModelCallOptions,
  type ModelCapabilities,
  type ModelContract,
  type ModelPricing,
  type ModelResponse,
  type ModelStreamChunk,
  type ModelToolCallRequest,
  type ReasoningEffort,
  type Usage,
} from "@warlock.js/ai";
import { log, type Logger } from "@warlock.js/logger";
import type Anthropic from "@anthropic-ai/sdk";
import type {
  AnthropicCallOptions,
  AnthropicClearThinking,
  AnthropicClearToolUses,
  AnthropicModelConfig,
} from "./config.type";
import type {
  AnthropicRequest,
  AnthropicRequestOptions,
  AnthropicStreamingRequest,
  AnthropicNonStreamingRequest,
} from "./request.type";
import { anthropicPricingFor, withAnthropicCacheWriteRates } from "./known-pricing";
import { inferContextWindow } from "./known-context-windows";
import { inferMaxOutputTokens } from "./known-output-limits";
import { inferVisionCapability } from "./known-vision-models";
import {
  acceptsTemperature,
  inferPreservedThinking,
  inferThinkingMode,
  type AnthropicThinkingMode,
  noReasoningForm,
} from "./thinking-mode";
import { applyServerToolUsage } from "./utils/server-tool-usage";
import { applyAnthropicCacheUsage, requestCacheTtl } from "./utils/cache-usage";
import {
  mapStopReason,
  toAnthropicMessages,
  toAnthropicTools,
  toProviderBlocks,
  wrapAnthropicError,
} from "./utils";

const LOG_MODULE = "ai.anthropic";

/** `provider` value of `ai.providerTool()` entries this adapter sends verbatim. */
const ANTHROPIC_WIRE_FORMAT = "anthropic";

/**
 * Anthropic requires `max_tokens` on every request (unlike OpenAI,
 * where it is optional). When neither the per-call option nor the model
 * config supplies one, the adapter picks a default large enough for agent
 * work (see `resolveDefaultMaxTokens`):
 *
 * - streaming: the model's documented max output (`known-output-limits.ts`,
 *   or `config.maxOutputTokens`), else this value;
 * - non-streaming: this value, capped by the model's max output. The
 *   installed `@anthropic-ai/sdk` (0.129.0, `calculateNonstreamingTimeout`)
 *   refuses a non-streaming request whose `max_tokens` implies more than
 *   ten minutes (above ~21,333 tokens) unless the client sets a `timeout`,
 *   so the non-streaming default stays below that.
 */
const DEFAULT_MAX_TOKENS = 16_384;

/**
 * Answer room kept on top of a thinking budget when the default
 * `max_tokens` is sized: thinking counts toward `max_tokens` (installed
 * SDK `ThinkingConfigParam` docs, `messages.d.ts:1105`), and in budget
 * mode `max_tokens` must exceed `budget_tokens`.
 */
const MIN_ANSWER_TOKENS = 4096;

/**
 * Anthropic rejects an extended-thinking budget below 1024 tokens, so
 * any resolved budget is floored at this minimum before it reaches the
 * wire.
 */
const MIN_THINKING_BUDGET = 1024;

type ThinkingEffort = Exclude<ReasoningEffort, "none">;

/**
 * Effort used when the caller asks for reasoning with only
 * `reasoning.maxTokens` and no `effort`. `"medium"` is what the adapter
 * has always assumed (the budget lookup fell back to
 * `EFFORT_THINKING_BUDGET.medium`), so adaptive models get the same tier.
 */
const DEFAULT_THINKING_EFFORT: ThinkingEffort = "medium";

/**
 * Map the neutral `ReasoningEffort` level to a thinking token count.
 *
 * - Budget-mode models: sent as `thinking.budget_tokens` when the caller
 *   doesn't pass an explicit `reasoning.maxTokens`.
 * - Both modes: when the caller sets no `maxTokens`, the default
 *   `max_tokens` keeps at least this budget plus `MIN_ANSWER_TOKENS`,
 *   because thinking counts toward `max_tokens` (installed SDK
 *   `ThinkingConfigParam` docs, `messages.d.ts:1105`).
 */
const EFFORT_THINKING_BUDGET: Record<ThinkingEffort, number> = {
  // Anthropic's adaptive output config has no `minimal`; keep the minimum
  // budget for it in legacy budget mode too.
  minimal: 1024,
  low: 1024,
  medium: 4096,
  high: 12000,
  // Keep the tiers monotonic for older budget-mode models. Explicit
  // reasoning.maxTokens still wins and the existing max_tokens validation
  // remains authoritative.
  xhigh: 24000,
  max: 32000,
};

/**
 * Map the neutral `ReasoningEffort` level to Anthropic's
 * `output_config.effort` for adaptive-mode models. The installed SDK
 * accepts `low | medium | high | xhigh | max` (`OutputConfig.effort`,
 * `messages.ts:2767`); map every supported value 1:1 and clamp `minimal` to
 * the nearest accepted value, `low`.
 */
const EFFORT_TO_OUTPUT_EFFORT: Record<
  ThinkingEffort,
  NonNullable<Anthropic.OutputConfig["effort"]>
> = {
  minimal: "low",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
};

type AnthropicThinkingBlock = Anthropic.ThinkingBlock | Anthropic.RedactedThinkingBlock;

/**
 * The SDK's `messages.create` (or `beta.messages.create`) seen through a
 * loose signature: provider-option body fields and beta flags are merged
 * in untyped, and the response is narrowed by the caller.
 */
type LooseCreate = (
  body: Record<string, unknown>,
  options?: { signal?: AbortSignal },
) => Promise<unknown>;

/** Content-block types whose input arrives as `input_json_delta` while streaming. */
const STREAMED_INPUT_BLOCK_TYPES = new Set(["tool_use", "server_tool_use", "mcp_tool_use"]);

/** One content block being assembled from stream events. */
type StreamedBlock = { block: Record<string, unknown>; json?: string };

/**
 * Resolved thinking settings for one request.
 *
 * - `thinking`: the wire `thinking` field (absent = send nothing).
 * - `effort`: `output_config.effort`, set for adaptive-mode models only.
 * - `reservedTokens`: thinking tokens the default `max_tokens` must leave
 *   room for (plus `MIN_ANSWER_TOKENS`) when the caller configured no
 *   `maxTokens`.
 */
type ThinkingRequest = {
  thinking?: Anthropic.ThinkingConfigParam;
  effort?: Anthropic.OutputConfig["effort"];
  reservedTokens?: number;
};

/**
 * Anthropic-backed implementation of `ModelContract`.
 *
 * **Role.** The provider-facing bridge between the vendor-neutral
 * `@warlock.js/ai` agent runtime and the official `@anthropic-ai/sdk`
 * Messages API. Agents, workflows, and supervisors never talk to
 * Anthropic directly — they hold a `ModelContract`, and this class is
 * what makes that contract concrete for Claude models.
 *
 * **Responsibility.**
 * - Owns: a long-lived `Anthropic` client + frozen `ModelConfig`
 *   (name, temperature, maxTokens) used as defaults for every call.
 * - Owns: translating vendor-neutral `Message[]` / `ToolConfig[]` into
 *   Anthropic wire shapes (system hoisting, `tool_use` / `tool_result`
 *   blocks) on the way out, and translating Anthropic's content-block
 *   response (text, tool calls, stop reason, usage) back into the
 *   neutral shapes on the way in.
 * - Does NOT own: dispatching tools, deciding whether to loop, tracking
 *   conversation history, or retrying on failure — those are agent
 *   concerns. The model is a stateless (per-call) protocol adapter.
 *
 * Because it holds a live client and shared defaults, it is modeled as
 * a class (see §4.2 of code-style.md — "long-lived state across
 * calls").
 *
 * @example
 * import Anthropic from "@anthropic-ai/sdk";
 * const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
 * const model = new AnthropicModel(client, { name: "claude-sonnet-4-6" });
 *
 * const myAgent = agent({
 *   model,
 *   systemPrompt: "You are a helpful assistant.",
 *   tools: [searchTool],
 * });
 *
 * const result = await myAgent.execute("Summarize today's news.");
 */
export class AnthropicModel implements ModelContract {
  public readonly name: string;
  public readonly provider: string;
  public readonly capabilities: ModelCapabilities;
  public readonly pricing?: ModelPricing;

  private readonly client: Anthropic;
  private readonly config: AnthropicModelConfig;
  private readonly thinkingMode: AnthropicThinkingMode;
  /** Documented max output tokens of this model, when known. Sizes the default `max_tokens`. */
  private readonly maxOutputTokens?: number;
  private readonly preservedThinking: boolean;
  private readonly logger: Logger = log;

  public constructor(
    client: Anthropic,
    config: AnthropicModelConfig,
    provider: string = "anthropic",
  ) {
    this.client = client;
    this.config = config;
    this.name = config.name;
    this.provider = provider;
    // Explicit pricing (per-model, or the SDK registry) wins over the
    // built-in Claude list prices; either way the Anthropic cache-write
    // multipliers fill any write rate the entry leaves out.
    this.pricing = withAnthropicCacheWriteRates(config.pricing ?? anthropicPricingFor(config.name));
    // Adaptive vs budget thinking — also decides whether `temperature` is
    // accepted. Explicit config wins over name inference, like `vision`.
    this.thinkingMode = config.thinkingMode ?? inferThinkingMode(config.name);
    this.maxOutputTokens = config.maxOutputTokens ?? inferMaxOutputTokens(config.name);
    // Budget-mode models predate preserved thinking; explicit config wins.
    this.preservedThinking =
      config.preservedThinking ??
      (this.thinkingMode === "adaptive" && inferPreservedThinking(config.name));
    this.capabilities = {
      structuredOutput: config.structuredOutput ?? true,
      vision: config.vision ?? inferVisionCapability(config.name),
      // Tool results carry `image` blocks.
      toolResultImages: true,
      // Every modern Claude model accepts Anthropic extended thinking
      // (adaptive or `budget_tokens`, per `thinkingMode`). Advertise the
      // reasoning channel so the agent forwards `reasoning` options;
      // explicit config override wins for proxied/legacy targets.
      reasoning: config.reasoning ?? true,
      ...windowCapability(config.contextWindow ?? inferContextWindow(config.name)),
      // Anthropic prompt caching is driven by `cache_control` markers. The
      // adapter both places them (request-level automatic marker and tools
      // when `config.promptCaching`, system when
      // `options.cacheControl.breakpoints`) and reports the read/write
      // accounting (`cachedTokens` / `cacheWriteTokens`), so advertise
      // the capability unconditionally.
      promptCaching: true,
      // `ModelCallOptions.contextEditing.clearToolResults` maps to the
      // `clear_tool_uses` context edit (see `resolveContextManagement`).
      nativeContextEditing: true,
      // `ToolConfig.defer` maps to `defer_loading` plus a tool-search tool.
      deferredTools: true,
      // The Messages API accepts PDF/document content blocks
      // (`DocumentBlockParam`) on vision-capable Claude models.
      pdf: true,
      // Anthropic has no audio input content block, so `audio` stays
      // absent (treated as false) and the agent rejects audio
      // attachments upfront rather than dropping them at the wire layer.
    };
  }

  /**
   * Single-shot completion. Sends the full message list to the Messages
   * endpoint, waits for the terminal response, and reshapes it into a
   * vendor-neutral `ModelResponse`. Per-call `options` override the
   * instance's `ModelConfig` defaults for this call only.
   */
  public async complete(messages: Message[], options?: ModelCallOptions): Promise<ModelResponse> {
    return this.send(this.buildLoggedRequest(messages, { ...options, stream: false }), {
      signal: options?.signal,
    });
  }

  /** Build a detached request snapshot without sending it to Anthropic. */
  public buildRequest(
    messages: Message[],
    options: ModelCallOptions & { stream: true },
  ): AnthropicStreamingRequest;
  public buildRequest(
    messages: Message[],
    options?: ModelCallOptions & { stream?: false },
  ): AnthropicNonStreamingRequest;
  public buildRequest(
    messages: Message[],
    options?: ModelCallOptions & { stream?: boolean },
  ): AnthropicRequest;
  public buildRequest(
    messages: Message[],
    options?: ModelCallOptions & { stream?: boolean },
  ): AnthropicRequest {
    return this.assembleRequest(messages, options, true);
  }

  /**
   * Build the request. `detach: true` (the public `buildRequest()`) returns
   * a deep copy that shares nothing with the caller's messages or options.
   * The adapter's own calls send the body at once, so they skip that copy —
   * it would duplicate every string in the history (base64 attachments,
   * long tool results) on each trip — and copy only the caller's
   * `providerOptions.anthropic.body` values, which keeps the same
   * validation for values that cannot be copied.
   */
  private assembleRequest(
    messages: Message[],
    options: (ModelCallOptions & { stream?: boolean }) | undefined,
    detach: boolean,
  ): AnthropicRequest {
    const anthropic = resolveAnthropicOptions(options);
    const built = this.buildBody(messages, options);
    const betas = [...new Set([...(anthropic.betas ?? []), ...built.betas])];
    const stream = options?.stream ?? false;
    const body = detach
      ? structuredClone({ ...built.body, stream })
      : {
          ...built.body,
          ...(anthropic.body === undefined ? {} : structuredClone(anthropic.body)),
          stream,
        };

    return { endpoint: betas.length > 0 ? "beta.messages" : "messages", body, betas };
  }

  /**
   * `buildRequest()` for the adapter's own calls: a build failure (a reserved
   * body key, a `providerOptions.anthropic.body` value `structuredClone`
   * cannot copy) is logged like a send failure and rejects as an `AIError`.
   * Errors that are not already an `AIError` become an `InvalidRequestError`,
   * since nothing reached Anthropic and retrying cannot help.
   */
  private buildLoggedRequest(
    messages: Message[],
    options: ModelCallOptions & { stream: true },
  ): AnthropicStreamingRequest;
  private buildLoggedRequest(
    messages: Message[],
    options: ModelCallOptions & { stream: false },
  ): AnthropicNonStreamingRequest;
  private buildLoggedRequest(
    messages: Message[],
    options: ModelCallOptions & { stream: boolean },
  ): AnthropicRequest;
  private buildLoggedRequest(
    messages: Message[],
    options: ModelCallOptions & { stream: boolean },
  ): AnthropicRequest {
    try {
      return this.assembleRequest(messages, options, false);
    } catch (thrown) {
      throw this.logAndWrap(
        thrown instanceof AIError
          ? thrown
          : new InvalidRequestError(
              `Could not build the Anthropic request: ${thrown instanceof Error ? thrown.message : String(thrown)}`,
              { cause: thrown },
            ),
      );
    }
  }

  /** Send a built request without rebuilding its body or applying model defaults. */
  public send(
    request: AnthropicNonStreamingRequest,
    options?: AnthropicRequestOptions,
  ): Promise<ModelResponse>;
  public send(
    request: AnthropicStreamingRequest,
    options?: AnthropicRequestOptions,
  ): AsyncIterable<ModelStreamChunk>;
  public send(
    request: AnthropicRequest,
    options?: AnthropicRequestOptions,
  ): Promise<ModelResponse> | AsyncIterable<ModelStreamChunk>;
  public send(
    request: AnthropicRequest,
    options?: AnthropicRequestOptions,
  ): Promise<ModelResponse> | AsyncIterable<ModelStreamChunk> {
    const message = request.body.stream
      ? "Starting streaming call to messages.create"
      : "Starting call to messages.create";

    this.logger.debug(LOG_MODULE, "request", message, {
      model: request.body.model,
      messageCount: Array.isArray(request.body.messages) ? request.body.messages.length : 0,
      streaming: request.body.stream,
      toolCount: Array.isArray(request.body.tools) ? request.body.tools.length : 0,
    });

    return request.body.stream
      ? this.streamRequest(request, options)
      : this.completeRequest(request, options);
  }

  private async completeRequest(
    request: AnthropicRequest,
    options?: AnthropicRequestOptions,
  ): Promise<ModelResponse> {
    let response: Anthropic.Message;

    try {
      response = (await this.dispatch(request, options, "create")) as Anthropic.Message;
    } catch (thrown) {
      throw this.logAndWrap(thrown);
    }

    const finishReason = mapStopReason(response.stop_reason);
    const usage = this.extractUsage(response.usage, requestCacheTtl(request.body));
    const toolCalls = this.extractToolCalls(response.content);
    const blocks = toProviderBlocks(response.content);

    this.logger.debug(LOG_MODULE, "response", "call to messages.create succeeded", {
      finishReason,
      usage,
    });

    return {
      content: this.extractText(response.content),
      finishReason,
      usage,
      toolCalls,
      ...(blocks ? { blocks } : {}),
    };
  }

  /**
   * Count the input tokens a request would use, through Anthropic's
   * `messages.countTokens` endpoint (a network call; no tokens are
   * generated or billed as output). Takes the same messages and options
   * as `complete()` — system prompt, tools, thinking and
   * `providerOptions.anthropic.betas` are counted exactly as they would be
   * sent. For an offline estimate use `AnthropicSDK.count()`.
   *
   * @example
   * const tokens = await model.countTokens(messages, { tools });
   */
  public async countTokens(messages: Message[], options?: ModelCallOptions): Promise<number> {
    const request = this.buildLoggedRequest(messages, {
      ...options,
      stream: options?.stream === true,
    });
    const body = request.body;
    const countBody: Record<string, unknown> = {};

    for (const key of COUNT_TOKENS_FIELDS) {
      if (body[key] !== undefined) {
        countBody[key] = body[key];
      }
    }

    try {
      const result = (await this.dispatch(
        { ...request, body: countBody },
        options,
        "countTokens",
      )) as {
        input_tokens: number;
      };

      return result.input_tokens;
    } catch (thrown) {
      throw this.logAndWrap(thrown);
    }
  }

  /**
   * Incremental streaming completion. Yields neutral `ModelStreamChunk`s
   * — `delta` for text tokens, `tool-call` once a `tool_use` block's
   * arguments have fully accumulated, and a terminal `done` carrying the
   * final finish reason + usage totals. Callers consume it with
   * `for await`.
   *
   * With `options.streamChunks` it also yields `reasoning` for every
   * non-empty `thinking_delta`, `tool-args` for every `input_json_delta`
   * of a client `tool_use` block, and `usage` after `message_start` and
   * each `message_delta` (whose counts are cumulative).
   */
  public async *stream(
    messages: Message[],
    options?: ModelCallOptions,
  ): AsyncIterable<ModelStreamChunk> {
    yield* this.send(this.buildLoggedRequest(messages, { ...options, stream: true }), {
      signal: options?.signal,
      streamChunks: options?.streamChunks,
    });
  }

  private async *streamRequest(
    request: AnthropicRequest,
    options?: AnthropicRequestOptions,
  ): AsyncIterable<ModelStreamChunk> {
    let stream: AsyncIterable<Anthropic.RawMessageStreamEvent>;

    try {
      stream = (await this.dispatch(
        request,
        options,
        "create",
      )) as AsyncIterable<Anthropic.RawMessageStreamEvent>;
    } catch (thrown) {
      throw this.logAndWrap(thrown);
    }

    let rawStopReason: string | null = null;
    let compaction = compactionIterationUsage(undefined);
    const usage: Usage = { input: 0, output: 0, total: 0, inputIncludesCache: false };
    const cacheTtl = requestCacheTtl(request.body);
    const want = resolveStreamChunks(options);
    const toolBlocks = new Map<number, { id: string; name: string; json: string }>();
    const thinkingBlocks = new Map<number, AnthropicThinkingBlock>();
    // Every content block of the turn, by index, so the full ordered turn
    // can be returned as `blocks` (thinking, compaction, server tools…).
    const streamedBlocks = new Map<number, StreamedBlock>();

    try {
      for await (const event of stream) {
        this.trackStreamedBlock(streamedBlocks, event);

        if (event.type === "message_start") {
          usage.input = event.message.usage.input_tokens ?? 0;

          const thinkingTokens = event.message.usage.output_tokens_details?.thinking_tokens;

          if (thinkingTokens !== null && thinkingTokens !== undefined) {
            usage.reasoningTokens = thinkingTokens;
          }

          applyServerToolUsage(usage, event.message.usage.server_tool_use);
          applyAnthropicCacheUsage(usage, event.message.usage, cacheTtl);

          if (want.usage) {
            yield { type: "usage", usage: { ...usage, total: usage.input + usage.output } };
          }

          continue;
        }

        if (event.type === "content_block_start") {
          const block = event.content_block;

          if (block.type === "tool_use") {
            toolBlocks.set(event.index, { id: block.id, name: block.name, json: "" });
          } else if (block.type === "thinking") {
            thinkingBlocks.set(event.index, { ...block });
          } else if (block.type === "redacted_thinking") {
            thinkingBlocks.set(event.index, { ...block });
          }

          continue;
        }

        if (event.type === "content_block_delta") {
          if (event.delta.type === "text_delta") {
            yield { type: "delta", content: event.delta.text };
          } else if (event.delta.type === "input_json_delta") {
            const accumulator = toolBlocks.get(event.index);

            if (accumulator) {
              accumulator.json += event.delta.partial_json;

              // Only client `tool_use` blocks: a `server_tool_use` input
              // (e.g. a web search query) never becomes a `tool-call`.
              if (want.toolArgs && event.delta.partial_json !== "") {
                yield {
                  type: "tool-args",
                  callId: accumulator.id,
                  name: accumulator.name,
                  delta: event.delta.partial_json,
                };
              }
            }
          } else if (event.delta.type === "thinking_delta") {
            const thinking = thinkingBlocks.get(event.index);

            if (thinking?.type === "thinking") {
              thinking.thinking += event.delta.thinking;
            }

            // `display: "omitted"` streams one empty `thinking_delta`.
            if (want.reasoning && event.delta.thinking !== "") {
              yield { type: "reasoning", delta: event.delta.thinking };
            }
          } else if (event.delta.type === "signature_delta") {
            const thinking = thinkingBlocks.get(event.index);

            if (thinking?.type === "thinking") {
              thinking.signature += event.delta.signature;
            }
          }

          continue;
        }

        if (event.type === "content_block_stop") {
          const accumulator = toolBlocks.get(event.index);

          if (accumulator) {
            yield {
              type: "tool-call",
              id: accumulator.id,
              name: accumulator.name,
              input: safeJsonParse<Record<string, unknown>>(accumulator.json, {}),
              ...this.buildThinkingMetadata(
                Array.from(thinkingBlocks.entries())
                  .sort(([left], [right]) => left - right)
                  .map(([, block]) => block),
              ),
            };

            toolBlocks.delete(event.index);
          }

          continue;
        }

        if (event.type === "message_delta") {
          rawStopReason = event.delta.stop_reason ?? rawStopReason;
          // The final delta carries every iteration of the request.
          if (Array.isArray((event.usage as { iterations?: unknown }).iterations)) {
            compaction = compactionIterationUsage(event.usage);
          }
          applyServerToolUsage(usage, event.usage.server_tool_use);
          usage.output = event.usage.output_tokens ?? usage.output;

          const thinkingTokens = event.usage.output_tokens_details?.thinking_tokens;

          if (thinkingTokens !== null && thinkingTokens !== undefined) {
            usage.reasoningTokens = thinkingTokens;
          }

          // `message_delta.usage` carries the cumulative cache counts —
          // prefer them over the `message_start` snapshot when present
          // and non-zero so the terminal `done` reflects the final tally.
          // It has no per-lifetime breakdown, so a 1-hour share already
          // read from `message_start` is kept.
          applyAnthropicCacheUsage(
            usage,
            {
              cache_read_input_tokens: event.usage.cache_read_input_tokens,
              cache_creation_input_tokens: event.usage.cache_creation_input_tokens,
              cache_creation:
                usage.cacheWrite1hTokens !== undefined
                  ? { ephemeral_1h_input_tokens: usage.cacheWrite1hTokens }
                  : undefined,
            },
            cacheTtl,
          );

          // `message_delta.usage` counts are cumulative (Anthropic streaming
          // docs), so this is the running total so far.
          if (want.usage) {
            yield { type: "usage", usage: { ...usage, total: usage.input + usage.output } };
          }
        }
      }
    } catch (thrown) {
      throw this.logAndWrap(thrown);
    }

    usage.input += compaction.input;
    usage.output += compaction.output;
    addCacheCounts(usage, compaction);
    usage.total = usage.input + usage.output;

    const cost = computeCost(usage, this.pricing);

    if (cost) {
      usage.cost = cost;
    }

    const finishReason = mapStopReason(rawStopReason);
    const blocks = toProviderBlocks(this.finishStreamedBlocks(streamedBlocks));

    this.logger.debug(LOG_MODULE, "response", "Streaming call to messages.create succeeded", {
      finishReason,
      usage,
    });

    yield { type: "done", finishReason, usage, ...(blocks ? { blocks } : {}) };
  }

  /**
   * Fold one stream event into the per-index block accumulator. Unknown
   * block and delta types (beta `compaction`, future additions) are kept
   * as their start payload plus whatever their delta carries, so they
   * round-trip without the adapter knowing their shape.
   */
  private trackStreamedBlock(
    blocks: Map<number, StreamedBlock>,
    event: Anthropic.RawMessageStreamEvent,
  ): void {
    if (event.type === "content_block_start") {
      const block = { ...(event.content_block as unknown as Record<string, unknown>) };

      blocks.set(event.index, {
        block,
        ...(STREAMED_INPUT_BLOCK_TYPES.has(String(block.type)) ? { json: "" } : {}),
      });

      return;
    }

    if (event.type !== "content_block_delta") {
      return;
    }

    const entry = blocks.get(event.index);

    if (!entry) {
      return;
    }

    const delta = event.delta as unknown as Record<string, unknown> & { type: string };
    const block = entry.block;

    if (delta.type === "text_delta") {
      block.text = String(block.text ?? "") + String(delta.text ?? "");
    } else if (delta.type === "thinking_delta") {
      block.thinking = String(block.thinking ?? "") + String(delta.thinking ?? "");
    } else if (delta.type === "signature_delta") {
      block.signature = String(block.signature ?? "") + String(delta.signature ?? "");
    } else if (delta.type === "input_json_delta") {
      entry.json = (entry.json ?? "") + String(delta.partial_json ?? "");
    } else if (delta.type === "citations_delta") {
      block.citations = [
        ...(Array.isArray(block.citations) ? block.citations : []),
        delta.citation,
      ];
    } else {
      // e.g. beta `compaction_delta` — carries the block's final fields.
      for (const [key, value] of Object.entries(delta)) {
        if (key !== "type") {
          block[key] = value;
        }
      }
    }
  }

  /** Close the accumulated stream blocks into an ordered content array. */
  private finishStreamedBlocks(blocks: Map<number, StreamedBlock>): Array<{ type: string }> {
    return Array.from(blocks.entries())
      .sort(([left], [right]) => left - right)
      .map(([, { block, json }]) => {
        if (json !== undefined) {
          block.input = safeJsonParse<Record<string, unknown>>(json, {});
        }

        return block as { type: string };
      });
  }

  /**
   * Send a request through the SDK. With `providerOptions.anthropic.betas`
   * the call goes to `client.beta.messages` (which takes the `betas` list
   * and the beta-only body fields); otherwise to `client.messages`. The
   * cancellation signal rides in the request options, as before.
   */
  private dispatch(
    request: {
      endpoint: AnthropicRequest["endpoint"];
      body: Record<string, unknown>;
      betas: string[];
    },
    options: AnthropicRequestOptions | undefined,
    method: "create" | "countTokens",
  ): Promise<unknown> {
    const requestOptions = options?.signal ? { signal: options.signal } : undefined;
    const api =
      request.endpoint === "beta.messages" ? this.client.beta.messages : this.client.messages;
    const call = api[method] as unknown as LooseCreate;

    return call.call(
      api,
      request.endpoint === "beta.messages"
        ? { ...request.body, betas: request.betas }
        : request.body,
      requestOptions,
    );
  }

  /**
   * The full request body and the beta flags it needs: the adapter-built
   * params, then `thinking.display` when thinking is sent on an adaptive
   * model, the typed `thinkingBlockBinding`, `contextManagement` and
   * `serverCompaction` options, then `providerOptions.anthropic.body`
   * merged last (caller fields win). The body may add fields the adapter
   * does not build (`fallbacks`, …) but may not replace the conversation or
   * the model — see {@link RESERVED_BODY_FIELDS}.
   */
  private buildBody(
    messages: Message[],
    options: (ModelCallOptions & { stream?: boolean }) | undefined,
  ): { body: Record<string, unknown>; betas: string[] } {
    const anthropic = resolveAnthropicOptions(options);
    const betas: string[] = [];
    // Kept turns after a client-written summary carry thinking signed
    // against the replaced history. Leave it out on models that check the
    // conversation, unless the caller chose how the API handles it.
    const body: Record<string, unknown> = {
      ...this.buildParams(messages, options, {
        dropRetainedThinking:
          this.preservedThinking && anthropic.thinkingBlockBinding === undefined,
      }),
    };

    // `display` belongs to adaptive thinking only; `between_tools` takes
    // no other field and 400s with one.
    if (
      anthropic.thinkingDisplay &&
      this.thinkingMode === "adaptive" &&
      (body.thinking as { type?: string } | undefined)?.type === "adaptive"
    ) {
      body.thinking = {
        ...(body.thinking as Record<string, unknown>),
        display: anthropic.thinkingDisplay,
      };
    }

    if (anthropic.thinkingBlockBinding) {
      this.applyBlockBinding(body, anthropic.thinkingBlockBinding, betas);
    }

    const edits = buildContextEdits(anthropic, options?.contextEditing);

    if (edits.length > 0) {
      if (anthropic.body?.context_management !== undefined) {
        throw new InvalidRequestError(
          "providerOptions.anthropic.contextManagement / serverCompaction cannot be combined with " +
            "body.context_management: set the edits in one place.",
          { context: { fields: ["context_management"] } },
        );
      }

      body.context_management = { edits };

      if (edits.some((edit) => edit.type !== "compact_20260112")) {
        betas.push(CONTEXT_MANAGEMENT_BETA);
      }

      if (edits.some((edit) => edit.type === "compact_20260112")) {
        betas.push(COMPACTION_BETA);
      }
    }

    const reserved = Object.keys(anthropic.body ?? {}).filter((key) =>
      RESERVED_BODY_FIELDS.has(key),
    );

    if (reserved.length > 0) {
      throw new InvalidRequestError(
        `providerOptions.anthropic.body cannot set ${reserved.map((key) => `"${key}"`).join(", ")}: ` +
          "the adapter builds these from the call's messages, tools and model. " +
          "Use the agent/model options instead.",
        { context: { fields: reserved } },
      );
    }

    return { body: { ...body, ...anthropic.body }, betas };
  }

  /**
   * Set `thinking.block_binding.prefix_mismatch_behavior`. It rides on
   * adaptive or budget (`enabled`) thinking. A model that runs adaptive
   * thinking when `thinking` is omitted (every preserved-thinking model) gets
   * an explicit `{ type: "adaptive" }`, which is the same request. Any other
   * shape (`between_tools`, `disabled`) takes no extra field, so the option
   * is skipped with a debug log.
   */
  private applyBlockBinding(
    body: Record<string, unknown>,
    behavior: "error" | "drop_block",
    betas: string[],
  ): void {
    const thinking = body.thinking as { type?: string } | undefined;
    const type = thinking?.type ?? (this.preservedThinking ? "adaptive" : undefined);

    if (type !== "adaptive" && type !== "enabled") {
      this.logger.debug(
        LOG_MODULE,
        "thinking-block-binding.ignored",
        "thinkingBlockBinding needs adaptive or budget thinking on this request; not sent",
        { model: this.name, thinking: thinking?.type ?? "none" },
      );

      return;
    }

    body.thinking = {
      ...(thinking ?? { type }),
      block_binding: { prefix_mismatch_behavior: behavior },
    };
    betas.push(THINKING_BINDING_BETA);
  }

  /**
   * Assemble the Anthropic request body shared by `complete()` and
   * `stream()` (each adds its own `stream` literal so the SDK's create
   * overload resolves to the right return type). Hoists the system
   * prompt out of `messages`, resolves `max_tokens` (required by
   * Anthropic) with the documented default, and conditionally attaches
   * temperature, tools, native structured output, extended thinking
   * (`reasoning`), and automatic or explicit prompt-cache control.
   * Temperature is dropped when thinking is enabled, since Anthropic
   * rejects the two together, and always for adaptive-mode models, which
   * reject any explicit temperature (see `acceptsTemperature`).
   */
  private buildParams(
    messages: Message[],
    options: (ModelCallOptions & { stream?: boolean }) | undefined,
    conversion: { dropRetainedThinking: boolean },
  ): Omit<Anthropic.MessageCreateParamsNonStreaming, "stream"> {
    const { system, messages: anthropicMessages } = toAnthropicMessages(messages, conversion);
    const thinking = this.buildThinking(options?.reasoning);
    const temperature = options?.temperature ?? this.config.temperature;
    const configuredMaxTokens = options?.maxTokens ?? this.config.maxTokens;
    const thinkingBudget =
      thinking.thinking?.type === "enabled" ? thinking.thinking.budget_tokens : undefined;
    const maxTokens =
      configuredMaxTokens ??
      this.resolveDefaultMaxTokens(options?.stream === true, thinking.reservedTokens);
    // Extended thinking pins sampling to the default temperature —
    // Anthropic 400s when `thinking` is enabled alongside any explicit
    // `temperature`. Models released after Opus 4.6 (adaptive mode) reject
    // an explicit temperature outright (installed SDK
    // `MessageCreateParamsBase.temperature`, `messages.d.ts:2036-2040`).
    // Drop it in both cases rather than letting the request fail.
    const sendTemperature =
      temperature !== undefined && !thinking.thinking && acceptsTemperature(this.thinkingMode);

    if (
      thinkingBudget !== undefined &&
      configuredMaxTokens !== undefined &&
      configuredMaxTokens <= thinkingBudget
    ) {
      throw new Error(
        `Anthropic maxTokens (${configuredMaxTokens}) must be greater than thinking budget_tokens (${thinkingBudget})`,
      );
    }

    return {
      model: this.name,
      max_tokens: maxTokens,
      messages: anthropicMessages,
      ...this.buildAutomaticCacheControl(options?.cacheControl),
      ...this.buildSystem(system, options?.cacheControl, options?.systemBlocks),
      ...(sendTemperature ? { temperature } : {}),
      ...this.buildTools(options, options?.cacheControl),
      ...this.buildOutputConfig(options?.responseSchema, thinking.effort),
      ...(thinking.thinking ? { thinking: thinking.thinking } : {}),
    };
  }

  /**
   * The `max_tokens` sent when neither the call nor the model config sets
   * `maxTokens`:
   *
   * - streaming: the model's documented max output, or
   *   `DEFAULT_MAX_TOKENS` (16384) for an unknown id;
   * - non-streaming: `DEFAULT_MAX_TOKENS`, capped by the model's max output
   *   (the SDK requires streaming for larger non-streaming requests unless
   *   the client sets a `timeout`; see `DEFAULT_MAX_TOKENS`).
   *
   * With thinking on, the value is raised to at least the thinking budget
   * plus `MIN_ANSWER_TOKENS`, and never exceeds the model's max output.
   */
  private resolveDefaultMaxTokens(stream: boolean, reservedTokens: number | undefined): number {
    const limit = this.maxOutputTokens;
    const fallback = limit === undefined ? DEFAULT_MAX_TOKENS : Math.min(limit, DEFAULT_MAX_TOKENS);
    const base = stream ? (limit ?? DEFAULT_MAX_TOKENS) : fallback;
    const withThinking =
      reservedTokens === undefined ? base : Math.max(base, reservedTokens + MIN_ANSWER_TOKENS);

    return limit === undefined ? withThinking : Math.min(withThinking, limit);
  }

  /**
   * Spread-friendly `system` fragment. Returns an empty object when no
   * system prompt was hoisted out of the messages.
   *
   * When a per-call `cacheControl.breakpoints` hint is present (≥ 1),
   * the system prompt is emitted as a single `TextBlockParam` carrying
   * `cache_control: ephemeral` — the system prompt is the longest stable
   * prefix on a turn, so one breakpoint there lets multi-turn agents
   * read it back at the ~0.1x cache-read rate. This marker is added
   * alongside the request-level automatic marker (see
   * `buildAutomaticCacheControl`), never instead of it. Without the hint
   * the system prompt stays a plain string with no marker of its own, so
   * a one-shot call never pays the ~1.25x cache-write surcharge.
   *
   * When the agent passes `systemBlocks` (stable part first, then the
   * part that changes more often, such as the skills catalogue) and their
   * `"\n\n"` join equals the system text, each entry becomes its own text
   * block and the marker goes on the FIRST one: an edit to a later block
   * leaves the cached prefix alone. A join that differs (a resumed durable
   * run has no blocks, a middleware rewrote the prompt) falls back to the
   * single block. Still one system marker, so the request keeps its 3
   * markers (see `buildAutomaticCacheControl`).
   */
  private buildSystem(
    system: string | undefined,
    cacheControl: ModelCallOptions["cacheControl"],
    systemBlocks?: string[],
  ): { system?: string | Anthropic.TextBlockParam[] } {
    if (!system) {
      return {};
    }

    const breakpoints = cacheControl?.breakpoints ?? 0;

    if (this.capabilities.promptCaching && breakpoints > 0) {
      const marker = this.cacheControl(cacheControl?.ttl);
      const split =
        systemBlocks && systemBlocks.length > 1 && systemBlocks.join("\n\n") === system
          ? systemBlocks
          : undefined;

      if (split) {
        return {
          system: split.map((text, index) => ({
            type: "text" as const,
            text,
            ...(index === 0 ? { cache_control: marker } : {}),
          })),
        };
      }

      return { system: [{ type: "text", text: system, cache_control: marker }] };
    }

    return { system };
  }

  /**
   * Request-level `cache_control` (Anthropic automatic caching) whenever
   * `promptCaching` is on. Anthropic places it on the last cacheable block,
   * so the rolling conversation prefix is read back across trips. It stays
   * in place when explicit `cacheControl.breakpoints` are set: the tools
   * marker, the system marker and this one make 3 markers, within
   * Anthropic's limit of 4 per request. The adapter sets no other markers
   * (messages are never marked), and one TTL applies to all of them, so the
   * "1h entries before 5m entries" ordering rule cannot be violated.
   */
  private buildAutomaticCacheControl(cacheControl: ModelCallOptions["cacheControl"]): {
    cache_control?: Anthropic.CacheControlEphemeral;
  } {
    return this.config.promptCaching ? { cache_control: this.cacheControl(cacheControl?.ttl) } : {};
  }

  /**
   * Build a typed cache-control marker. The per-call
   * `cacheControl.ttl` wins over the model's `promptCacheTtl`; with
   * neither, TTL is omitted for Anthropic's 5-minute default.
   */
  private cacheControl(callTtl?: "5m" | "1h"): Anthropic.CacheControlEphemeral {
    const ttl = callTtl ?? this.config.promptCacheTtl;

    return {
      type: "ephemeral",
      ...(ttl ? { ttl } : {}),
    };
  }

  /**
   * Translate the neutral `reasoning` option into Anthropic's thinking
   * settings, in the shape this model accepts (`thinkingMode`). Emitted
   * only when the model declares the `reasoning` capability AND a
   * reasoning option is supplied; otherwise returns an empty object.
   *
   * - Adaptive mode (Opus 4.7+, Sonnet 5+, Fable 5+, unknown ids):
   *   `thinking: { type: "adaptive" }` (installed SDK
   *   `ThinkingConfigAdaptive`, `messages.d.ts:1065`) plus
   *   `output_config.effort` from the neutral effort, defaulting to
   *   `"medium"`. `budget_tokens` is never sent — these models 400 on it
   *   (claude-api ref). `reasoning.maxTokens` only sizes the default
   *   `max_tokens` headroom.
   * - Budget mode (Haiku 4.5, Opus/Sonnet 4.6, older):
   *   `thinking: { type: "enabled", budget_tokens }`. An explicit
   *   `reasoning.maxTokens` wins; otherwise the effort maps to a tiered
   *   budget. `budget_tokens` must be ≥ 1024 (`ThinkingConfigEnabled`,
   *   `messages.d.ts:1084`), so the budget is floored at that minimum.
   *
   * The neutral `effort: "none"` ("run without reasoning") is mapped per
   * model by `noReasoningForm` (see `thinking-mode.ts` for the sources):
   * - Claude Sonnet 5.5: `thinking: { type: "between_tools" }`, its only
   *   thinking-off form. It is sent alone — no `output_config.effort` (the
   *   model default, `high`, is within the `high`-or-below range it
   *   requires) and no `display`, both of which the API rejects alongside it.
   * - Claude Sonnet 5 and Claude Haiku 5.5: `thinking: { type: "disabled" }`
   *   with no effort and no `display`. Haiku 5.5 accepts `disabled` only at
   *   effort `high` or below; its default (`medium`) applies.
   * - Claude Opus 5: adaptive thinking at `output_config.effort: "low"`.
   *   Opus 5 accepts `disabled`, but with it the model can write a tool call
   *   as plain text (the call never runs) and leak thinking tags; the lowest
   *   effort is the documented alternative.
   * - Opus 5.5 and Fable 5/5.1: no `thinking` field. These models have no
   *   thinking-off form (`disabled` and `budget_tokens` are a 400 at every
   *   effort), so thinking still runs at the model's default effort. Pass
   *   `effort: "low"` to spend less.
   * - Every other model: no `thinking` field, as before.
   */
  private buildThinking(reasoning: ModelCallOptions["reasoning"]): ThinkingRequest {
    if (!this.capabilities.reasoning || !reasoning) {
      return {};
    }

    // `effort: "none"` is an explicit "run without reasoning", in the form
    // this model accepts. (This also short-circuits the
    // `EFFORT_THINKING_BUDGET["none"]` → `undefined` → `NaN` budget path.)
    if (reasoning.effort === "none") {
      return this.buildNoReasoning();
    }

    if (reasoning.maxTokens === undefined && reasoning.effort === undefined) {
      return {};
    }

    const effort = reasoning.effort ?? DEFAULT_THINKING_EFFORT;
    const budget = Math.max(
      MIN_THINKING_BUDGET,
      reasoning.maxTokens ?? EFFORT_THINKING_BUDGET[effort],
    );

    if (this.thinkingMode === "adaptive") {
      return {
        thinking: { type: "adaptive" },
        effort: EFFORT_TO_OUTPUT_EFFORT[effort],
        reservedTokens: budget,
      };
    }

    return {
      thinking: { type: "enabled", budget_tokens: budget },
      reservedTokens: budget,
    };
  }

  /**
   * The thinking settings for `reasoning: { effort: "none" }`, per
   * `noReasoningForm(this.name)` (documented on `buildThinking`).
   */
  private buildNoReasoning(): ThinkingRequest {
    switch (noReasoningForm(this.name)) {
      case "between_tools":
        return { thinking: { type: "between_tools" } };
      case "disabled":
        return { thinking: { type: "disabled" } };
      case "lowest-effort":
        return {
          thinking: { type: "adaptive" },
          effort: EFFORT_TO_OUTPUT_EFFORT.low,
          reservedTokens: EFFORT_THINKING_BUDGET.low,
        };
      case "omit":
        return {};
    }
  }

  /**
   * Spread-friendly tools fragment. Returns an empty object when no
   * tools were supplied so the caller can unconditionally spread it.
   *
   * When `config.promptCaching` is on, marks the LAST tool with
   * `cache_control: ephemeral` — Anthropic caches the whole prefix up
   * to a breakpoint, and tools sit before `system` in that prefix, so
   * one breakpoint on the final tool caches every tool definition.
   * Reads bill at ~0.1x after the first write. The system prompt is
   * deliberately left uncached: it carries per-turn placeholders, so a
   * breakpoint there would pay the ~1.25x write surcharge every turn
   * with no reads.
   */
  private buildTools(
    options: ModelCallOptions | undefined,
    cacheControl: ModelCallOptions["cacheControl"],
  ): { tools?: Anthropic.ToolUnion[] } {
    const { tools, definitions } = selectProviderTools(options, {
      // The wire format, plus the provider label when a gateway sets one.
      accepts: [ANTHROPIC_WIRE_FORMAT, this.provider],
      module: LOG_MODULE,
      model: this.name,
      logger: this.logger,
    });
    const mapped = toAnthropicTools(tools);
    // Provider-defined tools (`web_search_20250305`, `bash_20250124`, …) go
    // first and verbatim; the cache breakpoint stays on the last function
    // tool so it still covers every definition before it.
    const providerDefined = definitions as unknown as Anthropic.ToolUnion[];

    if (!mapped) {
      return providerDefined.length > 0 ? { tools: providerDefined } : {};
    }

    // The API rejects `cache_control` on a deferred tool, so the marker
    // goes on the last non-deferred one (none when every tool is deferred).
    // Deferred tools sort last, which keeps the cached prefix stable.
    mapped.sort((a, b) => Number(a.defer_loading === true) - Number(b.defer_loading === true));

    if (this.config.promptCaching) {
      const last = mapped.filter((entry) => entry.defer_loading !== true).length - 1;
      const lastTool = mapped[last];

      if (lastTool) {
        mapped[last] = { ...lastTool, cache_control: this.cacheControl(cacheControl?.ttl) };
      }
    }

    const search = this.toolSearchTool(mapped);

    return { tools: [...providerDefined, ...(search ? [search] : []), ...mapped] };
  }

  /** The tool-search tool a request needs when any attached tool is deferred. */
  private toolSearchTool(mapped: Anthropic.Tool[]): Anthropic.ToolUnion | undefined {
    const choice = this.config.toolSearch ?? "bm25";

    if (choice === false || !mapped.some((entry) => entry.defer_loading === true)) {
      return undefined;
    }

    return choice === "regex"
      ? { type: "tool_search_tool_regex_20251119", name: "tool_search_tool_regex" }
      : { type: "tool_search_tool_bm25_20251119", name: "tool_search_tool_bm25" };
  }

  /**
   * Spread-friendly `output_config` fragment carrying both the native
   * structured-output `format` and the adaptive-thinking `effort`, merged
   * into one object (both live under `OutputConfig`, installed SDK
   * `messages.d.ts:796-806`). Returns an empty object when neither applies,
   * so budget-mode requests carry `output_config` only when a schema asks
   * for it.
   */
  private buildOutputConfig(
    responseSchema: Record<string, unknown> | undefined,
    effort: Anthropic.OutputConfig["effort"],
  ): { output_config?: Anthropic.OutputConfig } {
    const format = this.buildStructuredOutputFormat(responseSchema);

    if (!format && !effort) {
      return {};
    }

    return {
      output_config: {
        ...(format ? { format } : {}),
        ...(effort ? { effort } : {}),
      },
    };
  }

  /**
   * Translate the neutral `responseSchema` option into Anthropic's
   * native `output_config.format` (JSON-schema structured outputs).
   *
   * Only returned when the model declares the `structuredOutput`
   * capability AND the schema is a proper root-object JSON Schema —
   * Anthropic rejects non-object roots. When the capability is off
   * (config override) or the schema is non-object, returns `undefined`:
   * the agent has already injected a soft schema hint into the system
   * prompt as the fallback, and client-side `validate()` still enforces
   * shape.
   */
  private buildStructuredOutputFormat(
    responseSchema: Record<string, unknown> | undefined,
  ): Anthropic.JSONOutputFormat | undefined {
    if (!responseSchema || !this.capabilities.structuredOutput) {
      return undefined;
    }

    if (responseSchema.type !== "object" || typeof responseSchema.properties !== "object") {
      return undefined;
    }

    return { type: "json_schema", schema: responseSchema };
  }

  /**
   * Concatenate every `text` content block into the single neutral
   * `content` string. `tool_use` and other block types are ignored
   * here — tool calls are surfaced separately via `extractToolCalls`.
   */
  private extractText(content: Anthropic.ContentBlock[]): string {
    return content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("");
  }

  /**
   * Reshape Anthropic's `tool_use` content blocks into the neutral
   * `ModelToolCallRequest[]`. Returns `undefined` when the model
   * requested no tools so callers can branch on presence.
   */
  private extractToolCalls(content: Anthropic.ContentBlock[]): ModelToolCallRequest[] | undefined {
    const toolUses = content.filter(
      (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
    );

    if (toolUses.length === 0) {
      return undefined;
    }

    const thinkingMetadata = this.buildThinkingMetadata(content);

    return toolUses.map((block) => ({
      id: block.id,
      name: block.name,
      input: (block.input ?? {}) as Record<string, unknown>,
      ...thinkingMetadata,
    }));
  }

  /**
   * Preserve Anthropic's opaque extended-thinking blocks beside a tool
   * request so the next assistant turn can replay their signatures exactly.
   */
  private buildThinkingMetadata(blocks: Iterable<Anthropic.ContentBlock>): {
    providerMetadata?: Record<string, unknown>;
  } {
    const thinkingBlocks = Array.from(blocks).filter(
      (block): block is AnthropicThinkingBlock =>
        block.type === "thinking" || block.type === "redacted_thinking",
    );

    if (thinkingBlocks.length === 0) {
      return {};
    }

    return { providerMetadata: { anthropic: { thinkingBlocks } } };
  }

  /**
   * Normalize Anthropic's `usage` block into the neutral `Usage` shape.
   * Anthropic reports `input_tokens` / `output_tokens` separately with
   * no pre-summed total, so `total` is computed. `input_tokens` is the
   * uncached remainder only — cache reads (`cachedTokens`) and writes
   * (`cacheWriteTokens`, with the 1-hour share in `cacheWrite1hTokens`)
   * come on top of it — so the usage is marked
   * `inputIncludesCache: false`. Anthropic also reports
   * `output_tokens_details.thinking_tokens` as the reasoning subset of
   * its inclusive `output_tokens`; it is surfaced as `reasoningTokens`
   * when present, without changing the billing total. Server-side
   * compaction iterations are added in (see {@link compactionIterationUsage}).
   * `cost` is attached when the model is priced.
   */
  private extractUsage(raw: Anthropic.Usage, cacheTtl: ReturnType<typeof requestCacheTtl>): Usage {
    const compaction = compactionIterationUsage(raw);
    const input = (raw.input_tokens ?? 0) + compaction.input;
    const output = (raw.output_tokens ?? 0) + compaction.output;
    const thinkingTokens = raw.output_tokens_details?.thinking_tokens;
    const usage: Usage = {
      input,
      output,
      total: input + output,
      inputIncludesCache: false,
      ...(thinkingTokens !== null && thinkingTokens !== undefined
        ? { reasoningTokens: thinkingTokens }
        : {}),
    };

    applyServerToolUsage(usage, raw.server_tool_use);
    applyAnthropicCacheUsage(usage, raw, cacheTtl);
    addCacheCounts(usage, compaction);

    const cost = computeCost(usage, this.pricing);

    if (cost) {
      usage.cost = cost;
    }

    return usage;
  }

  /**
   * Wrap a thrown provider error into the typed `AIError` hierarchy and
   * emit the standard error log line before it propagates. Shared by
   * every catch site so the log shape stays identical.
   */
  private logAndWrap(thrown: unknown) {
    const wrapped = wrapAnthropicError(thrown);

    this.logger.error(LOG_MODULE, "error", wrapped.message, {
      code: wrapped.code,
      context: wrapped.context,
    });

    return wrapped;
  }
}

/**
 * Request fields `providerOptions.anthropic.body` may not set: they carry
 * the conversation, the model and the tool surface the agent registered,
 * so an override would silently replace the agent's input (or let the
 * model call tools the agent never registered). `stream` is chosen per
 * call by `complete()` / `stream()`.
 */
const RESERVED_BODY_FIELDS: ReadonlySet<string> = new Set([
  "model",
  "messages",
  "system",
  "tools",
  "mcp_servers",
  "stream",
]);

/** Body fields `messages.countTokens` accepts, copied from the full request body. */
const COUNT_TOKENS_FIELDS = [
  "model",
  "messages",
  "system",
  "tools",
  "tool_choice",
  "thinking",
  "output_config",
  "cache_control",
  "context_management",
  "mcp_servers",
] as const;

/** Beta flag for typed context editing (Anthropic docs, "Context editing", read 2026-10-17). */
const CONTEXT_MANAGEMENT_BETA = "context-management-2025-06-27";

/** Beta flag for threshold compaction (Anthropic docs, "Compaction at a token threshold"). */
const COMPACTION_BETA = "compact-2026-01-12";

/** Beta flag for `thinking.block_binding` (Anthropic docs, "Preserved thinking"). */
const THINKING_BINDING_BETA = "thinking-binding-controls-2026-08-01";

/** The API rejects a compaction trigger below 50,000 input tokens. */
const MIN_COMPACTION_TRIGGER = 50_000;

type ContextEdit = { type: string } & Record<string, unknown>;

/**
 * Translate the typed `contextManagement` / `serverCompaction` options into
 * `context_management.edits`. `clear_thinking_20251015` must come first
 * when strategies are combined (Anthropic docs, "Context editing").
 */
function buildContextEdits(
  anthropic: AnthropicCallOptions,
  neutral?: ModelCallOptions["contextEditing"],
): ContextEdit[] {
  const edits: ContextEdit[] = [];
  const { clearThinking } = anthropic.contextManagement ?? {};
  // The vendor-neutral hint fills in only what the typed Anthropic options
  // leave unset, so an explicit `contextManagement.clearToolUses` wins.
  const clearToolUses: true | AnthropicClearToolUses | undefined =
    anthropic.contextManagement?.clearToolUses ?? neutralClearToolUses(neutral);

  if (clearThinking) {
    edits.push(clearThinkingEdit(clearThinking === true ? {} : clearThinking));
  }

  if (clearToolUses) {
    edits.push(clearToolUsesEdit(clearToolUses === true ? {} : clearToolUses));
  }

  if (anthropic.serverCompaction) {
    const compaction = anthropic.serverCompaction === true ? {} : anthropic.serverCompaction;

    if (compaction.triggerTokens !== undefined) {
      assertCount(
        "serverCompaction.triggerTokens",
        compaction.triggerTokens,
        MIN_COMPACTION_TRIGGER,
      );
    }

    edits.push({
      type: "compact_20260112",
      ...(compaction.triggerTokens !== undefined
        ? { trigger: { type: "input_tokens", value: compaction.triggerTokens } }
        : {}),
      ...(compaction.instructions ? { instructions: compaction.instructions } : {}),
    });
  }

  return edits;
}

function neutralClearToolUses(
  neutral: ModelCallOptions["contextEditing"],
): AnthropicClearToolUses | undefined {
  const rule = neutral?.clearToolResults;

  if (!rule) return undefined;

  return {
    ...(rule.afterTokens !== undefined ? { trigger: { inputTokens: rule.afterTokens } } : {}),
    ...(rule.keep !== undefined ? { keep: rule.keep } : {}),
    ...(rule.exclude?.length ? { excludeTools: rule.exclude } : {}),
    ...(rule.clearAtLeast !== undefined ? { clearAtLeast: rule.clearAtLeast } : {}),
  };
}

function clearThinkingEdit(options: AnthropicClearThinking): ContextEdit {
  if (options.keep === undefined || options.keep === "all") {
    return { type: "clear_thinking_20251015", ...(options.keep ? { keep: "all" } : {}) };
  }

  assertCount("contextManagement.clearThinking.keep", options.keep, 1);

  return {
    type: "clear_thinking_20251015",
    keep: { type: "thinking_turns", value: options.keep },
  };
}

function clearToolUsesEdit(options: AnthropicClearToolUses): ContextEdit {
  const edit: ContextEdit = { type: "clear_tool_uses_20250919" };

  if (options.trigger) {
    const trigger =
      "inputTokens" in options.trigger
        ? { type: "input_tokens", value: options.trigger.inputTokens }
        : { type: "tool_uses", value: options.trigger.toolUses };

    assertCount("contextManagement.clearToolUses.trigger", trigger.value, 1);
    edit.trigger = trigger;
  }

  if (options.keep !== undefined) {
    assertCount("contextManagement.clearToolUses.keep", options.keep, 0);
    edit.keep = { type: "tool_uses", value: options.keep };
  }

  if (options.clearAtLeast !== undefined) {
    assertCount("contextManagement.clearToolUses.clearAtLeast", options.clearAtLeast, 1);
    edit.clear_at_least = { type: "input_tokens", value: options.clearAtLeast };
  }

  if (options.excludeTools !== undefined) {
    edit.exclude_tools = [...options.excludeTools];
  }

  if (options.clearToolInputs !== undefined) {
    edit.clear_tool_inputs = Array.isArray(options.clearToolInputs)
      ? [...options.clearToolInputs]
      : options.clearToolInputs;
  }

  return edit;
}

function assertCount(field: string, value: number, minimum: number): void {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new InvalidRequestError(
      `providerOptions.anthropic.${field} must be an integer of at least ${minimum}; got ${value}.`,
      { context: { field } },
    );
  }
}

type IterationTotals = { input: number; output: number; cacheRead: number; cacheWrite: number };

/**
 * Tokens of the `compaction` entries in a beta response's `usage.iterations`.
 * With server-side compaction the top-level `input_tokens` / `output_tokens`
 * cover only the non-compaction iterations; the billed total is the sum
 * over every iteration (Anthropic docs, "Compaction at a token threshold" →
 * "Understanding usage", read 2026-10-17). Zeros when there are none.
 */
function compactionIterationUsage(raw: unknown): IterationTotals {
  const totals: IterationTotals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const iterations = (raw as { iterations?: unknown } | null | undefined)?.iterations;

  if (!Array.isArray(iterations)) {
    return totals;
  }

  for (const entry of iterations as unknown[]) {
    const iteration = entry as Record<string, unknown> | null;

    if (iteration?.type !== "compaction") {
      continue;
    }

    totals.input += numberOrZero(iteration.input_tokens);
    totals.output += numberOrZero(iteration.output_tokens);
    totals.cacheRead += numberOrZero(iteration.cache_read_input_tokens);
    totals.cacheWrite += numberOrZero(iteration.cache_creation_input_tokens);
  }

  return totals;
}

function numberOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function addCacheCounts(usage: Usage, extra: IterationTotals): void {
  if (extra.cacheRead > 0) {
    usage.cachedTokens = (usage.cachedTokens ?? 0) + extra.cacheRead;
  }

  if (extra.cacheWrite > 0) {
    usage.cacheWriteTokens = (usage.cacheWriteTokens ?? 0) + extra.cacheWrite;
  }
}

/** Read `providerOptions.anthropic`, tolerating its absence or a wrong shape. */
function resolveAnthropicOptions(options: ModelCallOptions | undefined): AnthropicCallOptions {
  const raw = options?.providerOptions?.anthropic;

  return typeof raw === "object" && raw !== null ? (raw as AnthropicCallOptions) : {};
}

function windowCapability(window: number | undefined): { contextWindow?: number } {
  return window === undefined ? {} : { contextWindow: window };
}
