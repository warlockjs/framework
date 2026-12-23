/**
 * The page handler, as a named seam.
 *
 * This is the request handler `installPageRoutes` used to inline into its
 * `router.get(...)` call (`install-page-routes.ts:236-275` before this
 * extraction; the pre-extraction copy is `scratchpad/install-page-routes.ts.orig`).
 * The behaviour is unchanged, byte for byte — what changes is that it is now
 * a named, exported, independently constructible function instead of a closure
 * over eight ambient bindings of `installPageRoutes`.
 *
 * WHY IT TAKES `loadModule` AND NOT A `ViteDevServer`: loading a module is the
 * only capability the handler ever needed, and the two runtimes answer it
 * differently — dev goes through Vite's SSR graph
 * (`vite.ssrLoadModule`, `install-page-routes.ts:207`), production reads the
 * already-built page manifest (`page-manifest.ts`). Taking "how to load a
 * module" as an INPUT is what lets the same handler serve both, and what lets
 * a test construct it with a plain async function — no Vite, no dev server, no
 * `app/` directory on disk.
 *
 * Scope: this file creates a seam and nothing else. It does not implement
 * `type: "page"` routing, HTML error pages, or any other new capability.
 */
import { stringify } from "devalue";
import { LIVE_PAGE_REQUEST_HEADER } from "../live-page-data";
import {
  buildTracingContext,
  config,
  container,
  dispatchPhase,
  isTracingEnabled,
  Response,
  type FastifyInstance,
  type HttpContext,
} from "@warlock.js/core";

import {
  DATA_RESPONSE_CONTENT_TYPE,
  isDataRequest,
  WARLOCK_DATA_REQUEST_HEADER,
  WARLOCK_DOCUMENT_RESPONSE_HEADER,
} from "../routing/data-request";
import { guardActionOrigin } from "./action-origin-guard";
import { isCrawlerRequest } from "./detect-crawler";
import { registerModules, type RegisterableModuleNamespace } from "../register-modules";
import { applyResponseCacheFloor } from "./response-cache-floor";
import type { PageCacheOptIn } from "../routing/route-identity";
import { withNamedWildcardParam } from "../routing/mixed-route-segment";
import type { RequestStylesheetUrlResolver } from "./document-stylesheet-urls";
import { resolveAuthCookieName } from "./auth-cookie-name";
import { frameworkDefaultNotFoundDocument } from "./not-found-page";
import { looksAuthenticated } from "./page-cache-eligibility";
import { hasCookieRequiringPageCacheBypass } from "./page-cache-cookie-bypass";
import { currentPageRefresh } from "./page-cache-flight";
import { type PageCacheVariant } from "./page-cache-key";
import { pageVaryHeader } from "./page-vary-header";
import {
  currentPageErrorScope,
  tagErrorPhaseOf,
  runInPageErrorScope,
  tagErrorPhase,
  taggedErrorPhase,
} from "./page-error-scope";
import { reportServerError } from "./report-server-error";
import { pathnameFromRequest } from "./error-reporting-config";
import { ensureSetCookieCacheFloorHook, markPageResponse } from "./set-cookie-cache-floor-hook";
import { runPageMiddlewareGate } from "./execute-page-request";
import type { BufferedCookie, PageRouteEntry, PageTripleModule } from "./execute-page-request";
import { renderPageRequest, type RenderedPage } from "./render-page";
import {
  hydrationClientModulePreloadUrlsForRequest,
  hydrationClientUrlForRequest,
} from "./request-hydration-client-url";
import { ClientDisconnectedError } from "./client-disconnected-error";
import { NDJSON_CONTENT_TYPE } from "./write-deferred-ndjson-response";
import { earlyHintLinks, sendEarlyHints } from "./early-hints";
import { applyCommit } from "./page-route-handler/apply-commit";
import { resolvePageCacheHitOrMiss } from "./page-route-handler/serve-page-cache-hit";
import { storePageCacheAfterRender } from "./page-route-handler/store-page-cache-after-render";
import { sendPageDataResponse } from "./page-route-handler/send-page-data-response";
import { pageRefreshGeneration } from "./page-refresh-response";
import { writePageFailureResponse } from "./page-route-handler/write-page-failure-response";
import { assertSafeRedirectUrl } from "../routing/safe-redirect-url";
import { normalizePageModule } from "./normalize-page-module";

declare module "@warlock.js/core" {
  interface RequestLocals {
    /**
     * Set by this file's route handler, on every page-route response
     * (document and data representations alike) — never inferred from URL
     * shape or content-type. `set-cookie-cache-floor-hook.ts`'s `onSend` hook
     * reads this to scope its effect to page responses only.
     */
    isPageResponse?: boolean;
  }
}
import type { ErrorPageModuleLoader } from "./error-page";
import type { RouteTranslationsResolver } from "./route-translations";
import { bindRequestRouteTranslations } from "./request-route-translations";
import type { PagePayloadBudget } from "./page-manifest";
import type { NamedApiRouteRegistry } from "./dev-client-api-route-names";

/**
 * Raised when a page route handler is constructed WITHOUT an `httpServer`
 * option AND the framework container has no `"http.server"` binding either —
 * i.e. there is no way, deliberate or ambient, to register the `Set-Cookie`
 * cache-floor hook. `container.get("http.server")` (`core/src/container/index.ts`)
 * is a bare `Map.get` that TypeScript types as always returning a
 * `FastifyInstance`, so a silently-missing binding used to read as "no
 * server" and skip the hook with no signal at all. This throws instead of
 * repeating that mistake. To fix: register `http.server` in the container
 * before this factory runs (the ordinary `HttpConnector.boot()` path), or —
 * if this handler genuinely has no server on purpose, such as a unit test —
 * pass `httpServer: undefined` explicitly to say so.
 */
export class MissingHttpServerForPageRouteError extends Error {
  public constructor() {
    super(
      'createPageRouteHandler: no "httpServer" option was supplied and the container has no ' +
        '"http.server" binding, so the Set-Cookie cache-floor hook on page responses cannot be ' +
        "registered. Register `http.server` in the container before this factory runs, or pass " +
        "`httpServer: undefined` explicitly if this handler is meant to have no server.",
    );
    this.name = "MissingHttpServerForPageRouteError";
  }
}

/**
 * Replay ONE committed cookie through core's own `Response.cookie()` — the
 * same serializer every ordinary controller's cookie goes through, so there
 * is nothing here for a second implementation to drift from. Passed in
 * (`applyBufferedCookie` option, below) rather than imported at the call site
 * so this file stays free of anything Vite-shaped. Exported for tests: this
 * is the only production implementation of the cookie commit.
 */
export function defaultApplyBufferedCookie(response: Response, cookie: BufferedCookie): void {
  if (cookie.clear) {
    response.clearCookie(cookie.name, cookie.options ?? {});
    return;
  }

  response.cookie(cookie.name, cookie.value as never, cookie.options ?? {});
}

/**
 * How the handler obtains a page/layout/app module, by the same id
 * (`appFile`/`layoutFile`/`pageFile`) the caller registered it under. In dev
 * this is `moduleId => vite.ssrLoadModule(moduleId)`; the connector already
 * owns the dev/prod split, so the handler never learns which one it got.
 */
export type PageModuleLoader = ((moduleId: string) => Promise<unknown>) & {
  /**
   * Set by loaders over modules that are already in memory and never change
   * (the production manifest): the module for `moduleId` without a promise, or
   * `undefined` when unknown. The handler then loads without awaiting and keeps
   * the layout chain its installer resolved.
   */
  peek?: (moduleId: string) => unknown;
};

export type PageRouteHandlerOptions = {
  /** App root for declared development font files. */
  appRoot?: string;
  /** The composed, registered route path — `composeRoutePath`'s output. */
  path: string;
  /** The resolved route name; shared namespace with API routes. */
  name: string;
  /** The single global app-root file, e.g. `<appSrcRoot>/web/root.tsx`. */
  appFile: string;
  /** The page module's id. */
  pageFile: string;
  /** Route-owned dictionary resolver; omitted keeps registry-backed legacy translation. */
  getRouteTranslations?: RouteTranslationsResolver;
  /** Source identity for the application's error page. */
  errorPageFile?: string;
  /** The page's own-directory `layout.tsx`, when it has one. */
  layoutFile?: string | undefined;
  loadModule: PageModuleLoader;
  /**
   * The already-normalized layout pipeline view. Installers supply this only
   * when several raw layout namespaces were composed into one slot; it must
   * not be normalized again because it is not an application module namespace.
   * A production installer returns the composed module itself (it never
   * changes, so a request has nothing to wait for); a development one returns
   * a promise, re-run per request.
   */
  loadComposedLayout?: () => PageTripleModule | Promise<PageTripleModule>;
  /** Optional lazy application `error.page.tsx` loader. Never called on success. */
  loadErrorPage?: ErrorPageModuleLoader;
  /**
   * Load the REAL layout module namespaces, outermost first, for universal
   * registration. This stays separate from `loadModule(layoutFile)` because
   * dev may answer that id with a synthetic wrapper whose middleware is the
   * composition of several layouts. That wrapper is a render-pipeline detail,
   * not a module identity, and must never enter `registerModules`' WeakSet.
   * Like `loadComposedLayout`, a production installer returns the array itself
   * and a development one a promise.
   */
  loadRegistrationLayouts?: () =>
    | readonly RegisterableModuleNamespace[]
    | Promise<readonly RegisterableModuleNamespace[]>;
  /** Serve an HTML-only page with native document navigation. */
  hydrate?: false;
  /** Browser module appended after the server-rendered document. */
  hydrationClientModuleUrl?: string;
  /** `modulepreload` URLs for the entry's own static imports (card 53f8647e). */
  hydrationClientModulePreloadUrls?: readonly string[];
  /**
   * Stylesheet URLs for this page, emitted into `<head>` so the FIRST paint is
   * styled. Absent or empty means the application has no CSS — it never means
   * a stylesheet failed to resolve, which is the build's job to report.
   */
  stylesheetUrls?: readonly string[];
  /**
   * Resolves the source modules a request declared through
   * `linkStylesheetsFor()` into stylesheet URLs — the installer's dev
   * (module graph) or production (Vite manifest) answer.
   */
  resolveRequestStylesheetUrls?: RequestStylesheetUrlResolver;
  /** Same helper `dev-error-transport.ts` exports — passed in, never imported. */
  /**
   * The named API route names this page's document may embed (see
   * `RenderPageRequestOptions.clientApiRouteNames`). Production passes the
   * build-time list; development passes a thunk that re-reads its sources.
   */
  clientApiRouteNames?: () => readonly string[];
  /** Core's real router registry the route table is read from (see `RenderPageRequestOptions.namedRouteRegistry`). */
  namedRouteRegistry?: NamedApiRouteRegistry;
  /** The inline payload budget every document of this route is checked against (see `RenderPageRequestOptions.payloadBudget`). */
  payloadBudget?: PagePayloadBudget;
  /**
   * The pattern stage 1 matches `request.path` against, when it differs from
   * the REGISTERED path. Defaults to `path`, which is right for every route
   * whose URL is its own.
   *
   * Exactly one route needs it: the not-found page, registered on the catch-all
   * `*`. `matchRoute` compares segment by segment (`./match-page-route.ts`) and
   * has no wildcard token, so a route registered as `*` matches NOTHING — the
   * pipeline reports no match and `renderPageRequest` answers `{ html: "",
   * status: 404 }`. Correct status, empty document: a 404 page that never
   * renders its own body. Handing it `requestPath => requestPath` makes the
   * requested URL the route's pattern for that one request, so the match is
   * trivially true and the page renders for the URL the visitor actually asked
   * for.
   */
  matchPath?: (requestPath: string) => string;
  /**
   * The status this route answers with when the pipeline settles on a plain
   * `200` — the not-found route's `404`, and nothing else uses it.
   *
   * Applied ONLY to `200`, never as a blanket override: a `200` from this
   * pipeline means "the document rendered and nobody objected", which for this
   * route is precisely the not-found case. Any other settled status is a real
   * outcome that the page or the boundary decided — a 500 from a failed render,
   * a redirect — and overwriting it would report a broken page as a missing one.
   */
  statusForRenderedOk?: number;
  /**
   * Exclude the page module's loader from the request triple while preserving
   * the real namespace for `register()` and rendering. Used only by the
   * catch-all 404 page: a missing URL must not run application data work or
   * turn a simple miss into a second failure path.
   */
  skipPageLoader?: boolean;
  /**
   * Forces `robots: "noindex"` onto the rendered document — see
   * `RenderPageRequestOptions.noindex`. Set only by
   * `notFoundPageHandlerOptions`.
   */
  noindex?: boolean;
  /**
   * The not-found route's OWN page handler (`notFoundPageHandlerOptions` →
   * `createPageRouteHandler`), which a FULL-DOCUMENT request hands itself to
   * when a page, layout or app loader answers `response.notFound()`. The
   * visitor then gets the exact document an unmatched URL gets — the
   * application's `404.page.tsx`, its stylesheets and head, status 404 — not a
   * second rendering of it built here.
   *
   * A getter, read per request, so dev hands over whatever not-found handler
   * its CURRENT install built — adding or deleting `404.page.tsx` is picked
   * up with the rest of the route graph. Production's getter returns the one
   * handler it built at boot.
   *
   * Absent, or returning `undefined` when the application ships no
   * `404.page.tsx`: the loader `notFound()` then answers with the framework
   * fallback (`frameworkDefaultNotFoundDocument`), again exactly as the
   * unmatched route does. Never consulted for a data request, whose 404 wire
   * is the client's cue to load the URL in full.
   */
  renderNotFound?: () => PageRouteHandler | undefined;
  /**
   * Replays one committed cookie through core's `Response.cookie()`. Defaults
   * to doing exactly that (`defaultApplyBufferedCookie`, above); injectable so
   * a caller with a different `Response` shape (or a test) can observe/replace
   * the call.
   */
  applyBufferedCookie?: (response: Response, cookie: BufferedCookie) => void;
  /**
   * The Fastify instance to register the `Set-Cookie` cache-floor `onSend`
   * hook on (`ensureSetCookieCacheFloorHook`, `set-cookie-cache-floor-hook.ts`).
   * Defaults to `container.get("http.server")` — the same instance
   * `HttpConnector` publishes during its own `boot()`, which runs before
   * `WebConnector.boot()` calls this factory. Injectable so a test can hand
   * this factory a self-contained Fastify instance it built and booted
   * itself, with no framework connector graph involved.
   */
  httpServer?: FastifyInstance;
  /**
   * This route's resolved `cache` opt-in, already validated
   * ({@link resolvePageRouteCache}) by whichever installer (dev's
   * `install-page-routes.ts` or production's
   * `install-page-routes-from-manifest.ts`) built these options — `undefined`
   * means the route declared no `cache` at all. Read by
   * `applyResponseCacheFloor` (`response-cache-floor.ts`) at the same seam
   * that applies the `Set-Cookie`/auth-derived floor, so the document and the
   * data representation can never disagree on `Cache-Control`.
   */
  cache?: PageCacheOptIn;
  /**
   * Identity of the built client this handler serves, part of its page cache
   * keys. The production installer sets it; development has none.
   */
  clientBuildId?: string;
  /**
   * `"action"` builds the POST handler for a page that declares an `action`
   * (5.21 page actions). Omitted means the ordinary GET page handler. The
   * branch itself is implemented by card A9.
   */
  mode?: "action";
};

export type PageRouteHandler = (
  context: HttpContext,
  fallback?: { readonly htmlOnly: boolean },
) => Promise<void | Response>;

/** An action reply is about one visitor's write: never shared, never stored. */
const ACTION_CACHE_CONTROL = "private, no-store";

/** The header a data-request redirect travels in (fetch cannot surface a cross-origin Location). */
const ACTION_REDIRECT_HEADER = "x-warlock-redirect";

/**
 * The action outcomes that end the request without rendering a page (5.21
 * stage 5b): a redirect, a failed action on a data request, an unknown
 * `_action`. Returns `true` when it wrote the whole reply; `false` leaves a
 * successful or no-JS-failed action to the ordinary render (loaders re-ran).
 */
async function answerActionOutcome(options: {
  response: Response;
  rendered: RenderedPage;
  wantsData: boolean;
  authDerivedState: boolean | undefined;
  requestLooksAuthenticated: boolean;
}): Promise<boolean> {
  const { response, rendered, wantsData, authDerivedState, requestLooksAuthenticated } = options;
  const shortCircuit = rendered.bundle?.shortCircuit;
  const actionData = rendered.bundle?.actionData;

  const settle = () => {
    applyResponseCacheFloor(response, {
      authDerived: authDerivedState,
      requestLooksAuthenticated,
    });
    response.header("Cache-Control", ACTION_CACHE_CONTROL);
  };

  if (shortCircuit?.stage === "loaders" && shortCircuit.kind === "redirect") {
    const url = shortCircuit.url ?? "/";

    // Defence in depth: `response.redirect()` already refuses these, but a
    // short-circuit can be built elsewhere, and the client follows this header.
    assertSafeRedirectUrl(url);

    settle();

    if (wantsData) {
      // 204 + header: the client decides (push navigation, or a hard
      // navigation for an external URL). No Location, so nothing follows it.
      response.removeHeader("Location");
      response.header(ACTION_REDIRECT_HEADER, url);
      response.noContent();

      return true;
    }

    // Post/redirect/get: a 301/302 answer to a POST becomes a 303.
    const statusCode =
      shortCircuit.statusCode === 301 || shortCircuit.statusCode === 302
        ? 303
        : shortCircuit.statusCode;

    response.header("Location", url);
    await response.html("", statusCode);

    return true;
  }

  if (shortCircuit?.stage === "action") {
    settle();

    if (actionData !== undefined) {
      response.setContentType(DATA_RESPONSE_CONTENT_TYPE);
      await response.send(stringify({ actionData }), shortCircuit.statusCode);
    } else if (wantsData) {
      response.setContentType(DATA_RESPONSE_CONTENT_TYPE);
      await response.send(JSON.stringify({ error: "not_found" }), shortCircuit.statusCode);
    } else {
      await response.html(
        "<!doctype html><html><body><h1>Bad Request</h1></body></html>",
        shortCircuit.statusCode,
      );
    }

    return true;
  }

  return false;
}

/**
 * Build the handler for ONE page route. Per request it loads the App + layout
 * + page triple (concurrently, in that order), renders the URL through
 * `renderPageRequest`, splices in the hydration module, and flushes the
 * document.
 *
 * No try/catch, deliberately: loader/render throws are already absorbed by the
 * pipeline's boundary machinery inside `renderPageRequest`, and anything that
 * escapes (a module-load or register failure, the missing-`</body>` throw
 * above) belongs to the router's error path — which is exactly where it went
 * before.
 */
export function createPageRouteHandler(options: PageRouteHandlerOptions): PageRouteHandler {
  const {
    appRoot,
    path,
    name,
    appFile,
    pageFile,
    getRouteTranslations,
    errorPageFile,
    layoutFile,
    loadModule,
    loadComposedLayout,
    loadErrorPage,
    loadRegistrationLayouts,
    hydrate,
    hydrationClientModuleUrl,
    hydrationClientModulePreloadUrls,
    stylesheetUrls,
    resolveRequestStylesheetUrls,
    matchPath,
    statusForRenderedOk,
    skipPageLoader = false,
    noindex = false,
    renderNotFound,
    applyBufferedCookie = defaultApplyBufferedCookie,
    cache: routeCache,
    clientBuildId,
    mode,
    clientApiRouteNames,
    namedRouteRegistry,
    payloadBudget,
  } = options;

  const actionMode = mode === "action";
  // An action POST never looks up, stores or honours a page cache opt-in
  // (design 2.7): every cache decision below sees no opt-in at all.
  const cache = actionMode ? undefined : routeCache;

  // Distinguish "not supplied" (fall back to the container, and REQUIRE the
  // container to have it) from "supplied as `undefined`" (a deliberate "this
  // handler has no server" — the escape hatch unit tests use). Collapsing
  // both into one optional-with-a-default, as this used to, let a genuinely
  // missing `http.server` container binding masquerade as the deliberate
  // no-server case with no signal at all — see `MissingHttpServerForPageRouteError`.
  let httpServer: FastifyInstance | undefined;

  if ("httpServer" in options) {
    httpServer = options.httpServer;
  } else if (container.has("http.server")) {
    httpServer = container.get("http.server");
  } else {
    throw new MissingHttpServerForPageRouteError();
  }

  // Registration-time, not request-time: this runs once per page route, while
  // `WebConnector.boot()` installs routes — after `HttpConnector.boot()` has
  // already registered `@fastify/cookie` (`set-cookie-cache-floor-hook.ts`
  // explains why that ordering is what makes the hook able to see the
  // header). `httpServer` is `undefined` here only when it was supplied that
  // way explicitly (checked above) — nothing to register the hook on, and
  // nothing that will ever mark a request as a page response either, so
  // skipping is correct, not just safe.
  if (httpServer) {
    ensureSetCookieCacheFloorHook(httpServer);
  }

  // Module loading. A production loader (`loadModule.peek`) answers from memory
  // and its layout chain is fixed, so after the first request nothing here is a
  // promise; a development loader (a fresh module graph per request) always is.
  const peekModule = loadModule.peek;
  let settledLayout: unknown;
  let settledRegistrationLayouts: readonly RegisterableModuleNamespace[] | undefined;

  const loadLayout = (): unknown => {
    if (!layoutFile) return {};
    if (settledLayout !== undefined) return settledLayout;

    if (loadComposedLayout !== undefined) {
      const composed = loadComposedLayout();

      // A loader that already holds the module answers without a promise.
      // Only a production loader that answers with one is remembered.
      return peekModule === undefined || !(composed instanceof Promise)
        ? composed
        : composed.then((module) => (settledLayout = module));
    }

    const peeked = peekModule?.(layoutFile);

    if (peeked !== undefined) {
      return (settledLayout = normalizePageModule(peeked, "layout", layoutFile));
    }

    return loadModule(layoutFile).then((module) =>
      normalizePageModule(module, "layout", layoutFile),
    );
  };

  const loadRegistration = ():
    | readonly RegisterableModuleNamespace[]
    | Promise<readonly RegisterableModuleNamespace[]> => {
    if (settledRegistrationLayouts !== undefined) return settledRegistrationLayouts;
    if (loadRegistrationLayouts === undefined) return [];

    const layouts = loadRegistrationLayouts();

    return peekModule === undefined || !(layouts instanceof Promise)
      ? layouts
      : layouts.then((resolved) => (settledRegistrationLayouts = resolved));
  };

  const loadModules = ():
    | [unknown, unknown, unknown, readonly RegisterableModuleNamespace[]]
    | Promise<[unknown, unknown, unknown, readonly RegisterableModuleNamespace[]]> => {
    const app = peekModule?.(appFile) ?? loadModule(appFile);
    const layout = loadLayout();
    const page = peekModule?.(pageFile) ?? loadModule(pageFile);
    const registration = loadRegistration();

    if (
      app instanceof Promise ||
      layout instanceof Promise ||
      page instanceof Promise ||
      registration instanceof Promise
    ) {
      return Promise.all([app, layout, page, registration]);
    }

    return [app, layout, page, registration];
  };

  const handlePageRequest: PageRouteHandler = async (context, fallback) => {
    const { request, response } = context;
    const refresh = currentPageRefresh(request);
    if (refresh !== undefined && (cache?.serverCache !== true || refresh.cache !== cache)) {
      response.header("Cache-Control", "private, no-store");
      await response.send(undefined, 204);
      return;
    }

    const htmlOnly = hydrate === false || fallback?.htmlOnly === true;
    const dataRequested = isDataRequest(request.header(WARLOCK_DATA_REQUEST_HEADER, undefined));
    const wantsData = !htmlOnly && dataRequested;

    if (htmlOnly && !actionMode && dataRequested) {
      // A speculative or older client can still ask for page data. Let it retry as a document.
      response.header("Cache-Control", "private, no-store");
      response.header("Vary", WARLOCK_DATA_REQUEST_HEADER);
      response.header(WARLOCK_DOCUMENT_RESPONSE_HEADER, "1");
      await response.send(undefined, 204);
      return;
    }

    // Bind the normal page source before any middleware or loader can render.
    // The resolver is request-local and never mutates @mongez/localization's registry.
    let routeTranslations: ReturnType<typeof bindRequestRouteTranslations>;

    // "translations" tracing phase: binding the page's translation snapshot. A
    // snapshot is built once per page source and locale, so a warm request
    // reads it from a map and the phase is close to zero; a large first
    // duration means the page paid for building its table.
    const translationsTracing = isTracingEnabled();
    const translationsStartedAt = translationsTracing ? performance.now() : 0;

    try {
      routeTranslations = bindRequestRouteTranslations(request, getRouteTranslations, pageFile);

      if (translationsTracing) {
        dispatchPhase(buildTracingContext(request), {
          name: "translations",
          durationMs: performance.now() - translationsStartedAt,
          attrs: {
            route: name,
            locale: request.locale,
            mode: getRouteTranslations === undefined ? "global" : "scoped",
          },
        });
      }
    } catch (thrown) {
      tagErrorPhase(thrown, "translations");
      reportServerError(`page request ${request.method} ${request.path} failed`, thrown, {
        kind: "request-handler",
        phase: "translations",
        routeName: name,
        routePath: path,
        pathname: pathnameFromRequest(request),
        method: request.method,
        requestId: request.id,
      });

      throw thrown;
    }

    // Opt-in (`web.earlyHints`): tell the browser which entry and stylesheets
    // this document needs before the loaders run, so it fetches them while the
    // server is still working. A document request only.
    //
    // The link list is built only when the feature is on (`sendEarlyHints`
    // checks the same key): a deployment without it paid for the list per request.
    if (
      !wantsData &&
      !actionMode &&
      (config.get("web", {}) as { earlyHints?: boolean }).earlyHints === true
    ) {
      sendEarlyHints(
        request,
        response,
        earlyHintLinks({
          hydrationClientModuleUrl: htmlOnly
            ? undefined
            : hydrationClientUrlForRequest(hydrationClientModuleUrl, request),
          hydrationClientModulePreloadUrls: htmlOnly
            ? undefined
            : hydrationClientModulePreloadUrlsForRequest(hydrationClientModulePreloadUrls, request),
          stylesheetUrls,
        }),
      );
    }

    // A same-origin base-path crossing can select a different site's root.
    // The hydrated client compares this marker with its bootstrap site before
    // it tries to compose a tree from another site's registry.
    if (wantsData && request.site !== undefined)
      response.header("x-warlock-site", request.site.key);

    // Always-on Origin/Referer check for an action POST, before any module
    // loads or middleware runs (design 2.7).
    if (actionMode) {
      const refused = await guardActionOrigin(request, response);

      if (refused) return refused;
    }

    // Stage 2 slice S3 (contract rule 10): a client navigation that can read
    // the streaming representation says so via `Accept`. Presence-checked
    // exactly like `isDataRequest` above — a proxy or an older client that
    // never mentions it gets the fully-awaited JSON, never a body it did not
    // ask to read incrementally.
    const acceptHeader = String(request.header("accept", "") ?? "");
    const wantsNdjson = wantsData && acceptHeader.includes(NDJSON_CONTENT_TYPE);

    // Crawler mode (Stage 1 point 6): only meaningful for a FULL-DOCUMENT
    // request — a data request already fully awaits and inlines deferred
    // values by default (`awaitDeferredForDataRequest` above), so detection
    // never runs for one. `isCrawlerRequest` itself is the single source of
    // truth for `web.streaming.crawlers`'s three shapes (off, custom,
    // built-in default) — see `detect-crawler.ts`.
    const crawler = !wantsData && isCrawlerRequest(request);

    // Server-side page cache (`route.cache.serverCache`,
    // `../routing/route-identity.ts`'s `PageCacheOptIn`). Every check below is
    // gated on this one flag so a route WITHOUT `serverCache` is completely
    // untouched: no header, no cache module ever loaded, no behaviour change.
    const pageCacheVariant: PageCacheVariant = wantsData ? "json" : "html";

    // Decided BEFORE the loader and before any cache lookup (lead decision
    // 4): a request carrying a credential must never be served a guest page
    // from the cache, and this check is cheap — a header/cookie read, no JWT
    // verification, no loader execution — exactly like `looksAuthenticated`'s
    // own doc comment describes.
    //
    // SECURITY FIX, card ad861076 (5.17): ORed with
    // `hasCookieRequiringPageCacheBypass`, which does not depend on
    // `auth.cookie.name` at all — it bypasses on ANY cookie other than the
    // framework's locale cookie, so a session cookie under an app-specific
    // name (never recognized by `looksAuthenticated`) still forces a bypass
    // instead of being cached and replayed to the next anonymous visitor.
    //
    // Computed for every GET to an opted-in route, not only when
    // `serverCache` is on: `applyResponseCacheFloor` below reuses this SAME
    // result to decide `Cache-Control`, so a route with `cache.public` but no
    // `serverCache` gets the same protection against a loader that
    // authenticates straight from the cookie/header without ever touching
    // `request.locals.authDerived` (`response-cache-floor.ts`).
    const requestLooksAuthenticated =
      cache !== undefined && (request.method === "GET" || request.method === "HEAD")
        ? looksAuthenticated(request, resolveAuthCookieName()) ||
          hasCookieRequiringPageCacheBypass(request)
        : false;

    const credentialedRequest = cache?.serverCache === true ? requestLooksAuthenticated : false;

    let cacheHeaderValue: "hit" | "miss" | "bypass" | undefined;
    let cacheKey: string | undefined;
    let attemptStorageAfterRender = false;
    let finishCacheRender: ((stored: boolean) => void) | undefined;
    let writing: Promise<boolean> | undefined;
    // The lookup describes the request BEFORE loaders run. A loader is allowed
    // to select a different locale, so never store a response whose final
    // scoped snapshot or locale differs under this earlier key.
    const cacheLookupLocale = request.locale;
    const cacheLookupTranslationsRevision = routeTranslations?.revision;

    try {
      const loadingModules = tagErrorPhaseOf("module-load", loadModules);
      const [rawAppModule, layoutModule, rawPageModule, registrationLayouts] =
        loadingModules instanceof Promise ? await loadingModules : loadingModules;

      // Refuse invalid live app/page namespaces before their registration hooks
      // can run. Registration itself still receives the original namespaces so
      // its WeakSet continues to track HMR replacement identities.
      const appModule = normalizePageModule(rawAppModule, "root", appFile);
      const pageModule = normalizePageModule(rawPageModule, "page", pageFile);

      // Registration is the first lifecycle action after all module namespaces
      // have loaded and before `renderPageRequest` can run middleware, loaders or
      // render. Layouts deliberately come from the separate raw chain above,
      // never from `layoutModule`, which may be the synthetic composed middleware
      // wrapper used by dev.
      registerModules([
        rawAppModule as RegisterableModuleNamespace,
        ...registrationLayouts,
        rawPageModule as RegisterableModuleNamespace,
      ]);

      const triple: PageRouteEntry["triple"] = {
        app: appModule,
        layout: layoutModule as PageTripleModule,
        // Registration above deliberately receives the REAL namespace. Only the
        // pipeline view is projected: spreading preserves the component,
        // metadata, middleware and boundary exports while making a custom 404's
        // loader uncallable.
        page: skipPageLoader
          ? {
              ...pageModule,
              // Vite and native ESM loaders hand us module namespace objects,
              // whose export descriptors are not an object-spread contract.
              // Keep the rendering export explicitly while hiding only loader.
              default: pageModule.default,
              loader: undefined,
            }
          : pageModule,
      };

      const requestUrl = request.url;
      // `String.split` always returns at least one element — the default only
      // narrows `noUncheckedIndexedAccess`'s `string | undefined` away, it
      // never actually applies at runtime.
      const [requestPathname = requestUrl] = requestUrl.split("?");
      const entry: PageRouteEntry = {
        path: matchPath === undefined ? path : matchPath(requestPathname),
        name,
        triple,
        layoutPath: layoutFile,
      };

      // Core selected this handler before it constructed the HTTP context and
      // decoded dynamic segments into `request.params`. Passing that result
      // through makes core the sole matcher on the live path. The catch-all
      // page deliberately has no wildcard param: its virtual path is the
      // missed URL itself, so it remains the named `not-found` route with `{}`.
      const params =
        matchPath === undefined
          ? withNamedWildcardParam(path, request.params as Record<string, string>)
          : {};

      // The cache lookup runs AFTER the modules load so a HIT can be gated by
      // the app, layout and page middleware first (the cache sits behind them).
      if (cache?.serverCache === true) {
        const tracingEnabled = isTracingEnabled();
        const cacheStartedAt = tracingEnabled ? performance.timeOrigin + performance.now() : 0;
        const outcome = await resolvePageCacheHitOrMiss({
          request,
          response,
          cache,
          credentialedRequest,
          httpServer,
          crawler,
          refresh,
          pageCacheVariant,
          htmlOnly,
          translationsRevision: routeTranslations?.revision,
          clientBuildId,
          middlewareGate: () =>
            runPageMiddlewareGate({
              triple,
              request,
              response,
              pathname: requestPathname,
              routeName: name,
              routePath: entry.path,
            }),
        });

        if (!outcome.served) finishCacheRender = outcome.finishRender;
        if (tracingEnabled) {
          dispatchPhase(buildTracingContext(request), {
            name: "page.cache",
            durationMs: performance.timeOrigin + performance.now() - cacheStartedAt,
            startedAt: cacheStartedAt,
            attrs: {
              status: outcome.cacheHeaderValue ?? (outcome.served ? "hit" : "miss"),
              ...(outcome.served || outcome.cacheKey === undefined
                ? {}
                : { key: outcome.cacheKey }),
            },
          });
        }

        if (outcome.served) return;

        cacheHeaderValue = outcome.cacheHeaderValue;
        cacheKey = outcome.cacheKey;
        attemptStorageAfterRender = outcome.attemptStorageAfterRender;
      }

      // A DATA request runs everything above and below this line identically —
      // it is the same route, the same match and the same pipeline — and differs
      // only in what gets written at the end. Decided here, before the render, so
      // the branch is visibly about REPRESENTATION and not about behaviour.
      const rendered = await renderPageRequest(requestUrl, {
        routes: [entry],
        matched: { entry, params },
        createHttp: () => ({ request, response }),
        loadErrorPage,
        routeTranslations,
        errorPageFile,
        appFile,
        pageFile,
        getRouteTranslations,
        dataRequest: wantsData,
        pageRefresh:
          pageModule.refresh !== undefined &&
          !actionMode &&
          !(wantsData && attemptStorageAfterRender)
            ? {
                options: pageModule.refresh,
                generation: pageRefreshGeneration([
                  rawAppModule,
                  ...(registrationLayouts.length > 0
                    ? registrationLayouts
                    : layoutFile
                      ? [layoutModule]
                      : []),
                  rawPageModule,
                ]),
              }
            : undefined,
        htmlOnly,
        // Stage 2 slice S3: a plain data request (no `x-ndjson` in `Accept`)
        // awaits every deferred settlement and inlines it — the NDJSON
        // request keeps `deferredKeys`/`deferredSettlements` on the bundle
        // for this handler to stream itself, below.
        //
        // `attemptStorageAfterRender` forces the SAME await-and-inline path a
        // data request already has, even for an NDJSON request
        // (`wantsNdjson`): a serverCache-eligible route never streams NDJSON
        // on a miss, it stores (and serves) the fully-resolved JSON variant
        // instead — see `page-cache-store.ts`.
        awaitDeferredForDataRequest: attemptStorageAfterRender
          ? wantsData
          : wantsData && !wantsNdjson,
        appRoot,
        stylesheetUrls,
        resolveRequestStylesheetUrls,
        hydrationClientModuleUrl,
        hydrationClientModulePreloadUrls,
        // A detected crawler forces `onAllReady` on its own (`render-page.ts`'s
        // `finishRender`) — `waitForAll` here stays `false` for every request
        // this handler serves; nothing else in this framework needs it set.
        waitForAll: false,
        // Forcing `crawler: true` for a serverCache miss on the document
        // representation reuses the exact await-and-inline path a REAL
        // crawler gets (`render-page.ts`), so the stored/served bytes are
        // always the fully resolved document — never a shell with deferred
        // chunks a HIT would have no live stream to append to.
        crawler: attemptStorageAfterRender && !wantsData ? true : crawler,
        noindex,
        clientApiRouteNames,
        namedRouteRegistry,
        payloadBudget,
        // This handler streams the document and serializes the data payload;
        // it never reads `rendered.html`, so the page renders once.
        bufferHtml: false,
      });

      if (rendered instanceof Response) return rendered;

      const shortCircuit = rendered.bundle?.shortCircuit;

      // A page/layout middleware that already SENT the reply itself (a
      // `pageAuth` redirect, `response.forbidden()`) is the whole answer, for
      // the document and the data representation alike. Anything written
      // after it — a data payload, the empty buffered document, a page-cache
      // entry — would only trip core's already-sent guard and log a
      // middleware bug that is not there.
      if (shortCircuit?.stage === "middleware" && shortCircuit.responseSent) return;

      // See `statusForRenderedOk`: a settled 200 is the only status this route is
      // allowed to restate, and both the document and the data branch below must
      // restate it the same way — a client navigation that received 200 with a
      // not-found payload would push the URL into history as a real page.
      const settledStatus =
        rendered.status === 200 && statusForRenderedOk !== undefined
          ? statusForRenderedOk
          : rendered.status;
      // A failed action re-renders the page (no-JS) at the failure's own
      // status, unless the render already settled on something worse.
      const status =
        settledStatus === 200 && rendered.bundle?.actionData?.ok === false
          ? rendered.bundle.actionData.status
          : settledStatus;

      // Safety net: a 5xx the pipeline settled on without any stage reporting
      // an error (a middleware or loader that only set the status, for one)
      // still leaves a located line, so a 500 is never an unexplained one.
      if (
        status >= 500 &&
        currentPageErrorScope()?.reported === false &&
        rendered.bundle?.actionData?.ok !== false
      ) {
        reportServerError(
          `page request ${request.method} ${request.path} answered ${status}`,
          new Error(
            `The page answered ${status} but no stage reported an error. A middleware, loader or ` +
              "response.setStatusCode() call set that status without throwing.",
          ),
          {
            kind: "request-handler",
            phase: "unknown",
            routeName: name,
            routePath: path,
            pathname: pathnameFromRequest(request),
            method: request.method,
            statusCode: status,
            requestId: request.id,
          },
        );
      }

      // Stage 10a: the stage 7 commit (headers, then cookies), applied ONCE,
      // identically for the document and the data representation — see
      // `applyCommit`.
      applyCommit(response, rendered, applyBufferedCookie);
      // Cookie setters can leave values parked until Fastify sends the reply.
      // Check those before admitting a public cache write or writing raw HTML.
      if (attemptStorageAfterRender) response.flushPendingCookies?.();

      // Marks this request for `set-cookie-cache-floor-hook.ts`'s `onSend`
      // hook, which runs LATER than this seam — after `@fastify/cookie` has
      // flushed a parked `setCookie()`/`clearCookie()` call onto the real
      // header. Must happen before either terminal write below, same as
      // `applyResponseCacheFloor` just below it.
      markPageResponse(request);

      // `request.locals.authDerived` (core `Request`) is set the moment `user`
      // or `decodedAccessToken` is assigned, and never cleared. Overriding
      // `Cache-Control` here — after `applyCommit`'s default `private` and
      // before EITHER terminal write below — closes two gaps `private` alone
      // leaves open: a browser (not a shared cache; `private` already stops
      // those) holding an authenticated page in its own disk/back-forward
      // cache with no freshness directive, AND a `Set-Cookie` response held in
      // a shared cache handing the same cookie to every later visitor
      // (session fixation — see `response-cache-floor.ts`). Read once,
      // applied identically to both representations, so neither can carry a
      // weaker header than the other.
      //
      // TRI-STATE, deliberately, not `=== true`: several existing unit tests
      // hand this handler a plain `{ path, header }` mock with no `locals` at
      // all, never a real core `Request` — that is the auth mark mechanism
      // being genuinely UNOBSERVABLE on this request, not the mechanism
      // having fired `false`. Collapsing both into one boolean via
      // `request.locals?.authDerived === true` used to read "unobservable" as
      // "provably clean", which let an opted-in route serve `public,
      // max-age=N` to a request nobody could actually vouch for. The ruling
      // for the per-route cache opt-in is fail-CLOSED — unproven means
      // revoked — so `undefined` is passed through as its own state here and
      // it is `applyResponseCacheFloor` (`response-cache-floor.ts`) that
      // decides what each of the three states does to the opt-in; this seam
      // only reports what it actually knows.
      const authDerivedState =
        request.locals === undefined ? undefined : request.locals.authDerived === true;

      if (actionMode) {
        const answered = await answerActionOutcome({
          response,
          rendered,
          wantsData,
          authDerivedState,
          requestLooksAuthenticated,
        });

        if (answered) return;
      }

      // A loader `notFound()` on a FULL-DOCUMENT request answers with the
      // not-found route's own document — the one an unmatched URL gets —
      // instead of the empty body `finishRender` leaves for every loader
      // short-circuit. Delegated rather than rendered here so the 404 page's
      // composition, stylesheets, head and `Cache-Control` have exactly one
      // implementation. Decided before this route's cache floor: a 404 must
      // never inherit a `public, max-age` opt-in, and the delegated handler
      // applies its own. The data wire is untouched — its 404 is what sends
      // the client to a full load of this same URL.
      if (!wantsData && shortCircuit?.stage === "loaders" && shortCircuit.kind === "notFound") {
        const notFoundHandler = renderNotFound?.();

        if (notFoundHandler !== undefined) return notFoundHandler(context, { htmlOnly });

        applyResponseCacheFloor(response, {
          authDerived: authDerivedState,
          requestLooksAuthenticated,
        });

        await response.html(frameworkDefaultNotFoundDocument(request.locale), 404);

        return;
      }

      applyResponseCacheFloor(response, {
        authDerived: authDerivedState,
        // A failed HTML-only render, including a timed-out Suspense
        // boundary, must not be cached as the route's public document.
        cache: htmlOnly && status >= 500 ? undefined : cache,
        requestLooksAuthenticated,
      });

      if (actionMode) response.header("Cache-Control", ACTION_CACHE_CONTROL);
      if (request.header(LIVE_PAGE_REQUEST_HEADER, undefined) === "1") {
        response.header("Cache-Control", "private, no-store");
      }

      // Emitted at the SAME seam as the floor, right after it, so the two
      // headers can never be computed from different auth-state reads.
      // Absent entirely for a route without `serverCache`.
      if (cacheHeaderValue !== undefined) {
        response.header("x-warlock-cache", cacheHeaderValue);
      }

      // ONE `header()` call for the whole response, HTML and JSON alike —
      // see `pageVaryHeader`'s doc comment on why a second `header("Vary",
      // ...)` call further down (the old per-branch calls this replaces)
      // would silently overwrite this one instead of combining with it. A
      // route with no `cache` opt-in and no `defer()` gets no `Vary` at all,
      // same as before this fix.
      const varyHeader = pageVaryHeader({
        dataRepresentation: wantsData,
        cacheOptedIn: cache !== undefined,
        deferred: rendered.usesDefer ?? false,
        request,
        varyHeaders: cache?.varyHeaders,
      });

      if (varyHeader !== undefined) {
        response.header("Vary", varyHeader);
      }

      // Store-time eligibility (lead decision 3) and the write itself, when
      // applicable — see `store-page-cache-after-render.ts`. Its result feeds
      // both the `wantsData` branch below (`precomputedJsonBody`, so the
      // response never re-serializes the same bundle) and the streaming send
      // further down (`documentPipeableStreamForSend`/`pendingPageCacheWrite`,
      // so `tapPipeableStreamForPageCacheLimit`'s tap sees every byte as it
      // flows to the visitor).
      const cacheStorageAttempt =
        attemptStorageAfterRender &&
        cacheKey !== undefined &&
        cache !== undefined &&
        shortCircuit?.stage !== "middleware" &&
        request.locale === cacheLookupLocale &&
        rendered.bundle?.routeTranslations?.revision === cacheLookupTranslationsRevision
          ? await storePageCacheAfterRender({
              request,
              response,
              cache,
              cacheKey,
              authDerivedState,
              status,
              crawler,
              rendered,
              pageCacheVariant,
              refresh,
            })
          : undefined;

      writing = cacheStorageAttempt?.writing;
      const { documentPipeableStreamForSend, pendingPageCacheWrite, precomputedJsonBody } =
        cacheStorageAttempt ?? {
          documentPipeableStreamForSend: undefined,
          pendingPageCacheWrite: undefined,
          precomputedJsonBody: undefined,
        };

      if (wantsData) {
        await sendPageDataResponse({
          request,
          response,
          rendered,
          status,
          wantsNdjson,
          precomputedJsonBody,
        });

        return;
      }

      // Rule 4 (`User-Agent` when deferred) is already folded into the single
      // `Vary` set above, alongside `wantsData`'s JSON case — see the call
      // site right after the `x-warlock-cache` header.

      // A page middleware that returned 2xx content without writing the reply
      // replaces the page: its value is the body, so there is no document to
      // decorate with stylesheets or the hydration module.
      if (shortCircuit?.stage === "middleware" && !shortCircuit.responseSent && status < 400) {
        if (typeof shortCircuit.value !== "string") {
          response.setContentType("application/json; charset=utf-8");
        }

        await response.send(rendered.html, status);

        return;
      }

      // Stylesheets and the hydration client module both render THROUGH React
      // now (`<Head/>`/`<Scripts/>`, fed by `DocumentContext` —
      // `stylesheetUrls`/`hydrationClientModuleUrl` above), so `rendered.html`
      // and `rendered.pipeableStream` already carry them; there is nothing
      // left for this seam to splice.
      //
      // `pipeableStream` is how every real document render reaches this
      // point (`finishRender`'s stage 9) — this handler never touches
      // `response.raw` itself, only `Response.streamReact`, which does. The
      // buffered fallback below exists for a `renderPageRequest` result that
      // is not a genuine document render (a non-standard caller, or a test
      // double) and stays a plain, unspliced send.
      //
      // A store-eligible MISS streams from `documentPipeableStreamForSend`
      // (the live half of `tapPipeableStreamForPageCacheLimit`'s tap) instead
      // of `rendered.pipeableStream` directly — the visitor gets every byte
      // either way; only the SEPARATE, capped copy handed to the page cache
      // can be dropped once it crosses `maxEntryBytes`. The cache write
      // itself only happens once this stream has fully drained, so it always
      // knows the copy's final size.
      const documentStream = documentPipeableStreamForSend ?? rendered.pipeableStream;
      if (documentStream !== undefined) {
        response.setContentType("text/html");
        response.setStatusCode(status);

        // "stream.end" tracing phase: the whole `streamReact`
        // await, which resolves only once the raw response has finished
        // sending — including every deferred settlement's chunk, since
        // `wrapPipeableStreamForDeferredEmission` (`defer-emission.ts`) does
        // not end the destination until the last one has settled AND React's
        // own `onAllReady` has fired. One boolean check, no timer, when
        // tracing is disabled.
        const tracingEnabled = isTracingEnabled();
        const streamEndStartedAt = tracingEnabled ? performance.now() : 0;

        await response.streamReact(documentStream);
        // The response is already sent. The cache flight settles with the write.
        writing = pendingPageCacheWrite?.();

        if (tracingEnabled) {
          dispatchPhase(buildTracingContext(request), {
            name: "stream.end",
            durationMs: performance.now() - streamEndStartedAt,
          });
        }

        return;
      }

      await response.html(rendered.html, status);
    } catch (thrown) {
      // The client went away while the pipeline was still loading: nothing
      // was committed, nobody is waiting for an answer, and nothing failed on
      // the server's side. Neither a report nor a failure page — unless a
      // genuine failure happened first, which is still a bug worth logging.
      if (thrown instanceof ClientDisconnectedError) {
        if (thrown.cause !== undefined) {
          reportServerError(
            `page request ${request.method} ${request.path} failed before the client disconnected`,
            thrown.cause,
            {
              kind: "request-handler",
              phase: "request-handler",
              routeName: name,
              routePath: path,
              pathname: pathnameFromRequest(request),
              method: request.method,
              requestId: request.id,
            },
          );
        }

        return;
      }

      // Floor first, before any error page renders: this path runs outside the
      // pipeline, so `buildErrorRecord` never saw `thrown`. Without this line a
      // framework failure here (a module that fails to load, a cache driver
      // that was never initialised) reaches the visitor only through the app's
      // `error.page.tsx`, and the server log stays empty.
      reportServerError(`page request ${request.method} ${request.path} failed`, thrown, {
        kind: "request-handler",
        phase: taggedErrorPhase(thrown) ?? "request-handler",
        routeName: name,
        routePath: path,
        pathname: pathnameFromRequest(request),
        method: request.method,
        requestId: request.id,
      });

      // This is outside the page pipeline: loading/registering a module can
      // fail before a triple exists for its authored boundaries to handle.
      // Reuse this request/response pair so headers, nonce and response
      // ownership remain exactly the same as the ordinary path.
      //
      // Nested try/catch, deliberately: this block's own job is to render a
      // NICER answer for `thrown` — it must never let a failure IN THAT
      // ATTEMPT (`renderPageFailure` itself throwing, or misbehaving) replace
      // `thrown` with a less useful error. If rendering the failure page
      // fails too, the original throw escapes exactly as it would have with
      // no try/catch at all (the file header's stated contract) — the
      // router's own error path is still the answer, just one throw later.
      try {
        await writePageFailureResponse({
          name,
          request,
          response,
          thrown,
          loadErrorPage,
          routeTranslations: getRouteTranslations?.(errorPageFile ?? appFile, request.locale),
          getRouteTranslations,
          appFile,
          errorPageFile,
          stylesheetUrls,
          hydrationClientModuleUrl,
          cache,
          wantsData,
          applyBufferedCookie,
        });
      } catch (failurePageThrown) {
        // The ORIGINAL was reported above, first. This one is its consequence
        // and used to vanish without a trace; log it, marked as such, so the
        // secondary error (`useLocale() was called outside Warlock's
        // LocaleProvider` when the module graph is broken) is never mistaken
        // for the cause.
        reportServerError(
          `rendering the failure page for ${request.method} ${request.path} also failed ` +
            "(a CONSEQUENCE of the earlier error logged above, not the root cause)",
          failurePageThrown,
          {
            kind: "error-page",
            phase: "error-page",
            routeName: name,
            routePath: path,
            pathname: pathnameFromRequest(request),
            method: request.method,
            requestId: request.id,
          },
        );

        throw thrown;
      }
    } finally {
      // Keep the slot until the asynchronous cache write finishes. The
      // original response can complete immediately, even on a slow backend.
      if (writing !== undefined) {
        void writing.then(finishCacheRender, () => finishCacheRender?.(false));
      } else {
        finishCacheRender?.(false);
      }
    }
  };

  // One error scope per request: the page file, route and site every failure
  // report of this request is located with (`page-error-scope.ts`).
  return (context, fallback) =>
    runInPageErrorScope(
      {
        file: pageFile,
        routePath: path,
        routeName: name,
        site: context.request.site?.key,
      },
      () => handlePageRequest(context, fallback),
    );
}
