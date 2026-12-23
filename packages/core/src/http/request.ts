import { colors } from "@mongez/copper";
import { readRawBody } from "./raw-body";
import events from "@mongez/events";
import { trans, transFrom } from "@mongez/localization";
import { except, get, only, set, unset } from "@mongez/reinforcements";
import { isEmpty } from "@mongez/supportive-is";
import { markRawInput as markObjectAsRawInput } from "@warlock.js/cascade";
import type { LogLevel } from "@warlock.js/logger";
import { log } from "@warlock.js/logger";
import { environment } from "../utils/environment";
import { BaseValidator, v } from "@warlock.js/seal";
import type { FastifyRequest } from "fastify";
import { randomFillSync, randomUUID } from "node:crypto";
import { type IncomingHttpHeaders } from "node:http2";
import { config } from "../config/config-getter";
import { LOCALE_COOKIE_NAME, LOCALE_PREFERENCE_COOKIE_NAME } from "../config/locale-configuration";
import type { Middleware, Route } from "../router";
import { resolveRouteValidation } from "../router/resolve-route-validation";
import { armRequestSummary, phaseLogLevel } from "./request-phase-log";
import { onResponseClose } from "./response-close";
import { validateAll } from "../validation/validateAll";
import { HttpErrorCodes } from "./error-codes";
import { CookieJarUnavailableError } from "./errors";
import { createRequestRefusal } from "./request-refusal";
import { createRequestStore } from "./middleware/inject-request-context";
import { buildRequestLogSnapshot, type RequestLogSnapshot } from "./request-log-snapshot";
import { Response } from "./response";
import { buildTracingContext, deriveTraceId, dispatchPhase, isTracingEnabled } from "./tracing";
import { hasReportedRequestError, tagRequestError } from "./report-request-error";
import { getRequestSettings, resetRequestSettingsForTests } from "./request-settings";
import { resolveClientIp } from "./trusted-proxy";
import type {
  DecodedAccessToken,
  HttpConfigurations,
  PartialMiddleware,
  RequestEvent,
  RequestLocals,
} from "./types";
import { UploadedFile } from "./uploaded-file";

type StandardHeaders = {
  // copy every declared property from http.IncomingHttpHeaders
  // but remove index signatures
  [
    K in keyof IncomingHttpHeaders as string extends K ? never : number extends K ? never : K
  ]: IncomingHttpHeaders[K];
};

type HeaderKeys = keyof StandardHeaders;

/** Options for `request.cookie()` and `request.signedCookie()`. */
export type RequestCookieOptions = {
  /**
   * Parse a value that is valid JSON (`true`), or return the raw string
   * (`false`).
   *
   * @default true (or `http.cookies.json`)
   */
  json?: boolean;
};

/**
 * The array marker removed from the end of a key: a `[` followed by one or
 * more `]`. A literal, so no pattern is compiled per input key.
 */
const TRAILING_ARRAY_MARKER = /\[\]+$/;

/**
 * The middleware list resolved for each route, with the `http.middleware`
 * object and the list lengths it was resolved from.
 */
const resolvedMiddlewares = new WeakMap<
  object,
  {
    configured: unknown;
    routeMiddleware: unknown;
    globalCount: number;
    routeCount: number;
    list: Middleware[];
  }
>();

let requestOnWarned = false;

/**
 * `request.on()` subscribes to the process-wide event bus, so a listener
 * added while handling one request stays for the life of the process and runs
 * for every later request. Said once per process.
 */
function warnRequestOnDeprecated(): void {
  if (requestOnWarned) return;

  requestOnWarned = true;

  log.warn(
    "request",
    "on",
    "request.on() is deprecated: it subscribes to the process-wide event bus, so the listener " +
      "is never removed and runs for every later request, not just this one. Subscribe once at " +
      'module scope instead: events.subscribe("request.<event>", callback) from ' +
      '"@mongez/events" (the request is the last argument).',
  );
}

/**
 * Bytes of one CSP nonce: 128 bits, as the CSP spec recommends at least.
 */
// fixed: the nonce is 16 bytes, which is 24 base64 characters
const NONCE_BYTES = 16;

/** Nonces drawn per refill of the entropy pool. */
// fixed: an internal buffer size, not a behaviour a deployment tunes
const NONCE_POOL_SIZE = 256;

const noncePool = Buffer.allocUnsafe(NONCE_BYTES * NONCE_POOL_SIZE);

let noncePoolOffset = noncePool.length;

/**
 * One nonce from a pooled buffer filled with crypto-strength bytes in blocks,
 * so the entropy call is paid once per block, not once per page render.
 */
function drawNonce(): string {
  if (noncePoolOffset >= noncePool.length) {
    randomFillSync(noncePool);
    noncePoolOffset = 0;
  }

  const nonce = noncePool.toString("base64", noncePoolOffset, noncePoolOffset + NONCE_BYTES);

  noncePoolOffset += NONCE_BYTES;

  return nonce;
}

/** Mark an object returned from the raw input getters; anything else is returned as is. */
function markRawInput<TInput>(input: TInput): TInput {
  if (input !== null && typeof input === "object") markObjectAsRawInput(input);

  return input;
}

/** Routes already warned about reading `validated()` without a schema. */
const validatedWithoutSchemaWarned = new Set<string>();

/** A request-bound translator: keyword in, translated string out. */
export type RequestTranslator = (keyword: string, placeholders?: Record<string, unknown>) => string;

/**
 * The default request id: a v4 UUID without its dashes, 32 hex characters. It
 * draws from Node's pooled entropy, so it costs far less than filling a
 * character set from fresh random bytes on every request.
 */
function generateRequestId(): string {
  const uuid = randomUUID();

  return (
    uuid.slice(0, 8) + uuid.slice(9, 13) + uuid.slice(14, 18) + uuid.slice(19, 23) + uuid.slice(24)
  );
}

/** `http.requestId`, resolved once per process. */
type ResolvedRequestIdConfig = {
  enabled: boolean;
  /** Lower-cased inbound header name. */
  header: string;
  generator?: () => string;
};

let resolvedRequestIdConfig: ResolvedRequestIdConfig | undefined;

function getRequestIdConfig(): ResolvedRequestIdConfig {
  if (resolvedRequestIdConfig) return resolvedRequestIdConfig;

  const configured = config.key("http.requestId") || {};

  resolvedRequestIdConfig = {
    enabled: configured.enabled !== false,
    header: (configured.header || "x-request-id").toLowerCase(),
    generator: typeof configured.generator === "function" ? configured.generator : undefined,
  };

  return resolvedRequestIdConfig;
}

/** Test-only: forget the cached `http.requestId` settings. */
export function resetRequestIdConfigForTests(): void {
  resolvedRequestIdConfig = undefined;
  resetRequestSettingsForTests();
}

/**
 * Whether a cookie string looks like JSON: an object, array, string, number or
 * one of `true`, `false`, `null`. Anything else is a plain string that
 * `JSON.parse` would only throw on.
 */
function looksLikeJson(value: string): boolean {
  const first = value.charCodeAt(0);

  // { [ " - 0-9, and the whitespace JSON allows before a value
  if (
    first === 123 ||
    first === 91 ||
    first === 34 ||
    first === 45 ||
    (first >= 48 && first <= 57) ||
    first === 32 ||
    first === 9 ||
    first === 10 ||
    first === 13
  ) {
    return true;
  }

  return value === "true" || value === "false" || value === "null";
}

export class Request<RequestValidation = any> {
  /**
   * Underlying Fastify request — a public escape hatch to capabilities the
   * framework's high-level helpers don't yet cover.
   *
   * **Prefer framework methods first**: `request.input()`, `request.header()`,
   * `request.body`, `request.query`, `request.params`, `request.file()`,
   * `request.locals.user` (set by `@warlock.js/auth`), `request.detectIp()`,
   * etc. They handle locale, parsing,
   * trust-proxy, and validation pipeline integration correctly.
   *
   * **Reach for `baseRequest` only** when the framework genuinely lacks a
   * helper for what you need — and when you do, file an issue so we can add
   * it. The escape hatch is the release valve that lets consumers move
   * faster than the framework, but every long-term reach here is a missing
   * helper waiting to be added.
   */
  public baseRequest!: FastifyRequest;

  /**
   * Response Object
   */
  public response!: Response;

  /**
   * Route Object
   */
  public route!: Route;

  /**
   * Backing controller for `signal` — created on first access, so requests
   * that never ask for it attach no listeners.
   */
  private disconnectController?: AbortController;

  /**
   * An `AbortSignal` that aborts when the client disconnects before the
   * response has finished. Pass it to long-running work (`fetch`, database
   * cursors, child processes) so that work stops when nobody is waiting:
   *
   * ```ts
   * const report = await buildReport({ signal: request.signal });
   * ```
   *
   * It follows the RESPONSE, not the request stream: reading the request body
   * to the end does not abort it, and a response that finishes normally never
   * aborts it. The abort reason is a `DOMException` named `"AbortError"`.
   * The listener is attached on first access and removed when the response
   * closes. Combine with a deadline via
   * `AbortSignal.any([request.signal, AbortSignal.timeout(ms)])`.
   *
   * A request with no bound response (a hand-built `Request` in a test) gets
   * a signal that never aborts.
   */
  public get signal(): AbortSignal {
    if (this.disconnectController) return this.disconnectController.signal;

    const controller = new AbortController();

    this.disconnectController = controller;

    const raw = this.response?.baseResponse?.raw;

    if (!raw || typeof raw.once !== "function") return controller.signal;

    const abortUnlessFinished = () => {
      if (raw.writableFinished) return;

      controller.abort(
        new DOMException("The client disconnected before the response finished", "AbortError"),
      );
    };

    if (raw.writableFinished) return controller.signal;

    if (raw.destroyed) {
      abortUnlessFinished();

      return controller.signal;
    }

    raw.once("close", abortUnlessFinished);

    return controller.signal;
  }

  /**
   * Parsed Request Payload
   */
  protected payload: any = {};

  /**
   * Backing field for `decodedAccessToken` — see the accessor below.
   */
  private _decodedAccessToken?: DecodedAccessToken;

  /**
   * Decoded access token payload (set by auth middleware).
   *
   * A prototype accessor, not a plain field, so assignment can mark the
   * request `authDerived` (see the setter below and `RequestLocals` in
   * `types.ts`) without every call site remembering to do so itself.
   */
  public get decodedAccessToken(): DecodedAccessToken | undefined {
    return this._decodedAccessToken;
  }

  public set decodedAccessToken(value: DecodedAccessToken | undefined) {
    this._decodedAccessToken = value;
    this.locals.authDerived = true;
  }

  /**
   * Private, server-only, per-request data bag.
   *
   * Distinct from the input payload (`body` / `query` / `params` / `all()`):
   * a write here never surfaces in `request.all()`, `request.validated()`, or
   * `request.input()`. That is the trap `request.set()` sets for private data
   * — it writes into the payload `all` bag, so anything stored there leaks
   * into every input accessor and, from there, into the client-facing
   * payload. `locals` is the correct home for private per-request app data
   * (a resolved session, a fetched-once model) that must never be mistaken
   * for client input.
   *
   * Augmentable via module augmentation, in the module that OWNS the key:
   *
   * ```typescript
   * declare module "@warlock.js/core" {
   *   interface RequestLocals {
   *     session?: { token: string };
   *   }
   * }
   * ```
   *
   * A plain class-field initializer is sufficient for "fresh per request":
   * `router.ts:925` constructs `new Request()` for every incoming request —
   * `Request` instances are not pooled or reused across requests — so this
   * initializer runs exactly once per request and no value can leak in from
   * a prior one.
   */
  public locals: RequestLocals = {};

  /**
   * Backing field for the lazily-generated CSP nonce. Left `undefined` until
   * the first `request.nonce` read; see the `nonce` getter below.
   */
  protected _nonce?: string;

  /**
   * Per-request Content-Security-Policy nonce — a fresh, unguessable value
   * the web layer hands to `<Scripts nonce={...} />` (the inline payload
   * script) and to the `Content-Security-Policy` header, so a strict
   * `script-src 'nonce-...'` allows only the script this request actually
   * rendered.
   *
   * Generated LAZILY on first access, not eagerly in `setRequest()`: most
   * requests (API routes, anything that isn't rendering HTML) never read it,
   * and spending a `randomBytes` call on every single request for a value
   * most of them discard is wasted entropy draw + CPU. Once generated it is
   * cached in `_nonce`, so every subsequent read within the SAME request
   * returns the identical value — required, since the header and the inline
   * `<script>` tag must agree on one nonce. `_nonce` is a plain field on a
   * per-request `Request` instance (see `locals` above — `router.ts:925`,
   * no pooling), so the cache can never leak into the next request; a fresh
   * `Request` means a fresh, unset `_nonce`.
   *
   * 16 random bytes, base64-encoded — the size the CSP Level 3 spec's own
   * examples use, and far more entropy than an attacker could feasibly guess
   * to defeat the policy.
   */
  public get nonce(): string {
    if (!this._nonce) {
      this._nonce = drawNonce();
    }

    return this._nonce;
  }

  /**
   * Current request instance
   */
  public static current: Request;

  /**
   * Translate a keyword in this request's locale. Returns the translated
   * string, or the keyword itself when no translation exists.
   */
  public trans: RequestTranslator = trans;

  /**
   * Alias to trans method
   */
  public t: RequestTranslator = trans;

  /*
   * v5 removed the `[key: string]: any` index signature (eed20184). Attaching
   * arbitrary properties compiled silently and hid real bugs behind `any`.
   * The sanctioned extension paths are:
   * - `request.locals` (augment `RequestLocals` via module augmentation) for
   *   per-request attached data, e.g. models fetched in validation middleware.
   * - `requestMemo(key, fn)` for per-request memoized computation.
   * - Module augmentation of the `Request` class itself for new typed members.
   */

  /**
   * Locale code
   */
  protected _locale = "";

  /**
   * Validated data
   */
  protected validatedData?: RequestValidation;

  /**
   * Request id: 32 random lowercase hex characters unless `X-Request-Id` or
   * `http.requestId.generator` supplies one.
   */
  public id = generateRequestId();

  /**
   * Trace id. The inbound `traceparent` header's trace id
   * when valid, otherwise `id`. Resolved once in `setRequest`, alongside
   * `id` itself — see `resolveTraceId`.
   */
  public traceId = "";

  /**
   * Start Time
   */
  public startTime = Date.now();

  /**
   * End Time
   */
  public endTime?: undefined | number;

  /**
   * Set request handler
   */
  public setRequest(request: FastifyRequest) {
    this.baseRequest = request;

    this.resolveRequestId();

    this.resolveTraceId();

    this.parsePayload();

    // Resolve the locale at CALL time, never at bind time. `setRequest` runs
    // before routing, so a locale set later (path locale, `setLocaleCode`, the
    // web layer's C3 derivation) must steer translations too — the old
    // `transFrom.bind(null, localeCode)` snapshot made `request.locale` and
    // `request.trans()` silently disagree for the rest of the request.
    this.trans = this.t = (keyword: string, placeholders?: any) =>
      transFrom(this.getLocaleCode(), keyword, placeholders);

    return this;
  }

  /**
   * Inherit `X-Request-Id` from the incoming request, fall back to a custom
   * generator, then to the field-init default (32 random hex characters).
   *
   * Inherited values are validated (length cap + printable-ASCII) to prevent
   * log-injection from a malicious client. Disable the whole behavior by
   * setting `http.requestId.enabled = false` — in which case the field-init
   * default is used regardless of any incoming header.
   *
   * `http.requestId` is read once per process, on the first request.
   */
  protected resolveRequestId() {
    const requestIdConfig = getRequestIdConfig();

    if (!requestIdConfig.enabled) return;

    const incoming = this.baseRequest.headers[requestIdConfig.header];

    // `request.id` keys per-request bookkeeping (the request-log scope, log
    // correlation). A client that repeats the id of a request still in
    // flight would merge its records into that one, so a repeated id gets a
    // fresh one instead.
    if (Request.isValidRequestId(incoming) && !Request.isRequestIdInFlight(incoming)) {
      this.id = incoming;
      this.claimRequestId();

      return;
    }

    if (requestIdConfig.generator) {
      this.id = requestIdConfig.generator();
    }

    this.claimRequestId();
  }

  /**
   * Ids of requests whose responses are still being written, so an inbound
   * `X-Request-Id` cannot reuse one. An entry is removed when its response
   * closes, so the map holds only requests in flight.
   */
  private static readonly inFlightIds = new Map<string, Request>();

  /**
   * Most ids tracked at once. Entries leave when their response closes, so
   * only more than this many requests in flight at once (or a test double
   * that never emits `close`) reaches it; the oldest entry is then forgotten,
   * which only stops that one id from being refused as a duplicate.
   */
  // fixed: a memory bound on internal bookkeeping, not a behaviour a deployment tunes
  private static readonly MAX_IN_FLIGHT_IDS = 10_000;

  /** Whether another request with this id is still being answered. */
  protected static isRequestIdInFlight(id: string): boolean {
    const holder = Request.inFlightIds.get(id);

    if (holder && holder.isResponding()) return true;

    Request.inFlightIds.delete(id);

    return false;
  }

  /** Record this request's id until its response closes. */
  protected claimRequestId(): void {
    if (!this.isResponding()) return;

    const ids = Request.inFlightIds;
    const id = this.id;

    if (ids.size >= Request.MAX_IN_FLIGHT_IDS) {
      const oldest = ids.keys().next().value;

      if (oldest !== undefined) ids.delete(oldest);
    }

    ids.set(id, this);

    // Only the entry this request wrote: a later request may own the id by now.
    // Shares the response's one `close` listener (see `onResponseClose`).
    onResponseClose(this.response?.baseResponse?.raw, () => {
      if (ids.get(id) === this) ids.delete(id);
    });
  }

  /** Whether this request has a bound response that has not finished yet. */
  protected isResponding(): boolean {
    const raw = this.response?.baseResponse?.raw;

    return !!raw && !raw.writableEnded && !raw.destroyed;
  }

  /**
   * Derive `traceId`: the inbound
   * `traceparent` header's trace id when it is a valid W3C traceparent,
   * otherwise `id`. Always runs — unlike request-id inheritance this has no
   * `enabled: false` escape hatch, since `traceId` is only ever read when
   * tracing hooks are enabled (see `./tracing`).
   */
  protected resolveTraceId() {
    const header = this.baseRequest.headers.traceparent;
    const traceparent = Array.isArray(header) ? header[0] : header;

    this.traceId = deriveTraceId(traceparent, this.id);
  }

  /**
   * Validate a candidate request-id value. Accepts non-empty printable ASCII
   * up to 128 characters — tight enough to reject newline / control-character
   * log-injection, loose enough to accept UUIDs, ULIDs, snowflakes, etc.
   */
  protected static isValidRequestId(value: unknown): value is string {
    return (
      typeof value === "string" &&
      value.length > 0 &&
      value.length <= 128 &&
      /^[\x21-\x7e]+$/.test(value)
    );
  }

  /**
   * Translate from the given locale code
   */
  public transFrom(localeCode: string, keyword: string, placeholders?: any) {
    return transFrom(localeCode, keyword, placeholders);
  }

  /**
   * Cache one supported locale without coercing request-controlled input.
   *
   * The default is the answer for a client that asked for NOTHING. A client
   * that did ask is only overridden when its value fails a declared
   * `app.localeCodes` allow-list; with no list declared there is nothing to
   * fail, so the requested locale passes through unchanged.
   */
  protected cacheLocale(candidate: unknown): string {
    const { defaultLocaleCode, localeCodes } = getRequestSettings().locale;

    const requested = typeof candidate === "string" && candidate.length > 0 ? candidate : undefined;

    this._locale =
      requested !== undefined && (localeCodes === undefined || localeCodes.includes(requested))
        ? requested
        : defaultLocaleCode;

    return this._locale;
  }

  /**
   * Resolve the first present Mode B source, skipping unsupported browser
   * preferences. Other unsupported values resolve to the configured default.
   */
  protected resolveLocale(): string {
    const { localeCodes } = getRequestSettings().locale;
    const preference = this.cookies[LOCALE_PREFERENCE_COOKIE_NAME];
    // A stale browser preference must not hide the header or the server's
    // legacy cookie after an application removes a supported locale.
    const supportedPreference =
      typeof preference === "string" &&
      (localeCodes === undefined || localeCodes.includes(preference))
        ? preference
        : undefined;
    const candidate = [
      this.query["locale"],
      supportedPreference,
      // An explicit per-request header outranks the server-persisted cookie.
      this.header("locale"),
      this.cookies[LOCALE_COOKIE_NAME],
    ].find((value) => typeof value === "string" && value.length > 0);

    return this.cacheLocale(candidate);
  }

  /**
   * Get current locale code
   */
  public get locale(): string {
    if (this._locale) return this._locale;

    return this.resolveLocale();
  }

  /**
   * Set locale code
   */
  public set locale(localeCode: string) {
    this.cacheLocale(localeCode);
  }

  /**
   * Set locale code
   */
  public setLocaleCode(localeCode: string) {
    this.locale = localeCode;

    return this;
  }

  /**
   * @deprecated Use `request.locale`. This alias is removed after one version.
   * The legacy default argument is accepted for source compatibility but the
   * resolved default is owned exclusively by app configuration.
   */
  public getLocaleCode(_legacyDefaultLocaleCode?: string): string {
    return this.locale;
  }

  /**
   * Get http protocol
   */
  public get protocol() {
    return this.baseRequest.protocol;
  }

  /**
   * Validate the given validation schema
   */
  public async validate(validation: BaseValidator, selectedInputs?: string[]) {
    return await v.validate(validation, selectedInputs ? this.only(selectedInputs) : this.all());
  }

  /**
   * Get value of the given header
   */
  public header<TCustomHeader extends string = HeaderKeys>(
    name: TCustomHeader | HeaderKeys,
    defaultValue: any = null,
  ) {
    return this.baseRequest.headers[name.toLocaleLowerCase()] ?? defaultValue;
  }

  /**
   * Get all cookies from the current request
   */
  public get cookies(): Record<string, string | undefined> {
    return this.baseRequest.cookies || {};
  }

  /**
   * Assert the cookie jar exists before a by-name read. `get cookies()` stays
   * lenient (returns `{}`) for the framework's own opportunistic reads, but a
   * deliberate by-name read from application code must fail loudly when
   * `@fastify/cookie` was never registered, rather than being indistinguishable
   * from "the caller sent no such cookie".
   */
  private assertCookieJarAvailable(name: string): void {
    if (this.baseRequest.cookies === undefined) {
      throw new CookieJarUnavailableError(name);
    }
  }

  /**
   * Get a particular cookie value or fallback to default.
   *
   * By default a value that is valid JSON comes back parsed, so the CLIENT
   * picks its type (`{"a":1}` is an object, `5` a number). Pass
   * `{ json: false }` (or set `http.cookies.json: false`) to always get the
   * raw string.
   *
   * The value is whatever the client sent. For a value the client must not be
   * able to change, write it with `response.cookie(name, value, { signed: true })`
   * and read it with {@link Request.signedCookie}.
   */
  public cookie(
    name: string,
    defaultValue?: any,
    options: RequestCookieOptions = {},
  ): string | any {
    this.assertCookieJarAvailable(name);

    const value = this.cookies[name] ?? defaultValue;

    return this.decodeCookieValue(value, options);
  }

  /**
   * Read a cookie written with `response.cookie(name, value, { signed: true })`,
   * verifying its signature with `http.cookies.secret`. A missing cookie, or
   * one whose value or signature was changed, returns `defaultValue`.
   *
   * Decoded like {@link Request.cookie} (JSON unless `json: false`).
   *
   * @throws Error when `http.cookies.secret` is not set: without it nothing
   * can be verified.
   */
  public signedCookie(
    name: string,
    defaultValue?: any,
    options: RequestCookieOptions = {},
  ): string | any {
    this.assertCookieJarAvailable(name);

    const unsign = (this.baseRequest as { unsignCookie?: unknown }).unsignCookie;

    if (typeof unsign !== "function") {
      throw new Error(
        `Cannot verify cookie "${name}": http.cookies.secret is not set. Set it (for example from a COOKIE_SECRET environment variable) to sign and verify cookies.`,
      );
    }

    const raw = this.cookies[name];

    if (typeof raw !== "string") return defaultValue;

    const result = (unsign as (value: string) => { valid: boolean; value: string | null }).call(
      this.baseRequest,
      raw,
    );

    if (!result.valid || result.value === null) return defaultValue;

    return this.decodeCookieValue(result.value, options);
  }

  /**
   * JSON-decode a cookie value unless the caller (or `http.cookies.json`)
   * asked for the raw string.
   */
  protected decodeCookieValue(value: any, options: RequestCookieOptions) {
    const json = options.json ?? getRequestSettings().cookiesJson;

    // A missing cookie (`undefined`), a non-string default and a plain string
    // never reach `JSON.parse`: it would only throw for them.
    if (!json || typeof value !== "string" || !looksLikeJson(value)) return value;

    try {
      return JSON.parse(value);
    } catch (error) {
      return value;
    }
  }

  /**
   * Determine if the request has the specified cookie
   */
  public hasCookie(name: string): boolean {
    this.assertCookieJarAvailable(name);

    return this.cookies[name] !== undefined;
  }

  /**
   * Get the current request domain
   */
  public get domain() {
    return this.baseRequest.hostname.replace(/^www\./, "");
  }

  /**
   * Get hostname
   */
  public get hostname() {
    return this.domain;
  }

  /**
   * Get request origin
   */
  public get origin() {
    return this.baseRequest.headers.origin as string;
  }

  /**
   * Get the domain of the origin
   */
  public get originDomain() {
    let domain: string | null = null;

    try {
      domain = this.origin ? new URL(this.origin).hostname : null;
    } catch {
      // `Origin: null` (sandboxed iframes) or any unparsable value
      domain = null;
    }

    if (domain?.startsWith("www.")) {
      return domain.replace(/^www\./, "");
    }

    return domain;
  }

  /**
   * The credential of a `Bearer` or `Key` `Authorization` header, without the
   * scheme (`Bearer abc` gives `abc`). An empty string when the header is
   * missing or uses another scheme. `authorization` is the whole header value.
   */
  public get authorizationValue(): string {
    const authorization = this.header("authorization");

    if (!authorization) return "";

    const [type, value] = authorization.split(" ");

    if (!["bearer", "key"].includes(type.toLowerCase())) return "";

    return value || "";
  }

  /**
   * Get access token from Authorization header
   *
   * If the Authorization header does not start with `Bearer` value then return null
   */
  public get accessToken(): string | undefined {
    const authorization = this.header("authorization");

    if (!authorization) return;

    const [type, value] = authorization.split(" ");

    if (type.toLowerCase() !== "bearer") return;

    return value;
  }

  /**
   * Get the authorization header
   */
  public get authorization() {
    return this.header("authorization");
  }

  /**
   * The exact bytes of the request body, for a route declared with
   * `rawBody: true`. `undefined` on other routes and when no body was sent.
   * Use it to verify a signature computed over the body as the client sent it.
   */
  public get rawBody(): Buffer | undefined {
    return readRawBody(this.baseRequest);
  }

  /** {@link rawBody} decoded as UTF-8 text. */
  public rawBodyText(): string | undefined {
    return this.rawBody?.toString("utf8");
  }

  /**
   * Get current request method
   */
  public get method(): string {
    return this.baseRequest.method;
  }

  /**
   * Parse the payload and merge it from the request body, params and query string
   */
  /**
   * Turn a bracket-notation key into the dotted path `set()` expects.
   *
   * `a[b][c]` -> `a.b.c`. Used only for NON-numeric nesting; numeric indices
   * keep the array-of-objects path in {@link parseBody}, which builds real
   * arrays rather than objects with numeric keys.
   */
  protected bracketKeyToPath(key: string): string {
    return key.replace(/\]\[/g, ".").replace(/\[/g, ".").replace(/\]/g, "");
  }

  /**
   * True when any path segment of a bracket/dot key could reach a prototype
   * (`__proto__`, `constructor`, `prototype`). Such keys are dropped before
   * any branch of {@link parseBody} writes them.
   */
  protected hasUnsafeSegment(key: string): boolean {
    return key
      .split(/[[\].]+/)
      .some(
        (segment) =>
          segment === "__proto__" || segment === "constructor" || segment === "prototype",
      );
  }

  /**
   * True when any all-digit segment of a dotted path is an array index above
   * `maxIndex`. `set()` turns such a segment into an array index, so
   * `a[4294967294]=x` would otherwise create a sparse array whose `length`
   * every later `map()` or `JSON.stringify()` walks.
   */
  protected exceedsArrayIndex(path: string, maxIndex: number): boolean {
    for (const segment of path.split(".")) {
      if (/^\d+$/.test(segment) && Number(segment) > maxIndex) return true;
    }

    return false;
  }

  /**
   * The highest array index a query, urlencoded or multipart key may name
   * (`http.input.maxArrayIndex`, default 1000). Keys above it are dropped.
   */
  protected maxInputArrayIndex(): number {
    return getRequestSettings().maxInputArrayIndex;
  }

  /**
   * Apply the `key[]` array marker to a parsed value.
   *
   * The subtlety this exists to remove: a key declared `[]` should ALWAYS be an
   * array, but the underlying query/body parser only hands us one when the
   * caller sent the key more than once. Deciding the TYPE from the number of
   * occurrences means one selected filter is a string and two are an array —
   * a shape that changes under the user's hands.
   */
  protected arrayValueFor(value: any, isArrayKey: boolean, parse: (value: any) => any) {
    if (Array.isArray(value)) return value.map(parse);

    return isArrayKey ? [parse(value)] : parse(value);
  }

  /**
   * The deepest nesting a key or JSON body may have (`http.input.maxDepth`,
   * default 32).
   */
  protected maxInputDepth(): number {
    return getRequestSettings().maxInputDepth;
  }

  /**
   * True when `value` nests objects or arrays deeper than `maxDepth`. Walks
   * iteratively and stops as soon as the bound is passed, so a hostile body
   * costs at most `maxDepth` levels of work per branch and never recurses.
   */
  protected exceedsDepth(value: unknown, maxDepth: number): boolean {
    if (value === null || typeof value !== "object") return false;

    const stack: Array<[object, number]> = [[value, 1]];

    while (stack.length > 0) {
      const [current, depth] = stack.pop()!;

      if (depth > maxDepth) return true;

      for (const child of Object.values(current)) {
        if (child !== null && typeof child === "object") stack.push([child, depth + 1]);
      }
    }

    return false;
  }

  protected parsePayload() {
    if (this.isJsonBody() && this.exceedsDepth(this.baseRequest.body, this.maxInputDepth())) {
      throw createRequestRefusal(
        400,
        HttpErrorCodes.InputTooDeep,
        `The JSON body is nested deeper than ${this.maxInputDepth()} levels. Send a flatter body, or raise http.input.maxDepth.`,
      );
    }

    this.payload.body = this.isJsonBody()
      ? (this.baseRequest.body ?? {})
      : this.parseBody(this.baseRequest.body);

    this.payload.query = this.parseBody(this.baseRequest.query);
    this.payload.params = { ...(this.baseRequest.params || {}) };
    // same precedence as `allExceptParams()`: body over query, params last
    this.payload.all = {
      ...this.payload.query,
      ...this.payload.body,
      ...this.payload.params,
    };
  }

  /**
   * JSON bodies are already typed by the client, so they skip the
   * bracket/coercion parsing meant for querystring, urlencoded and multipart.
   */
  protected isJsonBody() {
    const contentType = this.baseRequest.headers?.["content-type"];

    return typeof contentType === "string" && /json/i.test(contentType);
  }

  /**
   * Parse body payload
   */
  protected parseBody(data: any) {
    try {
      if (!data) return {};

      const body: any = {};

      const arrayOfObjectValues: any = {};

      const maxArrayIndex = this.maxInputArrayIndex();
      const maxDepth = this.maxInputDepth();

      // Bound once per body, not once per key.
      const parseValue = this.parseValue.bind(this);

      for (let key in data) {
        const value = data[key];

        let isArrayKey = false;

        if (key.endsWith("[]")) {
          isArrayKey = true;
        }

        key = key.replace(TRAILING_ARRAY_MARKER, "");

        // every path segment this key can write must be safe, whichever
        // branch below ends up writing it (set(), bucket, entry or body)
        if (this.hasUnsafeSegment(key)) continue;

        // every path a branch below can write goes through `set()`, which
        // turns digit segments into array indices: refuse huge ones up front
        if (this.exceedsArrayIndex(this.bracketKeyToPath(key), maxArrayIndex)) continue;

        // a key nested deeper than the cap builds an object later walks recurse into
        if (this.bracketKeyToPath(key).split(".").length > maxDepth) continue;

        // check if the key is has a square brackets, then convert it into object
        // i.e user[email] => user: {email: "value"}
        // also check if its an array of objects

        if (key.includes("[")) {
          // check if its an array of objects
          if (key.includes("][")) {
            const keyParts = key.split("[");

            const keyName = keyParts[0];
            const firstBracket = keyParts[1];
            const secondBracket = keyParts[2];

            /*
              `key.includes("][")` guarantees all three segments — but that is a
              property of the string test above, not of these reads, so each is
              `string | undefined`.

              When the shape is not what this branch assumes, fall through to
              the generic bracket path rather than skipping the key. That is the
              same choice the NaN branch below makes, and for the same reason
              spelled out there: the failure this code has already been bitten
              by is answering with a shape the caller did not send. Dropping the
              pair silently would be that bug again, in a new place.
            */
            if (
              keyName === undefined ||
              firstBracket === undefined ||
              secondBracket === undefined
            ) {
              set(
                body,
                this.bracketKeyToPath(key),
                this.arrayValueFor(value, isArrayKey, parseValue),
              );

              continue;
            }

            const keyNameParts = firstBracket.split("]");

            const index = Number(keyNameParts[0]);

            // a crafted huge index would allocate a giant sparse array
            if (Number.isInteger(index) && index > maxArrayIndex) continue;

            /*
              A NON-NUMERIC first segment is not an array index — it is a deeper
              nested object. `a[b][c]=x` reaches this branch because it contains
              "][", but `Number("b")` is NaN, and the code below used to write to
              `[NaN]`: that sets a "NaN" PROPERTY on an array whose length stays
              0, so the request arrived as `{a: []}` and the value was gone. No
              error, no warning — the caller simply never got `x`.

              Deciding between refusing (4xx) and interpreting: a doubly-nested
              key is unambiguous and is exactly what every bracket-notation
              parser means by it, so we interpret. Refusing would reject a URL
              shape that is standard elsewhere and that we ourselves already
              honour one level shallower, five lines below. What was definitely
              wrong was answering with a shape the caller did not send.

              Numeric indices keep the array-of-objects path below unchanged —
              `items[0][name]` is still an array.
            */
            if (Number.isNaN(index)) {
              set(
                body,
                this.bracketKeyToPath(key),
                this.arrayValueFor(value, isArrayKey, parseValue),
              );

              continue;
            }

            const bucket = (arrayOfObjectValues[keyName] ??= []);

            const entry = (bucket[index] ??= {});

            // now get the key after the index
            const keyNameParts2 = secondBracket.split("]");
            const keyName2 = keyNameParts2[0];

            // `split` always yields a first element, so this holds — but an
            // undefined key here would write a property literally named
            // "undefined" onto the entry, which is the same silent-wrong-shape
            // outcome the comment above describes.
            if (keyName2 === undefined) continue;

            entry[keyName2] = this.parseValue(value);

            continue;
          }

          const keyParts = key.split("[");
          const keyName = keyParts[0];
          // `key.includes("[")` puts at least two segments here. Falling back
          // to the whole key rather than asserting keeps the parse total: an
          // undefined segment would make `keyNameParts[0]` undefined too, and
          // this branch writes that straight into the body shape.
          const keyNameParts = (keyParts[1] ?? key).split("]");

          /*
            `isArrayKey` is honoured HERE, and used not to be. `filter[tags][]=a`
            sets the flag at the top of the loop, but this branch only wrapped
            when the underlying value was ALREADY an array — which it is for two
            or more occurrences and is not for one. So `filter[tags][]=a` arrived
            as `{filter:{tags:"a"}}` while `…=a&…=b` arrived as `{tags:["a","b"]}`:
            the same declared shape, two different types, decided by how many
            times the caller happened to send it.

            That single-element case is the one a UI hits first — one filter
            chip selected — and `@warlock.js/web`'s decoder reads it as an array,
            so the page and the server disagreed about the same URL.
          */
          set(
            body,
            keyName + "." + keyNameParts[0],
            this.arrayValueFor(value, isArrayKey, parseValue),
          );

          continue;
        }

        if (Array.isArray(value)) {
          set(body, key, value.map(parseValue));
        } else if (isArrayKey) {
          if (body[key]) {
            body[key].push(this.parseValue(value));
          } else {
            body[key] = [this.parseValue(value)];

            continue;
          }
        } else {
          set(body, key, this.parseValue(value));
        }
      }

      // now merge the array of objects into the body
      for (const key in arrayOfObjectValues) {
        body[key] = arrayOfObjectValues[key];
      }

      return body;
    } catch (error) {
      console.log(error);
      this.log(error, "error");

      return {};
    }
  }

  /**
   * Parse the given data
   */
  protected parseValue(data: any) {
    // data.value appears only in the multipart form data
    // if it json, then just return the data
    if (data?.file) return new UploadedFile(data);
    if (data?.value !== undefined && data?.fields && data?.type) {
      data = data.value;
    }

    if (data === "false") return false;

    if (data === "true") return true;

    if (data === "null") return null;

    if (typeof data === "string") return data.trim();

    return data;
  }

  /**
   * Set route handler
   */
  public setRoute(route: Route) {
    this.route = route;

    // pass the route to the response object
    this.response.setRoute(route);

    return this;
  }

  /**
   * Trigger an http event
   */
  public trigger(eventName: RequestEvent, ...args: any[]) {
    return events.trigger(`request.${eventName}`, ...args, this);
  }

  /**
   * Listen to the given event
   */
  public on(eventName: RequestEvent, callback: any) {
    warnRequestOnDeprecated();

    return events.subscribe(`request.${eventName}`, callback);
  }

  /**
   * Make a log message
   */
  public log(message: any, level: LogLevel = "info") {
    if (!getRequestSettings().log) return;

    const type = phaseLogLevel(level);

    // No channel keeps this level: skip building the entry and its snapshot.
    // (A partial test double without `isEnabled` keeps every line.)
    if (log.isEnabled?.(type) === false) return;

    // A function builds its text only now that the line is kept.
    if (typeof message === "function") message = message();

    log.log({
      module: "request",
      action: this.route.method + " " + this.route.path.replace("/*", "") + `:${this.id}`,
      message,
      type,
      context: {
        request: this.toLogSnapshot(),
      },
    });
  }

  /**
   * The bounded, plain-data view of this request that log entries carry:
   * id, method, URL (credential-bearing query values masked), route, client
   * IP, user agent, and the query and body unless `http.logging` or the
   * route's `logging` option omits them. Never the native request, reply or
   * socket.
   *
   * Use it in your own log calls instead of passing the request itself.
   *
   * @example
   * log.warn("billing", "charge", "declined", { request: request.toLogSnapshot() });
   */
  public toLogSnapshot(): RequestLogSnapshot {
    const baseRequest = this.baseRequest as FastifyRequest | undefined;

    // One snapshot per request: every phase line logs the same received
    // input. Rebuilt only if the request was re-pointed (request, route, id,
    // query or body replaced).
    const cached = this.logSnapshot;

    if (
      cached &&
      cached.baseRequest === baseRequest &&
      cached.route === this.route &&
      cached.id === this.id &&
      cached.query === this.payload?.query &&
      cached.body === this.payload?.body
    ) {
      return cached.snapshot;
    }

    const snapshot = this.buildLogSnapshot(baseRequest);

    this.logSnapshot = {
      baseRequest,
      route: this.route,
      id: this.id,
      query: this.payload?.query,
      body: this.payload?.body,
      snapshot,
    };

    return snapshot;
  }

  /** The memoised {@link toLogSnapshot} and what it was built from. */
  private logSnapshot?: {
    baseRequest: FastifyRequest | undefined;
    route: Route | undefined;
    id: string;
    query: unknown;
    body: unknown;
    snapshot: RequestLogSnapshot;
  };

  private buildLogSnapshot(baseRequest: FastifyRequest | undefined): RequestLogSnapshot {
    return buildRequestLogSnapshot({
      id: this.id,
      method: baseRequest?.method ?? this.route?.method ?? "",
      url: baseRequest?.url ?? "",
      ip: baseRequest ? this.detectIp() : undefined,
      userAgent: baseRequest?.headers?.["user-agent"],
      query: this.payload?.query,
      body: this.payload?.body,
      route: this.route,
    });
  }

  /**
   * The request pathname: no query string and no hash.
   *
   * `/settings?locale=en` gives `/settings`; an empty value gives `/`.
   * Use {@link url} when the query string is needed too.
   */
  public get path(): string {
    const raw = this.baseRequest.url ?? "";
    const end = raw.search(/[?#]/);
    const pathname = end === -1 ? raw : raw.slice(0, end);

    return pathname === "" ? "/" : pathname;
  }

  /**
   * The raw request URL as received: pathname plus the query string
   * (`/settings?locale=en`). See {@link path} for the pathname alone.
   */
  public get url() {
    return this.baseRequest.url;
  }

  /**
   * Path and query string exactly as the client sent them, before core's
   * terminal-slash normalization and any configured `rewriteUrl`.
   * `/docs/?page=2` stays `/docs/?page=2` here while `url` is `/docs?page=2`.
   */
  public get originalUrl(): string {
    return this.baseRequest.originalUrl ?? this.baseRequest.url;
  }

  /**
   * Pathname exactly as the client sent it (no query string, trailing slash
   * kept). Use it to tell `/docs` from `/docs/`, for example when serving a
   * directory index from a static site.
   */
  public get originalPath(): string {
    const url = this.originalUrl;
    const queryIndex = url.indexOf("?");

    return queryIndex === -1 ? url : url.slice(0, queryIndex);
  }

  /**
   * Get full url
   */
  public get fullUrl() {
    return this.protocol + "://" + this.hostname + this.url;
  }

  /**
   * Drive the middleware chain for the current route, then defer to the
   * controller. Returns the first response value any middleware short-circuits
   * with, or `undefined` to continue into validation + handler.
   *
   * @internal Framework orchestration — do not call from app code. Will move
   * to a dedicated controller dispatcher in a future refactor.
   */
  public runMiddleware(): Promise<any> | any {
    // measure request time
    // check for middleware first. With none to run (the common case) nothing
    // here is a promise, so a plain route pays no promise per step.
    try {
      const middlewareOutput = this.executeMiddleware();

      if (
        middlewareOutput !== null &&
        typeof (middlewareOutput as { then?: unknown } | undefined)?.then === "function"
      ) {
        return (middlewareOutput as Promise<any>).then((output) => this.afterMiddleware(output));
      }

      return this.afterMiddleware(middlewareOutput);
    } catch (thrown) {
      // A synchronous throw still reaches the caller as a rejection, as it did
      // when this method was `async`.
      return Promise.reject(thrown);
    }
  }

  /**
   * What follows the middleware chain: send a returned value, or run the
   * route's validation. Synchronous when there is no validation.
   */
  private afterMiddleware(middlewareOutput: any): Promise<any> | any {
    if (middlewareOutput !== undefined) {
      // 👇🏻 make sure first its not a response instance
      if (middlewareOutput instanceof Response) return middlewareOutput;
      // 👇🏻 send the response
      return this.response.send(middlewareOutput);
    }

    const validation = resolveRouteValidation(this.route);

    if (!validation) return;

    return this.runValidation(validation);
  }

  private async runValidation(validation: NonNullable<ReturnType<typeof resolveRouteValidation>>) {
    // 👇🏻 check for validation using validateAll helper function — timed as
    // the "validation" tracing phase when tracing is
    // enabled; a single boolean check and zero allocation otherwise.
    const tracingEnabled = isTracingEnabled();
    const validationStartedAt = tracingEnabled ? performance.now() : 0;

    let validationOutput: Awaited<ReturnType<typeof validateAll>>;

    try {
      validationOutput = await validateAll(validation, this, this.response);
    } catch (thrown) {
      tagRequestError(thrown, { phase: "validation" });

      throw thrown;
    }

    if (tracingEnabled) {
      dispatchPhase(buildTracingContext(this), {
        name: "validation",
        durationMs: performance.now() - validationStartedAt,
      });
    }

    return validationOutput;
  }

  /**
   * Return the request handler attached to the current route.
   *
   * @internal Framework orchestration — do not call from app code.
   */
  public getHandler() {
    return this.route.handler;
  }

  /**
   * Get inputs that has been validated only
   * You can also pass an array of inputs to get only the validated inputs
   */
  public validated<Output = RequestValidation>(inputs?: (keyof Output | (string & {}))[]): Output {
    if (this.validatedData) {
      return inputs
        ? only(this.validatedData as Output, inputs as string[])
        : (this.validatedData as Output);
    }

    this.warnValidatedWithoutSchema();

    return {} as Output;
  }

  /**
   * In development, say once per route that `validated()` was read on a route
   * with no validation schema (it returns `{}` there), pointing at `input()`.
   */
  protected warnValidatedWithoutSchema() {
    if (environment() !== "development" || !this.route) return;

    if (resolveRouteValidation(this.route)) return;

    const key = `${this.route.method} ${this.route.path}`;

    if (validatedWithoutSchemaWarned.has(key)) return;

    validatedWithoutSchemaWarned.add(key);

    log.warn(
      "request",
      "validated",
      `${key}: request.validated() returns {} because this route has no validation schema. Add a schema, or read the input with request.input() / request.all().`,
    );
  }

  /**
   * Get inputs that has been validated except the given inputs
   */
  public validatedExcept(...inputs: string[]): RequestValidation {
    return except(this.validated(), inputs);
  }

  /**
   * Set validated data
   */
  public setValidatedData(data: RequestValidation) {
    this.validatedData = data;
  }

  /**
   * Top-level entry into the request lifecycle — opens the context store,
   * runs middleware, drives the handler, handles errors.
   *
   * @internal Framework orchestration — do not call from app code. Wired
   * from the Fastify route handler in `router.scan()`.
   */
  public async execute() {
    try {
      // call executingAction event

      armRequestSummary(this);
      this.log("Executing the request");

      return await createRequestStore(this, this.response);
    } catch (error) {
      // A 5xx that already left its error record is not logged a second time.
      if (!hasReportedRequestError(this)) this.log(error, "error");

      throw error;
    }
  }

  /**
   * Iterate the collected middlewares in order; return the first short-circuit
   * value or `undefined` when every middleware passes through.
   *
   * @internal Framework orchestration — do not call from app code.
   */
  protected executeMiddleware(): Promise<any> | undefined {
    // collect all middlewares for current route
    const middlewares = this.collectMiddlewares();

    // check if there are no middlewares, then return
    if (middlewares.length === 0) return;

    return this.runMiddlewareChain(middlewares);
  }

  /** Run the collected middlewares in order; see {@link executeMiddleware}. */
  private async runMiddlewareChain(middlewares: Middleware[]) {
    this.log("About to execute request middlewares");

    // trigger the executingMiddleware event
    this.trigger("executingMiddleware", middlewares, this.route);

    const tracingEnabled = isTracingEnabled();

    for (const [index, middleware] of middlewares.entries()) {
      this.log(() => "Executing middleware " + colors.yellowBright(middleware.name));

      const middlewareStartedAt = tracingEnabled ? performance.now() : 0;

      let output: Awaited<ReturnType<typeof middleware>>;

      try {
        output = await middleware({
          request: this,
          response: this.response,
        });
      } catch (thrown) {
        // So the 5xx record names the middleware that threw.
        tagRequestError(thrown, {
          phase: "middleware",
          middleware: middleware.name || `middleware #${index}`,
        });

        throw thrown;
      }

      if (tracingEnabled) {
        dispatchPhase(buildTracingContext(this), {
          name: "middleware",
          durationMs: performance.now() - middlewareStartedAt,
          attrs: { name: middleware.name, index },
        });
      }

      this.log(() => "Executed middleware " + colors.yellowBright(middleware.name), "success");

      if (output !== undefined) {
        this.log(
          () =>
            colors.yellow("request intercepted by middleware ") +
            colors.cyanBright(middleware.name),
          "warn",
        );

        this.trigger("executedMiddleware");

        this.log("Request middlewares executed", "success");

        return output;
      }
    }

    this.log("Request middlewares executed", "success");

    // trigger the executedMiddleware event
    this.trigger("executedMiddleware", middlewares, this.route);
  }

  /**
   * Gather the middleware list for the current route — today just the
   * route-level array; future extraction may merge group + app-wide layers.
   *
   * @internal Framework orchestration — do not call from app code.
   */
  protected collectMiddlewares(): Middleware[] {
    const route = this.route;
    const configured = getRequestSettings().middleware as HttpConfigurations["middleware"];
    const cached = route ? resolvedMiddlewares.get(route) : undefined;
    const globalCount = configured?.all?.length ?? 0;
    const routeCount = route?.middleware?.length ?? 0;

    // The list depends only on the route and `http.middleware`: resolved once
    // per route, rebuilt when the config object or either list changes.
    if (
      cached &&
      cached.configured === configured &&
      cached.routeMiddleware === route.middleware &&
      cached.globalCount === globalCount &&
      cached.routeCount === routeCount
    ) {
      return cached.list;
    }

    const matchesRoute = (target?: PartialMiddleware) =>
      Boolean(
        target &&
        ((route.path && target.routes?.includes(route.path)) ||
          (route.name && target.namedRoutes?.includes(route.name))),
      );

    // app-wide middlewares first, then the `only` ones matching this route
    const global: Middleware[] = [...(configured?.all || [])];

    if (matchesRoute(configured?.only)) {
      global.push(...(configured?.only?.middleware || []));
    }

    // `except` removes app-wide middlewares from the matching routes
    const excluded = matchesRoute(configured?.except) ? configured?.except?.middleware || [] : [];

    // global first, then route middlewares, deduplicated by reference
    const list = [
      ...new Set([
        ...global.filter((middleware) => !excluded.includes(middleware)),
        ...(route.middleware || []),
      ]),
    ];

    if (route) {
      resolvedMiddlewares.set(route, {
        configured,
        routeMiddleware: route.middleware,
        globalCount,
        routeCount,
        list,
      });
    }

    return list;
  }

  /**
   * Get request input value from query string, params or body
   */
  public input(key: string, defaultValue?: any) {
    return get(this.payload.all, key, defaultValue);
  }

  /**
   * Get email input value, this will lowercase the value
   */
  public email(key: string = "email", defaultValue: string = ""): string {
    return this.input(key, defaultValue)?.toLowerCase() || defaultValue;
  }

  /**
   * @alias input
   */
  public get(key: string, defaultValue?: any) {
    return this.input(key, defaultValue);
  }

  /**
   * Determine if request has input value
   */
  public has(key: string) {
    return get(this.payload.all, key, undefined) !== undefined;
  }

  /**
   * Set request input value
   */
  public set(key: string, value: any) {
    set(this.payload.all, key, value);

    return this;
  }

  /**
   * Set the given value if the request does not have the input
   */
  public setDefault(key: string, value: any) {
    if (this.has(key)) return this;

    set(this.payload.all, key, value);

    return this;
  }

  /**
   * Unset request payload keys
   */
  public unset(...keys: string[]) {
    this.payload.all = unset(this.payload.all, keys);

    return this;
  }

  /**
   * Get request body
   */
  public get body() {
    return markRawInput(this.payload.body);
  }

  /**
   * Set request body value
   */
  public setBody(key: string, value: any) {
    set(this.payload.body, key, value);

    return this;
  }

  /**
   * Get body inputs except files
   */
  public get bodyInputs() {
    const inputs = this.payload.body;

    const bodyInputs: any = {};

    for (const key in inputs) {
      const value = inputs[key];

      if (value.file && value.fieldname) continue;

      bodyInputs[key] = value;
    }

    return markRawInput(bodyInputs);
  }

  /**
   * Get request file in UploadedFile instance
   */
  public file(key: string): UploadedFile | undefined {
    const file = this.input(key);

    return file;
  }

  /**
   * Get uploaded files from the request for the given name
   * If the given name is not present in the request, return an empty array
   */
  public files(name: string): UploadedFile[] {
    const value = this.input(name);

    if (!value) return [];

    return Array.isArray(value) ? value : [value];
  }

  /**
   * Get request params
   */
  public get params() {
    return this.payload.params;
  }

  /**
   * Set request params value
   *
   * Keeps `payload.all` in sync using the same precedence `parsePayload()`
   * gives route params: `{ ...query, ...body, ...params }`, i.e. params
   * always win. Without this, a param set after parsing (e.g. by a
   * catch-all route dispatcher decoding dynamic segments itself) would be
   * visible on `request.params` but not through `input()`/`get()`, since
   * those read the once-computed `payload.all`.
   */
  public setParam(key: string, value: any) {
    set(this.payload.params, key, value);
    set(this.payload.all, key, value);

    return this;
  }

  /**
   * Get request query
   */
  public get query() {
    return this.payload.query;
  }

  /**
   * Set request query value
   */
  public setQuery(key: string, value: any) {
    set(this.payload.query, key, value);

    return this;
  }

  /**
   * Get all inputs.
   *
   * The object is raw, unvalidated input: passing it to a model's `merge()`
   * or `set()` warns once in development. Use `validated()` for the fields a
   * schema accepted.
   */
  public all() {
    return markRawInput(this.payload.all);
  }

  /**
   * Get all inputs except params
   */
  public allExceptParams() {
    return markRawInput({
      ...this.payload.query,
      ...this.payload.body,
    });
  }

  /**
   * Get all heavy inputs except params
   */
  public heavyExceptParams() {
    const inputs = this.allExceptParams();

    const heavyInputs: any = {};

    for (const key in inputs) {
      const value = inputs[key];

      if (isEmpty(value) && value !== null) continue;

      heavyInputs[key] = value;
    }

    return markRawInput(heavyInputs);
  }

  /**
   * Get only heavy inputs, the input with a value
   */
  public heavy() {
    const inputs = this.all();

    const heavyInputs: any = {};

    for (const key in inputs) {
      const value = inputs[key];

      if (isEmpty(value) && value !== null) continue;

      heavyInputs[key] = value;
    }

    return markRawInput(heavyInputs);
  }

  /**
   * Get only the given keys from the request data
   */
  public only(keys: string[]) {
    return markRawInput(only(this.all(), keys));
  }

  /**
   * Pluck the given keys from the request data
   */
  public pluck(keys: string[]) {
    const data = this.only(keys);

    this.unset(...keys);

    return data;
  }

  /**
   * Get all request inputs except the given keys
   */
  public except(keys: string[]) {
    return markRawInput(except(this.all(), keys));
  }

  /**
   * Get boolean input value
   */
  public bool(key: string, defaultValue = false) {
    const value = this.input(key, defaultValue);

    if (value === "true") {
      return true;
    }

    if (value === "false") {
      return false;
    }

    if (value === 0) {
      return false;
    }

    return Boolean(value);
  }

  /**
   * Get integer input value
   */
  public int(key: string, defaultValue: number = 0): number | undefined {
    const value = this.input(key, defaultValue);

    if (!value && value !== 0) return undefined;

    return parseInt(value);
  }

  /**
   * Shorthand getter to get id param
   */
  public get idParam() {
    return this.int("id");
  }

  /**
   * Get string input value
   */
  public string(key: string, defaultValue: string = ""): string {
    const value = this.input(key, defaultValue);

    return String(value);
  }

  /**
   * Get float input value
   */
  public float(key: string, defaultValue: number = 0): number {
    const value = this.input(key, defaultValue);

    return parseFloat(value) || 0;
  }

  /**
   * Get number input value
   */
  public number(key: string, defaultValue: number = 0): number {
    const value = Number(this.input(key, defaultValue));

    return isNaN(value) ? defaultValue : value;
  }

  /**
   * Immediate-peer IP as Fastify reports it — the address that connected to
   * the server socket, with `trustProxy` resolution applied. Use this when
   * you specifically need the peer address (rate-limit-by-direct-connection,
   * health-check origin verification).
   *
   * **For most use cases prefer `request.detectIp()`** — behind any proxy
   * (load balancer, CDN, sidecar) `ip` reports the proxy, not the real client.
   */
  public get ip() {
    return this.baseRequest.ip;
  }

  /**
   * Best-effort real client IP — the value everything IP-scoped keys on
   * (ip-filter allowlists, rate-limit buckets, idempotency scoping).
   *
   * `X-Forwarded-For` resolution is **delegated to Fastify**: `baseRequest.ip`
   * is already the client address Fastify's `trustProxy` machinery picked out
   * of the chain, so every shape `http.trustProxy` accepts is honoured here
   * with exactly the semantics Fastify documents:
   *
   * - `false` (default) — no header is trusted; the socket peer address wins.
   *   Both forwarding headers are client-settable, so without a trusted edge
   *   that rewrites them any client could otherwise forge its own IP.
   * - `true` — the whole chain is trusted; the leftmost hop (original client)
   *   wins.
   * - `number` — that many rightmost hops are trusted, so an edge that
   *   APPENDS to `X-Forwarded-For` yields the real client rather than whatever
   *   the client prepended.
   * - CIDR / IP list (string, comma-separated string, or array) or a custom
   *   predicate — the chain is walked right-to-left and stops at the first hop
   *   that isn't a trusted proxy.
   *
   * Single-address headers (`X-Real-IP`, `CF-Connecting-IP`) are NOT part of
   * that resolution. Many edges never set or strip them, so the client's own
   * value passes through. One is read only when `http.realIpHeader` names it
   * (for an edge that overwrites that header on every request) and
   * `http.trustProxy` trusts the socket peer that sent it; otherwise it is
   * ignored.
   *
   * **Prefer this over `request.ip` for any caller behind a proxy** (load
   * balancer, CDN, reverse proxy, k8s ingress).
   */
  public detectIp() {
    // Shared with the per-route and global rate limiters (see
    // `resolveClientIp`), so every consumer agrees on the client address.
    return resolveClientIp(this.baseRequest);
  }

  /**
   * An alias to detectIp
   */
  public get realIp() {
    return this.detectIp();
  }

  /**
   * Get request ips
   */
  public get ips() {
    return this.baseRequest.ips;
  }

  /**
   * Get request referer
   */
  public get referer() {
    return this.baseRequest.headers.referer;
  }

  /**
   * Get user agent
   */
  public get userAgent() {
    return this.baseRequest.headers["user-agent"];
  }

  /**
   * Get request headers
   */
  public get headers(): typeof this.baseRequest.headers {
    return this.baseRequest.headers;
  }

  /**
   * Set the given header
   */
  public setHeader(key: HeaderKeys, value: string) {
    this.baseRequest.headers[key.toLowerCase()] = value;

    return this;
  }
}
