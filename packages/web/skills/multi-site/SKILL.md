---
name: multi-site
description: "Configure one @warlock.js/web app to serve several fixed-host and resolver-selected sites from `src/web/$sites/<name>/`: separate roots, `web.sites`, `web.resolveHost`, `resolveCache`, `basePath`, `unknownHost`, and `request.site`. Use for: marketing plus dashboard domains, white-label tenant domains, or tenant admin under a host path. Not this package → API host restrictions and middleware: @warlock.js/core; tenant query scoping: @warlock.js/cascade; per-tenant theme rendering: the `multi-theme` topic."
---

# One app, multiple sites

Use `web.sites` when one Web deployment needs separate documents and route tables by host. This is opt-in; without it, the normal single `src/web/root.tsx` layout remains unchanged.

## 1. Give every site a folder and root

```text
src/web/
  $sites/
    landing/root.tsx
    landing/index.page.tsx
    platform/root.tsx
    tenant/root.tsx
    tenantAdmin/root.tsx
  components/
```

The folder name is the site key, and neither `$sites` nor the site folder appears in URLs. Each configured site folder needs its own `root.tsx`; it also holds that site's 404, forbidden and error pages and routes. Shared components can live outside `$sites`, but pages cannot. Do not leave a top-level `src/web/root.tsx` in multi-site mode.

## 2. Declare fixed and dynamic sites

```ts title="src/config/web.ts"
import { findTenantDomain } from "app/tenants/services/tenant.service";
import type { WebConfigurations } from "@warlock.js/web";

const web: WebConfigurations = {
  sites: {
    landing: {
      hosts: ["estates.app", "www.estates.app"],
      localeRouting: { strategy: "prefix-except-default" },
    },
    platform: { hosts: ["app.estates.app"] },
    tenant: { dynamic: true, localeRouting: {} },
    tenantAdmin: { dynamic: true, basePath: "/admin" },
  },
  resolveHost: async ({ host, request }) => {
    const domain = await findTenantDomain(host);
    if (!domain) return null;
    return {
      site: domain.type === "dashboard" ? "tenantAdmin" : "tenant",
      key: String(domain.tenantId),
      indexable: domain.tenant.isPublic,
      shared: { theme: domain.tenant.theme },
    };
  },
  resolveCache: { ttl: 60 },
  unknownHost: "not-found",
  tlsAsk: "/.well-known/warlock/domain",
};

export default web;
```

Upgrade: move each `src/web/(group)` site folder to `src/web/$sites/<key>` and delete `pages` from `web.sites`. Fixed `hosts` are exact lowercase hostnames without ports; list `www` separately. A site uses either `hosts` or `dynamic: true`, never both. The exact listed host is selected before the resolver is called.

## 3. Keep resolver identity deliberate

`resolveHost` receives a normalized `{ host, request }` and returns `{ site, key, indexable?, shared? } | null`. Its `site` must name a dynamic site. `null` is a 404; a throw is a 500. `key` partitions tenant state and cache identity, so use a durable tenant identifier rather than a display name.

`resolveCache.ttl` is measured in seconds and caches by host only. It is disabled by default because a resolver that reads cookies or headers cannot be safely shared across visitors. Enable it only for host-only lookup results. `resolveCache.negativeTtl` (seconds, default `ttl`; `0` never remembers) shortens the memory of hosts the resolver answered `null` for, so a host added at runtime resolves sooner. `resolveCache.maxEntries` (default `10_000`) bounds how many hosts are remembered (expired first, then least recently used); a host over 253 characters never reaches the resolver.

`basePath` selects a site below a path prefix; the longest matching prefix wins. `unknownHost` is `"not-found"` by default, or may name a configured fallback site. During development use hosts such as `acme.localhost:2030`. `warlock dev` answers only `localhost`, `*.localhost`, IP addresses, fixed sites' `hosts` and `web.devAllowedHosts` (default none; `".tenant.test"` also matches subdomains) — list dynamic tenants' dev hosts there, or they get a 403 "Blocked request" whose text names `web.devAllowedHosts`. `devAllowedHosts: true` disables the host check (DNS-rebinding exposure; avoid).

`localeRouting` on a site replaces global `web.localeRouting`; omit it to inherit, and use `{}` to disable it for one site. Locale codes and the default locale still come from `app.localeCodes` and `app.localeCode`, unless the site narrows them: `localeRouting: { strategy, locales: ["en", "ar"], defaultLocale: "en" }` (type `SiteLocaleRouting`) makes the site serve only that subset of `app.localeCodes`. Prefix routes, the not-found locale pin and route `locales.json` checks (in development, the build and the production start) use the site's set, and a `?locale=`, cookie or header value outside it is answered in the site's default. A code outside `app.localeCodes`, or a `defaultLocale` outside `locales`, stops boot with an error naming the site; without the options a site behaves as before.

## 4. Read the result in a page handler

```ts title="src/web/example.setup.ts"
import { loadTenant } from "app/tenants/services/tenant.service";
import type { PageLoaderContext } from "@warlock.js/web";

export async function loader({ site }: PageLoaderContext<undefined, undefined>) {
  if (!site?.tenantKey) return { tenant: null };
  return { site: site.key, tenant: await loadTenant(site.tenantKey) };
}
```

`ctx.site` is a `PageSite`, available in loaders and actions in multi-site mode. It has `key`, `host`, `basePath`, and `tenantKey` for a resolver-selected site. The resolver's `shared` fields merge into the regular shared payload before page middleware; use that for a theme hand-off, then follow `multi-theme` for rendering and CSS.

## 5. Route and error rules

Same paths in different sites are valid. Generated route names always get the site-key prefix (`landing.pricing`, `tenant.listings.show`), while explicit names are global. `href()` returns an absolute URL across sites; a dynamic target requires `{ $host: "tenant.example" }`, used only as its origin. `siteUrl()` returns the current origin plus the site's `basePath`.

```ts
const tenantListing = href("tenant.listings.show", { $host: "acme.estates.app", id: "42" });
const originAndMount = siteUrl();
```

`<Link to="platform.home">` and `navigateTo()` take the same names; a link to another site loads that site in full. `src/config/web.ts` may import the resolver from `app/...`: `warlock build` resolves the alias when it reads `web.sites`.

A site may carry its own `fonts` (same list shape as `web.fonts`). It replaces `web.fonts` for that site, never concatenated; `fonts: []` gives the site no fonts, and a site without `fonts` keeps `web.fonts`. The build prepares each distinct list once, sites with identical lists share one stylesheet and a shared font file is emitted once, and each request links and preloads only its own site's faces (fixed and dynamic sites alike; the page cache is already keyed by site). `web.fontStylesheet.inlineMaxBytes` applies per site, so a small site's stylesheet is inlined while a larger site's stays linked. A non-array `fonts` fails boot with `SITE_FONTS_INVALID`. See the `use-web-fonts` skill.

A site (and a `resolveHost` result) may carry `robots`, merged over `web.robots` for that host (`groups`/`extra` replaced whole). With sitemap and robots enabled, `/sitemap.xml` and `/robots.txt` are selected per site. A dynamic site is indexable only when its resolver result says `indexable: true`; otherwise its sitemap is a 404 and robots disallows crawling. Set `web.tlsAsk` to expose Caddy's domain check endpoint; it requires `web.sites` and permits configured fixed hosts or domains claimed by `resolveHost`. It is public by default (`tlsAskAllow: "any"`); set `tlsAskAllow: "loopback"` when Caddy runs on the same machine, `"private"` for a private network, or a list of exact caller IPs — other callers get 403. Each site's sitemap is reused for `web.sitemap.regenerateEvery` (5 minutes when unset) with an `ETag`. Page sitemap suppliers receive `{ site, tenantKey, shared }`: a dynamic site's supplier must filter its rows by `tenantKey`, or every tenant's sitemap lists every tenant's URLs.

```caddyfile
{
  on_demand_tls {
    ask http://127.0.0.1:<port>/.well-known/warlock/domain
  }
}
```

Boot fails for an unassigned page, a `$sites` folder without a matching `web.sites` entry, a configured site whose `$sites/<name>` folder is missing, a missing site root, overlapping fixed host plus base path, a page shadowing an `src/app` route, or inconsistent dynamic/resolver configuration. Page cache entries are partitioned by site and tenant key. Fix the declared ownership rather than depending on route order.

Out of scope: path- or session-selected tenants, sharing a root between sites, cross-site prefetch, API host scoping, and automatic Cascade query scoping.

## Read the page graph from tooling

A tool that needs each page's site, setup file and layout chain calls `discoverPageGraph` from `@warlock.js/web/build` with `appRoot` and the `web.sites` config, and filters the pages with `type` equal to `"page"`. `layout.tsx` files come back in `layouts`, outermost first, the same chain the build uses. `layoutChainFor` computes one page's chain. It only reads files and starts nothing. Import it lazily, never from page modules.

## Route dictionaries across sites

A `locales.json` inside a site folder reaches only that site's pages. A `locales.json` above the site folders (`src/web/locales.json`, `src/web/$sites/locales.json`) reaches every page of every site and is merged before the site's own dictionaries. Each key is declared in one `locales.json` in the whole app, so put keys shared by several sites in a dictionary above the site folders instead of repeating them. The build warns about a `locales.json` that applies to no page; move it next to or above the pages that use it.

## Example support files

The sample data below makes the example runnable. Replace it with the app's persistence or domain service when integrating.

```ts title="src/app/tenants/services/tenant.service.ts"
const tenant = { id: "demo", isPublic: true, theme: "light" };

export async function findTenantDomain(host: string) {
  return host === "demo.example.com" ? { type: "site", tenantId: tenant.id, tenant } : null;
}

export async function loadTenant(id: string) {
  return id === tenant.id ? tenant : null;
}
```
