---
name: use-localization
description: 'Multi-locale translations via `groupedTranslations` (declare keys), `t()` (look up; always use it in app code, never `request.t()`), `request.getLocaleCode()` (detect locale from headers/query), `getLocalized` (pick the right value from a localized-array column). Triggers: `groupedTranslations`, `t`, `request.t`, `request.trans`, `request.transFrom`, `request.getLocaleCode`, `request.setLocaleCode`, `getLocalized`; "add a translation key", "resolve a localized error message", "detect request locale", "pick the right per-locale column value"; typical import `import { t, getLocalized } from "@warlock.js/core"`. Skip: resource output — the `define-resource` topic; module scaffold — the `create-module` topic; competing libs `i18next`, `react-intl`, raw `@mongez/localization`.'
---

# Warlock — translate keys + pick localized values

Two related but distinct jobs:

1. **Translation keys** — string identifiers like `"products.notFound"` mapped to per-locale strings (`en`, `ar`, ...). Used for error messages, response copy, anything that needs to render differently per locale.
2. **Localized columns** — a model column that stores `[{ localeCode: "en", value: "Hello" }, { localeCode: "ar", value: "مرحبا" }]`. Used for content that varies by locale (product names, article titles).

Both pivot on **the request's locale** — auto-detected from headers / query string, defaulting to a config value.

## The shape

Core keeps a translations revision that web's production page delivery reads to refresh its memoised dictionaries. `groupedTranslations`, `extend` and `setTranslationsList` move it whether they are imported from `@warlock.js/core` or `@mongez/localization` (core listens to the library's `translations` change event); call `bumpTranslationsRevision()` only for changes the library cannot report; `getTranslationsRevision()` reads the current number.

```ts
// 1. Declare keys (auto-loaded from src/app/<module>/utils/locales.json)
import { groupedTranslations } from "@mongez/localization";

groupedTranslations("products", {
  notFound: { en: "Product not found", ar: "المنتج غير موجود" },
  created: { en: "Product created", ar: "تم إنشاء المنتج" },
});

// 2. Look up in a controller / service
import { t } from "@warlock.js/core";

throw new ResourceNotFoundError(t("products.notFound"));
return response.success({ message: t("products.created") });

// 3. Pick a value from a localized-array column
import { getLocalized } from "@warlock.js/core";

const name = getLocalized(product.get("name_translations"));
// → reads the current request's locale, returns the matching value
```

## Declaring translations — module `locales.json`

Prefer a data-only dictionary in `src/app/<module>/utils/locales.json`. The
module folder is its default group, so this example registers
`products.notFound`; a root `$group` string replaces that group when a module
needs a different namespace. The module loader validates the strict JSON
shape, flattens nested keys, and rejects duplicate ownership. Do not import the
file yourself.

```json title="src/app/products/utils/locales.json"
{
  "notFound": { "en": "Product not found", "ar": "المنتج غير موجود" },
  "errors": { "outOfStock": { "en": "Product out of stock", "ar": "المنتج غير متوفر" } }
}
```

### Split a busy module into per-feature files

A module's dictionary grows with every feature, and one shared JSON file is where
parallel work collides. Put each feature's keys in
`src/app/<module>/utils/locales/<feature>.json` instead (or beside
`locales.json`). Every file of the module is merged into the one translation
registry when it loads, in `warlock dev`, `warlock build` and test workers, and
the per-page translation tables of `@warlock.js/web` are built from that merged
registry.

```json title="src/app/products/utils/locales/reviews.json"
{
  "reviewAdded": { "en": "Review added", "ar": "تمت إضافة التقييم" }
}
```

- The module name is the default group, so this registers `products.reviewAdded`;
  a root `$group` string picks another group.
- A key may live in one file only. Two files that define the same key fail at
  load and name both files.
- Only `utils/locales.json` and `utils/locales/<feature>.json` (one level deep)
  are loaded.

### Locales the app does not configure

A locale in `locales.json` that `app.localeCodes` does not list is ignored
instead of failing the build, with one `WL1010` process warning per file. It
names the file, each ignored locale code and the number of entries that carried
it. Add the locale to `app.localeCodes` or delete its text from that file.

### Every key needs every configured locale

`npx warlock check` reports `WL9105` for each key that lacks one of the
configured locales, naming the file and the key. The configured locales are
`localeCodes` in `src/config/app.ts`; set `"localeCodes": ["en", "ar"]` in
`.warlock-check.json` to override them. The rule is skipped when neither names
any. Boot fails on the same gap, so this moves the error into the pull request.

### `utils/locales.ts` is deprecated

`utils/locales.ts` with `groupedTranslations` still loads but is deprecated and
will be removed in v6, not before. The dev server and `warlock build` warn and
name every such file, and `warlock doctor` lists them under `WL9101`. Run
`warlock doctor --fix` to move a file that only holds one literal
`groupedTranslations` call into the module's `locales.json`, or into
`locales/legacy.json` when `locales.json` already exists and shares no key with
it. A file with computed keys or other code stays and is reported as manual.

### Legacy `groupedTranslations`

Only for an app that has not migrated. Every module owns its translation namespace under `src/app/<module>/utils/locales.ts`. The file is auto-loaded at boot — you don't import it from anywhere; the framework picks it up via the module loader.

```ts title="src/app/products/utils/locales.ts"
import { groupedTranslations } from "@mongez/localization";

groupedTranslations("products", {
  notFound: { en: "Product not found", ar: "المنتج غير موجود" },
  outOfStock: { en: "Product out of stock", ar: "المنتج غير متوفر" },
  created: { en: "Product created", ar: "تم إنشاء المنتج" },
  updated: { en: "Product updated", ar: "تم تحديث المنتج" },
  deleted: { en: "Product deleted", ar: "تم حذف المنتج" },
});
```

The first arg is the **group name** (matches the module's URL slug by convention). Lookup keys are dot-joined: `products.notFound`, `products.created`. Within a group, every key needs the same locale set — if you ship `en` for `notFound`, ship it for everything else too.

You can also import `groupedTranslations` from `@warlock.js/core` (it's re-exported). Both imports work; the project's seed file uses `@mongez/localization` directly. Either is fine.

### Placeholders

```ts
groupedTranslations("products", {
  outOfStock: {
    en: "Product :name is out of stock (current: :count)",
    ar: "المنتج :name غير متوفر (الكمية: :count)",
  },
});

// Lookup:
t("products.outOfStock", { name: "Pen", count: 0 });
// → "Product Pen is out of stock (current: 0)"
```

Placeholders use the `:name` syntax. The lookup helper substitutes them from the second argument.

## Looking up translations — always `t()`

**Rule: app code translates with `t()` from `@warlock.js/core`.** It works everywhere: controllers, services, page and layout loaders, `metadata`, events and jobs. It returns a `string`.

```ts
import { t } from "@warlock.js/core";

t("products.notFound");
t("products.outOfStock", { name: "Pen", count: 0 });
```

- Inside a request (a controller or a page loader) it uses the request's locale. In a page it first checks the route's `locales.json` snapshot, then falls back to module translations (`groupedTranslations` or module `locales.json`).
- Outside a request (jobs, CLI) it uses the configured default locale.
- `request.t()` / `request.trans()` are the per-request binding that `t()` delegates to. Don't call them in app code: `t()` gives the same result without threading `request` through services.
- Don't wrap it in `String(...)`; it is already typed `string`.

### Web `useTrans()` key checking

When an app uses `@warlock.js/web`, `warlock dev` writes `.warlock/typings/translations.d.ts` from module `locales.json` dictionaries and literal `groupedTranslations("group", { key: ... })` registrations. It augments web's `TranslationKeyRegistry`, so `useTrans()("products.notFound")` is checked against registered keys and a typo fails TypeScript. Before the generated file exists, `useTrans()` accepts `string` for a non-breaking first boot. Dynamic TypeScript groups/keys and placeholders are not inferred.

The page-translation scanner (which keys a page ships, `WL9104` in `warlock check`) reads `trans`, `transX` and `transFrom` by name, and `t` only where it is bound to a translator: `const t = useTrans()`, `import { t } from "@warlock.js/core"`, or a parameter typed `Translate`. A local `const t = (x) => …` or a callback parameter named `t` is not a lookup; `node_modules` and `*.min.*` files are skipped.

`useTrans()` now works correctly across hydration (5.15.0): the hydration
payload ships a `translations` key with the active locale's keywords, and
`@warlock.js/web` registers them into this same lookup table before the
client hydrates — see the `write-the-root` topic of the `warlock-js-web` skill's "`useTrans()`
survives hydration" section for the failure this fixed.

### Locale on a specific lookup

```ts
request.transFrom("ar", "products.notFound");
// → "المنتج غير موجود" regardless of request's actual locale
```

Use when you want a value in a specific locale — e.g. sending a notification to a user whose preferred locale differs from the current request's.

## Locale detection — `request.getLocaleCode()`

The framework reads the locale from the incoming request in this order:

1. **`locale` query string param**.
2. **`warlock.locale-preference` cookie** (only when its value is in `app.localeCodes`).
3. **`locale` header** (outranks the `locale` cookie).
4. **`locale` cookie**.
5. **Default** — `config.key("app.localeCode")` falling back to `"en"`. A value outside a declared `app.localeCodes` counts as absent.

```ts
const locale = request.getLocaleCode();
// → "en" | "ar" | whatever the caller asked for
```

Configure the default:

```ts title="src/config/app.ts"
export default {
  localeCode: "en", // app-wide default
  // ...
};
```

### Setting the locale programmatically

```ts
request.setLocaleCode("ar");
```

After this, every `t(...)` and `getLocalized(...)` in the same request returns Arabic. Useful for user-preference overrides (e.g. "this user has set their language to ar in their profile — switch the request's locale on auth").

### Remembering the visitor's choice — `response.setLocale()`

```ts
response.setLocale("ar"); // every later request from this browser
```

Writes the `locale` cookie (`HttpOnly`, `http.cookies.options` applies) and the `warlock.locale-preference` cookie (the one `changeLocaleCode()` writes), both on `Path=/` for `web.localePreference.maxAge` seconds (default one year). The preference outranks the `locale` header and cookie. Never write or clear these cookies by name. A locale outside `app.localeCodes` throws `UnknownLocaleError`.

## Localized columns — `getLocalized`

When a column stores per-locale values as an array:

```ts
// Schema (Seal):
name_translations: (v.array(
  v.object({
    localeCode: v.string(), // "en", "ar", ...
    value: v.string(),
  }),
),
  // Stored row (DB):
  {
    name_translations: [
      { localeCode: "en", value: "Hello World" },
      { localeCode: "ar", value: "مرحبا" },
    ],
  });
```

Pick the right one for the current request:

```ts
import { getLocalized } from "@warlock.js/core";

const name = getLocalized(product.get("name_translations"));
// → "Hello World" if request locale is "en"
// → "مرحبا" if request locale is "ar"
```

### Signature

```ts
getLocalized(
  values: LocalizedObject[],
  localeCode?: string,
  key = "value",
): unknown;
```

- **`values`** — the localized-array column.
- **`localeCode`** _(optional)_ — pin to a specific locale. Defaults to the current request's locale (reads via `useRequestStore()`).
- **`key`** _(default `"value"`)_ — which property of the matched entry to return. Use a different key if your localized objects store the value under a different name.

```ts
const slug = getLocalized(product.get("slug_translations"), undefined, "value");
const tagline = getLocalized(product.get("name_translations"), "fr"); // force French
```

### Use inside a resource for clean per-locale responses

```ts title="src/app/products/resources/product.resource.ts"
import { defineResource, getLocalized } from "@warlock.js/core";

export const ProductResource = defineResource({
  schema: {
    id: "string",
    name: function (_value, resource) {
      return getLocalized(resource.get("name_translations"));
    },
    description: function (_value, resource) {
      return getLocalized(resource.get("description_translations"));
    },
  },
});
```

The `localized` cast (`name: "localized"`) handles the common case directly — reach for a `getLocalized` resolver only when the stored key differs from the output key or you need a fallback.

The wire response always returns the right locale string — no caller-side branching needed.

## Patterns

### Translated error in a service

```ts title="src/app/products/services/get-product.service.ts"
import { ResourceNotFoundError, t } from "@warlock.js/core";
import { productsRepository } from "../repositories/products.repository";

export async function getProductService(id: string) {
  const product = await productsRepository.find(id);
  if (!product) throw new ResourceNotFoundError(t("products.notFound"));
  return product;
}
```

The error's message is locale-aware — the `inject-request-context` middleware catches the error and the response carries the translated string.

### Translated response message in a controller

```ts
import { type GuardedRequestHandler } from "app/auth/requests/guarded.request";
import { type CreateProductSchema } from "../schema/create-product.schema";
import { createProductService } from "../services/create-product.service";
import { t } from "@warlock.js/core";

export const createProductController: GuardedRequestHandler<CreateProductSchema> = async ({
  request,
  response,
}) => {
  const product = await createProductService(request.validated());
  return response.success({
    message: t("products.created"),
    product,
  });
};
```

### Per-locale product names with a localized column

```ts
import { v } from "@warlock.js/seal";

export const productSchema = v.object({
  // ...
  name_translations: v.array(
    v.object({
      localeCode: v.string(),
      value: v.string(),
    }),
  ),
  // ...
});

// Create:
await Product.create({
  name_translations: [
    { localeCode: "en", value: "Pen" },
    { localeCode: "ar", value: "قلم" },
  ],
});

// Read (via a resource that uses getLocalized):
// → response includes "name": "Pen" for en, "قلم" for ar
```

### Caller overrides locale via query string

```bash
GET /products/42?locale=ar
```

`request.getLocaleCode()` returns `"ar"` — every `t(...)` and resource-output `getLocalized` returns Arabic. No app code changes required.

## Gotchas

- **Locales files are auto-loaded — don't import them.** `src/app/<module>/utils/locales.json` is picked up by the module loader on boot. Importing legacy `locales.ts` manually causes double-registration warnings.
- **Group names should match module URL slugs.** `groupedTranslations("products", ...)` for the `/products` module. Mismatch breaks the convention but doesn't throw.
- **Every key needs every locale.** If a key is missing for the active locale, the lookup falls back to the key string itself (`"products.notFound"` literally appears in the response). Always ship all locales together when adding a key.
- **`t()` outside a request uses the global default.** `Application.environment === "test"` or background jobs without a request context get the configured `app.localeCode`, not whatever the most recent request used.
- **`getLocalized` returns `undefined` if no entry matches.** Empty `name_translations` arrays, missing-locale arrays, or `undefined` columns all surface as `undefined`. Check at the read site or set a default in the resource: `getLocalized(values) ?? "n/a"`.
- **`request.getLocaleCode()` populates `_locale` on first read.** The second call returns the cached value. Calling `setLocaleCode` after the first read overrides cleanly.
- **The `t()` helper is exported from `@warlock.js/core`.** Don't import `trans` from `@mongez/localization` directly inside controllers/services — `t()` adds request-context awareness on top.
- **Placeholders are case-sensitive.** `:name` does NOT match `:Name`. The translation string must spell the placeholder exactly as you pass it.

## See also

- The `send-response` topic — error helpers that pair with translated messages (`response.notFound({ error: t("...") })`).
- The `define-resource` topic — using `getLocalized` inside resource output for clean per-locale responses.
- The `create-module` topic — the `utils/locales.json` file is part of the generated module scaffold.
- The `warlock-conventions` topic — `utils/locales.json` is auto-loaded; the suffix is mandatory.

## Route-owned web translations (5.17)

`locales.json` applies only to descendant pages on its physical `src/web` ancestor chain. Its optional `$group` overrides the namespace; otherwise the physical directory supplies it, omitting `(group)` and `[param]` segments. Root `src/web/locales.json` has no implicit prefix. Nested objects flatten to dotted keys, and all duplicate flattened key ownership is rejected, including matching ancestor/child declarations.

```json
{
  "$group": "account",
  "title": { "en": "Account", "ar": "Arabic account" },
  "actions": { "save": { "en": "Save", "ar": "Arabic save" } }
}
```

This produces `account.title` and `account.actions.save`. Keep every leaf complete for the configured locale list. The page pipeline selects an immutable snapshot for its route source and locale. `useTrans()` and `t()` use that snapshot; a missing scoped key returns the key itself. With no route-locales manifest, the existing global `@mongez/localization` registry remains the legacy fallback path.

When a route-locales snapshot applies, `t()` (through the request binding) and `request.transFrom(locale, key, placeholders?)` resolve through it; without one, they retain the existing global-registry behavior. The underlying `transFromKeywords(locale, keywords, key, placeholders?, converter?)` is supplied by `@mongez/localization` 3.5.0. Error pages rebind to their own snapshot, while framework fallback uses the app/root snapshot. Development HMR add/edit/delete publishes a new snapshot, and the snapshot revision keeps page-cache entries from reusing old JSON. Generated `.warlock` typings contain the flattened route keys; do not maintain a second handwritten key union.

## Module dictionaries in tests and setup files

`setupTest()` registers every module's `utils/locales.json` and `utils/locales/*.json` for integration tests, and, since 5.60, for `setupTest({ mode: "unit", importModule })` too, so translated text renders instead of bare keys. A setup that does not call `setupTest()` (a custom unit-project `setupFiles` entry, an email preview harness) registers them itself with `loadTestLocales()` from `@warlock.js/core/tests`; it resolves to a function that removes them again:

```ts
import { loadTestLocales } from "@warlock.js/core/tests";

const unload = await loadTestLocales(); // optional root, defaults to process.cwd()
```

## Worker dictionaries and owned runtime resources

The generated `src/test-setup.ts` calls:

```ts
await setupTest({ importModule: (file) => import(file) });
```

`setupTest()` reads `src/app/*/utils/locales.json` after configuration in each
Vitest worker. Server translation helpers therefore see all configured locales
without manual registration. Invalid dictionaries fail setup. `teardownTest()`
unregisters those dictionaries; legacy executable locale files still require
explicit imports in worker setup.

Global HTTP fixtures should use `await startHttpTestServer({ port: 0, web: false })`
for API-only suites and `await stopHttpTestServer()` in teardown. Stop releases
connectors and the file runtime's loader channel, queued work, watchers, health
workers, and registered module cleanup hooks, including after partial startup.
A Node loader registration is process-scoped; its message channel is closed at
teardown. Module-owned timers/listeners must register their cleanup hooks.

## Translation keys in pages (5.36)

`warlock check` reports `WL9104` when a page renders a translation key computed at runtime (`trans(key)` with no static prefix, or a translator passed on as a value). Such a page ships every translation group. The report gives the file, line and key text of each site. A plain `config.translations` array only adds keys and does not lift the fallback: one dynamic site anywhere in the page's graph (page, layouts, root, error pages) still ships every group, so rewrite the lookup with a literal key or a static-prefix template (``trans(`statuses.${s}`)``). When the key set really is closed, declare it exhaustive in the setup file, `config.translations = { keys: ["client.*", "errors.title"], exhaustive: true }`: the declared keys cover every computed lookup in that page's graph, the page ships the statically found keys plus the declared ones, and the build no longer reports it as dynamic. It covers the page whose setup file declares it, or the pages under the layout or root that declares it; an error or forbidden page's declaration covers only the error pages, never other pages. A bare string literal ships only a key of that exact name (and its plural variants), never a group; hooks should call `useTrans()` themselves rather than receive `t`, and a name imported from a non-translator (`import { translateCopy as t }`) is not a translator. The `web` skill `localize-pages` covers the browser side.

The declaration's type is `TranslationDeclaration`, and `readTranslationDeclaration(file, text)` reads it from a setup file statically.

The analysis behind this (`analyzePageTranslationUsage`) keeps one scan per source file, shared by every page and reused while the file's stamp (modification time, change time, size and inode) is unchanged, so a second page sharing a layout reads only its own files and a save re-reads only the saved file, even one that keeps its size and modification time. `resetTranslationScanCache()` drops every cached scan.
