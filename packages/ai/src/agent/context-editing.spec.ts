import type { StandardSchemaV1 } from "@standard-schema/spec";
import { describe, expect, it } from "vitest";
import type { Message } from "../contracts/conversation-message.type";
import { AgentExecutionError } from "../errors";
import { MockSDK } from "../mock/mock-sdk";
import { tool } from "../tool/tool";
import { approximateJsonTokens, MEDIA_PART_TOKENS } from "../utils/token-count";
import { agent } from "./agent";
import { MockSkillsStore } from "../skills/store/mock-skills-store";
import { makeSkill } from "../skills/test-support/make-skill";
import {
  clearOldToolResults,
  nativeContextEditingHint,
  retireUnusedSkillBodies,
  validateContextEditing,
  withExcludedTools,
} from "./context-editing";
import { DEFAULT_CLEARED_TOOL_RESULT } from "./context-editing.type";

const anyInput: StandardSchemaV1<Record<string, unknown>> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) => ({ value: (value ?? {}) as Record<string, unknown> }),
  },
};

function history(count: number): Message[] {
  const messages: Message[] = [{ role: "user", content: "go" }];

  for (let index = 0; index < count; index++) {
    messages.push(
      {
        role: "assistant",
        content: "",
        toolCalls: [{ id: `c${index}`, name: index % 2 ? "plan" : "read", input: {} }],
      },
      { role: "tool", toolCallId: `c${index}`, content: `result-${index}-${"x".repeat(200)}` },
    );
  }

  return messages;
}

describe("clearOldToolResults", () => {
  it("replaces an old image result with the placeholder", async () => {
    const messages = history(3);

    messages[2] = {
      role: "tool",
      toolCallId: "c0",
      content: [{ type: "image", source: { base64: "AAAA", mediaType: "image/png" } }],
    };

    await clearOldToolResults({ keep: 1 }, messages, {}, 1);

    expect(messages[2]?.content).toBe(DEFAULT_CLEARED_TOOL_RESULT);
  });

  it("keeps the newest results and replaces older ones in place", async () => {
    const messages = history(5);

    const record = await clearOldToolResults({ keep: 2 }, messages, {}, 3);
    const tools = messages.filter((message) => message.role === "tool");

    expect(record).toMatchObject({ tripIndex: 3, clearedResults: 3 });
    expect(tools.map((message) => message.content)).toEqual([
      DEFAULT_CLEARED_TOOL_RESULT,
      DEFAULT_CLEARED_TOOL_RESULT,
      DEFAULT_CLEARED_TOOL_RESULT,
      expect.stringContaining("result-3"),
      expect.stringContaining("result-4"),
    ]);
    // Every call still has its result, so pairing stays valid.
    expect(tools.map((message) => message.toolCallId)).toEqual(["c0", "c1", "c2", "c3", "c4"]);
  });

  it("skips a clear that would free fewer tokens than clearAtLeast", async () => {
    const small = history(3);
    const before = structuredClone(small);

    expect(
      await clearOldToolResults({ keep: 1, clearAtLeast: 10_000 }, small, {}, 0),
    ).toBeUndefined();
    expect(small).toEqual(before);

    const big = history(3);

    expect(await clearOldToolResults({ keep: 1, clearAtLeast: 50 }, big, {}, 0)).toMatchObject({
      clearedResults: 2,
    });
  });

  it("forwards clearAtLeast in the native hint and validates it", () => {
    expect(
      nativeContextEditingHint({ clearToolResults: { keep: 2, clearAtLeast: 5_000 } }),
    ).toEqual({ clearToolResults: { keep: 2, clearAtLeast: 5_000 } });
    expect(() => validateContextEditing({ clearToolResults: { clearAtLeast: 0 } })).toThrow(
      AgentExecutionError,
    );
  });

  it("skips excluded tools and a custom placeholder applies", async () => {
    const messages = history(4);

    await clearOldToolResults(
      { keep: 1, exclude: ["plan"], placeholder: "[gone]" },
      messages,
      {},
      0,
    );

    const tools = messages.filter((message) => message.role === "tool");

    expect(tools.map((message) => message.content)).toEqual([
      "[gone]",
      expect.stringContaining("result-1"),
      "[gone]",
      expect.stringContaining("result-3"),
    ]);
  });

  it("resolves a window-relative afterTokens against the context window", async () => {
    const trigger = { share: 0.5 };

    expect(
      await clearOldToolResults({ keep: 1, afterTokens: trigger }, history(5), {}, 0),
    ).toBeUndefined();
    expect(
      await clearOldToolResults({ keep: 1, afterTokens: trigger }, history(5), {}, 0, 1_000_000),
    ).toBeUndefined();
    expect(
      await clearOldToolResults({ keep: 1, afterTokens: trigger }, history(5), {}, 0, 400),
    ).toMatchObject({ clearedResults: 4 });
  });

  it("waits for afterTokens", async () => {
    const messages = history(5);

    expect(
      await clearOldToolResults({ keep: 1, afterTokens: 100_000 }, messages, {}, 0),
    ).toBeUndefined();
    expect(messages.some((message) => message.content === DEFAULT_CLEARED_TOOL_RESULT)).toBe(false);

    const record = await clearOldToolResults({ keep: 1, afterTokens: 50 }, messages, {}, 0);

    expect(record?.clearedResults).toBe(4);
  });

  it("uses a custom token counter", async () => {
    const messages = history(3);
    const never = await clearOldToolResults(
      { keep: 0, afterTokens: 10, countTokens: () => 5 },
      messages,
      {},
      0,
    );
    const always = await clearOldToolResults(
      { keep: 0, afterTokens: 10, countTokens: () => 50 },
      messages,
      {},
      0,
    );

    expect(never).toBeUndefined();
    expect(always?.clearedResults).toBe(3);
  });

  it("does nothing a second time", async () => {
    const messages = history(4);

    await clearOldToolResults({ keep: 1 }, messages, {}, 0);

    expect(await clearOldToolResults({ keep: 1 }, messages, {}, 1)).toBeUndefined();
  });
});

describe("agent contextEditing", () => {
  function lookup() {
    return tool<Record<string, unknown>, string>({
      name: "lookup",
      description: "Looks something up.",
      input: anyInput,
      execute: async () => "big-result-".repeat(40),
    });
  }

  function script() {
    return MockSDK({
      responses: [
        ...[1, 2, 3, 4].map((id) => ({
          content: "",
          toolCalls: [{ id: `t${id}`, name: "lookup", input: {} }],
        })),
        { content: "done" },
      ],
    });
  }

  it("clears old tool results client-side before later trips", async () => {
    const model = script().model({ name: "m" });

    const result = await agent({
      model,
      tools: [lookup()],
      contextEditing: { clearToolResults: { keep: 1 } },
    }).execute("go");

    expect(result.error).toBeUndefined();

    const lastCall = model.callHistory.at(-1)!;
    const sent = lastCall.messages.filter((message) => message.role === "tool");

    expect(sent).toHaveLength(4);
    expect(sent.slice(0, 3).every((m) => m.content === DEFAULT_CLEARED_TOOL_RESULT)).toBe(true);
    expect(sent[3]?.content).toContain("big-result-");
    expect(lastCall.options?.contextEditing).toBeUndefined();
  });

  it("passes the rule to a model with native support instead of editing", async () => {
    const model = MockSDK({
      capabilities: { nativeContextEditing: true },
      responses: [
        { content: "", toolCalls: [{ id: "t1", name: "lookup", input: {} }] },
        { content: "", toolCalls: [{ id: "t2", name: "lookup", input: {} }] },
        { content: "done" },
      ],
    }).model({ name: "m" });

    await agent({
      model,
      tools: [lookup()],
      contextEditing: { clearToolResults: { keep: 1, afterTokens: 500, exclude: ["plan"] } },
    }).execute("go");

    const lastCall = model.callHistory.at(-1)!;

    expect(lastCall.options?.contextEditing).toEqual({
      clearToolResults: { keep: 1, afterTokens: 500, exclude: ["plan"] },
    });
    expect(
      lastCall.messages
        .filter((m) => m.role === "tool")
        .every((m) => String(m.content).includes("big-result-")),
    ).toBe(true);
  });

  it("native: false edits on the client even when the model supports it", async () => {
    const model = MockSDK({
      capabilities: { nativeContextEditing: true },
      responses: [
        { content: "", toolCalls: [{ id: "t1", name: "lookup", input: {} }] },
        { content: "", toolCalls: [{ id: "t2", name: "lookup", input: {} }] },
        { content: "done" },
      ],
    }).model({ name: "m" });

    await agent({
      model,
      tools: [lookup()],
      contextEditing: { native: false, clearToolResults: { keep: 1 } },
    }).execute("go");

    const lastCall = model.callHistory.at(-1)!;

    expect(lastCall.options?.contextEditing).toBeUndefined();
    expect(lastCall.messages.find((m) => m.role === "tool")?.content).toBe(
      DEFAULT_CLEARED_TOOL_RESULT,
    );
  });

  it("rejects an invalid rule when the agent is created", () => {
    const model = MockSDK({ responses: [{ content: "x" }] }).model({ name: "m" });

    expect(() => agent({ model, contextEditing: { clearToolResults: { keep: -1 } } })).toThrow(
      AgentExecutionError,
    );
  });

  it("estimates an image part at a fixed size, not by its base64 length", async () => {
    const messages: Message[] = [
      { role: "user", content: "go" },
      {
        role: "tool",
        toolCallId: "c0",
        content: [
          { type: "image", source: { base64: "A".repeat(100_000), mediaType: "image/png" } },
        ],
      },
      { role: "tool", toolCallId: "c1", content: "latest" },
    ];

    const record = await clearOldToolResults({ keep: 1, clearAtLeast: 20_000 }, messages, {}, 0);

    expect(record).toBeUndefined();
    expect(approximateJsonTokens(messages)).toBeLessThan(1_100);
    expect(approximateJsonTokens(messages)).toBeGreaterThanOrEqual(MEDIA_PART_TOKENS);
  });
});

function skillHistory(): Message[] {
  const body = JSON.stringify({ body: "STEPS ".repeat(100), name: "deploy", version: 2 });

  return [
    { role: "user", content: "go" },
    {
      role: "assistant",
      content: "",
      toolCalls: [{ id: "s1", name: "loadSkill", input: { name: "deploy" } }],
    },
    { role: "tool", toolCallId: "s1", content: body },
    {
      role: "assistant",
      content: "working",
      blocks: [
        { provider: "anthropic", type: "thinking", data: { thinking: "x" } },
        { provider: "anthropic", type: "text", data: { text: "working" } },
      ],
    },
    { role: "assistant", content: "still working" },
  ];
}

describe("withExcludedTools", () => {
  it("merges with the caller's exclude list instead of replacing it", () => {
    const merged = withExcludedTools({ clearToolResults: { exclude: ["plan"] } }, ["loadSkill"]);

    expect(resolveRuleExclude(merged)).toEqual(["plan", "loadSkill"]);
  });

  it("turns a bare `true` rule into a rule with the exclusion", () => {
    expect(resolveRuleExclude(withExcludedTools({ clearToolResults: true }, ["loadSkill"]))).toEqual(
      ["loadSkill"],
    );
  });

  it("leaves a config without a clearing rule alone", () => {
    expect(withExcludedTools({}, ["loadSkill"])).toEqual({});
    expect(withExcludedTools(undefined, ["loadSkill"])).toBeUndefined();
  });

  it("reaches the native hint", () => {
    const merged = withExcludedTools({ clearToolResults: { keep: 2 } }, ["loadSkill"])!;

    expect(nativeContextEditingHint(merged)?.clearToolResults?.exclude).toEqual(["loadSkill"]);
  });
});

function resolveRuleExclude(config: ReturnType<typeof withExcludedTools>): string[] | undefined {
  const rule = config?.clearToolResults;

  return rule && rule !== true ? rule.exclude : undefined;
}

describe("retireUnusedSkillBodies", () => {
  const cold = { tripIndex: 1, skillToolName: "loadSkill", lastCallAt: 0, now: 600_000 };

  it("replaces an unused body with a reload note and drops later thinking blocks", () => {
    const messages = skillHistory();

    const record = retireUnusedSkillBodies({ afterTurns: 2 }, messages, cold);

    expect(record).toEqual({ tripIndex: 1, retired: ["deploy"], droppedThinkingBlocks: 1 });
    expect(messages[2]?.content).toBe(
      '[skill "deploy" (v2) unloaded after 2 unused turns; call loadSkill with {"name":"deploy"} to load it again]',
    );
    expect(messages[3]?.blocks).toEqual([
      { provider: "anthropic", type: "text", data: { text: "working" } },
    ]);
    // Pairing stays valid: the result is still there for its call.
    expect(messages[2]?.toolCallId).toBe("s1");
  });

  it("keeps a body the assistant referred to within the last turns", () => {
    const messages = skillHistory();

    messages[4] = { role: "assistant", content: "following the deploy steps" };

    expect(retireUnusedSkillBodies({ afterTurns: 2 }, messages, cold)).toBeUndefined();
    expect(String(messages[2]?.content)).toContain("STEPS");
  });

  it("waits for afterTurns turns", () => {
    expect(retireUnusedSkillBodies({ afterTurns: 3 }, skillHistory(), cold)).toBeUndefined();
  });

  it("does nothing while the prompt cache is warm", () => {
    const messages = skillHistory();
    const before = structuredClone(messages);

    expect(
      retireUnusedSkillBodies({ afterTurns: 2 }, messages, { ...cold, lastCallAt: 400_000 }),
    ).toBeUndefined();
    expect(messages).toEqual(before);
  });

  it("does nothing when the cache age is unknown, unless cacheTtlMs is 0", () => {
    const { lastCallAt: _unknown, ...unknownAge } = cold;

    expect(retireUnusedSkillBodies({ afterTurns: 2 }, skillHistory(), unknownAge)).toBeUndefined();
    expect(
      retireUnusedSkillBodies({ afterTurns: 2, cacheTtlMs: 0 }, skillHistory(), unknownAge),
    ).toBeDefined();
  });

  it("ignores a failed load and is idempotent", () => {
    const failed = skillHistory();

    failed[2] = { role: "tool", toolCallId: "s1", content: '{"error":"unknown skill: deploy"}' };

    expect(retireUnusedSkillBodies({ afterTurns: 2 }, failed, cold)).toBeUndefined();

    const messages = skillHistory();

    retireUnusedSkillBodies({ afterTurns: 2 }, messages, cold);

    expect(retireUnusedSkillBodies({ afterTurns: 2 }, messages, cold)).toBeUndefined();
  });
});

describe("agent skills and context editing", () => {
  const skillsStore = () =>
    new MockSkillsStore([makeSkill({ name: "deploy", body: "DEPLOY STEPS ".repeat(30) })]);

  function loadsThenLooksUp() {
    return [
      { content: "", toolCalls: [{ id: "s1", name: "loadSkill", input: { name: "deploy" } }] },
      ...[1, 2, 3].map((id) => ({
        content: "",
        toolCalls: [{ id: `t${id}`, name: "lookup", input: {} }],
      })),
      { content: "done" },
    ];
  }

  function lookup() {
    return tool<Record<string, unknown>, string>({
      name: "lookup",
      description: "Looks something up.",
      input: anyInput,
      execute: async () => "big-result-".repeat(40),
    });
  }

  it("keeps the loaded skill body when old tool results are cleared", async () => {
    const model = MockSDK({ responses: loadsThenLooksUp() }).model({ name: "m" });

    await agent({
      model,
      tools: [lookup()],
      skills: { name: "ops", sources: [{ type: "store", store: skillsStore() }] },
      contextEditing: { clearToolResults: { keep: 1 } },
    }).execute("go");

    const tools = model.callHistory.at(-1)!.messages.filter((m) => m.role === "tool");

    expect(String(tools[0]?.content)).toContain("DEPLOY STEPS");
    expect(tools[1]?.content).toBe(DEFAULT_CLEARED_TOOL_RESULT);
  });

  it("lets the skill body be cleared with protectFromClearing: false", async () => {
    const model = MockSDK({ responses: loadsThenLooksUp() }).model({ name: "m" });

    await agent({
      model,
      tools: [lookup()],
      skills: {
        name: "ops",
        sources: [{ type: "store", store: skillsStore() }],
        protectFromClearing: false,
      },
      contextEditing: { clearToolResults: { keep: 1 } },
    }).execute("go");

    const tools = model.callHistory.at(-1)!.messages.filter((m) => m.role === "tool");

    expect(tools[0]?.content).toBe(DEFAULT_CLEARED_TOOL_RESULT);
  });

  it("adds the skills tools to the native hint and keeps the caller's exclude", async () => {
    const model = MockSDK({
      capabilities: { nativeContextEditing: true },
      responses: [{ content: "done" }],
    }).model({ name: "m" });

    await agent({
      model,
      skills: { name: "ops", sources: [{ type: "store", store: skillsStore() }] },
      contextEditing: { clearToolResults: { keep: 1, exclude: ["plan"] } },
    }).execute("go");

    expect(model.callHistory.at(-1)!.options?.contextEditing?.clearToolResults?.exclude).toEqual([
      "plan",
      "loadSkill",
    ]);
  });

  it("adds saveSkill to the exclude list when a review gate is set", async () => {
    const model = MockSDK({
      capabilities: { nativeContextEditing: true },
      responses: [{ content: "done" }],
    }).model({ name: "m" });
    const store = skillsStore();

    await agent({
      model,
      skills: {
        name: "ops",
        sources: [{ type: "store", store }],
        review: { approve: async () => ({ approve: false }), store },
      },
      contextEditing: { clearToolResults: true },
    }).execute("go");

    expect(model.callHistory.at(-1)!.options?.contextEditing?.clearToolResults?.exclude).toEqual([
      "loadSkill",
      "saveSkill",
    ]);
  });

  it("retires an unused skill body once the cache is cold", async () => {
    const model = MockSDK({ responses: loadsThenLooksUp() }).model({ name: "m" });

    await agent({
      model,
      tools: [lookup()],
      skills: {
        name: "ops",
        sources: [{ type: "store", store: skillsStore() }],
        retention: { afterTurns: 2, cacheTtlMs: 0 },
      },
    }).execute("go");

    const tools = model.callHistory.at(-1)!.messages.filter((m) => m.role === "tool");

    expect(String(tools[0]?.content)).toContain('unloaded after 2 unused turns');
  });

  it("leaves the history alone while the cache is warm", async () => {
    const model = MockSDK({ responses: loadsThenLooksUp() }).model({ name: "m" });

    await agent({
      model,
      tools: [lookup()],
      skills: {
        name: "ops",
        sources: [{ type: "store", store: skillsStore() }],
        retention: { afterTurns: 2 },
      },
    }).execute("go");

    const tools = model.callHistory.at(-1)!.messages.filter((m) => m.role === "tool");

    expect(String(tools[0]?.content)).toContain("DEPLOY STEPS");
  });
});
