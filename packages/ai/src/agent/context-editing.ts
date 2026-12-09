import type { Message } from "../contracts/conversation-message.type";
import type { ModelCallOptions } from "../contracts/model.contract";
import { AgentExecutionError } from "../errors";
import { extractJsonSchema } from "../utils/json-schema";
import { approximateJsonTokens, approximateTokenCount } from "../utils/token-count";
import type { SkillRetentionConfig } from "../skills/contracts/skills-config.type";
import { assertTokenTrigger, isTokenTriggerReached, resolveTokenTrigger } from "./token-trigger";
import {
  DEFAULT_CLEARED_TOOL_RESULT,
  type AgentContextEditingConfig,
  type ClearToolResultsConfig,
  type ContextEditRecord,
  type SkillRetentionRecord,
} from "./context-editing.type";

const DEFAULT_KEEP = 3;
const DEFAULT_SKILL_CACHE_TTL_MS = 300_000;

export function validateContextEditing(config: AgentContextEditingConfig | undefined): void {
  if (config === undefined) return;

  const rule = resolveRule(config);

  if (rule?.afterTokens !== undefined) {
    assertTokenTrigger(rule.afterTokens, "contextEditing.clearToolResults.afterTokens");
  }

  const bad =
    !config ||
    typeof config !== "object" ||
    (rule !== undefined &&
      ((rule.keep !== undefined && (!Number.isSafeInteger(rule.keep) || rule.keep < 0)) ||
        (rule.exclude !== undefined && !Array.isArray(rule.exclude)) ||
        (rule.clearAtLeast !== undefined &&
          (!Number.isSafeInteger(rule.clearAtLeast) || rule.clearAtLeast < 1)) ||
        (rule.countTokens !== undefined && typeof rule.countTokens !== "function")));

  if (bad) {
    throw new AgentExecutionError(
      "contextEditing.clearToolResults requires afterTokens > 0, keep >= 0, an exclude array, clearAtLeast >= 1 and an optional countTokens callback.",
      { context: { authoring: true } },
    );
  }
}

/** The normalized clear-tool-results rule, or `undefined` when none is configured. */
export function resolveRule(
  config: AgentContextEditingConfig | undefined,
): ClearToolResultsConfig | undefined {
  const rule = config?.clearToolResults;

  if (!rule) return undefined;

  return rule === true ? {} : rule;
}

/**
 * The config with `names` added to the clear-tool-results `exclude` list,
 * merged with the caller's own entries. A config with no clearing rule is
 * returned as is. Feeds both the client-side edit and the native hint.
 */
export function withExcludedTools(
  config: AgentContextEditingConfig | undefined,
  names: string[],
): AgentContextEditingConfig | undefined {
  const rule = resolveRule(config);

  if (!config || !rule || names.length === 0) return config;

  return {
    ...config,
    clearToolResults: { ...rule, exclude: [...new Set([...(rule.exclude ?? []), ...names])] },
  };
}

/**
 * The provider-neutral hint for `ModelCallOptions.contextEditing`, sent to
 * models that edit context natively.
 */
export function nativeContextEditingHint(
  config: AgentContextEditingConfig,
  contextWindow?: number,
): NonNullable<ModelCallOptions["contextEditing"]> | undefined {
  const rule = resolveRule(config);

  if (!rule) return undefined;

  const afterTokens =
    rule.afterTokens === undefined
      ? undefined
      : resolveTokenTrigger(rule.afterTokens, contextWindow);

  // An unresolvable window-relative trigger must not turn into "clear always".
  if (rule.afterTokens !== undefined && afterTokens === undefined) return undefined;

  return {
    clearToolResults: {
      ...(afterTokens !== undefined ? { afterTokens } : {}),
      keep: rule.keep ?? DEFAULT_KEEP,
      ...(rule.exclude?.length ? { exclude: [...rule.exclude] } : {}),
      ...(rule.clearAtLeast !== undefined ? { clearAtLeast: rule.clearAtLeast } : {}),
    },
  };
}

function estimate(messages: Message[], options: ModelCallOptions): number {
  return approximateJsonTokens({
    messages,
    tools: options.tools?.map((tool) => ({
      name: tool.name,
      description: tool.description,
      schema: tool.input ? extractJsonSchema(tool.input) : undefined,
    })),
  });
}

/**
 * Replace the content of old tool results in place. Returns a record when
 * something was cleared. Tool-call/result pairing is untouched: only the
 * `content` of a `tool` message changes, so every provider still sees a
 * result for each call.
 */
export async function clearOldToolResults(
  rule: ClearToolResultsConfig,
  messages: Message[],
  options: ModelCallOptions,
  tripIndex: number,
  contextWindow?: number,
): Promise<ContextEditRecord | undefined> {
  const keep = rule.keep ?? DEFAULT_KEEP;
  const placeholder = rule.placeholder ?? DEFAULT_CLEARED_TOOL_RESULT;
  const exclude = new Set(rule.exclude ?? []);

  const toolNames = new Map<string, string>();

  for (const message of messages) {
    for (const call of message.toolCalls ?? []) toolNames.set(call.id, call.name);
  }

  const resultIndexes: number[] = [];

  messages.forEach((message, index) => {
    if (message.role === "tool") resultIndexes.push(index);
  });

  const candidates = resultIndexes
    .slice(0, Math.max(0, resultIndexes.length - keep))
    .filter((index) => {
      const message = messages[index]!;
      const name = message.toolCallId ? toolNames.get(message.toolCallId) : undefined;

      return message.content !== placeholder && !(name && exclude.has(name));
    });

  if (candidates.length === 0) return undefined;

  // A window-relative trigger with no known window never fires.
  if (
    rule.afterTokens !== undefined &&
    resolveTokenTrigger(rule.afterTokens, contextWindow) === undefined
  )
    return undefined;

  const tokens = rule.countTokens
    ? await rule.countTokens(structuredClone(messages), options)
    : estimate(messages, options);

  if (!Number.isFinite(tokens) || tokens < 0) {
    throw new Error("contextEditing countTokens must return a finite non-negative number.");
  }

  if (
    rule.afterTokens !== undefined &&
    !isTokenTriggerReached(rule.afterTokens, tokens, contextWindow, options.maxTokens)
  )
    return undefined;

  if (rule.clearAtLeast !== undefined) {
    const placeholderTokens = approximateTokenCount(placeholder);
    const freed = candidates.reduce((sum, index) => {
      const { content } = messages[index]!;
      const tokens =
        typeof content === "string"
          ? approximateTokenCount(content)
          : approximateJsonTokens(content);

      return sum + Math.max(0, tokens - placeholderTokens);
    }, 0);

    if (freed < rule.clearAtLeast) return undefined;
  }

  for (const index of candidates) {
    messages[index] = { ...messages[index]!, content: placeholder };
  }

  const tokensAfter = rule.countTokens
    ? await rule.countTokens(structuredClone(messages), options)
    : estimate(messages, options);

  return {
    tripIndex,
    clearedResults: candidates.length,
    inputTokens: tokens,
    tokensAfter: Number.isFinite(tokensAfter) && tokensAfter >= 0 ? tokensAfter : tokens,
  };
}

/** Assistant turns after `index` (each model trip is one assistant message). */
function assistantTurnsAfter(messages: Message[], index: number): Message[] {
  return messages.slice(index + 1).filter((message) => message.role === "assistant");
}

/** The text an assistant turn can refer to a skill in: its content and tool-call inputs. */
function assistantText(message: Message, skillToolName: string): string {
  const content =
    typeof message.content === "string" ? message.content : JSON.stringify(message.content);
  const calls = (message.toolCalls ?? [])
    .filter((call) => call.name !== skillToolName)
    .map((call) => JSON.stringify(call.input ?? null));

  return [content, ...calls].join("\n");
}

/** The reload note that replaces a retired skill body. */
export function skillRetiredNote(
  name: string,
  version: number | undefined,
  afterTurns: number,
  skillToolName: string,
): string {
  const label = version === undefined ? `"${name}"` : `"${name}" (v${version})`;

  return `[skill ${label} unloaded after ${afterTurns} unused turns; call ${skillToolName} with {"name":"${name}"} to load it again]`;
}

/**
 * Replace the bodies of loaded skills the assistant has not referred to
 * for `afterTurns` turns with a one-line reload note, and drop the thinking
 * blocks of the assistant turns after the first edit (a provider that signs
 * reasoning against the earlier history rejects them once it changes).
 *
 * Does nothing while the prompt cache is warm: rewriting the history makes
 * the provider write the cache again for everything after the edit, which
 * only pays off once the cache has expired. `lastCallAt` is the epoch ms of
 * the previous model call; without it the cache state is unknown and
 * nothing is edited (unless `cacheTtlMs` is `0`).
 */
export function retireUnusedSkillBodies(
  rule: SkillRetentionConfig,
  messages: Message[],
  options: { tripIndex: number; skillToolName: string; lastCallAt?: number; now?: number },
): SkillRetentionRecord | undefined {
  const ttl = rule.cacheTtlMs ?? DEFAULT_SKILL_CACHE_TTL_MS;

  if (ttl > 0) {
    if (options.lastCallAt === undefined) return undefined;
    if ((options.now ?? Date.now()) - options.lastCallAt < ttl) return undefined;
  }

  const loads = new Map<string, string>();

  for (const message of messages) {
    for (const call of message.toolCalls ?? []) {
      if (call.name !== options.skillToolName) continue;

      const name = (call.input as { name?: unknown } | undefined)?.name;

      if (typeof name === "string") loads.set(call.id, name);
    }
  }

  type Load = { index: number; name: string; version?: number };

  const found: Load[] = [];

  messages.forEach((message, index) => {
    const name = message.toolCallId ? loads.get(message.toolCallId) : undefined;

    if (message.role !== "tool" || !name || typeof message.content !== "string") return;

    try {
      const parsed = JSON.parse(message.content) as { body?: unknown; version?: unknown };

      if (typeof parsed.body !== "string") return;

      found.push({
        index,
        name,
        ...(typeof parsed.version === "number" ? { version: parsed.version } : {}),
      });
    } catch {
      // Not a skill body (an error result or a stub): leave it alone.
    }
  });

  const retire = found.filter((load, position) => {
    // A later load of the same skill supersedes this one.
    if (found.slice(position + 1).some((later) => later.name === load.name)) return true;

    const turns = assistantTurnsAfter(messages, load.index);

    if (turns.length < rule.afterTurns) return false;

    return !turns
      .slice(-rule.afterTurns)
      .some((turn) => assistantText(turn, options.skillToolName).includes(load.name));
  });

  if (retire.length === 0) return undefined;

  for (const load of retire) {
    messages[load.index] = {
      ...messages[load.index]!,
      content: skillRetiredNote(load.name, load.version, rule.afterTurns, options.skillToolName),
    };
  }

  const firstEdit = Math.min(...retire.map((load) => load.index));
  let droppedThinkingBlocks = 0;

  for (let index = firstEdit + 1; index < messages.length; index++) {
    const message = messages[index]!;

    if (message.role !== "assistant" || !message.blocks) continue;

    const kept = message.blocks.filter(
      (block) => block.type !== "thinking" && block.type !== "redacted_thinking",
    );

    if (kept.length === message.blocks.length) continue;

    droppedThinkingBlocks += message.blocks.length - kept.length;

    const { blocks: _blocks, ...rest } = message;

    messages[index] = kept.length > 0 ? { ...rest, blocks: kept } : rest;
  }

  return {
    tripIndex: options.tripIndex,
    retired: [...new Set(retire.map((load) => load.name))],
    droppedThinkingBlocks,
  };
}
