import { describe, expect, it } from "vitest";
import type { AuthConfigurations } from "./types";

/** Checked by the typecheck: a missing key is an excess-property error here. */
const typedConfig: AuthConfigurations = {
  userType: {},
  session: { maxAge: "14d" },
  refreshToken: { conflictRetry: { attempts: 3, initialDelayMs: 5, maxDelayMs: 100 } },
};

describe("AuthConfigurations", () => {
  it("accepts session.maxAge as a duration string or milliseconds", () => {
    const inMilliseconds: AuthConfigurations["session"] = { maxAge: 60_000 };

    expect(typedConfig.session?.maxAge).toBe("14d");
    expect(inMilliseconds?.maxAge).toBe(60_000);
  });

  it("accepts refreshToken.conflictRetry", () => {
    expect(typedConfig.refreshToken?.conflictRetry?.attempts).toBe(3);
  });
});
