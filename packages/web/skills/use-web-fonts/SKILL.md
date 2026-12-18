---
name: use-web-fonts
description: "Declare self-hosted fonts in web.fonts with metric-matched fallbacks, critical preloads and hashed immutable assets. Use for hero heading layout shifts, font-display swap, WOFF2, font variables, or fontPreload route policy."
---

# Use web fonts

Declare fonts in `src/config/web.ts` and use the generated CSS variable.
Read the existing root and font declarations before editing. Remove equivalent
handwritten `@font-face` declarations when migrating; keep unrelated CSS.

A condensed display font swapping in late reflowed a hero heading onto two
lines with the wider fallback. Preloading fetches earlier; a metric-matched
local fallback approximates both width and line height before the file arrives.

## Complete example

Prerequisite: an app with `webConnector()` installed and a licensed WOFF2
file at `src/fonts/display-regular.woff2` (font binaries are app assets).

```ts title="src/config/web.ts"
import type { WebConfigurations } from "@warlock.js/web";

export default {
  fonts: [
    {
      family: "Display",
      variable: "--font-display",
      fallback: ["Arial", "Helvetica"],
      display: "swap",
      files: [
        {
          path: "src/fonts/display-regular.woff2",
          weight: 400,
          style: "normal",
          preload: true,
          aboveFold: true,
        },
      ],
    },
  ],
} satisfies WebConfigurations;
```

```tsx title="src/web/root.tsx"
import { Head, Scripts } from "@warlock.js/web";
import type { AppProps } from "@warlock.js/web";
import "./app.css";

export default function App({ children }: AppProps) {
  return (
    <html lang="en">
      <head>
        <Head />
      </head>
      <body>
        <div id="vessel">{children}</div>
        <Scripts />
      </body>
    </html>
  );
}
```

```css title="src/web/app.css"
.hero h1 {
  font-family: var(--font-display);
  font-size: clamp(3rem, 8vw, 7rem);
  line-height: 1;
}
```

```ts title="src/web/index.setup.ts"
import type { PageConfig } from "@warlock.js/web";

export const config = {
  route: { path: "/", name: "home" },
} satisfies PageConfig;
```

```tsx title="src/web/index.page.tsx"
export default function HomePage() {
  return (
    <section className="hero">
      <h1>Make room for bold ideas</h1>
    </section>
  );
}
```

## Route policy

An optional page/layout/root `config.fontPreload: false` suppresses all font
preloads for its document; any ancestor's opt-out wins. CSS remains linked for
client navigation. For example, a route without the hero:

```ts title="src/web/about.setup.ts"
import type { PageConfig } from "@warlock.js/web";

export const config = { fontPreload: false } satisfies PageConfig;
```

```tsx title="src/web/about.page.tsx"
export default function AboutPage() {
  return <main>About this site</main>;
}
```

## Options and verification

- Preload every face the first screen paints (`preload: true`, plus
  `aboveFold: true` so development flags a missing fallback), usually the body
  and heading weights only. A preload for a face the page does not use at load
  wastes bandwidth that the LCP image needs, and a face that is not preloaded
  starts downloading only once the browser finds text that uses it. Check the initial HTML
  for one preload per critical URL.
- Paths are relative to the app root (`src/fonts/…` or `public/…`), not URLs.
- Families require unique `family` and `variable`. Each file supports `weight`
  (400 by default, or a range such as `"100 900"`), `style`, `unicodeRange`,
  `preload`, `aboveFold`, and optional equivalent TTF/OTF `metricsPath`.
- A face of a width-axis font declares `stretch` (5.74.0): a single value such
  as `"125%"` or a range such as `"75% 125%"`. The fallback's size adjustments
  are measured at that width, so a condensed or expanded face is matched against
  the fallback at its own width instead of the normal one. For a range, the
  metrics are measured at 100% clamped into the range. Measuring a width needs
  the font's `HVAR` table; a variable font with a `wdth` axis but no `HVAR`
  fails with an error naming the file, so give that face a `metricsPath` to a
  static instance at the declared width.
- `web.fontStylesheet.inlineMaxBytes` (5.74.0, bytes, default `4096`; `0` never
  inlines) inlines a small generated `@font-face` set in a `<style>` in the head,
  carrying the page's nonce, and saves one stylesheet request. A larger set stays a hashed, immutable stylesheet.
  The inline `<style>` sits in the head before the app's own stylesheets, so app
  CSS still overrides it. Set `0` to keep the linked file. With `http.csp` on,
  the file stays linked unless `style-src` (or `style-src-elem`) allows
  `'unsafe-inline'` without a nonce or hash, since the policy would block the
  inline `<style>`.
- Per-site fonts (5.76.0): in a multi-site app, `web.sites.<key>.fonts` (same
  list shape as `web.fonts`) replaces `web.fonts` for that site, never
  concatenated; `[]` gives the site no fonts and a site without `fonts` keeps
  `web.fonts`. The build calls `prepareFonts()` once per distinct list, so sites
  with identical lists share one stylesheet and a font file used by two lists is
  emitted once. Each request links and preloads only its own site's faces (fixed
  and dynamic sites; the page cache is keyed by site), and
  `web.fontStylesheet.inlineMaxBytes` applies to each site's stylesheet. In
  development a site's stylesheet is `/@warlock/fonts-<id>.css`. A non-array
  `fonts` fails boot with `SITE_FONTS_INVALID`. Rebuild after adding it: an
  older build has no per-site manifest entry, so that site gets the app-wide
  `web.fonts` and the server logs one warning per site until the rebuild.
- `display` defaults to `swap`. `fallback` accepts Arial, Helvetica, Times New
  Roman, Segoe UI, Roboto, Liberation Sans, or an array. An Arial fallback also lists local("Liberation Sans") so the same adjusted face applies on Linux. Use names from this recorded set; any other value (for example one read from JSON) fails before any font is processed with an error that names the family, the value and the supported list.
- Use the CSS variable; naming only the real family bypasses the adjusted stack.
- Inspect initial HTML: one cross-origin font preload per critical URL and
  either the inline `<style data-wl="font-css">` or a stylesheet link appear
  inside the head in development and production.
- Inspect a production font response: hashed `/assets/font-…` URL,
  `Cache-Control: public, max-age=31536000, immutable`. Unhashed public URLs
  retain their usual policy. No automatic conversion: supply WOFF2 yourself.
- Dev warnings identify TTF/OTF and critical faces missing preload/fallback.
- Metrics use Capsize's weighted Latin sample and recorded system-font data
  (MIT attribution in `src/fonts`). Width matching is approximate; test the
  actual hero at its breakpoints with an empty browser cache. Variable fonts
  use default-instance metrics, except at the width a face declares with
  `stretch`; non-Latin sampling is not implemented.
