/**
 * A request whose 5xx error record is already written leaves that record as
 * the one `error` account of the failure: the lifecycle's "threw" line drops
 * to `debug`.
 */
import config from "@mongez/config";
import { log } from "@warlock.js/logger";
import { afterEach, describe, expect, it, vi } from "vitest";
import { reportRequestServerError } from "../http/report-request-error";
import { logRequestLifecycle, type RequestLogPorts } from "./log-request-lifecycle";

function fakePorts(): RequestLogPorts & { entries: Array<{ level: string; message: string }> } {
  const entries: Array<{ level: string; message: string }> = [];

  return {
    entries,
    debug: (entry) => entries.push({ level: "debug", message: entry.message }),
    info: (entry) => entries.push({ level: "info", message: entry.message }),
    warn: (entry) => entries.push({ level: "warn", message: entry.message }),
    error: (entry) => entries.push({ level: "error", message: entry.message }),
    now: () => 0,
  };
}

afterEach(() => {
  config.set("http.log", undefined);
  vi.restoreAllMocks();
});

describe("the threw line after an error record", () => {
  it("is written at error when no record exists and at debug when one does", async () => {
    vi.spyOn(log, "error").mockImplementation(() => undefined as never);
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const request = { id: "req-1", method: "GET", path: "/x", route: {} } as never;
    const descriptor = {
      module: "route",
      action: "GET /x",
      requestId: "req-1",
      request,
      statusCode: () => 500,
    };
    const failing = async () => {
      throw new Error("boom");
    };

    const bare = fakePorts();

    await expect(logRequestLifecycle(bare, descriptor, failing)).rejects.toThrow("boom");
    expect(bare.entries.map((entry) => entry.level)).toEqual(["error"]);

    reportRequestServerError({
      error: new Error("boom"),
      request,
      status: 500,
      phase: "handler",
    });

    // http.log off: the debug line is not written at all.
    const recorded = fakePorts();

    await expect(logRequestLifecycle(recorded, descriptor, failing)).rejects.toThrow("boom");
    expect(recorded.entries).toEqual([]);

    config.set("http.log", true);

    const verbose = fakePorts();

    await expect(logRequestLifecycle(verbose, descriptor, failing)).rejects.toThrow("boom");
    expect(verbose.entries.map((entry) => entry.level)).not.toContain("error");
  });
});
