import { afterEach, describe, expect, it, vi } from "vitest";
import { config } from "../config";
import { RepositoryManager } from "./repository.manager";

function makeRepo(defaultOptions: Record<string, unknown>) {
  const calls: Array<[string, ...unknown[]]> = [];
  const query: any = new Proxy(
    {},
    {
      get: (_target, method: string) =>
        method === "then"
          ? undefined
          : (...args: unknown[]) => {
              calls.push([method, ...args]);
              return query;
            },
    },
  );
  const repo: any = Object.create(class extends RepositoryManager<any> {}.prototype);

  Object.assign(repo, { filterBy: { status: "=" }, defaultOptions, newQuery: () => query });

  return { repo, methods: () => calls.map(([method]) => method), calls };
}

const listDefaults = {
  orderBy: { created_at: "desc" },
  select: ["name"],
  paginationMode: "cursor",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("RepositoryManager aggregate options", () => {
  it.each(["sum", "avg", "min", "max", "aggregate", "groupBy"])(
    "%s() applies the filters without the default order, columns or cursor",
    async (method) => {
      const { repo, methods } = makeRepo(listDefaults);

      await (method === "groupBy" ? repo.groupBy("status", {}) : repo[method]("score"));

      expect(methods()).toEqual(["applyFilters", method]);
    },
  );

  it("leaves out the order set in config/repository.ts", async () => {
    vi.spyOn(config, "get").mockImplementation(((key: string) =>
      key === "repository.defaultOptions"
        ? { orderBy: { created_at: "desc" } }
        : undefined) as never);
    const { repo, methods } = makeRepo({});

    await repo.max("score");

    expect(methods()).toEqual(["applyFilters", "max"]);
  });

  it("groupBy() keeps an order the caller passes, sortBy included", async () => {
    const byOrder = makeRepo(listDefaults);
    await byOrder.repo.groupBy("status", {}, { orderBy: { status: "asc" } });
    expect(byOrder.calls).toContainEqual(["sortBy", { status: "asc" }]);

    const bySort = makeRepo(listDefaults);
    await bySort.repo.groupBy("status", {}, { sortBy: "status", sortDirection: "desc" });
    expect(bySort.calls).toContainEqual(["orderBy", "status", "desc"]);
  });

  it("a single figure ignores an order the caller passes", async () => {
    const { repo, methods } = makeRepo({});

    await repo.sum("score", { orderBy: { name: "asc" }, status: "paid" });

    expect(methods()).toEqual(["applyFilters", "sum"]);
  });
});
