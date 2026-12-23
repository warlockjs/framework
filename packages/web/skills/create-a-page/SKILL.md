---
name: create-a-page
description: "Create an SSR React page under `src/web/**`. Put route, cache, validation, middleware, metadata, and sitemap policy in `config`; put `config`, `loader`, `register`, and actions in `.setup.ts`; keep default and named components in `.page.tsx`. Triggers: `*.page.tsx`, `PageConfig`, `config.route`, `config.cache`, `config.validation`, `config.middleware`, `config.metadata`, `config.sitemap`, `PageLoader`, `PageProps`, `error.page.tsx`, `register`, `[...slug]`."
---

# Warlock — create a page

A page is any `*.page.tsx` beneath `src/web/` — the page root. Its URL is either a declared `route` or one derived from its own location; its default export renders React.

## Named `ErrorBoundary`

Export a named `ErrorBoundary` from an app, layout, or page module to render a failure at that level. It receives the original `error` and the resolved HTTP `status`; an error without a resolved status is `500`.

```tsx
export function ErrorBoundary({ error, status }: { error: unknown; status: number }) {
  return (
    <main>
      <h1>{status}</h1>
      <p>{String(error)}</p>
    </main>
  );
}
```

The closest authored boundary handles the failure. Keep the boundary itself defensive: if it throws, Warlock escalates to the next boundary or framework fallback.

## Page setup file

Pair `product-details.page.tsx` with `product-details.setup.ts`. The UI file
owns components; the setup file owns `config` (including `config.metadata`), `loader`, actions,
and universal `register()`. See `use-page-setup-files` for the complete contract. Do not value-import it from the component; type-only
imports preserve loader inference:

```ts title="src/web/products/paired-product.setup.ts"
import type { PageLoader } from "@warlock.js/web";

export const loader = (async () => ({
  product: { name: "Example product" },
})) satisfies PageLoader;
```

```tsx title="src/web/products/paired-product.page.tsx"
import type { loader } from "./paired-product.setup";
import type { PageProps } from "@warlock.js/web";

export default function ProductDetailsPage({ data }: PageProps<typeof loader>) {
  return <h1>{data.product.name}</h1>;
}
```

Every export has one owner. Duplicate logic exports
fail; `register()` remains browser-safe and runs on server and client. A
type-only loader import is sufficient in development and production: it retains
the framework-projected `register()` hook without a UI runtime import of setup.

```ts title="src/web/products/product-details.setup.ts"
import type { PageConfig, PageLoader } from "@warlock.js/web";

export const config = {
  route: { path: "/products/:id", name: "products.details" },
  cache: { public: true, maxAge: 60 },
  metadata: { title: "Product details" },
} as const satisfies PageConfig;

export const loader = (async ({ request }) => {
  const id = request.input("id");

  return {
    product: {
      id,
      name: `Product ${id}`,
    },
  };
}) satisfies PageLoader<undefined, typeof config.route>;
```

```tsx title="src/web/products/product-details.page.tsx"
import type { PageProps } from "@warlock.js/web";
import type { loader } from "./product-details.setup";

export default function ProductDetailsPage({ data }: PageProps<typeof loader>) {
  return (
    <main>
      <h1>{data.product.name}</h1>
      <p>Product id: {data.product.id}</p>
    </main>
  );
}
```

Use `satisfies PageLoader`, not `: PageLoader`. `satisfies` checks the context contract while retaining the loader's concrete return type, which is how `PageProps<typeof loader>` knows the shape of `data`. An annotation `: PageLoader` makes the return type `unknown`. A named `export async function loader(context: PageLoaderContext<...>)` keeps the return type as well; see the `load-page-data` topic.

Declare `config` with `as const satisfies PageConfig`. `route.name` is typed `string`, so plain `satisfies` widens it, and `typeof config.route` then no longer carries the literal name that loader typing reads (a guarded page's non-null `session`, see the `protect-a-page` topic). `as const` keeps the literal and `satisfies` still checks the shape.

## The minimum page

```ts title="src/web/contact.setup.ts"
export const config = { route: "/contact" };
```

```tsx title="src/web/contact.page.tsx"
export default function ContactPage() {
  return (
    <main>
      <h1>Contact</h1>
      <a href="mailto:support@example.com">support@example.com</a>
    </main>
  );
}
```

`config.route` is optional. A page that omits it derives both its path and its name from where the file sits beneath `src/web` ([filesystem routing](#filesystem-routing), below). An explicit `config.route` wins over the derived route, for both path and optional name.

### The default export is required

`config.route` is optional; the default export is not. A `*.page.tsx` that exports only named bindings is a **hard discovery/build failure naming the file**:

```
The page "src/web/contact.page.tsx" has no runtime default export. Every `*.page.tsx`
file must default-export the React component it renders. For example:
`export default function Page() { return <main />; }`
```

Two details worth knowing:

- **`export { Page as default }` satisfies the rule** — the check is for a runtime default binding, not for the `export default` keyword form specifically.
- **`export default interface Page {}` does not.** A type-only default is erased at compile time, so there is no component at runtime; it is treated as missing.

A file that cannot be parsed reports separately — `Cannot inspect the default export of "<file>": the file could not be parsed (…). Fix the syntax error and discovery will continue.` — so a syntax error never masquerades as a missing export.

## Route declarations

Use either a bare path or a literal object:

```ts title="src/web/products.setup.ts"
export const config = { route: "/products" };
```

```ts title="src/web/example.setup.ts"
export const config = {
  route: { path: "/products/:id", name: "products.details" },
  cache: { public: true, maxAge: 60 },
} as const satisfies PageConfig;
```

Prefer an explicit stable `name` for links. Without one, Warlock derives a name from the declared path — a global root page gets `index`, another global page gets its dotted path — the same derivation [filesystem routing](#filesystem-routing) uses when there is no `route` at all.

Every segment of a page's URL is written down somewhere: `config.route.path` (or the derived filesystem path), prefixed by positional layouts' `config.prefix` (see the `use-layouts` topic).

The server validates `config` at module ingress without invoking loaders or helpers. Use plain inline objects; unknown config keys and `route.cache` are refused.

`route` strings (bare, `path`, `name`), `prefix`, `loaders` and `apiRoutes` entries are read without running the file. Each is a string literal, or a template literal or module-level `const` of the **same file**, declared above `config` and built only from string literals (`as const` / `satisfies` are fine). Imported or computed values fail the build with the file, the expression and the fix:

```ts
const PREFIX = "/catalog";

export const config = { route: { path: `${PREFIX}/:id`, name: "products.details" } } as const;
```

### Validate the page's input — `config.validation`

Put validation in `config.validation`: a [Seal](https://www.npmjs.com/package/@warlock.js/seal) schema per source, `params` and `query` kept as two separate keys. A page may declare only `params`, only `query`, or both:

`route.validate` and a named `validation` export are invalid. Use the config shape below.

```ts title="src/web/products/product-details.setup.ts"
import { v } from "@warlock.js/seal";
import type { PageConfig, PageLoader } from "@warlock.js/web";

export const config = {
  route: { path: "/products/:id", name: "products.details" },
  validation: {
    params: v.object({ id: v.string().minLength(2) }),
    query: v.object({ tab: v.string().optional() }).stripUnknown(),
  },
} as const satisfies PageConfig;

export const loader = (async ({ request }) => {
  const { params, query } = request.validated();

  return { id: params.id, tab: query.tab };
}) satisfies PageLoader<typeof config.validation, typeof config.route>;
```

```tsx title="src/web/products/product-details.page.tsx"
import type { PageProps } from "@warlock.js/web";
import type { loader } from "./product-details.setup";

export default function ProductDetailsPage({ data }: PageProps<typeof loader>) {
  return <h1>Product {data.id}</h1>;
}
```

`request.validated()` types `params` and `query` from the schema — never a flattened merge of the two — and only includes the key(s) actually declared, so a page validating just `params` gets `{ params }` back, not `{ params, query: undefined }`. There is exactly ONE validation surface on a page; see the `load-page-data` topic for how the validated data reaches the loader.

`request.params`/`request.query` arrive as strings, so a numeric `id` or `tab` needs `v.int().coerce()` (or the matching coercing primitive), not `v.int()` alone. `query` objects are strict by default — an unrecognized key such as `?utm_source=…` 400s unless the schema calls `.stripUnknown()`, the normal spelling for a public page's query.

Rejected input never reaches the page loader — validation runs after the app and layout loaders and before the page's own. A full page load renders the application's `error.page.tsx` boundary at status 400, and the error it receives carries the validation issues (read them off `(error as { errors?: unknown }).errors` — see the Validation section of the `load-page-data` topic for the full shape) — a page is a document, not an API endpoint, so invalid input never gets a raw JSON body. Those issues are always the safe `{ input, type, error }` shape. In production, the `:value` placeholder in page-validation messages renders `…` instead of the submitted value. A custom rule or translation that builds its message from raw input without `:value` isn't covered, so keep submitted values out of custom message text. A client navigation to the same URL gets the same 400 status, with no document to render.

### `config.middleware` — a page's own guard, run last

Declare `config.middleware` as an array of `(ctx) => unknown | Promise<unknown>` guards on the page itself, alongside layout middleware above it (see the `use-layouts` topic). Layouts run outermost-first and the page's own middleware runs last.

`route.middleware` and a named `middleware` export are invalid.

```ts title="src/web/account.setup.ts"
export const config = {
  route: "/account",
  middleware: [
    async ({ request, response }) => {
      if (!request.header("authorization")) {
        response.setStatusCode(401);
        return { error: "Unauthorized" };
      }
    },
  ],
} as const satisfies PageConfig;
```

Returning anything other than `undefined` from a middleware short-circuits the request with that value, exactly as an app or layout middleware does. What that short-circuit actually produces differs by representation and by how the middleware answered:

- **A client navigation** (a data request) always gets `{ status, body: <your returned value> }` as JSON — unchanged, regardless of status code.
- **A full page load**, when the middleware already wrote the real reply itself — `response.redirect()`, `response.permanentRedirect()`, or a call that reaches `response.send()` (`.forbidden()`, `.unauthorized()`, `.notFound()`, `.send()` directly) — answers with exactly that reply. The pipeline renders nothing further; there is no document to add.
- **A full page load**, when the middleware returns a value WITHOUT writing the reply itself (the `{ error: "Unauthorized" }` example above, after only `setStatusCode`) — a status `>= 400` renders the application's `error.page.tsx` boundary with that status, the returned value attached to the error; a status `< 200`–`399` (2xx) sends the returned value as the response body unchanged (JSON-stringified if it's an object) — **a page middleware returning 2xx content replaces the page.**

To refuse a page request, prefer THROWING a Core `HttpError` (`throw new ForbiddenError("Forbidden")`, `UnAuthorizedError`) over `response.forbidden()`: a thrown 401/403 renders your `forbidden.page.tsx` (or the framework default), while `response.forbidden()` writes its JSON body straight to the wire. The `requireUser()` middleware throws, so a failed `userType` or `when` check never answers raw JSON on a page route.

Prefer calling a `response` method (`.redirect()`, …) over returning a bare object when you want full control over the wire reply; a bare returned object is still safe on a full page load — it now always reaches the visitor, never silently dropped — but it renders through the error boundary for `>= 400`, and as raw content for `2xx`.

## Page caching

Page documents and their `x-warlock-data` representations are `no-store` by
default. Opt a public page into shared caching with sibling `config.cache`:

```ts title="src/web/products.setup.ts"
export const config = {
  route: { path: "/products", name: "products.index" },
  cache: { public: true, maxAge: 60 },
} as const satisfies PageConfig;
```

`maxAge` is seconds. Both keys are required: `cache: { public: true }` is a
boot-time `InvalidPageCacheOptInError`, because the framework will not invent
a freshness window. Remove `cache` entirely to keep the safe `no-store`
default.

The declaration is an opt-in, not an override of request safety. A response
that sets or clears a cookie, or a request that used authenticated state,
emits `Cache-Control: private, no-store`. If Warlock cannot determine whether
the request used authenticated state, it revokes the opt-in and emits
`Cache-Control: no-store`. Only a provably unauthenticated request with no
`Set-Cookie` can emit `public, max-age=<maxAge>`.

This decision is applied once after loaders finish, to both representations.
Setting `Cache-Control` manually in a loader cannot bypass the floor.

### Server-side page cache — `serverCache`

`cache.public`/`maxAge` only decide the `Cache-Control` header a downstream
CDN/proxy should honour. `serverCache` is a second, independent opt-in on the
SAME object: the framework itself holds the resolved bytes and serves a HIT
without re-running the pipeline at all.

```ts title="src/web/products.setup.ts"
export const config = {
  route: { path: "/products", name: "products.index" },
  cache: {
    public: true,
    maxAge: 60,
    serverCache: true,
    tags: ["products"],
    // or: tags: (data) => [`product:${data.id}`],
    ttl: 300, // optional — defaults to maxAge
  },
} as const satisfies PageConfig;
```

- `serverCache` requires `public: true` (like every `cache` opt-in) AND
  `tags` — a stored entry with no tags could never be invalidated early, so
  its absence is a boot-time `InvalidPageCacheOptInError`.
- `tags` is a static list, or a function `(data, { shared }) => string[]` of the
  resolved page data and the request's sealed `shared` payload, evaluated right
  before the entry is stored — e.g. ``[`theme:${shared.theme}`]``.
- A HIT carries a weak `ETag` of the stored body and answers `304` to a matching `If-None-Match`. With `http.compression` on, entries are compressed once at store time and a HIT sends the stored gzip or brotli form with `Vary: Accept-Encoding`. In multi-site mode a CDN must key on the same host the origin selects from; if it keys on `Host` but forwards a client `X-Forwarded-Host`, it can store one site's page under another's URL, so overwrite or strip that header at the edge.
- `ttl` is the server cache's own freshness window in seconds, independent of
  the CDN-facing `maxAge`; omit it to reuse `maxAge`.
- `varyBy?: (request) => string` adds a request-derived component to the key,
  for bytes that vary on something besides the host (a preview-theme cookie).
  It runs before the lookup — before any middleware — so read the request
  directly. A non-function is a boot-time `InvalidPageCacheOptInError`.
- `query?: string[]` — the query parameters that change the page. Only these
  enter the key (`?page=2&ref=x` and `?page=2&ref=y` share one entry); without
  it every parameter except tracking ones (`utm_*`, `fbclid`, `gclid`, ...)
  does. A request carrying a parameter the key leaves out may be served a
  stored entry, but its own render is never stored.
- `varyHeaders?: string[]` — request headers the page depends on, added to
  `Vary` (e.g. the header `varyBy` reads).

**Cache key**: the request `Host` (lower-cased, port kept; in multi-site mode
the host site selection chose), the normalised
pathname (case kept, trailing slash stripped), the sorted query string
(nested values such as `filter[status]` written out in full), the
resolved `locale`, the representation — `html` for a document request, `json`
for the `x-warlock-data` representation — and `varyBy`'s result. Two hosts
(tenants) never share an entry. The stored document is the streamed one the
MISS visitor received, so a lazily imported component is cached rendered, not
as its Suspense fallback. A request for the NDJSON representation on
a `serverCache` route never streams: the values are fully resolved and
stored/served as the `json` variant instead, since there is nothing left to
defer.

**Bypass**: a request carrying an `Authorization` header or the configured
auth cookie (`auth.cookie.name`, default `access_token`) never consults the
cache — this check runs before any loader, so a credentialed visitor is
never handed a stale guest page. Store-time eligibility (checked once
per render) requires: `GET` (a `HEAD` is served from the stored entry but never stores), `status === 200`, no `Set-Cookie`, a provably
unauthenticated request (the same fail-closed `authDerived` rule as
`Cache-Control` above), and — for the document representation — not a
detected crawler request (a crawler may still read a HIT, it just never
writes the crawler-specific render).

**Response headers**: `x-warlock-cache: hit | miss | bypass`, alongside the
usual `Cache-Control`. A `cache` route's `Vary` lists `x-warlock-data`, then
`Cookie, locale` unless the URL pinned the locale or the app has one locale,
`User-Agent` when the page defers, and `cache.varyHeaders`. A failure page for that route carries the same value.

**Variant ceiling**: `pageCache.maxEntriesPerRoute` (default `1_000`, `false`
removes it) caps the stored query variants per route and process; a new
variant past it is served but not stored, with one warning per route.

**Size ceiling**: `pageCache.maxEntryBytes` (config key, default `1_048_576`
— 1 MiB) caps one stored entry; an oversized MISS is still served to the
visitor in full, it just isn't cached.

**Where entries live**: the page cache keeps its entries and tag index in
its own namespace, `warlock.page.<deployment>`, separate from your app's
cache `globalPrefix`. That way a GET and the POST that invalidates it always
see the same entries, even when your `globalPrefix` varies per request. The
Host is part of every entry key, so two sites never share a page. The
`<deployment>` part is:

1. `pageCache.namespace` (config key), when set;
2. otherwise the `PAGE_CACHE_NAMESPACE` environment variable, when not empty;
3. otherwise your cache driver's `globalPrefix`, when it is a static string;
4. otherwise nothing.

Case 4 is fine for an in-process driver (memory/LRU/memory-extended). On a
shared backend (redis, pg/database, file) the page cache cannot be used: every
page lookup is served uncached, and `invalidatePageCache()` has nothing to
evict, so it logs a warning and returns normally. Warlock logs a
`[warlock:web]` error once at boot when a route uses `serverCache` in this
state, and `warlock doctor` reports it. Two deployments sharing one Redis would
otherwise read each other's pages. Set `pageCache.namespace` (or
`PAGE_CACHE_NAMESPACE`) to something unique per deployment, such as `"shop-production"` or `"shop-staging"`. The
app name alone is not enough to tell staging from production. New apps ship
`src/config/pageCache.ts` with a namespace already set.

**A new client build**: a built application puts an id of its client build
(read from `client/.vite/manifest.json`) in every page cache key, so a deploy
that changes client files starts with a cold page cache and never serves HTML
that names deleted assets. Old entries expire by their TTL. Processes running
the same build share entries. Tags and `invalidatePageCache()` work across
builds. A server-only change keeps the cached pages: invalidate their tags.
There is no option, and `warlock dev` has no build id.

**Invalidation**:

```ts
import { invalidatePageCache } from "@warlock.js/web/page-cache";

await invalidatePageCache(["products"]);
```

Imported from `@warlock.js/web/page-cache`, not the root package: it is
server-only (it reaches `@warlock.js/cache`), and keeping it off the root
barrel keeps `@warlock.js/cache` out of the client bundle.

Evicts every stored entry under any of the given tags, through
`@warlock.js/cache`'s tag index. Cluster reach depends on the configured
driver: a shared driver (redis/pg) removes the entry for every worker on
their next read. An in-process driver (memory/LRU/memory-extended) only
clears the CALLING worker's own heap — every other worker keeps serving its
stale entry until `ttl`/`maxAge` expires. Enabling `serverCache` with an
in-process driver in a clustered process logs a one-time startup warning;
cross-process pub/sub invalidation is out of scope for this release.

**Check a cached page before shipping it.** Request it as a guest, twice, and
read the headers of the second answer:

```bash
curl -s -D - -o /dev/null -H "Accept-Encoding: gzip, br" https://example.com/products
```

The second answer must carry `x-warlock-cache: hit` and no `Set-Cookie`. A
`miss` on every request means the page is not stored: look for a cookie written
by middleware or a loader (a session, a CSRF or visitor cookie on a guest
request), a non-200 status, or a request parameter outside `query`. A
`bypass` means the request carried credentials. Fix the cause in the page, not
by hiding the header.

**Invalidate on every write path.** The tags only help when each write that
changes the page evicts them. A model `saved`/`updated` listener can call
`invalidatePageCache(["products"])`, but a bulk `Model.query().where(...).update(...)`
or `.delete()` runs one query against the driver and fires no model events, so
no listener runs. Call `invalidatePageCache` explicitly after a bulk write, with
the tags of every page that shows those rows. A concurrent cold burst on one key
shares one render; `pageCache.renderWaitTimeout` in `src/config/pageCache.ts` (milliseconds, default 30000) is how long the other requests wait for it before rendering on their own. `pageCache.maxBackgroundRefreshes` (default 16, read once per process) caps how many stale-page refreshes run at once; `pageCache.failureLogInterval` (milliseconds, default 60000) is the shortest gap between two logged cache-backend failures.

**`@warlock.js/cache` is an optional peer.** It is only loaded (via a lazy
`await import(...)`) the first time some route with `serverCache: true`
actually needs the store — an application that never opts in is never
forced to install it. Enabling `serverCache` without the package installed
fails loudly at boot/request time, naming `@warlock.js/cache`.

## Filesystem routing

Omit `route` and the URL comes from the page's own path beneath `src/web`:

- Every directory contributes a segment, in order — `src/web/products/featured.page.tsx` derives `/products/featured`.
- A `(group)` directory — parentheses, not braces — contributes nothing to the URL, only to organization: `src/web/(marketing)/pricing.page.tsx` derives `/pricing`. Bracket syntax inside a group name is refused at boot because it can never contribute a dynamic segment; use `(marketing)/[id]/page.page.tsx`, not `(marketing[id])/page.page.tsx`.
- `index.page.tsx` claims its own directory rather than adding a segment: `src/web/products/index.page.tsx` derives `/products`. This is the ONLY filename with special meaning — `home.page.tsx` is not magic and derives `/home`.
- `[id]` becomes `:id`: `src/web/products/[id].page.tsx` derives `/products/:id`.
- A layout `config.prefix` on the page's ancestry composes in front of the derived path exactly as it does for an explicit `config.route.path` (see the `use-layouts` topic).

Two pages that derive (or declare) the same effective path is a build error naming both files.

### Catch-all segments are refused

There is no catch-all / rest-parameter form in filesystem routing. Only
`[name]` — a plain identifier in square brackets — is recognized as a
dynamic segment. `src/web/docs/[...slug].page.tsx` raises
`PageFileSegmentNotSupportedError` at boot and names both the page file and
the rejected segment.

Until a catch-all exists, use the terminal wildcard with an explicit `config.route`:

```ts title="src/web/example.setup.ts"
export const config = {
  route: { path: "/docs/*", name: "docs.catchAll" },
} as const satisfies PageConfig;
```

## Page-route grammar

Page routes deliberately accept less than API routes:

- Supported: `/`, static segments, params such as `/products/:id`, the exact wildcard `*`, a terminal wildcard such as `/docs/*` or a named one such as `/files/*rest` (value under `params.rest` and `params["*"]`), and mixed segments with several params and static text such as `/:type-for-:purpose` or `/near/:lat-:lng` (static text: letters, digits, `. _ ~ -`; two params always need text between them).
- Not supported: regex params, optional params, two params with no text between them (`/:a:b`), doubled or trailing slashes, non-terminal wildcards, and catch-all/rest segments in file names (`[...slug]`). Mixed segments and named wildcards are declared with `config.route.path`; there is no file name for them.

Write two pages for an optional segment. Validate a constrained parameter in the page instead of putting a regex in its path.

A mixed segment splits greedily, as the router does: against `/:type-for-:purpose`, `a-for-b-for-c` is `type = "a-for-b"`, `purpose = "c"`; a param may be empty and never spans `/`. Precedence per segment: static, then mixed, then plain `:param`, then catch-all; a route that does not match the whole URL is skipped. Between mixed segments the longer leading text wins, then trailing text, then total static text; pages that tie on all three at the same position with the same segment count (including identical shapes such as `/:a-for-:b` and `/:x-for-:y`) are refused at boot with a collision error naming both pages; give one more static text. `href("listing", { type: "house", purpose: "sale" })` encodes each value and keeps the text. Each param name may appear once.

An unsupported declared path is a boot-time
`PageRoutePathNotSupportedError`, never a literal or normalized route.
Examples that fail include `/users/:id?`, `/users/:id(\\d+)`,
`/:a:b`, `/a//b`, and `/users/`.

## Metadata

`config.metadata` is a static object or a function of the resolved loader data:

```ts title="src/web/products.setup.ts"
import type { PageConfig } from "@warlock.js/web";

export const config = {
  route: "/products",
  metadata: {
    title: "Products",
    description: "Browse the product catalogue",
    openGraph: { siteName: "Acme Store", images: [{ url: "/images/catalogue-card.png" }] },
  },
} as const satisfies PageConfig;
```

Every field (title templates, `openGraph`, `twitter`, `meta`, `links`, `canonical`, `robots`), the function form, how root, layout and page metadata merge, and per-locale metadata and `alternates` are in the `set-page-metadata` topic.

## The not-found page — `404.page.tsx`

`404.page.tsx` anywhere beneath `src/web` is the application's one not-found page. It is the second of the two special page filenames, next to `error.page.tsx`. Without one, Warlock answers with a built-in "404 | Page not found" document.

```ts title="src/web/404.setup.ts"
import type { PageConfig } from "@warlock.js/web";

export const config = {
  metadata: { title: "Page not found" },
} as const satisfies PageConfig;
```

```tsx title="src/web/404.page.tsx"
export default function NotFoundPage() {
  return (
    <main>
      <h1>404</h1>
      <p>We could not find that page.</p>
      <a href="/">Back to the homepage</a>
    </main>
  );
}
```

- **API requests never get this page.** A request that matches no route and does not explicitly accept `text/html` (or is not `GET`/`HEAD`) is answered `404` JSON `{ error, code: "route_not_found", path, method, requestId }`; `error` is `request.t("web.errors.routeNotFound")` (built-in English and Arabic text when the key is not defined).
- **No `config.route`.** It has no URL of its own and answers every URL nothing else matched. Declaring a route on it is a build error, and a second `404.page.tsx` is a build error naming both files.
- **Props.** The default component receives the usual `{ data, shared, params }`: `shared` is the sealed payload, `params` is empty, and there is no page data because its own `loader` never runs. Its `register()` and `config.middleware` still run and `config.metadata` still applies. Keep the metadata static, since there is no `data` to read.
- **No loader.** A `loader` export on it is ignored. The `root.setup.ts` app loader still runs on a 404, so keep it cheap.
- **No layouts.** It renders inside `root.tsx` only, even when a `layout.tsx` sits above it, so it cannot depend on app chrome that might itself fail.
- **Status and indexing.** The response status is 404 and `robots` is forced to `noindex`.
- **Only for document requests.** It renders for `GET`/`HEAD` requests that explicitly list `text/html` in `Accept`. Any other unmatched request (a `fetch()` to a mistyped `/api/...` URL) keeps the JSON 404.

A loader sends the visitor to it with `response.notFound()`, from an app, layout or page loader. Return the result:

```ts title="src/web/example.setup.ts"
import type { PageLoader } from "@warlock.js/web";
import { findProduct } from "app/products/services/find-product.service";

export const loader = (async ({ request, response }) => {
  const product = await findProduct(request.input("id"));

  if (!product) {
    return response.notFound();
  }

  return { product };
}) satisfies PageLoader;
```

Throwing a Core `HttpError` that resolves to 404, such as `ResourceNotFoundError` from `@warlock.js/core`, does the same thing. A client navigation to such a URL falls back to a full page load, which renders the same 404 page. See the `load-page-data` topic for the other response methods.

## The error boundary — `error.page.tsx`

`error.page.tsx` anywhere beneath `src/web` is the application's one error boundary — three page filenames are special in Warlock: this, `404.page.tsx` and `forbidden.page.tsx`. A second `error.page.tsx` is a build error naming both files. Like `404.page.tsx`, it declares no `route` — it has no URL of its own and is reached only when something throws.

```tsx title="src/web/error.page.tsx"
import type { ErrorPageProps } from "@warlock.js/web";

export default function ErrorPage({ error, status }: ErrorPageProps) {
  return (
    <main>
      <h1>Something went wrong</h1>
      <p>Status: {status}</p>
    </main>
  );
}
```

During SSR in development the component receives the real thrown value in `error`, for local debugging. In production, SSR receives the SAME sanitized shape hydration does — never the raw error — so the two never disagree: an unexpected error's own `message` never crosses the wire, in the initial HTML or after hydration. After hydration the component always receives the JSON-safe `{ name, message, stack?, errorCode? }` shape, and in production that shape is sanitized: the browser gets a stable generic message plus an opaque `errorCode` (joinable with the server's own error report line) instead of `message`, and `stack` never crosses at all. The one exception is `PublicPageError` (`@warlock.js/web`) — throw (or reject a `defer()`'d promise with) one of those when a message is meant for a real visitor, and its `message` is exposed as-is, in every environment, in both SSR and hydration. `robots: noindex` is a framework default on this path that an app-supplied `metadata` cannot remove.

Every unhandled error response is also forced to
`Cache-Control: private, no-store` at the framework's shared error funnel.
This includes page and API-route failures.

If the failure happens before any page module could even load — a module-load or `register()` throw — there is no trustworthy server composition left to hydrate against, so Warlock renders a plain framework fallback (your `error.page.tsx` if it can still be loaded, otherwise a minimal built-in boundary) with no hydration script at all rather than risk hydrating client code against markup nothing can vouch for.

## The forbidden page — `forbidden.page.tsx`

`forbidden.page.tsx` anywhere beneath `src/web` is the application's one page for a refused request. A page route never answers a raw JSON error: a 401 or 403 (a failed `requireUser({ userType })` / `requireUser({ when })` check, a thrown `ForbiddenError` or `UnAuthorizedError`) renders this page with that status. A guest who has a sign-in page configured (`auth.pageAuth.loginPath`) is still redirected there, as before; only the refusals that have nowhere to redirect to reach the forbidden page. API routes keep their JSON answers.

```tsx title="src/web/forbidden.page.tsx"
import type { ErrorPageProps } from "@warlock.js/web";

export default function ForbiddenPage({ status }: ErrorPageProps) {
  return (
    <main>
      <h1>{status === 401 ? "Please sign in" : "You don't have access to this page"}</h1>
      <a href="/">Back to home</a>
    </main>
  );
}
```

Pair it with `forbidden.setup.ts` for `config.metadata`. It follows the same rules as `error.page.tsx`: no `config.route`, a second `forbidden.page.tsx` is a build error naming both files, `robots: noindex` by default, and it receives the same `{ error, status }` props (plus `debug` outside production). In multi-site mode each site folder (`$sites/<name>/forbidden.page.tsx`) owns its own. The page that renders for a refusal is picked in this order: the site's (or the app's) `forbidden.page.tsx`, then its `error.page.tsx` with the 401/403 status, then the framework default. The framework default is a plain accessible page with the request id, the development details outside production and a "Back to home" link. Hydration uses the same pick, so the page the server rendered is the page the browser hydrates. The refusal page renders inside the site's root and the layout beside it in the web root, and falls back to the framework document if those fail to load or render.

A refusal core raises before routing (a dot-segment path, a malformed URL) renders this same page inside the web root's `root.tsx` and layouts when they load (and in the framework document when they do not or throw), with the URL's locale prefix selecting the locale under locale routing, and, in production, `error.errorCode` set to the request id (`debug.requestId` in development) so the page can show it to the visitor.

## Config that bounds and speeds up a document

- `web.shellTimeout` (ms, default 30000, 90000 in `warlock dev`, `0` off): a document shell that suspends outside every `<Suspense>` and is not ready in time is aborted and answers `error.page.tsx` with status 504.
- `web.earlyHints` (default `false`): sends a `103 Early Hints` with `Link` preloads for the hydration entry, its module preloads and the page's stylesheets before the loaders run. Document requests only; a client, runtime or proxy without support ignores it.

## The `register()` hook

`root.setup.ts`, `layout.setup.ts`, and page setup files export `register`: a synchronous, no-argument, side-effect hook that runs once per raw module namespace instance. It is separate from `config` and runs before middleware or loader work.

```ts title="src/web/example.setup.ts"
export function register() {
  // one-time setup for this module namespace; must not return a Promise
}
```

Returning a Promise (or anything thenable) throws — `register()` must finish before the module is usable.

## The client boundary

The browser boundary is decided by the import graph, not by the file's location. UI components are universal. Setup files own server/build policy; only their
browser-safe `register()` code is projected into the client graph. Component
imports must be browser-safe. Use type-only imports from setup.

Keep server-only repository and service reads inside `loader`. Do not read them from module-scope initializers or the default component.

### `.client` is a client-only boundary

A `*.client.ts(x)` module is browser code. Pages, layouts and components may
import it; server-only code (loaders and actions in setup files, controllers,
services, repositories, models, routes, connectors, `*.server.ts`) may not, and
`warlock check` reports `WL9022` for it. A static import from a page is still
evaluated by the server render, so top-level browser globals such as `window`
crash SSR boot (development logs a warning naming the file and line). To keep
browser-only UI out of the server render, use `<ClientOnly>` / `useIsClient()`
from `@warlock.js/web` (see the `render-client-only` topic). They defer
rendering only; for a module that touches `window` at import time, also load it
with `React.lazy` inside `<ClientOnly>`, since an ordinary `import` still runs
on the server.

### Importing from an app module

Browser code may import from `app/<module>/...` only `*.client.ts(x)`, schema
(`*.schema.ts`, `schema/`), types (`*.types.ts`, `types/`), the module's `web/`
folder and non-code files; anything else fails the client build with the import
chain. Use `import type` to share types that sit next to a service.
`web.moduleBoundary` controls it: `"warn"` (default) reports each unique violation once per dev session, then a count, and continues, `"error"` fails the build (new apps set it), `"off"` skips the rule.

### Static assets use `public/`

The production server build does not support imported non-stylesheet assets. An
import such as `import logo from "./logo.svg"` works under Vite in development
but `warlock build` refuses it rather than emit a server URL that disagrees with
the client bundle. Put the file in the application's `public/` directory and
reference it by root URL: `public/logo.svg` is `/logo.svg`. Stylesheet imports
are the exception and remain supported.

## Editing a page in development

`warlock dev` decides Fast Refresh vs. a full reload by comparing the module's _skeleton_ — its source with every component body masked out — across the edit. Everything outside a component body is part of the skeleton: imports and module-level component helpers. Setup changes are tracked separately.

- **A JSX-only edit hot-updates.** The skeleton is unchanged, so Vite's Fast Refresh applies the projected client code with no reload and no lost component state.
- **A `config.metadata` edit reloads the document.** It changes the server-rendered head policy.
- **Any module-level change reloads.** An edited UI import or declaration changes the skeleton; setup edits refresh server logic.
- **A helper function used only by the JSX still reloads if it is declared at module level.** The rule does not try to prove which half of a shared declaration the edit was "really" for — it over-approximates deliberately, because a false reload only costs component state, while a missed one ships a stale `<head>` and calls it a hot update.
- Creating, deleting, or renaming a page file, or editing `config.route` in its setup file, is page-GRAPH churn, not a skeleton edit — see below, not Fast Refresh.

## Route-table changes in development

Creating a page, deleting one, or editing `config.route` is route-table churn rather than a component-only edit. `warlock dev` re-registers affected routes atomically with no manual restart.

## Avoiding a circular config type

`config.metadata` takes its type from the loader (`satisfies PageConfig<typeof loader>`), so the loader's parameter types must not read `typeof config`. Typing the loader as `PageLoaderContext<typeof config.validation, typeof config.route>` while `config` is declared inline and uses `metadata` makes `config` refer to itself through the loader (TS7022 / TS2502). Hoist the validation into its own const and type the loader from that const:

```ts title="src/web/products/[id].setup.ts"
import { v } from "@warlock.js/seal";
import type { PageConfig, PageLoaderContext } from "@warlock.js/web";

const productValidation = { params: v.object({ id: v.string() }) };

export const config = {
  route: { path: "/products/:id", name: "products.show" },
  validation: productValidation,
  metadata: ({ data }) => ({ title: data.product.name }),
} satisfies PageConfig<typeof loader>;

export async function loader({ request }: PageLoaderContext<typeof productValidation>) {
  const id = request.input("id");

  return { product: { id, name: `Product ${id}` } };
}
```

Keep `route` as a literal object inside `config`. Moving it into its own const also clears the type error, but `warlock generate.typings` then refuses the module with "the `config.route` export must be a directly exported object literal". On a guarded page, pass the route name as the third type argument instead of reading `typeof config.route`, for example `PageLoaderContext<typeof productValidation, undefined, "account.show">`, which keeps `session` non-null (see the `protect-a-page` topic).

## Gotchas

- **A page with no `config.route` is not unreachable.** It derives a real URL from its file location — see [Filesystem routing](#filesystem-routing).
- **A page with no default export IS refused.** Named exports alone fail the build naming the file, instead of serving a blank 200.
- **`.client.tsx` does not skip SSR.** It keeps server-only code from importing the module, but a page that imports it still evaluates it on the server. Use `<ClientOnly>` (the `render-client-only` topic).
- **Imported static assets and `?raw` / `?url` queries do not build (a bare `?worker` may not either).** Put the file in `public/` and reference its root URL; CSS imports remain supported. `warlock dev` warns about these imports once per file and `warlock check` reports `WL9027`.
- **`import.meta.url` fails the build in page-graph code.** Spec/test files, `__tests__` / `__mocks__` folders and the paths in `webConnector({ build: { testOnly } })` are skipped by that scan.
- **`[...slug]` is not a catch-all.** It fails boot with
  `PageFileSegmentNotSupportedError`; use an explicit terminal `*` route
  instead — see [Catch-all segments are refused](#catch-all-segments-are-refused).
- **`process.env` is refused in the client/universal graph, `PUBLIC_` prefix included.** Read env values in a loader and return them as page data; see the `load-page-data` topic.
- **Keep `config.route` static.** Same-file `const` strings work; an imported or computed route is refused.
- **Do not annotate the loader with `: PageLoader`.** That erases the return type `PageProps` needs.
- **Components receive data, not HTTP objects.** `request` and `response` belong to loaders; the component also renders in the browser.
- **A default component is synchronous.** Fetch in the loader, then render its result.
- **A page can export `action` (or `actions`) to handle its own form POST.** Use `<Form>` and `useActionData`; see the `handle-a-form-action` topic. Mutations through API routes remain ordinary requests; call `refresh()` after them.
- **`Intl`-derived text can differ between Node and the browser.** `Intl.DisplayNames`, `localeCompare` sorting and similar use each runtime's ICU data, so SSR output may not match hydration. Render such labels from a shared pre-computed table (or a value computed in the loader), or after hydration; see the `localize-pages` topic. In development the client logs the first mismatching node.
- **Do not import the hydration entry.** `esm/hydration/index.mjs` is a framework build input, not a consumer API. The public low-level runtime subpath is `@warlock.js/web/client/runtime`.

## See also

- `set-page-metadata` topic: every metadata field, merge order, per-locale recipes.
- `load-page-data` topic: validation, loader context, response short-circuits, and `shared`.
- `use-layouts` topic: positional layouts, prefixes, and persistence.
- `navigate-on-the-client` topic: `Link`, `href`, navigation, and `refresh()`.
- `render-client-only` topic: `ClientOnly` and `useIsClient` for browser-only UI.
- `serve-styles` topic: CSS imports in page and root modules.

## Example support files

The sample data below makes the example runnable. Replace it with the app's persistence or domain service when integrating.

```ts title="src/app/products/services/find-product.service.ts"
export async function findProduct(id: string | number) {
  return id === "missing" ? undefined : { id, name: "Anvil" };
}
```

## Choose how much client work the page needs

See the `optimize-client-performance` topic for the full checklist and verification steps.

Unless the developer asks otherwise, apply the following choices where they preserve the requested behavior.

- For a content page whose root, layout, navigation and forms work natively, consider `config.hydrate = false` on the ordinary page. Check the full document with JavaScript disabled. Use a page with normal hydration for live data, refreshes or interactive layouts.
- Keep primary controls ready at startup. Use `<Hydrate when="visible">` for an offscreen SSR section, or `when="idle"` for noncritical UI. `Hydrate` and `HydrateProps` come from `@warlock.js/web`. It adds a div, so keep it outside restricted table and list positions. Test focus and the first click.
- For optional charts, exporters or editors, conditionally mount a lazy import when the user asks for it. Prefer the narrowest dependency entry point. A static import still downloads when hydration is delayed. Verify first-use latency and an accessible loading state.
- Give `<Image>` responsive variants, accurate `sizes` and intrinsic dimensions. Set `priority` only for the likely LCP image. Leave below-fold images lazy.
- For a component that needs one shared value, prefer `useSharedSelector(state => state.currency)` when the app declares that field. Select a stable primitive or branch, keep the selector pure and use the optional equality function for computed results. Keep `useShared()` for the whole snapshot.
- Check the result with `npx warlock performance.analyze` after a production build, then exercise the actual page.

## Review page cost

Read `optimize-ssr-performance` for loader scheduling, cache isolation and build-time rendering. For a native document that needs independent controls, set `hydrate: false` and `islands: true` together. Import `Island` from `@warlock.js/web`. For a default-exported Counter component, render `<Island name="counter" component={Counter} props={{ label: "Count" }} when="visible" />` where a div is valid. In `src/web/islands.client.ts` import `hydrateIslands` from `@warlock.js/web/client/runtime` and call `hydrateIslands({ counter: () => import("./counter") })`. Use split or merged client chunks, matching names and serializable public props, with explicit stable IDs. Do not nest widgets or rely on outer providers. Keep essential controls eager with `when="load"`. Check idle and visible scheduling with a keyboard and pointer.
