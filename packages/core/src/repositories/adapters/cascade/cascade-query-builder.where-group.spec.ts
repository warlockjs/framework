import { $agg, DataSource, PostgresDialect, PostgresQueryBuilder } from "@warlock.js/cascade";
import { describe, expect, it, vi } from "vitest";
import { CascadeAdapter } from "./cascade-adapter";
import { CascadeQueryBuilder } from "./cascade-query-builder";

/** A wrapper over the real PostgreSQL builder; `query` captures the SQL it sends. */
function setup(rows: Record<string, unknown>[] = []) {
  const query = vi.fn(async (_sql: string, _bindings?: unknown[]) => ({
    rows,
    rowCount: rows.length,
  }));
  const driver = {
    name: "postgres",
    dialect: new PostgresDialect(),
    query,
    modelDefaults: {},
    on: vi.fn(),
  };
  const dataSource = new DataSource({ name: "where-group", driver: driver as any });
  const inner = () => new PostgresQueryBuilder("partners", dataSource) as any;

  return {
    query,
    inner,
    builder: () => new CascadeQueryBuilder<any>(inner()),
    sql: () => String(query.mock.calls.at(-1)?.[0]).replaceAll('"partners".', ""),
  };
}

describe("CascadeQueryBuilder.where(callback)", () => {
  it("keeps an orWhere inside the group", async () => {
    const { builder, sql } = setup();

    await builder()
      .where("tenant", 1)
      .where((q) => {
        q.where("name", "b").orWhere("name", "c");
      })
      .get();

    expect(sql()).toContain('WHERE "tenant" = $1 AND ("name" = $2 OR "name" = $3)');
  });

  it("groups inside a group, and calls each callback once", async () => {
    const { builder, sql } = setup();
    const inner = vi.fn((q: any) => q.where("b", 2).orWhere("c", 3));
    const outer = vi.fn((q: any) => q.where("a", 1).where(inner));

    await builder().where(outer).get();

    expect(sql()).toContain('WHERE ("a" = $1 AND ("b" = $2 OR "c" = $3))');
    expect(outer).toHaveBeenCalledTimes(1);
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it("a callback that adds no condition changes nothing, nested ones included", async () => {
    const { builder, sql } = setup();

    await builder()
      .where("a", 1)
      .where(() => undefined)
      .where((q) => {
        q.where(() => undefined);
      })
      .get();

    expect(sql()).toMatch(/WHERE "a" = \$1$/);
  });

  it("applies what is not a condition to the query itself", async () => {
    const { builder, sql } = setup();

    await builder()
      .where((q) => {
        q.where("a", 1).orWhere("b", 2).orderBy("name", "desc").limit(3);
      })
      .get();

    expect(sql()).toContain('WHERE ("a" = $1 OR "b" = $2) ORDER BY "name" DESC LIMIT');
  });
});

describe("CascadeQueryBuilder.groupBy order", () => {
  it("repeats only an order on a grouped field or an alias after the grouping", async () => {
    const calls: string[] = [];
    const inner: any = {
      orderBy: (field: string) => (calls.push(`order ${field}`), inner),
      groupBy: () => (calls.push("group"), inner),
      get: async () => [],
    };

    await new CascadeQueryBuilder<any>(inner)
      .orderBy("status")
      .sortBy({ total: "desc", created_at: "desc" })
      .groupBy("status", { total: $agg.sum("score") });

    expect(calls).toEqual([
      "order status",
      "order total",
      "order created_at",
      "group",
      "order status",
      "order total",
    ]);
  });
});

describe("CascadeAdapter bulk filters", () => {
  const adapterOf = (state: ReturnType<typeof setup>) =>
    new CascadeAdapter<any>({ query: state.inner } as any);

  it("deleteMany(callback) reads only the matching rows", async () => {
    const state = setup();

    await adapterOf(state).deleteMany((q) => q.where("name", "a"));

    expect(state.sql()).toContain('WHERE ("name" = $1)');
    expect(state.query.mock.calls[0]?.[1]).toEqual(["a"]);
  });

  it("updateMany(callback) and count(callback) are filtered too", async () => {
    const state = setup();

    await adapterOf(state).updateMany((q) => q.where("name", "a"), { status: "x" });
    expect(state.sql()).toContain('("name" = $1)');

    await adapterOf(state).count((q) => q.where("name", "b"));
    expect(state.sql()).toContain('("name" = $1)');
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["string", "a"],
    ["number", 7],
    ["an array", []],
    ["a Map instance", new Map([["name", "a"]])],
  ])("refuses %s before any query runs", async (received, filter) => {
    const state = setup();
    const adapter = adapterOf(state);

    await expect(adapter.deleteMany(filter as any)).rejects.toThrow(
      `Invalid deleteMany filter: expected an object of column values or a callback that adds conditions. Received ${received}.`,
    );
    await expect(adapter.updateMany(filter as any, {})).rejects.toThrow(TypeError);
    expect(state.query).not.toHaveBeenCalled();
  });

  it("refuses a callback that adds no condition", async () => {
    const state = setup();

    await expect(adapterOf(state).deleteMany(() => undefined)).rejects.toThrow(
      "Invalid deleteMany filter: the callback added no condition",
    );
    await expect(adapterOf(state).updateMany((q) => q.limit(5), {})).rejects.toThrow(TypeError);
    expect(state.query).not.toHaveBeenCalled();
  });

  it("{} still matches every record", async () => {
    const state = setup();

    await adapterOf(state).deleteMany({});

    expect(state.sql()).not.toContain("WHERE");
  });
});
