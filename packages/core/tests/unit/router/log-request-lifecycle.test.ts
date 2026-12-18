import config from "@mongez/config";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  RequestLogDescriptor,
  RequestLogEntry,
  RequestLogPorts,
} from "../../../src/router/log-request-lifecycle";
import { logRequestLifecycle } from "../../../src/router/log-request-lifecycle";

/*
  The defect this file closes: `router.ts` logged "Starting Request: <id>" and
  nothing else. A request that hung for thirty seconds and one that returned in
  two milliseconds produced byte-identical output, so the log could not answer
  the one question anyone opens it to ask.

  Note what "detecting a hang" actually means here. Nothing can log the
  completion of a request that never completes — the mechanism is the ABSENCE
  of a completion line beside a start line that has one. That only works if the
  completion line is emitted on EVERY settled path, including a throw, which is
  why the error case below is not an afterthought.

  Since 5.74.0 these are `debug` progress lines, written only while `http.log`
  is on; the line a production log keeps is the request summary
  (`armRequestSummary`). A throw is still written at `error` either way.
*/

beforeEach(() => {
  config.set("http.log", true);
});

afterEach(() => {
  config.set("http.log", undefined);
});

type Captured = RequestLogEntry & { level: "debug" | "info" | "warn" | "error" };

function harness(clock: number[] = [0, 25]) {
  const entries: Captured[] = [];
  let tick = 0;

  const ports: RequestLogPorts = {
    debug: (entry) => entries.push({ ...entry, level: "debug" }),
    info: (entry) => entries.push({ ...entry, level: "info" }),
    warn: (entry) => entries.push({ ...entry, level: "warn" }),
    error: (entry) => entries.push({ ...entry, level: "error" }),
    now: () => clock[Math.min(tick++, clock.length - 1)] as number,
  };

  return { ports, entries };
}

function descriptor(overrides: Partial<RequestLogDescriptor> = {}): RequestLogDescriptor {
  return {
    module: "route",
    action: "GET /products",
    requestId: "abc123",
    statusCode: () => 200,
    ...overrides,
  };
}

describe("logRequestLifecycle — the completion line", () => {
  it("emits a start line and a completion line", async () => {
    const { ports, entries } = harness();

    await logRequestLifecycle(ports, descriptor(), async () => "ok");

    expect(entries).toHaveLength(2);
    expect(entries[0]?.message).toContain("Starting Request: abc123");
  });

  it("carries the same request id, so the two lines correlate", async () => {
    const { ports, entries } = harness();

    await logRequestLifecycle(ports, descriptor(), async () => "ok");

    expect(entries[1]?.message).toContain("abc123");
  });

  it("carries the status code and the duration", async () => {
    const { ports, entries } = harness([0, 25]);

    await logRequestLifecycle(ports, descriptor({ statusCode: () => 201 }), async () => "ok");

    expect(entries[1]?.message).toContain("201");
    expect(entries[1]?.message).toContain("25");
  });

  it("returns the run's own result untouched", async () => {
    const { ports } = harness();

    await expect(logRequestLifecycle(ports, descriptor(), async () => ({ a: 1 }))).resolves.toEqual(
      {
        a: 1,
      },
    );
  });

  it("reads the status AFTER the run, not before", async () => {
    const { ports, entries } = harness();
    let status = 200;

    await logRequestLifecycle(ports, descriptor({ statusCode: () => status }), async () => {
      status = 404;
      return "ok";
    });

    expect(entries[1]?.message).toContain("404");
  });
});

describe("logRequestLifecycle — a request that throws", () => {
  it("still emits a completion line", async () => {
    const { ports, entries } = harness();

    await expect(
      logRequestLifecycle(ports, descriptor(), async () => {
        throw new Error("handler blew up");
      }),
    ).rejects.toThrow("handler blew up");

    expect(entries).toHaveLength(2);
  });

  it("does not swallow the error", async () => {
    const { ports } = harness();
    const boom = new Error("handler blew up");

    await expect(
      logRequestLifecycle(ports, descriptor(), async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);
  });

  it("logs the failure at error level", async () => {
    const { ports, entries } = harness();

    await logRequestLifecycle(ports, descriptor(), async () => {
      throw new Error("x");
    }).catch(() => undefined);

    expect(entries[1]?.level).toBe("error");
  });
});

describe("logRequestLifecycle — the level", () => {
  /*
    Progress lines are debug for every status: the request summary line carries
    the status-based level (info, debug for 404/422, error for 5xx).
  */
  it.each([200, 204, 301, 404, 422, 500, 503])(
    "writes both lines for status %i at debug",
    async (status) => {
      const { ports, entries } = harness();

      await logRequestLifecycle(ports, descriptor({ statusCode: () => status }), async () => "ok");

      expect(entries.map((entry) => entry.level)).toEqual(["debug", "debug"]);
    },
  );

  it("writes nothing for a completed request while http.log is off", async () => {
    config.set("http.log", false);
    const { ports, entries } = harness();

    await logRequestLifecycle(ports, descriptor(), async () => "ok");

    expect(entries).toEqual([]);
  });
});
