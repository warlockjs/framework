# Changelog

All notable changes to `@warlock.js/web` are documented here.

## 5.79.3

### Changed

- `@warlock.js/web` asks for `@mongez/http` 3.5.3, `@mongez/localization` 3.6.1 and `@mongez/react-form` 4.1.1. With `useSubmitButton()`, a form whose `onSubmit` is not async keeps its button disabled until `form.submitting(false)` is called.

## 5.79.1 - 2026-12-28

### Changed

- The form and page action guides keep the shared schema in `src/app/<feature>/schema` and import it from the page.

## 5.77.0 - 2026-12-23

### Upgrading

- A deploy that changes client files, including the first one onto this version, starts with a cold server page cache. Entries of the old build expire by their TTL. A deploy that changes only server code keeps the cached pages.

### Added

- `pageClass` in the `chunks: { mode: "merged" }` build option names the class of each page (such as `"public"` or `"member"`). Shared modules are then packed only with modules the same classes use, so a public page never downloads a merged module that only member pages need. It receives the page's `name`, `path`, `file`, `site` and `guard`; without it the merged chunks are unchanged. `@warlock.js/web/vite` exports the `MergedChunkPage` type.
- `config.route` (bare, `path` and `name`), `config.prefix`, `config.loaders` and `config.apiRoutes` entries accept a module-level `const` string, or a template literal of such constants, declared above `config` in the same file. An imported or computed value is still refused, and the error now names the expression, the reason and the fix.

### Changed

- The client page registry writes each route's name and path once instead of twice, so every page downloads less JavaScript as an app grows.
- The build's warning about computed translation lookups, including a translator passed to a helper, now prints one line per affected page with the size of its inline translations and the file and line of each cause.

### Fixed

- A built app with two or more sites no longer stops at start with `WL1007` when a site serves fewer languages than the app. The production start now checks each site's `locales.json` against that site's languages, as development and the build do.
- The server page cache no longer serves a previous build's HTML after a deploy. On a shared driver such as Redis, cached pages kept naming hashed scripts and styles that no longer existed. A built app now puts an id of its client build in every page cache key; tags and `invalidatePageCache()` work as before.
- A page action's `badRequest()`, `unauthorized()`, `forbidden()`, `conflict()`, `tooManyRequests()` or `serviceUnavailable()` answer now reaches `useActionData()` with its real status on an enhanced submit. Before, only a 422 did and every other status was reported as a failed submission. A reply without an `actionData` body, such as one sent by middleware, behaves as before.
- A server-only helper is now removed from the browser build when its name matches a type property, an object key, a member name or an exported alias. Before, the helper and its `.server` import were kept and the build failed on the import.
- A translation key that another route folder's `locales.json` owns, such as `me.back.title` named by a shared component, is now in the page's payload instead of rendering as the raw key in production. A page borrows only the keys its code names: a literal, a static template prefix or a `config.translations` entry. This also holds with `translations.prune: false`.
- The sitemap of a site that serves one language no longer lists `?locale=` URLs or `hreflang` alternates. This covers an app with one entry in `app.localeCodes` and a site whose `localeRouting.locales` has one code. The `hreflang` links in such a page's `<head>` are gone too.
- A multi-site sitemap now lists the locales each site serves and follows the site's routing strategy, so a prefixed site lists prefixed URLs instead of `?locale=`.
- `useActionData()` no longer types an action's success data as possibly a failure or redirect signal: once `result.ok` is `true`, `result.data` is what the action returned.

## 5.76.0 - 2026-12-19

### Added

- Per-site fonts: `fonts` on a `web.sites` entry (fixed or dynamic) replaces `web.fonts` for that site (`[]` for no fonts). Each request links and preloads only its own site's faces, and `web.fontStylesheet.inlineMaxBytes` applies to each site's stylesheet. The build prepares each distinct list once; identical lists share one stylesheet and a shared font file is emitted once.
- `SITE_FONTS_INVALID` boot error for a site `fonts` that is not an array.

### Changed

- The production font manifest (`.vite/warlock-fonts.json`) gains a `sites` map when a site declares `fonts`; without one the file is unchanged. A site missing from an older build's manifest gets the app-wide `web.fonts` with one warning until the app is rebuilt.
- Development font parsing is cached per font list instead of once per app.
- Production pages hand their layouts to the page handler as ready values, so a request no longer waits on a promise for them. `loadComposedLayout` and `loadRegistrationLayouts` may return the value directly as well as a promise.
- Crawler detection reads its config once (until config changes) and remembers its answer per `User-Agent`; a configured `detect` function still runs on every request.
- The inline payload budget measures a document as one number and splits it into sections only for the line it logs when a route is over budget. That total can differ from the sum of the sections by a few bytes.

## 5.75.0 - 2026-12-18

### Added

- `web.errors.reportConcurrency` (default 10): how many `web.errors.report()` calls run at once.
- `pageCache.maxBackgroundRefreshes` (default 16): how many stale pages may refresh in the background at once in one process. `pageCache.failureLogInterval` (milliseconds, default 60000): the shortest gap between two logged cache backend failures.
- `web.sitemap` limit keys: `supplierConcurrency` (4), `notGeneratedRetryAfter` (seconds, 30), `unknownGenerationRelistMs` (1000), `retentionCount` (2), `retentionGraceMs` (3600000) and `maxFenceClaimAttempts` (32).
- `web.translations.recentTables` (default 8): how many translation tables each locale keeps servable.
- An invalid value for any of these keys throws a `TypeError` naming the key and the value received.

### Changed

- A server-cached page answers a hit with far less work per request: an in-memory cache entry is read without extra async hops, production page modules and layouts load without awaiting, and `Accept-Encoding` parsing is memoized. Responses are unchanged.
- Page rendering does less work per request: a locale's text direction, the streaming renderer and the route table's size are computed once and reused, and the payload budget and `Scripts` build fewer objects. Rendered HTML is unchanged.
- The early-hints link list is built only when `web.earlyHints` is on.

## 5.74.0 - 2026-12-18

### Upgrading

- The generated `web.fonts` `@font-face` stylesheet is written into the document as a nonced `<style>` when it is at most 4096 bytes, instead of a linked file. Set `web.fontStylesheet.inlineMaxBytes: 0` to keep the linked file. Apps with `http.csp` on keep the linked file unless their `style-src` allows `'unsafe-inline'`.
- Logging changed in core (one summary line per request, no lines for `public/` files below 5xx); see the core changelog.
- Sitemaps no longer fail on a root-relative image URL, and drop an unusable image with a warning instead of answering 500; see the sitemap changelog.

### Added

- `web.publicFiles`: the `Cache-Control` of files served from `public/` in production. `maxAge` in seconds (default 300, the previous fixed value) and `cache` rules by glob (`{ match: "fonts/**", maxAge: 31536000, immutable: true }`), first match wins.
- `web.assets.hashedMaxAge` (seconds, default one year) for the content-hashed bundle under `/assets/`, and `web.assets.precompressMinBytes` (default 1024), the smallest file `warlock build` writes `.br` / `.gz` siblings for.
- `pageCache.renderWaitTimeout` in `src/config/pageCache.ts` (milliseconds, default 30000): how long requests wait for a shared page-cache render, and how long a background refresh may run.
- `web.errors.maxQueuedReports` (default 100): how many error reports may wait for the `web.errors.report()` / `onPageError()` hooks before the oldest is dropped.
- `web.prefetch` (`cacheLimit` 10, `ttl` 30000 ms, `hoverDelay` 65 ms, `maxInFlight` 2) and `web.localePreference.maxAge` (seconds, default one year). The server validates them on the first render and sends only non-default values to the browser, in a small JSON script beside the page payload.
- `web.fontStylesheet.inlineMaxBytes` (default 4096; `0` never inlines): small `@font-face` sets are inlined as a nonced `<style>`, saving one render-blocking request.
- `stretch` on `web.fonts` faces (`"125%"` or a range such as `"75% 125%"`): writes `font-stretch` and measures the metric-matched fallback at that width for variable fonts with a `wdth` axis.
- `web.scripts.preloadPriority` and `<Head preloadPriority>` (`"auto"`, `"high"`, `"low"`) set `fetchpriority` on the hydration `modulepreload` links. Unset, the output is unchanged.

### Changed

- Every new key above is validated once per process (at boot or on first use) and an invalid value throws a `TypeError` naming the key and the value received.
- A page-cache hit reads the stored entry without copying it (one `structuredClone` of the whole document fewer per hit, about 10 us).
- Skills refreshed: load-testing and production checklists, page-cache verification and invalidation, payload and image sizes, font preloads and the new config keys.

### Fixed

- In the test runtime the development module bridge stays off, so app modules are evaluated by Vite (pairs with the core fix for the first `testGet()`).

## 5.72.0 - 2026-12-15

### Added

- Page-level `config.loaders` overrides the app's serial or parallel setting. `defineLayoutData` groups independent public layout reads and optionally caches them by host, site, tenant and locale.
- Eligible simultaneous server cache misses can share a render within a process. Opt into background refresh with `staleWhileRevalidate` in seconds.
- `web.prerender` builds public HTML files and seeds the tagged server cache for their remaining lifetime. Critical CSS extraction is optional.
- `Island` and `hydrateIslands` add independent widgets to native documents. Named link prefetch can load page code and data together. Split and merged builds keep the island scheduler separate from React and the navigation runtime.
- `payload.build` and `payload.serialize` tracing phases, the `warlock.hydration` browser measurement and the `optimize-ssr-performance` skill support page profiling and application code review.

## 5.71.0 - 2026-12-14

### Added

- The Web skill index directs agents to `optimize-client-performance` during page creation, changes and reviews unless the developer opts out.
- `useSharedSelector(selector, isEqual?)` subscribes to one projection of shared state and reuses safe, unchanged branches between snapshots.
- `<Hydrate when="visible">` and `when="idle"` defer work on server-rendered sections until visibility, idle time or interaction.
- `config.hydrate = false` serves an HTML-only page with its styles and native document navigation.
- `config.refresh.keys` opts a page into `refresh({ keys })`. Live pages can enable `config.refresh.unchanged` to skip sending and rendering identical results.
- Web build reports separate successful visits from fallback assets and record entry sizes, loader levels and translation and route estimates for `warlock performance.analyze`.

### Changed

- Split builds keep the reusable framework runtime separate from the page registry. Documents preload the hydration entry, runtime and matching setup registration modules.
- Client navigation loads translations alongside the confirmed route modules and omits document-only asset hints and nonces from data responses.
- Literal links check for route-name collisions directly in the route map.
- Live invalidations retain complete prefetches with disjoint explicit dependency tags and discard affected or uncertain entries.

### Fixed

- A root that imports only CSS now contributes a stylesheet to the initial document. Module preloads and Early Hints keep CSS separate from JavaScript.
- Page budgets account for CSS-only modules and the combined stylesheet in single-bundle builds. HTML-only pages also link and measure the applicable styles.
- Updating an existing browser session handles BigInt and cyclic user data and clears speculative pages when the user projection changes.
- An HTML-only render waits for pending Suspense boundaries within `web.shellTimeout` and keeps failed 5xx responses out of public caches.

## 5.70.1 - 2026-12-14

### Fixed

- **Removed:** the early page-chunk load added in 5.70.0. A client navigation fetches the page data
  first and loads only the page the response names, as in 5.69.0. Loading a page's chunk imports and
  runs its code (page, layouts, root and setup modules) and, in a production build, applies its
  stylesheets, so the guess ran before the server had answered: a click that the server redirected
  ran the code of a page that was never shown and left its styles on the page that was, and even a
  correct guess restyled the outgoing page while its data was on the way. Fetching a page's chunk
  early without running it is planned as separate work.
- A navigation overtaken while its page module or its shared translation table was loading no longer
  writes the translation store. The page name, the shared table and the merged page keys stay those
  of the page that won, so `useTrans()` and `translationDictionaryFor()` keep returning that page's
  values. In 5.70.0 the overtaken page's keys could replace them, even though its API routes and
  `register()` hooks were already held back. First-load hydration and the current navigation apply
  translations as before.
- A prefetched response that is still streaming deferred values now counts against the two-request
  prefetch cap until its body is complete, instead of until its first line. An unclaimed stream is
  aborted when the prefetch cache is cleared, when it is evicted and when it expires, so abandoned
  prefetches no longer hold the browser's connections to the origin open; its pending deferred
  values raise no unhandled rejection. A click that takes or joins a prefetched page owns its
  response: a clear does not stop its deferred values, and it is aborted with the navigation, the
  same way the navigation's own request is when a newer navigation, refresh or locale change starts.
- Development: the named-API-route scan cache and the translation analysis of a page's files stamp
  each file with its modification time, change time, size and inode, read as exact integers. A
  rewrite that keeps the size and puts the old modification time back, or a file replaced through a
  rename, is read again instead of serving the old route names or keys. Unchanged files are still
  not re-read.

## 5.70.0 - 2026-12-14

### Added

- `<Link prefetch>` also prefetches on touch: the request starts when the finger lands, ahead of the
  tap, so a phone no longer waits for the click. A touch after a hover or focus sends nothing new.
  When the browser reports Save-Data (`navigator.connection.saveData`), hover, focus and touch send
  nothing. A link without `prefetch` is unchanged.
- A client navigation starts loading the likely page's chunk when it starts, matched against the
  browser's route table, instead of after the page data has arrived. The page the server names still
  decides what renders; a redirect or a different page costs at most one unused chunk, and a chunk
  that fails here is reported only by the navigation's own load, as before.

### Changed

- At most two prefetch requests run at once. Further ones queue and start as a slot frees, and are
  dropped without being sent if the pointer leaves first. A click joins its own prefetch whether it is
  in the air or still queued, and a joined prefetch is never held back or aborted.
- `clearPrefetchCache()` (run after `refresh()`, a locale change and a page action) also cancels
  hover prefetches still waiting out their delay, drops queued ones and aborts prefetch requests in
  the air, so nothing speculative is sent or written back after a clear.
- Development: the named-API-route analysis keeps one scan per file, shared by every page, keyed by
  the file and the role it is scanned in, and reused while the file's modification time and size are
  unchanged. A second page that shares a root, layout or components reads only its own files, and
  after a save only the saved file is read and parsed again. On a synthetic graph of 1,000 shared
  files, the second page's analysis falls from 1,006 file reads (120 ms) to 1 (21 ms), and a page
  after a save from 1,006 reads to 1. The production build uses the same
  cache. Route names are unchanged.
- Development: the SSR module runner is created with HMR off. A save no longer re-evaluates every
  server module that reaches the saved file before any request asks for it: it only invalidates the
  file, the next request re-evaluates the changed module and its importers, and unrelated modules keep
  their evaluation.
- Development: finding a page's stylesheet modules makes at most two direct lookups in Vite's module
  graph (the path as given, then Vite's own key form with forward slashes on Windows) instead of
  scanning the whole graph on every miss, which on Windows was every lookup. A miss means Vite has not
  loaded the file yet. Stylesheet links are unchanged.
- Development: the two SSR boundary checks project and parse each client-reachable module once per
  version of its code instead of once each. Their results are unchanged.

### Fixed

- A client navigation that was overtaken (click B, then C before B's chunk arrived) no longer
  installs B's translations, replaces the named API route table or runs B's `register()` hooks over
  page C, and a failing chunk for the overtaken navigation no longer raises a navigation error or
  sends the browser to B with a full page load. A failure of the current navigation still falls back
  to a full load. The same applies to `refresh()`, `changeLocaleCode()` and page actions.
  `buildHydratedTree` takes an optional fourth argument, `{ isCurrent }`, for this.
- Multi-site production builds send `modulepreload` links, and Early Hints when `web.earlyHints` is
  on, for each site's own hydration entry imports, and none from another site's entry. Before, the
  list was empty for every site, so the browser found those chunks only after parsing the entry.
  Single-site apps are unchanged.

## 5.69.0 - 2026-12-11

### Changed

- Per-module `bytes` in the client budget report are the gzip size of each module's own rendered
  code, the same unit as the page totals and the budgets, instead of Rollup's raw `renderedLength`.
  Reading a module size against a page budget is now comparing like with like. The report says so
  (`moduleCompression: "gzip"`), and gzipping each module adds under half a second to a build with
  thousands of client modules.
- The generated client page registry emits one shared loader factory instead of a hand-written
  `load` closure per page, so each page becomes a short call carrying only its own name, path and
  import specifiers. On a graph of 81 routes with layouts, setup files and an app root the generated
  module drops from about 103 kb to 49 kb of raw source; because those closures were near-identical,
  the transferred, compressed size falls by only about 0.3 kb, so this is a smaller build artifact
  and less code to parse, not a page-weight improvement. Every `import()` keeps a literal specifier,
  so code splitting and preloading are unchanged, and `ClientPageEntry` and the object `load()`
  resolves to are identical, module namespaces included.

## 5.67.0 - 2026-12-07

### Added

- `"Liberation Sans"` is a supported font `fallback`, with recorded metrics. An `"Arial"` fallback now also lists `local("Liberation Sans")`, the face Linux resolves Arial to, so the size and ascent/descent adjustments also apply on Linux.
- `build.chunks` accepts `{ mode: "merged", minSize?, maxSize?, minShareCount? }` to tune the merged shared-chunk group (bytes; defaults 20 KiB, 300 KiB and 2). The defaults are exported from `@warlock.js/web/vite` as `MERGED_CHUNK_MIN_SIZE`, `MERGED_CHUNK_MAX_SIZE` and `MERGED_CHUNK_MIN_SHARE_COUNT`, with the types `ClientChunksOption`, `MergedChunkOptions` and `ClientCodeSplitting`.
- `build.codeSplitting: (defaults) => options` adjusts the Rolldown code-splitting options of the client build. It receives the options the `chunks` mode produces (`false` for `"single"`), for example to put member-only modules in a chunk of their own.

### Changed

- The unsupported font fallback error lists Liberation Sans among the accepted values.
- The build guide documents what merged chunks trade (fewer requests against bytes some pages do not use) and that a Vite plugin's `outputOptions` hook runs after `build.codeSplitting`.

### Fixed

- A locale with no shared translation keys (none in a shared group, or `sharedGroups: []`) no longer gets an empty shared table: no table file, no preload link and no request. `warlock dev` still serves the full table of a locale that has keys, for the missing-key detector.
- A `HEAD` request to a `serverCache` page is answered from the entry a `GET` stored (`x-warlock-cache: hit`, same headers and `content-length`, no body). It passes the same eligibility, credential and `varyBy` checks as a `GET`, runs the route middleware, and never stores an entry.
- `warlock build` keeps the previous build's hashed client files (with their `.br` and `.gz` copies, and the hashed shared translation tables) in the new `dist/client` for one further build, so a server still running the previous build and tabs opened on it find their assets until the restart.
- The client build log names `dist/client`, not the temporary folder the bundle is assembled in.
- Locale redirects, the page cache key and page matching read `request.url`, so the query string is kept on redirects and still keys cached pages after `request.path` became the pathname only.

## 5.66.0 - 2026-11-29

### Upgrading

- An app that runs `serverCache` pages on a shared cache driver (redis, pg/database, file) whose `globalPrefix` is a function has had no working page cache: every lookup was served uncached. Give each deployment a namespace, either `PAGE_CACHE_NAMESPACE` in its environment or `pageCache.namespace` in `src/config/pageCache.ts` (for example `"shop-production"`), so pages are cached and `invalidatePageCache()` evicts them. `warlock doctor` reports apps still in this state.

### Added

- The `PAGE_CACHE_NAMESPACE` environment variable names the page cache deployment when `pageCache.namespace` is not set.
- One `[warlock:web]` error at boot names the fix when a `serverCache` route runs on a shared cache driver with no page cache namespace. The app still boots.

### Changed

- The missing-namespace error says where to set the namespace (`src/config/pageCache.ts` or `PAGE_CACHE_NAMESPACE`).

### Fixed

- `invalidatePageCache()` no longer throws when a shared cache driver has no page cache namespace, so it no longer turns the calling endpoint into a 500 after its own write committed. Nothing can be stored in that state, so it logs a warning at most once a minute, still notifies live pages, and returns. Other failures, such as the cache backend being down, still reach the caller.
- Production stylesheet links list a statically imported chunk's CSS before the CSS of the module that imports it, the order the client build loads them in. With Tailwind v4 cascade layers, a root's own `@layer components` was linked before the shared `@layer theme, base, components, utilities` declaration, so the base reset beat component styles in production only.

## 5.65.0 - 2026-11-26

### Added

- `routerEvents.onBeforeNavigate(listener)` runs before a `<Link>` click, `navigateTo()` or Back/Forward and cancels the navigation when a listener returns `false` or a promise of `false`; the listener receives `{ to, from, type }`.
- `useBlocker(when, confirm?, options?)` guards a page with unsaved changes, with an opt-in `beforeUnload` prompt for reloads and closing the tab.
- A site's `localeRouting` accepts `locales` (a subset of `app.localeCodes`) and `defaultLocale`. Prefix routes, the not-found locale pin, route `locales.json` checks and `?locale=`/cookie/header switching use the site's own set, and a code outside it is answered in the site's default. A code that `app.localeCodes` does not declare stops boot with an error naming the site. Sites without the options behave as before. New exported type `SiteLocaleRouting`.

### Fixed

- Chunk-cycle members with equal code no longer share one output file: each member's identity is part of its name, and the build stops with an error naming both chunks if two chunks would be written to one file.
- `warlock build` parses route `locales.json` files against `app.localeCodes`, so a file that boot refuses (for example locale codes mixed with nested entries) fails the build with the same error and file path.
- An unsupported font `fallback` (for example `"Tahoma"` from a JSON manifest) is refused before any font work with `Font "<family>": fallback "<value>" is not supported. Use one of: …` instead of failing every page render.
- The production 404 page for a prefixed URL such as `/ar/missing` renders in that locale, as development does.
- The `measure-web-vitals` skill no longer claims `root.tsx` is not hydrated; only its `<head>` content is.

## 5.63.0 - 2026-11-22

### Fixed

- `requireUser()` and `requireGuest()` redirects no longer log "Converting circular structure to JSON" and "send() called on already-sent response" when the reply is sent asynchronously (an `onSend` hook such as compression). A page middleware that returns the core `Response` counts as having sent the reply, and the page pipeline never serialises a `Response`.
- A failure page (`forbidden.page.tsx`, `error.page.tsx`) reached before the layout's loader ran, for example a page middleware that throws `ForbiddenError` under a layout with a loader, no longer crashes inside that layout (`Cannot read properties of undefined`). It renders in the root without that layout, and the browser leaves the same layout out when it hydrates (the payload carries `layoutSkipped`). A page's own `ErrorBoundary` shown for such a refusal renders without that layout the same way. A layout with a loader is also left out of the shell that wraps a refusal raised before routing.

## 5.55.0 - 2026-11-17

### Upgrading

- Upgrading from 5.53 or earlier: the peer minimums were raised in 5.54.0. Raise `@mongez/http` to `^3.5.2`, `@mongez/react-form` to `^4.1.0` and `@mongez/localization` to `^3.6.0` in your app's `package.json` before you install, or `npm install` stops with an `ERESOLVE` error.

### Added

- `@warlock.js/web/build` exports `discoverPageGraph()`, `layoutChainFor()` and the page-graph types.

## 5.54.0 - 2026-11-16

### Upgrading

- A client navigation no longer renders the page on the server. A loader, guard or validation failure still answers with its status and error record, but a component that throws while rendering is now found by the browser: the nearest error boundary shows it and it is reported through `web.errors` and `onClientError` (with the route name) instead of from the server. Pages that never throw while rendering see no change.
- The inline hydration payload no longer repeats the stylesheet, preload, `hreflang` alternate, hydration entry and site-key slots; the browser rebuilds them from the document's own elements, which now carry a `data-wl` attribute. Code that read those slots out of `#__WARLOCK_DATA__` should read the document's `<link>` and `<script>` elements instead.
- A page that suspends outside every `<Suspense>` boundary and stays pending for more than 30 seconds (90 seconds under `warlock dev`) now answers the error page with status 504. Raise or disable the bound with `web.shellTimeout`.
- A generated client registry now exposes the error and forbidden pages as `loadErrorPage` and `loadForbiddenPage` loaders on each route's composition, in place of the `ErrorPage` and `ForbiddenPage` modules. Hand-written registries that still pass the modules keep working.
- The JSON body for a request that matches no route gains `code: "route_not_found"` and `requestId`, and its `error` text is now translated: an app that defines `web.errors.routeNotFound` gets its own text, and an Arabic request gets the built-in Arabic text instead of "Route not found". English requests read as before. Clients that compared `error` with "Route not found" should switch on `code`.
- Inputs built with `@mongez/react-form` 4.1 inside a `<Form>` get the default id `<formId>-<name>` instead of `input-<name>`. Update CSS selectors, tests or anchors that used `#input-<name>`, or pass an explicit `id`. A nameless control gets an id derived from React's `useId()`, which matches between the server render and hydration. A `@mongez/react-form` `<Form>` now renders `method="post"` unless you pass a `method`.

### Added

- `web.shellTimeout` bounds how long a document shell may wait to become ready (default 30000 ms, 90000 in development, `0` turns it off). A shell that is not ready in time is aborted and the request gets `error.page.tsx` with status 504.
- `web.earlyHints` (off by default) sends a `103 Early Hints` response with `Link` preloads for the hydration entry, its module preloads and the page's stylesheets before the loaders run, so the browser starts fetching them while the server works. Clients and runtimes that cannot receive an interim response get none.
- A page can declare multipart uploads with `config.uploads: true` or `config.uploads: { maxTotalSize: 10 * 1024 * 1024 }` (a literal, read at build time). It marks the page's POST route, so page actions that take a file work with `http.multipart.routes: "declared"` in development and in production. In a multi-site app all sites share one POST route, so one page's declaration opens it to multipart bodies for every site. `PageUploadsOption` is exported.
- `web.sites.<key>.robots` (and `robots` on a `resolveHost` result) gives a site its own `/robots.txt` policy, merged over `web.robots` key by key (`groups` and `extra` are replaced whole). A site without `robots` gets the global policy, a merged `enabled: false` answers 404, and a site can enable robots while the global policy is off.
- `web.resolveCache.negativeTtl` sets how many seconds a host the resolver answered `null` for is remembered (default: `ttl`; `0` never remembers it), so a tenant host added at runtime starts resolving sooner.
- Page-cache HITs carry a weak `ETag` and answer `304` to a matching `If-None-Match`. With `http.compression` on, entries are compressed once when stored (gzip, and brotli unless disabled) and a HIT sends the stored form the request accepts, with `Vary: Accept-Encoding`, instead of compressing on every response. Entries stored by an earlier version keep working and are served as before.
- Requests that match no route and do not ask for a document are answered with `{ error, code: "route_not_found", path, method, requestId }` from one helper, in single-site and multi-site mode. `error` is the message from `request.t("web.errors.routeNotFound")`, with built-in English and Arabic text when the app does not define the key.
- The production translation delivery reuses a route's pruned dictionary per locale until the translations revision of `@warlock.js/core` changes, instead of pruning the dictionaries on every request.
- A page's `config.uploads` accepts `maxFileSize` and `maxFiles` beside `maxTotalSize`; in multi-site apps the shared POST route keeps each limit only when every page sets it, at the largest value.
- Refusal pages (403 and the like) render inside the site's root and the layout beside it in the web root, falling back to the framework document when they fail to load.

### Changed

- The error and forbidden pages are separate lazy chunks in the browser. A route's bundle no longer carries them; hydration loads one only when the payload carries an error page, and a client error boundary loads it when it first shows a failure.
- The inline hydration payload is smaller: stylesheet and preload URLs, `hreflang` alternates, the hydration entry URL and the site key are no longer written a second time.
- A core-level refusal page (a dot-segment path, a malformed URL) receives the request id as `error.errorCode` in production (in development it is `debug.requestId`), so the site's page can show it.
- The stored JSON variant of a cached page is serialised once through `serializeHydrationPayload`, instead of building and checking the payload twice.
- The development server's host-refusal 403 now names `web.devAllowedHosts` instead of the bundler's `server.allowedHosts`.
- Raised the `@mongez` dependency ranges to the 2026-11-16 releases (localization 3.6.0, react-form 4.1.0, http 3.5.2).

### Fixed

- A page that sets `robots: "noindex"`, and the not-found page, no longer emit `<link rel="alternate" hreflang>` tags. Under prefix locale routing, `/en/missing` used to answer 404 with a `noindex` meta tag and alternates pointing at URLs that do not exist.
- The page for a core-level refusal now answers in the locale named by the URL prefix (`/ar/...` renders in `ar`) and renders inside the site's root and layouts when they load, falling back to the framework document when they do not.
- A failure page for a `cache` route now sends the same `Vary` value as the page (`Cookie`, `locale` and `cache.varyHeaders` included) instead of the older shorter one.
- `config.translations` is accepted in the `config` of a page, a layout and the root. Before, discovery failed with ``config key `translations` is not allowed in a page module`` although the type, the docs and the build analyzer supported it.
- A refusal page that fails after it began writing no longer sends a second reply through the framework fallback.
- Production page translations computed per route and locale are refreshed after a translation registration made once the server is running.

### Documentation

- Documented `web.shellTimeout`, `web.earlyHints` (including proxy support), the data request behaviour, lazy error pages, what a refusal page receives, the `noindex` and `hreflang` rule and the inline payload's contents, in the loaders, special pages, client navigation, page caching and development guides, and in the `create-a-page`, `navigate-on-the-client`, `set-page-metadata` and `localize-pages` skills.
- Page actions: declaring `uploads`. Page caching: revalidation, stored encodings, and the CDN rule for a cache keyed on `Host` with a forwarded `X-Forwarded-Host`. Multiple sites: `negativeTtl`, per-site `robots`, and the dev host-refusal text. Sitemap and robots.txt: per-site policy and the `gzip` default. Layouts and special pages: the unmatched-route JSON body. Localization: where `translations` may be declared. The `handle-a-form-action`, `create-a-page`, `multi-site`, `generate-sitemap` and `localize-pages` skills carry the same.
- The layouts page describes the default form control ids and the native `method="post"` default.

## 5.53.0 - 2026-11-11

### Upgrading

- An app whose `NODE_ENV` is neither `development`, `test` nor unset (for example `staging`), or any app started with `warlock start`, shows the generic error page with an `errorCode` instead of the error message and stack. Use `warlock dev` to see details in the browser; the server log still has them.
- Fields whose names contain `password`, `passwd`, `passcode`, `token`, `secret` or `otp`, and fields named `pin`, `cvv`, `cvc` or `*card*number*`, are no longer refilled after a failed page action (for example a `password_hint` field). Rename such a field if it must be refilled. `web.forms.redactValues` adds to the built-in list instead of replacing it; a built-in name cannot be echoed again.
- `cache` routes may send `Vary: Cookie, locale`, which lowers CDN hit rates for visitors carrying cookies on multilingual apps without locale routing. Declare `app.localeCodes` with one code if the app has one language, or use locale-prefixed routes.
- A `serverCache` route stores at most 1,000 query variants per process. To go back to no ceiling, set `maxEntriesPerRoute: false` in `src/config/pageCache.ts`.
- Requests with tracking parameters (`utm_*`, `fbclid`, ...) or parameters outside `cache.query` no longer fill the server page cache; they are served from it once a clean request has stored the page.
- Multi-site page cache entries are keyed by the selected site host, and nested query values get their own keys; existing entries miss once.
- A multi-site `/sitemap.xml` can be up to `web.sitemap.regenerateEvery` (5 minutes when unset) old, and it sends `Cache-Control` (`web.sitemap.cacheControl`, default `public, max-age=300`).
- `web.resolveCache` keeps at most 10,000 hosts; set `resolveCache.maxEntries` to change it. A host longer than 253 characters is not resolved, and the `web.tlsAsk` endpoint answers 400 for such a domain.
- An app with a dynamic site that opens `warlock dev` on hosts other than `localhost`, `*.localhost` or IP addresses gets a 403 "Blocked request" for those hosts. List them in `web.devAllowedHosts` (for example `[".tenant.test"]`); `devAllowedHosts: true` restores the old behaviour and turns the check off.
- A page whose shell suspends outside any `<Suspense>` boundary (a `React.lazy` component that has not loaded yet in the process, or `use()` of a pending promise) used to fail with "A component suspended while responding to synchronous input" and render the error page with status 500. It now waits for the component and renders normally, for documents and client navigations alike; if the visitor disconnects while the shell is still waiting, the render stops. Wrap such a component in `<Suspense>` if the page should not wait for it.
- Production documents carry more `<link rel="modulepreload">` tags in `<head>` (and the same URLs in the hydration payload's document slots), and the inline payload no longer carries the locale-routing table (the browser reads it from `<meta name="warlock-locale-routing">`). Nothing to change; a page cache keeps working as before.
- Sitemap generation runs up to four page suppliers at a time, so up to three later suppliers may already have started when an earlier one throws.

### Security

- Error details are no longer shown to visitors outside development. A built app started with `warlock start` withholds the error message, stack, the development error panel and `debug` props whatever `NODE_ENV` says, and outside it they are shown only for `NODE_ENV` `development` (or unset) and `test`. Any value other than exactly `production` (for example `staging`) used to disclose them. Submitted values in validation messages are redacted under the same rule. The server log is unchanged.
- A failed page action no longer echoes secret-looking fields back into the page. The built-in `web.forms.redactValues` list covers `*password*`, `*passwd*`, `*passcode*`, `*token*`, `*secret*`, `*otp*`, `cvv`, `cvc`, `*card*number*` and `pin` (case-insensitive), so `current_password`, `newPassword`, `passwordConfirmation`, `card_number` and `otp_code` are no longer refilled in plain text. Names you set in `web.forms.redactValues` are added to this list instead of replacing it, so configuring `["ssn"]` no longer stops `password` from being redacted. New `web.forms.echoValues` (default `true`): set it to `false` to echo no submitted value at all.
- `warlock dev` keeps its dev-server host check on when the app has a dynamic site. Any dynamic site used to turn the check off, so a website you visited could point its own domain at `127.0.0.1` and read your app's source through the dev server. The dev server answers `localhost`, `*.localhost`, IP addresses, the fixed sites' hosts and the hosts in the new `web.devAllowedHosts` option (default: none; an entry starting with `.` also matches subdomains, such as `".tenant.test"`). `web.devAllowedHosts` also works for single-site apps opened on a custom dev hostname.
- Multi-site page cache: the cache key uses the host site selection chose (the same host the page's canonical, `og:url`, hreflang and `siteUrl()` links are built from) instead of the raw `Host` header. Behind a trusted proxy, a request whose forwarded host differed from `Host` could have its render stored under the key every ordinary visitor of that `Host` reads.
- Page cache keys write nested query values in full (`?filter[status]=draft`), with their keys sorted. Every nested value used to become `[object Object]`, so different filters shared one stored page.
- A request carrying a query parameter that the page cache key leaves out (a tracking parameter such as `utm_source`, or a parameter outside `cache.query`) may still be served a stored page, but its own render is no longer stored. The page and its loaders see every parameter, so such a render could show other visitors a value they never sent.
- New `pageCache.maxEntriesPerRoute` (default `1000`, `false` removes it) caps how many query-string variants one `serverCache` route stores per process. Past the ceiling a new variant is rendered and sent normally but not stored, and one `[warlock:web]` warning is logged per route, so a client looping over `?n=1..N` can no longer fill the cache backend.
- Pages with `config.cache` send `Vary: Cookie, locale` (after `x-warlock-data`) when the locale cookies or the `locale` request header can change the page, so a CDN no longer serves one visitor's language to everyone. It is left out when the URL pins the locale (locale-prefixed and `[locale]` routes) and when the app has a single locale. HIT and MISS send the same single `Vary` header.
- The `web.resolveHost` cache is bounded: `resolveCache.maxEntries` (default `10000`) keeps the most recently used hosts and drops expired ones first. A client sending random `Host` headers could grow it without limit. A host longer than 253 characters never reaches `resolveHost`.
- Multi-site `/sitemap.xml` no longer runs every page's sitemap supplier on each request. Each site's supplier results are kept per site and tenant for `web.sitemap.regenerateEvery` (5 minutes when unset), concurrent requests share one build, and the response carries `ETag`, `Last-Modified` and `web.sitemap.cacheControl`, so a revalidating crawler gets a `304`.
- Sitemap suppliers receive `{ site, tenantKey, shared }` (exported as `SitemapSupplierContext` from `@warlock.js/web/sitemap`). For an indexable dynamic site `tenantKey` is the key `web.resolveHost` returned, so a tenant's sitemap can list only that tenant's URLs. Outside production, a supplier for a dynamic site that takes no argument logs a warning once. Existing zero-argument suppliers keep working.
- New `web.tlsAskAllow` (`"any"` by default, `"loopback"`, `"private"`, or a list of caller IPs) limits who may call the `web.tlsAsk` endpoint; other callers get `403`. The check uses the connection's own address, which forwarding headers cannot change. A domain longer than 253 characters is refused with `400` before `resolveHost` runs.
- The minimum `devalue` version is 5.9.3 and the minimum `fastify` version is 5.12.6.

### Added

- `config.cache.query`: only the listed query parameters enter the server page cache key, so `?page=2&ref=x` and `?page=2&ref=y` share one entry. The option used to be rejected as an unknown key.
- `config.cache.varyHeaders: string[]` adds the request headers a page depends on (for example the one `cache.varyBy` reads) to its `Vary` header.
- `web.loaders: "parallel"` (default `"serial"`) starts the app, layout and page loaders together instead of one after another, so a page waits for its slowest loader rather than the sum of all three. Results settle in the same order with the same rules: the first level that throws, redirects or answers `notFound()` wins and nothing from the levels below it reaches the response; their loaders have already started and their `signal` is aborted. Use it only when no loader reads something a higher loader set on the request; keep auth gates in `middleware`.

### Changed

- A page document renders once per request. The server used to render the whole page to a string first, only to check that it rendered, and then render it again for the stream the visitor received; it now decides the outcome from the streaming render itself. A throw while rendering still escalates through the same boundaries to `error.page.tsx` and the same status before the first byte is sent, and an error inside a `<Suspense>` boundary is still recoverable. The page's shell is sent as soon as it is ready.
- A client navigation (a data request, also used by prefetch, `refresh()`, live pages and `changeLocaleCode()`) renders the page once instead of twice and no longer starts a stream nobody reads.
- Loader data is serialized fewer times per request: the hydration payload is built once per document (it was built twice), its serializability check is the only pass over loader data before render, the inline payload budget reuses that check's text, and a data response serializes its payload once. Budget patterns from `build.budgets.payload.pages` are compiled once instead of on every request. Unserializable loader data still fails with the same `PageDataSerializationError`.
- Production documents add `<link rel="modulepreload">` for the page's own JavaScript chunks (root, matched layouts, the page and what they statically import) after the hydration entry's, so the browser downloads them alongside the entry instead of one round trip after it runs. Other pages' chunks are never preloaded.
- Production boot reads and parses the client build's Vite manifest once instead of once per page route, and a request's `linkStylesheetsFor()` set no longer re-reads it from disk.
- Page and root modules are validated once per loaded module instead of on every request.
- Global-registry translation pruning (apps without route dictionaries) checks each key against the page's usage through an index built once per page, instead of scanning the whole usage list for every key of the locale table on every request.
- The document's inline payload no longer carries a second copy of the locale-routing table; the browser reads it from the `<meta name="warlock-locale-routing">` tag the document already has. The payload budget's `other` section no longer counts it either.
- Multi-site page dispatch compiles each site's route table once (on its first request, and again only after a page is added) instead of parsing every route pattern on every request.
- Sitemap generation runs up to four page suppliers at a time; the output keeps page order.
- Requests for a retained (non-current) sitemap generation file are answered from an in-memory list of retained generations instead of a storage listing per request; an unknown generation id costs at most one listing a second.
- `<Link prefetch>` waits until the pointer has rested on the link for 65 ms before prefetching, and leaving earlier sends nothing, so sweeping the pointer across a menu no longer sends one page-data request per link. Keyboard focus still prefetches at once.
- A click that lands while a link's prefetch is still in flight waits for that response instead of sending a second identical request, and the page's JavaScript chunk starts loading as soon as the prefetched data arrives instead of after the click's data.
- Pages with `config.live` stop polling while the browser tab is hidden. When the tab is visible again after a skipped poll, the page refreshes once and polling resumes.

## 5.52.0 - 2026-11-11

### Added

- The build warns about any `locales.json` that applies to no page, naming the file and saying to move it next to or above the pages that use it. The build still succeeds.
- `PageConfig`, `LayoutConfig` and `RootConfig` type `config.translations`, including the exhaustive `{ keys, exhaustive: true }` form. The build log hint for computed translation lookups mentions it.

### Fixed

- Multi-site apps: a `locales.json` above the site folders (for example `src/web/locales.json` or `src/web/$sites/locales.json`) is delivered to every page of every site, in development, production and server rendering alike. Before, it was typed and counted for key ownership but reached no page, so pages rendered raw keys. It is merged before each site's own dictionaries. A key is still declared in one `locales.json` in the whole app.

## 5.51.0 - 2026-11-11

### Added

- The page build logs every translation lookup computed at runtime (file, line and key text), once each, and says that `config.translations` only adds keys: removing the computed lookup is what lets pages ship only the groups they use.

### Documentation

- The `create-a-page` and `load-page-data` topics and pages describe how to avoid a circular `config` type (hoist the validation into its own const, pass the route name as the third type argument), and the sessions page uses that form.

## 5.47.2 - 2026-11-07

### Added

- `webConnector({ cacheDir })` sets the directory of Vite's dependency cache in `warlock dev`. A relative path is resolved against the app root.
- `warlock dev` warns, once per file, when the server render evaluates a module that imports a static asset or a `?raw`, `?url` or `?worker` query (such as `some-pkg/dist/worker.mjs?worker&url`). These imports work in development and fail `warlock build`, because pages are compiled into the server bundle; the warning gives the build error's advice; a bare `?worker` query gets softer wording because the build does not reject it. `warlock check` reports the same imports as `WL9027`.

### Changed

- `warlock dev` keeps Vite's optimized dependencies in `node_modules/.vite/warlock-dev-<hash>`, where the hash comes from the resolved project root. Checkouts of one app that share a `node_modules` (git worktrees) no longer share one cache, so one dev server re-optimizing no longer makes the others answer `504 Outdated Optimize Dep`. The directory is stable for a project across runs; folders left by moved or deleted checkouts can be removed by hand.

## 5.47.0 - 2026-11-06

### Added

- Page routes accept several params and static text in one segment, such as `/:type-for-:purpose` or `/near/:lat-:lng`, and a named terminal wildcard such as `/files/*rest`. The generated page typings and `href()` name every param (`href("listing", { type: "house", purpose: "sale" })`), encode each value on its own and keep the static text. A named wildcard's value is under its name and under `params["*"]`. A segment splits greedily like the server's router (`a-for-b-for-c` against `:x-for-:y` gives `x = "a-for-b"`), and the server, the browser matcher and the fallback matcher choose the same route: static, then mixed, then plain `:param`, then catch-all. Existing page routes, API route typings, `href()` and `apiHref()` are unchanged; file names have no form for these shapes, so declare them with `config.route.path`. `/:a:b` (two params with no text between) and a repeated param name in these shapes are rejected at boot. So are two pages whose mixed segments tie on leading, trailing and total static text at the same position with the same segment count (such as `/:a-for-:b` and `/:x-for-:y`): the server's router would choose between them by registration order, so the error names both pages and asks for more static text in one of them.

## 5.46.0 - 2026-11-06

### Added

- The `paths` in an app's `tsconfig.json` (such as `@shared/*`) are mirrored into Vite for `warlock dev` and the production client build, so an alias that typechecks also resolves. Aliases passed to the Web connector and the built-in `web/*` and `app/*` aliases still win.
- Discovery warns, once per process, about a `layout.tsx` outside the routed page tree (no page beside or below it) and says to rename it if it is an ordinary component.

### Changed

- `warlock generate.typings` no longer stops when one page declares an unsupported route path: it prints the page and the rejected path, leaves that page out, and generates typings for the rest. The build still fails on such a page.
- The module-boundary error now names the module's `web/` folder as the place for a constant shared by browser and server setup code.
- `ProjectionAmbiguityError` for a computed top-level initializer now suggests a literal value or a `*.client.ts` file (the message already carries the file and line).

## 5.42.0 - 2026-11-01

### Fixed

- Pages no longer log a React hydration mismatch on the nonced `<script>` tags when the response carries a Content-Security-Policy header (which the default security headers now always send, and `http.csp` sent before). Browsers hide a nonce's value from the DOM under a CSP, so the framework's payload, route-table and client-entry scripts now suppress that one expected difference.

## 5.41.0 - 2026-10-29

### Added

- The `use-the-mantine-kit` skill topic covers the Mantine kit of the design system (`warlock add design-system --kit mantine`): setup, theme, the shared control contract, `notify`/`notifyOnSubmit` with `useSubmitForm` and `useSubmitAction`, `confirm()`, `PaginatedTable` and switching kits. `build-accessible-controls` now names the two kits.

## 5.40.0 - 2026-10-29

### Changed

- With `web.moduleBoundary: "warn"`, each unique module-boundary violation (importer and target) is printed once per dev session instead of on every re-resolve, followed by a count of the repeats that were suppressed (periodically and when the bundle ends). A busy dev session used to print thousands of identical warnings. `"error"` mode is unchanged.
- In development, `web.loaderTimeout` defaults to 90 seconds instead of 15, because the first page after a start or a reload also pays for compiling the modules its loaders import. Production keeps 15 seconds, and an explicit `web.loaderTimeout` always wins.

### Fixed

- The first page after a `warlock dev` restart could fail with `PageLoaderTimeoutError` (a 504 after about 20 seconds) while the server was still compiling. The loader timeout clock now starts only after a hot reload in progress has finished.

## 5.39.0 - 2026-10-26

### Added

- `onPageError(hook)`, exported from `@warlock.js/web/connector`: registers a server error-report hook at runtime, from a module's `main.ts`. It receives the same `(error, context)` as `web.errors.report`, runs through the same bounded fire-and-forget queue next to it, and returns a function that removes it. Use it instead of importing application code into `src/config/web.ts`. Exports the `PageErrorHook`, `PageErrorInfo` and `PageErrorKind` types.

### Fixed

- A core-level refusal on a page host answered raw JSON in a browser: `/public/../x` (403, dot-segment guard) and a malformed URL (400). A `GET` or `HEAD` request that names `text/html` in `Accept` now renders the site's `forbidden.page.tsx` for 401 and 403, otherwise `error.page.tsx`, then the framework fallback page, with the refused status. In multi-site mode the site is chosen by host as for any page. API clients and other requests keep the JSON answer.
- Connector build options `webConnector({ build: { chunks, precompress } })`. `chunks` is `"split"` (the default: a React vendor chunk, the entry, a lazy chunk per page and shared chunks), `"merged"` (the same lazy page loading with small shared chunks packed together by size, far fewer files) or `"single"` (one JavaScript entry and one stylesheet, dynamic imports inlined; single-site apps only). `precompress: false` skips the `.br` and `.gz` copies of every client asset (default `true`). Final-bytes chunk names, dedupe, the integrity check, preload lists and payload budgets work in every mode. `build.singleBundle` in core does not change them; the desktop and offline app recipe sets both.
- Exports from `@warlock.js/web/vite`: `ClientChunkMode`, `resolveClientChunkMode` and `clientCodeSplitting`; `buildHydrationClient` takes `chunks`.
- A production server built with `singleBundle` carried Vite and the development server inside `app.js`, through the connector's build contribution and its development-server branches. The page scanner and the Babel parser came in the same way, through the development page installer and the `server` barrel the production installer loaded. All of them are left out of the production bundle, and the server never loads Vite.
- A build copied away from its project could not find its client bundle: the page manifest stored `dist/client` relative to the working directory. When a `client` folder sits next to the running bundle it is used, so `node app.js` works from any working directory in a copy of `dist/`.

## 5.38.0 - 2026-10-25

### Added

- `warlock build` measures `build.budgets.payload` for the sections the build knows: each page's pruned translations and its browser route table, both upper bounds. A page whose measured sections exceed its limit fails the build with `mode: "error"` and prints a warning with `mode: "warn"`; the message gives the per-section breakdown and says which sections (page, layout, app and session data, other) are only measured at runtime. The runtime check is unchanged and still never fails a request.
- Client build integrity: every build writes `client/.vite/warlock-integrity.json` (a digest per file in `client/assets`). The next `warlock build` reads the previous record before it starts and fails, naming each file, when a file name now maps to different bytes. The new web build option `previousBuild` points the comparison at another build's record or output directory (for example the deployed release). New exports from `@warlock.js/web/vite`: `ChunkIntegrityError`, `CHUNK_INTEGRITY_FILE`, `readChunkIntegrity` and the `ChunkIntegrityRecord` and `ChunkIntegrityConflict` types; `buildHydrationClient` takes `previousIntegrity`.
- Two request tracing phases through core's `TracingHooks.onPhase`: `translations` (`route`, `locale`, `mode`) around binding the page's translation snapshot, and `named-api-routes` (`route`) around resolving the document's route table.

### Changed

- `*.client.ts(x)` is now an enforced client-only boundary. Pages, layouts and components may import it, and it renders on the server unless the component is wrapped in `<ClientOnly>`; server-only code (loaders in setup files, controllers, services, repositories, models, routes, connectors and `*.server.ts` files) may not import it. In development SSR such an import is an error naming the import chain instead of a warning. `warlock check` reports the same import as `WL9022`.
- The `console.error` fallback for a page failure, used when no log channel is configured, ignores passive channels (for example the collector behind Core's request log), so the failure still reaches the terminal.

### Fixed

- `apiHref()` and `useSubmitForm({ route })` called while a page renders on the server found no route table when the page code and the renderer were separate copies of the framework module (the development SSR graph, with an application alias for `@warlock.js/web`). The renderer now publishes the document's table where every copy reads it.
- In development, the document's browser route table was empty when the renderer ran through Vite SSR as a separate copy of `@warlock.js/core` (an HTTP test server or dev server with an application alias), so `apiHref()` found no route. The page handlers now carry the real router registry to the renderer, which reads the table from it.
- A multi-site app in development answered every site hostname with Vite's "Blocked request. This host is not allowed" (403). The dev server now allows the hostnames listed in `web.sites`, and any host when a site is `dynamic`.
- Production client chunks are named after their final bytes. The bundler hashed a chunk before the import specifiers inside it were rewritten, so two builds that differed only in the name of an imported chunk emitted the same file name for different bytes, and two byte-identical chunks could keep different names. After the bundle is written, chunks are renamed in dependency order from the hash of their final code (chunks that import each other are named together), byte-identical non-entry chunks are merged into one file (the budget report keeps the modules of every merged chunk), and the client manifest, the module preload lists, the budget report and the precompressed `.br` and `.gz` files all use the final names.
- Production pages no longer walk the whole named route registry on every request. A page's browser route table is resolved once per site and viewer kind and reused; development still resolves it per request, because its registry and files change. A `web.namedApiRoutes` filter function is therefore called once per route, site and viewer kind in production.
- A render that built its hydration payload more than once (the document context, the final payload, a data request) pruned the global translation registry each time; it is now pruned once per request.
- `forbidden.page.tsx` (with an optional `forbidden.setup.ts`): the application's page for a refused request. A 401 or 403 on a page route renders it with that status. It declares no `config.route`, a second copy fails the build (one per site in multi-site mode, at `$sites/<name>/forbidden.page.tsx`), and it receives the same `{ error, status }` props as `error.page.tsx`, plus `debug` outside production. A request renders the site's (or the app's) forbidden page, then its `error.page.tsx` with the 401/403 status, then the framework default. The page manifest gains `forbiddenPage` (and a `forbiddenPage` entry per site), the client registry projects it as `ForbiddenPage`, and hydration picks it by the same rule, so the browser hydrates the page the server rendered. Discovery exports `DiscoveredForbiddenPage`, `isForbiddenPageFile` and `DuplicateForbiddenPageError`.
- The framework's own fallback page now shows the request id and a "Back to home" link, and a 401/403 gets its own plain, accessible "You don't have access to this page." message. Outside production the development details panel still follows it.
- `requireUser({ userType })` and `requireUser({ when })` answered a failed check with a raw JSON body (`{"error":"Forbidden"}`) on a page route. The middleware form now throws `ForbiddenError` (and `UnAuthorizedError` for a guest with no sign-in page or a bearer client), so a page route renders the forbidden page instead. A guest with `auth.pageAuth.loginPath` is still redirected to sign in. To refuse a page request from your own middleware, throw a Core `ForbiddenError`; `response.forbidden()` still writes its own JSON reply.
- In development, hydrating an error page failed with a malformed-payload error because the payload check rejected the `debug` details the server sends outside production. The check now accepts `debug`.
- A route-translations lookup for a failure rendered by the error or forbidden page now covers both pages' keys.
- `WebConnector.shutdown()` closes the Vite dev server, its HMR websocket and its file watchers whenever Vite was created, not only after `start()` completed. A boot that failed after creating Vite, or a shutdown between `boot()` and `start()`, used to leave Vite running and keep a test or dev process from exiting. A failure to close one part no longer skips the others, and the first failure is reported afterwards.
- The client build enforces a module boundary: browser code may import from `app/<module>/...` only browser-safe files, which are `*.client.ts(x)`, schema files (`*.schema.ts` or a `schema/` folder), type files (`*.types.ts`, `*.d.ts` or a `types/` folder), the module's `web/` folder and non-code files. Any other file (a controller, service, repository, model, route file or plain helper) fails the build with the import chain. A type-only import is erased and always allowed. `web.moduleBoundary` sets `"warn"` (default: report and continue, so an existing app upgrades without a broken build), `"error"` (fail the build) or `"off"`, in development and in `warlock build`.
- Development SSR warns once per `*.client.*` module that reads `window`, `document`, `navigator`, `localStorage` or another browser global while it is being imported (outside a function or a `typeof` guard), naming the file and line.

### Upgrading

- `web.moduleBoundary` defaults to `"warn"`: browser imports of server-only module files are reported and the build continues. Set `web.moduleBoundary: "error"` once your client code only imports browser-safe module files; the default becomes `error` in a later release.

## 5.37.1 - 2026-10-24

### Fixed

- The development server no longer prints `server.hmr.protocol/host/port/path/clientPort/timeout/server is deprecated` on every boot. The HMR websocket is attached to the app's HTTP server through Vite 8's `server.ws.server` instead of the deprecated `server.hmr.server`; hot reload behaves as before.
- The client-bundle security check (Gate A) no longer warns `could not judge this import` for the app's own `index.html` entry, in either the client or the SSR build. HTML entries and Vite's virtual HTML proxy modules are treated as entries, not imports; a genuinely unresolvable import still warns.
- A page that answered 500 left only the `Completed Request: … 500` line in the log. Every `5xx` page response now writes one error-level logger record (`module: "web"`, `action: "page.<phase>"`) with the error message, the stack, the matched page file, the route pattern, the site key, the request id and the phase: `translations`, `module-load`, `middleware`, `session`, `loader`, `metadata`, `render`, `stream`, `defer`, `error-page`, `request-handler`, or `unknown` for a `5xx` nobody reported (for example `response.setStatusCode(500)` without a throw). With no log channel configured the failure still goes to `console.error`. Errors that React swallows into an `ErrorBoundary` or `error.page.tsx`, errors from `onShellError` and `onError` of the stream, and failures while binding route translations or loading the page module are logged too. The same error is logged once however many stages observe it, and a `4xx` outcome (not found, redirect, validation, a thrown `HttpError` below 500) is not logged as an error.
- Multi-site apps: pages no longer answer 500 in development and under the HTTP test server with `input.router.getNamedApiRoutes is not a function`, even with `web.namedApiRoutes: false`. The browser route table now reads Core's real router registry, never the per-site registration router. With `web.namedApiRoutes: false` the page's route names are no longer computed at all, and a failure computing the table is logged through the page error log with the new phase `named-api-routes` instead of a bare 500.
- The development stack is mapped back to source files through the dev server (`ssrFixStacktrace`); in production, run Node with `--enable-source-maps`.

### Added

- Outside production, the error page, an authored `ErrorBoundary` and the framework fallback are followed by a development panel (`data-warlock-dev-error`) showing the message, phase, page file, route, site and stack. `error.page.tsx` receives the same facts as `props.debug` (`PageErrorDetails`, new type export). Production responses stay generic and never carry them.
- `ServerErrorContext` (the context of `web.errors.report`) gains `file`, `site` and `level`; `phase` takes the values above.

## 5.37.0 - 2026-10-24

### Added

- `web.namedApiRoutes` controls the route table each page embeds for `apiHref()` and `useSubmitForm({ route })`. `false` embeds nothing: a named-route call then throws, and in development the error names the option (explicit `path` and `method` still work). An allowlist of route names (with `prefix.*` patterns) or a filter function `(route, { site, guest }) => boolean` narrows the table, and `{ include, privatePrefixes }` combines both. Every form can only remove routes from what the page's client code reaches.
- `web.namedApiRoutes.privatePrefixes` (for example `["/api/admin/", "/api/webhooks/"]`) keeps every route under those path prefixes out of every table, for any viewer and any site. Prefixes match whole path segments.
- Site scoping: in a multi-site app a page never embeds a route declared for other sites. A route declares its sites with the `sites` option (see core); a route that declares none is shared by every site.
- A route with an auth guard in its middleware chain (group middleware included) is left out of the table for a guest viewer. A viewer is a guest only when `web.session` is configured and resolves no user; without `web.session` the viewer is unknown (the app may sign in with tokens in the browser) and guarded routes stay.
- Types `NamedApiRoutesOption`, `NamedApiRoutesConfig`, `NamedApiRoutesInclude`, `NamedApiRoutesFilter`, `NamedApiRouteCandidate` and `NamedApiRouteContext`.

### Changed

- Server seam `resolveNamedApiRoutes(names, options)` takes `{ config, site, guest }`; without options it applies site scoping and guard rules for a guest in single-site mode.
- In development, when React reports a hydration mismatch, the client logs the first mismatching node: the element path, the server text and the client text. Production builds are unchanged.

- The `create-a-page` and `localize-pages` skills and the localization and client/server boundary docs warn that `Intl.DisplayNames`, `localeCompare` sorting and similar `Intl` output can differ between Node and browsers and cause hydration mismatches, and recommend a shared pre-computed table or rendering after hydration.

## 5.36.0 - 2026-10-22

### Added

- Page documents carry only the named API routes their client code can reach. The build finds them from the page's browser code (string literals, template prefixes and the register hooks of setup files) and from `config.apiRoutes`, which page, layout and root setups accept for names the build cannot see (a `prefix.*` pattern covers every name under a prefix).
- `build.budgets.payload` sets the inline payload limit for each rendered document (default `64kb`, with route globs and a `warn` or `error` mode). A runtime measurement of the hydration data and the route table, split by section, reports an over-budget route once per process with its largest keys.
- `warlock check` reports `WL9019` and `WL9020` for browser route references (see core).

### Changed

- `apiHref()` and `useSubmitForm({ route })` resolve names against the current page's route table. Development errors name the route and the declaration that fixes it; production throws a short error with no fallback.
- A client navigation publishes the table of the page it swaps in.
- The document's hydration payload no longer repeats the route table, which its own script already carries.
- The client build, the development server and the Vite plugins run on Vite 8 (Rolldown) and `@vitejs/plugin-react` 6. The vendor split uses `build.rolldownOptions` with a `codeSplitting` group, and the development server configures JSX through `oxc`, so neither prints a Vite deprecation warning.
- The `vite` peer range is `^8.0.0` and the `@vitejs/plugin-react` peer range is `^6.0.0`.

### Security

- Named API routes are no longer published to every visitor. Admin, auth and internal endpoints are embedded only in pages whose browser code reaches them, and never for a route registered with `clientVisible: false`. Server-side authorization still decides each request.

### Upgrading

- **BREAKING** A browser call to a named route is valid only when the page's client code reaches the name. A name built at run time, or read from a module the build cannot follow, throws on that page. Declare it in the page setup's `config.apiRoutes` (for example `["orders.*"]`), or call the endpoint with an explicit `path` and `method`. `warlock check` reports the call sites as `WL9019`.
- Server seam `resolveNamedApiRoutes(names)` takes the names a page may embed; called without them it returns an empty table, where it used to return every route.
- Authorization is not affected: a route in a page's table still answers `401` or `403` from its own guards.

### Fixed

- Development page edits reach the browser without waiting for the sitemap subscription refresh, which still runs in order before the next route update. Under heavy machine load a page edit made right after deleting a layout or setup file could take longer than ten seconds to appear.
- Shared translation groups (default `app` and `common`) are shipped once per locale as a table whose URL carries its content hash, and the document preloads it. Hydration waits for the table, so the first client render has every key the server rendered with. Locale switching loads the other locale's table. Route dictionaries (`locales.json`) emit the table at build time under `assets/translations/`; the global registry (`extend()` / `register()`) computes it from the live registry and serves it at `/__warlock/translations/<locale>.<hash>.json`.
- Production serves a table with `Cache-Control: public, max-age=31536000, immutable`, and each locale's newest table at `/__warlock/translations/<locale>.json` with `no-cache`.
- Global-registry production builds copy the shared groups once, when the web connector boots. That copy and its hash are fixed for the process, so every process of one build publishes the same table under the same name. Keys a page registers later travel inline in its payload.
- A browser whose hashed table answers 404 fetches the unhashed latest table, then retries the hashed one, and only then reports the failure and renders keys. Development serves it with `no-store` and carries every group, so the missing-key detector can read it. A name the server no longer holds (the eight most recent tables per locale are kept) answers 404 with `no-store` and never different bytes under the same name.
- Per-page pruning of every other group, in both modes: a page inlines only the keys its client module graph can look up. Literal keys, static-prefix template keys (which include their subtree), module-level constants, literal choices, and `config.translations` declarations in the page's setup file are resolved statically. Any other key-shaped string literal in the graph (a constant, an object mapping names to keys, a prop, an argument to a helper) that equals a key, a group or a subtree is shipped too, and the head of a template literal counts as a prefix. A key used with a `count` ships all its variants (`items_one`, `items_other`, ...) when the page names the base. A key that cannot be resolved (`trans(key)`, or a translator passed on as a value) makes that page fall back to every non-shared group.
- The web connector's build option `build.translations`: `sharedGroups` (default `["app", "common"]`) and `prune` (default `true`). Development reads the same option, so both halves share the settings.
- The hydration payload's `translationAssets` reference (URL, hash, groups and a development flag). Client navigation merges each payload's pruned keys into the locale's dictionary (or the global registry).
- Development: a translation the page reads but its payload lacks is resolved from the full table, with one warning per key and page that names the `config.translations` declaration to add. A base key whose count variants were delivered is not reported as missing.
- Production: a missing key renders its key and is reported once through `onClientError` with the new `kind: "translations"`. A shared table that cannot be loaded is retried once; the page then renders its keys and the failure is reported the same way.
- `warlock check` reports `WL9104` for a translation key computed at runtime in `src/web`.
- Gate A's refusal of Node builtins in the bundler's `external` option works on Vite 8. Rolldown does not pass `external` to `buildStart`, so the guard reads the option in the `options` hook and normalizes a string, a RegExp, an array or a function; without this a build with `fs` externalized would have shipped it unrefused.
- Client budget attribution (`clientBudgetModules`) reads Rolldown's `renderedLength`, and a spec runs it on a real build.
- An app that still has Vite 7 installed gets a clear error before the client build or the development server starts, naming the found version and the upgrade command. Before, `warlock build` failed with `Could not resolve entry module` because Vite 7 ignores `build.rolldownOptions`. A Vite version that cannot be parsed is not blocked.

### Changed

- **BREAKING** A page's hydration payload no longer carries every translation group, in either translation mode. It carries the keys the page's client code can reach, and the shared groups arrive in a separate, cached table. Apps that read the hydration payload directly, that read keys their client code builds at run time without declaring them, or that rely on every key being present in the browser's registry, must update. Declare the keys with `config.translations`, or set `build.translations.prune` to `false` in the web connector options to restore the previous payload while migrating. See the upgrade note below.

### Upgrading

- Re-run `warlock build`. Route-dictionary apps get `assets/translations/*.json` next to the bundle, and each page's usage is recorded in the production page barrel. Global-registry apps need no build output: the server serves their tables at runtime.
- Run `warlock check`. A `WL9104` warning marks a page that renders a key computed at runtime. Declare the keys it renders with `config.translations` in the page's setup file, for example `export const config = { translations: ["statuses.*"] }`.
- In development, a warning names any key the page reads but its payload lacks. Add the declaration it suggests.
- If a production page shows keys where translations used to appear, check the `kind: "translations"` reports from `onClientError`: the key is missing from the page's payload. Declare it, or set `prune: false` while you do. In global mode, a direct call to `trans()` from `@mongez/localization` is not checked; declare the keys it reads too.
- Global-registry apps: the shared table is fixed at boot. A rolling deploy can briefly serve a page built by the old release; its hashed table is missing from the new process, so the browser loads the new release's latest table. Keep shared groups stable across a release, or deploy the processes together.
- The option now sits under the build settings: `web({ build: { translations: { ... } } })`. Development honours it too.
- **BREAKING** Vite 7 is no longer supported. Install `vite@^8.0.0` and `@vitejs/plugin-react@^6.0.0` (plugin-react 6 requires Vite 8) together, or run `warlock upgrade --from 5.35 --to 5.36.0` (codemod `vite-8-vitest-5`), which raises both in `package.json`. Vite 8 needs Node.js 20.19 or 22.12 and newer.
- Vite 8 does not lower native decorators in modules it transforms (the `esbuild` option is now `oxc`). Modules under `src/app` still load through Core; add `lowerStage3Decorators()` from `@warlock.js/core/vite` for a decorated module under `src/web`.

## 5.35.0 - 2026-10-21

### Added

- Add the `build-rtl-and-mixed-direction-ui` and `preserve-feedback-and-motion` agent skill topics, covering RTL layouts and mixed-direction content, and accessible feedback, failure handling and motion patterns.
- Client manifest traversal for first-visit and deferred asset sizes, including hydration, page layouts, setup registrations and error boundaries; Rollup module attribution identifies the largest contributors.
- Watched development regression coverage for shared-store connectivity and a characterization of layout form identifier hydration parity.
- `build-accessible-controls` skill and design-system documentation cover shared Mongez controls, keyboard and focus behavior, stable ids, RTL, visual checked states, empty/reset semantics, and calendar dates versus instants.

### Changed

- Correct the `ClientOnly` opening example to defer browser reads through a function child, and update the navigation and page-guard skill examples to match the real API.

### Fixed

- Production builds no longer fail the client budget report when a setup file has no browser `register` hook; its empty projection adds no bytes.
- Carry resolved document slots through the shared hydration payload so navigation data and document-embedded payloads stay identical.

- Include generated guarded-route output in the page protection skill so its session and useUser examples compile independently.
- **BREAKING** Hydrate the same full-document root ancestry as SSR, preserving React `useId()` and generated form IDs beneath layouts. Root components now execute in the browser; move server-only work to root setup loaders. Client navigation continues to replace the layout/page subtree inside `#vessel`.

- Install fetched sessions on refresh, locale changes, and central page swaps, including guest sessions; superseded responses cannot publish identity.
- Preserve the shared request-store resolver and request-keyed scopes across server module re-evaluation during development.

## 5.34.3 - 2026-10-20

### Changed

- Condensed the package agent skill description to at most 450 characters, with API names and package routing guidance.

## 5.34.2 - 2026-10-19

### Fixed

- Keep the package skill description within the recommended size and include its orientation in generated LLM projections.

## 5.34.1 - 2026-10-19

### Fixed

- List all five allowed setup exports (`config`, `loader`, `register`, `action`, `actions`) in composition errors.
- Correct Web documentation and skills to keep page, layout, root, and error logic in setup files, with metadata in `config.metadata`; add a complete page setup guide.

## 5.34.0 - 2026-10-19

### Added

- Refresh lifecycle events carry a `reason` distinguishing explicit refreshes from live-data, polling/reconnect and focus revalidation. Export `RefreshReason` and `RefreshOptions`; allow app-owned background `refresh({ reason })` calls.

### Fixed

- Seal and publish each successful page/shell swap's shared snapshot at the central swap boundary, updating retained `useShared()` consumers.

## 5.33.0 - 2026-10-19

### Fixed

- Keep live-refresh cleanup free of control-flow overrides, exercise relative navigation URLs in the live-refresh regression, and demonstrate binding an application-owned socket without an undeclared client import.

### Changed

- Use root Oxlint/Oxfmt binaries and configuration for package lint/fix and format scripts. Legacy ESLint/Prettier dependencies and configs remain until the 5.34.0 removal.

### Added

- Page-owned `config.live: { tags, pollInterval }` re-runs matching loader pipelines after `invalidatePageCache` broadcasts through core's Socket.IO adapter. `configureLivePageData({ socket })` reuses an app-owned client and falls back to polling without a connected socket.
- Live updates wait for navigation and unsent `<Form>` input, discard in-flight responses when editing begins, and bypass page caches. Document shared-cache/socket-adapter requirements for multiple processes and publishing workers.

## 5.32.0 - 2026-10-18

### Security

- Upgrade esbuild to ^0.28.2, past the Windows development-server advisory [GHSA-g7r4-m6w7-qqqr](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr) (patched in 0.28.1).

### Changed

- Pin the package development compiler to TypeScript 7.0.2 and use explicit Node types and source roots with supported module resolution.

### Added

- Declare self-hosted fonts once with typed `web.fonts`: generated font-face CSS and variables, critical preloads in buffered and streamed heads, page/layout/root preload opt-outs, and metric-matched local fallbacks. Dependency-free sfnt/WOFF/WOFF2 metrics use Capsize's recorded system metrics and weighted Latin advances to reduce layout shifts when a condensed display font swaps into a hero heading.
- Declared font files and their stylesheet are hashed Vite assets with the existing one-year immutable production cache. Development caches metrics and warns about TTF/OTF files and critical faces missing preload or fallback.

## 5.31.0 - 2026-10-18

### Security

- The global HTTP rate limiter that 5.31 enforces covers page routes and API routes; the production client bundle (`/assets/*`) and the public files copied by `warlock build` are static files and exempt by default, so one page load's script, stylesheet, font and image requests do not spend the visitor's quota. `http.rateLimit.staticFiles: true` counts them again. In development, Vite answers module and asset requests before any route runs, so they never count.

### Fixed

- Sitemap routes compare `If-Match` strongly and answer 412 when it does not name the exact strong ETag; `If-None-Match` keeps weak comparison and both use core's RFC 9110 precondition evaluation. The `W/` weakness prefix is matched case-sensitively, as the RFC defines it.
- Pages render on Bun and Deno. Both runtimes resolve a bare `react-dom/server` import through their own export conditions to a React build without `renderToPipeableStream`, so every page request on a built app failed with "renderToPipeableStream is not a function" (HTTP 500). The page renderer now loads React's Node server build, `react-dom/server.node`, when the selected build cannot stream. Node keeps the module it selected before.
- The server-page-cache test fixture explicitly disables unrelated HTTP throttling and restores its previous configuration on teardown, so repeated cache requests exercise cache behavior after production rate-limit enforcement was corrected.
- Published page skills include complete support modules, schemas and generated-type prerequisites; their HTTP examples and Vitest discovery match current APIs. The skill compile gate verifies them without a failure allowance.
- The root middleware example declares its own request-local type rather than depending on another skill's augmentation.
- Guarded `useUser(name)` retains the last committed signed-in user when a concurrent transition suspends and is abandoned. Navigation callbacks also read the committed page, and boundary reset counters commit with their page swap. A regression verifies that an abandoned transition preserves the visible error fallback and does not report its error again before the next committed swap.
- Locale context reuse after development edits is covered by a real Vite dev-server/HMR regression: a retained provider continues to serve refreshed locale and translation hooks after repeated filesystem edits. An unshared-context control reproduces the missing-provider HTTP failure.
- `<Form>`'s `onSettled` documentation says that a form unmounting drops only independent submissions (the form's `independent` prop or a `data-independent` submit button); other in-flight submissions are not aborted by an unmount. Regression tests cover `onSettled` running once when `onSuccess` throws and a `data-independent` button's submission being aborted on unmount.

### Added

- Skills include complete examples for viewport metadata, typed Link wrappers, runtime route-name checks and independent form submissions with query parameters. Settled-outcome guidance handles action errors and dropped submissions separately from completed requests.
- Development checks compile the optional Web Vitals example against its actual types; Web Vitals remains an app-installed optional dependency.
- `<Form onSettled={outcome => …}>` observes every enhanced submission outcome, including network failures and dropped submissions, after the existing success/error callbacks. Native browser submissions do not invoke it.
- A submit button marked `data-independent` opts that submission into independent mode, so a Cancel button can run beside Start within the same form.

## 5.30.0 - 2026-10-16

### Upgrading

- `<Head />` now emits a viewport `<meta>`. If `root.tsx` hard-codes `<meta name="viewport" …>`, remove it (or move its value to `metadata.viewport`) to avoid two tags.

### Added

- `<Form query={{ … }}>` sets the query string of the URL the form posts to (the current page, or `to`'s page), without touching the body or the named `action`.
- `<Form independent>` submits alongside a pending submission instead of sharing it: a Cancel next to a long-running Start. Neither aborts the other; a double submit of the same form with the same fields still shares one request, another form posting the same action (a Cancel per row) never does, and unmounting a form cancels only its own submission. Its result, redirect included, is dropped once the user has moved to another page.
- `LinkPropsWithout<K>` and `DistributiveOmit<T, K>`: omit props from `LinkProps` without collapsing its destination union, so a wrapper keeps the required-params check.
- `isRouteName(name)` narrows a data-driven string to a route name after checking the published route table, so it reaches `<Link to>` or `href()` without a cast.
- `metadata.viewport` (`string | false`). `<Head />` now emits `<meta name="viewport" content="width=device-width, initial-scale=1">` by default, so a new app lays out at device width on phones; a `meta` entry named `viewport` is still honoured. Like the charset it is document-level: client navigation never rewrites it, nor a viewport tag `root.tsx` writes itself.
- `webConnector({ build: { testOnly } })`: app-root-relative folders or files the production build's page-graph scan skips.

### Changed

- A page action that redirects now ends its submission once the redirected page is on screen: `useIsSubmitting()` stays `true` and `onSuccess` waits until the destination's fresh loader data has committed, so a revision-guarded form cannot resubmit stale data.
- `useIsSubmitting()` is `true` while any submission is in flight, including independent ones.
- A production start no longer loads Vite, Rollup or `@babel/parser`: the web connector imports its Vite dev-server config, page-registry plugin, dev route installer, dev 404 reporter and the sitemap's page-walk fallback only on the development path, so its static graph shrinks from 185 to 67 modules.

### Security

- A redirect target is followed or emitted only when it is relative or `http:`/`https:`. `response.redirect()` in a loader or action throws for `javascript:`, `data:` and other schemes (and for control characters), so `redirect(request.input("next"))` can no longer send script to the browser; the client refuses such an `x-warlock-redirect` header and never hands one to `window.location.assign()`.
- `<Form>` enhances only same-origin `http(s)` targets. A submit button whose `formaction` names another origin is posted natively instead of being fetched, so the page never trusts another origin's redirect header or page payload.

### Fixed

- `<Form>` honours the submit button's `formAction` and its `name`/`value`. The enhanced path posted to the form's URL; with no navigation runtime the fallback called `form.submit()`, which dropped both. Without a runtime the browser now submits natively, and a late fallback re-submits through the same button.
- A page request the client abandoned before its loaders finished no longer renders: it stops with `ClientDisconnectedError` before anything is committed, and the page handler neither reports it nor writes a response. It used to render layouts without their loader data and log a 500. A loader timeout on a connected request still renders its 504.
- A 4xx error page (a thrown `ForbiddenError`/`BadRequestError`, a failed page validation) now hydrates. The client payload gate accepted only 500–599 and only `name`/`message`/`stack`, so it refused the 4xx status, the validation `errors` and the production `errorCode` the server sends, and logged "hydration payload … could not be read".
- The production build's `import.meta.url` / static-asset scan skips `*.spec.*` and `*.test.*` files and `__tests__` / `__mocks__` folders; a test helper under `src/web` no longer fails `warlock build`.
- Web's React contexts (locale, document, session) live in one `Symbol.for` registry on `globalThis`, so a second evaluation of their module under `warlock dev` reuses them instead of making `useLocale()` throw "called outside Warlock's LocaleProvider" until restart.
- A request abandoned between the layout and page loaders no longer renders the page with `data` undefined; covered by the abandoned-request fix above, with a regression test for this case.
- An abandoned page request still reports a genuine failure (a loader or session-resolver bug) that happened before the disconnect; only failures the abort itself caused stay silent.
- An independent submission no longer draws the page the user left over the page a navigation already in flight committed, and a page swap no longer leaves another operation's pending commit unresolved, which could keep `useIsNavigating()` true and hang a redirect's wait.
- The build's test-folder skip reads folder names below the web root, so an app located under a `__tests__` folder is still scanned.

## 5.29.0 - 2026-10-01

### Fixed

- `warlock dev` uses its own Vite cache (`node_modules/.vite/warlock-dev`), so a vitest run that re-optimizes dependencies no longer wipes the dev server's cache and 500s every SSR page until a restart.
- The original error is no longer hidden behind a follow-on one. When a client navigation cannot build the page tree (e.g. a server-only barrel imported from browser code), the original error is kept across the forced reload and logged first as the ROOT CAUSE; later errors in that document, such as "useLocale() was called outside Warlock's LocaleProvider", are marked as probable consequences. On the server, a page module that fails to load logs its original error at install time, and an error page that itself fails is reported as a consequence naming the root cause. `onClientError` receives the new `"navigation"` kind.
- `useTrans()` returns a typed translator: it returns `string`, not `any`, and keys are still checked against `TranslationKeyRegistry`. `Translate` is one plain signature, so a lambda passed where a `Translate` is expected (`label((key) => t(key))`) keeps its parameter type. New type exports: `TranslateFor`, `TranslationConverter`, `InlineTranslation`.
- Multi-site apps in `warlock dev`: a site's `root.tsx` and its `locales.json` are keyed by the same site folder (as in production), so the root `LocaleProvider` gets the site dictionary instead of `{}`, including when the client rebuilds after an SSR failure.
- `locales.json` files under `$`-prefixed folders (`src/web/$sites/<site>/...`, guard folders) no longer fail `warlock generate.typings`, dev or build with "segments must match …" (5.27 regression). The folder-derived namespace is computed only when the file declares no `$group`, and skips `$` folders and the site name after `$sites`.

- `warlock dev`: an `src/app` module imported by a page, layout or root is the same instance the API side uses (one module graph), so module state such as an `AsyncLocalStorage` set in middleware, caches and registries is shared between controllers and page loaders. Pages reach those modules through a trampoline to the native module core already loaded. Modules that (transitively) import `@warlock.js/web`, live in `src/web`, are client-bound, or need Vite (`import.meta.env`/`glob`/`hot`, CSS or asset imports) keep loading through Vite as before. Dev only; production builds are unchanged.

## 5.28.0 - 2026-10-01

### Fixed

- Multi-site apps: the per-site sitemap is served as `application/xml`; it was `text/plain` (the handler set the XML header, then `response.text()` overwrote it).

### Documentation

- Skills: new `set-page-metadata` (every metadata field, merge order, per-locale values), `render-images` (`<Image>`) and `test-a-page` (testing loaders, actions and rendering, proven against a real spec) topics.
- Skills: cookies from loaders and actions (`cookie`, `clearCookie`, `headers`), a `404.page.tsx` example, active-link styling, the `web.localeRouting.strategy` key with an en/ar example, Tailwind/PostCSS setup, a "breaks after hydration" checklist with `onClientError`, and the `useTrans()` hydration section in `write-the-root`.
- Skills: `create-a-page` no longer claims there is no client-only component (`ClientOnly` / `useIsClient` exist); the `satisfies PageLoader` guidance is consistent; cross-references name topics instead of file paths, so they still resolve after the skills are copied into an app.
- `llms.txt` lists every topic with its description (frontmatter in CRLF files was not parsed).

## 5.27.0 - 2026-10-01

### Added

- Typed API responses. Each generated `ApiRouteRegistry` entry now carries `response: { 200: ...; 400: ... }` when the route's handler declares `responseSchema` (the generator accepts an optional `response` on the route snapshot and emits it verbatim). New public types `ApiResponse<Name, Status = 200>` (the declared body, or `unknown` when the route or status is undeclared, never `any`), `ApiResponses<Name>` (the whole status map) and `ApiSuccessResponse<Name>` (the union of declared 2xx bodies). `useSubmitForm({ route: "auth.login" })` now types `data`, `response` and `onSuccess` from the route's declared 2xx body; path targets and explicit `useSubmitForm<Schema, Data>` calls are unchanged, and apps with no `responseSchema` generate a byte-identical file.

- Page, layout, app and metadata `data` is now typed as what actually reaches the page: `Serialized<LoaderReturn, "devalue">` from `@warlock.js/core`, not the loader's raw return. A cascade model registered in `ModelResourceRegistry` reads as its resource output, `Date`/`Map`/`Set`/`RegExp`/`URL` stay native, function keys are dropped, and a class instance without `toJSON` reads as `never` (devalue would throw at render). Deferred `defer()` keys stay promises whose settled value is serialized. Plain JSON-ish data is unchanged; the loader's own declared return type is untouched.

- Guarded pages are typed as signed-in. The generator now reads whether a page is guarded by `requireUser()` (imported from `"@warlock.js/web/session"`, aliased imports included) as a direct element of a literal `config.middleware` array on the page, any layout on its chain, or the root, and emits `guard: "user"` on that `PageRouteRegistry` entry (nothing is emitted for an unguarded page, so existing generated files are byte-identical; spreads, identifiers, conditionals, wrapper calls, `requireGuest()` and `config.action.middleware` do not count, and the not-found page is never guarded). A new `GuardedPageRouteName` type lists those names. For a guarded page, `PageLoaderContext<Validation, typeof route>` (and `PageLoader`) now type `session` as non-optional `{ user, model }` with neither field null and `request.locals.user` as non-null; the route name is read from `typeof route` or passed as a third type argument (`PageLoaderContext<undefined, undefined, "account.show">`). Unguarded pages, layout and app loaders, and page actions are unchanged. The dev route-type writer now keeps `guard` and `actions` instead of dropping them on a rewrite.

- `useUser("account.show")`: pass a guarded page's route name to get a non-null `SessionUser` (any other name fails to compile). The name also opts the component in to keeping the last signed-in user while it stays mounted, so a sign-out that flips the store to a guest a frame before navigation completes no longer hands `null` to a component that reads `user.name`. Plain `useUser()` is unchanged and still returns `null` for a guest.

### Fixed

- Page data: a promise nested in a loader's data (not a `defer()` key) is awaited and its settled value is now serialized too, so a model or resource resolved from a promise reaches the page as its `toJSON()` output instead of making devalue throw.

## 5.26.0 - 2026-09-30

### Added

- `href(name, { params, query })` now supports an object form alongside its positional arguments; `navigateTo({ name, params, query })` and new `apiHref(name, { params, query })` keep generated page/API route names and required path params type-safe while using the shared query-string grammar. Object form is reserved for objects containing only object-shaped `params`/`query` options, so route params literally named `params` or `query` remain positional.

### Changed

- **Behaviour change:** in a browser with no client runtime connected (before hydration), `navigateTo()` now starts a real browser navigation (`location.assign`, or `location.replace` with `replace: true`) and returns `true`. It used to return `false` and do nothing, so apps wrote that fallback by hand. On the server it still returns `false`.

### Fixed

- Page and layout loaders can now return resources and other class instances with `toJSON()`; their JSON representation is used safely in hydration and deferred page-data payloads.
- Initial client hydration now seeds `useUser()` from the session payload before React's first render, preventing signed-in server markup from mismatching the client.
- Production `/assets/*` responses set `Vary: Accept-Encoding` through the Fastify reply. With `@fastify/static` 10, the old callback threw on every asset request, so production pages loaded without their scripts and styles.

## 5.25.0 - 2026-09-28

### Added

- Page tracing now reports middleware, page-cache, and deferred-settlement phases.
- Deploy in parts: a process started without the `web` role (`warlock start --role=api|worker`) installs no pages, public files or site dispatch, and `--sites=a,b` installs only those sites (plus shared pages). Other hosts get the normal unknown-host response. An unknown site key, or `--sites` on an app without `web.sites`, fails at boot.
- New page metadata field `alternates` (`Record<string, string>`, keyed by locale code plus optional `x-default`) lets a page declare its own per-locale hreflang targets — for per-locale content slugs that the framework's path-swapped generated alternates can't describe — and replaces the generated set entirely, in both SSR and client navigation, when set.
- Page loaders, layout loaders, metadata callbacks and page actions receive `route: { name, path, params }` — the matched page's route. Under `sites`, `request.route` is core's `/*` catch-all; `ctx.route` is the page (`PageRoute` is exported).

### Fixed

- `warlock dev` now lets `webConnector({ ssrFetchTimeoutMs })` configure Vite SSR module fetching; `WARLOCK_SSR_FETCH_TIMEOUT_MS` takes precedence. Invalid values warn and retain the 60000ms default, while timeout errors name the module and point to CPU overload and the environment override.
- Metadata callbacks now correctly retain child metadata with `child.metadata`; diagnostic errors also identify the common mistaken `...child` spread and show the correct form.
- The "runtime exports must use one of ..." page-discovery error now names the offending export and the source file, and its allowlist is built from the same list the check enforces, so it can no longer omit `action`/`actions` or drift from what's actually accepted.
- `warlock dev` keeps serving Vite assets (`theme.css`, `app.css?direct`, the client entry) after an HTTP-only restart: the web connector re-attaches its Vite middleware to the rebuilt HTTP instance instead of leaving pages unstyled and unhydrated.
- `createWebBuildContribution()` gains a `typings` hook that writes `web-routes.d.ts` with the same writer and inputs as `generate`, so `warlock generate.typings` produces the route types before any build.
- Multi-site production pages now retain their site-local translation snapshots.
- Multi-site not-found documents now emit the site-qualified page name registered by client hydration.
- Page-scoped request translations now fall back to global translations in the active locale when a page bag lacks the key.
- Production hydration-client builds now resolve PostCSS configuration from the application root, matching development.
- Page discovery now fails when a `*.setup.ts` file has no paired UI module, preventing middleware and metadata from being silently ignored.
- `warlock dev` now reports the same setup-file projection errors as `warlock build` (e.g. an unread top-level call like `const guard = requireUser(opts)` in a `*.setup.ts`), on first load and on every edit, instead of only failing at build time.

## 5.24.0 - 2026-09-27

### Added

- Named page, layout, and root `ErrorBoundary` components now receive the resolved HTTP `status` alongside `error`.

### Changed

- `PageLoaderContext`'s type parameters default to `undefined`, so a loader with no validation or route can be typed `({ request }: PageLoaderContext)`.

### Fixed

- Added the missing `web.forms.redactValues` configuration type for redacting submitted values echoed in failed page-action state.

## 5.23.2 - 2026-09-26

### Fixed

- Multi-site locale routing is per site. `<Link to>`, `localizedPath()`, hreflang alternates and the routing handed to the browser now follow the rendering request's own site (its `localeRouting`, over `web.localeRouting`). Before, a multi-site app never published locale routing, so none of them added a locale prefix, in dev or production.
- Multi-site pages build canonical, `og:url` and hreflang URLs from the request's site origin instead of the app's single public URL.
- `warlock build` no longer fails with "app.localeCodes declares no locale codes" when a site sets its own `localeRouting`.
- A page's declared `route.name` wins in the generated route types when its loader lives in a companion `.setup.ts` and `config` stays in the page file (for example, typed `satisfies PageConfig<typeof loader>`). Discovery now reads `config` from whichever of the two files declares it, and rejects it in both, as the runtime already did.

## 5.23.1 - 2026-09-26

### Changed

- **BREAKING:** sites live only in `src/web/$sites/<name>/` (the folder name is the site key); `web.sites.<name>.pages` is removed and reported at boot.

### Fixed

- Multi-site dev: each site's client entry now loads only its own pages. Before, `warlock dev` failed to transform the hydration entry with "Two pages resolve to the same route path", so pages never hydrated.
- Multi-site dev: adding or removing a page no longer fails with `Route name "warlock.site-dispatch.get" is already taken`.
- `$sites/<key>` never reaches a page's URL or route name in any installer, including production.

### Upgrading

Move each `src/web/(group)` site folder to `src/web/$sites/<key>` and delete `pages` from `web.sites`.

## 5.23.0 - 2026-09-25

### Security

- With `app.url` set, a request whose `Host` differs now bypasses the page cache (no lookup, no store) instead of being keyed as the configured host, closing cache poisoning via forged `Host`.

### Added

- Multi-site support (`web.sites`, `resolveHost`).
- `PageActionContext<typeof schema>` accepts a bare Seal schema, typing `request.validated()` as its output; works with a plain `config: PageConfig` annotation. The `typeof config.action` form is unchanged.

### Changed

- Build logs show app-relative output paths.
- A page action's `response.cookie()` and `response.clearCookie()` now take the same arguments as core's `Response`, so auth's cookie helpers (which take `Response`; `CookieWriter` is removed) accept it.

### Fixed

- A page file can declare its action schema at the top (`const schema = v.object(...)`, read by `config.action.validation` or `config.actions.<name>.validation`) — the documented pattern. Dev and build no longer refuse it as an ambiguous statement.
- Multi-site in dev: tenant data from `resolveHost({ shared })` now reaches `useShared()`, and `siteUrl()` / cross-site `href()` see the current site. The connector and the page pipeline run in two module copies in dev (Node and Vite SSR); both hand-offs now use global slots, as production already effectively did.
- `siteUrl()` and the `CurrentSite` type are exported from `@warlock.js/web`, as the multi-site guide documents.
- `warlock build` with `web.sites` no longer fails when `src/config/web.ts` imports app code through a tsconfig alias (a `resolveHost` from `app/...`): the build bundles `web.ts` with esbuild before reading `sites`.
- A `<Link>` or `navigateTo()` to another site's route (an absolute URL on another origin) now loads that site instead of silently doing nothing; the locale prefix is no longer applied to absolute URLs.
- A multi-site production build now boots: each site's hashed `hydration-<site>` entry is read from the Vite manifest at boot and served to that site's pages (it previously demanded a single `hydration` entry and refused to start).
- Multi-site production installs each site's pages under its own root (the dispatcher was dropped on the way to the production installer), and boot no longer tries to publish one global sitemap that needs `app.publicUrl`: each site's sitemap is built for its own origin.

## 5.22.1 - 2026-09-25

### Fixed

- Page session resolution reads Core's shared config instance, so authenticated loaders, actions, and `useUser()` receive the signed-in user in installed apps.

## 5.22.0 - 2026-09-25

### Fixed

- `PageConfig` accepts `action` and `actions` (new `PageActionConfig` type), so `config = { action: { validation } } satisfies PageConfig` type-checks.
- `PageActionContext<typeof config.action>` types `request.validated()` from the action's Seal validator.
- An action's `response.clearCookie()` exists and sends the deleting `Set-Cookie`, so `authService.clearSessionCookies(response)` no longer throws in a page action.
- Page action names flow into the generated route manifest; app and layout loaders type resolved sessions; late session renewal raises `SessionResolvedTooLateError`.
- Page actions can return `response.serviceUnavailable()` for upstream failures such as mail delivery.

## 5.21.0 - 2026-09-25

### Added

- Page actions: a page can export `action` / `actions` (`PageActionNames`). `<Form>` works without JavaScript, shows field errors, redirects and revalidates the page. Client helpers: `useActionData()`, `FieldError`, `useIsSubmitting()`, `useSubmitAction()`. `ActionResponse` types the server result. `web.forms.redactValues` controls which submitted values are redacted from echoed state.
- Sessions in pages: `web.session` resolver, `useUser()` on the client, `requireUser()` / `requireGuest()` in page middleware and loaders (server-only subpath `@warlock.js/web/session`), `safeRedirectTarget()` and `PageRedirectSignal`.
- CSS Modules (`*.module.css`) render on the server with class names matching the client.

### Changed

- **BREAKING:** the page cache keeps path case, does not cache the HTML variant under a CSP, and runs app/layout/page middleware before serving a cache hit.
- **BREAKING:** two filesystem pages that differ only by route-param name (`blog/[id]` vs `blog/[slug]`) throw `DuplicatePageRoutePathError`. Rename one.
- The locale cookie now has a 1-year `Max-Age`. `Link` never intercepts `download`, `target` other than `_self`, or modified clicks.
- A `*` wildcard param is encoded per path segment (`/` is no longer `%2F`); the image loader appends `&variant=` to an existing query and keeps `#fragment` last.
- `useShared()` uses `useSyncExternalStore`, so memoized consumers update after `hydrateShared()`.

### Fixed

- Build gates: Gate C, the unread `PUBLIC_` env check and `*.setup.ts` handling are more accurate.

### Fixed

- Normalize conditional-request header values before sitemap validator comparisons.
- Register explicit HEAD handlers for sitemap documents and immutable shard URLs.

## 5.20.0 - 2026-09-24

### Added

- Development and production publish generated page and named-API route
  declarations to `.warlock/typings/web-routes.d.ts`. `href`, `Link`, client
  navigation, and `useSubmitForm` use those declarations when present while
  retaining runtime validation before they have been generated.
- Public `PageLoaderContext`, `LayoutLoaderContext`, `AppLoaderContext`, and
  `WebConfigurations` type exports.
- Managed sitemaps: durable generation manifests, optional shared storage,
  model-driven invalidation after a Cascade transaction commits, conditional
  HTTP responses, and immutable generation shard URLs. Requests serve the
  last published generation and never generate an XML document themselves.

### Changed

- Refined grouped skill discovery guidance for routes, loaders, form
  submission, and sitemap generation.

## 5.19.1 - 2026-09-23

### Fixed

- Development SSR retains the framework-projected `register()` hook for a
  paired setup module when the UI references its loader only with `import type`,
  without exposing server-only setup exports or requiring a UI value import.

## 5.19.0 - 2026-09-23

### Added

- Optional paired `*.setup.ts` modules for pages, layouts, root, and the error
  boundary. Server setup composes with the UI component, projects safe
  `register()` behavior to both runtimes, preserves type-only loader inference,
  rejects duplicate exports, and is watched during development.
- `useSubmitForm` from the optional `@warlock.js/web/form` entry submits an
  existing `@mongez/react-form` through the configured HTTP singleton or an
  injected client. It resolves named API route metadata before hydration,
  supports direct paths, FormData, cancellation, lifecycle callbacks, and
  validation-error mapping without exposing server handlers or policy.

### Changed

- Refined package skill-discovery descriptions and regenerated the llms projections.

## 5.18.0 - 2026-09-22

### Added

- Pages, layouts, and `root.tsx` now share typed static or server-only callback
  metadata. Titles accept a string, `{ default?, template? }`, or `{ absolute }`;
  resolution produces the same string title for SSR and client navigation while
  composing metadata from page through layouts to root.
- `useIsNavigating()` exposes router-owned pending state for client navigation,
  refreshes, and locale changes. It is safe during SSR and replaces event-based
  guesses for reactive loading indicators.

### Fixed

- Development SSR reuses models already loaded by Core, including their named and default exports. Core reload and removal notifications invalidate the corresponding SSR modules while client import checks remain in place.
- Initial sitemap generation now runs during connector startup, after database initialization. Registration-only commands such as `warlock doctor` register sitemap routes without invoking suppliers that require a database connection.

## 5.17.1 - 2026-09-22

### Fixed

- Page projection now resolves import references by lexical binding after removing server configuration. A component-local variable such as `const t = useTrans()` no longer keeps an unrelated metadata-only Core import in the client view and causes development rendering to fail; genuine runtime references remain intact.

## 5.17.0 - 2026-09-21

### Upgrading

- **BREAKING:** pages, layouts, and `root.tsx` now export one direct `config` object for server policy. Use `PageConfig<typeof loader>` for page `route`, `cache`, `middleware`, `validation`, `metadata`, and `sitemap`; `LayoutConfig` for `prefix`, `middleware`, `metadata.robots`, and sitemap defaults; `RootConfig` for `middleware` and `strictMode`. Keep `loader`, `register`, named `ErrorBoundary`, and the default component as separate exports. Old top-level policy exports, unknown config keys, spreads, and computed keys are rejected. Route paths/names and layout prefixes must be literal strings. Move cache policy from route declarations to `config.cache`; root metadata and sitemap inheritance are removed.
- Core, Web, and newly scaffolded apps now require `@mongez/localization:^3.5.0`, whose scoped translation primitive does not mutate the global translation registry.
- If your cache driver is redis, pg/database or file, and `globalPrefix` in `src/config/cache.ts` is a function, set `pageCache.namespace` to a value unique to each deployment (for example `"shop-production"`). The page cache now refuses to start on a shared backend without a stable deployment namespace. A static `globalPrefix`, or an in-process driver, needs no change.
- Purge any `serverCache` page-cache entries (and any CDN cache fronting `config.cache.public` routes) stored by an earlier version — see Security, below. Expect fewer cache HITs afterward: a page visited by a browser carrying any cookie other than the framework locale cookie or a validated locale-preference cookie (a session cookie under an app-specific name, an analytics cookie, anything else) no longer HITs; it bypasses the page cache and gets `Cache-Control: private, no-store`.

### Features

- Root `config.strictMode` enables React Strict Mode for the complete hydrated page, layout, and navigation tree below `#vessel`. It defaults to `false` for existing applications; new Web scaffolds set it to `true`. In development React may run effect setup and cleanup an extra time, so client effects must clean up correctly. Production has no extra Strict Mode checks.
- Route-scoped `locales.json` dictionaries inherit through the `src/web` directory graph, with optional `$group` prefixes and unique ownership of each flattened key. Duplicate keys, including ancestor/child duplicates, are rejected. One selected-locale snapshot supplies request `t`/`trans`, SSR, hydration, navigation, and error rendering without merging route dictionaries into the global registry. Development and production consume artifacts from the same parsed graph; development handles JSON add/edit/delete and `$group` changes.
- `warlock generate.typings` and development generation augment `TranslationKeyRegistry` with flattened route JSON keys plus existing literal `groupedTranslations` keys. Include `.warlock/typings/**/*.d.ts` in the app's TypeScript project. Runtime translations come from the locale artifact, not from declarations.
- `useChangeLocaleCode()` returns `{ changeLocaleCode, isLoading }`, with `changeLocale` retained as a deprecated alias. Pending state is local to the hook instance, resets after its latest invocation settles, propagates failures, and avoids state updates after unmount.
- Locale URL routing (`web.localeRouting.strategy`). Set it to `"prefix-except-default"` (the default locale stays bare, e.g. `/posts`, every other locale is prefixed, e.g. `/ar/posts`) or `"prefix"` (every locale, including the default, is prefixed) to route locales in the URL instead of `?locale=`. Codes come from `app.localeCodes`, the default from `app.localeCode`; the previously-bare or previously-default URL 301/302-redirects to its prefixed counterpart, with the query string preserved.
- With locale URL routing active, the browser now follows it too: `<Link>`/`href()` prefix an in-app destination with the current locale (skipping the default locale under `"prefix-except-default"`, and never double-prefixing a literal URL that already begins with a routed code), and `changeLocaleCode()` navigates to the current path re-prefixed for the new locale — a real URL change (`pushState`), preserving the query string and hash — instead of the `?locale=` fetch param. Strategy `"none"` (the default) keeps every existing behavior unchanged.
- `[locale]` folder routing. A page whose route's first segment is the param `:locale` — from a `src/web/[locale]/...` folder or an explicit `/:locale/...` route — is locale-routed with no `web.localeRouting` config: a configured code pins `request.locale` before cache lookup and loaders, and any other value renders your `404.page.tsx` (the same path a loader `notFound()` uses). Enabling a `web.localeRouting.strategy` for an app that also has such a page is refused at boot, naming the file, since the two would double-prefix its URL.
- The client half of `[locale]` folder routing: `<Link>`/`href()` fill a route's leading `:locale` param with the current locale when the call site didn't pass one (an explicit `locale` param still wins, and a `:locale` deeper in the path is never filled), and `changeLocaleCode()` on a `[locale]`-routed page navigates to the same path with the first segment swapped for the new locale — a real URL change (`pushState`), preserving the query string and hash, the same as an active `web.localeRouting.strategy`.
- Locale URL routing now reaches the SEO surfaces. With an active `web.localeRouting.strategy` (or a `[locale]`-folder page), the sitemap's per-locale URLs follow the same prefixing rule the server registers — the default locale bare under `"prefix-except-default"`, every code prefixed under `"prefix"` — and `x-default` points at the default locale's own URL instead of always the bare path; an explicit `web.sitemap.localeUrl` or a page's own `localePaths` still wins. A `[locale]`-folder page's own `sitemap` entries substitute the visited code into the route's `:locale` segment. Every locale-routed page's `<head>` also gets `<link rel="alternate" hreflang="...">` for every configured code plus `x-default`, as absolute URLs built from the same `app.publicUrl` origin the sitemap uses; a page that sets its own `metadata.canonical` is left alone. Strategy `"none"` with no `[locale]` page is unchanged: no alternates.
- `localizedPath(path, locale?)` returns the in-app path for the current (or given) locale under the active locale routing, for hand-built URLs such as a page `canonical`. The `<head>` hreflang alternates are emitted even when a page sets its own canonical.
- `<Image>`, a universal image component built from a plain, serializable `ImageDescriptor` (`{src, width, height, variants, formats?}`). Renders a `<picture>` with one `<source type="image/...">` per configured format plus a fallback `<img>`, or just the `<img>` when `image.formats` is unset; width-descriptor `srcSet`s are sorted ascending by variant width regardless of key order, so SSR markup matches hydration byte-for-byte. Reserves layout with `width`/`height`, defaults to `loading="lazy"` and `decoding="async"`, and `priority` switches to `loading="eager"` and `fetchPriority="high"`. `alt` is required (pass `""` for decorative images); a missing `alt` logs a dev-only warning. URLs come from a variant's pre-generated `url`/`urls[format]` when present, otherwise from a swappable `loader` (default: `warlockImageLoader`, which builds `?variant=<name>[&format=]` against core's `/uploads` route). The whole module is client-safe: no Sharp, filesystem or `@warlock.js/core` import reaches its graph.
- `web.loaderTimeout` bounds the non-deferred loader chain of one page request (app → layout → page loaders, plus `validation`) — default 15000ms, `0` disables it. A loader that never settles now aborts the request's `ctx.signal` and fails with `PageLoaderTimeoutError`, rendering your `error.page.tsx` with status 504 (the same 504 on the data wire) instead of holding the request and socket open forever. `defer()`-ed values and the render itself are unaffected — they keep their own existing bounds.
- The production client build now splits React, ReactDOM, the scheduler and `react/jsx-runtime` into their own `vendor-react-<hash>.js` chunk, separate from the `hydration-<hash>.js` entry (which keeps only the Warlock client runtime) and from every per-page chunk. React rarely changes between app deploys, so it now keeps a stable, cacheable hash across deploys that only touch app code, instead of re-downloading on every one. The document now also emits `<link rel="modulepreload">` for the entry's own statically imported chunks (the vendor chunk, most of all), fetched in parallel with `<Scripts/>`'s `<script type="module">` rather than discovered only after the entry parses far enough to see its own `import`.
- Error reporting hooks. `web.errors.report(error, context)` receives every server-side render, loader, defer, error-page and request-handler failure, with `kind`, `phase`, route name and template, pathname (never the query string), method, status and request id. It runs fire-and-forget and is never awaited on the response path. A throwing reporter is logged once and never recurses, the same error object is reported once, and graceful shutdown waits up to 2s for pending reports. At most 10 reporter calls run at once, with up to 100 more queued behind them; past that the oldest not-yet-started report is dropped and counted, so a slow or stuck reporter can never grow the number of active calls without bound. On the client, `onClientError(callback)` receives uncaught window errors, unhandled rejections, React hydration errors and boundary catches, including an async reporter's own rejection, which is caught and logged once instead of escaping as a new unhandled rejection. The `console.error` output is unchanged either way.
- Hydration now runs inside `startTransition`, so React time-slices it instead of one non-yielding task. On the blog, mobile Total Blocking Time (4x CPU, median of 5) dropped about 20% (469 to 366 ms on `/`, 512 to 425 ms on a post).

### Security

- The server-side page cache's pre-lookup bypass previously only recognized an `Authorization` header or the cookie named by `auth.cookie.name` (default `access_token`). An app whose session cookie used a different name (e.g. `token`) could have a signed-in visitor's render STORED, and the next anonymous visitor's request HIT it, receiving the signed-in visitor's data. Any request whose `Cookie` header carries a cookie other than the framework locale cookie or a validated locale-preference cookie now bypasses cache lookup and is never stored, regardless of `auth.cookie.name`. The same rule forces `Cache-Control: private, no-store` on a `config.cache.public` route that has no `serverCache`, where it previously could be `public`. A malformed or empty `Cookie` header (`Cookie: `, `Cookie: ;;;`, `Cookie: garbage-no-equals`) fails closed the same way. Purge any page-cache and CDN entries stored by an earlier version after upgrading — see Upgrading, above.
- React's own inline scripts — the `$RC`/`$RS` boundary-reveal/segment scripts Fizz streams to swap a completed Suspense boundary's placeholder into place — now carry the request's CSP nonce, on every render path that can stream (the ordinary flush-early path, the crawler/`waitForAll` path, and error-document escalation). Before, an app with `http.csp.enabled` and a streaming or `defer()`-ing page had these scripts blocked under a strict `script-src 'nonce-...'` policy (no `'unsafe-inline'`), leaving the deferred section's fallback on screen forever instead of being swapped for the real content.

### Fixed

- Locale switches under the default URL strategy use a provisional data request: a failed or superseded navigation cannot persist its locale, including on page-cache hits. The successful current navigation commits a host-only locale preference with its tree. Invalid preferences fall through to the legacy locale cookie and normal locale resolution; an explicit `response.setLocale()` clears the preference before setting its authoritative cookie.
- Page-cache keys include the route translation snapshot revision. If a request's final locale snapshot differs from the one used for lookup, the response is not stored under the earlier key.
- A client disconnecting mid-stream no longer logs an SSR render error or reaches `web.errors.report()`. The stream now aborts with a recognisable reason instead of none, so it stops being mistaken for a genuine render failure.
- `changeLocaleCode()` now corrects `document.documentElement`'s `lang`/`dir` itself, synchronously, before its returned promise resolves — under an active `web.localeRouting.strategy` (the `pushState` path) as well as the `?locale=` path. Before, only `NavigationRoot`'s own effect did this correction, on React's next commit, which runs after `changeLocaleCode()` had already resolved; a caller reading `document.documentElement` right after `await changeLocaleCode("ar")` could still see the stale locale's `lang`/`dir`.
- `robots.txt` now covers every locale-prefixed URL under an active `web.localeRouting.strategy`. Before, a rule such as `Disallow: /admin` left `/ar/admin` crawlable, because only the bare path was written. Every `allow`/`disallow` rule that starts with `/` — other than bare `/`, and never a rule containing `*` or `$` — now also emits its prefixed variant for each prefixed locale code, deduped, next to the original. Strategy `"none"` (the default) is unchanged.
- The `pageAuth` login redirect now carries the request's locale prefix under an active `web.localeRouting.strategy`. Before, an anonymous request to `/ar/admin` redirected to `/login?returnUrl=%2Far%2Fadmin` — `returnUrl` correctly pointed back at the locale-prefixed page, but the login screen itself dropped the locale. It now redirects to `/ar/login?returnUrl=%2Far%2Fadmin`. Left unchanged when `auth.pageAuth.loginPath` is absolute or already locale-prefixed. (`@warlock.js/auth`; see its own changelog.)
- Page-cache invalidation now always reaches the stored pages. Entries and their tag index used to go through your app's cache `globalPrefix`. Apps that derived it from the request (the scaffold used `Origin`) stored pages on GET under one prefix and invalidated them on POST under another, so nothing was evicted. The page cache now uses its own `warlock.page.<deployment>` namespace, with the Host still part of every key. Invalidation from a background job, with no request, works too.
- A page loader that returns `notFound()` now renders your `404.page.tsx`, with status 404 and noindex, instead of an empty body. Client navigation to such a URL gets the same page.
- A page or layout middleware that already sent its reply (a redirect, `pageAuth`, `forbidden()`) is no longer sent a second time. Before, every guarded redirect logged a false "already-sent" error.
- `changeLocaleCode()` and client navigation install the translations that come with the page data. Before, any translation group registered only on the server (every app's auth and validation messages) made the switch abort in development and render raw keys in production.
- `@warlock.js/web/sitemap`: corrected the 5.16.0 entry below — `warlock build` never generates the sitemap. When `web.sitemap` is enabled, generation happens at runtime boot (`web.sitemap.regenerate.onBoot`) or when the app calls `regenerateSitemap()`, never at build time.
- A detected crawler's inlined deferred value reached `use()` as a raw value instead of a promise, so every page reading it threw "An unsupported type was passed to use()" and crawlers got skeletons instead of content. Inline mode now passes an already-fulfilled thenable that `use()` reads synchronously; the key still stays in the hydration payload with its `__WARLOCK_DEFER__` settlement chunk for JS-capable crawlers. The data-request wire is unaffected. Corrected the 5.12.0 `web.streaming.crawlers` entry below, which claimed crawlers get the resolved document _instead of_ deferred chunks — the settlement scripts are retained for JS hydration; only non-JS indexing needs nothing beyond the inlined HTML.
- Crawler documents no longer carry a pending Suspense boundary for deferred sections far down a long page. React outlines a completed boundary (fallback in the HTML, content in a hidden segment swapped in by script) once the page passes about 12.8 KB. Renders that wait for everything to be ready now inline every completed boundary, so non-JS indexers see the content.
- Authenticated requests never get a public `Cache-Control`. A request that used authenticated state (including through `authMiddleware` on a page or layout) is sent `private, no-store`, even on a route that opted into `config.cache.public`.
- In production, the `:value` placeholder in a page-validation issue message now renders `…` instead of the submitted value, in your translations and in author `errorMessage` templates alike. Before, a translation such as the starter's `enum` message ("given value :value") put the raw query or param value into the error page and the hydration payload. A custom rule that concatenates raw input into its own message text, without `:value`, is not covered and stays your responsibility.
- In production, the sitemap is built from the page manifest. Before, a production build could generate it without the pages' own `sitemap` exports.
- A page's `sitemap` export is stripped from the client bundle in every named-export form, including re-exports (`export { x as sitemap } from "…"`, `export { sitemap } from "…"`). A bare `export * from` in a page module is refused with a clear error, because its export set can't be checked.
- Page `validation` may declare only `params` or only `query`. Before, a page that declared one of them failed every request with `unknownKeys`. Validation now also runs after the app and layout loaders and before the page loader. A layout redirect still wins, and a validation 400 renders your error page inside layouts that received their data.
- In production, a page validation 400 gives `error.page.tsx` a clear message and `error.errors` as `{ input, type, error }` entries. In production, the `:value` placeholder in page-validation messages renders `…` instead of the submitted value. A custom rule or translation that builds its message from raw input without `:value` isn't covered, so keep submitted values out of custom message text. Other unexpected errors keep the generic message and `errorCode`.
- Locale URL routing (`web.localeRouting.strategy`) now actually reaches the browser in a production build. Before, the browser only ever learned the routing strategy from `virtual:warlock/pages`, resolved at BUILD time — wrong whenever the app config wasn't loaded at build time, or differs per environment — so a production bundle could hydrate with `{ strategy: "none" }` while the server was actively locale-routing, silently disabling `<Link>` prefixing and `changeLocaleCode()`. The server document now carries the runtime routing table it actually resolved, as a `<meta name="warlock-locale-routing">` tag rendered by `<Head/>`; the hydration entry reads it before mount and falls back to the build-time value only when the meta is absent or malformed.
- A client (link-click) navigation to a `cache: { serverCache: true }` route whose loader calls `defer()` no longer throws "An unsupported type was passed to use()" (minified React error #438), with the page's deferred sections (e.g. "Read next", comments) never rendering. A `serverCache` route's JSON data representation never streams — the deferred value is awaited and put on the wire already resolved — but the page component still reads it with `use()`, unconditionally. The wire now keeps marking that key `deferred` even though its value is inlined, on both the MISS that stores the entry and every HIT that replays it, and the client wraps the resolved value in an already-fulfilled thenable before handing it to the page — the same tracked shape `use()` reads synchronously that the crawler inline-mode fix (above) introduced for the document. The NDJSON streaming representation is unchanged.
- The client-side scroll-position map (and its `sessionStorage` mirror) no longer grows without bound for the life of a tab. Both are now capped at 50 entries with LRU eviction — a save or a restore touches an entry, making it most-recently-used — so a long-lived SPA session (a dashboard or admin tool left open across many client navigations over hours/days) can no longer grow the map, or the JSON blob re-serialized to `sessionStorage` on every navigation, without limit. An old, uncapped `sessionStorage` value still reads back fine and is trimmed down to the cap on the next save.
- A core `@warlock.js/core` `HttpError` (`ResourceNotFoundError`, `ForbiddenError`, `BadRequestError`, `ConflictError`, …) thrown in a loader now resolves to its own status instead of a generic 500: a resolved 404 renders your `404.page.tsx` exactly like a loader's own `notFound()`, and any other 4xx renders `error.page.tsx` with that status and its real message, without reaching `web.errors.report()`. A resolved 5xx still gets the generic production message and is still reported.
- `invalidatePageCache()` in `warlock dev` now actually evicts the page it targets. In dev, `@warlock.js/web` loads as two separate module graphs — tsx/Node for HTTP routes and installers, Vite's SSR module runner for the page/layout render path — each with its own module registry, so the page cache's memoized driver instance used to be two different in-memory stores: a route's `invalidatePageCache(["post:1"])` evicted the tsx graph's store while the renderer kept reading its own, still-populated one, and the page stayed a HIT until its `ttl`/`maxAge` expired. The resolved store/driver instance, and the memoized `@warlock.js/cache` import and its one-time in-process-driver warning, now live on a `Symbol.for("warlock.web.pageCache...")` `globalThis` slot, the same pattern `route-table.ts` already uses for `href()`, so every graph resolves the SAME instance. Production, which runs one module graph, is unaffected.

## 5.16.0 - 2026-09-18

### Upgrading

- In production, unexpected page errors no longer send their `message` to the browser. If your error page showed `error.message` to visitors, throw `PublicPageError` for messages meant for them. Other errors now show a generic message and an `errorCode`.

### Added

- `@warlock.js/web/sitemap`: `sitemap.xml` and `robots.txt` for web apps. Configure them under `web.sitemap` and `web.robots` in `src/config/web.ts`. Pages control their own listing with `export const sitemap` (`false`, static options, or a function that supplies URLs for dynamic routes). Locales expand into hreflang alternates, and web switches to a sharded `SitemapIndex` above 50,000 URLs. The sitemap is generated at runtime boot (`web.sitemap.regenerate.onBoot`) or when the app calls `regenerateSitemap()` — never at `warlock build` and never while serving a request. See 5.17.0.
- Web now wraps every page in a default client error boundary. A rejected `defer()` value with no app boundary renders the app's error page, or a built-in fallback, instead of unmounting the tree. The boundary resets on every navigation, refresh and locale change.
- `PublicPageError`: throw it, or reject a deferred value with it, when its `message` is meant for visitors. In production, only a `PublicPageError` message reaches the browser.
- Loaders receive `signal`, an `AbortSignal` that fires when the client disconnects.
- Development only: during client navigation, web checks that a page's translations were registered by `register()` before anything renders.
- `pageCache.maxEntryBytes` (default 1 MiB): a cache miss larger than this is still served in full but is not cached.

### Changed

- **BREAKING (production error disclosure):** in production, an unexpected page error no longer sends its `message` to the browser. The browser gets a generic message plus an `errorCode` that matches the server's error report, and `stack` is never sent. Throw `PublicPageError` for messages visitors should see.

### Fixed

- A client disconnect now aborts SSR, NDJSON navigation streams and loader work, and stream errors no longer escape as uncaught exceptions. A refresh or locale change aborts the fetches it supersedes.
- Deferred values are scoped per navigation, so late chunks from an abandoned navigation can no longer settle the active page. Finished scopes are released from memory.
- SSR and client navigation now fall back the same way for missing metadata fields.
- The dev client page registry keeps a custom `appSrcRoot`.
- In development, page discovery for unmatched requests is cached until a page file changes.
- Production hashed assets (`/assets/*.js`, `.css`, …) are now served precompressed instead of raw: `warlock build` writes `.br`/`.gz` siblings for eligible text assets ≥1KB, and `warlock start` negotiates `Accept-Encoding` (brotli, then gzip, then identity) via `@fastify/static`'s `preCompressed` option, with `Vary: Accept-Encoding` on every response.

## 5.15.0 - 2026-09-18

### Fixed

- `useTrans()` no longer silently returns the raw key after hydration. The active locale's translations now ride in the hydration payload and register on the client before `hydrateRoot`, so a translated string survives hydration instead of being reconciled away. Server-rendered HTML was always correct, which is what made this invisible.

### Changed

- **BREAKING:** `listRoutablePages` is exported from `@warlock.js/web/build`, not the root barrel. It reaches the filesystem-walking page discovery, and on the root barrel that module joined the import graph of every page importing `@warlock.js/web` — a generated app answered 500 on every route in dev. A boundary spec now fails if the root barrel reaches `src/build/**`.
- The hydration payload carries a seventh required key, `translations`, holding **only the active locale's** entries — never every locale.

## 5.14.0 - 2026-09-17

### Changed

- **BREAKING:** the hydration mount is `<div id="vessel">` (was `#root`), which no longer collides with embeds and widgets. Update custom `root.tsx` files and any `#root` CSS or tests; hydration errors name the rename when `#root` is found.
- Dev SSR externalises every installed `@warlock.js/*` package (derived, not a hand list), so no family package can load twice and split its state.

### Security

- **BREAKING:** the client-build secret scan refuses every reference to the global `process`, including aliased forms (`const p = globalThis.process`, `const { env } = process`, `window.process`). Use `import.meta.env` instead of `typeof process` checks.

### Fixed

- A local variable or parameter named `process` in client code is no longer falsely refused.
- Cached pages send one `Vary` value on both HTML and data responses: HTML now varies on `x-warlock-data`, and deferred pages keep `Vary: User-Agent`.
- The typed translation-key guard now actually runs as part of `typecheck`.

## 5.13.0 - 2026-09-17

### Upgrading

- The server page cache key now includes the request `Host`. If you run `serverCache` in a multi-tenant/multi-host deployment, invalidate or let expire any entries stored before upgrading, since a pre-upgrade entry was keyed without `Host` and could otherwise be conflated with the wrong tenant on a cache HIT.

### Added

- `linkStylesheetsFor(request, sourceFile)`: middleware or a loader declares a lazily imported module (e.g. a per-tenant theme from a static `import()` map), and the module's CSS is added to that response's render-blocking `<head>` links. Dev resolves it through the module graph, production through the Vite manifest. Before this, a lazy theme painted unstyled until client JS loaded its CSS. An unknown id throws `UnknownStylesheetSourceError` and a malformed id throws `InvalidStylesheetSourceError`. See the new `multi-theme` skill.
- `route.cache.varyBy?: (request) => string` adds a request-derived component to the server page cache key, and a function-form `route.cache.tags` now receives `{ shared }` as its second argument, e.g. for tagging entries by theme.
- `useTrans()` now accepts generated, literal translation keys. `warlock dev` augments web's `TranslationKeyRegistry` from registered `groupedTranslations` dictionaries; before generation it safely accepts `string`.

### Fixed

- **BREAKING:** The server page cache key now includes the request `Host`. Before, two hosts (tenants) serving the same URL shared one entry, so tenant B could be served tenant A's document and `shared` payload. This also closed a Host-header cache-poisoning path.
- The server page cache now stores the streamed document the MISS visitor received, not the synchronous `renderToString` pass. That pass rendered a not-yet-resolved `React.lazy` boundary as its Suspense fallback, so every later HIT replayed the fallback.
- `warlock dev`: a `serverCache: true` page no longer answers 500 `CacheDriverNotInitializedError`. An app `resolveAlias` entry for a framework package made Vite ignore `ssr.external` and load a second, never-booted copy. Dev SSR now always imports `@warlock.js/core`, `cache`, `logger`, `context` and `cascade` from the instance the app booted, as production does, and drops app aliases that would re-inline an SSR-external package.
- A page request that fails outside the page pipeline (a cache failure, a module that fails to load) is now logged to stderr as `[warlock:web] page request <METHOD> <path> failed: <error>`. Before, the error reached only the app's `error.page.tsx` and the server log stayed empty.
- `peerDependencies.react` and `react-dom` tightened from `"*"` to `^19.0.0` — `web` is only built and tested against React 19 (see `devDependencies`), so the peer range now says so instead of accepting any major.
- Projection no longer refuses a type-only import (`import type {} from "./x"`, `import type { X } from "./x"`, `import { type X } from "./x"`) as an attribution-ambiguous statement. A type-only import is erased at build and carries no runtime binding, so it can never reach the client — it was wrongly falling into the "bare side-effect import" refusal. A mixed import (`import { type A, B } from "./x"`) still has its value specifier checked exactly as before.

## 5.12.0 - 2026-09-16

### Added

- Emitted scripts carry the request's CSP nonce.
- `<ClientOnly>` and `useIsClient()` — render browser-only UI with a server fallback and no hydration mismatch.
- `defer()` in page loaders — stream a slow top-level loader key in after the shell instead of blocking the first byte on it, read it with React's `use()` inside `<Suspense>`. A rejection or a `web.streaming.deferTimeout` timeout resolves to the nearest `<Suspense>` error boundary with status 200 already sent, never a different HTTP status. Client navigations stream the same values as NDJSON automatically. `metadata()` may read only resolved keys — reading a deferred one throws `DeferredKeyInMetadataError`, naming the key and the page, in dev and in production. See the `stream-deferred-data` skill.
- Scroll position is restored on back/forward client navigation, keyed per history entry and persisted to `sessionStorage`. New navigations scroll to the top, or to the hash fragment when there is one.
- `localeDirection(locale)` and `useTextDirection()`: one locale-to-direction resolver shared by server and client. Root templates set `<html lang={locale} dir={useTextDirection()}>`.
- `changeLocaleCode(code)` switches the active locale without a full reload. The server persists the choice in its `locale` cookie when a navigation data request carries `?locale=`.
- Page requests report `loader` (per level), `render.shell` and `stream.end` phases through core's `http.tracing` hooks when tracing is enabled (off by default).
- `web.streaming.crawlers` — a detected crawler's full-document request now gets every `defer()`-ed value awaited and inlined in the HTML before the first byte, so indexing needs nothing else; a rejection renders the ordinary error boundary with its real status. The document still carries the normal `__WARLOCK_DEFER__` settlement scripts so a JS-capable crawler hydrates `use(data.key)` through the existing registry same as any other visitor. Detection is case-insensitive against a documented built-in user-agent list (googlebot, bingbot, yandex, duckduckbot, baiduspider, slurp, applebot, facebookexternalhit, twitterbot, linkedinbot, discordbot, slackbot, telegrambot, whatsapp, embedly, pinterest); set `crawlers: false` to disable detection, or `crawlers: { userAgents, detect }` to customise it — `detect` wins outright when given. A page that uses `defer()` now sends `Vary: User-Agent` on its document response; a page that never defers is unaffected. See the `stream-deferred-data` skill's "Crawlers" section.
- **A server-side page cache, opt-in per route.** Extends `route.cache` with `serverCache?: boolean`, `tags?: string[] | ((data) => string[])`, and an optional `ttl` — separate from `public`/`maxAge`, which only decide the downstream CDN's `Cache-Control`. A `serverCache` route holds its resolved document AND `x-warlock-data` JSON, and serves a HIT without re-running loaders or rendering. The cache key is the normalised path, sorted query, resolved locale and representation (`html`/`json`); a request for the NDJSON representation is served the fully-resolved `json` variant instead of streaming. A request carrying an `Authorization` header or the configured auth cookie (`auth.cookie.name`, default `access_token`) always bypasses the cache, before any loader runs. Storage requires `GET`, `status === 200`, no `Set-Cookie`, and a provably unauthenticated request — the same fail-closed rule already governing `Cache-Control`. Responses carry a new `x-warlock-cache: hit | miss | bypass` header. Invalidate stored entries with `invalidatePageCache(tags)`, imported from the server-only subpath `@warlock.js/web/page-cache` (it reaches `@warlock.js/cache`, so it stays off the client-reachable root barrel). `@warlock.js/cache` is an optional peer, loaded only when a route actually opts in; enabling `serverCache` with an in-process cache driver (memory/LRU/memory-extended) in a clustered deployment logs a one-time warning, since invalidation on one worker never reaches another — use a shared driver (redis/pg) for cluster-wide invalidation. See the `create-a-page` skill's "Server-side page cache" section.

### Changed

- **The page-data wire format is now devalue, not plain JSON.** Dates, Maps and Sets (and BigInts, `undefined` inside an object, repeated references, and cyclic structures) now arrive in the browser intact — as real `Date`/`Map`/`Set` instances, not flattened strings or dropped keys — for `appData`, `layoutData`, `pageData`, and a `defer()`red value's settlement, on the initial document, a client navigation's data response, and its NDJSON stream. A loader value devalue cannot serialize (a class instance it does not recognize, a function, a symbol) now fails the build loudly in dev **and** production, naming the loader level (`app`/`layout`/`page`), the key path, and the page route — give it a resource or a `toJSON()` instead. `shared` is unaffected: it keeps its own, stricter gate. See the `load-page-data` skill's "What survives the wire" section.
- The dev and production page installers now share the layout-prefix table and the not-found route's options instead of implementing each twice; parity checks cover both.
- Pages are rendered with React's streaming renderer. The response still waits for loaders, validation and middleware, so status codes, headers and cookies are unchanged — the document simply starts arriving sooner.

### Fixed

- `document.documentElement`'s `lang`/`dir` now follow a client-side locale switch — `changeLocaleCode()`, and any navigation or refresh whose payload carries a different `locale`. Previously `useLocale()`/`useTextDirection()` updated in-page immediately, but `documentElement` kept the last full load's `lang`/`dir` until a reload, because `root.tsx` sits outside the hydrated subtree.
- **A page middleware that short-circuits a full page load now always answers with something, never a silently empty document.** Previously, a middleware that returned a value WITHOUT writing the reply itself (e.g. `response.setStatusCode(403); return { error }`, or a plain `return { message }`) produced a blank document at that status — the returned value was recorded but never used. A middleware that already wrote its own reply (`response.redirect()`, `.forbidden()`, any call reaching `.send()`) was and is unaffected: the wire already carried the real answer. Now: a `>= 400` short-circuit renders your `error.page.tsx` boundary with that status and the returned value attached to the error; a `2xx` short-circuit sends the returned value as the body, unchanged (JSON-stringified if it's an object) — a page middleware returning 2xx content replaces the page. Client navigations (data requests) are byte-identical to before.

## 5.11.0 - 2026-09-14

### Changed

- **A page load that fails `validation` now renders your `error.page.tsx` with status 400** and the validation errors, instead of a blank 400 response. Client navigations are unchanged. If you relied on the empty body, check your error page handles a 400.
- The dev and production page installers now compose a layout level's middleware and loaders through one shared rule, and a parity check covers middleware and loaders as well as rendering and prefixes.

## 5.10.0 - 2026-09-14

### Fixed

- The `load-page-data` skill described the withdrawn `{ schema }`-only validation shape and a 422 status; it now documents `validation = { params, query }` and its single 400.

### Removed

- Unused internal `RouteValidationError`.

## 5.9.0 - 2026-09-13

### Added

- Dev diagnostic when a `.client` module is reached from the **server** import graph. The `.client` suffix is a developer marker, not enforced isolation (the import graph decides where code runs); this emits a named, non-fatal warning identifying the offending edge instead of silently over-promising.

### Internal

- Umbrella dev/prod route-table parity differential — a pure test pinning the production route derivation against the shared rule the dev installer uses, so any future re-split of the derivation fails loudly.

## 5.8.0 - 2026-09-13

### Fixed

- Dev SSR now emits the page's stylesheet `<link>` in `<head>`, fixing a cold module-graph flash-of-unstyled-content — the first paint of a page whose CSS is reached only through the module graph is now styled in development, as it already was in production.
- A dev-mode SSR render error now reaches an unconditional stderr floor with a real diagnostic, instead of a diagnostic-free generic 500.

## 5.7.0 - 2026-09-11

### Removed

- **`route.validate` and `route.middleware` are withdrawn, one release after 5.6.0 added them.** They were a second way to say what the top-level `validation` and `middleware` exports already said, on the same file — and the two validation surfaces disagreed about the status code. **Migration is a move, not a rewrite:** the schema shape is unchanged (`params` and `query` stay separate, never merged) and the failure is still 400.

  ```diff
  - export const route = { path: "/products/:id", validate: v.object({ … }), middleware: [guard] } as const;
  + export const route = { path: "/products/:id" } as const;
  + export const validation = { params: v.object({ … }), query: v.object({ … }) };
  + export const middleware = [guard];
  ```

  **A page still declaring either one refuses to boot and names the file.** It is never silently ignored — which for `route.middleware` is the difference between a deploy that fails and a route that serves without its auth guard.

### Fixed

- **Dev and production agree about stylesheets.** A stylesheet reached only through a component import was collected by production's bundler-graph walk and was structurally invisible to dev's scan of the page file — so a page rendered unstyled in development and correct in production. Both sides now end in one traversal, gated by a fixture built through **both** pipelines with the outputs diffed.
- **A client navigation whose data payload is incomplete now loads the page normally instead of rendering it blank.** Navigation carried its own copy of the payload rule and checked two of the six required keys, so a payload that could not render a page was accepted and handed to React anyway; the failure surfaced later, somewhere else, pointing at nothing. It now falls back to a full page load — slower for that one click, and the page arrives.
- **The dev server no longer says it is watching for changes while it is not yet serving.** On a slow boot that line arrived up to three minutes before the port was bound; every word of it was true and the impression it left was false.
- **The `create-a-page` skill and `llms-full.txt` taught `route.validate` and `route.middleware`** — with a complete worked example — after both were withdrawn. Following our own documentation produced an app that would not start.

### Changed

- The dev and production page installers now agree on the layout **chain**, the layout **level**, and the hydration entry URL by construction rather than by inspection, each gated with a red control. The three places they still differ — live `public/` serving, its cache header, and hashed-asset caching — are deliberate and are now declared in the code that implements them.

## 5.6.0 - 2026-09-08

### Added

- **A page can declare its input contract on its `route` export.** The export now accepts an object as well as a string: `{ path, name?, cache?, validate?, middleware? }`. `validate` is a Seal schema over `{ params, query }` — kept separate, never merged — and the validated value reaches the loader typed from the schema. A failure renders the **error page at 400** carrying the failure, and travels the same way over the client-navigation wire. Layout middleware runs outermost-first with the page's own last, so a layout's auth gate cannot be bypassed by a page that declares its own.
- `useQueryString(key)` — a subscription to one query-string parameter that re-renders on client navigation. Wiring it up exposed that `routerEvents` was only ever fired by `refresh()`: `<Link>` and browser back/forward emitted nothing, so anything subscribed to navigation silently never updated. Navigation now emits its events on every path.

### Fixed

- **Every rendered page returned 500 in `warlock dev`.** The dev server decided the client/server boundary by FILE LOCATION — anything under `src/web/**` was treated as inherently client-safe — which contradicts the rule the production build applies and made a server-only import reachable from the client graph. Dev now decides the boundary by the import graph, exactly as production does.
- **A page route could not be served at all in `warlock dev`.** The handler read the Fastify instance from the container while running inside Vite's SSR module graph, where that lookup can never hit. The instance is now resolved on the Node side and handed in.
- **Page files were ignored in silence.** A `*.page.tsx` or a layout under `src/app/**/web/**` was discovered by nothing and reported by nothing — an app with seven pages served zero. Discovery now NAMES every file it ignores, at boot, and for a layout it says what was lost: its `prefix`, `middleware` and `loader` apply to no page, so a guard a page relied on is silently absent.
- **A file added to `public/` after the last build 404'd in production with no diagnostic.** The build-time snapshot is deliberate and stays — but production now names the files its snapshot missed instead of failing them wordlessly.
- One page that fails to import no longer takes the whole dev boot down with it.
- Writing to `shared` from the browser failed with a message that read as a fixable wiring bug — "the server bootstrap must call `connectSharedStore(...)`". It now names the value, explains that what the client holds is a dead server-render snapshot that can never be written to, and says what to use instead.
- The `public/` staleness check runs on every client build rather than only some.

### Changed

- **The dev and production page installers now share their composition rules** — layout-level selection, loader folding, route identity, and the duplicate-route message — instead of implementing them twice. A route collision reported in dev used to quote a dev-only file path in a message production also raises.
- The published `./vite` subpath is a barrel again: the connector no longer authors Vite plugins, so importing the runtime never drags the build tooling in behind it.
- Importing the metadata linter no longer pulls 4544 modules and 18 MB into a build-tool module for the sake of one function; it now costs 17 modules.
- One name for one thing: "runtime" everywhere, `hydration/` renamed to `entry/`, and four files renamed to match what they contain.

## 5.5.0 - 2026-09-07

### Fixed

- Documentation shipped in this package's `skills/` told users to run `pnpm`-specific commands. `pnpm <binary>` has no npm equivalent, so those instructions failed outright for anyone not using pnpm. Commands are now package-manager neutral.

## 5.3.2 - 2026-09-05

### Fixed

- A page-file segment carrying a bracket but no complete group could reach the parameter-name read with nothing to read. Unreachable as the surrounding checks stand, and now stated as a guard rather than assumed, so a future narrowing of those checks fails here naming the segment instead of throwing further down.

## 5.3.1 - 2026-09-04

### Fixed

- Republished the complete family so a clean install resolves. Same code as 5.3.0, published as one complete set.

## 5.3.0 - 2026-09-03

### Added

- A standalone Warlock 404 page, styled and served by the web layer.
- Request-bound web localization: the active locale travels with the request rather than being read from ambient state.

### Fixed

- The 404 page's stylesheet was imported through a Vite-only `?url&inline` query, which the release bundler could not resolve — the web package could not be built for publication at all. The stylesheet URL is now produced by a plain module, guarded by a test that keeps the emitted markup byte-exact against the CSS file.
- A directory that owned a layout `prefix` was never classified, so bracket syntax inside a group name went unexamined and two different pages could derive the same route. Every directory name is now validated before the route decides whether it contributes.
- A page's DECLARED `route.path` was never validated — the validator had zero callers.
- Bracket syntax inside a group name is rejected instead of silently deriving a route.
- `discover-pages` now composes paths through the same validated seam as the rest of routing, so the two can no longer disagree.
- An unobservable auth mark revokes a cache opt-in: unproven now means revoked, not assumed safe.

## 5.2.3 - 2026-09-02

### Fixed

- The generated Web starter now projects and hydrates unchanged with one `index` page identity, universal localization registration, and deterministic browser markup.

## 5.2.2

### Fixed

- Restored exact Core and Seal peer pins at the family's shared 5.2.2 version.
  The partial 5.2.1 release could not satisfy reciprocal family peer pins.

## 5.2.1

### Fixed

- Tightened the Core and Seal peer ranges to `^5.2.0`. Web 5.2 production
  code imports Core APIs that were not available in Core 5.0, while the former
  Seal `*` range promised compatibility across unrelated major versions.

## 5.2.0

### Added

- **`error.page.tsx`** — the application's one error boundary. It renders when
  a middleware, loader, or component throws; declares no `route`, exactly like
  `404.page.tsx`; and a second `error.page.tsx` anywhere beneath `src/web` is a
  build error. Its component receives `{ error, status }` — the real thrown
  value during SSR, a JSON-safe `{ name, message, stack? }` after hydration.
  `robots: noindex` is a framework default on this path and cannot be
  overridden away. If the failure happens before any page module could load —
  a module-load or `register()` throw — the response falls back further, to a
  framework-owned boundary with no application code at all, and is served
  without a hydration script rather than risk hydrating against markup nothing
  can vouch for.
- **A page's `route` export is now optional.** A `*.page.tsx` with no `route`
  derives its path and its name from its location beneath `src/web`:
  directories contribute segments, `(group)` directories contribute nothing,
  `index.page.tsx` claims its own directory, and `[id]` becomes `:id`. An
  explicit `route` still always wins over the derived one. This replaces the
  5.1 behaviour, where an omitted `route` threw `MissingRouteExportError` at
  install time — that error class no longer exists.
- **Live page-route re-registration in `warlock dev`.** Creating, deleting, or
  editing a page's `route` export used to require a manual restart to take
  effect — the route table was built once at boot and never again, so a
  renamed route kept serving its old path and a deleted page kept 404-ing at
  its old URL forever. The dev connector now re-registers the affected routes
  in place, atomically, with no dev-server restart and no loss of Vite's HMR
  state. A component-body-only edit still takes the ordinary Fast Refresh
  path; only membership and route-identity changes go through this path.
- **A dev-only diagnostic for a page file that exists but isn't reachable.**
  When a request 404s, Warlock checks whether an unregistered `*.page.tsx`
  under `src/web` would have matched it, and if so, warns naming the file.
  This is the case that used to be silent: a page created after boot, or one
  whose `route` was edited to a path nothing else claims, previously 404'd
  with no explanation anywhere in the terminal.
- **`export const register`** — an optional, synchronous, no-argument hook on
  `root.tsx`, `layout.tsx`, and `*.page.tsx`. It runs once per module
  namespace instance, on both the server and the browser, before that
  module's middleware or loader — the seam for one-time setup a page or
  layout needs on both sides of hydration. It must not return a Promise;
  returning one throws.

### Changed

- **Page requests now tolerate one trailing slash identically in development
  and production.** `/about` and `/about/` serve the same page; `/` remains the
  root path and case handling is unchanged. Previously the development
  dispatcher accepted the slash while the production Fastify route returned 404.

- ⚠ **BREAKING — `process.env` is refused entirely in the client/universal
  graph, and there is no `PUBLIC_` exception.** Neither a static key
  (`process.env.PUBLIC_API_URL`) nor a computed one (`process.env[key]`) is
  allowed: `process` does not exist in a browser, so there is no such thing as
  a "public" `process.env` key. **Bare value-reads of the object now fail
  too** — `const { X } = process.env`, `{ ...process.env }`,
  `Object.keys(process.env)`, `JSON.stringify(process.env)`, or passing it as
  an argument — which is the case that previously let an entire server
  environment reach a component in one line while every keyed read was being
  refused. `globalThis.process.env`, `window.process.env` and
  `process["env"]` are matched as well.

  **Enforcement now covers dev SSR as well as the client bundle, and a
  violation fails the build** rather than being a production-only surprise.
  Files under `node_modules` stay out of scope by design — a dependency's own
  `process.env.NODE_ENV` guard is not the application's problem.

  ⚠ **`env("PUBLIC_X")` does not work client-side either**, and never did:
  `env` comes from `@warlock.js/core`, which declares itself server-only, so
  the import is refused before the call is ever examined. **The supported
  pattern is to read the value in a page loader — server code — and pass it to
  the page as loader data:**

  ```tsx
  export const loader = (async () => ({
    siteName: env("PUBLIC_SITE_NAME"),
  })) satisfies PageLoader;

  export default function HomePage({ data }: PageProps<typeof loader>) {
    return <h1>{data.siteName}</h1>;
  }
  ```

  If a value must genuinely be inlined into browser code instead of passed as
  loader data, the one supported spelling is `import.meta.env.PUBLIC_*` with a
  static key — Vite's env surface, baked in at build time, so it cannot vary
  per request. Server-side code is unrestricted.

- ⚠ **BREAKING — a `*.page.tsx` with no default export is now a hard
  discovery/build failure, naming the file.** It previously built and
  registered, then served a blank `200` at its URL — a page that looked
  deployed, rendered nothing, and produced no error anywhere.

  ```
  The page "src/web/contact.page.tsx" has no runtime default export. Every
  `*.page.tsx` file must default-export the React component it renders.
  ```

  `export { Page as default }` satisfies the rule — the check is for a runtime
  default binding, not for the keyword form. `export default interface Page {}`
  does not: a type-only default is erased and leaves no component behind. A
  file that cannot be parsed reports as a parse failure instead, so a syntax
  error never masquerades as a missing export.

- **Initial stylesheet links are route-scoped in development and production.**
  Each response now links the ordered, deduplicated CSS chain for its own
  `[root, ...matched layouts, page]`. Production follows those source entries
  and their static imports in Vite's manifest instead of collecting CSS across
  the whole application; development promotes direct stylesheet imports from
  the matched page and layouts as well as the root. Unrelated page CSS no
  longer ships on every response, and page-local critical CSS no longer waits
  for hydration in development.
- **The production static-asset refusal now names the working 5.2 alternative.**
  Imported non-stylesheet assets still work under Vite in development but are
  refused by the esbuild server bundle rather than risk a server/client URL
  mismatch. The diagnostic now tells the developer to place the file under the
  application's `public/` directory and reference its root URL
  (`public/logo.svg` → `/logo.svg`) instead of waiting for an unspecified future
  server build. Stylesheet imports remain supported.
- **Loader execution is sequential, root to leaf, and terminal responses stop
  lower work.** The `root.tsx` App loader runs first, followed by every matched
  layout loader from outermost to innermost, then the page loader. The runtime
  has three top-level slots (`app`, `layout`, `page`), but the layout slot
  composes the full matched layout chain. A page still has at most one
  _rendering_ layout; loader-only and middleware-only layouts may appear at
  multiple ancestry levels.

  ⚠ **This package's own documentation previously described the three levels as
  running in parallel, and told you not to rely on ordering between them.** The
  implementation now awaits the App slot, the composed outer-to-inner layout
  slot, and the Page slot in that order.

  **The first core `Response` a loader returns is terminal**: it stops every
  lower loader from starting, and — because the response is returned whole — it
  also bypasses buffer commit and metadata resolution, discarding the header
  and cookie writes buffered at that same level. A short-circuit
  (`response.redirect()`, `response.notFound()`) commits its own level's buffer
  inclusively and is the right choice when those writes should survive; a throw
  discards the throwing level's buffer and commits only the levels above it.

- **Catch-all page routes are documented as unsupported.** `[...slug].page.tsx`
  does not do what it looks like: filesystem routing recognizes only `[name]` as
  a dynamic segment, so `[...slug]` is taken as a **literal** segment and derives
  the path `/docs/[...slug]` and the name `docs.[...slug]` — reachable only at
  the literal URL `/docs/%5B...slug%5D`. ⚠ **Nothing warns about it**: no build
  error, no dev warning, no refusal, just a page that answers a URL nobody will
  request. A real catch-all is deferred; until then use a terminal wildcard with
  an explicit route (`route = { path: "/docs/*" }`). This entry records the gap,
  it does not close it.

- **`src/web` is the only page root.** A per-module `src/app/<module>/web/`
  tree is no longer discovered, walked, or installed as a page root by either
  `warlock dev` or `warlock build`. Move any page, layout, or root file that
  lived under `src/app/<module>/web/` into `src/web/` (a subdirectory is
  fine — it still contributes a route segment the same way).

### Fixed

- **A custom `404.page.tsx` loader no longer executes.** The not-found page
  still registers and renders its real module namespace, but its request
  triple omits the page loader in both development and production. A missing
  URL therefore cannot trigger application data work, redirect, or fail a
  second time through the fallback itself.

  Precisely what is skipped, because "the 404 page doesn't run loaders" is a
  useful shorthand and not the whole rule: only the **page-level `loader`** is
  omitted. The real module namespace is still used, so `register()` runs and
  the component renders normally, and the page's **middleware still runs**.
  Layout loaders don't run because this page has an empty layout chain by
  construction, not because loaders are disabled on it. And the **`root.tsx`
  App loader does still run** on a 404 request — keep it cheap, and make sure
  it tolerates a request that matched nothing.

## 5.1.0

> **Upgrade if you installed 5.0.0, 5.0.1 or 5.0.2.** React did not execute at all in
> a published install of any of them — see the first entry under _Fixed_. Every
> interactive page shipped on those versions was inert in the browser.

### Added

- **`404.page.tsx`** — an app-owned not-found page. It renders only when `text/html`
  is explicitly present in the request's `Accept` header, so an unmatched `/api/...`
  path still returns the JSON 404 an API client expects rather than a document. It
  renders with no layouts: discovery reports an empty layout chain for this page only,
  so the client hydration registry matches what the server has always rendered instead
  of wrapping a failure page in chrome that can itself throw or need data. Ordinary
  pages beside it keep their full layout chain, and nested-layout refusal on its path
  is unchanged.
- **`export const metadata` is typed (`PageMetadata`) and checked at build time.** An
  unannotated object literal with a misspelled key — `{ tittle: "x" }` — now fails the
  build, naming the file, the line and the offending key. It previously typechecked as
  a plain object and was silently ignored at runtime.
- **Fast Refresh in dev now applies only when an edit is confined to component
  bodies.** Any module-level change — an import, a module-level declaration, or any
  server export, `metadata` included — forces a full page reload instead of a stale hot
  update; a JSX-only edit still hot-updates in place with component state intact.

### Changed

- **`warlock dev` now refuses a `*.page.tsx` that exports no route**, throwing
  `MissingRouteExportError` and naming the file. It previously 404'd silently, so a
  missing `export const route` looked like a routing bug at request time. This matches
  what `warlock build` already did — dev and build now reject the same file.

### Removed

- **A false comment shipped in 5.0.0 through 5.0.2** claiming that a page's route is
  derived from its file location. No such derivation has ever existed in this package;
  the route comes from the page's `route` export and nothing else. The comment is gone
  from the scaffold emitted by `warlock add web`, but **every app scaffolded on 5.0.0,
  5.0.1 or 5.0.2 still carries it in its own source** — delete it by hand.

### Fixed

- **React did not run at all in published installs of 5.0.0 through 5.0.2.** The dev
  Vite server served `react-dom/client` as raw CJS, so `hydrateRoot` did not exist and
  the hydration module threw while being parsed. This one defect is the cause of all
  four symptoms reported against those versions: `useState` never updated, Fast Refresh
  never ran, metadata never refreshed, and `<Link>` fell back to a full page reload.
  Fixed by declaring the React entries in the dev server's `optimizeDeps` so they are
  pre-bundled to ESM before the browser asks for them. This is not a hydration
  _improvement_ — hydration did not happen.
- **The browser was loading two copies of every `@warlock.js/web` client module.**
  Module-level state (context, the navigation runtime) existed twice, so a value written
  through one copy was invisible to the component reading the other.

## 5.0.2 - 2026-08-25

### Fixed

- **`<Head/>` read an empty document context under SSR.** The connector now sets
  `ssr.noExternal: ["@warlock.js/web"]` in `web-connector.ts`. Without it the server
  loaded two instances of this package — one externalised, one bundled — so the context
  the renderer wrote to was not the one `<Head/>` read from. A published 5.0.1 install
  that returned 500 on a page request returns 200 after this fix.

## 5.0.1 - 2026-08-25

### Changed

- Narrowed the `vite` peer dependency to `">=7.3.5 <8"`, so a consumer resolving vite
  for this package cannot land on a version outside the range it is built against.

### Fixed

- Internal: a test in `gate-b-secrets.spec.ts` depended on the ambient `NODE_ENV` and
  failed depending on how the suite was invoked. No runtime behaviour changed.

## 5.0.0 - 2026-08-25

**First published release.**

### Added

- SSR React pages with hydration, client navigation, route metadata, shared data, and Vite integration.

### Changed

- The hydration runtime is packaged as its own public entry, and production/dev route wiring now resolves the packaged client manifest and stylesheets.

## 4.16.0

**First published release.** The package existed in the monorepo but was absent
from the release registry, so it had never reached npm.

### Added

- SSR React pages served by the Warlock HTTP server. A page route is an ordinary
  Warlock route whose handler renders React instead of returning JSON.
- Hydration, and client-side navigation via `<Link>` — no document reload, Back
  and Forward included.
- React Fast Refresh in `warlock dev`, including a server render that reflects
  the edit rather than the pre-edit module.
- Named links: `href(name, params, query)` validates the published route table at runtime; an unknown route name throws.
- `revalidate()` — re-run the current route's loaders after a mutation.
- MRR's navigation API mirrored by name (`navigateTo`, `navigateBack`,
  `currentRoute`, `queryString`, …) without depending on that package.
- `warlock add web` scaffolds `src/web/` and registers the connector.

### Fixed

- `metadata()` no longer runs when a loader rejected. It used to be called with
  `data: undefined` while the type promised otherwise, so a metadata function
  reading its data threw a `TypeError` that **replaced the loader's real error**
  and pointed at the wrong file.
- Validation reads the same query the loader reads. Stage 4 took `query` and
  `params` from a hand-parsed URL while `body` and `headers` came from the
  request — so `?tags=a&tags=b` reached validation as `"b"`, and a rule on
  `filter.status` never fired because validation saw a key literally named
  `filter[status]`.
- `href()` emits the query grammar core actually parses; nested objects and
  arrays are no longer destroyed by `String(value)`.
