---
name: navigate-on-the-client
description: 'Navigate hydrated pages with `<Link>`, resolve named URLs with `href()`, use `navigateTo` / `navigateBack`, prefetch on interaction, style the active link in a navbar, render `<Link>` as your own component (`component`) or without locale prefixing (`locale`), inspect the server match with `currentRoute()`, re-fetch loaders after a mutation with `refresh()`, and read one query-string key live with `useQueryString`. Triggers: `Link`, `LinkPropsWithout`, `isRouteName`, `href`, `navigateTo`, `navigateBack`, `refresh`, `currentRoute`, `previousRoute`, `useQueryString`, `component`, `locale`; "active link", "highlight current nav item", "NavLink", "aria-current", "navigate without a reload", "link to a named route", "refresh page data", "revalidate loaders", "client-side back", "read query string in a component", "query string stale after Link navigation"; typical import `import { Link, refresh, useQueryString } from "@warlock.js/web"`. Skip: define a page route — the `create-a-page` topic; loader mechanics — the `load-page-data` topic; root hydration boundary — the `write-the-root` topic; competing routers `@mongez/react-router`, `react-router-dom`, Next navigation.'
---

# Warlock — navigate on the client

`<Link>` renders a real anchor for progressive enhancement and intercepts a plain in-app click after hydration. The server remains the only route matcher; client navigation fetches the page-data representation of the URL and swaps the Layout + Page tree. The server runs the middleware and loaders for that request but does not render the page: a loader, guard or validation failure still answers with its status and error record, while a component that throws while rendering is shown by the nearest client error boundary and reported by the client (`web.errors`, `onClientError`). The app's `error.page.tsx` and `forbidden.page.tsx` load as lazy chunks, only when a failure needs them.

Every behaviour on this page depends on hydration having mounted. See the `write-the-root` topic (section "`#vessel` is the hydration boundary").

## The shape

```tsx title="src/web/components/product-link.tsx"
import { Link } from "@warlock.js/web";

export function ProductLink({ id }: { id: string }) {
  return (
    <Link to="products.details" params={{ id }} query={{ tab: "specifications" }} prefetch>
      View product
    </Link>
  );
}
```

Route-name destinations resolve through the table published from the same page graph the server installs. Missing or extra params throw rather than producing a URL that silently 404s.

`LinkProps` is exported from the package root for a wrapper or navigation item
that accepts the same typed destination contract. Import it as a type; do not
redeclare `to`, `href`, `params`, or `query` separately:

```tsx
import { Link, type LinkProps } from "@warlock.js/web";

export function NavigationItem(props: LinkProps) {
  return <Link {...props} />;
}
```

To drop props in a wrapper, use `LinkPropsWithout<"className">`, never
`Omit<LinkProps, "className">`: `LinkProps` is a union and a plain `Omit`
collapses it, losing the required-params check. `DistributiveOmit<T, K>` is
exported for other unions.

## Link destinations

Pass exactly one destination prop:

```tsx
import { Link } from "@warlock.js/web";

export function NavigationLinks() {
  return (
    <nav>
      <Link to="products.index">Products</Link>
      <Link href="/pricing">Pricing</Link>
      <Link href="https://example.com/docs" newTab>
        External docs
      </Link>
      <Link email="sales@example.com">Email sales</Link>
      <Link tel="+201000000000">Call sales</Link>
    </nav>
  );
}
```

`to` and `href` both accept a route name or literal URL:

- A value beginning with `/` or with a URI scheme is literal and is passed through.
- Any other value is a route name and is resolved through `href()`.
- `params` and `query` apply only to route names.
- `newTab` supplies `_blank` and `noopener noreferrer` unless you provide your own `target` or `rel`.

`prefetch` fetches in-app page data on hover (after the pointer rests 65 ms; leaving earlier sends nothing), keyboard focus (at once) or a touch (at once, when the finger lands). At most two prefetch requests run at once, and one counts until its whole response is read (deferred values included); further ones queue and are dropped if the pointer leaves first. Nothing is prefetched when the browser reports Save-Data. A click during an in-flight or queued prefetch reuses that request, and a production server-rendered named link can use `modulepreload` to fetch code alongside the data without evaluating the guessed page or applying its CSS. Links without a usable hint wait for the server match. Check wasted downloads and redirects. `refresh()`, a locale change and a page action (or your own `clearPrefetchCache()`) drop cached and queued prefetches and abort the ones in the air, including responses still streaming deferred values; an evicted or expired one is aborted too. A prefetch a click has taken belongs to that navigation: a clear does not stop its deferred values. It is ignored for external, email, telephone, new-tab, and explicitly targeted links. Prefetch is best-effort and never delays the interaction.

Prefetch is tunable under `web.prefetch` in `src/config/web.ts`: `cacheLimit` (pages held, default 10), `ttl` (ms, default 30000, a staleness bound), `hoverDelay` (ms, default 65) and `maxInFlight` (open speculative requests, default 2). The server validates them on the first render (a `TypeError` naming `web.prefetch.<field>`) and sends only non-default values to the browser; the browser falls back to the defaults. The locale preference cookie written by `changeLocaleCode()` lasts one year; `web.localePreference.maxAge` (seconds, default 31536000) changes that.

Modified clicks, middle clicks, downloads, another browsing context, or an earlier `preventDefault()` remain browser-owned.

## Link props beyond the destination

Besides the destination (`to` / `href` / `email` / `tel`), `params`, `query`, `newTab` and `prefetch`, `<Link>` accepts every `<a>` attribute (`className`, `aria-*`, `onClick`, ...) plus two more:

- `component` — render something other than `<a>`: a tag name or a component. It receives the resolved `href`, the click handler and every remaining prop, so a design-system anchor keeps client-side navigation as long as it spreads what it is given onto the element it renders.
- `locale` — locale prefixing for a **literal** in-app path. `false` leaves the path exactly as written; a locale code prefixes with that code instead of the current one. It is ignored for route names, which are always localized.

```tsx title="src/web/components/links.tsx"
import { forwardRef, type AnchorHTMLAttributes } from "react";
import { Link } from "@warlock.js/web";

// Receives href + onClick from <Link>; it must put them on the element it renders.
const BrandAnchor = forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement>>(
  function BrandAnchor({ className, ...props }, ref) {
    return (
      <a ref={ref} {...props} className={["brand-anchor", className].filter(Boolean).join(" ")} />
    );
  },
);

export function Links() {
  return (
    <nav>
      {/* Your own anchor component, still a client-side navigation. */}
      <Link to="products.index" component={BrandAnchor}>
        Products
      </Link>

      {/* A path that must not get a locale prefix. */}
      <Link href="/api/catalog" locale={false}>
        Catalog JSON
      </Link>

      {/* Force a locale: "/ar/about" under a prefix strategy. */}
      <Link href="/about" locale="ar">
        Arabic
      </Link>
    </nav>
  );
}
```

`locale` only does something when `web.localeRouting.strategy` is `prefix` or `prefix-except-default` (the default is `none`, which never prefixes). The default locale stays bare under `prefix-except-default`, a path that already starts with a routed locale code is never prefixed twice, and a path ending in a file extension is treated as a file and never prefixed. See the `localize-pages` topic.

## Style the active link in a navbar

There is **no built-in active-link API**: no `NavLink`, no `isActive` prop, and no `usePathname()` / `useLocation()` / `useCurrentRoute()` hook is exported from `@warlock.js/web`. `<Link>` does not add an `active` class or `aria-current` for you. Build one from two real pieces:

1. **Server-correct (recommended): pass the matched route name down from a layout loader.** Page, layout and metadata loaders receive `route: { name, path, params }`, the page the server matched. Return `route.name` from the layout loader and the navbar renders the right item on the server, during hydration and after every client navigation (layout loaders run again for each page-data request).
2. **Client only: `currentRoute()`.** It returns what the server matched for the page on screen, but it is plain module state: `undefined` during the server render, and not a subscription (a component only sees a change when React re-renders it). Reading it directly while rendering would make the server markup (inactive) differ from the first client render (active), so gate it with `useIsClient()`.

### Server-correct: layout loader + NavLink

```tsx title="src/web/components/nav-link.tsx"
import { Link, type LinkProps } from "@warlock.js/web";

export type NavLinkProps = LinkProps & {
  /** The route name on screen, from the layout loader's `route.name`. */
  activeName: string | undefined;
  /** Match on the first dotted segment, so "products.details" lights up "products.index". */
  section?: boolean;
};

const firstSegment = (name: string) => name.split(".")[0];

export function NavLink({ activeName, section = false, className, ...link }: NavLinkProps) {
  // Route-name destinations only; a literal "/pricing" has no route name to compare.
  const target = link.to ?? link.href;
  const isActive =
    activeName !== undefined &&
    typeof target === "string" &&
    (section ? firstSegment(activeName) === firstSegment(target) : activeName === target);

  return (
    <Link
      {...link}
      className={
        [className, isActive ? "is-active" : undefined].filter(Boolean).join(" ") || undefined
      }
      aria-current={isActive ? "page" : undefined}
    />
  );
}
```

```ts title="src/web/layout.setup.ts"
import type { LayoutLoader } from "@warlock.js/web";

export const loader = (async ({ route }) => {
  return { activeName: route.name };
}) satisfies LayoutLoader;
```

```tsx title="src/web/layout.tsx"
import type { LayoutProps } from "@warlock.js/web";
import { NavLink } from "./components/nav-link";
import type { loader } from "./layout.setup";

export default function SiteLayout({ data, children }: LayoutProps<typeof loader>) {
  return (
    <>
      <nav aria-label="Main">
        <NavLink to="home" activeName={data.activeName}>
          Home
        </NavLink>
        <NavLink to="products.index" section activeName={data.activeName}>
          Products
        </NavLink>
      </nav>
      {children}
    </>
  );
}
```

`route.name` is the page's `config.route.name` (or its generated name) and is `undefined` only when the page has none, so give navbar targets explicit names. A `404.page.tsx` renders with no layout, so no navbar is drawn there.

### Client only: `currentRoute()` behind `useIsClient()`

```tsx title="src/web/components/client-nav-link.tsx"
import { Link, currentRoute, useIsClient, type LinkProps } from "@warlock.js/web";

export function ClientNavLink({ className, ...link }: LinkProps) {
  // false on the server and during hydration, true afterwards: no mismatch,
  // the active style appears right after mount.
  const isClient = useIsClient();
  const target = link.to ?? link.href;
  const isActive = isClient && typeof target === "string" && currentRoute()?.name === target;

  return (
    <Link
      {...link}
      className={
        [className, isActive ? "is-active" : undefined].filter(Boolean).join(" ") || undefined
      }
      aria-current={isActive ? "page" : undefined}
    />
  );
}
```

Do not wrap this component in `React.memo` unless a prop changes per navigation: it would not re-render and the highlight would go stale.

## Build a URL without React

`href(name, params?, query?)` is the durable primitive for redirects, headers, email bodies, and other non-component callers. It also accepts `href(name, { params, query })`:

```ts
import { apiHref, href } from "@warlock.js/web";

const productUrl = href(
  "products.details",
  { id: "42" },
  { tab: "reviews", tags: ["featured", "sale"] },
);

const productApiUrl = apiHref("products.show", {
  params: { id: "42" },
  query: { include: "reviews" },
});
```

Import `apiHref` from `@warlock.js/web` for a generated named API route. It uses
the separate `ApiRouteRegistry`, requires its path params, and serializes query
values exactly like `href()`. Object form is recognized only for objects whose
only keys are object-shaped `params` and/or `query`; therefore a positional
route-param object such as `{ params: "one", query: "two" }` is never
misread as options.

Generated declarations make known route names and parameters type-safe when
they are available. Runtime validation remains active before generation, and
unknown route names throw with the known names. Call `href()` after the route
table has been published—during a page render, event, or request—not from an
eager module initializer before boot.

## Programmatic navigation

```tsx title="src/web/components/checkout-button.tsx"
import { navigateBack, navigateTo } from "@warlock.js/web";

export function CheckoutButtons() {
  const openCheckout = () => {
    navigateTo({ name: "checkout.index", query: { step: "shipping" } });
  };

  return (
    <div>
      <button type="button" onClick={navigateBack}>
        Back
      </button>
      <button type="button" onClick={openCheckout}>
        Checkout
      </button>
    </div>
  );
}
```

`navigateTo(pathOrTarget, { replace?: boolean })` accepts a path or a `{ name, params, query }` route target. In a browser with no client runtime connected (before hydration), it falls back to a real browser navigation and returns `true`, so callers never hand-write `window.location.assign`. It returns `false` on the server, or when the runtime declines a same-origin URL. `navigateBack()` is a no-op without a browser.

## Guard against leaving a page

`routerEvents.onBeforeNavigate(listener)` (returns an unsubscribe) runs before a
`<Link>` click, `navigateTo()` or Back/Forward. The listener gets
`{ to, from, type: "link" | "navigate" | "pop" }`; return `false` or a promise of
`false` to cancel. Registration order, first `false` wins. Exported types:
`BeforeNavigateListener`, `BeforeNavigatePayload`, `BeforeNavigateType`.

`useBlocker(when, confirm?, options?)` is the component form: `when` is a
boolean or a function read per navigation (a clean form never prompts);
`confirm` is a message for `window.confirm` or a function returning
`true`/`false` or a promise of it; `{ beforeUnload: true }` also prompts on
reload and tab close. Exported types: `BlockerConfirm`, `UseBlockerOptions`.

```tsx
useBlocker(isDirty, "You have unsaved changes. Leave this page?", { beforeUnload: true });
```

Gotchas: `navigateTo()` still returns `true` for an accepted request even when a
guard later cancels it; a cancelled Back/Forward puts the old URL back as a new
history entry (cancelling Forward leaves one extra entry); same-page fragment
jumps are not guarded.

## Re-fetch after a mutation

The public primitive is `refresh()`. There is no `revalidate()` export.

```tsx title="src/web/products/delete-product-button.tsx"
import { refresh } from "@warlock.js/web";

export function DeleteProductButton({ id }: { id: string }) {
  const deleteProduct = async () => {
    const response = await fetch(`/api/products/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });

    if (!response.ok) {
      throw new Error(`Delete failed with status ${response.status}`);
    }

    const refreshed = await refresh();

    if (!refreshed) {
      window.location.reload();
    }
  };

  return (
    <button type="button" onClick={deleteProduct}>
      Delete product
    </button>
  );
}
```

`refresh()` re-fetches the current URL's App, Layout, and Page loaders and swaps fresh data without pushing history. It returns `true` only when fresh data reached the screen. On network/build failure it returns `false` and leaves the current page intact.

## Pending navigation state

Use `useIsNavigating()` for reactive pending UI. It returns the router-owned
boolean state for Link/navigation, `refresh()`, and locale changes. It is false
during SSR, has no artificial delay, and a late-mounted component reads an
already-active transition immediately. A superseded transition cannot clear the
state for its replacement.

```tsx
import { useIsNavigating } from "@warlock.js/web";
import "./navigation-progress.css";

export function NavigationProgress() {
  const isNavigating = useIsNavigating();
  return <div className={isNavigating ? "navigation-progress is-active" : "navigation-progress"} />;
}
```

## Named API routes in the page's table

`apiHref(name)` takes only names in the current page's route table, the routes its client code reaches (see the `submit-a-form` topic, "Which named routes a page can use"). It throws for any other name, and a client navigation swaps in the new page's table. Pass an explicit `path` and `method` to a `fetch` call the build cannot see, or declare the name with `config.apiRoutes`.

## Generated named-route types

Warlock writes `.warlock/typings/web-routes.d.ts` atomically after successful
route registration in development and during a Web production build. Keep
`.warlock/typings/*.d.ts` in `tsconfig.json`'s `include`. The declarations keep
page names in `PageRouteRegistry` and API names in `ApiRouteRegistry`; they are
separate maps, not a compatibility map for applications without Web.

`href()` and `<Link>` therefore retain each named route's parameter shape:
optional path parameters stay optional. A path grammar that cannot be expressed
precisely gets broad params rather than an invented type. Use
`runtimeRoute(name)` only for a genuinely runtime-discovered name, or narrow a
data-driven string with `isRouteName(name)`, which also checks it against the
published route table (`false` before the table is published).

`navigateTo` also accepts a named object, so the name and params stay
correlated:

```ts
navigateTo({ name: "products.details", params: { id: "42" } });
navigateTo({ name: "products.details", params: { id: "42" }, query: { tab: "reviews" } });
```

The existing string form remains a literal URL/path. A route declared with a
canonical uppercase method belongs to the API map for forms, not this page map.
When Web is removed, Warlock deletes only a declaration file bearing its exact
generated header, never a user-authored file at that path.

This is pending/not-pending, never percent-complete. Keep CSS in the imported
stylesheet; do not add an inline `<style>` tag. `routerEvents` remains for
analytics and post-navigation observation, but it is not a pending-state API.

This is an ordinary API mutation followed by a re-fetch. A form that belongs to the page can use a page `action` instead (the `handle-a-form-action` topic).

## Read the query string live — `useQueryString`

```tsx title="src/web/products/product-list-filters.tsx"
import { useQueryString } from "@warlock.js/web";

export function ProductListFilters() {
  const tab = useQueryString("tab");
  // Narrow before rendering: anyone can type `?tab[]=a` or `?tab[x]=1`, so the
  // hook's type says the value may not be a string.
  const active = typeof tab === "string" ? tab : "all";

  return <p>Tab: {active}</p>;
}
```

`useQueryString(key)` returns the decoded value at `key` from the current query string — a string, an array (`key[]`), or a one-level bag (`key[sub]`). **A missing key returns `undefined`, never `""`**: an absent key and a present-but-empty one (`?q=`, which parses to `""`) are different values, and there is no default-value parameter — the caller decides what "absent" means for its own UI.

**The return type is a union, and you have to narrow it.** `QueryStringValue | undefined` is not a `ReactNode`, so putting the raw value in JSX does not compile — deliberately. The URL is user input: a page expecting `?tab=specs` can be handed `?tab[]=a&tab[]=b` by anyone with an address bar, and the compiler makes you decide what that means instead of rendering `[object Object]`. Narrow with `typeof value === "string"`; do not cast it away.

It re-renders the calling component after a client navigation completes — `<Link>`, `navigateTo()`, or Back/Forward — and the value it reads changed. A `<Link>` navigation moves the URL with `pushState`/`replaceState` directly rather than firing `popstate`, so a component that only read `location.search` once would render a stale value the moment a link changed just the query string; this hook exists because of that gap.

Safe to call during SSR: it reads the search string of the request being rendered rather than returning empty, so the server's answer matches the first client render and hydration does not mismatch.

## Current and previous routes

`currentRoute()` and `previousRoute()` report route names and params sent by the server; they never re-match the browser URL.

```tsx title="src/web/components/current-product-id.tsx"
import { currentRoute, previousRoute, useIsClient } from "@warlock.js/web";

export function CurrentProductId() {
  // false on the server and during hydration: both sides render the same placeholder.
  const isClient = useIsClient();
  const current = isClient ? currentRoute() : undefined;
  const previous = isClient ? previousRoute() : undefined;

  return (
    <dl>
      <dt>Current product</dt>
      <dd>{isClient ? (current?.params?.id ?? "none") : "—"}</dd>
      <dt>Previous page</dt>
      <dd>{isClient ? (previous?.name ?? "first visit") : "—"}</dd>
    </dl>
  );
}
```

Both return `undefined` during the server render and before hydration mounts, so the example gates every read with `useIsClient()` (see the navbar recipe above). When the server must render these values, take them from the loader's `route` argument instead.

`previousRoute()` means the previously swapped page, not the previous browser-history entry. On the first page it is `undefined`.

`routerEvents` is exported and `refresh()` emits its start/end/error lifecycle today. Ordinary Link and `navigateTo` swaps are not yet wired to that emitter, so do not use it as a complete global navigation progress signal yet.

## Failure behavior

- A failed navigation falls back to a full browser load so the user still arrives.
- A failed `refresh()` keeps the current page and reports `false`; it never spends the page the user already has.
- Back/Forward uses the same data fetch and tree swap, replacing the existing history entry rather than pushing another.
- Navigating within one layout preserves layout state through React reconciliation.

## Gotchas

- **Use `refresh()`, not `revalidate()`.** `refresh` is the exported loader re-fetch primitive.
- **`navigateTo` takes a path or a `{ name, params, query }` target.** Pass the object form for a named route, as in "Programmatic navigation". Reach for `href(name, ...)` only when you need the URL string itself (a redirect header or an email body), not to navigate.
- **Pass exactly one Link destination.** Combining `to`, `href`, `email`, or `tel` throws.
- **Do not add `params` or `query` to a literal URL.** Put them in the URL itself or use a route name.
- **Do not build a client matcher.** The server's matched name and params travel in the payload.
- **Do not import `esm/hydration/index.mjs`.** Normal consumers import navigation from `@warlock.js/web`; low-level runtime contracts live at `@warlock.js/web/client/runtime`.

## Switch the locale

`useChangeLocaleCode()` returns `{ changeLocaleCode, changeLocale, isLoading }`. `changeLocale` is the same function kept for compatibility.

```tsx
import { useState } from "react";
import { useChangeLocaleCode } from "@warlock.js/web";

function LocalePicker() {
  const { changeLocaleCode, isLoading } = useChangeLocaleCode();
  const [error, setError] = useState<string>();
  const switchToArabic = async () => {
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

The switch re-fetches the current page and commits after its tree is ready. In the default strategy, the browser writes its locale preference only at that commit, so a failed or superseded switch leaves the displayed page and the next document load unchanged. Prefix and `[locale]` routes update their path as part of the successful navigation. Await the returned promise when failure handling matters.

## See also

- The `create-a-page` topic: declare route names and params.
- The `load-page-data` topic: what `refresh()` re-runs, and the `route` loader argument.
- The `use-layouts` topic: why layout state persists.
- The `write-the-root` topic: the `#vessel` swap boundary.
- The `localize-pages` topic: locale URL strategies and the locale switcher.

## Keep wrapper destinations typed and check runtime names

```tsx
import { href, isRouteName, Link, type LinkPropsWithout } from "@warlock.js/web";

export function QuietLink(props: LinkPropsWithout<"className">) {
  return <Link {...props} className="quiet" />;
}

export function knownDestination(name: string): string | undefined {
  return isRouteName(name) ? href(name) : undefined;
}
```

`isRouteName()` checks the published runtime page table. It is false before the
table exists and narrows a dynamic name for `href()`; it does not generate a
route or validate that all required parameters were supplied.

## Refresh triggers and shared shell data

Refresh lifecycle events (`onNavigating`, `onNavigated`, `onNavigationError`)
carry `reason`: `"refresh"` for an explicit `refresh()`, `"live"` for live-data
invalidation, `"poll"` for polling/reconnect catch-up, and `"focus"` for window
focus catch-up on live pages. Ordinary route navigations omit `reason`.

```ts
import { refresh, routerEvents } from "@warlock.js/web";

const stop = routerEvents.onNavigated((event) => {
  if (event.reason === "refresh") console.log("Refresh complete");
});
await refresh(); // explicit/user refresh
await refresh({ reason: "poll" }); // app-owned background revalidation
stop();
```

Background reasons bypass page caches. Built-in live updates still wait for
navigation and unsent form edits; explicit refreshes remain user requests.
`RefreshReason` and `RefreshOptions` are exported types. Filter background
reasons explicitly instead of treating every history `replace` as background.

Each successful client page/shell swap installs and recursively freezes that
payload's `shared` snapshot before rendering. Retained components using
`useShared()` subscribe to the new snapshot, including across consecutive shell
switches. Write shared values in server middleware on each request; client
writes remain refused.

## Session updates after swaps

`await refresh()` and `await changeLocaleCode("ar")` install the fetched session
projection before rendering, including a guest (`user: null` or an omitted
session). Central page/action swaps do the same. Failed or superseded requests
leave the current identity intact; a response superseded while building its tree
cannot publish its identity. Persistent components using `useUser()` observe
profile updates and sign-out without remounting.

## Avoid redundant client requests

See the `optimize-client-performance` topic for the full checklist and verification steps.

Unless the developer specifies otherwise, prefer named links, especially for
HTML-only destinations where the browser can open the document directly.
Reserve prefetching for likely destinations. Live invalidations can reuse
completed destinations with disjoint explicit tags. Include every dependency
and clear the cache after a session change outside the framework.

After a page action returns fresh loader data, check the network trace before
adding another `refresh()`. A separate API write may still require it.
For independently changing page fields, use `refresh({ keys: ["stock"] })`
with `config.refresh.keys` on the page. The exported `RefreshOptions` type
describes the request. When only one shared field matters, use
`useSharedSelector` to avoid unrelated store updates.
