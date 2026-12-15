---
name: use-layouts
description: 'Wrap pages with positional `layout.tsx` modules, compose literal `config.prefix`, inherited middleware, static robots, and sitemap defaults, load typed layout data with `LayoutLoader` / `LayoutProps`, and preserve layout state during client navigation. Triggers: `layout.tsx`, `prefix`, `LayoutLoader`, `LayoutProps`, `children`; "add a page layout", "share navigation between pages", "prefix page routes", "keep a layout mounted", "guard all admin pages with a layout". Skip: full-document root — the `write-the-root` topic; page route export — the `create-a-page` topic; loader and shared lifecycle — the `load-page-data` topic; competing layout systems `next/layout`, React Router outlets, Remix nested routes.'
---

# Warlock — use layouts

A positional `layout.tsx` applies to pages in its directory and descendant directories. Its default export wraps the page; `config.prefix` in `layout.setup.ts` contributes to every descendant page's effective URL.

Use `layout.setup.ts` for server configuration, loaders,
or universal `register()`. The component must not value-import the setup file.
Development detects setup add/edit/delete changes and rederives affected routes.

## Public data

In a layout setup, import `defineLayoutData` from `@warlock.js/web` and export `const loader = defineLayoutData({ group: "chrome" }, ({ locale }) => readMenu(locale))` for a pure public source. Only adjacent definitions with a matching group run together. Use an ordinary loader for request state. See `optimize-ssr-performance` for caching and invalidation.

## The shape

```ts title="src/web/products/layout.setup.ts"
import type { LayoutConfig, LayoutLoader } from "@warlock.js/web";

export const config: LayoutConfig = { prefix: "/products" };

export const loader = (async () => {
  return {
    navigation: [
      { href: "/products", label: "Products" },
      { href: "/products/new", label: "New product" },
    ],
  };
}) satisfies LayoutLoader;
```

```tsx title="src/web/products/layout.tsx"
import type { LayoutProps } from "@warlock.js/web";
import type { loader } from "./layout.setup";

export default function ProductsLayout({ data, children }: LayoutProps<typeof loader>) {
  return (
    <section>
      <nav aria-label="Products">
        {data.navigation.map((item) => (
          <a key={item.href} href={item.href}>
            {item.label}
          </a>
        ))}
      </nav>
      {children}
    </section>
  );
}
```

A page beside it can declare its path relative to the prefix:

```ts title="src/web/products/index.setup.ts"
import type { PageConfig } from "@warlock.js/web";

export const config = {
  route: { path: "/", name: "products.index" },
} as const satisfies PageConfig;
```

```tsx title="src/web/products/index.page.tsx"
export default function ProductsPage() {
  return <h1>Products</h1>;
}
```

The effective URL is `/products`. A page with `config.route.path = "/:id"` under the same layout is served at `/products/:id`.

## Prefix composition

Every positional layout on the page's directory ancestry may declare a literal `config.prefix`. Prefixes compose outermost first, then the page's own route path — never appended to the directory's own name, so a layout prefix replaces its directory's segment rather than adding to it.

```ts title="src/web/users/layout.setup.ts"
import type { LayoutConfig } from "@warlock.js/web";

export const config: LayoutConfig = { prefix: "/users" };
```

```ts title="src/web/users/account/layout.setup.ts"
import type { LayoutConfig } from "@warlock.js/web";

export const config: LayoutConfig = { prefix: "/account" };
```

```ts title="src/web/users/account/settings.setup.ts"
import type { PageConfig } from "@warlock.js/web";

export const config = {
  route: { path: "/settings", name: "users.account.settings" },
} as const satisfies PageConfig;
```

```tsx title="src/web/users/account/settings.page.tsx"
export default function SettingsPage() {
  return <h1>Account settings</h1>;
}
```

This page's effective URL is `/users/account/settings`.

Like page routes, prefixes are read statically at build time. Write `export const config: LayoutConfig = { prefix: "/account" };` directly; computed prefixes are refused.

## Rendering-layout limit

Prefix nesting does not imply wrapper nesting. Pages currently support at most one rendering layout—one `layout.tsx` with a default export—on their ancestry path.

The two prefix-only layouts above are legal because neither renders. Add a default export to at most one of them. If two layouts on the path have default exports, discovery and boot throw `NestedLayoutsNotSupportedError`, naming the page and both rendering layouts.

Non-rendering layouts may carry `config.prefix` and `config.middleware` and may nest freely. Do not delete a middleware-only authorization boundary to satisfy the rendering limit; consolidate only the default-export wrappers.

## Example: a guarded `/admin` layout

One layout guards every page under `/admin`. The `prefix` puts the subtree at `/admin`, and the layout's `middleware` runs before any descendant loader.

Prerequisite: `requireUser()` needs the page session. Wire `web.session` once in `src/config/web.ts` with `pageSession(...)` from `@warlock.js/auth`, as the `protect-a-page` topic shows. Without it nobody resolves as signed in, so every request is treated as a guest.

```ts title="src/web/admin/layout.setup.ts"
import type { LayoutConfig } from "@warlock.js/web";
import { requireUser } from "@warlock.js/web/session";

export const config: LayoutConfig = {
  prefix: "/admin",
  middleware: [requireUser({ loginPath: "/login", userType: "admin" })],
};
```

```tsx title="src/web/admin/layout.tsx"
import type { LayoutProps } from "@warlock.js/web";

export default function AdminLayout({ children }: LayoutProps) {
  return (
    <div className="admin-shell">
      <nav aria-label="Admin">{/* admin navigation */}</nav>
      {children}
    </div>
  );
}
```

```ts title="src/web/admin/dashboard.setup.ts"
import type { PageConfig } from "@warlock.js/web";

export const config = {
  route: { path: "/dashboard", name: "admin.dashboard" },
} as const satisfies PageConfig;
```

```tsx title="src/web/admin/dashboard.page.tsx"
export default function DashboardPage() {
  return <h1>Dashboard</h1>;
}
```

The page is served at `/admin/dashboard` and is guarded without declaring any middleware of its own. A guest gets a 302 to `/login?redirect=<url>`; a signed-in user whose `userType` differs gets a 403.

- **Keep `/login` outside `src/web/admin/`.** Every page below the layout is guarded, so a login page there would redirect to itself.
- **Omit the default export to guard without wrapping.** A layout with only `config` is a middleware-only boundary and does not count toward the one-rendering-layout limit.
- **Types follow the guard.** The route-types generator sees a literal `requireUser(...)` in a layout's `config.middleware` and types every page below it as guarded, so `useUser("admin.dashboard")` is non-null. See the `protect-a-page` topic for the exact rule.

## `404.page.tsx` never gets a layout

A `404.page.tsx` renders with no layouts, even when it sits in a directory with a rendering `layout.tsx` above it. Discovery reports an empty layout chain for the not-found page only, and both the client hydration registry and the production route table read from that same chain — the server renders it with no layout wrapper, and the client hydrates it the same way, with no layout of its own. A page that exists to handle failure must not depend on app chrome that can itself throw or need data.

This is scoped to the not-found page: an ordinary page in the same directory still gets its full layout chain, and nested-layout refusal on the 404's own path is still enforced exactly as it is for any other page.

`error.page.tsx` (its one error boundary) and `forbidden.page.tsx` (the page for a refused request) — the application's other special pages (the `create-a-page` topic) — are excluded from discovery's layout-chain analysis the same way: no special page has a layout chain of its own. A failure page renders inside the root and the layouts whose data was loaded; a layout with a loader whose loader did not run (a page middleware refused the request first) is left out, so the layout never receives missing data. The same holds for the page's own `ErrorBoundary` shown for that refusal.

## Why layout state persists

Client navigation rebuilds the Layout + Page element tree at the same `#vessel` position. When the next page uses the same layout component type in the same position, React reconciles it instead of remounting it. Layout state such as open menus, scroll containers, and media survives.

`refresh()` has the same property: it re-fetches loaders and swaps the page data while the layout stays mounted. Navigating to a page with a different layout component changes the tree type and remounts that wrapper.

## Loader data

`LayoutLoader` receives the full `PageContext` and its return reaches `LayoutProps<typeof loader>["data"]`. Loaders run sequentially as App, every matched layout from outermost to innermost, then Page. Each loader's return belongs only to its own component, so a layout loader still cannot read another loader's result.

Use `shared` when multiple levels need one request-derived value, and write it in middleware before loaders run. See the `load-page-data` topic.

## The client boundary

The layout component and its imports form the UI client graph. Keep `config` and `loader` in `layout.setup.ts`; the framework projects its browser-safe `register()` code to the client. `register()` runs once per module namespace on both the server and the browser. A named `ErrorBoundary` stays in the UI file. See the `create-a-page` topic.

## Inherited policy

`LayoutConfig` accepts `middleware`, static or callback `metadata`, and static
`sitemap` defaults (or `false`). `RootConfig` accepts `middleware`,
`strictMode`, and the same metadata shape. Metadata callbacks receive their own
loader data, readonly shared state, and resolved child metadata; they run only
on the server after loaders. Titles accept a string, `{ default?, template? }`,
or `{ absolute }`. A callback returns that layout's complete metadata: explicit
fields override `child.metadata`, and fields omitted from its result are not retained.
Spread `child.metadata` when retaining descendant fields:

```ts title="src/web/layout.setup.ts"
export async function loader() {
  return { workspaceName: "Acme workspace" };
}

export const config = {
  metadata: ({ data, child }) => ({
    ...child?.metadata,
    title: `${data.workspaceName} | ${child?.metadata.title ?? "Workspace"}`,
  }),
} satisfies LayoutConfig<typeof loader>;
```

The callback may override a child title; an absolute child title remains
authoritative. Static metadata defaults still merge with child metadata, and
the nearest template applies once. Layouts still do not accept page routes,
cache policy, validation, or a sitemap supplier.

## Generated identifiers

Initial hydration includes the document root, matching SSR ancestry. React
`useId()` and Mongez forms without explicit IDs remain consistent beneath a
layout, including repeated instances. Keep labels and ARIA references derived
from the same hook value; client navigation preserves mounted layout state.

## Gotchas

- **`layout.tsx` is positional.** It applies by directory ancestry; moving a page can change its layout and URL prefix together.
- **Only one layout on a path may render.** Multiple prefix/middleware-only layouts are fine; multiple default exports are not.
- **A layout prefix changes the registered URL, and overrides its directory's segment rather than adding to it.** Check the composed path, not only the page's `config.route.path`.
- **Keep `config.prefix` literal.** The build parses it without executing the module.
- **Use `LayoutProps<typeof loader>`.** Bare `LayoutProps` is for a layout with no loader and gives `data` as `undefined`.
- **Layout persistence is type-and-position based.** Changing to another layout component remounts it, as normal React reconciliation requires.

## See also

- The `create-a-page` topic: declare the page path composed after the prefix.
- The `protect-a-page` topic: `web.session`, `requireUser()` and `requireGuest()` options, and what the generator treats as a guard.
- The `write-the-root` topic: the document and `#vessel` outside the layout.
- The `load-page-data` topic: `LayoutLoader`, sequential execution, and `shared`.
- The `navigate-on-the-client` topic: client swaps and `refresh()`.
