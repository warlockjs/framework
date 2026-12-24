/**
 * Repository bulk writes, grouped conditions and aggregates against a real
 * database, on PostgreSQL and MongoDB. Skips unless the environment names a server:
 *
 *   LOCAL_PG_DATABASE, LOCAL_PG_USER, LOCAL_PG_PASSWORD (LOCAL_PG_HOST, LOCAL_PG_PORT)
 *   LOCAL_MONGO_URI, LOCAL_MONGO_DATABASE
 *
 * Use a database made for tests: the suite drops and recreates the
 * `repository_live_partners` table (collection).
 */
import {
  $agg,
  DataSource,
  dataSourceRegistry,
  Model,
  MongoDbDriver,
  PostgresDriver,
} from "@warlock.js/cascade";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { RepositoryManager } from "./repository.manager";

const TABLE = "repository_live_partners";

type Target = {
  label: string;
  available: boolean;
  connect: () => Promise<{ reset: () => Promise<void>; stop: () => Promise<void> }>;
};

const seed = [
  { name: "a", status: "active", city: "cairo", score: 1, created_at: new Date("2026-01-01") },
  { name: "b", status: "pending", city: "cairo", score: 2, created_at: new Date("2026-01-02") },
  { name: "c", status: "suspended", city: "giza", score: 3, created_at: new Date("2026-01-03") },
  { name: "d", status: "active", city: "giza", score: 6, created_at: new Date("2026-01-04") },
];

const targets: Target[] = [
  {
    label: "postgres",
    available: Boolean(process.env.LOCAL_PG_DATABASE && process.env.LOCAL_PG_USER),
    async connect() {
      const database = process.env.LOCAL_PG_DATABASE ?? "";
      const user = process.env.LOCAL_PG_USER ?? "";
      const password = process.env.LOCAL_PG_PASSWORD ?? "";
      const host = process.env.LOCAL_PG_HOST ?? "127.0.0.1";
      const port = process.env.LOCAL_PG_PORT ?? "5432";
      const driver = new PostgresDriver({
        connectionString: `postgres://${user}:${password}@${host}:${port}/${database}`,
        database,
        logging: false,
      });

      await driver.connect();
      dataSourceRegistry.register(
        new DataSource({ name: "repository-live-pg", driver, isDefault: true }),
      );

      return {
        reset: async () => {
          await driver.query(`DROP TABLE IF EXISTS "${TABLE}"`);
          await driver.query(
            `CREATE TABLE "${TABLE}" (id serial PRIMARY KEY, name text, status text, city text, score int, created_at timestamptz, updated_at timestamptz)`,
          );
          for (const row of seed) {
            await driver.query(
              `INSERT INTO "${TABLE}" (name, status, city, score, created_at) VALUES ($1, $2, $3, $4, $5)`,
              [row.name, row.status, row.city, row.score, row.created_at],
            );
          }
        },
        stop: async () => {
          await driver.query(`DROP TABLE IF EXISTS "${TABLE}"`);
          await driver.disconnect();
          dataSourceRegistry.clear();
        },
      };
    },
  },
  {
    label: "mongodb",
    available: Boolean(process.env.LOCAL_MONGO_URI && process.env.LOCAL_MONGO_DATABASE),
    async connect() {
      const driver = new MongoDbDriver({
        uri: process.env.LOCAL_MONGO_URI ?? "",
        database: process.env.LOCAL_MONGO_DATABASE ?? "",
        logging: false,
        clientOptions: { directConnection: true },
      });

      await driver.connect();
      dataSourceRegistry.register(
        new DataSource({ name: "repository-live-mongo", driver, isDefault: true }),
      );

      const collection = driver.getDatabase().collection(TABLE);

      return {
        reset: async () => {
          await collection.deleteMany({});
          await collection.insertMany(seed.map((row, index) => ({ id: index + 1, ...row })));
        },
        stop: async () => {
          await collection.drop().catch(() => undefined);
          await driver.disconnect();
          dataSourceRegistry.clear();
        },
      };
    },
  },
];

for (const target of targets) {
  describe.skipIf(!target.available)(`RepositoryManager on ${target.label}`, () => {
    let connection: Awaited<ReturnType<Target["connect"]>>;

    class Partner extends Model {
      public static override table = TABLE;
    }

    class PartnersRepository extends RepositoryManager<Partner> {
      public override source = Partner;
      public override defaultOptions = { orderBy: { created_at: "desc" } } as any;
    }

    class NarrowRepository extends PartnersRepository {
      public override defaultOptions = {
        orderBy: { created_at: "desc" },
        select: ["name"],
      } as any;
    }

    let partners: PartnersRepository;

    const names = async (field = "name") =>
      (await Partner.query().orderBy("name", "asc").get()).map((row) => row.get(field));

    beforeAll(async () => {
      connection = await target.connect();
      partners = new PartnersRepository();
    });

    beforeEach(() => connection.reset());

    afterAll(() => connection?.stop());

    describe("bulk writes", () => {
      it("deleteMany(callback) deletes only the matching rows", async () => {
        expect(await partners.deleteMany((query: any) => query.where("name", "a"))).toBe(1);
        expect(await names()).toEqual(["b", "c", "d"]);
      });

      it("updateMany(callback) updates only the matching rows", async () => {
        const updated = await partners.updateMany(
          (query: any) => query.where("name", "a").orWhere("name", "b"),
          { status: "archived" },
        );

        expect(updated).toBe(2);
        expect(await names("status")).toEqual(["archived", "archived", "suspended", "active"]);
      });

      it("refuses a filter it cannot apply and a callback that adds no condition", async () => {
        for (const filter of [undefined, null, "a", 1, [], () => undefined]) {
          await expect(partners.deleteMany(filter as any)).rejects.toThrow(TypeError);
          await expect(partners.updateMany(filter as any, { status: "x" })).rejects.toThrow(
            TypeError,
          );
        }

        expect(await names()).toEqual(["a", "b", "c", "d"]);
        expect(await names("status")).toEqual(["active", "pending", "suspended", "active"]);
      });

      it("an object filter still matches by equality, and {} every row of updateMany", async () => {
        expect(await partners.deleteMany({ status: "active", city: "giza" })).toBe(1);
        expect(await partners.updateMany({}, { status: "x" })).toBe(3);
        expect(await names("status")).toEqual(["x", "x", "x"]);
      });

      it("deleteMany({}) deletes nothing, deleteAll() every row", async () => {
        await expect(partners.deleteMany({})).rejects.toThrow("deleteAll()");
        expect(await names()).toEqual(["a", "b", "c", "d"]);
        expect(await partners.deleteAll()).toBe(4);
        expect(await names()).toEqual([]);
      });

      it("Model.deleteAll() deletes every row in one statement", async () => {
        expect(await Partner.deleteAll()).toBe(4);
        expect(await names()).toEqual([]);
      });
    });

    describe("newQuery().where(callback)", () => {
      const listed = async (query: any) =>
        ((await query.get()) as Partner[]).map((row) => row.get("name")).sort();

      it("groups its conditions", async () => {
        const query = partners
          .newQuery()
          .where("status", "active")
          .where((q) => {
            q.where("name", "a").orWhere("name", "c");
          });

        expect(await listed(query)).toEqual(["a"]);
      });

      it("keeps two groups apart", async () => {
        const query = partners
          .newQuery()
          .where((q) => {
            q.where("name", "a").orWhere("name", "b");
          })
          .where((q) => {
            q.where("city", "giza").orWhere("status", "pending");
          });

        expect(await listed(query)).toEqual(["b"]);
      });

      it("groups inside a group", async () => {
        const query = partners.newQuery().where((q) => {
          q.where("city", "giza").where((inner) => {
            inner.whereIn("name", ["a", "c"]).orWhere("status", "pending");
          });
        });

        expect(await listed(query)).toEqual(["c"]);
      });
    });

    it("random condition groups return the rows plain boolean logic selects", async () => {
      // Deterministic generator: the same 300 trees on every run and driver.
      let state = 42;
      const random = (limit: number) => {
        state = (state * 1103515245 + 12345) % 2147483648;
        return Math.floor((state / 2147483648) * limit);
      };
      type Row = (typeof seed)[number];
      type Term = { or: boolean; add: (q: any, or: boolean) => void; test: (row: Row) => boolean };

      const group = (
        depth: number,
        orGroups: boolean,
      ): { apply: (q: any) => void; test: (row: Row) => boolean } => {
        const terms: Term[] = Array.from({ length: 1 + random(4) }, (_, index) => {
          const or = index > 0 && random(2) === 0;

          if ((orGroups || !or) && depth > 0 && random(2) === 0) {
            const nested = group(depth - 1, orGroups);

            return {
              or,
              add: (q, isOr) => (isOr ? q.orWhere(nested.apply) : q.where(nested.apply)),
              test: nested.test,
            };
          }

          const field = (["name", "status", "city"] as const)[random(3)] ?? "name";
          const value = seed[random(seed.length)]?.[field] ?? "";

          return {
            or,
            add: (q, isOr) => (isOr ? q.orWhere(field, value) : q.where(field, value)),
            test: (row) => row[field] === value,
          };
        });

        return {
          apply: (q) => terms.forEach((term) => term.add(q, term.or)),
          // AND binds tighter than OR.
          test: (row) => {
            const runs: boolean[] = [];

            for (const term of terms) {
              const last = runs.length - 1;

              if (term.or || last < 0) runs.push(term.test(row));
              else runs[last] = Boolean(runs[last]) && term.test(row);
            }

            return runs.some(Boolean);
          },
        };
      };

      for (let index = 0; index < 300; index++) {
        // Even: a repository query, whose builder has no orWhere(callback). Odd: the model's own.
        const ownQuery = index % 2 === 1;
        const { apply, test } = group(3, ownQuery);
        const query: any = ownQuery ? Partner.query() : partners.newQuery();

        apply(query);

        const rows = ((await query.get()) as Partner[]).map((row) => row.get("name")).sort();

        expect(rows, `tree ${index}`).toEqual(seed.filter(test).map((row) => row.name));
      }
    });

    describe("aggregates with a default orderBy", () => {
      it("sum(), avg(), min(), max() and count()", async () => {
        expect(await partners.sum("score")).toBe(12);
        expect(await partners.avg("score")).toBe(3);
        expect(await partners.min("score")).toBe(1);
        expect(await partners.max("score")).toBe(6);
        expect(await partners.count()).toBe(4);
      });

      it("ignores an order the caller passes to a single figure", async () => {
        expect(await partners.sum("score", { orderBy: { name: "asc" } } as any)).toBe(12);
        expect(await partners.max("score", { sortBy: "name" } as any)).toBe(6);
      });

      it("groupBy() and aggregate()", async () => {
        const rows = await partners.groupBy<{ status: string; n: number }>("status", {
          n: $agg.count(),
        });

        expect(rows.map((row) => `${row.status}:${Number(row.n)}`).sort()).toEqual([
          "active:2",
          "pending:1",
          "suspended:1",
        ]);

        const summary = await partners.aggregate<{ total: number }>({ total: $agg.sum("score") });

        expect(Number(summary?.total)).toBe(12);
      });

      it("groupBy() keeps an order the caller passes", async () => {
        for (const [direction, expected] of [
          ["asc", ["active", "pending", "suspended"]],
          ["desc", ["suspended", "pending", "active"]],
        ] as const) {
          const rows = await partners.groupBy<{ status: string }>("status", { n: $agg.count() }, {
            orderBy: { status: direction },
          } as any);

          expect(rows.map((row) => row.status)).toEqual(expected);
        }
      });

      it("a default select does not narrow the figures", async () => {
        const narrow = new NarrowRepository();

        expect(await narrow.sum("score")).toBe(12);
        expect(await narrow.max("score")).toBe(6);
        expect(await narrow.groupBy("status", { n: $agg.sum("score") })).toHaveLength(3);
      });

      it("the model's own ordered query gives the figures too", async () => {
        const ordered = () => Partner.query().orderBy("created_at", "desc") as any;

        expect(await ordered().sum("score")).toBe(12);
        expect(await ordered().avg("score")).toBe(3);
        expect(await ordered().min("score")).toBe(1);
        expect(await ordered().max("score")).toBe(6);
        expect(await ordered().countDistinct("status")).toBe(3);
      });
    });
  });
}
