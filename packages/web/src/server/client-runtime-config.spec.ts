import { beforeEach, describe, expect, it, vi } from "vitest";

const webConfig: { value: Record<string, unknown> } = { value: {} };

vi.mock("@warlock.js/core", () => ({
  config: { get: vi.fn(() => webConfig.value) },
}));

import { resetClientRuntimeConfig, resolveClientRuntimeConfig } from "./client-runtime-config";

beforeEach(() => {
  webConfig.value = {};
  resetClientRuntimeConfig();
});

describe("resolveClientRuntimeConfig", () => {
  it("is undefined when neither key is configured, so pages embed nothing", () => {
    expect(resolveClientRuntimeConfig()).toBeUndefined();
  });

  it("carries only the configured values that differ from the defaults", () => {
    webConfig.value = {
      prefetch: { cacheLimit: 20, ttl: 30_000 },
      localePreference: { maxAge: 600 },
    };

    expect(resolveClientRuntimeConfig()).toEqual({
      prefetch: { cacheLimit: 20 },
      localePreference: { maxAge: 600 },
    });
  });

  it("reads the config once per process", () => {
    webConfig.value = { prefetch: { hoverDelay: 10 } };
    const first = resolveClientRuntimeConfig();

    webConfig.value = { prefetch: { hoverDelay: 99 } };

    expect(resolveClientRuntimeConfig()).toBe(first);
  });

  it("throws a TypeError naming the invalid key", () => {
    webConfig.value = { prefetch: { maxInFlight: 0 } };
    expect(() => resolveClientRuntimeConfig()).toThrow("web.prefetch.maxInFlight");

    webConfig.value = { localePreference: { maxAge: "1y" } };
    expect(() => resolveClientRuntimeConfig()).toThrow("web.localePreference.maxAge");
  });
});
