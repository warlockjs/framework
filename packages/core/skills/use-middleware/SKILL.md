---
name: use-middleware
description: 'Attach built-in HTTP middleware to routes via the `middleware` namespace from `@warlock.js/core` — rateLimit, concurrencyLimit, maxBodySize, idempotency, maintenance, ipFilter, cache. Plus `X-Request-Id` correlation, wired automatically. Triggers: `middleware.rateLimit`, `middleware.concurrencyLimit`, `middleware.maxBodySize`, `middleware.idempotency`, `middleware.maintenance`, `middleware.ipFilter`, `middleware.cache`, `X-Request-Id`, `Idempotency-Key`; "add rate limiting", "dedupe writes by idempotency key", "cap concurrent requests", "block IPs", "cache a GET response"; typical import `import { middleware } from "@warlock.js/core"`. Skip: author custom middleware — the `write-middleware` topic; cache singleton — the `cache-basics` topic of the `warlock-js-cache` skill; competing libs `@fastify/rate-limit` direct, `express-rate-limit`, `helmet`.'
---

# Warlock — use built-in middleware

`@warlock.js/core` ships seven HTTP middlewares behind a single namespace object: `middleware`. They cover the patterns most apps reach for — rate limit, concurrency cap, body size cap, idempotency, maintenance mode, IP filter, response cache. Plus the request-id echo, which isn't a middleware but lives in the same mental category.

```ts
import { middleware } from "@warlock.js/core";

middleware.rateLimit({ max: 5, duration: 60_000 });
middleware.idempotency();
middleware.maxBodySize("2mb");
// ... etc
```

For authoring your OWN middleware (custom guards, enrichment, etc.), see the `write-middleware` topic.

## The catalog

All seven are factories — call them to get a `Middleware`. All set `errorCode` on the response so clients can branch without parsing error text (see `HttpErrorCodes` from `@warlock.js/core`). Error messages are translation-driven — keys live under the `http` group in `src/app/shared/utils/locales.ts`.

| Factory                                   | What it does                                               | Status on reject       |
| ----------------------------------------- | ---------------------------------------------------------- | ---------------------- |
| `middleware.rateLimit({ max, duration })` | Per-route/group cap on top of global `@fastify/rate-limit` | 429 + `Retry-After`    |
| `middleware.concurrencyLimit(n)`          | Cap in-flight requests; no queue, fast reject              | 429 + `Retry-After: 1` |
| `middleware.maxBodySize("2mb")`           | Per-route `Content-Length` cap                             | 413                    |
| `middleware.idempotency()`                | Dedupe writes by `Idempotency-Key` header; cached replay   | 422 on conflict        |
| `middleware.maintenance()`                | Globally toggle 503 with allowlist bypass                  | 503 + `Retry-After`    |
| `middleware.ipFilter({ allow, deny })`    | Allowlist/denylist by client IP                            | 403 (fail-closed)      |
| `middleware.cache(opts)`                  | Cache + replay successful JSON responses                   | n/a                    |

Each is documented inline (JSDoc + `@example`) — read the file under `@warlock.js/core/src/http/middleware/<name>.middleware.ts` for the full option surface.

## `rateLimit` vs `concurrencyLimit`

- **Rate limit** caps **requests per time window** — 5 logins/minute per IP. Use for abuse prevention, cost-control on cheap-but-spammable endpoints.
- **Concurrency limit** caps **in-flight requests at any instant** — 3 simultaneous report generations. Use for expensive endpoints where parallel calls would overload the worker (CPU-bound, large memory, slow third-party).

Both counters are **process-local** by default. With N replicas the effective cap is N × value. `rateLimit` can count in `@warlock.js/cache` instead: `store: "cache"` on the limiter, or `http.rateLimit.store: "cache"` for every limiter (give conditionally created limiters a `name`). It needs a counting driver (`redis`, `pg`, or memory for one process): `null` and `file` are refused, and a cache outage fails open with the error logged at most once a minute (`http.rateLimit.errorLogInterval`, milliseconds, default `60000`). The concurrency cap has no shared mode. The cache-backed limiter passes its window TTL into every atomic increment, so counters recreated after a seed expires still expire even with no driver default TTL.

```ts
import { middleware } from "@warlock.js/core";

router.post("/ai/summarize", summarizeController, {
  middleware: [
    middleware.rateLimit({ max: 60, duration: 60 * 60 * 1000 }), // 60/hr per user
    middleware.concurrencyLimit(5), // ≤5 in-flight at once
  ],
});
```

## `idempotency` — must run after auth

The cache key is `idem:{userType}:{userId|ip}:{key}` so user A can't replay user B's key. That requires `request.locals.user` to be populated, so order it **after** `authMiddleware`:

```ts
import { authMiddleware } from "@warlock.js/auth";
import { middleware } from "@warlock.js/core";

router.post("/orders", createOrderController, {
  middleware: [authMiddleware("client"), middleware.idempotency()],
});
```

Lifecycle:

1. **Method not eligible** (GET / HEAD) → pass through.
2. **No `Idempotency-Key` header** → pass through (the primitive is opt-in by the client).
3. **Key already in flight** (concurrent duplicate) → 409 with `Retry-After`. The key is reserved create-only before the handler runs (`reservationTtl`, default 60s, or `http.idempotency.reservationTtl`). A 5xx frees the reservation; if the cache is down it fails open. The final response is written after it is sent (a crash in between leaves only the reservation until it expires); every status below 500 is replayed. Records live in the app cache, which is per process with the default memory driver: use a shared cache across servers, or pass `store` (`{ get, reserve, set, remove }`, `reserve` atomic) for a durable one. `maxKeyLength` (option or `http.idempotency.maxKeyLength`, positive integer, default 255 characters; invalid throws a `TypeError`) caps the key length. The default is exported as `DEFAULT_IDEMPOTENCY_MAX_KEY_LENGTH`; `resolveIdempotencyMaxKeyLength(value)` validates a value the same way and `isValidIdempotencyKey(key, maxKeyLength?)` checks one key. `scope: (request) => string` narrows the key beyond user + route (for example a tenant).
   3b. **Key + same body within TTL** (default 24h) → replays the cached response with `Idempotent-Replay: true`. Handler does NOT re-run.
4. **Key + different body** → 422 `IdempotencyKeyConflict`. Client bug — same key must mean same intent.
5. **Cache miss** → runs handler; on response sent, caches `{ status, body, bodyHash }` for TTL.

The record is scoped to the concrete target (route params + query), not just the route pattern: one key on `/orders/1/cancel` and `/orders/2/cancel` runs both.

Server errors (5xx) are not cached — clients can retry past a 5xx. 4xx responses ARE cached (they're deterministic outcomes of the request).

**Client side, this only works if the client reuses the same key across retries.** Generate once at "intent to submit" time, persist it across the retry loop, drop it on confirmed success or final failure.

## Rate limit across servers

Set `http.rateLimit.store: "cache"` to count in the configured `@warlock.js/cache` driver, shared by every server on a Redis or Postgres cache; the per-route `middleware.rateLimit()` follows it. `http.rateLimit` also passes `@fastify/rate-limit` options through (its own `redis` option needs an ioredis client, not the cache's node-redis one); `enabled: false` turns the global limiter off.

## `maxBodySize` vs the global `http.bodyLimit`

`http.bodyLimit` in config is read by Fastify at server-start and applies to every body. `middleware.maxBodySize()` is a per-route middleware on top — it checks `Content-Length` after route match and rejects with 413 before body parsing runs. Use both: global as a safety net, per-route for tight caps on small-payload endpoints.

⚠ **Since 4.13.0, configuring nothing gives you Fastify's own 1 MB limit.** Earlier versions defaulted to 200 GB, which **replaced** Fastify's protection rather than adding to it — so an app that set nothing had effectively no cap. **Set `bodyLimit` explicitly if you need more than 1 MB.**

```ts
// src/config/http.ts
export default { bodyLimit: 10 * 1024 * 1024 }; // 10MB globally

// src/app/comments/routes.ts
import { middleware } from "@warlock.js/core";

router.post("/comments", createCommentController, {
  middleware: [middleware.maxBodySize("8kb")], // comments shouldn't be larger
});
```

## `maintenance` is config-driven

Toggle via `http.maintenance.enabled` (and `http.maintenance.allowlist`, default `["/health"]`). Flipping the flag requires a process restart — there's no runtime hot-flip yet. Register at the app-level so every route is covered:

```ts
// src/config/http.ts
import { middleware } from "@warlock.js/core";

export default {
  maintenance: { enabled: env("MAINTENANCE_MODE") === "true" },
  middleware: {
    all: [middleware.maintenance({ allowlist: ["/health", "/admin/*"] })],
  },
};
```

## `ipFilter` — fail-closed

`deny` wins over `allow`. If the IP can't be read (empty / unparseable), the request is rejected with 403. Reads via `request.detectIp()`. `detectIp()` returns an empty string, never `undefined`, when the client has already disconnected and no address is left; the global `http.rateLimit` and `middleware.rateLimit()` then each count such requests under one shared `unknown` key.

⚠ **Since 4.13.0 `http.trustProxy` defaults to `false`**, so `request.detectIp()` returns the socket address and **`X-Real-IP` / `X-Forwarded-For` are ignored unless you opt in.** Before 4.13.0 the default was `true`, which meant any client could set its own forwarding header and be believed.

⚠ **Opt in with the narrowest shape your topology allows, not with `true`.** `http.trustProxy` takes a trusted-proxy list, and `detectIp()` resolves the chain the same way Fastify's `request.ip` does:

| `http.trustProxy`                                                              | Client IP                                                                                                                     |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `false` _(default)_                                                            | Socket peer address                                                                                                           |
| `"10.0.0.0/8"` / `"loopback, 10.0.0.0/8"` / `["10.0.0.0/8", "192.168.0.0/16"]` | Walks left while each hop is a listed proxy, stops at the first that isn't                                                    |
| `(address, hop) => boolean`                                                    | Your own predicate                                                                                                            |
| `true`                                                                         | Trusts the whole chain — the leftmost hop, i.e. **whatever the client put there** if your edge appends rather than overwrites |

⚠ **Since 5.2 the value is validated at boot, and a hop count is refused.** The accepted shapes are exactly `boolean`, a non-empty string (comma-separated IPs/CIDRs), a non-empty `string[]`, and an `(address, hop) => boolean` predicate. Missing or nullish means `false`. Anything else — a **number**, `""`, `[]`, a mixed array, a plain object — throws a `TypeError` while the HTTP server is being constructed instead of being silently coerced:

```
Invalid http.trustProxy configuration: expected a boolean, a non-empty IP/CIDR string,
a non-empty string array, or a predicate function; received number.
```

A hop count (`trustProxy: 2`) used to be documented as the shape to prefer. It is now refused **loudly**, because the Fastify version Warlock builds against treats a number as always-false at runtime: it silently degraded to "trust nothing" rather than walking past your proxies. Express the same topology as a proxy list (`"10.0.0.0/8"`) or a predicate.

With `true`, the client IP is the leftmost `X-Forwarded-For` entry, which the client writes itself behind an appending edge, so this allowlist is decorative. Single-address headers (`X-Real-IP`, `CF-Connecting-IP`) are read only when `http.realIpHeader` names one, and only from a peer `trustProxy` trusts.

```ts
import { middleware } from "@warlock.js/core";

// Group-wide: pass it through the group's `middleware` array (there is no
// `router.use()` — middleware attaches via group options or route options).
router.group(
  {
    prefix: "/admin",
    middleware: [middleware.ipFilter({ allow: ["10.0.0.0/8", "203.0.113.42"] })],
  },
  () => {
    router.get("/dashboard", dashboardController);
  },
);

// Per-route: pass it in the route's `middleware` array.
router.post("/webhooks/provider", webhookController, {
  middleware: [middleware.ipFilter({ allow: ["198.51.100.0/24"] })],
});
```

IPv4 and IPv6 exact addresses and CIDR blocks (`"2001:db8::/32"`); IPv6 compares by value and IPv4-mapped clients (`::ffff:10.0.0.1`) match IPv4 blocks. A pattern that is not an address or block throws when the middleware is created (at boot).

## `cache` — response caching

With `withLocale` (default) and no `app.localeCodes`, a request for a non-default locale skips the cache (warned once) so random `?locale=` values cannot fill it — declare `app.localeCodes`.

Cache successful JSON responses by key, serve replays from cache until TTL expiry. Useful for expensive read endpoints (analytics dashboards, expensive aggregations).

```ts
import { middleware } from "@warlock.js/core";

router.get("/analytics/summary", summaryController, {
  middleware: [middleware.cache({ cacheKey: "analytics.summary", ttl: 300 })],
});
```

`cacheKey` can be a string OR a function `(request) => string | Promise<string>` for per-request keys. Excludes failures and omits `["user", "settings"]` from the cached body by default.

### Tag-based invalidation

Give it `tags` — a static list, or a function of the request — to evict the entry early with `cache.tags([...]).invalidate()` (`@warlock.js/cache`), instead of waiting out `ttl`. Mirrors `config.cache.tags` on `@warlock.js/web`'s page cache, so an API response and a page can share the same tag and be invalidated together:

```ts
import { middleware } from "@warlock.js/core";
import { cache } from "@warlock.js/cache";

router.get("/orders/:id", getOrderController, {
  middleware: [
    middleware.cache({
      cacheKey: (request) => `orders.${request.params.id}`,
      ttl: 300,
      tags: (request) => [`order.${request.params.id}`],
    }),
  ],
});

// Elsewhere, after the order changes:
await cache.tags([`order.${orderId}`]).invalidate();
```

Untagged entries (no `tags` given) behave exactly as before — they only expire via `ttl`.

## Composed example

Tight cap on logins, concurrency + idempotency on AI calls:

```ts
import { authMiddleware } from "@warlock.js/auth";
import { middleware, router } from "@warlock.js/core";

router.post("/auth/login", loginController, {
  middleware: [middleware.rateLimit({ max: 5, duration: 60_000 }), middleware.maxBodySize("4kb")],
});

router.group({ middleware: [authMiddleware("client")] }, () => {
  router.post("/ai/summarize", summarizeController, {
    middleware: [
      middleware.rateLimit({ max: 60, duration: 60 * 60 * 1000 }),
      middleware.concurrencyLimit(5),
      middleware.idempotency({ ttl: 60 * 60 }),
    ],
  });
});
```

## Request ID correlation

Not a middleware — wired into `Request.setRequest()` and `createRequestStore()`. Nothing to register; it runs on every request automatically.

Every request gets a `request.id` (32-char random string by default). The framework:

1. **Inherits** an incoming `X-Request-Id` header if it's well-formed (printable ASCII, ≤128 chars) — so proxies / FE / edge can propagate their own correlation ID end-to-end.
2. **Echoes** `X-Request-Id: <request.id>` on every response — clients can show "request 7a3f… failed" in error toasts; support can grep logs by that single string.
3. **Stamps** `request.id` into every `request.log()` / `response.log()` line — so the per-request correlation is already in your log channel.

Configure via `http.requestId`:

```ts
// src/config/http.ts
import { ulid } from "ulid"; // if you prefer ULID over the default random string

export default {
  requestId: {
    header: "X-Request-Id", // outbound + inbound header name
    generator: () => ulid(), // optional override
    enabled: true, // set false to disable both inherit + echo
  },
};
```

**Request ID is correlation, not idempotency.** A fresh ID is generated on every retry; same key, different ID. For write deduplication on retry, use `middleware.idempotency()`.

## Gotchas

- **Bare factory names are not exported.** Always reach for them via `middleware` (`middleware.rateLimit`, not `rateLimitMiddleware`). The internal `*Middleware`-suffixed names are an in-package code-organization detail.
- **Idempotency must run after auth.** The cache key includes `request.locals.user` for scope-isolation. Putting it before auth silently falls back to IP-scope for every request.
- **In-process counters lose state on restart.** `middleware.rateLimit` and `middleware.concurrencyLimit` use module-scoped `Map`s. A redeploy resets every window/counter. For globally-shared limits, use `@fastify/rate-limit` with a Redis store.
- **Idempotency clients must reuse the key across retries.** If your client generates a new UUID on every attempt, idempotency is a no-op. Generate once at "intent" time.
- **`ipFilter` fail-closed.** Empty / unparseable IP = denied. Internal callers (Unix sockets, local processes) need explicit allowlisting.
- **Maintenance flag is config-driven, restart required.** No runtime hot-flip. Flip via env-var + redeploy.
- **Error messages come from translations.** All status-text messages are `t("http.X")` lookups. The project's `locales.ts` template ships the `http` group. If you fork the template and remove it, errors will fall back to the key name.

## See also

- The `write-middleware` topic — author your OWN middleware (custom guards, enrichment).
- The `register-route` topic — where middleware attaches: `router.group` and route-options.
- The `send-response` topic — the response helpers used to short-circuit (`tooManyRequests`, `contentTooLarge`, `serviceUnavailable`, etc.).
- The `cache-basics` topic of the `warlock-js-cache` skill — the cache singleton (`@warlock.js/cache`) that backs `middleware.idempotency` and `middleware.cache`.

## Shared counters with a complete config

```ts title="src/config/http.ts"
import type { HttpConfigurations } from "@warlock.js/core";

export default {
  rateLimit: { store: "cache", max: 100, timeWindow: "1m" },
} satisfies HttpConfigurations;
```

Configure the same Redis or Postgres cache on each server before enabling this;
a process-local memory driver shares no counters across replicas. Route-specific
limits get independent counters. Moving from the memory store to `store: "cache"`
starts fresh windows; this store was introduced in 5.30.

```ts title="src/app/private/routes.ts"
import { router } from "@warlock.js/core";

router.post("/private/preview", ({ response }) => response.success({ ready: true }), {
  logging: { body: false, query: false },
});
```
