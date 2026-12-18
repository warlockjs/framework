/**
 * Request ids: the default is 32 random hex characters, `http.requestId` is
 * read once per process (until reset), and a custom generator or an inbound
 * header still win.
 */
import config from "@mongez/config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Request, resetRequestIdConfigForTests } from "./request";

function handled(headers: Record<string, string> = {}) {
  const request = new Request();

  request.setRequest({ method: "GET", url: "/", headers, query: {}, params: {} } as never);

  return request;
}

describe("request id generation", () => {
  beforeEach(() => {
    resetRequestIdConfigForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    config.set("http", undefined);
    resetRequestIdConfigForTests();
  });

  it("defaults to 32 hex characters, unique per request", () => {
    const ids = new Set(Array.from({ length: 50 }, () => handled().id));

    expect(ids.size).toBe(50);

    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/);
  });

  it("reads http.requestId once per process, not on every request", () => {
    config.set("http", { requestId: { generator: () => "from-generator" } });
    resetRequestIdConfigForTests();

    expect(handled().id).toBe("from-generator");

    // Later changes are not seen until the cache is reset.
    config.set("http", { requestId: { generator: () => "changed" } });

    expect(handled().id).toBe("from-generator");

    resetRequestIdConfigForTests();

    expect(handled().id).toBe("changed");
  });

  it("inherits a valid inbound header and honours a custom header name", () => {
    expect(handled({ "x-request-id": "client-id-1" }).id).toBe("client-id-1");

    config.set("http", { requestId: { header: "X-Correlation-Id" } });
    resetRequestIdConfigForTests();

    expect(handled({ "x-correlation-id": "corr-1" }).id).toBe("corr-1");
    expect(handled({ "x-request-id": "ignored" }).id).not.toBe("ignored");
  });

  it("ignores the header and the generator when disabled", () => {
    config.set("http", { requestId: { enabled: false, generator: () => "custom" } });
    resetRequestIdConfigForTests();

    expect(handled({ "x-request-id": "client-id-2" }).id).toMatch(/^[0-9a-f]{32}$/);
  });
});
