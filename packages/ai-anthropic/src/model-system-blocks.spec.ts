import type Anthropic from "@anthropic-ai/sdk";
import { ai, MockSkillsStore } from "@warlock.js/ai";
import { describe, expect, it } from "vitest";
import type { AnthropicModelConfig } from "./config.type";
import { AnthropicModel } from "./model";

type CreateParams = Record<string, unknown> & {
  system?: string | Array<Record<string, unknown>>;
};

function makeModel(config: Partial<AnthropicModelConfig> = {}) {
  const calls: CreateParams[] = [];
  const create = async (params: CreateParams) => {
    calls.push(params);

    return {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-sonnet-4-6",
      content: [{ type: "text", text: "ok", citations: null }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    };
  };
  const model = new AnthropicModel(
    { messages: { create } } as unknown as Anthropic,
    {
      name: "claude-sonnet-4-6",
      ...config,
    } as AnthropicModelConfig,
  );

  return { model, calls };
}

const BLOCKS = ["You are a release assistant.", "Available skills: deploy"];
const SYSTEM = BLOCKS.join("\n\n");

async function sendSystem(
  config: Partial<AnthropicModelConfig>,
  options: { systemBlocks?: string[]; breakpoints?: number; system?: string; ttl?: "5m" | "1h" },
) {
  const { model, calls } = makeModel(config);

  await model.complete(
    [
      { role: "system", content: options.system ?? SYSTEM },
      { role: "user", content: "go" },
    ],
    {
      ...(options.systemBlocks ? { systemBlocks: options.systemBlocks } : {}),
      cacheControl: {
        breakpoints: options.breakpoints ?? 1,
        ...(options.ttl ? { ttl: options.ttl } : {}),
      },
    },
  );

  return calls[0]!;
}

describe("AnthropicModel system blocks", () => {
  it("emits one text block per entry and marks only the first", async () => {
    const params = await sendSystem({}, { systemBlocks: BLOCKS });

    expect(params.system).toEqual([
      { type: "text", text: BLOCKS[0], cache_control: { type: "ephemeral" } },
      { type: "text", text: BLOCKS[1] },
    ]);
  });

  it("applies the call ttl to the marker on the first block", async () => {
    const params = await sendSystem({}, { systemBlocks: BLOCKS, ttl: "1h" });
    const system = params.system as Array<Record<string, unknown>>;

    expect(system[0]?.cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    expect(system[1]).not.toHaveProperty("cache_control");
  });

  it("keeps the request at three markers: tools, system and automatic", async () => {
    const { model, calls } = makeModel({ promptCaching: true });

    await model.complete(
      [
        { role: "system", content: SYSTEM },
        { role: "user", content: "go" },
      ],
      {
        systemBlocks: BLOCKS,
        cacheControl: { breakpoints: 1 },
        tools: [ai.tool({ name: "a", description: "a", execute: async () => "a" })],
      },
    );

    const params = calls[0] as CreateParams & { tools?: Array<Record<string, unknown>> };
    const markers =
      (params.system as Array<Record<string, unknown>>).filter((b) => b.cache_control).length +
      (params.tools ?? []).filter((t) => t.cache_control).length +
      (params.cache_control ? 1 : 0);

    expect(markers).toBe(3);
  });

  it("falls back to the single marked block when the join differs from the system text", async () => {
    const params = await sendSystem({}, { systemBlocks: BLOCKS, system: "A rewritten prompt." });

    expect(params.system).toEqual([
      { type: "text", text: "A rewritten prompt.", cache_control: { type: "ephemeral" } },
    ]);
  });

  it("falls back to the single marked block when no blocks are passed", async () => {
    const params = await sendSystem({}, {});

    expect(params.system).toEqual([
      { type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } },
    ]);
  });

  it("sends the plain string, unsplit, without a cache breakpoint", async () => {
    const params = await sendSystem({}, { systemBlocks: BLOCKS, breakpoints: 0 });

    expect(params.system).toBe(SYSTEM);
  });

  it("sends the plain string when the model does not cache prompts", async () => {
    const { model, calls } = makeModel();

    Object.assign(model.capabilities ?? {}, { promptCaching: false });

    await model.complete(
      [
        { role: "system", content: SYSTEM },
        { role: "user", content: "go" },
      ],
      { systemBlocks: BLOCKS, cacheControl: { breakpoints: 1 } },
    );

    expect(calls[0]?.system).toBe(SYSTEM);
  });
});

describe("agent skills catalog over the Anthropic adapter", () => {
  const record = (description: string) => ({
    name: "deploy",
    description,
    version: 1,
    body: "Step one.",
    type: "authored" as const,
  });

  const systemOf = async (description: string) => {
    const { model, calls } = makeModel({ promptCaching: true });

    await ai
      .agent({
        model,
        systemPrompt: "You are a release assistant.",
        skills: {
          name: "ops",
          sources: [{ type: "store", store: new MockSkillsStore([record(description)]) }],
        },
        modelOptions: { cacheControl: { breakpoints: 1 } },
      })
      .execute("go");

    return calls[0]!.system as Array<Record<string, unknown>>;
  };

  it("sends two text blocks with the marker on the developer prompt only", async () => {
    const system = await systemOf("Ship a release.");

    expect(system).toHaveLength(2);
    expect(system[0]).toEqual({
      type: "text",
      text: "You are a release assistant.",
      cache_control: { type: "ephemeral" },
    });
    expect(String(system[1]?.text)).toContain("Available skills");
    expect(system[1]).not.toHaveProperty("cache_control");
  });

  it("keeps the cached first block byte-for-byte when the catalog changes", async () => {
    const [before, after] = await Promise.all([
      systemOf("Ship a release."),
      systemOf("Ship a release safely, with rollback."),
    ]);

    expect(after[0]).toEqual(before[0]);
    expect(after[1]?.text).not.toBe(before[1]?.text);
  });
});
