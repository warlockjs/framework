import type { Request } from "@warlock.js/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const configKey = vi.fn();
const resolveRequestUser = vi.fn();
const verdict = vi.fn();
const onceBooted = vi.fn();
const logWarn = vi.hoisted(() => vi.fn());

vi.mock("@warlock.js/core", async () => ({
  markAuthGuard: (await import("@warlock.js/core/src/router/unguarded-route-diagnostics"))
    .markAuthGuard,
  Application: { onceBooted: (...args: unknown[]) => onceBooted(...args) },
  config: { key: (...args: unknown[]) => configKey(...args) },
  t: (key: string) => key,
  resolveCsrfOriginVerdict: (...args: unknown[]) => verdict(...args),
}));
vi.mock("@warlock.js/logger", () => ({ log: { error: vi.fn(), debug: vi.fn(), warn: logWarn } }));
vi.mock("../services/resolve-request-user", () => ({
  resolveRequestUser: (...args: unknown[]) => resolveRequestUser(...args),
}));

import { pageSession, sessionMiddleware } from "./page-session";

const model = { id: 7 };

function buildRequest(
  cookies: Record<string, string> = {},
  authorizationValue = "",
  method = "GET",
) {
  return {
    method,
    authorizationValue,
    cookie: (name: string) => cookies[name],
    locals: {} as Record<string, unknown>,
  } as unknown as Request;
}

function response() {
  return { unauthorized: vi.fn(() => "401"), forbidden: vi.fn(() => "403") };
}

beforeEach(() => {
  vi.clearAllMocks();
  verdict.mockReturnValue({ allowed: true });
  configKey.mockImplementation((key: string, fallback?: unknown) =>
    key === "auth.defaultUserType" ? "user" : fallback,
  );
});

describe("pageSession", () => {
  it("throws at construction without project", () => {
    expect(() => pageSession({} as never)).toThrow(/project/);
  });

  it("returns null for a guest without touching the resolver", async () => {
    const session = pageSession({ project: (m: typeof model) => ({ id: m.id }) });

    expect(await session.resolve(buildRequest(), {} as never)).toBeNull();
    expect(resolveRequestUser).not.toHaveBeenCalled();
  });

  it("resolves a cookie with default names, renewal, user type and 30d maxAge", async () => {
    resolveRequestUser.mockResolvedValue(model);
    const session = pageSession({ project: (m: typeof model) => ({ id: m.id }) });
    const request = buildRequest({ access_token: "a" });

    expect(await session.resolve(request, {} as never)).toEqual({ model, user: { id: 7 } });
    expect(resolveRequestUser).toHaveBeenCalledWith(
      request,
      {},
      expect.objectContaining({
        tokenFrom: "cookie:access_token",
        refreshCredential: "cookie:refresh_token",
        renewalUserType: "user",
        allowedTypes: ["user"],
        maxAgeMs: 30 * 86_400_000,
      }),
    );
  });

  it("lets a present header win, with no renewal and no cookie fallback", async () => {
    resolveRequestUser.mockResolvedValue(null);
    const session = pageSession({ project: (m: typeof model) => m });
    const request = buildRequest({ access_token: "a" }, "Bearer x");

    expect(await session.resolve(request, {} as never)).toBeNull();
    expect(resolveRequestUser).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ tokenFrom: "header", refreshCredential: undefined }),
    );
  });

  it("projects once per request", async () => {
    resolveRequestUser.mockResolvedValue(model);
    const project = vi.fn((m: typeof model) => ({ id: m.id }));
    const session = pageSession({ project });
    const request = buildRequest({ access_token: "a" });

    await session.resolve(request, {} as never);
    await session.resolve(request, {} as never);

    expect(project).toHaveBeenCalledTimes(1);
  });

  it("honours a custom maxAge", async () => {
    resolveRequestUser.mockResolvedValue(model);
    const session = pageSession({ project: (m: typeof model) => m, maxAge: "1d" });

    await session.resolve(buildRequest({ access_token: "a" }), {} as never);

    expect(resolveRequestUser.mock.calls[0][2].maxAgeMs).toBe(86_400_000);
  });
});

describe("sessionMiddleware", () => {
  it("publishes required and optional guard metadata for core tooling", () => {
    for (const optional of [false, true]) {
      const middleware = sessionMiddleware({ userTypes: "user", optional });
      expect(Reflect.get(middleware, Symbol.for("warlock.auth"))).toEqual({
        required: !optional,
        sources: [{ cookie: "access_token" }, "header"],
        userTypes: ["user"],
      });
      expect(Reflect.get(middleware, Symbol.for("warlock.js.authGuard"))).toBe(!optional);
    }
  });

  it("sets the user for a signed-in cookie request", async () => {
    resolveRequestUser.mockResolvedValue(model);
    const request = buildRequest({ access_token: "a" });

    const result = await sessionMiddleware()({ request, response: response() } as never);

    expect(result).toBeUndefined();
    expect(request.locals.user).toBe(model);
  });

  it("rejects a guest with 401 unless optional", async () => {
    const res = response();

    expect(await sessionMiddleware()({ request: buildRequest(), response: res } as never)).toBe(
      "401",
    );
    expect(
      await sessionMiddleware({ optional: true })({
        request: buildRequest(),
        response: res,
      } as never),
    ).toBeUndefined();
  });

  it("403s a cookie POST from a foreign origin", async () => {
    verdict.mockReturnValue({ allowed: false, reason: "origin-mismatch" });

    const result = await sessionMiddleware()({
      request: buildRequest({ access_token: "a" }, "", "POST"),
      response: response(),
    } as never);

    expect(result).toBe("403");
    expect(resolveRequestUser).not.toHaveBeenCalled();
  });
});

describe("renewal user type", () => {
  const project = (m: typeof model) => ({ id: m.id });

  function configure(values: Record<string, unknown>) {
    configKey.mockImplementation((key: string, fallback?: unknown) => values[key] ?? fallback);
  }

  /** What the resolver is asked for on a request whose access cookie is gone. */
  async function resolverOptions(options: Partial<Parameters<typeof pageSession>[0]> = {}) {
    resolveRequestUser.mockResolvedValue(model);
    const session = pageSession({ project, ...options } as never);
    await session.resolve(buildRequest({ refresh_token: "r" }), {} as never);

    return resolveRequestUser.mock.calls[0]![2];
  }

  /** The warning is logged once per process, so each boot needs fresh modules. */
  async function boot(build: (session: typeof import("./page-session")) => void) {
    vi.resetModules();
    build(await import("./page-session"));

    for (const [listener] of onceBooted.mock.calls) listener();
  }

  it("renews for the sole configured type when nothing names one", async () => {
    configure({ "auth.userType": { client: {} } });

    expect(await resolverOptions()).toMatchObject({
      refreshCredential: "cookie:refresh_token",
      renewalUserType: "client",
    });
  });

  it("does not narrow the accepted types to the sole one", async () => {
    configure({ "auth.userType": { client: {} } });

    expect(await resolverOptions()).toMatchObject({ allowedTypes: [] });
    expect(
      Reflect.get(sessionMiddleware(), Symbol.for("warlock.auth")) as { userTypes: string[] },
    ).toMatchObject({ userTypes: [] });
  });

  it("renews for the sole type behind sessionMiddleware too", async () => {
    configure({ "auth.userType": { client: {} } });
    resolveRequestUser.mockResolvedValue(model);

    await sessionMiddleware()({
      request: buildRequest({ refresh_token: "r" }),
      response: response(),
    } as never);

    expect(resolveRequestUser.mock.calls[0]![2]).toMatchObject({ renewalUserType: "client" });
  });

  it("lets an explicit type and auth.defaultUserType win over the configured types", async () => {
    configure({ "auth.userType": { client: {} } });
    expect(await resolverOptions({ userTypes: "admin" })).toMatchObject({
      allowedTypes: ["admin"],
      renewalUserType: "admin",
    });

    resolveRequestUser.mockClear();
    configure({ "auth.userType": { user: {}, admin: {} }, "auth.defaultUserType": "admin" });
    expect(await resolverOptions()).toMatchObject({
      allowedTypes: ["admin"],
      renewalUserType: "admin",
    });
  });

  it("does not renew for an explicit list, even with a sole configured type", async () => {
    configure({ "auth.userType": { client: {} } });

    for (const userTypes of [[], ["client", "admin"]]) {
      resolveRequestUser.mockClear();
      expect(await resolverOptions({ userTypes })).toMatchObject({
        allowedTypes: userTypes,
        refreshCredential: undefined,
        renewalUserType: undefined,
      });
    }
  });

  it("does not renew with several types and warns once at boot, naming the setting", async () => {
    configure({ "auth.userType": { user: {}, admin: {} } });

    expect(await resolverOptions()).toMatchObject({
      allowedTypes: [],
      refreshCredential: undefined,
    });
    expect(logWarn).not.toHaveBeenCalled();

    onceBooted.mockClear();
    await boot((session) => {
      session.pageSession({ project });
      session.sessionMiddleware();
    });

    expect(logWarn).toHaveBeenCalledOnce();
    expect(String(logWarn.mock.calls[0]![2])).toMatch(/user, admin.*auth\.defaultUserType/);
  });

  it.each([
    ["renew: false", { renew: false }, {}],
    ["the header source only", { sources: ["header"] }, {}],
    ["explicit user types", { userTypes: ["user", "admin"] }, {}],
    ["a default user type", {}, { "auth.defaultUserType": "user" }],
    ["a sole user type", {}, { "auth.userType": { user: {} } }],
    ["refresh tokens turned off", {}, { "auth.refreshToken.enabled": false }],
  ])("stays silent with %s", async (_name, options, values) => {
    configure({ "auth.userType": { user: {}, admin: {} }, ...values });

    await boot((session) => session.pageSession({ project, ...options } as never));

    expect(logWarn).not.toHaveBeenCalled();
  });
});
