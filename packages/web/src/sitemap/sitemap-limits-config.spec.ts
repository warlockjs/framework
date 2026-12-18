import config from "@mongez/config";
import { afterEach, describe, expect, it } from "vitest";
import {
  readSitemapLimits,
  resetSitemapLimitsForTests,
  resolveSitemapLimits,
} from "./sitemap-limits-config";

afterEach(() => {
  config.set("web", {});
  resetSitemapLimitsForTests();
});

describe("web.sitemap limits", () => {
  it("defaults", () => {
    expect(resolveSitemapLimits(undefined)).toEqual({
      supplierConcurrency: 4,
      notGeneratedRetryAfter: 30,
      unknownGenerationRelistMs: 1_000,
      retentionCount: 2,
      retentionGraceMs: 3_600_000,
      maxFenceClaimAttempts: 32,
    });
    expect(readSitemapLimits().supplierConcurrency).toBe(4);
  });

  it("takes overrides", () => {
    const limits = resolveSitemapLimits({ supplierConcurrency: 8, retentionGraceMs: 0 });

    expect(limits.supplierConcurrency).toBe(8);
    expect(limits.retentionGraceMs).toBe(0);
  });

  it.each([
    "supplierConcurrency",
    "notGeneratedRetryAfter",
    "unknownGenerationRelistMs",
    "retentionCount",
    "retentionGraceMs",
    "maxFenceClaimAttempts",
  ])("throws a TypeError naming web.sitemap.%s", (key) => {
    expect(() => resolveSitemapLimits({ [key]: -1 })).toThrow(TypeError);
    expect(() => resolveSitemapLimits({ [key]: "x" })).toThrow(
      new RegExp(`web\\.sitemap\\.${key}`),
    );
  });

  it("reads the config once per process", () => {
    config.set("web", { sitemap: { retentionCount: 5 } });
    expect(readSitemapLimits().retentionCount).toBe(5);

    config.set("web", { sitemap: { retentionCount: 9 } });
    expect(readSitemapLimits().retentionCount).toBe(5);

    resetSitemapLimitsForTests();
    expect(readSitemapLimits().retentionCount).toBe(9);
  });
});
