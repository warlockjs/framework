import { it, expect, vi } from "vitest";
import { beginHydration, commitHydration } from "./hydration-timing";
it("measures entry to first commit once, including strict mode replays", () => {
  const measure = vi.fn();
  vi.stubGlobal("performance", { now: () => 321, measure });
  try {
    beginHydration();
    commitHydration();
    commitHydration();
    expect(measure).toHaveBeenCalledExactlyOnceWith("warlock.hydration", { start: 321 });
  } finally {
    vi.unstubAllGlobals();
  }
});
