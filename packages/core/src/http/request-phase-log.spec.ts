import config from "@mongez/config";
import { log } from "@warlock.js/logger";
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { armRequestSummary, phaseLogLevel, summaryLevel } from "./request-phase-log";
import { excludeFromRequestLog } from "./request-log/request-log-exclusions";

function fakeRequest(
  statusCode: number,
  path = "/poll",
  url = "/poll?x=1",
  route: Record<string, unknown> = {},
) {
  const raw = new EventEmitter();
  const request = {
    id: "req-1",
    method: "GET",
    // `request.path` is the pathname; the query lives on `request.url` only.
    path,
    url,
    startTime: Date.now() - 5,
    route,
    response: { baseResponse: { raw, statusCode } },
  };

  return { request: request as never, raw };
}

describe("request phase log", () => {
  beforeEach(() => {
    config.set("http", { log: true });
    // The test logger has no channel, which would report every level as dropped.
    vi.spyOn(log, "isEnabled").mockReturnValue(true);
  });

  afterEach(() => {
    config.set("http", undefined);
    vi.restoreAllMocks();
  });

  it("drops routine phase lines to debug and keeps warnings and errors", () => {
    expect(phaseLogLevel("info")).toBe("debug");
    expect(phaseLogLevel("success")).toBe("debug");
    expect(phaseLogLevel("warn")).toBe("warn");
    expect(phaseLogLevel("error")).toBe("error");
  });

  it('restores the verbose output with http.logPhases: "info"', () => {
    config.set("http", { log: true, logPhases: "info" });

    expect(phaseLogLevel("info")).toBe("info");
    expect(phaseLogLevel("success")).toBe("success");
  });

  it("writes one info summary line when the response closes", () => {
    const info = vi.spyOn(log, "info").mockImplementation(() => undefined as never);
    const { request, raw } = fakeRequest(200);

    armRequestSummary(request);
    expect(info).not.toHaveBeenCalled();

    raw.emit("close");

    expect(info).toHaveBeenCalledTimes(1);
    const [module, action, message, context] = info.mock.calls[0] as [string, string, string, any];
    expect(module).toBe("request");
    expect(action).toBe("completed");
    expect(message).toMatch(/^GET \/poll 200 \d+ms \[req-1\]$/);
    expect(context).toMatchObject({
      requestId: "req-1",
      method: "GET",
      path: "/poll",
      status: 200,
    });
  });

  it("maps the status to a level: 5xx error, 404 and 422 debug, the rest info", () => {
    expect(summaryLevel(200)).toBe("info");
    expect(summaryLevel(302)).toBe("info");
    expect(summaryLevel(400)).toBe("info");
    expect(summaryLevel(401)).toBe("info");
    expect(summaryLevel(403)).toBe("info");
    expect(summaryLevel(404)).toBe("debug");
    expect(summaryLevel(422)).toBe("debug");
    expect(summaryLevel(429)).toBe("info");
    expect(summaryLevel(500)).toBe("error");
    expect(summaryLevel(503)).toBe("error");
  });

  it("writes the summary at the level of the status, one line per request", () => {
    const spies = {
      debug: vi.spyOn(log, "debug").mockImplementation(() => undefined as never),
      info: vi.spyOn(log, "info").mockImplementation(() => undefined as never),
      warn: vi.spyOn(log, "warn").mockImplementation(() => undefined as never),
      error: vi.spyOn(log, "error").mockImplementation(() => undefined as never),
    };

    const expected: Record<number, keyof typeof spies> = {
      200: "info",
      401: "info",
      404: "debug",
      422: "debug",
      500: "error",
    };

    for (const [status, level] of Object.entries(expected)) {
      for (const spy of Object.values(spies)) spy.mockClear();

      const { request, raw } = fakeRequest(Number(status));

      armRequestSummary(request);
      raw.emit("close");

      for (const [name, spy] of Object.entries(spies)) {
        expect(spy).toHaveBeenCalledTimes(name === level ? 1 : 0);
      }
    }
  });

  it("never writes a warning for a status", () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined as never);

    for (const status of [200, 301, 400, 401, 403, 404, 422, 429, 500]) {
      const { request, raw } = fakeRequest(status);

      armRequestSummary(request);
      raw.emit("close");
    }

    expect(warn).not.toHaveBeenCalled();
  });

  it("writes nothing for a static file unless it fails with a 5xx", () => {
    const info = vi.spyOn(log, "info").mockImplementation(() => undefined as never);
    const debug = vi.spyOn(log, "debug").mockImplementation(() => undefined as never);
    const error = vi.spyOn(log, "error").mockImplementation(() => undefined as never);

    for (const status of [200, 304, 404]) {
      const { request, raw } = fakeRequest(status, "/logo.png", "/logo.png", {
        $staticFile: true,
      });

      armRequestSummary(request);
      raw.emit("close");
    }

    expect(info).not.toHaveBeenCalled();
    expect(debug).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();

    const failing = fakeRequest(500, "/logo.png", "/logo.png", { $staticFile: true });

    armRequestSummary(failing.request);
    failing.raw.emit("close");

    expect(error).toHaveBeenCalledTimes(1);
  });

  it("skips the line when no channel keeps its level", () => {
    vi.spyOn(log, "isEnabled").mockImplementation((level) => level !== "info");
    const info = vi.spyOn(log, "info").mockImplementation(() => undefined as never);
    const { request, raw } = fakeRequest(200);

    armRequestSummary(request);
    raw.emit("close");

    expect(info).not.toHaveBeenCalled();
  });

  it("writes no summary for a path excluded from the request log", () => {
    const info = vi.spyOn(log, "info").mockImplementation(() => undefined as never);
    const restore = excludeFromRequestLog("/ops-7f3k2q9x");

    try {
      for (const path of ["/ops-7f3k2q9x", "/ops-7f3k2q9x/api/panels"]) {
        const { request, raw } = fakeRequest(404, path);

        armRequestSummary(request);
        raw.emit("close");
      }

      expect(info).not.toHaveBeenCalled();

      const { request, raw } = fakeRequest(200, "/ops-7f3k2q9xy");

      armRequestSummary(request);
      raw.emit("close");

      expect(info).toHaveBeenCalledTimes(1);
    } finally {
      restore();
    }
  });

  it("writes nothing when http.log is off", () => {
    config.set("http", { log: false });
    const info = vi.spyOn(log, "info").mockImplementation(() => undefined as never);
    const { request, raw } = fakeRequest(200);

    armRequestSummary(request);
    raw.emit("close");

    expect(info).not.toHaveBeenCalled();
  });
});
