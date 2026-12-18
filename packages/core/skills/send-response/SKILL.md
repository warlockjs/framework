---
name: send-response
description: 'Send HTTP responses via @warlock.js/core''s Response helpers — success/error variants, status helpers, redirects, files, streams, and SSE. Picking the right helper carries the HTTP semantic without manual status codes. Triggers: `response.success`, `response.successCreate`, `response.notFound`, `response.forbidden`, `response.badRequest`, `response.sendFile`, `response.stream`, `response.sse`, `response.replay`, `retainEvents`, `retainChunks`, `backpressure`, `@warlock.js/core/errors`, `ResourceNotFoundError`, `ForbiddenError`, `request.cookie`, `request.hasCookie`, `CookieJarUnavailableError`; "return a 201 from a controller", "send a file", "stream Server-Sent Events", "throw HTTP-shaped errors from services"; typical import `import type { RequestHandler, Response } from "@warlock.js/core"`. Skip: controller shape — the `create-controller` topic; route registration — the `register-route` topic; competing patterns: hand-rolled status codes via `reply.code(404).send(...)`, raw Fastify reply.'
---

# Warlock — send a response

`Response` is the helper-rich object passed to every controller. Pick the helper that matches the outcome — the helper carries the status code, so you almost never set one by hand.

## The shape

```ts
import type { RequestHandler } from "@warlock.js/core";

export const myController: RequestHandler = async ({ request, response }) => {
  // …choose a helper and return it
  return response.success({ data: "…" });
};
```

Always `return response.<helper>(...)`. The return value drives Fastify's send.

## Success helpers

| Method                         | Status | When                             |
| ------------------------------ | ------ | -------------------------------- |
| `response.success(data?)`      | 200    | normal read / update             |
| `response.successCreate(data)` | 201    | resource created (POST)          |
| `response.noContent()`         | 204    | delete succeeded, no body needed |

```ts
return response.success({ products: [...] });

return response.successCreate({ product });

return response.noContent();
```

`response.success()` (no argument) defaults to `{ success: true }` — useful for void operations that still need a body.

## Client-error helpers

| Method                         | Status | When                                 |
| ------------------------------ | ------ | ------------------------------------ |
| `response.badRequest(data)`    | 400    | malformed or invalid input           |
| `response.unauthorized(data?)` | 401    | missing/invalid auth token           |
| `response.forbidden(data?)`    | 403    | authenticated but not allowed        |
| `response.notFound(data?)`     | 404    | record missing                       |
| `response.conflict(data?)`     | 409    | uniqueness violation, state conflict |

```ts
return response.badRequest({ error: t("validation.invalid") });

return response.unauthorized({ error: t("auth.invalidCredentials") });

return response.forbidden({ error: t("permission.denied") });

return response.notFound({ error: t("product.notFound") });

return response.conflict({ error: t("product.duplicateSku") });
```

Most error helpers accept an optional payload — if you omit it, they send a default `{ error: "<status name>" }` shape.

## Redirects

```ts
return response.redirect("/login"); // 302
return response.redirect("/new-home", 301); // permanent
```

A target from the request (`?next=`, `returnTo`) goes through `safeRedirect()`:
same-origin paths and allow-listed origins pass, anything else (`//evil.com`,
`javascript:`) becomes the fallback.

```ts
import { safeRedirect, type RequestHandler } from "@warlock.js/core";

export const afterLoginController: RequestHandler = async ({ request, response }) => {
  return response.redirect(
    safeRedirect(request.input("next"), {
      allowedOrigins: ["https://app.example.com"],
      fallback: "/dashboard",
    }),
  );
};
```

## Files

```ts
// stream a file from disk
return response.sendFile("/abs/path/to/file.pdf");

// cache for 1 year (default)
return response.sendCachedFile("/abs/path/to/asset.css");

// send a buffer with content type
return response.sendBuffer(buffer, { contentType: "image/png" });
```

`SendFileOptions` lets you set `cacheTime`, `immutable`, `inline`, `filename` (download attachment name).

`sendFile` answers a single `Range: bytes=…` with 206 + `Content-Range` (416 when the range starts past the end; `If-Range` honoured; several ranges get the whole file) and always sends `Accept-Ranges: bytes`. A file that fails mid-read answers an opaque 500; the path stays in the log.

Server faults stay opaque: an `Error` passed as a body (`response.serverError(error)`), a `toJSON()` that throws while a returned value is sent, or a throwing hook answers `500 { error: "Internal server error." }` (plus `requestId` and `stack` in development) and the message goes to the log. Send the body you want the client to read, never the `Error` itself.

Compression is `http.compression` (see the `configure-app` topic): set `Content-Encoding: identity` on a response to send it uncompressed.

Conditional requests are handled for you (RFC 9110): `If-None-Match` compares weakly (`W/"a"` matches `"a"`) and answers 304 on GET/HEAD; `If-Match` compares strongly (a `W/` tag never passes) and answers 412. For your own ETags, use the same helper:

```ts
import { evaluateConditionalRequest, type RequestHandler } from "@warlock.js/core";

export const showDocumentController: RequestHandler = async ({ request, response }) => {
  const etag = `"doc-42-v7"`;
  const outcome = evaluateConditionalRequest({
    method: request.method,
    etag,
    ifMatch: request.header("if-match"),
    ifNoneMatch: request.header("if-none-match"),
  });

  if (outcome === "not-modified") return response.setStatusCode(304).send();
  if (outcome === "precondition-failed") return response.setStatusCode(412).send();

  return response.header("ETag", etag).success({ id: 42 });
};
```

`response.xml(string | XMLable, statusCode?)` sends `application/xml` — pass a raw XML string, or anything with a `toXML(): string` method (structural, so core never depends on `@warlock.js/sitemap`). This is for BOUNDED values only: a raw string, or a single `@warlock.js/sitemap` `Sitemap` under the sitemaps.org 50,000-URL / 50MB ceiling. `SitemapIndex` has no `toXML()` — it is the streaming path for larger URL sets and does not fit in one response body. It writes shards plus a master index as FILES via `saveTo`/`publish`, and those files are served directly rather than passed through `xml()`. In Warlock web this is the `web.sitemap` config: `enabled`, `outputDir` (default `storagePath("sitemap")`), and `path` (default `/sitemap.xml`) — the app serves the generated files from `outputDir` at that route, it never builds a `SitemapIndex` response inline.

## Streams

```ts
const stream = response.stream("text/plain");

stream.send("first chunk\n");
stream.send("second chunk\n");
stream.end();
```

`response.stream(contentType?, { retainChunks? })` returns a controller with `.send(chunk)`, `.render(reactNode)`, `.end()`, and an `.ended` getter, plus `await .write(chunk)` / `await .drain()` (wait for a slow client; `false` once it left), `.backpressured`, `.signal` (aborted on client disconnect) and `.onDisconnect(fn)`. Use for large dynamic payloads where buffering would blow memory; loop on `await stream.write(chunk)` when the producer can outrun the client. Calling `.send()` after `.end()` throws; after a client disconnect it is a silent no-op. Written chunks are not kept on `response.body` unless `retainChunks` asks for a tail.

## Throwing HTTP errors

Most of the time, controllers don't need to _choose_ an error helper — they throw from the service layer instead. The request middleware (`http/middleware/inject-request-context.ts`) catches every `HttpError` subclass and produces the matching response. The error classes mirror the helpers above:

```ts
import {
  ResourceNotFoundError, // 404
  UnAuthorizedError, // 401
  ForbiddenError, // 403
  BadRequestError, // 400
  ConflictError, // 409
  NotAcceptableError, // 406
  NotAllowedError, // 405
  ServerError, // 500
  HttpError, // base class — `new HttpError(status, message, payload?)` for arbitrary codes
} from "@warlock.js/core";

declare const id: string;

throw new ResourceNotFoundError("product.notFound");
throw new ForbiddenError("permission.denied", { resource: "product", id });
throw new ConflictError("user.duplicateEmail");
```

A program that must not load the framework (a standalone helper, a worker
bundle) imports the same classes from `@warlock.js/core/errors`, which pulls in
nothing else. Domain errors that cannot extend `HttpError` get a status at the
edge through `http.errorMapper` (`(error, request) => ({ status, message?, payload? }) | undefined`);
anything unmapped and not an `HttpError` answers an opaque `500`.

Each class takes `(message, payload?)`. The framework keeps the optional
detail nested under `payload`:

```json
{
  "error": "Product not found",
  "payload": { "id": 42 }
}
```

Every unhandled error response also carries
`Cache-Control: private, no-store`, regardless of status. The floor is
applied once at the shared error funnel, so API-route errors cannot be stored
and replayed across users. In development mode, the stack trace and the
`requestId` are included too; production bodies stay generic.

Every 5xx also writes exactly one `error`-level log record (`module: "http"`,
`action: "request.<phase>"`) with the method, pathname, route name and pattern,
handler, the middleware that threw (when it was one), phase, error, stack and
request id. A 4xx is never logged as an error, and a returned `503` is treated
as an intentional "unavailable" answer rather than a failure.

Pick the class, throw from the service or use-case, and forget about response shaping at the call site. The controller stays focused on the success path:

```ts
export const getProductController: RequestHandler = async ({ request, response }) => {
  const product = await getProductService(request.input("id")); // throws ResourceNotFoundError on miss
  return response.success({ product });
};
```

See the `create-controller` topic for the "throw from service, return from controller" pattern.

## Server-Sent Events

```ts
const sse = response.sse();

sse.send("tick", { count: 1 }); // event name, data, optional id
sse.send("tick", { count: 2 }, "msg-2"); // third arg is the SSE event id
sse.comment("keep-alive"); // invisible to the client, prevents timeout
sse.end();
```

For streams that can outrun the client (terminals, log tails, big feeds), `await sse.write(event, data)` instead of `send()`: it waits until the client has caught up and resolves `false` once the client is gone. `sse.drain()` waits without sending, `sse.backpressured` reports a backed-up transport, and `sse.signal` aborts on disconnect. Sent events are not kept on `response.body`; `response.sse({ retainEvents: n })` keeps the last `n` for logging/tests (default 0).

`response.sse()` returns a controller with `send(event, data, id?)`, `comment(text)`, `end()`, `onDisconnect(handler)`, and an `.ended` getter. The `send` signature is positional — `event` name first, then the `data` payload (JSON-stringified for you), then an optional event `id`. Line breaks (and NUL) in the event name and `id` are removed, so values built from user input cannot inject SSE fields. After the client disconnects, `send`/`comment` become silent no-ops and any `onDisconnect` handlers fire (a handler that throws is logged; the rest still run) — register cleanup there:

```ts
const sse = response.sse();
const listener = (chunk: string) => sse.send("chunk", { chunk });

eventBus.on(messageId, listener);
sse.onDisconnect(() => eventBus.off(messageId, listener));
```

Browsers consume SSE via `new EventSource(url)`. Cheaper than websockets when you only need server-to-client push.

## Setting headers and cookies

```ts
response.header("X-Total-Count", "42");

// JSON-wrapped (default) — round-trips with request.cookie("prefs")
response.cookie("prefs", { theme: "dark" });

// Plain string — use raw: true for session tokens / opaque IDs that
// shouldn't be JSON-quoted on the wire
response.cookie("session_id", "abc.def.ghi", { raw: true });

// Deliberately readable by client-side JS — opt out explicitly
response.cookie("theme", "dark", { httpOnly: false });

response.clearCookie("session_id");
```

`response.cookie()` JSON-stringifies the value by default so structured cookies round-trip cleanly with `request.cookie(name)`. Pass `{ raw: true }` to skip the wrapping for plain-string cookies (session tokens, opaque IDs, simple flags). The `CookieOptions` type extends Fastify's `CookieSerializeOptions` with the `raw` flag.

### Secure by default (4.10.0)

Every response cookie gets `httpOnly: true`, `sameSite: "lax"`, and `secure: true` outside development, unless you override them:

| Flag       | Default                       | Why it's the default                                      |
| ---------- | ----------------------------- | --------------------------------------------------------- |
| `httpOnly` | `true`                        | without it, any injected script can read the cookie       |
| `sameSite` | `"lax"`                       | without it, the cookie rides along on cross-site requests |
| `secure`   | `true`, except in development | without it, the cookie travels in cleartext               |

`secure` is relaxed in development only — browsers drop a `Secure` cookie over plain http, which would silently break every local login. It stays on in test and staging.

Precedence, lowest to highest: **framework defaults → `http.cookies.options` → the per-call `options` argument.** Set an app-wide policy in config, override per cookie when a specific one genuinely needs different treatment.

### Reading cookies back — `request.cookie()` / `request.hasCookie()` throw when the jar is unavailable (5.15.0)

`request.cookie(name)` and `request.hasCookie(name)` are a deliberate
by-name assertion — "this cookie should be readable here" — so when
`@fastify/cookie` is not registered on the Fastify instance, both now
**throw `CookieJarUnavailableError`** naming the missing cookie, instead of
silently returning `undefined` / `false`. Register the plugin (see core's
`http/plugins.ts`) before reading cookies by name.

### Signed cookies and raw reads (5.53)

`http.cookies.secret` signs nothing on its own. Write tamper-proof values with
`response.cookie(name, value, { signed: true })` and read them with
`request.signedCookie(name, defaultValue?)`, which returns the default for a
missing, unsigned or edited cookie; both throw naming `http.cookies.secret`
when it is unset. `request.cookie(name, defaultValue, { json: false })` (options type `RequestCookieOptions`; or
`http.cookies.json: false` app-wide) returns the raw string instead of a
JSON-parsed, client-typed value.

```ts
response.cookie("cartOwner", ownerId, { signed: true });
const ownerId = request.signedCookie("cartOwner");
```

`request.cookies` (the plain getter, no by-name assertion) is unchanged and
stays lenient — it returns `{}` when the jar is unavailable, because the
framework's own opportunistic reads (e.g. locale resolution) must not throw
on a request that simply has no jar.

These are the flags whose absence never fails a test and is fatal in production: the app works perfectly and is simply insecure. Opting out is now explicit and visible in review.

These mutate the response in place; chain or call before the final `return response.<helper>()`.

### `Content-Security-Policy` (5.12.0)

Security headers (`http.securityHeaders`, on by default, see the `configure-app`
topic) are set on the Node response before routing, so every response has them;
a route can override with the `securityHeaders` route option (`{ frameAncestors: [...] }`
or `false`).

Opt in via `http.csp.enabled` in `src/config/http.ts` (see
the `configure-app` topic for the full shape).
When enabled, every response through the shared request funnel
(`http/middleware/inject-request-context.ts`, the same seam that stamps
`X-Request-Id`) gets a `Content-Security-Policy` header — `-Report-Only`
instead when `reportOnly: true` — built from the framework's default policy
merged with your `directives`, with the current request's CSP nonce always
appended to `script-src`. It is a no-op, and adds no header, while `http.csp`
is unset — every existing app is unaffected until it opts in.

A route can still override it — call `response.header("Content-Security-Policy", ...)`
from a controller or middleware that runs after the funnel, and your value
wins, same as any other header.

### Header values from user input

`escapeHeaderValue(value)` removes CR/LF and other control characters (tabs
stay) and replaces non-Latin-1 characters with `?`, so input can neither split
a header nor make Node throw a 500:

```ts
import { escapeHeaderValue, type RequestHandler } from "@warlock.js/core";

export const exportController: RequestHandler = async ({ request, response }) => {
  response.header("X-Export-Name", escapeHeaderValue(request.input("name")));
  return response.success({ ok: true });
};
```

SSE `event`/`id` fields are already single-lined by `response.sse()`
(`toSingleLineSseField()` is exported for custom writers).

## Common patterns

### Localized error

```ts
import { t, type RequestHandler } from "@warlock.js/core";

declare function attemptLogin(email: string, password: string): Promise<{ token: string } | null>;

export const loginController: RequestHandler = async ({ request, response }) => {
  const result = await attemptLogin(request.input("email"), request.input("password"));

  if (!result) {
    return response.unauthorized({ error: t("auth.invalidCredentials") });
  }

  return response.success(result);
};
```

### Created with link header

```ts
const product = await createProductService(request.validated());

response.header("Location", `/products/${product.id}`);

return response.successCreate({ product });
```

### Streaming an LLM reply

```ts
import type { AgentContract } from "@warlock.js/ai";
import { type RequestHandler } from "@warlock.js/core";

declare const myAgent: AgentContract; // an ai.agent(...) instance

export const chatController: RequestHandler = async ({ request, response }) => {
  const stream = response.stream("text/event-stream");
  const run = myAgent.stream(request.input("message"));

  for await (const event of run) {
    if (event.type === "agent.trip.streaming") {
      stream.send(`data: ${JSON.stringify({ delta: event.delta })}\n\n`);
    }
  }

  stream.end();
};
```

(For the agent surface itself, see `@warlock.js/ai/skills/subskills/agent.md`.)

### Replaying a cached response

For cache-pattern middleware (idempotency, response cache) that needs to send a previously-captured response without re-running the controller:

```ts
return response.header("X-Cache", "HIT").replay({
  status: cached.status,
  body: cached.body,
  contentType: cached.contentType,
  headers: cached.extraHeaders,
});
```

`replay()` sets the status, content-type, and extra headers, then calls `send(body)` so the full event lifecycle still fires — cross-cutting observers (logger, metrics) stay consistent between fresh and replayed responses. Built-in `middleware.idempotency` and `middleware.cache` use this internally; reach for it when writing your own cache-pattern middleware.

## Gotchas

- **Don't manually set the status code.** Use the matching helper. `response.send(...)` with a hand-rolled status loses error-handler integration.
- **Don't call multiple helpers.** First helper wins; subsequent calls log a "response already sent" warning.
- **Don't hand-set `secure: Application.isProduction` any more.** Since 4.10.0 `secure` already tracks the environment (on everywhere except development). Writing it by hand narrows the default — it would also switch `secure` off in test and staging.
- **`ResponseStatus` is not the list of valid status keys.** It names the codes the framework sends (now including `GONE` 410, `BAD_GATEWAY` 502, `GATEWAY_TIMEOUT` 504, `UNSUPPORTED_MEDIA_TYPE` 415, `REQUEST_TIMEOUT` 408, `NOT_IMPLEMENTED` 501). A route's `responseSchema` is keyed by `HttpStatusCode` (any standard code `100` to `599`), so a code the enum lacks is still declarable.
- **Streaming and SSE consume the response.** No `response.success(...)` afterward — call `stream.end()` / `sse.end()` to finish.

## See also

- The `create-controller` topic — what calls `response.<helper>()` from.
- The `register-route` topic — wiring the controller to a URL.
- The `warlock-conventions` topic — when to use HTTP error helpers vs `throw`.

## Stream wire format, headers and synchronous producers

```ts
const sse = response.sse({
  headers: { "Cache-Control": "private, no-store" },
  maxQueuedBytes: 1024 * 1024,
  onOverflow: "disconnect",
});
sse.send(undefined, { status: "ready" }); // no event field: EventSource.onmessage
sse.enqueue(undefined, "already serialized\nsecond line", undefined, { raw: true });
```

The positional `send(event, data, id?, options?)` and `write(...)` calls still work.
An undefined event omits `event:`. Data is JSON by default; `{ raw: true }` requires
string data and emits one safe `data:` line per input line. Event/id line breaks
and NUL are removed, so raw data cannot inject event fields.

Both `sse({ headers })` and `stream(contentType, { headers })` apply caller headers
before flushing. Cache-Control keeps the safe stream default unless explicitly
set in options.headers; a pre-existing global cache header does not override it.
Caller protocol headers are filtered case-insensitively before applying overrides.
Both helpers use chunked HTTP/1.1 framing, set their own content type, and preserve
Connection: close during graceful drain. Content-Length cannot override framing.

Use synchronous `enqueue()` for event-bus producers. It returns false when closed
or overflowing. The byte cap includes queued UTF-8 data and Node's unsent buffer.
It defaults to 1 MiB for enqueue; `onOverflow: "disconnect"` aborts the signal and
runs disconnect cleanup, while `"drop"` rejects the newest chunk so the producer
can schedule a resync. Every drop increments controller.dropped, including drops
from send/write/render/comments. write() still returns false only when ended or
disconnected; true means ready to continue, so inspect dropped when using drop
mode. A single event exceeding the byte cap is always rejected (and disconnects
in the default overflow mode). Choosing maxQueuedBytes also bounds send/write/render and
SSE comments; using enqueue switches subsequent writes on that controller into
bounded mode. `drain()` waits for both queues. `end()` stops accepting new output
and flushes already accepted queued output before ending. Without a byte cap or
enqueue, send/write retain their existing behavior.

Graceful HTTP/1 drain tracks raw responses, including hijacked replies. Before
headers flush it adds Connection: close; already-streaming replies finish and
then have their idle connections reaped. A hand-written hijacked writer that sets
its own Connection header must preserve close during drain rather than overwrite
it with keep-alive. Headers already on the wire cannot be changed.

On HTTP/2, SSE and stream helpers omit connection-specific and Transfer-Encoding
headers. Graceful drain sends GOAWAY and closes sessions once active streams finish;
HTTP/1.1 keeps its existing Connection: close behavior. HTTP/1.0 uses close-delimited responses without Transfer-Encoding. The shutdown timeout still
bounds a stream that never finishes.

`http.serverOptions: { http2: true }` uses session draining by default. The
framework maps idle-connection shutdown to session tracking on HTTP/2, so Fastify
never receives its unsupported `forceCloseConnections: "idle"` setting.

## Complete backpressure examples

```ts title="src/app/events/controllers/events.controller.ts"
import type { RequestHandler } from "@warlock.js/core";

export const eventsController: RequestHandler = async ({ response }) => {
  const sse = response.sse({ retainEvents: 2 });
  try {
    for (const count of [1, 2, 3]) {
      if (sse.signal.aborted || !(await sse.write("tick", { count }))) break;
    }
    await sse.drain();
  } finally {
    sse.end();
  }
};

export const exportController: RequestHandler = async ({ response }) => {
  const stream = response.stream("text/plain", { retainChunks: 1 });
  try {
    for (const line of ["id,name\n", "1,Anvil\n"]) {
      if (stream.signal.aborted || !(await stream.write(line))) break;
    }
    await stream.drain();
  } finally {
    stream.end();
  }
};
```

Retention keeps only the requested tail in `response.body` for inspection; it
is not a buffer to replay the whole stream. Neither controller's `signal`
aborts on its normal `end()`.

```ts title="src/app/catalog/services/require-product.service.ts"
import { ResourceNotFoundError } from "@warlock.js/core/errors";

export function requireProduct<T>(product: T | null | undefined): T {
  if (product == null) throw new ResourceNotFoundError("Product not found");
  return product;
}
```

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

## Typed domain failures

`AppError<Details, Code>` is available from `@warlock.js/core` and the lightweight
`@warlock.js/core/errors` entry. Its constructor is
`new AppError(code, status, publicMessage, details?)`. Status must be an integer
from 400 to 599. The message and details are explicitly public, including for
5xx errors: never put diagnostics, credentials or private records there.

```ts
import { AppError } from "@warlock.js/core/errors";

throw new AppError("quotaExceeded", 429, "Try again later.", { retryAfter: 30 });
```

The default response is
`{ error: { code: "quotaExceeded", message: "Try again later.", details: { retryAfter: 30 } } }`.
Absent details are omitted; `false`, `0` and `null` details are preserved. Errors
retain the private, no-store cache policy, and server failures are logged.

`AppError` and `HttpError` are separate `Error` subclasses. Existing `HttpError`
constructors, inheritance, `payload` and legacy `{ error: message, payload? }`
bodies remain unchanged. Both bypass `http.errorMapper`; ordinary errors retain
the existing opaque 500 fallback. Choose `AppError` for new domain failures
that need stable codes, and keep existing HTTP error subclasses as they are.

`http.errorResponse` receives an optional typed `appError` alongside `body`,
`status` and `requestId`. No per-error mapper is needed:

```ts
import type { HttpErrorResponseFormatter } from "@warlock.js/core";

const errorResponse: HttpErrorResponseFormatter = ({ appError, requestId }) => {
  if (!appError) return undefined; // keep other JSON errors unchanged
  return {
    error: {
      code: appError.code,
      message: appError.publicMessage,
      ...(appError.details === undefined ? {} : { details: appError.details }),
    },
    requestId,
  };
};
// Set this function as http.errorResponse in your HTTP configuration.
```

The context also has `request` (the Warlock request this reply answers) and `error` (the thrown value); both are
`undefined` for replies sent before routing (unmatched URL, rejected body, global rate limit). Capture 5xx failures from
the formatter with `request?.route?.path`, `request?.method`, `request?.locals.user` and `requestId`, and return `undefined`
to keep the body.

The formatter sees the original instance only for thrown `AppError`s handled
by the request lifecycle. Early Fastify rejections and returned helper responses
have no `appError`; use `body` and `status` for those cases. Do not spread an
error instance into the response.
