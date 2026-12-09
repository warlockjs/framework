import { describe, expect, it } from "vitest";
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
