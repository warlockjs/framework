---
name: build-budgets
description: "Configure build.budgets in warlock.config.ts, inspect per-page gzip JS/CSS and deferred assets, compare the last build, and enforce limits with warlock build --json. Use for client bundle size regressions and CI transfer-size gates. For field metrics use web measure-web-vitals."
---

# Client build budgets

```ts title="warlock.config.ts"
import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  build: {
    budgets: {
      page: { js: "150kb", css: "50kb" },
      pages: { "/admin/**": { js: "220kb" } },
      mode: "error",
    },
  },
});
```

Run `npx warlock build` for the sorted table, or `npx warlock build --json`
for `{ success, budgets, error? }`. Progress goes to stderr in JSON mode.
`budgets` contains `version: 1`, `compression: "gzip"`,
`moduleCompression: "gzip"`, `moduleSizeNote`, `floor`, `pages`, `violations`
and `build`. API-only builds report an empty page list.

Page limits cover the hydration entry, page, layouts, root, setup registrations
and error boundary, plus their transitive static imports. Files are counted once
per page and gzipped individually. Dynamic imports beyond those required roots
are reported separately and do not consume the budget. Shared files count in
each page's first visit. This measures emitted JS/CSS, not HTML, fonts or images.

A limit is an absolute size string or a margin over the lightest route, which
resolves at every build to that route's first-visit total of the same type plus
the margin, so the limit follows the shared baseline instead of drifting as it
grows:

```ts title="warlock.config.ts"
import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  build: {
    budgets: {
      page: { js: { overLightestRoute: "25kb" }, css: "50kb" },
      pages: { "/admin/**": { js: "220kb" } },
    },
  },
});
```

Each type is measured on its own; the report records the measured `floor` and
each page's resolved `limit`. Mix the two forms freely.

`pages` keys match route paths with `*` (within a segment), `**` (across
segments), or `?` (one non-slash character). Defaults apply first; matching rules
merge in insertion order and the last supplied field wins. Unsupported glob
syntax fails with an actionable error. Units are case-insensitive `b`, `kb` and
`mb`, with 1024 bytes per kb; equality passes. Omitted fields are unlimited.

Existing apps without budgets receive a report only. Configured budgets default
to `mode: "error"`; `"warn"` logs violations and completes. New web projects allow
175kb JS with shadcn or 200kb with Mantine, and 50kb CSS with either kit. A failure names the page, limit, actual size and
the ten largest modules. Module sizes are gzip bytes — each module's rendered
code gzipped on its own — so they read against the budget in the same unit.
Compression is not additive, so a page's modules can add up to more than the
page total: read them as a ranking, not an exact share
(`moduleCompression: "gzip"`, `moduleSizeNote`). Reports from before 5.69.0
hold raw rendered bytes and carry neither field.

The successful build stores `build-budgets.json` in `build.outdir` (normally
`dist`), stamped `build: { status: "passed", at }`. Preserve that directory
before rebuilding to obtain deltas. A failed build rolls back to the previous
artifact, and `build-budgets.json` rolls back with it — it describes what is in
`dist`. The failed attempt is written beside it as `build-budgets.failed.json`
(`status: "failed"` with the first line of the error), which is where to look
for the pages that failed; a build that passes deletes it. A first build that
fails leaves no `dist`, so read `--json` there. A report marked `failed` is
never used as a delta baseline. Changing output directories or deleting dist
starts a fresh baseline; new routes display no delta. Vite's private
`client/.vite/budget-modules.json` contains the full module attribution.

## Investigate a route

After `npx warlock build`, run `npx warlock performance.analyze --page "/products/:id"`.
Use the recorded route pattern or page source. Omit the filter for the whole app.
Use `--failed` to investigate a rejected build and `--json` for automation.
Check the outcome timestamp. Compare successful-visit assets, fallback-inclusive
budget totals and the top modules. Treat standalone module sizes as a ranking.
HTML-only savings assume every framework interaction can be removed. Verify that
assumption, then rebuild and measure. Relative JS limits use the lightest hydrated
page or zero for an entirely HTML-only site. Payload figures cover only the route
table and translations. Trace actual loader time and response size separately.

## Compare a build with runtime measurements

Use `npx warlock performance.analyze --page "/products/:id" --traces timings.jsonl --json`.
Supply one JSON object, an array or one object per line. Match the build's route
pattern or page source path exactly. Export a small allowlist from your tracing
hooks. Omit query text, bindings, concrete URLs, cookies, headers and payloads.

```jsonl
{"route":"/products/:id","durationMs":95,"phases":[{"name":"loader","durationMs":61,"attrs":{"level":"page"}},{"name":"page.cache","durationMs":1,"attrs":{"status":"miss"}}],"queries":[{"durationMs":52}]}
{"route":"/products/:id","hydrationMs":74}
```

The report shows counts and nearest-rank p75 and p95 in milliseconds for each
observed phase, individual query and browser measurement. Avoid double-counting
a query as both a phase and a query. Spans can overlap. A row is a sample and
may contain only browser data. Use the `warlock.hydration` User Timing duration
for the initial navigation root commit. Measure islands and delayed controls
separately. Compare like traffic and check actual downloads for island pages
because a dynamic import registry can include widgets absent from a given page.
