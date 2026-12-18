import { describe, expect, it } from "vitest";
import { tagErrorPhaseOf, taggedErrorPhase } from "./page-error-scope";

describe("tagErrorPhaseOf", () => {
  it("returns a synchronous result as it is, not as a promise", () => {
    const value = { ok: true };

    expect(tagErrorPhaseOf("module-load", () => value)).toBe(value);
  });

  it("tags a synchronous throw with the phase", () => {
    const error = new Error("boom");

    expect(() =>
      tagErrorPhaseOf("module-load", () => {
        throw error;
      }),
    ).toThrow(error);
    expect(taggedErrorPhase(error)).toBe("module-load");
  });

  it("tags a rejected promise with the phase and keeps the first tag", async () => {
    const error = new Error("late");

    await expect(tagErrorPhaseOf("module-load", () => Promise.reject(error))).rejects.toBe(error);
    expect(taggedErrorPhase(error)).toBe("module-load");

    await expect(tagErrorPhaseOf("other", () => Promise.reject(error))).rejects.toBe(error);
    expect(taggedErrorPhase(error)).toBe("module-load");
  });
});
