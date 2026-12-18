---
name: optimize-client-performance
description: "Apply client performance defaults when building or reviewing SSR pages, layouts, loaders and navigation. Use for live dashboards, slow first visits, large bundles, hydration, repeated renders, duplicate requests, refresh traffic and performance.analyze."
---

# Optimize client performance on SSR pages

Use this checklist for the part of the app you are touching unless the developer opts out. Preserve the requested behavior, accessibility and project conventions. For a review, report opportunities and tradeoffs. Check the installed Web and Core versions before using the options added in 5.71.

## Choose the change that fits the page

| Symptom or task                                     | First choice                                                                                                                               | Check                                                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| An editor, chart, map or exporter dominates startup | Conditionally mount a lazy import when opened. Import only the feature or language pack used. See `render-client-only`.                    | Verify the chunk is absent on entry, then measure the first usable interaction.                       |
| A content page needs no browser state               | Consider `hydrate: false` in the page setup after checking the root, layout and page. See `create-a-page`.                                 | Test native links, forms, CSS and direct and in-app visits with JavaScript disabled where applicable. |
| An offscreen SSR section is expensive to hydrate    | Use `<Hydrate when="visible">` or `when="idle"` for low-priority work. Keep primary controls eager.                                        | Test focus, keyboard, touch and scroll before the scheduled work.                                     |
| Many components update for one shared change        | Prefer `useSharedSelector(state => state.currency)` for a declared field.                                                                  | Profile an unrelated update and a change to the selected value.                                       |
| A large list is expensive to send or scroll         | Project, filter, sort and paginate at the source. Window rows if DOM cost remains high.                                                    | Check serialized bytes, row count, focus and screen-reader access.                                    |
| Content appears late or shifts                      | Supply responsive `Image` candidates, accurate `sizes` and dimensions. Reserve `priority` for the LCP image. Leave below-fold images lazy. | Check the selected image on mobile and desktop. Size loading placeholders to match their content.     |

`Hydrate` from `@warlock.js/web` adds a div. Use it where a div is valid. Nested sections follow their outer boundary. Interaction can start hydration early. Client navigations mount new sections immediately. Static imports still download on entry. Use conditional dynamic imports to delay downloads.

For a document with isolated interactive controls, use `hydrate: false, islands: true` and register those components with `hydrateIslands` from `@warlock.js/web/client/runtime`. Each `Island` needs a matching name and a dynamic import with a default export. Use serializable public props, stable explicit IDs and independent state. Check when each script loads.

Choose HTML-only rendering only when the entire document works natively. Keep hydration for pages that rely on client hooks, interactive layouts or live updates. HTML-only pages wait for deferred data on the server. Check first-byte time and the shell timeout.

Keep selectors pure and prefer a primitive or stable branch. The default comparison is `Object.is`. Use a correct equality function for computed objects or `useShared()` for a whole snapshot. Parent renders can still update children.

## Avoid unnecessary requests and loader work

- Start independent, noncritical page data early with `defer()` on hydrated pages. Keep the primary content in the initial response. See `stream-deferred-data`.
- Trace app, layout and page loaders before trying `web.loaders = "parallel"`. This setting affects the app. Verify independence across affected routes and keep guards in middleware. Prefer `config.loaders` for one page. Ordinary layout loaders keep their order. See `optimize-ssr-performance` for grouping data sources. See `load-page-data` and `observe-page-requests`.
- Use named links, especially for HTML-only targets. Prefetch likely destinations. Declare every dependency in `config.live.tags` so completed prefetches can survive unrelated updates safely. Call `clearPrefetchCache()` after session changes outside Web.
- Check whether a page action already returned fresh loader data before adding `refresh()`. Keep any revalidation needed after an independent API write. See `navigate-on-the-client`.

## Reduce traffic on frequently updated pages

For a page loader returning a large object with an independently changing `stock` field, declare `refresh: { keys: ["stock"] }` in the page config. After a stock write, await `refresh({ keys: ["stock"] })`. On a live page with many identical results, consider `refresh: { unchanged: true }`. Both settings can share one `refresh` object.

Middleware and loaders still run. The server verifies retained data and can send a full result when another field changes, a baseline is missing or data is deferred. The client stores a serialized baseline. Measure headers, memory, serialization time and React commits alongside body bytes. Test unchanged, selected-field, unrelated-field and session changes. Keep ordinary refreshes where the additional work costs more than it saves.

## Verify the production result

For a performance investigation, record a baseline and repeat the same checks after the change. From the app directory run the following, substituting the exact route pattern or source path from the report.

```bash
npx warlock build
npx warlock performance.analyze
npx warlock performance.analyze --page "/products/:id" --json
```

Use `npx warlock performance.analyze --failed` to inspect the last failed report. Check its timestamp. Compare successful-visit gzip bytes, shared entry and additional route assets. Standalone module sizes rank candidates. Rebuild to measure actual savings. Payload estimates cover translations and the API route table. Measure real loader responses and trace timings separately. Use the Core `build-budgets` topic for CI limits.

Web already splits reusable runtime code in split builds, advertises entry and setup assets, checks literal links directly, overlaps translations with confirmed page imports and trims navigation responses. Rebuild and deploy matching server and client assets. Check that the browser reuses hashed files on a return visit after an unrelated deployment. Avoid duplicating framework preloads or adding a client route matcher.

To change the priority of the hydration `modulepreload` links `<Head />` renders, set `web.scripts.preloadPriority` (`"auto"`, `"high"` or `"low"`, read once per process) in `src/config/web.ts`, or pass `<Head preloadPriority="low" />` for one document; the prop wins. Unset, no `fetchpriority` attribute is written, exactly as before. `"low"` lets the LCP image and fonts go first but delays interactivity, so measure both. `103 Early Hints` (`web.earlyHints`) are not affected.

Compare a cold visit, a return visit, a client navigation, the first interaction and a live refresh as applicable. Keep device, network and data comparable. Report measured changes and regressions, including any cost moved to the first click. For field data, use `measure-web-vitals` to inspect p75 LCP, INP and CLS by device and route.
