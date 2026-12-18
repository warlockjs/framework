/**
 * Shared validation for the numeric `web.*` keys that replaced fixed values
 * (`web.publicFiles`, `web.assets`, `web.pageCache`, `web.errors`). Every key
 * is checked once, when it is first read, and a bad value throws a `TypeError`
 * that names the full key and the value received.
 */

/** Describes a value for an error message without ever throwing. */
export function describeConfigValue(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean" || value === undefined) {
    return String(value);
  }
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";

  return `a ${typeof value}`;
}

/**
 * Return `value` when it is an integer of at least `min`, `fallback` when it
 * is unset (`undefined`, or `null`, which the config store returns for a
 * missing key), and throw a `TypeError` naming `key` otherwise.
 *
 * @param unit - What the number counts, for the message (for example `"seconds"`).
 */
export function resolveConfigInteger(
  key: string,
  value: unknown,
  options: { min: number; unit: string; fallback: number },
): number {
  if (value === undefined || value === null) return options.fallback;

  if (typeof value !== "number" || !Number.isInteger(value) || value < options.min) {
    throw new TypeError(
      `Invalid ${key}: expected an integer number of ${options.unit} (${options.min} or more). ` +
        `Received ${describeConfigValue(value)}.`,
    );
  }

  return value;
}

/** Throw a `TypeError` naming `key` unless `value` is unset (`undefined` or `null`) or a plain object. */
export function assertConfigObject(key: string, value: unknown): void {
  if (value === undefined || value === null) return;

  if (typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(
      `Invalid ${key}: expected an object. Received ${describeConfigValue(value)}.`,
    );
  }
}
