import type { Message, ModelCallOptions, ModelContract, PromptComposition } from "../contracts";
import { measure } from "../measure";
import { LOAD_SKILL_TOOL_NAME } from "../skills/load-skill-tool";
import { estimateInputTokens } from "../utils/estimate-input-tokens";

/** The fixed parts of a prompt, counted once per session. */
export type FixedPromptParts = Pick<PromptComposition, "tools" | "system" | "source">;

type CompositionModel = Pick<ModelContract, "name" | "provider" | "pricing" | "countTokens">;

/**
 * Count the tool definitions and the system prompt. Uses the model's own
 * counter through `measure`, and an estimate when it cannot count or the
 * count fails, so a diagnostic never fails a run.
 */
export async function countFixedPromptParts(
  model: CompositionModel,
  system: string | undefined,
  options: ModelCallOptions,
  charsPerToken: number | undefined,
): Promise<FixedPromptParts> {
  const { tools, signal: _signal, systemBlocks: _blocks, ...callOptions } = options;
  const estimate = charsPerToken === undefined ? undefined : { charsPerToken };

  try {
    const report = await measure({
      model,
      system,
      tools: tools ?? [],
      callOptions,
      estimate,
    });

    return {
      tools: report.parts.tools.tokens,
      system: report.parts.system.tokens,
      source: report.parts.tools.source,
    };
  } catch {
    return {
      tools: estimateInputTokens([], { tools: tools ?? [], ...estimate }),
      system: system ? estimateInputTokens([{ role: "system", content: system }], estimate) : 0,
      source: "estimate",
    };
  }
}

/** The skill bodies `loadSkill` returned that are still in the history. */
export function loadedSkills(
  messages: ReadonlyArray<Message>,
  charsPerToken: number,
): PromptComposition["skills"] {
  const names = new Map<string, string>();

  for (const message of messages) {
    for (const call of message.toolCalls ?? []) {
      const name = (call.input as { name?: unknown } | undefined)?.name;

      if (call.name === LOAD_SKILL_TOOL_NAME && typeof name === "string") {
        names.set(call.id, name);
      }
    }
  }

  const found: PromptComposition["skills"] = [];

  for (const message of messages) {
    const name = message.toolCallId ? names.get(message.toolCallId) : undefined;

    if (message.role !== "tool" || !name || typeof message.content !== "string") continue;

    try {
      const parsed = JSON.parse(message.content) as { body?: unknown };

      if (typeof parsed.body === "string") {
        found.push({ name, tokens: Math.ceil(parsed.body.length / charsPerToken) });
      }
    } catch {
      // An error result or a retired-body note: not a body in the history.
    }
  }

  return found;
}

/** One trip's composition: the session's fixed parts plus this trip's history. */
export function composePrompt(
  fixed: FixedPromptParts,
  messages: ReadonlyArray<Message>,
  charsPerToken: number | undefined,
): PromptComposition {
  const perToken = charsPerToken ?? 4;
  const skills = loadedSkills(messages, perToken);
  const skillTokens = skills.reduce((sum, skill) => sum + skill.tokens, 0);
  const history = Math.max(
    0,
    estimateInputTokens(
      messages.filter((message) => message.role !== "system"),
      { charsPerToken: perToken },
    ) - skillTokens,
  );

  return {
    ...fixed,
    history,
    skills,
    total: fixed.tools + fixed.system + history + skillTokens,
  };
}
