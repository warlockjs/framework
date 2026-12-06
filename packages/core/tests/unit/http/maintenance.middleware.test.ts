import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Request } from "../../../src/http/request";
import { makeCtx } from "../../test-support/make-ctx";

/**
 * Unit coverage for the maintenance middleware focused on the allowlist
 * matching. The request doubles are real `Request` objects over a raw URL, so
 * `request.path` is the pathname alone and "/webhooks/stripe?sig=..." matches
 * the exact "/webhooks/stripe" entry.
 *
 * We mock `@mongez/config` (to flip maintenance on + seed the allowlist) and
 * the `t` translator helper so the middleware can run without booting the app
 * context.
 */
const configStore: Record<string, unknown> = {};

vi.mock("@mongez/config", () => ({
  default: {
    get: (key: string, fallback?: unknown) => (key in configStore ? configStore[key] : fallback),
  },
}));

vi.mock("../../../src/http/middleware/inject-request-context", () => ({
  t: (keyword: string) => keyword,
}));

type FakeResponse = {
  header: ReturnType<typeof vi.fn>;
  serviceUnavailable: ReturnType<typeof vi.fn>;
};

function makeResponse(): FakeResponse {
  const response: FakeResponse = {
    header: vi.fn(() => response),
    serviceUnavailable: vi.fn(() => "SERVICE_UNAVAILABLE"),
  };

  return response;
}

function makeRequest(url: string) {
  const request = new Request();

  request.baseRequest = { url, headers: {} } as never;

  return request;
}

describe("maintenanceMiddleware", () => {
  let maintenanceMiddleware: typeof import("../../../src/http/middleware/maintenance.middleware").maintenanceMiddleware;

  beforeEach(async () => {
    for (const key of Object.keys(configStore)) {
      delete configStore[key];
    }
    ({ maintenanceMiddleware } =
      await import("../../../src/http/middleware/maintenance.middleware"));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("passes through when maintenance is disabled", () => {
    configStore["http.maintenance.enabled"] = false;

    const middleware = maintenanceMiddleware();
    const response = makeResponse();

    const result = middleware(makeCtx({ request: makeRequest("/anything"), response }));

    expect(result).toBeUndefined();
    expect(response.serviceUnavailable).not.toHaveBeenCalled();
  });

  it("503s a non-allowlisted path when maintenance is enabled", () => {
    configStore["http.maintenance.enabled"] = true;

    const middleware = maintenanceMiddleware({ allowlist: ["/health"] });
    const response = makeResponse();

    middleware(makeCtx({ request: makeRequest("/api/orders"), response }));

    expect(response.serviceUnavailable).toHaveBeenCalledTimes(1);
  });

  it("allowlists an exact path even when it carries a query string", () => {
    configStore["http.maintenance.enabled"] = true;

    const middleware = maintenanceMiddleware({ allowlist: ["/webhooks/stripe"] });
    const response = makeResponse();

    const result = middleware(
      makeCtx({ request: makeRequest("/webhooks/stripe?sig=abc&t=123"), response }),
    );

    expect(result).toBeUndefined();
    expect(response.serviceUnavailable).not.toHaveBeenCalled();
  });

  it("still matches a prefix allowlist entry after stripping the query", () => {
    configStore["http.maintenance.enabled"] = true;

    const middleware = maintenanceMiddleware({ allowlist: ["/admin/*"] });
    const response = makeResponse();

    const result = middleware(makeCtx({ request: makeRequest("/admin/users?page=2"), response }));

    expect(result).toBeUndefined();
    expect(response.serviceUnavailable).not.toHaveBeenCalled();
  });
});
