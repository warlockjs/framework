import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const transaction = vi.fn();
const hasActiveTransaction = vi.fn();
const findByFamilyId = vi.fn();
const advanceRevision = vi.fn();

const configValues = vi.hoisted(() => ({}) as Record<string, unknown>);

vi.mock("@warlock.js/core", async () =>
  (await import("../test-support/fake-core")).fakeCoreModule(configValues),
);

vi.mock("@warlock.js/logger", () => ({ log: { warn: vi.fn(), error: vi.fn() } }));

vi.mock("@warlock.js/cascade", () => ({
  transaction: (...args: unknown[]) => transaction(...args),
  databaseTransactionContext: {
    hasActiveTransaction: () => hasActiveTransaction(),
  },
}));

vi.mock("../models/auth-token-family", () => ({
  AuthTokenFamily: {
    findByFamilyId: (...args: unknown[]) => findByFamilyId(...args),
    advanceRevision: (...args: unknown[]) => advanceRevision(...args),
  },
}));

import { afterTokenFamilyOperation, runTokenFamilyOperation } from "./token-family-operation";

const family = {
  isRevoked: false,
  get: (key: string) => (key === "revision" ? 4 : undefined),
};

beforeEach(() => {
  vi.clearAllMocks();
  hasActiveTransaction.mockReturnValue(false);
  findByFamilyId.mockResolvedValue(family);
  advanceRevision.mockResolvedValue(1);
  transaction.mockImplementation((operation: () => unknown) => operation());
});

describe("runTokenFamilyOperation", () => {
  it("rejects a revoked family without retrying or invoking the operation", async () => {
    findByFamilyId.mockResolvedValue({ ...family, isRevoked: true });
    const operation = vi.fn();
    await expect(runTokenFamilyOperation("family-1", operation)).rejects.toThrow(
      "Token family is unavailable",
    );
    expect(transaction).toHaveBeenCalledOnce();
    expect(operation).not.toHaveBeenCalled();
  });

  it.each([null, { ...family, isRevoked: true }])(
    "keeps an unavailable family out of the transaction failure path: %s",
    async (row) => {
      findByFamilyId.mockResolvedValue(row);
      const databaseFailure = vi.fn();
      transaction.mockImplementation(async (operation: () => Promise<unknown>) => {
        try {
          return await operation();
        } catch (error) {
          databaseFailure(error);
          throw error;
        }
      });
      await expect(runTokenFamilyOperation("family-1", vi.fn())).rejects.toThrow(
        "Token family is unavailable",
      );
      expect(databaseFailure).not.toHaveBeenCalled();
      expect(advanceRevision).not.toHaveBeenCalled();
    },
  );

  it("leaves genuine database failures visible to the transaction owner", async () => {
    const failure = new Error("database unavailable");
    const databaseFailure = vi.fn();
    findByFamilyId.mockRejectedValue(failure);
    transaction.mockImplementation(async (operation: () => Promise<unknown>) => {
      try {
        return await operation();
      } catch (error) {
        databaseFailure(error);
        throw error;
      }
    });
    await expect(runTokenFamilyOperation("family-1", vi.fn())).rejects.toBe(failure);
    expect(databaseFailure).toHaveBeenCalledWith(failure);
  });

  it("uses a serializable transaction and advances the durable revision before work", async () => {
    const operation = vi.fn().mockResolvedValue("done");

    await expect(runTokenFamilyOperation("family-1", operation)).resolves.toBe("done");

    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "SERIALIZABLE",
    });
    expect(advanceRevision).toHaveBeenCalledWith("family-1", 4);
    expect(operation).toHaveBeenCalledWith(family);
  });

  it("does not retry a conflict while joining an outer transaction", async () => {
    hasActiveTransaction.mockReturnValue(true);
    advanceRevision.mockResolvedValue(0);

    await expect(runTokenFamilyOperation("family-1", vi.fn())).rejects.toThrow(
      "Token family changed concurrently",
    );
    expect(transaction).toHaveBeenCalledOnce();
  });

  it("discards failed-attempt events and emits only after successful commit", async () => {
    const events: number[] = [];
    let attempt = 0;
    transaction.mockImplementation(async (operation: () => Promise<unknown>) => {
      const value = await operation();
      expect(events).toEqual([]);
      if (attempt === 1) throw Object.assign(new Error("serialization"), { code: "40001" });
      return value;
    });
    await runTokenFamilyOperation("family-1", async () => {
      const currentAttempt = ++attempt;
      afterTokenFamilyOperation(() => events.push(currentAttempt));
    });
    expect(events).toEqual([2]);
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it("does not retry committed work when an event listener throws", async () => {
    await expect(
      runTokenFamilyOperation("family-1", async () => {
        afterTokenFamilyOperation(() => {
          throw Object.assign(new Error("listener"), { code: "40001" });
        });
      }),
    ).rejects.toThrow("listener");
    expect(transaction).toHaveBeenCalledOnce();
  });

  it("discards nested operation events if the owning transaction fails", async () => {
    const effect = vi.fn();
    await expect(
      runTokenFamilyOperation("family-1", async () => {
        hasActiveTransaction.mockReturnValue(true);
        await runTokenFamilyOperation("family-2", async () => {
          afterTokenFamilyOperation(effect);
        });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(effect).not.toHaveBeenCalled();
  });
});

describe("runTokenFamilyOperation retries", () => {
  const serializationFailure = () =>
    Object.assign(new Error("could not serialize access"), { code: "40001" });

  /** Fake-clock time at which each transaction started. */
  let startedAt: number[];

  /** Settle the call while the fake clock runs every pending wait. */
  async function settle<T>(call: Promise<T>): Promise<PromiseSettledResult<T>> {
    const settled = Promise.allSettled([call]);
    await vi.runAllTimersAsync();

    return (await settled)[0];
  }

  /** Every transaction fails with `error()` until `failures` of them did. */
  function failTransactions(failures: number, error: () => Error = serializationFailure) {
    transaction.mockImplementation(async (operation: () => Promise<unknown>) => {
      startedAt.push(Date.now());
      const value = await operation();
      if (startedAt.length <= failures) throw error();
      return value;
    });
  }

  /** Settings are read once per process, so an override needs fresh modules. */
  async function loadWith(conflictRetry: unknown) {
    configValues["auth.refreshToken.conflictRetry"] = conflictRetry;
    vi.resetModules();

    return import("./token-family-operation");
  }

  const waits = () => startedAt.slice(1).map((time, index) => time - startedAt[index]!);

  beforeEach(() => {
    startedAt = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    delete configValues["auth.refreshToken.conflictRetry"];
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("makes eight attempts with doubling, capped waits, then answers 503", async () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    failTransactions(Infinity);

    const outcome = await settle(runTokenFamilyOperation("family-1", vi.fn()));

    expect(startedAt).toHaveLength(8);
    expect(waits()).toEqual([10, 20, 40, 80, 160, 250, 250]);
    expect(outcome).toMatchObject({
      status: "rejected",
      reason: { status: 503, cause: { code: "40001" } },
    });
  });

  it("spreads the waits over the whole range down to zero", async () => {
    vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(0.5);
    failTransactions(2);

    await settle(runTokenFamilyOperation("family-1", vi.fn()));

    // Fake timers round a 0 ms timer up to 1 ms.
    expect(waits()[0]).toBeLessThanOrEqual(1);
    expect(waits()[1]).toBe(10);
  });

  it("does not wait while the transaction is open", async () => {
    let open = 0;
    const openWhenWaiting: number[] = [];
    const realSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((...args: [() => void, number]) => {
      openWhenWaiting.push(open);
      return realSetTimeout(...args);
    }) as never);
    transaction.mockImplementation(async (operation: () => Promise<unknown>) => {
      open++;
      try {
        startedAt.push(Date.now());
        await operation();
        if (startedAt.length <= 3) throw serializationFailure();
      } finally {
        open--;
      }
    });

    await settle(runTokenFamilyOperation("family-1", vi.fn()));

    expect(openWhenWaiting.length).toBeGreaterThanOrEqual(3);
    expect(openWhenWaiting.every((count) => count === 0)).toBe(true);
  });

  it.each([
    ["a deadlock", () => Object.assign(new Error("deadlock detected"), { code: "40P01" })],
    ["a serialization failure", serializationFailure],
  ])("retries %s", async (_name, error) => {
    failTransactions(1, error);

    const outcome = await settle(runTokenFamilyOperation("family-1", async () => "done"));

    expect(outcome).toEqual({ status: "fulfilled", value: "done" });
    expect(startedAt).toHaveLength(2);
  });

  it("retries a lost revision with the row read again", async () => {
    advanceRevision.mockResolvedValueOnce(0);

    const outcome = await settle(runTokenFamilyOperation("family-1", async () => "done"));

    expect(outcome).toEqual({ status: "fulfilled", value: "done" });
    expect(findByFamilyId).toHaveBeenCalledTimes(2);
  });

  it("does not retry any other error and leaves it unchanged", async () => {
    const failure = Object.assign(new Error("duplicate key"), { code: "23505" });
    failTransactions(Infinity, () => failure);

    const outcome = await settle(runTokenFamilyOperation("family-1", vi.fn()));

    expect(outcome).toEqual({ status: "rejected", reason: failure });
    expect(startedAt).toHaveLength(1);
  });

  it("answers 503 at once when the MongoDB driver gave up its own retries", async () => {
    const failure = Object.assign(new Error("WriteConflict"), {
      hasErrorLabel: (label: string) => label === "TransientTransactionError",
    });
    failTransactions(Infinity, () => failure);

    const outcome = await settle(runTokenFamilyOperation("family-1", vi.fn()));

    expect(outcome).toMatchObject({ status: "rejected", reason: { status: 503, cause: failure } });
    expect(startedAt).toHaveLength(1);
  });

  it("gives a joined transaction one attempt and its original error", async () => {
    hasActiveTransaction.mockReturnValue(true);
    const failure = serializationFailure();
    failTransactions(Infinity, () => failure);

    const outcome = await settle(runTokenFamilyOperation("family-1", vi.fn()));

    expect(outcome).toEqual({ status: "rejected", reason: failure });
    expect(startedAt).toHaveLength(1);
  });

  it("runs effects once after several failed attempts, and never when all fail", async () => {
    const effect = vi.fn();
    const operation = async () => afterTokenFamilyOperation(effect);

    failTransactions(3);
    await settle(runTokenFamilyOperation("family-1", operation));
    expect(effect).toHaveBeenCalledOnce();

    startedAt = [];
    effect.mockClear();
    failTransactions(Infinity);
    await settle(runTokenFamilyOperation("family-1", operation));
    expect(effect).not.toHaveBeenCalled();
  });

  it("runs effects once when the driver itself runs the callback twice", async () => {
    const effect = vi.fn();
    transaction.mockImplementation(async (operation: () => Promise<unknown>) => {
      await operation();
      return operation();
    });

    await settle(
      runTokenFamilyOperation("family-1", async () => afterTokenFamilyOperation(effect)),
    );

    expect(effect).toHaveBeenCalledOnce();
  });

  it("follows auth.refreshToken.conflictRetry", async () => {
    const fresh = await loadWith({ attempts: 4, initialDelayMs: 100, maxDelayMs: 150 });
    vi.spyOn(Math, "random").mockReturnValue(1);
    failTransactions(Infinity);

    const outcome = await settle(fresh.runTokenFamilyOperation("family-1", vi.fn()));

    expect(waits()).toEqual([100, 150, 150]);
    expect(outcome).toMatchObject({ status: "rejected", reason: { status: 503 } });
  });

  it("refuses an invalid setting before it opens a transaction", async () => {
    const fresh = await loadWith({ attempts: 0 });

    await expect(fresh.runTokenFamilyOperation("family-1", vi.fn())).rejects.toThrow(
      "Invalid auth.refreshToken.conflictRetry.attempts: expected an integer of 1 or more. Received 0.",
    );
    expect(transaction).not.toHaveBeenCalled();
  });
});
