---
title: "HTTP request"
description: The Request surface in Warlock — every public method grouped by purpose, with the patterns you'll reach for from controllers and middleware.
sidebar:
  order: 5
  label: "HTTP request"
---

`request` is the first parameter every controller and middleware receives. It's a thin shell around the Fastify request with helpers tuned for how Warlock apps actually read data — pulling validated fields off a schema, reading multipart files, checking the authenticated user, picking up locale-aware translations.

This page is the complete surface, grouped by what you're trying to do. Reach for it when autocomplete isn't enough or you want to know whether something exists before writing it yourself.

## Mental model

A `Request` wraps one HTTP request for its full lifetime. It carries:

- The **payload** — query string, route params, parsed body — already normalised into one merged map and individual buckets you can read.
- A **handle to the user** (`request.locals.user`) once `authMiddleware` has run.
- The **route** that matched and the **response** the controller will eventually use.
- **Locale-aware translation** via `t(...)` from `@warlock.js/core`.
- An **identity dictionary** — `request.id`, `request.ip`, `request.userAgent`.

You never construct a `Request` yourself. The framework hands one to every middleware and controller. Type it as `Request<Schema>` when a validation schema is attached so `request.validated()` returns the right shape.

```ts
import type { RequestHandler } from "@warlock.js/core";

export const listProductsController: RequestHandler = async ({ request, response }) => {
  const filters = request.all();
  const userId = request.locals.user.id;

  return response.success({ filters, userId });
};
```

## Reading input

Five everyday helpers cover ~90% of what you'll do:

| Method                                 | Returns                                   | Use when                                  |
| -------------------------------------- | ----------------------------------------- | ----------------------------------------- |
| `request.validated()`                  | schema-typed object                       | a schema is attached — always prefer this |
| `request.input(key, default?)`         | one field from merged input               | reading one named field                   |
| `request.all()`                        | full merged input (body + query + params) | passing everything to a service           |
| `request.allExceptParams()`            | body + query, no route params             | excluding `:id`-style params              |
| `request.only(keys)` / `.except(keys)` | subset / complement of `.all()`           | partial field passing                     |

`all()`, `allExceptParams()`, `only()`, `except()` and `request.body` return raw, unvalidated input. In development, passing one of those objects to a model's `merge()` or `set()` logs a one-time warning that points at `validated()`, so a column like `role` is not written from what the client sent. Nothing changes in production.

`input()` returns `any`. `validated()` returns the schema's `Infer` type. That's the headline difference — if you have a schema, never go back to `input()` for the validated fields.

### `validated()` and `validatedExcept()`

When a schema is attached to the handler (see [Validation](./validation.md)), call `request.validated()` to get the typed object:

```ts title="src/app/products/controllers/create-product.controller.ts"
import type { Request, RequestHandler } from "@warlock.js/core";
import { type CreateProductSchema, createProductSchema } from "../schema/create-product.schema";
import { createProductService } from "../services/create-product.service";

export const createProductController: RequestHandler<Request<CreateProductSchema>> = async ({
  request,
  response,
}) => {
  const data = request.validated();
  // data.name, data.price — typed

  const product = await createProductService(data);

  return response.successCreate({ product });
};

createProductController.validation = {
  schema: createProductSchema,
};
```

Pass an array of keys to narrow the return:

```ts
const { name, price } = request.validated(["name", "price"]);
```

Or use the complement form when you want everything except a few:

```ts
const data = request.validatedExcept("internalNote", "auditTag");
```

If validation hasn't happened yet (no schema attached, or validation failed before the handler ran), `validated()` returns `{}`. In practice you only call it from handlers behind a schema — the framework guarantees data is there. On a route with no schema at all (a webhook, say) it also returns `{}` for a real body, so in development it logs one warning per route naming the cause; read such routes with `input()` or `all()` instead.

### `input()`, `all()`, and friends

For routes without a schema, or for fields you didn't put in the schema (e.g. an opaque debug query param), reach for `input()`:

```ts
const sort = request.input("sort", "createdAt");
const page = request.input("page", 1);
```

`input()` reads from one merged map of `body + query + params`. Default values kick in when the key is missing — they do **not** kick in on `null` or empty string.

`all()` returns the full merged map. Useful when you're forwarding everything to a service:

```ts title="src/app/faqs/controllers/list-faqs.controller.ts"
import { type RequestHandler } from "@warlock.js/core";
import { listFaqsService } from "../services/list-faqs.service";

export const listFaqsController: RequestHandler = async ({ request, response }) => {
  const { data: faqs, pagination } = await listFaqsService({
    ...request.all(),
    organization_id: request.locals.user.organizationId,
  });

  return response.success({ faqs, pagination });
};
```

When you specifically don't want route params:

```ts
const body = request.allExceptParams();
```

And the everyday subset helpers:

```ts
const { name, email } = request.only(["name", "email"]);
const rest = request.except(["password", "token"]);
```

`pluck(keys)` is `only(keys)` plus deletion — handy when one service consumes a slice and another consumes the leftovers:

```ts
const credentials = request.pluck(["email", "password"]); // also removes them from request payload
const profile = request.all(); // no email/password here anymore
```

### Typed scalar shortcuts

When you want a coerced value without writing the conversion yourself:

| Method                          | Returns                              |
| ------------------------------- | ------------------------------------ |
| `request.string("name", "")`    | `string` (coerced via `String(...)`) |
| `request.int("id", 0)`          | `number` (via `parseInt`)            |
| `request.float("price", 0)`     | `number` (via `parseFloat`)          |
| `request.number("count", 0)`    | `number` (via `Number(...)`)         |
| `request.bool("active", false)` | `boolean` (handles "true"/"false")   |
| `request.email("email", "")`    | `string` lowercased                  |
| `request.idParam`               | `number` — shortcut for `int("id")`  |

These don't run the schema validator — they just coerce. For untyped admin endpoints they're great; for typed controllers, stick with `validated()`.

### Body / query / params individually

When you need to know **which segment** a value came from:

```ts
request.body; // parsed body only
request.query; // query string only
request.params; // route params only
```

You can also mutate them (rare, but useful in middleware that needs to inject defaults):

```ts
request.setBody("organization_id", request.locals.user.organizationId);
request.setQuery("status", request.input("status", "active"));
request.setParam("id", String(canonicalId));
```

These mutate the request's parsed payload. The merged `all()` and validated views update accordingly.

### Exact body bytes

A route declared with `rawBody: true` also exposes `request.rawBody` (a `Buffer`) and `request.rawBodyText()`, for signature checks. See [Reading the raw body for signatures](./routing-deep.md#reading-the-raw-body-for-signatures).

### Body content types

`input()`, `all()`, and `validated()` work the same way however the body
arrived. Every supported content type is parsed into the same body object:

| Content type                        | Parsed by                         | Typical sender                                                                                                                         |
| ----------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `application/json`                  | Fastify (built in)                | API clients, `fetch` with a JSON body                                                                                                  |
| `multipart/form-data`               | `@fastify/multipart`              | forms with files. See [Files](#files)                                                                                                  |
| `application/x-www-form-urlencoded` | Warlock's own parser (since 5.16) | plain HTML `<form>` posts, OAuth `form_post` callbacks such as [Sign in with Apple](/v/latest/auth/guides/login-with-providers/#apple) |

For urlencoded bodies, a key sent more than once becomes an array. Every other
key is a plain string:

```ts
// POST body: name=Hasan&tag=a&tag=b
request.input("name"); // "Hasan"
request.input("tag"); // ["a", "b"]
```

The urlencoded parser leaves bracket keys (`a[b]=1`) as they are. They are
then nested by the same logic every body type goes through, so they work
exactly as the same key would in JSON or a query string.

`http.bodyLimit` applies to all three content types. An urlencoded body over
the limit gets the same `413` as a JSON body.

### Dotted query keys

A query key with dots becomes a nested object: `?createdAt.from=2026-01-01&createdAt.to=2026-02-01` is read as `request.input("createdAt")` → `{ from: "2026-01-01", to: "2026-02-01" }`, or one leaf at a time with `request.input("createdAt.from")`. The same nesting applies to urlencoded bodies. A JSON body is the exception: its keys stay exactly as sent, so `{ "createdAt.from": "…" }` is read with `request.body["createdAt.from"]`, not by a dotted path.

### `has`, `set`, `setDefault`, `unset`

Mutating the merged payload for downstream services:

```ts
if (!request.has("status")) {
  request.setDefault("status", "active");
}

request.set("audited_by", request.locals.user.id);
request.unset("password", "passwordConfirmation");
```

`setDefault` is a no-op if the key already exists. `unset` accepts variadic keys.

## Files

Multipart uploads land on the request as `UploadedFile` instances. Two readers:

```ts
const avatar = request.file("avatar"); // single file → UploadedFile | undefined
const attachments = request.files("attachments"); // many files  → UploadedFile[]
```

The framework's multipart plugin attaches files to the body, so a schema with `v.file()` validators picks them up automatically:

```ts title="src/app/uploads/controllers/create-upload.controller.ts"
import { type Request, type RequestHandler } from "@warlock.js/core";
import { type UploadSchema, uploadSchema } from "../schema";
import { createUploadService } from "../services/create-upload.service";

export const createUploadController: RequestHandler = async ({ request, response }) => {
  const { files } = request.validated();

  const uploads = await Promise.all(
    files.map((file) =>
      createUploadService({
        file,
        organizationId: request.locals.user?.organizationId!,
        uploadedBy: request.locals.user?.uuid,
      }),
    ),
  );

  return response.success({ uploads });
};

createUploadController.validation = {
  schema: uploadSchema,
};
```

See [File uploads](../digging-deeper/file-uploads.md) for the full `UploadedFile` surface — sizing, validation, saving, and image transforms.

## Headers

```ts
const correlationId = request.header("X-Correlation-Id"); // value or null
const userAgent = request.header("user-agent", "unknown"); // with default
const allHeaders = request.headers; // full map (Fastify)

request.setHeader("X-Internal", "true"); // mutate (rare; usually for middleware)
```

The `header(name)` lookup is case-insensitive — pass `"X-Foo"` or `"x-foo"` interchangeably.

There's also `request.authorization` (the raw `Authorization` header), `request.authorizationValue` (the value after `Bearer ` or `Key `, without the scheme; an empty string for any other scheme or no header), and `request.accessToken` (just the bearer token portion, or `undefined` for non-bearer auth).

## Cancellation on disconnect

`request.signal` is an `AbortSignal` that aborts when the client disconnects before the response has finished. Hand it to long-running work so it stops when nobody is waiting for the answer:

```ts
export const exportReport: RequestHandler = async (request, response) => {
  // Stop on disconnect, or after 30 seconds, whichever comes first.
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]);
  const report = await reportService.build(request.input("range"), { signal });

  return response.success({ report });
};
```

It follows the response, not the request stream: reading the request body to the end does not abort it, and a response that finishes normally never aborts it. The abort reason is a `DOMException` named `"AbortError"`. The listener is attached the first time you read `request.signal` and is removed when the response closes, so requests that never ask for it pay nothing. Take the signal per request; do not keep it on a service that outlives the request.

## Identity

Helpers for "who is this request":

| Property                       | Type                  | Note                                                         |
| ------------------------------ | --------------------- | ------------------------------------------------------------ |
| `request.locals.user`          | your user model       | populated by `authMiddleware`; `undefined` on guest routes   |
| `request.id`                   | `string`              | 32-char request id, regenerated per request                  |
| `request.ip`                   | `string`              | client IP (Fastify's parsed value)                           |
| `request.realIp`               | `string`              | proxy-aware (`http.realIpHeader` → `x-forwarded-for` → `ip`) |
| `request.ips`                  | `string[]`            | the full forwarded-for chain                                 |
| `request.userAgent`            | `string \| undefined` | user-agent header                                            |
| `request.referer`              | `string \| undefined` | referer header                                               |
| `request.origin`               | `string`              | `Origin` header                                              |
| `request.originDomain`         | `string \| null`      | origin's hostname (no `www.`)                                |
| `request.method`               | `string`              | HTTP verb                                                    |
| `request.path`                 | `string`              | pathname only, no query string or hash (`/settings`)         |
| `request.url`                  | `string`              | pathname + query string (`/settings?locale=en`)              |
| `request.originalUrl`          | `string`              | path + query exactly as the client sent it                   |
| `request.originalPath`         | `string`              | pathname as sent, trailing slash kept                        |
| `request.fullUrl`              | `string`              | scheme + host + url, query string included                   |
| `request.domain` / `.hostname` | `string`              | hostname (no `www.`)                                         |
| `request.route`                | `Route`               | the matched route object                                     |

`request.locals.user` is only present after an auth middleware sets it. On guarded routes you can trust it; on public routes, you have to narrow:

```ts
if (request.locals.user) {
  // safe
}
```

Or use the `guarded()` helper from `src/app/shared/utils/router.ts` so every controller in the group can assume `request.locals.user` is set:

```ts title="src/app/shared/utils/router.ts"
import { authMiddleware } from "@warlock.js/auth";
import { router } from "@warlock.js/core";

export function guarded(callback: () => void) {
  router.group({ middleware: [authMiddleware("user")] }, callback);
}
```

```ts
guarded(() => {
  router.get("/me", meController); // request.locals.user is guaranteed
});
```

The user model is your project's class — typically `User` from `src/app/users/models/user`. Type the request as `Request<Schema> & { user: User }` if your auth middleware narrows the type by default in your project.

## Translation

Every request carries a locale-bound translator. Translate with `t(...)` from `@warlock.js/core`; it uses the current request's locale:

```ts
import { t } from "@warlock.js/core";

const message = t("welcome.greeting", { name: request.locals.user.firstName });
```

> `request.t()` and `request.trans()` exist as the per-request binding that `t()` delegates to. App code should call `t()`.

The locale is resolved from (in order):

1. The `?locale=` query string
2. The `warlock.locale-preference` cookie (only when its value is in `app.localeCodes`)
3. The `locale` header
4. The `locale` cookie
5. `config.key("app.localeCode")` (the default)

When `app.localeCodes` is declared, a value outside it counts as absent and the default applies.

You can force a different locale on a single call with `request.transFrom("ar", "welcome.greeting", ...)`, or set the request's locale for downstream code:

```ts
request.setLocaleCode("ar");
```

`t(keyword, placeholders?)` reads from the request context, so it also works inside services and use-cases where you don't have a request parameter:

```ts
import { t } from "@warlock.js/core";

if (!result) {
  return response.unauthorized({ error: t("auth.invalidCredentials") });
}
```

Real example:

```ts title="src/app/auth/controllers/login.controller.ts"
import { t, type Request, type RequestHandler } from "@warlock.js/core";
import { type LoginSchema, loginSchema } from "../schema/login.schema";
import { loginUseCase } from "../use-cases/login.use-case";

export const login: RequestHandler<Request<LoginSchema>> = async ({ request, response }) => {
  const result = await loginUseCase({
    data: request.validated(),
    deviceInfo: {
      userAgent: request.userAgent,
      ip: request.ip,
    },
  });

  if (!result) {
    return response.unauthorized({ error: t("auth.invalidCredentials") });
  }

  return response.success(result);
};

login.validation = { schema: loginSchema };
```

Three locale signals show up in twelve lines: `request.userAgent`, `request.ip`, and `t(...)` for the localized error message.

## Cookies

```ts
const themeRaw = request.cookie("theme"); // parsed value (auto-JSON if possible) or undefined
const theme = request.cookie("theme", "light"); // with default

const hasSession = request.hasCookie("session_id");
const all = request.cookies; // full map
const ref = request.cookie("ref", "", { json: false }); // always the raw string
const owner = request.signedCookie("cartOwner"); // verified; undefined if missing or edited
```

Cookies are parsed by the framework's cookie plugin — they arrive on the request as already-decoded values. A cookie is whatever the client sent: `request.cookie()` parses a value that is valid JSON, so the client also picks its type; pass `{ json: false }` (or set `http.cookies.json: false`) to always get a string. For a value the client must not change, write it with `response.cookie(name, value, { signed: true })` and read it with `request.signedCookie(name, defaultValue?)`, which needs `http.cookies.secret` and returns the default for an edited or unsigned value. Set cookies on the **response** via `response.cookie(name, value, options)` — see [HTTP response](./http-response.md#cookies).

`request.cookie(name)` and `request.hasCookie(name)` throw `CookieJarUnavailableError` when `@fastify/cookie` isn't registered on the Fastify instance, instead of quietly returning `undefined` / `false` — a by-name read is a deliberate assertion that the cookie should be readable, so a missing jar is a configuration fault, not an absent cookie. `request.cookies` (the plain map) stays lenient and returns `{}` in the same situation.

## Use-cases by example

### Reading one field

```ts
const search = request.input("search", "");
```

### Reading every field from a typed schema

```ts
const data = request.validated();
```

### Reading user identity on a guarded route

```ts
const userId = request.locals.user.id;
const orgId = request.locals.user.organizationId;
```

### Mixing validated + extra

```ts
const data = request.validated();
const sort = request.input("sort", "createdAt");

const result = await listService({ ...data, sort });
```

### Forwarding everything plus an injected field

```ts
const result = await listService({
  ...request.all(),
  organization_id: request.locals.user.organizationId,
});
```

### Reading a header for tracing

```ts
const correlationId = request.header("X-Correlation-Id") ?? request.id;
log.info("orders", "create", { correlationId });
```

### Reading a typed param

```ts
router.get("/orders/:id", getOrderController);

// inside the controller
const id = request.idParam; // typed number
```

### `path` and `url`

`request.path` is the pathname alone: for `/settings?locale=en` it is `/settings`, so it can be compared with a route or an allowlist entry directly. `request.url` keeps the query string (`/settings?locale=en`). An empty path reads as `/`.

### Original path and the trailing slash

Core drops one terminal slash from every incoming URL before routing, so `/docs` and `/docs/` reach the same route and `request.path` and `request.url` are the same for both. When a handler must tell them apart, read `request.originalPath` (pathname only) or `request.originalUrl` (pathname plus query string). Both show the URL as the client sent it, before the slash normalization and before any `rewriteUrl` you configured, in production and in the dev server.

```ts
// GET /docs/?page=2
request.path; // "/docs"
request.originalPath; // "/docs/"
request.originalUrl; // "/docs/?page=2"
```

The typical use is a static site or directory index: serve `index.html` for `/docs/`, and redirect `/docs` to `/docs/` so relative links in the page resolve correctly.

```ts
router.get("/docs/*", (request, response) => {
  if (!request.originalPath.endsWith("/") && isDirectory(request.path)) {
    return response.redirect(request.originalPath + "/");
  }
  // serve the file or the directory index
});
```

The wildcard `*` param is read from the normalized path, so `/docs/guide/` and `/docs/guide` both give `guide` (never `guide/`); use `originalPath` when the trailing slash matters.

## Gotchas

- **Prefer `validated()` over `all()` whenever a schema is attached.** `validated()` is typed, validated, and reflects the schema's transforms (trimmed strings, coerced numbers). `all()` is `any` and skips validation entirely.
- **`input()` returns `any`.** Cast or pipe it through validation if you need a strict type. Untyped inputs are how `undefined` slips into service calls.
- **`request.locals.user` is undefined on guest routes.** Always narrow before reading or use the `guarded()` group helper so every route inside the group has it.
- **Default values fire on missing keys, not empty values.** `request.input("name", "John")` returns `""` for an empty string body field, not `"John"`. Handle empty strings explicitly if they matter.
- **`request.body` is the **parsed** body, not the raw one.** Don't `JSON.parse` it again — Fastify and the framework's parser already did. Use `all()` / `validated()` for normal field access.
- **Path-param names must match the URL pattern.** `router.get("/:id", ...)` exposes `request.input("id")` and `request.idParam`. A typo in the controller (`request.input("Id")`) silently returns `undefined`.

## See also

- **[Controllers](./03-controllers.md)** — the thin-function shape that consumes `request`.
- **[HTTP response](./http-response.md)** — the other half of the handler signature.
- **[Validation](./validation.md)** — attaching seal schemas so `validated()` returns a typed object.
- **[Middleware](./middleware.md)** — code that runs before the controller and can short-circuit the response.
- **[File uploads](../digging-deeper/file-uploads.md)** — the full `UploadedFile` surface that `request.file()` returns.
