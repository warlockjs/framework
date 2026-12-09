import type { AIError } from "../../errors/ai-error";
import type { FinishReason } from "../finish-reason.type";
import type { ModelToolCallRequest } from "../model-tool-call-request.type";
import type { ProviderContentBlock } from "../provider-content-block.type";
import type { PromptComposition } from "./prompt-composition.type";
import type { PromptFingerprint } from "./prompt-fingerprint.type";
import type { ToolCall } from "./tool-call.type";
import type { Usage } from "./usage.type";

/**
 * A single LLM round-trip within an agent execution.
 * An agent may make multiple trips when tools are called.
 *
 * @example
 * const trip: LLMTrip = {
 *   index: 0,
 *   input: "Search for the latest AI news",
 *   output: "I'll search for that...",
 *   finishReason: "tool_calls",
 *   duration: 850,
 *   usage: { input: 120, output: 45, total: 165 },
 *   toolCalls: [{ tripIndex: 0, name: "searchWeb", input: {...}, duration: 300 }],
 * };
 */
export type LLMTrip = {
  /** Request fingerprint for this trip; present with `diagnostics.cacheFingerprint`. */
  promptFingerprint?: PromptFingerprint;
  /** What this trip's input was made of; present with `promptComposition`. */
  composition?: PromptComposition;
  /** Raw grounding / hosted output supplied by the adapter. */
  providerMetadata?: Record<string, unknown>;
  /** 0-indexed position of this trip in the execution sequence */
  index: number;
  /** The prompt/input sent to the LLM for this trip */
  input: string;
  /** The raw text output from the LLM */
  output: string;
  /** Why the LLM stopped generating */
  finishReason: FinishReason;
  /** ISO-8601 timestamp when this trip's model call started */
  startedAt: string;
  /** ISO-8601 timestamp when this trip finished (post tool dispatch) */
  endedAt: string;
  /** Duration of this trip in milliseconds */
  duration: number;
  /** Token usage for this trip */
  usage: Usage;
  /** Tool calls made during this trip, if any */
  toolCalls?: ToolCall[];
  /**
   * The provider's raw content blocks for this trip's response (thinking,
   * compaction, …), when the adapter returned them. Persist the final
   * trip's blocks with your transcript to replay the turn verbatim.
   */
  blocks?: ProviderContentBlock[];
  /**
   * Tool calls the model was still writing when this trip's output was cut
   * off (`finishReason: "length"`). Their input may be incomplete, so the
   * agent never executes them. Absent when nothing was cut off mid-call.
   */
  truncatedToolCalls?: ModelToolCallRequest[];
  /** Typed AI error that occurred during this trip, if any */
  error?: AIError;
};
