import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_QUEUED_REPORTS,
  DEFAULT_REPORT_CONCURRENCY,
  resolveMaxQueuedReports,
  resolveReportConcurrency,
} from "./error-reporting-config";

describe("web.errors.maxQueuedReports", () => {
  it("defaults to 100", () => {
    expect(DEFAULT_MAX_QUEUED_REPORTS).toBe(100);
    expect(resolveMaxQueuedReports(undefined)).toBe(100);
  });

  it("takes an override", () => {
    expect(resolveMaxQueuedReports(5)).toBe(5);
  });

  it.each([0, -1, 2.5, "100"])("throws a TypeError naming the key for %j", (value) => {
    expect(() => resolveMaxQueuedReports(value)).toThrow(TypeError);
    expect(() => resolveMaxQueuedReports(value)).toThrow(/web\.errors\.maxQueuedReports/);
  });
});

describe("web.errors.reportConcurrency", () => {
  it("defaults to 10", () => {
    expect(DEFAULT_REPORT_CONCURRENCY).toBe(10);
    expect(resolveReportConcurrency(undefined)).toBe(10);
  });

  it("takes an override", () => {
    expect(resolveReportConcurrency(2)).toBe(2);
  });

  it.each([0, -1, 2.5, "10"])("throws a TypeError naming the key for %j", (value) => {
    expect(() => resolveReportConcurrency(value)).toThrow(TypeError);
    expect(() => resolveReportConcurrency(value)).toThrow(/web\.errors\.reportConcurrency/);
  });
});
