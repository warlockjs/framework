/** One skill body the model had loaded when a trip was sent. */
export type PromptCompositionSkill = {
  /** The skill's name, as passed to `loadSkill`. */
  name: string;
  /** Estimated tokens of the loaded body. */
  tokens: number;
};

/**
 * What one trip's input was made of, in tokens. Reported on
 * `LLMTrip.composition` when the agent sets `promptComposition`.
 *
 * `tools` and `system` are the fixed parts: counted once per session (with
 * the model's own counter when it has one) and repeated on every trip.
 * `history` and `skills` are estimates of that trip's messages. The four
 * parts add up to `total`, an estimate of the WHOLE prompt the trip sent,
 * so compare it with the provider's figure for the whole prompt within the
 * estimator's tolerance, never exactly: with `usage.input` where the
 * provider counts cache tokens inside it, and with
 * `usage.input + usage.cachedTokens + usage.cacheWriteTokens` where it does
 * not (`usage.inputIncludesCache === false`, as on Anthropic and Bedrock).
 */
export type PromptComposition = {
  /** Tool definitions, schema-mode applied. */
  tools: number;
  /** The system prompt, including any skills catalogue behind it. */
  system: number;
  /** The conversation so far, without the skill bodies counted in `skills`. */
  history: number;
  /** Each skill body loaded through `loadSkill` and still in the history. */
  skills: PromptCompositionSkill[];
  /** `tools + system + history + the sum of skills`. */
  total: number;
  /** `"native"` when the fixed parts came from the provider's counter. */
  source: "native" | "estimate";
};
