import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataSource } from "../../../../src/data-source/data-source";
import { dataSourceRegistry } from "../../../../src/data-source/data-source-registry";
import { MongoQueryBuilder } from "../../../../src/drivers/mongodb/mongodb-query-builder";
import { createMockDriver } from "../../../helpers/mock-driver";

describe("MongoQueryBuilder — filter building (K1 B6, B10, B11)", () => {
  let dataSource: DataSource;

  beforeEach(() => {
    const driver = createMockDriver("mongodb") as unknown as {
      database: { collection: (name: string) => unknown };
    };

    driver.database = { collection: (name: string) => ({ collectionName: name }) };

    dataSource = new DataSource({ name: "test", driver: driver as never, isDefault: true });
    dataSourceRegistry.register(dataSource);
  });

  afterEach(() => {
    dataSourceRegistry.clear();
    vi.clearAllMocks();
  });

  const builder = () => new MongoQueryBuilder("users", dataSource);
  const filterOf = (q: MongoQueryBuilder) => (q as any).buildFilter();

  describe("B6: scopes apply with zero user conditions", () => {
    it("keeps the global scope in the filter of an unfiltered query", () => {
      const q = builder();
      (q as any).pendingGlobalScopes = new Map([
        [
          "tenant",
          { callback: (b: MongoQueryBuilder) => b.where("tenantId", 7), timing: "before" },
        ],
      ]);

      expect(filterOf(q)).toEqual({ tenantId: 7 });
    });
  });

  describe("OR groups joined by AND", () => {
    const group = (a: string, b: string) => (q: any) => q.where(a, 1).orWhere(b, 1);

    it("keeps two groups apart instead of merging them into one $or", () => {
      expect(filterOf(builder().where(group("a", "b")).where(group("c", "d")))).toEqual({
        $or: [{ a: 1 }, { b: 1 }],
        $and: [{ $or: [{ c: 1 }, { d: 1 }] }],
      });
    });

    it("keeps a scope's OR group apart from the query's own", () => {
      const q = builder().where(group("c", "d"));
      (q as any).pendingGlobalScopes = new Map([
        ["visible", { callback: (b: any) => b.where(group("a", "b")), timing: "before" }],
      ]);

      expect(filterOf(q)).toEqual({
        $or: [{ a: 1 }, { b: 1 }],
        $and: [{ $or: [{ c: 1 }, { d: 1 }] }],
      });
    });

    it("AND binds tighter than OR inside a callback", () => {
      expect(
        filterOf(builder().where((q: any) => q.where("a", 1).where("b", 1).orWhere("c", 1))),
      ).toEqual({ $or: [{ a: 1, b: 1 }, { c: 1 }] });
      expect(
        filterOf(builder().where((q: any) => q.where("a", 1).orWhere("b", 1).where("c", 1))),
      ).toEqual({ $or: [{ a: 1 }, { b: 1, c: 1 }] });
    });

    it("AND binds tighter than OR on the query itself", () => {
      const b1 = (q: any) => q.where("b", 1);

      expect(filterOf(builder().where("a", 1).where(b1).orWhere("c", 1))).toEqual({
        $or: [{ a: 1, b: 1 }, { c: 1 }],
      });
      expect(filterOf(builder().where("a", 1).where(group("b", "d")).orWhere("c", 1))).toEqual({
        $or: [{ a: 1, $or: [{ b: 1 }, { d: 1 }] }, { c: 1 }],
      });
      expect(filterOf(builder().where("a", 1).orWhere("b", 1).where("c", 1))).toEqual({
        $or: [{ a: 1 }, { b: 1, c: 1 }],
      });
    });

    it("does not change a $and array the caller passed", () => {
      const own = { $and: [{ a: 1 }] };

      filterOf(
        builder()
          .whereRaw(own)
          .whereRaw({ $and: [{ b: 1 }] }),
      );

      expect(own).toEqual({ $and: [{ a: 1 }] });
    });

    it("an orWhere on a scoped query keeps the conditions before it together", () => {
      const q = builder().where("a", 1).where("b", 1).orWhere("c", 1);
      (q as any).pendingGlobalScopes = new Map([
        ["tenant", { callback: (b: any) => b.where("tenantId", 7), timing: "before" }],
      ]);

      expect(filterOf(q)).toEqual({ tenantId: 7, $or: [{ a: 1, b: 1 }, { c: 1 }] });
    });

    it("keeps the plain conditions and a single group as they were", () => {
      expect(filterOf(builder().where("tenant", 7).where(group("a", "b")))).toEqual({
        tenant: 7,
        $or: [{ a: 1 }, { b: 1 }],
      });
      expect(
        filterOf(builder().where("tenant", 7).where(group("a", "b")).where(group("c", "d"))),
      ).toEqual({
        tenant: 7,
        $or: [{ a: 1 }, { b: 1 }],
        $and: [{ $or: [{ c: 1 }, { d: 1 }] }],
      });
    });
  });

  it("groupBy([], aggregates) groups the whole set", () => {
    const q = builder().groupBy([], { total: { $sum: "$score" } } as any);

    expect(q.parse().pipeline).toEqual([
      { $group: { _id: null, total: { $sum: "$score" } } },
      { $project: { total: 1, _id: 0 } },
    ]);
  });

  describe("B10: typed where operators", () => {
    it.each([
      ["in", ["a", "b"], { role: { $in: ["a", "b"] } }],
      ["notIn", ["a"], { role: { $nin: ["a"] } }],
      ["between", [1, 5], { role: { $gte: 1, $lte: 5 } }],
      ["notBetween", [1, 5], { role: { $not: { $gte: 1, $lte: 5 } } }],
      ["<>", "banned", { role: { $ne: "banned" } }],
    ])("where(role, %s)", (op, value, expected) => {
      expect(filterOf(builder().where("role", op as any, value))).toEqual(expected);
    });

    it("compiles like / notLike", () => {
      const like = filterOf(builder().where("name", "like", "%x%")) as any;
      const notLike = filterOf(builder().where("name", "notLike", "%x%")) as any;

      expect(like.name.$regex).toBeDefined();
      expect(notLike.name.$not.$regex).toBe(like.name.$regex);
    });

    it("throws on an unknown operator instead of falling back to equality", () => {
      expect(() => filterOf(builder().where("a", "~~", 1))).toThrow(/Unsupported where operator/);
    });
  });

  describe("B11: colliding conditions are ANDed, not overwritten", () => {
    it("keeps both $expr conditions (whereMonth + whereYear)", () => {
      const filter = filterOf(builder().whereMonth("createdAt", 5).whereYear("createdAt", 2024));

      expect(filter.$expr).toBeDefined();
      expect(filter.$and).toHaveLength(1);
      expect(filter.$and[0].$expr).toBeDefined();
      expect(filter.$expr).not.toEqual(filter.$and[0].$expr);
    });

    it("keeps both $nor conditions (two whereNot)", () => {
      const filter = filterOf(
        builder()
          .whereNot((q: any) => q.where("a", 1))
          .whereNot((q: any) => q.where("b", 2)),
      );

      expect(filter.$nor).toEqual([{ a: 1 }]);
      expect(filter.$and).toEqual([{ $nor: [{ b: 2 }] }]);
    });

    it("keeps both bounds of a callback with age > 18 and age < 65", () => {
      const filter = filterOf(
        builder().where((q: any) => q.where("age", ">", 18).where("age", "<", 65)),
      );

      expect(filter).toEqual({ age: { $gt: 18, $lt: 65 } });
    });

    it("keeps both same-operator conditions inside a callback", () => {
      const filter = filterOf(
        builder().where((q: any) => q.where("age", ">", 18).where("age", ">", 30)),
      );

      expect(filter).toEqual({ age: { $gt: 18 }, $and: [{ age: { $gt: 30 } }] });
    });
  });
});
