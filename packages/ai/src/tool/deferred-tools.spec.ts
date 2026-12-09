import { describe, expect, it } from "vitest";
import type { ToolCall } from "../contracts/result/tool-call.type";
import { agent } from "../agent/agent";
import { MockSDK } from "../mock/mock-sdk";
import { resolveDeferredTools } from "./deferred-tools";
import { tool } from "./tool";

function make(name: string, defer?: boolean) {
  return tool({
    name,
    description: `${name} tool`,
    ...(defer === undefined ? {} : { defer }),
    execute: async () => name,
  });
}

describe("resolveDeferredTools", () => {
  it("returns the same array and no catalogue when nothing is deferred", () => {
    const tools = [make("a"), make("b", false)];

    for (const native of [true, false]) {
      const resolved = resolveDeferredTools(tools, { native });

      expect(resolved.tools).toBe(tools);
      expect(resolved.catalogue).toBeUndefined();
    }
  });

  it("keeps every tool for a native adapter and sorts deferred ones last", () => {
    const [a, b, c, d] = [make("a"), make("b", true), make("c"), make("d", true)] as const;
    const resolved = resolveDeferredTools([a, b, c, d], { native: true });

    expect(resolved.tools).toEqual([a, c, b, d]);
    expect(resolved.catalogue).toBeUndefined();
  });

  it("withholds deferred tools and fronts them with the catalogue pair otherwise", () => {
    const a = make("a");
    const b = make("b", true);
    const resolved = resolveDeferredTools([b, a], { native: false });

    expect(resolved.catalogue).toBeDefined();
    expect(resolved.tools.map((entry) => entry.name)).toEqual(["a", "tool_search", "tool_call"]);
    expect(resolved.tools).not.toContain(b);
  });

  it("serves a withheld tool through the catalogue search", async () => {
    const resolved = resolveDeferredTools([make("a"), make("export_report", true)], {
      native: false,
    });
    const result = await resolved.catalogue?.search.invoke({ query: "export" });

    expect(result?.data?.tools.map((entry) => entry.name)).toEqual(["export_report"]);
  });
});

describe("agent with deferred tools", () => {
  const exportReport = () =>
    tool({
      name: "export_report",
      description: "Export the monthly report as a file.",
      defer: true,
      execute: async (input: unknown) => `exported:${JSON.stringify(input)}`,
    });

  it("withholds the definition and still dispatches a tool_call end to end", async () => {
    const model = MockSDK({
      responses: [
        { content: "", toolCalls: [{ id: "s1", name: "tool_search", input: { query: "export" } }] },
        {
          content: "",
          toolCalls: [
            { id: "c1", name: "tool_call", input: { name: "export_report", input: { month: 2 } } },
          ],
        },
        { content: "done" },
      ],
    }).model({ name: "m" });

    const result = await agent({
      model,
      tools: [
        tool({ name: "ping", description: "Ping.", execute: async () => "pong" }),
        exportReport(),
      ],
    }).execute("export it");

    const sent = (model.callHistory[0]?.options?.tools ?? []).map((entry) => entry.name);

    expect(sent).toEqual(["ping", "tool_search", "tool_call"]);

    const dispatched = result.report.children.filter(
      (child): child is ToolCall => child.type === "tool",
    );

    expect(dispatched.map((call) => call.name)).toEqual(["tool_search", "export_report"]);
    expect(dispatched.at(-1)?.output).toBe('exported:{"month":2}');
  });

  it("sends the deferred definition as it is to a model that defers natively", async () => {
    const model = MockSDK({
      capabilities: { deferredTools: true },
      responses: [{ content: "done" }],
    }).model({ name: "m" });

    await agent({
      model,
      tools: [
        tool({ name: "ping", description: "Ping.", execute: async () => "pong" }),
        exportReport(),
      ],
    }).execute("hi");

    const sent = (model.callHistory[0]?.options?.tools ?? []).map((entry) => entry.name);

    expect(sent).toEqual(["ping", "export_report"]);
  });
});
