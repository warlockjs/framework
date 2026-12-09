import { describe, expect, it } from "vitest";
import { MockSDK } from "../mock/mock-sdk";
import { MockSkillsStore } from "../skills/store/mock-skills-store";
import { makeSkill } from "../skills/test-support/make-skill";
import { agent } from "./agent";

const DEVELOPER_PROMPT = "You are a release assistant.";

function setup(
  options: { placement?: "after" | "before"; detail?: "full" | "summary" | "names" } = {},
  skills = [makeSkill({ name: "deploy", description: "Ship a release. Covers rollback." })],
) {
  const model = MockSDK({ responses: [{ content: "ok" }] }).model({ name: "m" });
  const store = new MockSkillsStore(skills);

  const run = () =>
    agent({
      model,
      systemPrompt: DEVELOPER_PROMPT,
      skills: {
        name: "ops",
        sources: [{ type: "store", store }],
        ...(options.placement ? { catalogPlacement: options.placement } : {}),
        ...(options.detail ? { catalogDetail: options.detail } : {}),
      },
    }).execute("go");

  return { model, run };
}

function systemOf(model: ReturnType<typeof setup>["model"]) {
  const call = model.callHistory.at(-1)!;

  return { text: String(call.messages[0]?.content), blocks: call.options?.systemBlocks };
}

describe("skills catalog placement", () => {
  it("puts the catalog behind the developer prompt by default", async () => {
    const { model, run } = setup();

    await run();

    const { text, blocks } = systemOf(model);

    expect(text.startsWith(DEVELOPER_PROMPT)).toBe(true);
    expect(text.indexOf("Available skills")).toBeGreaterThan(DEVELOPER_PROMPT.length);
    expect(blocks).toHaveLength(2);
    expect(blocks?.[0]).toBe(DEVELOPER_PROMPT);
    expect(blocks?.join("\n\n")).toBe(text);
  });

  it("keeps the first block identical when a skill description changes", async () => {
    const first = setup({}, [makeSkill({ name: "deploy", description: "Ship a release." })]);
    const second = setup({}, [
      makeSkill({ name: "deploy", description: "Ship a release safely." }),
      makeSkill({ name: "audit", description: "Audit a release." }),
    ]);

    await first.run();
    await second.run();

    const a = systemOf(first.model);
    const b = systemOf(second.model);

    expect(a.blocks?.[0]).toBe(b.blocks?.[0]);
    expect(a.blocks?.[1]).not.toBe(b.blocks?.[1]);
    // The stable prefix of the full prompt is the same up to the catalog.
    expect(a.text.slice(0, DEVELOPER_PROMPT.length)).toBe(b.text.slice(0, DEVELOPER_PROMPT.length));
  });

  it("restores the old order with catalogPlacement: before", async () => {
    const { model, run } = setup({ placement: "before" });

    await run();

    const { text, blocks } = systemOf(model);

    expect(text.endsWith(DEVELOPER_PROMPT)).toBe(true);
    expect(text.startsWith("# Available skills")).toBe(true);
    expect(blocks).toBeUndefined();
  });

  it("uses the catalog as the system prompt when the agent has none", async () => {
    const model = MockSDK({ responses: [{ content: "ok" }] }).model({ name: "m" });

    await agent({
      model,
      skills: {
        name: "ops",
        sources: [{ type: "store", store: new MockSkillsStore([makeSkill({ name: "deploy" })]) }],
      },
    }).execute("go");

    const call = model.callHistory.at(-1)!;

    expect(String(call.messages[0]?.content)).toContain("Available skills");
    expect(call.options?.systemBlocks).toBeUndefined();
  });

  it("freezes the catalog for every trip of a run", async () => {
    const store = new MockSkillsStore([makeSkill({ name: "deploy" })]);
    const model = MockSDK({
      responses: [
        { content: "", toolCalls: [{ id: "s1", name: "loadSkill", input: { name: "deploy" } }] },
        { content: "ok" },
      ],
    }).model({ name: "m" });

    await agent({
      model,
      systemPrompt: DEVELOPER_PROMPT,
      skills: { name: "ops", sources: [{ type: "store", store }] },
    }).execute("go");

    const [first, second] = model.callHistory;

    expect(second?.messages[0]?.content).toBe(first?.messages[0]?.content);
    expect(second?.options?.systemBlocks).toEqual(first?.options?.systemBlocks);
  });

  it("renders the three detail levels", async () => {
    const summary = setup({ detail: "summary" });
    const full = setup({ detail: "full" });
    const names = setup({ detail: "names" });

    await Promise.all([summary.run(), full.run(), names.run()]);

    expect(systemOf(summary.model).text).toContain("Ship a release.");
    expect(systemOf(summary.model).text).not.toContain("rollback");
    expect(systemOf(full.model).text).toContain("Ship a release. Covers rollback.");
    expect(systemOf(names.model).text).toContain("- deploy (v1)");
    expect(systemOf(names.model).text).not.toContain("Ship a release");
  });
});
