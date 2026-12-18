import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { onResponseClose } from "./response-close";

describe("onResponseClose", () => {
  it("puts one close listener on the response however many callbacks register", () => {
    const raw = new EventEmitter();
    const calls: string[] = [];

    onResponseClose(raw, () => calls.push("a"));
    onResponseClose(raw, () => calls.push("b"));
    onResponseClose(raw, () => calls.push("c"));

    expect(raw.listenerCount("close")).toBe(1);

    raw.emit("close");

    expect(calls).toEqual(["a", "b", "c"]);
    expect(raw.listenerCount("close")).toBe(0);
  });

  it("keeps separate responses apart", () => {
    const first = new EventEmitter();
    const second = new EventEmitter();
    const calls: string[] = [];

    onResponseClose(first, () => calls.push("first"));
    onResponseClose(second, () => calls.push("second"));
    first.emit("close");

    expect(calls).toEqual(["first"]);
  });

  it("runs the other callbacks when one throws", () => {
    const raw = new EventEmitter();
    const after = vi.fn();

    onResponseClose(raw, () => {
      throw new Error("cleanup failed");
    });
    onResponseClose(raw, after);

    expect(() => raw.emit("close")).not.toThrow();
    expect(after).toHaveBeenCalledOnce();
  });

  it("ignores a response without once (a test double) or no response at all", () => {
    expect(() => onResponseClose(undefined, () => undefined)).not.toThrow();
    expect(() => onResponseClose({} as never, () => undefined)).not.toThrow();
  });
});
