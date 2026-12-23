---
name: localize-pages
description: 'Define route-owned `locales.json` dictionaries for SSR pages, use `useTrans()` and `useChangeLocaleCode()`, choose the locale URL strategy with `web.localeRouting.strategy` (`none`, `prefix`, `prefix-except-default`), build an en/ar page with a locale switcher, and maintain generated route translation key types. Triggers: `locales.json`, `$group`, `useTrans`, `useChangeLocaleCode`, `localeRouting`, `route translations`, `TranslationKeyRegistry`, `transFromKeywords`; "translate a page", "page-local copy", "route locale JSON", "switch locale", "/ar/ URL prefix", "language switcher". Skip: global module translations and localized database columns — the `use-localization` topic of the `warlock-js-core` skill.'
---

# Warlock — localize pages with route-owned JSON

Put `locales.json` under `src/web`. The build discovers it, validates every configured locale, and projects only the dictionaries belonging to each route.

## Define copy

```json title="src/web/account/locales.json"
{
  "$group": "account",
  "title": { "en": "Account", "ar": "Account (Arabic)" },
  "actions": { "save": { "en": "Save", "ar": "Save (Arabic)" } }
}
```

Every leaf is an object containing string values for every `app.localeCodes` entry. A leaf cannot mix locale strings with nested objects. JSON keys cannot contain dots; nesting becomes dotted lookup keys.

`$group` is optional and valid only at the root. It overrides the file namespace. Without it, the physical directory below `src/web` supplies the namespace, omitting group `(private)` and parameter `[id]` directories. Thus `src/web/account/[id]/locales.json` contributes `account.*`, while `src/web/locales.json` has no implicit prefix.

```tsx
import { useTrans } from "@warlock.js/web";

export default function AccountPage() {
  const t = useTrans();
  return <button>{t("account.actions.save")}</button>;
}
```

## Shared tables and page pruning (5.36)

A page ships only the translations its client code can reach. The groups
every page uses (default `app` and `common`, the first segment of a key) are
emitted once per locale as a content-hashed, immutable JSON file and preloaded
by the document. Hydration waits for that file, so the first render has every
key.

Module dictionaries from core count too: `src/app/<module>/utils/locales.json`
and every `utils/locales/<feature>.json` are merged into the registry before
the tables are built, so a key in a per-feature file is shared, pruned and typed
exactly like one in `locales.json`.

The build finds each page's keys by reading its client module graph: the page,
its layouts, the root, error pages and the components they import. Literal
keys, static-prefix templates (``trans(`statuses.${s}`)`` ships `statuses.*`)
and module constants are resolved. Any other key-shaped string literal in those
modules (dotted words, no spaces) that equals a key also ships, wherever it is
written: a constant, an object mapping names to keys, a prop or an argument to a
helper. Such a literal names one key, never a group: `export const site = "client"`
does not ship `client.*`. A literal that ends in a dot (`"statuses."`) is a prefix.
A key that another route folder's `locales.json` owns ships to a page whose code names it (a literal, a static prefix or a `config.translations` entry); only the named keys are added, and a computed key must be declared.
A key used with `count` is stored as variants
(`items_one`, `items_other`, ...) and the call names the base, `t("cart.items",
{ count })`; naming the base ships every variant. A key built at run time that
no literal names falls back to every group, and `warlock check` reports it as
`WL9104` with the file, line and key text; the build log prints one line per
affected page with its inline translation size and each cause (a translator
passed to a helper included).
A plain `config.translations` array only adds keys; it does not resolve a computed
lookup. The key is accepted in the `config` of a page, a layout and the root (in the module or its setup file). One dynamic site anywhere in the page's graph (page, layouts, root, error
pages) still ships every group, so fix the site itself (a literal key or a
static-prefix template). Use a declaration for keys the analysis cannot see, such
as ones read from data:

```ts title="src/web/orders/index.setup.ts"
export const config = {
  route: "/orders",
  translations: ["statuses.*", "members.title"],
};
```

When the keys a computed lookup can reach are a closed set you can list, declare
the list exhaustive. The declared keys then cover every computed lookup in that
page's graph (a shared layout's included): the page ships the keys found in code
plus the declared ones, is not dynamic, and the build log does not list its
computed lookups. A declaration covers the page whose own setup file declares it,
and the pages under a layout or the root whose setup file declares it; an error or
forbidden page's declaration covers only the error pages, never other pages.
`exhaustive: false` or omitting it behaves like the plain array;
any other shape is refused with an error naming the setup file. A page whose files
cannot be read or parsed still ships every group.

```ts title="src/web/signin/index.setup.ts"
export const config = {
  translations: { keys: ["client.*", "errors.title"], exhaustive: true },
};
```

A site or page that has no translations at all (a single-language marketing site,
a landing page with its copy in the markup) declares an empty exhaustive list, so
the page is not treated as dynamic: an app-wide fallback (a translator passed on
as a value, a computed lookup the analysis cannot resolve) no longer makes it ship
every shared group, and the build log stops listing its lookups:

```ts title="src/web/landing/index.setup.ts"
export const config = {
  translations: { keys: [], exhaustive: true },
};
```

Put it in the root or layout setup file to cover every page under it. Declare it
only where no page under it calls `useTrans()` or `trans()`: a key it does not
list and the code does not show would be rendered as the key itself.

Matching is by name: the result of `useTrans()` under any local name, and the
names `t`, `trans`, `transX` and `transFrom` (key in the second argument). A name
imported from something that is not a translator (`import { translateCopy as t }`,
`import t from "./copy"`) is not a translator in that file; `import { trans as t }`
still is. A hook that receives `t` as a parameter is matched only by that name, so
give hooks their own `useTrans()` call instead of passing `t` in; a translator
handed on as a value (returned, stored, passed to a non-hook call such as
`show(t)`) is dynamic, but a dependency list (`useMemo(..., [t])`,
`useEffect(..., [t])`) is not.

The same applies to the global registry (`extend()` / `register()`, the
starter's default). The shared groups are copied once, when the web connector
boots, and that copy and its hash are fixed for the process. Every process of
one build serves the same table under the same name, so a rolling deploy or a
cluster never names a table another process lacks. A key a page registers later
(its `register()` runs on the first request) is not in the shared table; it
travels inline in that page's payload when the page uses it.

A browser asks for the hashed table first. On a 404 it fetches the unhashed
`/__warlock/translations/<locale>.json`, and only then retries the hashed one. The server keeps the newest `web.translations.recentTables` tables per locale (default 8, read once per process).

Use `useTrans()` under any local name. Do not pass the translator as a prop or
store it: a translator passed on as a value is treated as computed, so the page
falls back to every group. Pass the key instead, or declare it.

When a key is missing from a page's payload, development warns once with the
declaration to add and resolves the key from the full table. Production renders
the key and reports it once through `onClientError` (`kind: "translations"`).
Tune the groups and pruning with the build setting
`web({ build: { translations: { sharedGroups: ["app", "common"], prune: true } } })`.
A locale with no keys in a shared group (or `sharedGroups: []`) gets no shared table: no file, no preload link, no extra request. Development still serves the full table, which the missing-key detector reads.
Development reads the same setting. Set `prune: false` to ship every key while
you declare the rest.

## `Intl` labels and hydration

`Intl.DisplayNames`, `Intl.Collator` and `localeCompare` use the ICU data of the runtime that runs them. Node and browsers differ (region names such as Hong Kong, Macao or Palestine, and collation order), so SSR text built from them can differ from the hydrated text and React reports a hydration mismatch.

- Do not render `Intl`-derived labels or sort orders during SSR unless both sides read the same table. Use a checked-in, pre-sorted name table per locale, or compute the list in the loader and return it as page data.
- If the browser has to compute it, render it after hydration (an effect) or inside `<ClientOnly>`.
- In development the client logs the first mismatching node: element path, server text and client text.

## Scope, errors, and legacy lookups

A page receives only `locales.json` files on its physical ancestor chain. A child file can contribute additional keys for that page. A sibling cannot contribute. In multi-site mode a `locales.json` above the site folders (`src/web/locales.json`, `src/web/$sites/locales.json`) reaches every page of every site, merged before the site's own dictionaries; a site's own dictionary reaches only that site. Each key is declared in one `locales.json` in the whole app, so put keys shared by several sites in a dictionary above the site folders. The build warns about any `locales.json` that applies to no page (move it next to or above the pages that use it); the build does not fail. Current ownership validation rejects duplicate flattened keys globally, including matching ancestor/child keys; any key that conflicts with a namespace prefix also fails the build.

The server selects one immutable snapshot for route source and locale. The hydration payload contains only that locale's keywords and does not register them globally. `useTrans()` on the client and `t()` from `@warlock.js/core` on the server (loaders, `metadata`) use the same snapshot, so concurrent renders cannot leak copy. A missing scoped key returns the key itself.

In loaders and `metadata`, translate with `t()` from `@warlock.js/core`, not `request.t()`. It resolves through the route snapshot while one applies, then falls back to module translations; `request.transFrom(localeCode, keyword, placeholders?)` is there for an explicit locale. Without route-locales JSON, it keeps the legacy global-registry behavior. `@mongez/localization` 3.5.0 exposes `transFromKeywords(localeCode, keywords, keyword, placeholders?, converter?)` for callers that supply a dictionary.

Error pages rebind to their own snapshot. If rendering falls through to the framework root, it uses the app/root snapshot, keeping error metadata, rendered copy, and hydration data aligned.

## Types and HMR

`warlock generate.typings` writes flattened keys to `.warlock/typings/translations.d.ts`. Keep that generated typings path included by `tsconfig.json`. Before generation `useTrans()` accepts strings; afterwards `TranslationKeyRegistry` catches misspelled literal keys.

In development, add, edit, and delete `locales.json` normally. HMR rebuilds the manifest and publishes a new snapshot. Its revision participates in page-cache selection, so cached payloads do not retain pre-edit JSON.

The framework's locale, document and session contexts share a realm-wide registry.
When Vite reevaluates their modules after an edit, existing providers and refreshed
hooks keep the same context identity. A real listening Vite dev-server regression
fixture verifies locale and translation rendering after repeated watched edits;
its unshared-context control reproduces the outside-provider error over HTTP.
This preserves context identity, not request data: locale and translations still
come from each rendered provider. Components genuinely outside the page pipeline
continue to throw the missing-provider error.

## Change locale from a component

```tsx title="src/web/components/locale-picker.tsx"
import { useState } from "react";
import { useChangeLocaleCode } from "@warlock.js/web";

export function LocalePicker() {
  const { changeLocaleCode, isLoading } = useChangeLocaleCode();
  const [error, setError] = useState<string>();
  const switchToArabic = async () => {
    setError(undefined);
    try {
      await changeLocaleCode("ar");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Locale switch failed");
    }
  };
  return (
    <button disabled={isLoading} onClick={switchToArabic}>
      {error ?? "Arabic"}
    </button>
  );
}
```

The hook returns `{ changeLocaleCode, changeLocale, isLoading }`; `changeLocale` is the deprecated compatibility alias. A successful switch rebuilds the current page with its selected locale snapshot. A rejected or superseded switch leaves the current UI unchanged.

## Configure locale and URL strategy

Route JSON requires a default locale included in the configured set (`app.localeCode` and `app.localeCodes`):

```ts title="src/config/app.ts"
export default {
  localeCode: "en",
  localeCodes: ["en", "ar"],
};
```

The URL strategy is the config key **`web.localeRouting.strategy`**, set in `src/config/web.ts`:

```ts title="src/config/web.ts"
import type { WebConfigurations } from "@warlock.js/web";

const web: WebConfigurations = {
  localeRouting: { strategy: "prefix-except-default" },
};

export default web;
```

| `strategy`                                    | URLs                                                                                 | Locale comes from                                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `"none"` (**default** when the key is absent) | `/about` for every locale                                                            | `?locale=`, then the browser preference cookie, then the legacy server cookie, then a `locale` request header, else `app.localeCode` |
| `"prefix"`                                    | `/en/about`, `/ar/about`; a bare `/about` answers a 302 to the resolved locale's URL | the path prefix                                                                                                                      |
| `"prefix-except-default"`                     | `/about` (default locale), `/ar/about`; `/en/about` answers a 301 to `/about`        | the path prefix, else the default locale                                                                                             |

Any other value, an empty `app.localeCodes`, or an `app.localeCode` that is not in `app.localeCodes` throws a `LocaleRoutingConfigError` at boot. `warlock build` parses every `locales.json` against `app.localeCodes`, so a file boot would refuse fails the build with the same error. A multi-site app can override the strategy, and narrow the locales, per site with `sites.<key>.localeRouting` (see the `multi-site` topic). A page whose filesystem route begins with `[locale]` carries its own locale segment and cannot be combined with a non-`none` strategy (`LocaleParamRoutingConflictError` at boot). To build a locale-correct URL by hand, for a canonical link for example, use `localizedPath(path, locale?)` from `@warlock.js/web`; `<Link>` prefixes literal in-app paths itself (see the `navigate-on-the-client` topic for its `locale` prop).

The not-found page and the page for a core-level refusal (for example `/ar/public/../x`) answer in the locale a leading URL prefix names; a refusal page's `error.errorCode` is the request id.

## Worked example: an en/ar routed page with a switcher

With `app.localeCodes: ["en", "ar"]` and `strategy: "prefix-except-default"` as above, one page serves `/about` (English) and `/ar/about` (Arabic). There is no per-locale route to declare: the installers register the prefixed URLs for every page.

```json title="src/web/about/locales.json"
{
  "title": { "en": "About us", "ar": "من نحن" },
  "intro": { "en": "We build servers and pages.", "ar": "نبني الخوادم والصفحات." }
}
```

The directory (`about`) is the namespace, so the keys are `about.title` and `about.intro`.

```ts title="src/web/about/about.setup.ts"
import { type PageConfig } from "@warlock.js/web";

export const config = {
  route: { path: "/about", name: "about" },
} as const satisfies PageConfig;
```

```tsx title="src/web/about/about.page.tsx"
import { useTrans } from "@warlock.js/web";

export default function AboutPage() {
  const t = useTrans();

  return (
    <main>
      <h1>{t("about.title")}</h1>
      <p>{t("about.intro")}</p>
    </main>
  );
}
```

```tsx title="src/web/components/locale-switcher.tsx"
import { useState } from "react";
import { useChangeLocaleCode, useLocale } from "@warlock.js/web";

// Keep this list in step with app.localeCodes; the client has no export for it.
const LOCALES = [
  { code: "en", label: "English" },
  { code: "ar", label: "العربية" },
] as const;

export function LocaleSwitcher() {
  const current = useLocale();
  const { changeLocaleCode, isLoading } = useChangeLocaleCode();
  const [failed, setFailed] = useState(false);

  const switchTo = async (code: string) => {
    setFailed(false);

    try {
      await changeLocaleCode(code);
    } catch {
      setFailed(true);
    }
  };

  return (
    <div role="group" aria-label="Language">
      {LOCALES.map(({ code, label }) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={code === current}
          disabled={isLoading || code === current}
          onClick={() => switchTo(code)}
        >
          {label}
        </button>
      ))}
      {failed ? <span role="alert">Could not switch language.</span> : null}
    </div>
  );
}
```

Render `<LocaleSwitcher />` from a layout (see "Root and layout integration" below). Clicking "العربية" on `/about` re-fetches the page for the new locale, pushes `/ar/about`, and updates `<html lang dir>` when the root derives them from `useLocale()` / `useTextDirection()`. Under `prefix` and `prefix-except-default` the switch is a real URL change (`changeLocaleCode` re-prefixes the current path and keeps the query and hash); under `none` it re-fetches the current URL with `?locale=<code>` and records the choice in the browser preference cookie only once the new page is ready.

## Root and layout integration

The document root owns `<html lang>` and `dir`, and it must keep the hydrated Layout + Page subtree inside `#vessel`:

```tsx title="src/web/root.tsx"
import { Head, Scripts, useLocale, useTextDirection, type AppProps } from "@warlock.js/web";

export default function App({ children }: AppProps) {
  return (
    <html lang={useLocale()} dir={useTextDirection()}>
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

Put interactive locale controls in a layout or page beneath `#vessel`, where hydration runs:

```tsx title="src/web/account/layout.tsx"
import { LocalePicker } from "../components/locale-picker";
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <LocalePicker />
      {children}
    </>
  );
}
```

## See also

- The `navigate-on-the-client` topic: navigation, refresh, and `<Link>`'s `locale` prop.
- The `use-localization` topic of the `warlock-js-core` skill: global/module dictionaries and localized data columns.
- The `multi-site` topic: per-site `localeRouting`.
- The `build-rtl-and-mixed-direction-ui` topic: document `lang`/`dir`, logical CSS, and locale-correct dates for RTL pages.
