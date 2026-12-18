import { createHash } from "node:crypto";
import type { Request } from "../../request";

/**
 * Idempotency-key validation rules.
 *
 * RFC draft-ietf-httpapi-idempotency-key suggests UUIDs or ULIDs but doesn't
 * mandate a format. We accept any printable ASCII string up to `maxKeyLength` chars (255 by default) —
 * tight enough to reject log-injection (no control characters / newlines),
 * loose enough to accept whatever ID scheme the client picks.
 */
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;

/** Default `http.idempotency.maxKeyLength`: longest accepted key, in characters. */
export const DEFAULT_IDEMPOTENCY_MAX_KEY_LENGTH = 255;

/**
 * Validate a `maxKeyLength` value (the option or `http.idempotency.maxKeyLength`).
 * `undefined` or `null` gives the default.
 *
 * @throws TypeError naming the key and the value received when it is not a positive integer
 */
export function resolveIdempotencyMaxKeyLength(
  raw: unknown,
  key: string = "http.idempotency.maxKeyLength",
): number {
  if (raw === undefined || raw === null) return DEFAULT_IDEMPOTENCY_MAX_KEY_LENGTH;

  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) {
    throw new TypeError(
      `Invalid ${key}: expected a positive integer number of characters. ` +
        `Received ${JSON.stringify(raw)}.`,
    );
  }

  return raw;
}

export function isValidIdempotencyKey(
  value: unknown,
  maxKeyLength: number = DEFAULT_IDEMPOTENCY_MAX_KEY_LENGTH,
): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxKeyLength &&
    PRINTABLE_ASCII.test(value)
  );
}

/**
 * Hash a request body to a stable hex digest.
 *
 * Used to detect "same key, different body" — that's a client bug, not a retry.
 * sha256 is overkill for collision resistance here, but it's the dependency-free
 * choice and avoids importing a faster hasher.
 *
 * @example
 * hashBody({ amount: 100, currency: "USD" }); // "a1b2c3..."
 */
export function hashBody(body: unknown): string {
  const serialized = typeof body === "string" ? body : JSON.stringify(body ?? {});

  return createHash("sha256").update(serialized).digest("hex");
}

/**
 * Build the cache key for an idempotency record.
 *
 * Scope is `userType:userId` when authenticated, falling back to the client IP
 * when anonymous. This prevents user A from replaying user B's key — even if
 * user B used a guessable value — while still letting the primitive work on
 * public endpoints.
 *
 * Idempotency middleware must run **after** `authMiddleware` so
 * `request.locals.user` (written by `@warlock.js/auth`) and
 * `request.decodedAccessToken` are populated.
 *
 * @example
 * buildIdempotencyCacheKey(request, "01J9XZQ-ABC"); // "idem:client:user_123:01J9XZQ-ABC"
 */
/**
 * Read `id` off `request.locals.user` without assuming any app's
 * `RequestUser` augmentation (declared by `@warlock.js/auth`, which core
 * cannot import) declares it, and without assuming `@warlock.js/auth` is
 * even installed — hence the untyped `unknown` read here rather than a
 * typed `RequestLocals["user"]` access.
 *
 * A local, narrow runtime read survives any augmentation shape — no
 * `as any`.
 */
function readUserId(user: unknown): string | number | undefined {
  if (!user || typeof user !== "object" || !("id" in user)) return undefined;

  const id = (user as { id?: unknown }).id;

  return typeof id === "string" || typeof id === "number" ? id : undefined;
}

export function buildIdempotencyCacheKey(
  request: Request,
  idempotencyKey: string,
  scope?: string,
): string {
  const userType = request.decodedAccessToken?.userType || "anonymous";
  const locals = request.locals as Record<string, unknown>;
  const userId = readUserId(locals.user) || request.detectIp() || "unknown";

  // scope by endpoint so one key reused on another route/method never replays
  // that other endpoint's response
  const method = (request.route?.method || request.method || "").toUpperCase();
  const routePath = request.route?.path || "";

  // ...and by the concrete target: `/orders/1/cancel` and `/orders/2/cancel`
  // share a route pattern, but one key must never answer both
  const target = hashRequestTarget(request.params, request.query);

  // an optional caller-defined scope (a tenant, an organisation...) narrows the key further
  const scopePart = scope ? `:s=${scope}` : "";

  return `idem:${userType}:${userId}${scopePart}:${method}:${routePath}${target ? `#${target}` : ""}:${idempotencyKey}`;
}

/**
 * Short, order-independent digest of a request's route params and query, or
 * an empty string when it has neither.
 */
function hashRequestTarget(params: unknown, query: unknown): string {
  const hasParams = isNonEmptyObject(params);
  const hasQuery = isNonEmptyObject(query);

  if (!hasParams && !hasQuery) return "";

  const serialized = JSON.stringify([
    hasParams ? sortKeys(params) : {},
    hasQuery ? sortKeys(query) : {},
  ]);

  return createHash("sha256").update(serialized).digest("hex").slice(0, 16);
}

function isNonEmptyObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && Object.keys(value).length > 0;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);

  if (!value || typeof value !== "object") return value;

  const sorted: Record<string, unknown> = {};

  for (const key of Object.keys(value).sort()) {
    sorted[key] = sortKeys((value as Record<string, unknown>)[key]);
  }

  return sorted;
}
