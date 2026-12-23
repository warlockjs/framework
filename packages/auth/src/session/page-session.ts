import {
  Application,
  config,
  markAuthGuard,
  t,
  type Middleware,
  type Request,
  type Response,
} from "@warlock.js/core";
import type { CookieDomainResolver } from "../contracts/types";
import { log } from "@warlock.js/logger";
import ms from "ms";
import {
  assertCsrfOriginAllowed,
  CsrfOriginMismatchError,
  requiresCsrfOriginCheck,
} from "../middleware/csrf-origin-check";
import { authConfig, warnOnce } from "../services/auth-config";
import { readAuthCookie } from "../services/auth-cookie-names";
import { resolveRequestUser } from "../services/resolve-request-user";
import { AuthErrorCodes } from "../utils/auth-error-codes";

/** Credential sources a session can be read from. */
export type SessionSource = "cookie" | "header";

/** Absolute family lifetime used when `session.maxAge` is not configured. */
const DEFAULT_SESSION_MAX_AGE = "30d";

/**
 * The seam web consumes. Declared here, not imported: web and auth never
 * depend on each other, and `pageSession()` satisfies web's `SessionResolver`
 * structurally.
 */
export type PageSessionResolver<TModel = unknown, TUser = unknown> = {
  resolve(request: Request, response: Response): Promise<{ model: TModel; user: TUser } | null>;
};

export type SessionResolverOptions = {
  /** Access cookie name. @default auth.cookie.name */
  cookie?: string;
  /** Refresh cookie name. @default auth.cookie.refreshName */
  refreshCookie?: string;
  /** Credential sources. A present Authorization header always wins. @default ["cookie", "header"] */
  sources?: SessionSource[];
  /** Renew an expired access cookie from the refresh cookie. Cookie source only. @default true */
  renew?: boolean;
  /**
   * Allowed user types. Renewal needs exactly one. When omitted,
   * `auth.defaultUserType` applies; without it every type is accepted and an app
   * with a single `auth.userType` entry renews for that type.
   * @default auth.defaultUserType
   */
  userTypes?: string | string[];
  /** Absolute family lifetime, an `ms` string or milliseconds. @default auth.session.maxAge, else "30d" */
  maxAge?: string | number;
  /** Refresh overlap window forwarded to renewal. */
  overlapMs?: number;
  /** Select a request-scoped Domain for renewed cookies; `undefined` keeps them host-only. */
  cookieDomain?: CookieDomainResolver;
};

export type PageSessionOptions<TModel, TUser> = SessionResolverOptions & {
  /** Model → wire projection. Required: a model never crosses the wire by default. */
  project: (model: TModel) => TUser | Promise<TUser>;
};

export type SessionMiddlewareOptions = SessionResolverOptions & {
  /** Let guests through with no user instead of a 401. @default false */
  optional?: boolean;
};

function resolveMaxAgeMs(maxAge: string | number | undefined): number {
  const raw = maxAge ?? config.key("auth.session.maxAge", DEFAULT_SESSION_MAX_AGE);
  const parsed = typeof raw === "number" ? raw : ms(raw as ms.StringValue);

  if (typeof parsed !== "number" || !Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(
      `session.maxAge: ${JSON.stringify(raw)} is not a valid ms duration — use a positive duration such as "30d".`,
    );
  }

  return parsed;
}

function resolveUserTypes(value: string | string[] | undefined): string[] {
  if (value !== undefined) return Array.isArray(value) ? value : [value];

  const configured = config.key("auth.defaultUserType");

  return configured ? [configured as string] : [];
}

/** The one user type a renewal may mint a session for, if it is known. */
function resolveRenewalUserType(
  configured: string | string[] | undefined,
  allowedTypes: string[],
): string | undefined {
  // The implied type only selects what to renew. It is not added to
  // `allowedTypes`, so no session accepted without it is refused because of it.
  if (configured === undefined) return authConfig.impliedUserType();

  return allowedTypes.length === 1 ? allowedTypes[0] : undefined;
}

/** Say at boot that sessions will end with the access token, and which setting fixes it. */
function warnWhenRenewalHasNoUserType(): void {
  if (!authConfig.refreshToken.enabled() || authConfig.impliedUserType()) return;

  const userTypes = authConfig.userTypes();

  if (userTypes.length < 2) return;

  warnOnce(
    "session.renewalUserType",
    `Sessions are not renewed: auth.userType has several types (${userTypes.join(", ")}) and none is ` +
      "chosen, so users are signed out when the access token expires. Set auth.defaultUserType, or " +
      "pass one type as `userTypes` to pageSession() / sessionMiddleware(). Pass `renew: false` if " +
      "this is intended.",
  );
}

/**
 * The shared "credential → model" step behind `pageSession` and
 * `sessionMiddleware`. Resolved once per request through
 * `resolveRequestUser`'s single-flight memo.
 */
function createModelResolver(options: SessionResolverOptions) {
  const sources = options.sources?.length ? options.sources : (["cookie", "header"] as const);
  const useHeader = sources.includes("header");
  const useCookie = sources.includes("cookie");
  const renew = options.renew ?? true;

  // Resolvers are built inside config files, before every config file is loaded.
  if (renew && useCookie && options.userTypes === undefined) {
    Application.onceBooted(warnWhenRenewalHasNoUserType);
  }

  const resolveModel = async (
    request: Request,
    response: Response,
  ): Promise<{ model: unknown; source: "header" | "cookie" } | null> => {
    const accessName = options.cookie ?? authConfig.cookie.name();
    const refreshName = options.refreshCookie ?? authConfig.cookie.refreshName();
    // A present Authorization header wins and never falls back to the cookie.
    const headerWins = useHeader && Boolean(request.authorizationValue);

    if (!headerWins && !useCookie) return null;

    // Cheap guest path: nothing to decode, so nothing is marked auth-derived.
    const hasCookie =
      Boolean(readAuthCookie(request, accessName)) || Boolean(readAuthCookie(request, refreshName));

    if (!headerWins && !hasCookie) return null;

    const allowedTypes = resolveUserTypes(options.userTypes);
    const renewalUserType = resolveRenewalUserType(options.userTypes, allowedTypes);
    const canRenew = !headerWins && renew && Boolean(renewalUserType);

    const model = await resolveRequestUser(request, response, {
      tokenFrom: headerWins ? "header" : `cookie:${accessName}`,
      refreshCredential: canRenew ? `cookie:${refreshName}` : undefined,
      overlapMs: options.overlapMs,
      maxAgeMs: resolveMaxAgeMs(options.maxAge),
      allowedTypes,
      renewalUserType,
      cookieDomain: options.cookieDomain ?? authConfig.cookie.cookieDomain(),
    });

    if (!model) return null;

    request.locals.user = model;

    return { model, source: headerWins ? "header" : "cookie" };
  };

  return resolveModel;
}

/**
 * Session resolver for pages: cookie-or-header credential, reactive renewal,
 * one resolution per request. Plug it into `web.session`.
 *
 * @example
 * export default { session: pageSession({ project: (user: User) => userResource(user) }) };
 */
export function pageSession<TModel = unknown, TUser = unknown>(
  options: PageSessionOptions<TModel, TUser>,
): PageSessionResolver<TModel, TUser> {
  if (typeof options?.project !== "function") {
    throw new Error(
      "pageSession requires a `project(model)` function: a model never crosses the wire by default.",
    );
  }

  const resolveModel = createModelResolver(options);
  const projections = new WeakMap<object, Promise<unknown>>();

  return {
    async resolve(request, response) {
      const resolved = await resolveModel(request, response);

      if (!resolved) return null;

      const model = resolved.model as TModel;
      let projected = projections.get(request as object);

      if (!projected) {
        projected = Promise.resolve(options.project(model));
        projections.set(request as object, projected);
      }

      return { model, user: (await projected) as TUser };
    },
  };
}

/**
 * Middleware for cookie API routes over the same resolver as `pageSession`.
 * A cookie-authenticated unsafe request must pass the Origin/Referer check
 * (renewal can mint cookies, so it runs even when the access cookie is gone).
 * Guests get a 401 unless `optional`. The user lands on `request.locals.user`.
 */
export function sessionMiddleware(options: SessionMiddlewareOptions = {}): Middleware {
  const resolveModel = createModelResolver(options);
  const sources = options.sources?.length ? options.sources : ["cookie", "header"];

  const middleware: Middleware = async ({ request, response }) => {
    const headerWins = sources.includes("header") && Boolean(request.authorizationValue);

    if (!headerWins && requiresCsrfOriginCheck("cookie:x", request.method)) {
      const accessName = options.cookie ?? authConfig.cookie.name();
      const refreshName = options.refreshCookie ?? authConfig.cookie.refreshName();

      if (readAuthCookie(request, accessName) || readAuthCookie(request, refreshName)) {
        try {
          assertCsrfOriginAllowed(request);
        } catch (error) {
          if (!(error instanceof CsrfOriginMismatchError)) throw error;

          // A client error any cross-site page can trigger: debug, not error.
          log.debug("http", "auth", error);

          return response.forbidden({
            error: t("auth.errors.csrfOriginMismatch"),
            errorCode: AuthErrorCodes.CsrfOriginMismatch,
          });
        }
      }
    }

    const resolved = await resolveModel(request, response);

    if (resolved || options.optional) return;

    return response.unauthorized({
      error: t("auth.errors.unauthorized"),
      errorCode: AuthErrorCodes.Unauthorized,
    });
  };
  Object.defineProperty(middleware, Symbol.for("warlock.auth"), {
    value: Object.freeze({
      sources: Object.freeze(
        sources.map((source) =>
          source === "header"
            ? "header"
            : Object.freeze({ cookie: options.cookie ?? authConfig.cookie.name() }),
        ),
      ),
      userTypes: Object.freeze([...resolveUserTypes(options.userTypes)]),
      required: options.optional !== true,
    }),
    enumerable: false,
  });
  return markAuthGuard(middleware, options.optional !== true);
}
