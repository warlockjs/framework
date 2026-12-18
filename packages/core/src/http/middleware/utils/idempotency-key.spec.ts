import { describe, expect, it } from "vitest";
import {
  DEFAULT_IDEMPOTENCY_MAX_KEY_LENGTH,
  isValidIdempotencyKey,
  resolveIdempotencyMaxKeyLength,
} from "./idempotency-key";

describe("idempotency key length", () => {
  it("defaults to 255 characters", () => {
    expect(resolveIdempotencyMaxKeyLength(undefined)).toBe(DEFAULT_IDEMPOTENCY_MAX_KEY_LENGTH);
    expect(DEFAULT_IDEMPOTENCY_MAX_KEY_LENGTH).toBe(255);
    expect(isValidIdempotencyKey("a".repeat(255))).toBe(true);
    expect(isValidIdempotencyKey("a".repeat(256))).toBe(false);
  });

  it("takes an override", () => {
    const max = resolveIdempotencyMaxKeyLength(10);

    expect(max).toBe(10);
    expect(isValidIdempotencyKey("a".repeat(10), max)).toBe(true);
    expect(isValidIdempotencyKey("a".repeat(11), max)).toBe(false);
  });

  it("throws a TypeError naming the key and the value for an invalid length", () => {
    expect(() => resolveIdempotencyMaxKeyLength(0)).toThrow(
      new TypeError(
        "Invalid http.idempotency.maxKeyLength: expected a positive integer number of characters. Received 0.",
      ),
    );
    expect(() => resolveIdempotencyMaxKeyLength("long")).toThrow(/Received "long"/);
  });
});
