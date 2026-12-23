import { databaseTransactionContext } from "@warlock.js/cascade";
import { afterEach, describe, expect, it } from "vitest";
import { CascadeAdapter } from "./cascade-adapter";

/**
 * Minimal model double: captures the handlers the adapter registers so the
 * spec can fire "created" the way cascade does (INSIDE the transaction).
 */
function fakeModel() {
  const handlers: Record<string, (model: unknown) => void> = {};
  const register = (name: string) => (handler: (model: unknown) => void) => {
    handlers[name] = handler;
    return () => undefined;
  };

  const model = {
    events: () => ({
      onCreated: register("created"),
      onUpdated: register("updated"),
      onDeleted: register("deleted"),
      onRestored: register("restored"),
    }),
  };

  return { model, handlers };
}

describe("CascadeAdapter.registerEvents cache invalidation", () => {
  afterEach(() => {
    databaseTransactionContext.exit();
  });

  it("clears the cache again after COMMIT so a stale mid-transaction read does not survive", async () => {
    const cache = new Map<string, string>();
    const { model, handlers } = fakeModel();

    new CascadeAdapter(model as any).registerEvents(() => cache.clear());

    databaseTransactionContext.enter({ session: {} });

    const created = handlers.created;
    if (!created) throw new Error("Cascade adapter did not register the created handler.");

    // The transaction writes; the model event fires BEFORE commit.
    created({});
    expect(cache.size).toBe(0);

    // A concurrent reader misses the cache and caches the OLD committed row.
    cache.set("user:1", "old");

    // COMMIT: drivers take the queue, exit the context, then run it.
    const queued = databaseTransactionContext.takeAfterCommit();
    databaseTransactionContext.exit();

    for (const callback of queued) {
      await callback();
    }

    expect(cache.get("user:1")).toBeUndefined();
  });

  it("clears the cache exactly once for a write outside a transaction", async () => {
    const { model, handlers } = fakeModel();
    let clears = 0;

    new CascadeAdapter(model as any).registerEvents(() => {
      clears++;
    });

    for (const name of ["created", "updated", "deleted", "restored"]) {
      const handler = handlers[name];
      if (!handler) throw new Error(`Cascade adapter did not register the ${name} handler.`);

      clears = 0;
      handler({});

      // Let any deferred (next-microtask) callback run before counting.
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(clears).toBe(1);
    }
  });
});
