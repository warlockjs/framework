import { getSessionSnapshot, installSession, type SessionPayload } from "../../session/use-user";
import type { ReactNode } from "react";
import type { HydrationDocumentPayloadSource } from "../../hydration-payload";
import { routerEvents, type RefreshReason } from "../../routing/router-events";
import { withFragmentFrom, withoutFragment } from "../../routing/url-fragment";
import { hydrateShared } from "../../shared";
import { hasIntactPageRefreshBaseline } from "../page-refresh-baseline";
import { fetchPageData } from "./fetch-page-data";
import { clearPrefetchCache, invalidatePrefetchTags } from "./prefetch";

/**
 * The page on screen, as the navigation runtime holds it.
 *
 * `routeSource` is the reason this type is not simply `{ payload, tree }`. See
 * {@link createRefresher} for what it carries and why it is separate from
 * `payload`.
 */
export type RefreshablePage = {
  /** What the tree was built from — what the document context reports. */
  payload: HydrationDocumentPayloadSource;
  /** The rendered page. */
  tree: ReactNode;
  /**
   * The payload object `current-route.ts` identifies the current ROUTE by,
   * which is the same object as `payload` after a navigation but NOT after a
   * refresh.
   */
  routeSource: HydrationDocumentPayloadSource;
};

/**
 * Everything a refresh needs that only `NavigationRoot` can provide.
 *
 * Injected rather than reached for, and kept to four members: the page on
 * screen, the swap, the tree builder, and the race counter. Everything else a
 * refresh does — the request, the shared snapshot, the address bar, the
 * lifecycle events — is this module's own and is not injected, so a test
 * exercises the real ones.
 */
export type RefreshRuntime = {
  /** The page on screen at the moment it is asked for, never a captured copy. */
  readCurrent: () => RefreshablePage;
  /** Put a page on screen. */
  writeCurrent: (page: RefreshablePage, complete?: () => void) => void;
  /** How a payload becomes a tree, with the page registry already bound. */
  buildTree: (
    payload: HydrationDocumentPayloadSource,
    /** Lets the build skip publishing shared state when this operation was overtaken. */
    isCurrent?: () => boolean,
  ) => Promise<ReactNode>;
  /**
   * Take a ticket from the navigation runtime's race counter.
   *
   * @returns `isCurrent`, a predicate that answers whether this operation is
   * still the newest one — THE SAME counter navigations take their tickets
   * from, so a refresh and a navigation can overtake each other and neither
   * is blind to it. `signal` is aborted the moment something newer claims the
   * next ticket; it is handed to `fetchPageData` purely to stop wasted work
   * sooner — `isCurrent()` remains the one thing that decides which response
   * wins, abort or no abort.
   */
  /**
   * Write a URL to the address bar through the runtime, so its committed URL
   * and active history-entry key stay in step with what the browser holds.
   * `push` mints a fresh entry key; `replace` keeps the current entry's.
   */
  commitUrl?: (url: string, mode: "push" | "replace") => void;
  claimTicket: () => {
    isCurrent: () => boolean;
    signal: AbortSignal;
    /** Internal completion for the pending-navigation snapshot. */
    complete?: () => void;
  };
};

/** Options for refreshing the currently visible page. */
export type RefreshOptions = {
  reason?: RefreshReason;
  /** Top-level page data keys to refresh, when the route has opted them in. */
  keys?: readonly string[];
};
export type Refresher = (options?: RefreshOptions) => Promise<boolean>;

/**
 * A refresh is a "replace" as far as history and its listeners are concerned:
 * no entry is pushed, and one may be replaced when the server redirects.
 */
const REFRESH_MODE = "replace" as const;

/**
 * Build the runtime's refresher.
 *
 * Called by `NavigationRoot`, which connects the result with
 * {@link connectRefresher}. Not part of the public surface — a caller holding
 * its own refresher would be refreshing a page it does not own.
 *
 * ## The `routeSource` decision, which lives here
 *
 * `recordCurrentRoute` (`current-route.ts`) recognises a route by its payload
 * OBJECT IDENTITY: one swap is one payload object, which is what keeps a
 * StrictMode double render from counting as a navigation. A refresh breaks that
 * assumption on its own, because it produces a brand new payload object for the
 * page already on screen — so recording it would shift `previousRoute()` to the
 * page the user is currently looking at, and a "back to where I came from" link
 * would point at itself.
 *
 * So a refresh that came back as the SAME entry carries the previous
 * `routeSource` forward untouched: the fresh payload renders, and the route
 * does not move, because it did not. A refresh that came back as a DIFFERENT
 * entry — a session expiring into `/login` is the ordinary cause — is a real
 * move the server made, and is recorded as one; anything else would leave
 * `currentRoute()` naming a page that is no longer on screen.
 *
 * Comparing `name` here is not route matching (canon `9c8f878b`): both names
 * were decided by the server's router and merely travelled here. Nothing in
 * this file looks at a path.
 */
export function createRefresher(runtime: RefreshRuntime, liveGuard?: () => boolean): Refresher {
  return async (options) => {
    const reason = options?.reason ?? (liveGuard ? "live" : "refresh");
    // Not merely defensive: `refresh()` is importable from a universal module,
    // so a component can call it during the server render. There is no page on
    // screen to refresh there, and no address bar to read one from.
    if (typeof window === "undefined") return false;
    if (liveGuard && !liveGuard()) return false;

    // The address bar IS the current route's URL — the runtime has already put
    // the resolved URL there — so there is no second copy to drift from it.
    const url = window.location.href;
    const initial = runtime.readCurrent();
    const initialSession = getSessionSnapshot();
    const live = liveGuard !== undefined || reason !== "refresh" || options?.keys !== undefined;
    const previousSession = (initial.payload.session as SessionPayload)?.user ?? null;
    const { isCurrent, signal, complete } = runtime.claimTicket();
    let completionWaitsForCommit = false;

    try {
      routerEvents.emitNavigating({ url, mode: REFRESH_MODE, reason });

      let result = await fetchPageData(url, signal, {
        live,
        refresh:
          live && initialSession === previousSession
            ? { previous: initial.payload, keys: options?.keys }
            : undefined,
      });

      // Superseded, and silently: this is the answer to a question the user
      // stopped asking. Not an error, and not an event — the operation that
      // overtook this one emits its own outcome. Covers `result.type ===
      // "aborted"` too, which `isCurrent()` catches on its own — the ticket,
      // not the abort, is what actually decided this.
      const canApply = () =>
        isCurrent() &&
        withoutFragment(window.location.href) === withoutFragment(url) &&
        runtime.readCurrent().payload === initial.payload &&
        getSessionSnapshot() === initialSession &&
        (!liveGuard || liveGuard());
      let tree: ReactNode;
      for (;;) {
        if (!canApply() || result.type === "aborted") return false;

        if (result.type === "hard-navigate") {
          const error = new Error(`Warlock refresh failed: ${result.reason}`);
          console.warn("Warlock refresh could not re-fetch the current page:", result.reason);
          routerEvents.emitNavigationError({ url, mode: REFRESH_MODE, reason, error });
          return false;
        }

        const { payload, partial, unchanged } = result;
        if (unchanged) {
          if (!hasIntactPageRefreshBaseline(payload)) {
            result = await fetchPageData(url, signal, { live });
            continue;
          }
          routerEvents.emitNavigated({ url, resolvedUrl: result.url, mode: REFRESH_MODE, reason });
          return true;
        }

        try {
          tree = await runtime.buildTree(payload, canApply);
        } catch (error) {
          if (!canApply()) return false;
          if (partial && !hasIntactPageRefreshBaseline(payload)) {
            result = await fetchPageData(url, signal, { live });
            continue;
          }
          console.warn("Warlock refresh could not build the page tree:", error);
          routerEvents.emitNavigationError({ url, mode: REFRESH_MODE, reason, error });
          return false;
        }

        if (!canApply()) return false;
        if (!partial || hasIntactPageRefreshBaseline(payload)) break;
        // A partial reply can become unsafe while the page modules load.
        // Keep the ticket and request the complete representation once.
        result = await fetchPageData(url, signal, { live });
      }

      // Shared state BEFORE the render that consumes it, exactly as a navigation
      // does it — a refresh can carry a changed locale or a changed user too.
      installSession(result.payload.session);
      hydrateShared(result.payload.shared);
      const tags = result.payload.live?.tags;
      if (result.partial && reason === "live" && tags !== undefined) invalidatePrefetchTags(tags);
      else clearPrefetchCache();

      const previous = runtime.readCurrent();
      const sameEntry = result.payload.name === previous.payload.name;

      /*
      Only when the server actually moved us — `result.url` is the absolute URL
      the response came from and `url` came from the address bar, so they differ
      only when a redirect was followed. REPLACE even then: a refresh is not a
      destination, and pushing would make Back need two presses to leave a page
      the user never chose to visit twice.

      Keyed on the URL, not on `sameEntry`: the address bar's job is to name the
      URL on screen, and a redirect that stayed within one route entry
      (`?page=2` collapsing to `?page=1`) has still changed it.
    */
      // The address bar may carry a `#fragment` that `response.url` never does:
      // compare without it, and write the destination WITH it, so a refresh on
      // `/docs#install` neither strips the hash nor wipes the entry's state.
      if (result.url !== withoutFragment(url)) {
        const destination = withFragmentFrom(result.url, url);

        if (runtime.commitUrl) runtime.commitUrl(destination, "replace");
        else window.history.replaceState(window.history.state, "", destination);
      }

      runtime.writeCurrent(
        {
          payload: result.payload,
          tree,
          routeSource: sameEntry ? previous.routeSource : result.payload,
        },
        complete,
      );
      completionWaitsForCommit = true;

      routerEvents.emitNavigated({ url, resolvedUrl: result.url, mode: REFRESH_MODE, reason });

      return true;
    } finally {
      if (!completionWaitsForCommit) complete?.();
    }
  };
}

let connected: Refresher | undefined;

/**
 * Installed by the navigation runtime at mount, and torn down with `undefined`.
 *
 * The same seam shape as `routing/navigator.ts`, and for the same reason:
 * {@link refresh} is universal and must not import the client runtime, so the
 * runtime registers itself instead.
 *
 * @returns the previous refresher, so a caller that installs one can restore
 * what was there.
 */
export function connectRefresher(next: Refresher | undefined): Refresher | undefined {
  const previous = connected;

  connected = next;

  return previous;
}

/**
 * Re-fetch the current route's data and re-render the page with it.
 *
 * What you call after a mutation — a normal POST to your API, then this — to
 * put the server's new truth on screen without a full reload. The layout stays
 * mounted, so scroll position, open menus and playing media survive.
 *
 * Pass `{ keys: ["stock"] }` to request only selected page loader fields
 * on a route with `config.refresh.keys`.
 *
 * ## It cannot cost you the page
 *
 * If the request fails — offline, a 500, a proxy answering HTML — the page on
 * screen is left exactly as it was and `false` comes back. There is no reload
 * and no error screen. Subscribe to `routerEvents.onNavigationError` to show
 * the user something.
 *
 * ```ts
 * await api.post("/products", form);
 *
 * if (!(await refresh())) toast.error("Could not reload the list.");
 * ```
 *
 * @returns `true` when fresh data is on screen or the server confirmed it was
 * already current. `false` when nothing was
 * applied: no client runtime is connected (a server render, or before
 * hydration), the re-fetch failed, or a navigation overtook the refresh. Safe
 * to call in any of those — it never throws.
 */
export function refresh(): Promise<boolean>;
export function refresh(options: RefreshOptions): Promise<boolean>;
export async function refresh(options?: RefreshOptions): Promise<boolean> {
  if (!connected) return false;

  return connected(options);
}
