---
name: optimize-ssr-performance
description: "Build and review fast Warlock SSR pages. Use for slow first bytes, cache misses, repeated queries, layout data, loader concurrency, prerendering, islands and performance.analyze runtime samples. Pair with optimize-client-performance for browser work."
---

# Optimize SSR performance

Apply the checks that fit the requested change. Confirm the installed Web and Core versions before using 5.72 features. Preserve the project's guards, response policy, accessibility and cache freshness requirements.

## Find the cost

1. Build with `npx warlock build`. Compare the same route, data, browser, network and concurrency before and after. Separate document requests from client navigation, anonymous from signed-in traffic and cold from warm caches.
2. Use the Devtools request waterfall or Core tracing hooks. Inspect middleware, query counts, loaders, `payload.build`, `payload.serialize`, shell time and stream completion. Overlapping spans cannot be summed. See `observe-page-requests`.
3. With sanitized timing samples, run `npx warlock performance.analyze --page "/products/:id" --traces timings.jsonl`. See Core's `build-budgets` for the format. Measure first byte, bytes received, hydration and interaction separately. Report before and after values with sample counts. Label unmeasured estimates.

## Change application code first

- If the root and page ask for the same product, give both the same service function. Inside an ordinary request, return `requestMemo("product:" + id, () => findProduct(id))` from that function. Import `requestMemo` from `@warlock.js/core`. Include every input that can vary within the request.
- Replace a query inside a row loop with a batched read. Inspect the query plan, select the displayed fields, bound page size and order at the database. Keep models, credentials and large collections out of `shared`. Check the serialized result.
- Await independent reads together with `Promise.all` after validation. Respect the connection pool and forward the loader's signal. Keep writes and dependencies ordered. Use `defer()` for secondary page data on a streaming hydrated page. HTML-only and server-cached documents wait for their complete result.
- Put access checks in middleware. A page's `config.loaders` overrides `web.loaders`. Use `"parallel"` only for independent app, layout and page loaders. Keep `"serial"` if one consumes another's request changes. Parallel work can already have started when an earlier loader redirects.

## Reuse work at the narrowest safe scope

- For public layout data, export `const loader = defineLayoutData(options, read)` from the layout setup. The callback receives a `LayoutDataScope` with host, locale, site and tenantKey. Both `LayoutDataOptions` fields are optional. Return serializable data using those inputs alone. No ambient request, response, redirect, deferred value or viewer state. Adjacent definitions with the same `group` start together and settle in layout order. Ordinary loaders preserve order.
- Optional layout `cache: { key: "menu-v2", ttl: 300, tags: ["menu"] }` needs a unique source key, seconds and tags. Invalidate the affected tags after committed writes with `invalidatePageCache` from `@warlock.js/web/page-cache`. Include an enclosing page cache or shared application cache in the invalidation plan. Use a shared driver for multiple workers.
- For a genuinely public page, `config.cache` can set `public: true`, `maxAge`, `serverCache: true` and `tags`. Eligible matching cold requests can share a render inside one process. Set `coalesce: false` to disable this. Set `staleWhileRevalidate` in seconds only if the page tolerates stale content. Keep background GETs side-effect free. Verify the `x-warlock-cache` status, locale and tenant isolation, authenticated bypass and invalidation. Never cache personalized HTML as public.
- For stable public URLs list literal paths and the canonical origin in `web.prerender`. The build executes the production web app. For `criticalCss: true` install `npm install -D beasties` and use `hydrate: false`. Check the `PrerenderOptions` type, use suitable build data and check the emitted HTML, assets and expiry. Publishing static files bypasses request middleware and invalidation. Keep the manifest private.

## Choose browser work

Use full hydration for app-wide interaction. Use `hydrate: false` for native documents. For a few independent widgets, combine it with `islands: true`, an `Island` per widget with `IslandProps` and a dynamic import registry in `src/web/islands.client.ts`. Check the registry and actual requests on a cold visit. Keep essential controls eager. See `optimize-client-performance` for selective hydration, splitting and refresh checks.
