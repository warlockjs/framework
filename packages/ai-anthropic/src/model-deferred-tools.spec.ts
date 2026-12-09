import type Anthropic from "@anthropic-ai/sdk";
import { ai } from "@warlock.js/ai";
import { describe, expect, it } from "vitest";
import { AnthropicModel } from "./model";
import type { AnthropicModelConfig } from "./config.type";

type CreateParams = Record<string, unknown> & { tools?: Array<Record<string, unknown>> };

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

const make = (name: string, defer?: boolean) =>
  ai.tool({ name, description: name, ...(defer ? { defer } : {}), execute: async () => name });

const run = (config: Partial<AnthropicModelConfig>, tools: ReturnType<typeof make>[]) => {
  const { model, calls } = makeModel(config);

  return model.complete([{ role: "user", content: "x" }], { tools }).then(() => calls[0]?.tools);
};

describe("AnthropicModel deferred tools", () => {
  it("declares native tool deferral", () => {
    expect(makeModel().model.capabilities?.deferredTools).toBe(true);
  });

  it("maps defer to defer_loading and adds the bm25 search tool", async () => {
    const tools = await run({}, [make("a"), make("b", true)]);

    expect(tools?.[0]).toEqual({
      type: "tool_search_tool_bm25_20251119",
      name: "tool_search_tool_bm25",
    });
    expect(tools?.[2]).toMatchObject({ name: "b", defer_loading: true });
    expect(tools?.[1]).not.toHaveProperty("defer_loading");
  });

  it("uses the regex search tool when configured and none when disabled", async () => {
    const regex = await run({ toolSearch: "regex" }, [make("b", true)]);
    const off = await run({ toolSearch: false }, [make("b", true)]);

    expect(regex?.[0]).toMatchObject({ name: "tool_search_tool_regex" });
    expect(off?.map((entry) => entry.name)).toEqual(["b"]);
  });

  it("adds no search tool when nothing is deferred", async () => {
    const tools = await run({}, [make("a")]);

    expect(tools?.map((entry) => entry.name)).toEqual(["a"]);
  });

  it("puts the cache marker on the last non-deferred tool and sorts deferred last", async () => {
    const tools = await run({ promptCaching: true }, [make("a"), make("b", true), make("c")]);
    const named = Object.fromEntries((tools ?? []).map((entry) => [entry.name, entry]));

    expect((tools ?? []).map((entry) => entry.name)).toEqual([
      "tool_search_tool_bm25",
      "a",
      "c",
      "b",
    ]);
    expect(named.c).toMatchObject({ cache_control: { type: "ephemeral" } });
    expect(named.a).not.toHaveProperty("cache_control");
    expect(named.b).not.toHaveProperty("cache_control");
  });

  it("places no tools marker when every tool is deferred", async () => {
    const tools = await run({ promptCaching: true }, [make("a", true), make("b", true)]);

    expect(tools?.some((entry) => "cache_control" in entry)).toBe(false);
  });
});
