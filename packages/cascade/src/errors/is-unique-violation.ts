/** PostgreSQL `unique_violation`, which primary key conflicts raise too. */
const POSTGRES_UNIQUE_VIOLATION = "23505";

// fixed: MongoDB protocol error code (DuplicateKey)
const MONGODB_DUPLICATE_KEY = 11000;

type DriverError = {
  code?: unknown;
  writeErrors?: unknown;
  cause?: unknown;
};

function isDuplicateCode(code: unknown): boolean {
  return (
    code === POSTGRES_UNIQUE_VIOLATION ||
    code === MONGODB_DUPLICATE_KEY ||
    code === String(MONGODB_DUPLICATE_KEY)
  );
}

/**
 * Whether `error` is the database refusing a write because of a unique index or
 * primary key: PostgreSQL `23505` or MongoDB `11000`.
 *
 * Reads the error itself and every `cause` behind it, so it answers the same for
 * the raw driver error, the `DatabaseWriterValidationError` that `save()` and
 * `create()` throw, and an app error that wraps either one. A MongoDB bulk write
 * error counts only when all of its write errors are duplicates, so a different
 * failure in the same batch is never taken for one. Messages are not inspected.
 *
 * A `unique` validation rule that fails before the write reaches the database
 * is an ordinary validation error and answers `false`.
 *
 * @example
 * ```typescript
 * try {
 *   return await Subscriber.create({ email });
 * } catch (error) {
 *   if (!isUniqueViolation(error)) throw error;
 *
 *   return await Subscriber.first({ email }); // another request created it first
 * }
 * ```
 */
export function isUniqueViolation(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current = error;

  while (typeof current === "object" && current !== null && !seen.has(current)) {
    seen.add(current);

    const { code, writeErrors, cause } = current as DriverError;

    // The driver gives one write error as an object and several as an array.
    const writes = writeErrors ? ([] as unknown[]).concat(writeErrors) : [];

    if (writes.length > 0) {
      return writes.every((write) => isDuplicateCode((write as DriverError).code));
    }

    if (isDuplicateCode(code)) {
      return true;
    }

    current = cause;
  }

  return false;
}
