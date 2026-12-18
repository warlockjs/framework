---
name: configure-app
description: 'Configure a Warlock app — the two layers (`warlock.config.ts` for framework-level wiring, `src/config/*.ts` for subsystems), `.env` + `env()`, the `config()` getter for runtime reads, and `app.publicUrl`/`PUBLIC_APP_URL` (the app''s public origin). Triggers: `defineConfig`, `config.get`, `config.key`, `env`, `ConfigRegistry`, `HttpConfigurations`, `HttpCompressionConfig`, `http.compression`, `AppConfigurations`, `publicUrl`, `PUBLIC_APP_URL`, `getPublicUrl`; "add a new config file", "warlock.config.ts vs src/config", "read env values", "runtime config lookup", "app public origin/URL"; typical import `import { defineConfig, config, env } from "@warlock.js/core"`. Skip: cache driver registration — the `cache-basics` topic of the `warlock-js-cache` skill; mail config — the `send-mail` topic; storage config — the `store-file` topic; sitemap refusal on a missing origin — the `generate-sitemap` topic of the `warlock-js-web` skill; competing libs `dotenv` direct, `convict`, `node-config`.'
---

# Warlock — configure the app

Two config layers, one source of env, one read API. Get those four mental model bits straight and the rest is filing.

## The shape

**Layer 1 — framework wiring.** One file at the project root: `warlock.config.ts`. Exports a `defineConfig({...})` call. Governs the bootstrap/server/build/devServer/cli/database hooks.

**Layer 2 — subsystem config.** One file per subsystem in `src/config/<name>.ts`. Each file `export default` a typed config object. Auto-loaded; registered under the file's basename (`http.ts` → `config.get("http")`).

```ts title="warlock.config.ts"
import { authMigrations, registerAuthCleanupCommand } from "@warlock.js/auth";
import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  devServer: {
    healthCheckers: false,
    generateTypings: false,
  },
  cli: {
    commands: [registerAuthCleanupCommand()],
  },
  build: {
    minify: true,
  },
  database: {
    migrations: authMigrations,
  },
});
```

```ts title="src/config/http.ts"
import type { HttpConfigurations } from "@warlock.js/core";
import { Application, env } from "@warlock.js/core";

const httpConfigurations: HttpConfigurations = {
  port: env("HTTP_PORT", 3000),
  host: env("HTTP_HOST", "localhost"),
  log: true, // one summary line per request (info; 404/422 debug; 5xx error), none for static files; per-phase lines at debug (logPhases: "info" restores them)
  fileUploadLimit: 10 * 1024 * 1024, // largest single file; parts are buffered in memory before middleware runs
  multipart: { maxTotalSize: 25 * 1024 * 1024, routes: "declared" }, // whole-request cap; parse only on routes with `uploads`
  requestTimeout: 300_000, // ms to send one request (default); 0 turns it off
  // allowedHosts: ["example.com", ".example.com"], // opt-in: other Host values answer 400
  // trustProxy: ["10.0.0.0/8"], realIpHeader: "cf-connecting-ip", // proxies you trust + the header your edge overwrites
  rateLimit: {
    max: 260,
    duration: 60 * 1000,
  },
  cors: {
    origin: String(env("CORS_ORIGINS", "")).split(",").filter(Boolean), // empty = same origin only
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  },
  cookies: {
    secret: env("COOKIE_SECRET", "super-secret-key-change-me"),
    options: {
      httpOnly: true,
      secure: Application.isProduction,
      path: "/",
    },
  },
  csp: {
    enabled: true,
    directives: {
      "img-src": ["'self'", "data:", "https://cdn.example.com"],
    },
  },
  securityHeaders: { frameAncestors: "self" },
};

export default httpConfigurations;
```

### `serverOptions` — native Fastify/Node server options (5.30.0)

`http.serverOptions` is passed to Fastify when the server is created, and its
`http` key goes on to Node's `http.createServer()`. It is typed as
`HttpServerOptions`. The request header limit, for example, is
`serverOptions.http.maxHeaderSize` (Node's default is 16KB); a top-level
`maxHeaderSize` is not a Fastify option and is ignored:

```ts
serverOptions: {
  http: { maxHeaderSize: 32 * 1024 },
},
```

Framework-owned settings (`trustProxy`, `bodyLimit`,
`gracefulShutdown.forceCloseConnections`) have their own `http.*` keys;
setting them in `serverOptions` as well overrides those keys.

### `compression` — response compression (5.53.0)

Off by default (new scaffolds turn it on). `compression: true` (type
`HttpCompressionConfig`) compresses JSON, HTML (streamed pages included), XML,
text and other text-like bodies with `br` or `gzip`, as `Accept-Encoding`
allows; `{ threshold?: number /* bytes, default 1024 */, brotli?: boolean |
{ quality?: number /* 0-11, default 4 */, window?: number /* lgwin 10-24,
default 18 */ } /* default true */ }` tunes it. The window matters: Node's own
default (22) allocates a 4 MB window per response and about doubles the CPU
cost of a streamed page, so the encoder always gets an explicit one (a smaller
one still when the body size is known). An invalid value throws a `TypeError`
naming `http.compression.brotli.quality` / `.window` at boot. Skipped: HEAD, 204/206/304, small bodies,
responses that already set `Content-Encoding` (or `Cache-Control:
no-transform`), binary types, `sse()`, `stream()` and NDJSON. `Vary` gains
`Accept-Encoding` (merged into the one header), `Content-Length` is dropped and
a strong `ETag` turns weak. Leave it off behind a proxy or CDN that already
compresses. A response that mixes a secret (CSRF token) with reflected request
input must not be compressed over HTTPS: there is no per-route option, so set
`Cache-Control: no-transform` on that response.

```ts
compression: true,
// compression: { threshold: 2048, brotli: false },
// compression: { brotli: { quality: 5, window: 18 } },
```

### `securityHeaders` — security response headers (5.42.0)

On by default, on every response (routed, static files, 404s, early refusals,
`reply.raw.writeHead` handlers): CSP `frame-ancestors 'none'` with
`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy`
that keeps camera, microphone and geolocation to your own pages and turns usb
and motion sensors off, and
(production only) `Strict-Transport-Security: max-age=31536000;
includeSubDomains`. Keys: `frameAncestors` (`"none"` | `"self"` | list),
`contentTypeOptions`, `referrerPolicy`, `permissionsPolicy` (object merged per
feature, or string), `hsts` (`{ maxAge, includeSubDomains, preload,
onlyInProduction }`). `false` drops a header; `securityHeaders: false` drops
all. A route overrides or opts out with `router.get(path, handler,
{ securityHeaders: { frameAncestors: [...] } | false })`. With `csp` on there is
one CSP header; a `frame-ancestors` in `csp.directives` wins over
`securityHeaders.frameAncestors`. To add other headers use
`app.http.addHook("onRequest", …)` and `reply.raw.setHeader()`.

Building blocks, exported from `@warlock.js/core`: `buildSecurityHeaders`,
`mergeSecurityHeadersConfig`, `resolveSecurityHeadersConfig`,
`applySecurityHeadersToRaw`, `applyRouteSecurityHeaders`,
`registerSecurityHeaders`, `serializePermissionsPolicy`, `frameOptionsFor`,
`frameAncestorSources`, `effectiveFrameAncestors`, `SECURITY_HEADER_NAMES`,
`DEFAULT_PERMISSIONS_POLICY`, `DEFAULT_REFERRER_POLICY`, `DEFAULT_HSTS_MAX_AGE`.

### `csp` — Content-Security-Policy (5.12.0)

Opt-in (`enabled: true`) `Content-Security-Policy` header, built per-request
from a documented default policy plus your `directives`, with the
framework's own per-request nonce always added to `script-src`:

```
default-src 'self'; script-src 'self' 'nonce-<request nonce>'; style-src 'self';
img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'
```

A directive you name under `directives` **replaces** the default list for
that directive (never merged element-wise) — declare the full value list you
want. Set `reportOnly: true` to emit `Content-Security-Policy-Report-Only`
instead while you observe violations without blocking anything. Absent or
`enabled: false` (the default) emits no header at all — no behaviour change
for apps that don't opt in.

A malformed directive value (containing `;`, or with an unbalanced `'`
count) throws `InvalidCspDirectiveError` at boot, not silently — fix the
value in `src/config/http.ts` rather than expecting the framework to repair
it. See the `send-response` topic for how the
header lands on the response, and `@warlock.js/web`'s docs for how the
same nonce reaches the page's `<script>` tags.

## Which layer holds what

| Setting                                                    | Layer                           |
| ---------------------------------------------------------- | ------------------------------- |
| Build/bundler options (minify, sourcemap, outFile)         | `warlock.config.ts > build`     |
| Dev server (HMR scope, health checkers, typings)           | `warlock.config.ts > devServer` |
| Package migrations (external `@warlock.js/*` packages)     | `warlock.config.ts > database`  |
| CLI commands (registered via `warlock <cmd>`)              | `warlock.config.ts > cli`       |
| HTTP server tuning per env (port, host, retry)             | `warlock.config.ts > server`    |
| HTTP runtime (CORS, cookies, rate limits, upload size)     | `src/config/http.ts`            |
| App identity (name, baseUrl, publicUrl, timezone, locales) | `src/config/app.ts`             |
| Subsystem configs (auth, mail, storage, cache, ai, …)      | `src/config/<name>.ts`          |

Heuristic: if the setting changes how the framework **boots, builds, or scaffolds**, it goes in `warlock.config.ts`. If it changes how a **subsystem behaves at runtime**, it goes in `src/config/`.

## `.env` and `env()`

`env(key, default?)` reads from `process.env` and **auto-coerces** known shapes:

- `"true"` / `"false"` → `boolean`
- Numeric strings → `number`
- Falls back to the `default` argument when unset

```ts
import { env } from "@warlock.js/core";

env("HTTP_PORT", 3000); // number
env("CACHE_LOGGING", false); // boolean
env("BASE_URL", "http://localhost:3000"); // string
env("REDIS_URL"); // undefined if unset
```

`env` is re-exported from `@warlock.js/core` (sourced from `@mongez/dotenv`). Use this — not `process.env.X` — so callers consistently get coerced values.

`.env.local` overrides `.env`. Project ships a `.env.example` listing the keys.

## Reading config at runtime — `config()`

`config` has two methods. Both accept a default:

```ts
import { config } from "@warlock.js/core";

// Whole group — typed by ConfigRegistry augmentation
const http = config.get("http");
const httpPort = http.port;

// Dot-notation key
const port = config.key<number>("http.port", 3000);
const baseUrl = config.key("app.baseUrl");
```

Use `config.get("name")` when you need the whole subsystem object; `config.key("a.b.c")` for a single value.

The `ConfigRegistry` interface is augmented by generated typings — once you add `src/config/foo.ts` and rerun typings, `config.get("foo")` autocompletes. Until then, pass an explicit generic.

## Anatomy of a `src/config/<name>.ts`

1. Import the typed shape (`HttpConfigurations`, `AppConfigurations`, `CacheConfigurations<DriverNames>`, `MailConfigurations`, `StorageConfigurations`, …) from `@warlock.js/core` (or `@warlock.js/cache` for cache).
2. Build the object, typed as that shape — TS will surface missing keys.
3. Pull values from `env(...)` where they belong in `.env`. Hard-code immutable choices.
4. `export default` the object.

That's the contract. Filename → config key. No registration, no manifest, no side effects.

### Validate a config file at boot: `configSchema`

Export a `configSchema` next to the default export. The value is validated
before it is registered (dev boot, each hot reload, production start); every
problem in every config file is reported in one `InvalidConfigError`, naming
the env variable to set. Values are never printed; an invalid config never
reaches its special handler; a bad hot reload keeps the previous value.

```ts
// src/config/payments.ts
import { defineConfigSchema, env, type ConfigOf } from "@warlock.js/core";
import { v } from "@warlock.js/seal";

export const configSchema = defineConfigSchema(
  v.object({ apiKey: v.string(), webhookSecret: v.string() }),
  { env: { apiKey: "PAYMENTS_API_KEY", webhookSecret: "PAYMENTS_WEBHOOK_SECRET" } },
);

const paymentsConfig: ConfigOf<typeof configSchema> = {
  apiKey: env("PAYMENTS_API_KEY"),
  webhookSecret: env("PAYMENTS_WEBHOOK_SECRET"),
};

export default paymentsConfig;
```

Nested keys use dotted paths in the `env` map (`"smtp.password"`). Files
without a `configSchema` load as before.

## Special handlers

Some subsystems need to do extra work when their config loads (e.g. set the active locale, register a driver). Those have a special handler attached internally — for the most part you don't see them. The takeaway: changing a config file at dev time fires the handler again automatically.

## The `config/ai.ts` eject + auto-import block

`warlock add ai` ejects `src/config/ai.ts` — a declarative `Partial<AIConfig>` default export applied on boot by the `ai` connector (`ai.config(...)`), the same special-handler pattern as above. Two things make it unusual:

1. **An auto-managed import block at the top.** The ejected file opens with a marker pair:

   ```ts title="src/config/ai.ts"
   import type { AIConfig } from "@warlock.js/ai";

   // >>> warlock:ai-packages (auto-managed) >>>
   // <<< warlock:ai-packages <<<

   const ai: Partial<AIConfig> = {
     // defaultStore, panoptic, …
   };

   export default ai;
   ```

2. **Satellite features link side-effect imports into that block.** `warlock add ai-tools | ai-panoptic | ai-workspace` inserts e.g. `import "@warlock.js/ai-workspace";` right after the marker (idempotent — re-running is a no-op). Those side-effect imports register the satellites' surface on the `ai` object (`ai.tools` / `ai.mcp`, `ai.workspace`, panoptic's wiring) **before** the connector applies the config, so a single `ai.config(...)` call sees the full augmented surface. Keep the marker block and don't hand-reorder it.

The five provider features (`ai-openai`, `ai-google`, `ai-anthropic`, `ai-bedrock`, `ai-ollama`) only add their package — they don't touch `config/ai.ts`; you wire a provider's model in your agent code.

## Multi-file or conditional config

A config file is just a TS module. Branch on `env(...)` if production should differ from development:

```ts title="src/config/storage.ts"
import {
  env,
  type StorageConfigurations,
  storageConfigurations,
  storagePath,
} from "@warlock.js/core";

const storageOptions: StorageConfigurations = {
  default: env("STORAGE_DRIVER", "local"),
  drivers: {
    local: storageConfigurations.local({
      root: storagePath(),
      urlPrefix: "/uploads",
    }),
    r2: storageConfigurations.r2({
      bucket: env("R2_BUCKET"),
      endpoint: env("R2_ENDPOINT"),
      accessKeyId: env("R2_ACCESS_KEY_ID"),
      secretAccessKey: env("R2_SECRET_ACCESS_KEY"),
      accountId: env("R2_ACCOUNT_ID"),
      region: env("R2_REGION", "auto"),
      publicDomain: env("R2_BASE_URL"),
    }),
  },
};

export default storageOptions;
```

Same shape — TS validates the union; runtime picks the `default` key.

## Multi-server settings (5.20.0)

- `http.rateLimit` — `@fastify/rate-limit` options (`nameSpace`, ...); `store: "cache"` counts in `@warlock.js/cache` so every server shares the limit (per-route `middleware.rateLimit()` follows it; `skipOnError` defaults to `true`, so a cache outage fails open; the `null` and `file` cache drivers are refused); `redis` needs an ioredis client; `enabled: false` disables. Static files (public folder, `router.directory()` mounts, `router.file()` routes, web build assets) are exempt unless `staticFiles: true`.
- `socket.adapter` — adapter factory for cross-server broadcast.
- `database` cache driver: register `cacheMigration` (from `@warlock.js/core`) in `database.migrations` to create its `cache` table with the unique index on `key` that the driver uses for one upsert per write: with no `upsert` setting it finds the index itself and falls back to read-then-write, with a one-time hint, when it is missing (`upsert: true` forces the upsert, `upsert: false` keeps the read).
- `cache.silenceSingleServerWarning`, `storage.silenceSingleServerWarning`, `socket.silenceSingleServerWarning` — silence the production warnings for in-memory cache, local storage, and adapter-less sockets.

`http.modelValidationErrorStatus` sets the status for a Cascade model-write validation failure (a model failing its own schema on save). It defaults to `500` with an opaque body, because request input is already validated with a `422` before the model is touched. Set a `4xx` (e.g. `422`) to treat it as a client error instead; the response then carries `{ errors }`.

`http.errorMapper(error, request)` maps errors that are not an `HttpError` to `{ status, message?, payload? }` (return `undefined` to keep the default opaque `500`). A mapped 5xx keeps the opaque message unless the mapper sets one.

Request input limits: `http.input.maxArrayIndex` (default 1000) drops keys naming a larger array index (`a[99999]`); `http.input.maxDepth` (default 32) drops deeper keys and refuses a deeper JSON body (400, `EC111`); `http.multipart.memoryLimit` spools larger file parts to temporary files; `http.compileResponseSchemas` serializes declared `responseSchema` statuses and drops undeclared fields; `resource.dateOutput` sets the default date output of resource fields (`"iso"`, ...); `http.urlencoded.maxFields` (default 1000) answers 413 (`EC107`) past it. `http.cookies.secret` only signs cookies written with `{ signed: true }` (read with `request.signedCookie()`). `/ready` hides its check list in production unless `http.health.details: true`.

`http.logging` controls what request log entries carry: `{ body?: boolean, query?: boolean, redactQueryParams?: string[] }` (body/query default `true`). A route's `logging` option overrides it — use `logging: { body: false, query: false }` on routes that accept secrets or arbitrary text. Entries carry `request.toLogSnapshot()`, never the `Request` object, with credential query values masked in the URL.

## Per-env knobs

For one-off switches gated on environment, the canonical pattern is `Application.isProduction` (also `isDevelopment`, `isTest`):

```ts
import { Application } from "@warlock.js/core";

const config = {
  cookies: {
    secure: Application.isProduction,
  },
};
```

Avoid scattering `process.env.NODE_ENV === "production"` checks — they don't get the same default-handling.

### `app.publicUrl` — the app's public origin (5.15.0)

```ts title="src/config/app.ts"
import type { AppConfigurations } from "@warlock.js/core";

const appConfigurations: AppConfigurations = {
  appName: "My App",
  publicUrl: "https://example.com",
};

export default appConfigurations;
```

The one absolute-URL source every consumer that needs one — the sitemap
route, canonical links, OG tags, absolute URLs in mail — reads instead of
keeping its own copy. Optional in general (most apps have no consumer that
needs it yet); read it with `getPublicUrl()`, which returns `app.publicUrl`,
falling back to the `PUBLIC_APP_URL` env var, or `undefined` when neither is
set.

`getPublicUrl()` never throws — it is a consumer's job to fail loudly when it
requires the value. `@warlock.js/web`'s sitemap is the first such consumer:
with `web.sitemap.enabled: true` and no `app.publicUrl`/`PUBLIC_APP_URL` set,
generation refuses (`MissingPublicUrlError`, naming both) rather than falling
back to a request-derived host — a sitemap pointing at the wrong host is
worse than none. See the `generate-sitemap` topic of the `warlock-js-web` skill.

## Common patterns

### Adding a new subsystem

1. Create `src/config/<name>.ts` exporting a default object.
2. (Optional) Augment `ConfigRegistry` in a `.d.ts` if you want `config.get("<name>")` to autocomplete.
3. Read it where needed: `config.get("<name>")` or `config.key("<name>.field")`.

That's the whole flow. No barrel, no register call.

### Per-tenant config

For multi-tenancy, don't put per-tenant values in `src/config/`. Resolve at runtime from the tenant context and pass into the subsystem's per-call options (e.g. `Mail.config(tenant.mailSettings)`).

### Package config

Internal `@warlock.js/*` packages read from `config.get("<name>")` the same way app code does. When wiring a package config (e.g. `src/config/cache.ts`), the package surface (`cache.init()`) reads the registered values on boot.

## Gotchas

- **One `default` export per config file.** Anything else won't be picked up. A named export is invisible to the loader.
- **`env(key)` returns the env value coerced, not the literal string.** `env("HTTP_LOG")` returns `true`/`false`, not `"true"`. Type the default to match.
- **Don't mutate `config` at runtime.** It's read-only by convention. For dynamic overrides, fold into the call-site options (e.g. `cache.set(key, val, { driver: "redis" })`).
- **Per-request settings are kept until config changes.** `http.log`, `http.logPhases`, `app.localeCode`/`localeCodes`, `http.input.*`, `http.cookies.json`, `http.middleware` and `http.requestId` are read together once and re-read only after a write through `setConfig()` (or `set`/`unset`/`remove` on `@mongez/config`). A write into the object `config.list()` returns is not seen until `invalidateConfigReads()` is called. Code that derives values from config can cache them the same way: keep the value with `getConfigVersion()` and recompute when the number changes.
- **`Application.isProduction` is preferred over `process.env.NODE_ENV` checks** in config files — same source, but it survives `setEnvironment(...)` and reads consistently.
- **`warlock.config.ts` is the boot config; `src/config/` is the runtime config.** Putting runtime tuning into `warlock.config.ts` doesn't crash but won't be visible via `config.get(...)`.
- **`warlock add` keeps `agentKit.pick` current.** When `package.json` limits `agent-kit sync` to an allowlist (`agentKit.pick`, written by `create-warlock`), `warlock add` adds the `@warlock.js/*` and `@mongez/*` packages it installs, so their skills reach the coding agent. No allowlist, no change.

## See also

- The `warlock-conventions` topic — module layout, canonical imports, framework-wide invariants.
- The `pick-cache-driver` topic of the `warlock-js-cache` skill — picking and registering a cache driver in `src/config/cache.ts`.
- The `send-mail` topic — the `src/config/mail.ts` shape.
- The `store-file` topic — the `src/config/storage.ts` shape.

## Hide input for a family of URLs

```ts
import type { HttpConfigurations } from "@warlock.js/core";

export default {
  logging: {
    private: [
      { path: "/api/private", body: false, query: false },
      { path: /^\/credentials(?:\/|$)/, body: false },
    ],
  },
} satisfies HttpConfigurations;
```

String paths match a prefix at a segment boundary. Both string and regex rules
are checked against several pathname candidates: the raw path, the decoded path,
and the decoded path with dot segments resolved, each with repeated and trailing
slashes collapsed. Any match suppresses input, so normalization never narrows a
raw-path match. The matched route pattern is checked too, and the rules apply
even when no route matches. Matching rules combine and only remove input; a
route cannot re-enable fields they suppress. `query: false` also removes the
logged URL's query string.

With private policies configured, a request path that does not decode withholds
both body and query. The same holds for the matched route pattern: a route
pattern containing a `%` that does not decode (such as `/files/100%`) withholds
body and query on every request to that route. An undecodable configured prefix
suppresses its selected fields for all requests. Rules assume case-sensitive
routing defaults; with case-insensitive routing, use a regex with `i` and
include any custom semicolon delimiters in the matcher. The URL's original path
spelling is retained in the snapshot.

The rules are prepared once per `private` array. To change them at runtime, set
a new array (`config.set("http.logging.private", [...])`) rather than editing the
existing one in place.

When upgrading from 5.29, update redaction censors that inspect `context.request`:
it is a `RequestLogSnapshot`, with `url` and `route` (a string), rather than a
Request instance with `baseRequest.url` or `route.path`. Custom log calls can use
`request.toLogSnapshot()` to apply these same policies.

## Map domain errors at the HTTP edge

```ts title="src/config/http.ts"
import type { HttpConfigurations } from "@warlock.js/core";

class InventoryConflict extends Error {}

export default {
  errorMapper(error) {
    if (error instanceof InventoryConflict) {
      return { status: 409, message: error.message };
    }
    return undefined;
  },
  logging: { body: true, query: true, redactQueryParams: ["token"] },
} satisfies HttpConfigurations;
```

Keep the domain error class in an app module imported by both the service and
this config. Return `undefined` for errors you do not recognize; a mapped 5xx
is opaque unless the mapper explicitly chooses a public message.

## Format every JSON error response

`http.errorMapper` classifies thrown non-`HttpError` errors as `{ status, message?, payload? }`. It does not see existing `HttpError` subclasses, returned validation errors, helper responses, unmatched routes, or global rate-limit failures.

Use `http.errorResponse` when the application needs one JSON error envelope across those paths:

```ts title="src/config/http.ts"
import type { HttpConfigurations } from "@warlock.js/core";

export default {
  errorMapper: () => ({ status: 500 }),
  errorResponse({ status, requestId }) {
    return {
      error: {
        code: status >= 500 ? "serverError" : `http${status}`,
        message: status >= 500 ? "Internal server error." : "Request failed.",
      },
      requestId,
    };
  },
} satisfies HttpConfigurations;
```

The synchronous formatter receives `HttpErrorResponseContext`: `{ status: number, body: unknown, requestId: string }`. Narrow `body` before reading fields; it is the parsed, serialized JSON body. Return a JSON-serializable object or `undefined` to keep the original. The formatter changes only the body, preserving the HTTP status and headers except for recalculated content length, a `private, no-store` cache policy, and the correlation header. If it throws or cannot serialize its result, core logs the formatter error and retains the original body.

The hook covers status 400–599 with `application/json` or an `application/*+json` content type, including Fastify parsing errors, unmatched-route 404s, validation 422s, rate-limit 429s, and 500s. Warlock responses use the ID already stamped from `request.id`. Before Warlock creates a Request, the formatter receives Fastify's `request.id` and echoes that same value under `http.requestId.header` (default `X-Request-Id`). Setting `http.requestId.enabled: false` suppresses that header; without a stamped Warlock ID, the formatter falls back to Fastify's request ID even for routed responses. Keep request-ID headers enabled when the body must correlate with Warlock request logs. HTML pages, files, raw text, streams, and errors after headers have been sent are not reformatted. With no formatter configured, existing response shapes are unchanged.

Web data replies are never reformatted either. A reply to a request that carries the `x-warlock-data` header (client navigations, `refresh()`, and JavaScript `<Form>` submits) is part of the `@warlock.js/web` client's own wire format: a failed page action's 422 `{ actionData }`, the data 404 for an unknown `_action`, and loader errors on a client navigation reach the browser exactly as web wrote them, so `useActionData()` and form outcomes work under any formatter. JSON API errors on the same server are still formatted.

## Co-located configuration tests

`src/config/mail.spec.ts` and `src/config/mail.test.tsx` are never imported as
configuration. Discovery and reload also exclude `test`, `tests`, `__tests__`,
`__mocks__`, `__fixtures__`, and `fixtures` directories at any depth. A real
`src/config/tests.ts` remains ordinary configuration.
