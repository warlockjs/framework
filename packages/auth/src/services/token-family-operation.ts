import { databaseTransactionContext, transaction } from "@warlock.js/cascade";
import { HttpError } from "@warlock.js/core";
import { AsyncLocalStorage } from "node:async_hooks";
import { AuthTokenFamily } from "../models/auth-token-family";
import { authConfig, type ConflictRetrySettings } from "./auth-config";

const operationEffects = new AsyncLocalStorage<Array<() => void>>();

/** Defer events until this coordinator's owned transaction commits. */
export function afterTokenFamilyOperation(effect: () => void): void {
  const effects = operationEffects.getStore();
  if (effects) effects.push(effect);
  else effect();
}

/** A CAS miss is retried only when this helper owns the transaction boundary. */
class TokenFamilyConflictError extends Error {
  public constructor() {
    super("Token family changed concurrently");
    this.name = "TokenFamilyConflictError";
  }
}

/** A missing or revoked family cannot become usable through a retry. */
export class TokenFamilyUnavailableError extends Error {
  public constructor() {
    super("Token family is unavailable");
    this.name = "TokenFamilyUnavailableError";
  }
}

type TransactionError = {
  code?: unknown;
  hasErrorLabel?: (label: string) => boolean;
};

/** PostgreSQL rolled the whole transaction back: serialization failure, deadlock. */
const POSTGRES_CONFLICT_CODES = new Set<unknown>(["40001", "40P01"]);

/** Whether the database rolled the transaction back only because of a concurrent one. */
function isConflict(error: unknown): boolean {
  if (error instanceof TokenFamilyConflictError) return true;

  return (
    error instanceof Error && POSTGRES_CONFLICT_CODES.has((error as Error & TransactionError).code)
  );
}

/**
 * MongoDB's `withTransaction` retries transient errors itself, with its own
 * waits, for up to 120 seconds. One that still escapes has used that budget:
 * it is reported as a conflict but not tried again here.
 */
function isExhaustedDriverConflict(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as Error & TransactionError).hasErrorLabel?.("TransientTransactionError") === true
  );
}

/**
 * Wait a random time between 0 and this retry's limit. Requests that collided
 * once would collide again if they all came back after the same delay.
 */
function waitBeforeRetry(retry: number, settings: ConflictRetrySettings): Promise<void> {
  const limit = Math.min(settings.maxDelayMs, settings.initialDelayMs * 2 ** retry);

  return new Promise((resolve) => setTimeout(resolve, Math.random() * limit));
}

/**
 * Every attempt was rolled back, so the family and its tokens are unchanged:
 * the caller is still signed in and the same request can be sent again. A 503
 * says that; a `null` (a rejected credential) would sign the user out.
 */
function conflictUnresolved(cause: unknown): HttpError {
  const error = new HttpError(
    503,
    "The session could not be updated because the server is busy. Try again in a moment.",
  );
  error.cause = cause;

  return error;
}

/**
 * Perform one family state transition in a transaction and advance its durable
 * revision with a conditional update. An existing Cascade transaction is
 * joined, never retried here: PostgreSQL marks an outer transaction aborted on
 * a serialization error, so only that transaction's owner can safely retry.
 *
 * An owned transaction that conflicts is tried again after a short random wait
 * (`auth.refreshToken.conflictRetry`). The wait starts once the transaction has
 * ended and its connection is released. When every attempt conflicts the call
 * fails with a 503 `HttpError` whose `cause` is the last database error.
 * Transaction setup failures are deliberately propagated; this auth boundary
 * has no non-transactional fallback.
 */
export async function runTokenFamilyOperation<T>(
  familyId: string,
  operation: (family: AuthTokenFamily) => Promise<T>,
): Promise<T> {
  const joinsExistingTransaction = databaseTransactionContext.hasActiveTransaction();
  const settings = authConfig.refreshToken.conflictRetry();
  const parentEffects = operationEffects.getStore();

  for (let attempt = 1; ; attempt++) {
    const effects: Array<() => void> = [];
    let result: { type: "unavailable" } | { type: "available"; value: T };
    try {
      result = await operationEffects.run(effects, () =>
        transaction(
          async () => {
            // The MongoDB driver may run this callback more than once; only the
            // run that commits may leave its effects behind.
            effects.length = 0;

            const family = await AuthTokenFamily.findByFamilyId(familyId);

            if (!family || family.isRevoked) {
              return { type: "unavailable" as const };
            }

            const revision = family.get<number>("revision");
            const advanced = await AuthTokenFamily.advanceRevision(familyId, revision);

            if (advanced !== 1) {
              throw new TokenFamilyConflictError();
            }

            return { type: "available" as const, value: await operation(family) };
          },
          { isolationLevel: "SERIALIZABLE" },
        ),
      );
    } catch (error) {
      // The owner of a joined transaction needs the original error to retry.
      if (joinsExistingTransaction) throw error;
      if (isExhaustedDriverConflict(error)) throw conflictUnresolved(error);
      if (!isConflict(error)) throw error;
      if (attempt >= settings.attempts) throw conflictUnresolved(error);

      await waitBeforeRetry(attempt - 1, settings);
      continue;
    }

    // No writes were made for an unavailable family. Reject outside the
    // transaction callback so normal credential rejection is not a DB failure.
    if (result.type === "unavailable") throw new TokenFamilyUnavailableError();

    // Listener failures must never retry a transaction that already committed.
    // Nested family operations join their parent's queue. An app-owned outer
    // transaction has no Cascade commit hook, so its existing event timing is
    // retained; its owner remains responsible for external side effects.
    if (parentEffects) parentEffects.push(...effects);
    else for (const effect of effects) effect();
    return result.value;
  }
}

export { TokenFamilyConflictError };
