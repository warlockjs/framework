import { type ChildModel } from "@warlock.js/cascade";
import type { Request } from "@warlock.js/core";
import { type Algorithm } from "fast-jwt";
import type { AccessToken } from "../models/access-token";
import type { Auth } from "../models/auth.model";
import type { OneTimeToken } from "../models/one-time-token";
import type { OtpConfig, PasskeysConfig, ProvidersConfig } from "./providers";
import type { RefreshToken } from "../models/refresh-token";

/**
 * Symbol to indicate no expiration for tokens
 * Use this when you explicitly want tokens to never expire
 *
 * @example
 * ```typescript
 * // src/config/auth.ts
 * import { NO_EXPIRATION, type AuthConfigurations } from "@warlock.js/auth";
 *
 * const authConfigurations: AuthConfigurations = {
 *   accessToken: {
 *     secret: env("JWT_SECRET"),
 *     expiresIn: NO_EXPIRATION,  // Token expires within 100 years
 *   },
 * };
 *
 * export default authConfigurations;
 * ```
 */
export const NO_EXPIRATION = "100y";

/**
 * Behavior when logout is called without a refresh token
 * - "revoke-all": Revoke all refresh tokens for the user (secure default)
 * - "error": Return an error requiring the refresh token
 */
export type LogoutWithoutTokenBehavior = "revoke-all" | "error";

/** The single request credential source an auth middleware instance accepts. */
export type TokenFrom = "header" | `cookie:${string}`;

/** One explicitly named credential location accepted by auth middleware. */
export interface AuthCredentialDescriptor {
  source: "header" | "cookie";
  key?: string;
}

/** Cookie credential and bounded duplicate window for automatic renewal. */
export interface AuthRefreshCredentialDescriptor extends AuthCredentialDescriptor {
  /** Milliseconds; the service clamps this to the 0â€“10 second range (default 5 seconds). */
  overlapMs?: number;
}

/** Per-route authentication behavior for the object middleware overload. */
export interface AuthMiddlewareOptions extends Partial<AuthCredentialDescriptor> {
  optional?: boolean;
  /**
   * Accept both a header and a cookie credential (at most one of each).
   * Precedence is fixed and independent of array order: a present
   * `Authorization` header wins, an invalid header rejects and never falls back
   * to the cookie, and renewal plus the CSRF Origin check apply only when the
   * cookie is the credential actually used. Cannot be combined with `source`.
   */
  sources?: AuthCredentialDescriptor[];
  /** Opt-in automatic renewal credential. Cookie sources only. */
  refresh?: AuthRefreshCredentialDescriptor;
  redirect?: { to: string; returnUrlParam?: string };
}

/** How a user is being authenticated when `auth.canAuthenticate` runs. */
export type AuthenticationMethod =
  | "password"
  | "otp"
  | "passkey"
  | "oauth"
  /** A bearer/cookie access token on a request, or tokens issued for a user directly. */
  | "token"
  /** A refresh token exchanged for a new pair, or automatic session renewal. */
  | "refresh"
  /** An app calling `completeLogin()` after its own verification. */
  | "custom";

/** What `auth.canAuthenticate` receives next to the user. */
export type AuthenticationContext = {
  /** The request being served; absent where the call site has none (for example a refresh by token string). */
  request?: Request;
  /** The method that is authenticating the user. */
  via: AuthenticationMethod;
};

/**
 * Application policy that decides whether a resolved user may authenticate.
 * The optional second argument says how and, where one exists, on which request.
 */
export type CanAuthenticate = (
  user: Auth,
  context?: AuthenticationContext,
) => boolean | Promise<boolean>;

/** Result of `authService.verifyCredentials()`. */
export type CredentialsVerification<UserType extends Auth = Auth> =
  /** Account found, password right and allowed to authenticate. */
  | { type: "ok"; user: UserType }
  /** Unknown account or wrong password. */
  | { type: "invalid" }
  /** Password right, but `auth.canAuthenticate` refuses the account. */
  | { type: "refused"; user: UserType };

/** Password credentials plus the application-defined identity fields. */
export type AuthCredentials = Record<string, unknown> & {
  password: string;
};

/**
 * Rewrites the identity fields of a login (everything except `password`)
 * before the user lookup.
 */
export type NormalizeCredentials = (
  identifiers: Omit<AuthCredentials, "password">,
) => Omit<AuthCredentials, "password">;

/**
 * Access-token configuration.
 *
 * `secret` may also be supplied via the deprecated `jwt.secret` (resolved by a
 * backward-compatible shim); one of the two is required at runtime.
 */
export type AccessTokenConfig = {
  /**
   * Override the persisted access-token model — extend {@link AccessToken} to
   * add columns (e.g. a tenant key) or rename them, then register the subclass
   * here. Defaults to the package's `AccessToken`.
   */
  model?: typeof AccessToken;
  /**
   * Secret used to sign access tokens.
   */
  secret?: string;
  /**
   * Retired access-token secrets, newest first. Tokens signed with one of them
   * still verify; new tokens are always signed with `secret`. Remove an entry
   * once every token signed with it has expired.
   */
  previousSecrets?: string[];
  /**
   * JWT algorithm.
   * @default "HS256"
   */
  algorithm?: Algorithm;
  /**
   * Access-token lifetime — a duration string `ms` parses to a **positive**
   * number of milliseconds. A value `ms` cannot parse (`"30dayz"`), a
   * non-positive one (`"0d"`), or a bare number throws naming this key on the
   * first token issue: each of them would otherwise sign a token with no `exp`
   * claim at all.
   * @example "1h" or NO_EXPIRATION
   * @default "1h"
   */
  expiresIn?: string;
  /**
   * Issuer (`iss` claim) stamped on every access and refresh token this app
   * signs, and required on every token it accepts. Set it when several apps
   * or services share a signing secret, so a token minted by one is refused
   * by the others. Unset (the default) ⇒ no `iss` is stamped or checked.
   *
   * Tokens signed before it was set carry no `iss` and are refused once it is
   * set, so every signed-in user signs in again once.
   * @example "https://api.example.com"
   */
  issuer?: string;
  /**
   * Audience (`aud` claim) stamped on every token this app signs, and
   * required on every token it accepts (a token matches when its `aud`
   * includes one of the values). Unset (the default) ⇒ no `aud` is stamped or
   * checked. Like `issuer`, setting it signs everyone out once.
   * @example "web-app"
   */
  audience?: string | string[];
};

/**
 * Refresh-token configuration.
 */
export type RefreshTokenConfig = {
  /**
   * Override the persisted refresh-token model — extend {@link RefreshToken}.
   * Defaults to the package's `RefreshToken`.
   */
  model?: typeof RefreshToken;
  /**
   * Enable refresh tokens.
   * @default true
   */
  enabled?: boolean;
  /**
   * Separate secret for refresh tokens (recommended for security). Falls back
   * to the access-token secret when omitted.
   */
  secret?: string;
  /**
   * Retired refresh-token secrets. Tokens signed with one of them still
   * verify; new tokens are always signed with `secret`. When no refresh
   * `secret` is set, the retired access-token secrets apply to refresh tokens
   * too.
   */
  previousSecrets?: string[];
  /**
   * Refresh-token lifetime — a duration string `ms` parses to a **positive**
   * number of milliseconds; an unusable value throws naming this key on issue
   * (see {@link AccessTokenConfig.expiresIn}).
   * @example "7d" or "1w"
   * @default "7d"
   */
  expiresIn?: string;
  /**
   * Rotate the refresh token on each use (old token revoked, replay detected).
   * @default true
   */
  rotation?: boolean;
  /**
   * Maximum active refresh tokens per user; the oldest are revoked past it.
   * @default 5
   */
  maxPerUser?: number;
  /**
   * Behavior when logout is called without a refresh token.
   * @default "revoke-all"
   */
  logoutWithoutToken?: LogoutWithoutTokenBehavior;
  /**
   * How a login renewal, refresh or logout is tried again when the database
   * refuses it because another one ran at the same moment.
   */
  conflictRetry?: ConflictRetryConfig;
};

/**
 * Retries for a token-family transaction the database refused because of a
 * concurrent one (PostgreSQL serialization failure or deadlock). Before each
 * retry it waits a random time between 0 and a limit that starts at
 * `initialDelayMs` and doubles up to `maxDelayMs`. When every attempt
 * conflicts, the request answers `503` and the session stays valid. Read once
 * per process.
 */
export type ConflictRetryConfig = {
  /** Attempts in total, the first one included; `1` turns retries off. @default 8 */
  attempts?: number;
  /** Longest wait before the first retry, in milliseconds. @default 10 */
  initialDelayMs?: number;
  /** Longest wait before any retry, in milliseconds. @default 250 */
  maxDelayMs?: number;
};

/**
 * Legacy JWT configuration shape. Still honored by the resolver shim with a
 * deprecation warning.
 *
 * @deprecated Use the top-level `accessToken` / `refreshToken` blocks.
 */
export type LegacyJwtConfig = {
  secret?: string;
  algorithm?: Algorithm;
  expiresIn?: string;
  refresh?: {
    secret?: string;
    enabled?: boolean;
    expiresIn?: string;
    rotation?: boolean;
    maxPerUser?: number;
    logoutWithoutToken?: LogoutWithoutTokenBehavior;
  };
};

/**
 * Page-route auth-failure behavior. When a guarded PAGE route (a React-SSR page,
 * `route.isPage`) rejects a logged-out browser, this decides whether it redirects
 * to a login page instead of returning the API-style JSON 401.
 *
 * Read at runtime through `authConfig.pageAuth` (`auth.pageAuth.*`). API routes
 * always keep the JSON 401 contract regardless of this setting.
 */
export type PageAuthConfig = {
  /**
   * Login path a guarded page route redirects a logged-out browser to (e.g.
   * `"/login"`). Unset ⇒ page-route auth failures keep the JSON 401, so the
   * behavior is opt-in and backward-compatible.
   */
  loginPath?: string;
  /**
   * Query parameter the redirect carries the originally-requested path in, so
   * the login flow can send the user back where they were headed.
   * @default "returnUrl"
   */
  returnUrlParam?: string;
};

/**
 * Data every email-verification / password-reset notification receives.
 */
export type OneTimeTokenNotificationData = {
  /** The raw token — the only place it exists; only its SHA-256 hash is stored. */
  token: string;
  /** When the token stops working. */
  expiresAt: Date;
  /** The link built by `auth.verification.url` / `auth.passwordReset.url`, when configured. */
  url?: string;
};

/**
 * Anything auth can deliver a token through — a `defineNotification(...)`
 * result satisfies it, as does any object with a compatible `send`.
 */
export type AuthNotification = {
  send: (to: Auth, data: OneTimeTokenNotificationData) => unknown;
};

/** Builds the link a token notification points at. */
export type OneTimeTokenUrlBuilder = (token: string, user: Auth) => string;

/** Persists a new plaintext password for a user during a password reset. */
export type PasswordSetter = (user: Auth, plainPassword: string) => void | Promise<void>;

/**
 * Email-verification configuration (`auth.verification`).
 */
export type EmailVerificationConfig = {
  /**
   * Token lifetime — a positive `ms` duration string.
   * @default "24h"
   */
  expiresIn?: string;
  /**
   * User attribute stamped with the verification `Date`. Declare it in the
   * user schema (e.g. `emailVerifiedAt: v.date().optional()`).
   * @default "emailVerifiedAt"
   */
  field?: string;
  /** Replace the default verification email. */
  notification?: AuthNotification;
  /** Build the verification link passed to the notification as `url`. */
  url?: OneTimeTokenUrlBuilder;
};

/**
 * Password-reset configuration (`auth.passwordReset`).
 */
export type PasswordResetConfig = {
  /**
   * Token lifetime — a positive `ms` duration string.
   * @default "60m"
   */
  expiresIn?: string;
  /**
   * User attribute `requestPasswordReset` looks the account up by.
   * @default "email"
   */
  identifierField?: string;
  /** Replace the default reset email. */
  notification?: AuthNotification;
  /** Build the reset link passed to the notification as `url`. */
  url?: OneTimeTokenUrlBuilder;
  /**
   * Persist the new password yourself. By default auth saves a hash made by
   * the same `hashPassword` login verifies against, and falls back to the
   * plaintext when the model hashes on save (`useHashedPassword()`), checking
   * the stored value with `verifyPassword` either way.
   */
  setPassword?: PasswordSetter;
  /**
   * Wait for the reset notification before `requestPasswordReset` resolves,
   * so a delivery error reaches the caller. Off by default: the notification
   * is sent in the background, so the response time does not reveal whether
   * the account exists. A background failure is logged and emitted as
   * `password.resetDeliveryFailed`.
   * @default false
   */
  awaitDelivery?: boolean;
};

/**
 * One-time token storage configuration (`auth.oneTimeToken`).
 */
export type OneTimeTokenConfig = {
  /** Override the persisted model — extend {@link OneTimeToken}. */
  model?: typeof OneTimeToken;
};

/**
 * Browser session configuration (`auth.session`), read by `pageSession()` and
 * `sessionMiddleware()`.
 */
export type SessionConfig = {
  /**
   * Absolute lifetime of a session, an `ms` string or milliseconds. Renewal
   * never extends a session past it; a `maxAge` passed to the call wins.
   * @default "30d"
   */
  maxAge?: string | number;
};

export type AuthConfigurations = {
  /**
   * Define all user types — maps a user-type slug to its `Auth` model class so
   * tokens and the middleware can resolve the right model.
   */
  userType: {
    [userType: string]: ChildModel<Auth>;
  };
  /** Default user type used by `authMiddleware()` and options-only overloads. */
  defaultUserType?: string;
  /**
   * Decide whether a resolved user may authenticate or receive new tokens.
   * @default () => true
   */
  canAuthenticate?: CanAuthenticate;
  /**
   * How login identifiers are normalized before the user lookup. Default:
   * string values are trimmed and the `email` field is lower-cased, so
   * `" Sara@x.io"` finds the account stored as `sara@x.io`. If that finds no
   * user and the normalized value differs from what was sent (trimmed), the
   * lookup is retried once with the value as sent, so rows stored with capitals
   * keep working. Pass a function to normalize your own way (the retry still
   * applies), or `false` for exact matching.
   *
   * The login throttle buckets `email` by trimmed, lower-cased value either way.
   * @default trim string values, lower-case `email`
   */
  normalizeCredentials?: false | NormalizeCredentials;
  /**
   * Store only a SHA-256 digest of each access and refresh token in the
   * database, never the token itself, so a copy of the token tables (a
   * backup, a replica, a read-only injection) cannot be replayed as a login.
   *
   * No migration is needed: the digest goes in the existing `token` column,
   * and lookups accept both forms, so rows issued before the switch keep
   * working until they expire, and turning it off again signs no one out.
   * A row loaded from storage no longer carries its raw token; a freshly
   * issued one exposes it as `row.plainToken`.
   * @default false
   */
  hashTokensAtRest?: boolean;
  /**
   * After a successful password login, replace a stored hash made with another
   * algorithm or cost than `encryption.password` now asks for (a raised bcrypt
   * `salt`, or a switch to the `"scrypt"` driver) with a fresh one. A failure
   * to save is logged and never fails the login. Set `false` to keep hashes as
   * they are.
   * @default true
   */
  rehashPasswords?: boolean;
  /**
   * Access-token configuration (secret, expiry, algorithm, model override).
   */
  accessToken?: AccessTokenConfig;
  /**
   * Refresh-token configuration (rotation, lifetime, cap, model override).
   */
  refreshToken?: RefreshTokenConfig;
  /**
   * Page-route auth-failure behavior — set `loginPath` to redirect a logged-out
   * browser on a guarded PAGE route to a login page instead of the JSON 401.
   * Opt-in; API routes are unaffected. Read via `authConfig.pageAuth`.
   */
  pageAuth?: PageAuthConfig;
  /**
   * Cookie auth session config — read by `authService.setAuthCookie` /
   * `clearAuthCookie`. Opt-in: unset ⇒ the helpers fall back to their own
   * defaults (`name: "access_token"`, `path: "/"`).
   */
  cookie?: CookieAuthConfig;
  /**
   * Browser session config: how long a renewed session may live in total.
   */
  session?: SessionConfig;
  /**
   * CSRF Origin-check config for cookie-authenticated unsafe-method requests.
   */
  csrf?: CsrfConfig;
  /**
   * Email verification — token lifetime, verified field, notification override.
   */
  verification?: EmailVerificationConfig;
  /**
   * Password reset — token lifetime, lookup field, notification and password-writer overrides.
   */
  passwordReset?: PasswordResetConfig;
  /**
   * One-time token (verification / reset) storage — model override.
   */
  oneTimeToken?: OneTimeTokenConfig;
  /**
   * Redirect login providers (`google`, `custom`) and account-linking policy.
   */
  providers?: ProvidersConfig;
  /**
   * Passkey (WebAuthn) relying-party settings. Requires `@simplewebauthn/server`.
   */
  passkeys?: PasskeysConfig;
  /**
   * Phone one-time-code login — channel, lifetime, attempts, delivery.
   */
  otp?: OtpConfig;
  /**
   * @deprecated Use `accessToken` / `refreshToken`. Read via a backward-compatible shim.
   */
  jwt?: LegacyJwtConfig;
};

export type AccessTokenOutput = {
  /**
   * JWT Token
   */
  token: string;
  /**
   * Exprie time in ISO format UTC time
   */
  expiresAt: string;
};

/**
 * Token pair returned after login or token refresh
 */
export type TokenPair = {
  /**
   * JWT access token (short-lived)
   */
  accessToken: AccessTokenOutput;
  /**
   * JWT refresh token (long-lived)
   */
  refreshToken?: AccessTokenOutput;
};

/**
 * Device information for session tracking
 */
export type DeviceInfo = {
  /**
   * User agent string from request
   */
  userAgent?: string;
  /**
   * Client IP address
   */
  ip?: string;
  /**
   * Optional device identifier
   */
  deviceId?: string;
  /**
   * Token family ID (for rotation tracking)
   * @internal
   */
  familyId?: string;
  /**
   * Access token payload
   */
  payload?: Record<string, unknown>;
};

export type LoginResult<UserType extends Auth> = {
  user: UserType;
  tokens: TokenPair;
};

/** Selects a cookie Domain for one request; return `undefined` for a host-only cookie. */
export type CookieDomainResolver = (request: Request) => string | undefined;

/**
 * Configuration for the cookie an app opts into via `authService.setAuthCookie`
 * / `clearAuthCookie` and reads back with `authMiddleware([], "cookie:<name>")`.
 * Attribute flags (`httpOnly` / `sameSite` / `secure`) are deliberately NOT
 * configurable here — they come from core's `secureCookieDefaults()`, the
 * same floor every `response.cookie()` call gets, so a cookie auth session can
 * never be weakened to a laxer policy than the framework default.
 */
export type CookieAuthConfig = {
  /**
   * Cookie name `setAuthCookie`/`clearAuthCookie` write and clear, and that a
   * `cookie:<name>` token source must match to read it back.
   * @default "access_token"
   */
  name?: string;
  /**
   * Cookie name the session helpers write and clear for the refresh token.
   * @default "refresh_token"
   */
  refreshName?: string;
  /**
   * Cookie `Path` attribute.
   * @default "/"
   */
  path?: string;
  /** Select a request-scoped Domain; `undefined` keeps the cookie host-only. */
  cookieDomain?: CookieDomainResolver;
  /**
   * Write the auth cookies under a `__Host-` name prefix (`__Host-access_token`,
   * `__Host-refresh_token`). Browsers accept such a cookie only when it is
   * Secure, has `Path=/` and no `Domain`, so a subdomain or a plain-HTTP page
   * cannot plant or overwrite the session cookie. Requires `path: "/"` and no
   * `cookieDomain`; a write that breaks either rule throws naming the setting.
   *
   * While switching, the unprefixed cookie is still read (so signed-in users
   * stay signed in) and both names are cleared on logout.
   * @default false
   */
  hostPrefix?: boolean;
};

/**
 * CSRF Origin-check configuration. Read via
 * `authConfig.csrf.allowedOrigins()`.
 */
export type CsrfConfig = {
  /**
   * Extra origins allowed on a cookie-authenticated unsafe-method request,
   * in addition to the request's own origin.
   * @default []
   */
  allowedOrigins?: string[];
};

/**
 * Per-call overrides for {@link AuthService.setAuthCookie}. Anything omitted
 * falls back to `auth.cookie.*` config, then the package default. Cookie
 * *attribute* flags (`httpOnly`/`sameSite`/`secure`) are never settable here —
 * see {@link CookieAuthConfig}.
 */
export type SetAuthCookieOptions = {
  /** Cookie name; defaults to `auth.cookie.name` (package default `"access_token"`). */
  name?: string;
  /** Cookie `Path`; defaults to `auth.cookie.path` (package default `"/"`). */
  path?: string;
  /** Cookie `Domain` attribute. Omit for a host-only cookie. */
  domain?: string;
  /**
   * `Max-Age`, in seconds. Overrides the expiry `setAuthCookie` would
   * otherwise derive from an `AccessTokenOutput`'s `expiresAt`. Passing a
   * bare token string with no `maxAge` produces a session cookie (cleared
   * when the browser closes).
   */
  maxAge?: number;
};

/** Per-call overrides for {@link AuthService.clearAuthCookie}. */
export type ClearAuthCookieOptions = {
  /** Cookie name; defaults to `auth.cookie.name` (package default `"access_token"`). */
  name?: string;
  /** Cookie `Path`; defaults to `auth.cookie.path` (package default `"/"`). Must match the `Path` the cookie was set with. */
  path?: string;
};
