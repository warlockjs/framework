import { describe, expect, it, vi } from "vitest";
import { RepositoryManager } from "./repository.manager";

function setup() {
  const adapter = {
    deleteMany: vi.fn(async (_filter: unknown) => 3),
    updateMany: vi.fn(async (_filter: unknown, _data: unknown) => 3),
  };
  const repository: RepositoryManager<any> = Object.create(
    class extends RepositoryManager<any> {}.prototype,
  );

  Object.assign(repository, { _adapter: adapter });

  return { repository, adapter };
}

describe("RepositoryManager.deleteMany({}) and deleteAll()", () => {
  it.each([
    ["{}", {}],
    ["an object without a prototype", Object.create(null)],
  ])("deleteMany(%s) is refused before the adapter is called", async (_label, filter) => {
    const { repository, adapter } = setup();

    await expect(repository.deleteMany(filter)).rejects.toThrow(TypeError);
    await expect(repository.deleteMany(filter)).rejects.toThrow(/deleteAll\(\)/);
    expect(adapter.deleteMany).not.toHaveBeenCalled();
  });

  it("a filter built from optional values is refused when none of them is set", async () => {
    const { repository, adapter } = setup();
    const filterFor = (userId?: number) => ({ ...(userId && { user_id: userId }) });

    await expect(repository.deleteMany(filterFor())).rejects.toThrow(
      "it would delete every record",
    );
    expect(adapter.deleteMany).not.toHaveBeenCalled();
  });

  it("deleteAll() deletes every record and returns the count", async () => {
    const { repository, adapter } = setup();

    await expect(repository.deleteAll()).resolves.toBe(3);
    expect(adapter.deleteMany).toHaveBeenCalledExactlyOnceWith({});
  });

  it("a filter with a condition, and updateMany({}), work as before", async () => {
    const { repository, adapter } = setup();
    const callback = (query: any) => query.where("status", "old");

    await repository.deleteMany({ status: "old" });
    await repository.deleteMany(callback);
    await repository.updateMany({}, { status: "old" });

    expect(adapter.deleteMany.mock.calls).toEqual([[{ status: "old" }], [callback]]);
    expect(adapter.updateMany).toHaveBeenCalledWith({}, { status: "old" });
  });
});
