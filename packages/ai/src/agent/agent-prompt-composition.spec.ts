import { describe, expect, it, vi } from "vitest";
import type { Message } from "../contracts/conversation-message.type";
import type { ModelCallOptions, ModelResponse } from "../contracts/model.contract";
import { MockModel } from "../mock/mock-model";
import { MockSkillsStore } from "../skills/store/mock-skills-store";
import { makeSkill } from "../skills/test-support/make-skill";
import { tool } from "../tool/tool";
import { estimateInputTokens } from "../utils/estimate-input-tokens";
import { agent } from "./agent";

/** Reports the input tokens an independent estimate gives for what it was sent. */
class MeteredModel extends MockModel {
  public override async complete(
    messages: Message[],
    options?: ModelCallOptions,
  ): Promise<ModelResponse> {
    const response = await super.complete(messages, options);
    const input = estimateInputTokens(messages, { tools: options?.tools });

    return {
      ...response,
      usage: { ...response.usage, input, total: input + response.usage.output },
    };
  }
}

const lookup = tool({
  name: "lookup",
  description: "Look a record up by id and return its fields.",
  execute: async () => ({ id: 1, fields: "x".repeat(300) }),
});

function setup(model: MockModel, extra: Record<string, unknown> = {}) {
  const store = new MockSkillsStore([
    makeSkill({ name: "deploy", description: "Ship a release.", body: "Step. ".repeat(200) }),
  ]);

  return agent({
    model,
    systemPrompt: "You are a release assistant. ".repeat(10),
    tools: [lookup],
    skills: { name: "ops", sources: [{ type: "store", store }] },
    ...extra,
  });
}

const script = [
  {
    content: "",
    toolCalls: [{ id: "s1", name: "loadSkill", input: { name: "deploy" } }],
  },
  { content: "", toolCalls: [{ id: "l1", name: "lookup", input: {} }] },
  { content: "done" },
];

describe("agent promptComposition", () => {
  it("reports nothing unless the option is set", async () => {
    const result = await setup(new MeteredModel("m", script)).execute("ship it");

    expect(result.report.trips.every((trip) => trip.composition === undefined)).toBe(true);
  });

  it("splits each trip into tools, system, history and loaded skills that sum to its input", async () => {
    const result = await setup(new MeteredModel("m", script), { promptComposition: true }).execute(
      "ship it",
    );

    expect(result.report.trips).toHaveLength(3);

    for (const trip of result.report.trips) {
      const composition = trip.composition!;
      const skillTokens = composition.skills.reduce((sum, skill) => sum + skill.tokens, 0);

      expect(composition.tools).toBeGreaterThan(0);
      expect(composition.system).toBeGreaterThan(0);
      expect(composition.total).toBe(
        composition.tools + composition.system + composition.history + skillTokens,
      );
      // The estimator's tolerance: framing allowances and per-part rounding.
      expect(Math.abs(composition.total - trip.usage.input)).toBeLessThanOrEqual(
        Math.max(12, trip.usage.input * 0.1),
      );
    }
  });

  it("names each loaded skill with its size once its body is in the history", async () => {
    const result = await setup(new MeteredModel("m", script), { promptComposition: true }).execute(
      "ship it",
    );
    const [first, second] = result.report.trips;

    expect(first?.composition?.skills).toEqual([]);
    expect(second?.composition?.skills).toEqual([
      { name: "deploy", tokens: Math.ceil("Step. ".repeat(200).length / 4) },
    ]);
    // The body is counted once, under skills, not again under history.
    expect(second!.composition!.history).toBeLessThan(second!.composition!.skills[0]!.tokens);
  });

  it("counts the fixed parts once and repeats them on every trip", async () => {
    const model = new MeteredModel("m", script);
    const countTokens = vi.fn(async (messages: Message[], options?: ModelCallOptions) =>
      estimateInputTokens(messages, { tools: options?.tools }),
    );

    Object.assign(model, { countTokens });

    const result = await setup(model, { promptComposition: true }).execute("ship it");
    const callsAfterRun = countTokens.mock.calls.length;
    const [first, second, third] = result.report.trips.map((trip) => trip.composition!);

    expect(callsAfterRun).toBeGreaterThan(0);
    expect(first?.source).toBe("native");
    expect([second?.tools, third?.tools]).toEqual([first?.tools, first?.tools]);
    expect([second?.system, third?.system]).toEqual([first?.system, first?.system]);
    // Three counts (messages, system, tools) for the whole run, not per trip.
    expect(callsAfterRun).toBeLessThanOrEqual(3);
  });

  it("falls back to estimates when the model's counter fails", async () => {
    const model = new MeteredModel("m", [{ content: "done" }]);

    Object.assign(model, {
      countTokens: async () => {
        throw new Error("offline");
      },
    });

    const result = await setup(model, { promptComposition: true }).execute("hi");

    expect(result.report.trips[0]?.composition?.source).toBe("estimate");
    expect(result.report.trips[0]?.composition?.tools).toBeGreaterThan(0);
  });
});
