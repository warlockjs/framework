import type { Keywords } from "@mongez/localization";
import { useContext } from "react";
import { sharedContext } from "../shared/shared-context";
import type { MetadataOutput } from "../metadata";
import type { LocaleRouting } from "../routing/locale-routing";
import type { ClientRuntimeConfig } from "../client/runtime-config";
import type { NamedApiRouteMetadata } from "../routing/named-api-routes";
import type { HydrationTranslationAssets } from "../translations/types";

/**
 * The JSON-safe error shape carried from the server document to browser
 * hydration.
 *
 * This is deliberately NOT the original thrown object. Error prototypes,
 * identity, non-enumerable fields and arbitrary custom values do not survive a
 * JSON boundary reliably. The server renders `ErrorPageProps` with the
 * original value, then normalizes it to this lossy representation only for the
 * hydration payload. Normalization also owns disclosure: `stack` is optional
 * and must be omitted or redacted when server internals are not safe to expose
 * to the browser.
 */
export type SerializedPageError = {
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
  /**
   * Production-only opaque correlation id joining this browser-visible error
   * to its full detail in the server's own error report line. Never present
   * alongside `stack`; see `serializePageError` (`web/src/server/error-page.ts`).
   */
  readonly errorCode?: string;
  /**
   * Present only for a `PageValidationFailedError` (a failed page-level
   * `validation` export). Each entry is the Seal validation result's
   * `{ input, type, error }` — the field name, the failing rule's type, and
   * its (translated) message — and nothing else. In production, the
   * `:value` placeholder in page-validation messages renders `…` instead of
   * the submitted value. A custom rule or translation that builds its
   * message from raw input without `:value` isn't covered, so keep
   * submitted values out of custom message text.
   * See `serializePageError` (`web/src/server/error-page.ts`).
   */
  readonly errors?: readonly {
    readonly input: string;
    readonly type: string;
    readonly error: string;
  }[];
};

/**
 * Props received by the application-owned `error.page.tsx` during SSR.
 *
 * Deliberately preserve the thrown value here. An application can use its own
 * error classes, symbols, or structured values while rendering on the server;
 * this public component contract is not a JSON boundary.
 */
export type ErrorPageProps = {
  readonly error: unknown;
  readonly status: number;
};

/**
 * The JSON-safe counterpart of {@link ErrorPageProps}, used only after the
 * document crosses from SSR into browser hydration. Keeping this distinct
 * prevents a serialized approximation from being mistaken for the original
 * thrown value available to the server render.
 */
export type SerializedErrorPageProps = {
  readonly error: SerializedPageError;
  readonly status: number;
  /**
   * Where the failure happened. Present only outside production, never
   * alongside a scrubbed error; see `PageErrorDetails`.
   */
  readonly debug?: PageErrorDetails;
};

/**
 * What a developer needs to find a failed page request: the error, the stage
 * it came from, the page file and the route. Built on the server for the log
 * line and, outside production only, handed to the error page as `debug` and
 * drawn by the development error panel. A production response never carries it.
 */
export type PageErrorDetails = {
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
  /** `"middleware"`, `"loader"`, `"render"`, `"stream"`, `"translations"` and so on. */
  readonly phase: string;
  /** The page level (`app`, `layout`, `page`) for middleware, session and loader failures. */
  readonly level?: string;
  /** The matched page file. */
  readonly file?: string;
  /** The route pattern, e.g. `/posts/:slug`. */
  readonly routePath?: string;
  /** The `web.sites` key, in a multi-site app. */
  readonly site?: string;
  readonly requestId?: string;
};

export type HydrationDocumentPayloadSource = {
  /** Document slots needed to reproduce the server root during hydration. */
  readonly document?: Omit<DocumentContextValue, "payload" | "metadata">;
  readonly live?: import("../live-page-data").LivePageOptions;
  /** Opaque baseline for the page refresh protocol. */
  readonly refreshRevision?: string;
  readonly appData: unknown;
  readonly layoutData: unknown;
  readonly pageData: unknown;
  readonly shared: unknown;
  /**
   * The matched page manifest entry's stable `name` — the same field the
   * manifest entry contract `{ type, name, path, load }` declares. It is on
   * the wire so the browser can look up WHICH page the server rendered
   * instead of re-matching `location.pathname` itself: re-matching is a
   * second implementation of route semantics, and it can disagree with the
   * server on the very request it is hydrating.
   */
  readonly name: string;
  /** The request locale selected by core for this exact render. */
  readonly locale: string;
  /**
   * The ACTIVE locale's keyword table only — never every locale core has
   * globbed from `utils/locales.ts`.
   *
   * The server's `@mongez/localization` table is filled eagerly at boot for
   * every registered locale, but nothing ever filled the browser's copy of
   * that same process-global table, so `useTrans()` (`../localization.tsx`)
   * silently returned the raw key after hydration even though the server
   * markup was correct. Shipping the WHOLE table would work too, but every
   * locale's strings would cross the wire on every request regardless of
   * which one the visitor is using; shipping only {@link locale}'s entries
   * keeps the wire payload proportional to one language instead of every
   * language the app supports. Per-page or per-group scoping is a later
   * card, not this one.
   */
  readonly translations: Keywords;
  /**
   * A JSON locale snapshot. Its presence selects provider-scoped lookup on
   * the client instead of registering this payload into the global table.
   */
  readonly translationMode?: "scoped";
  /**
   * The shared translation table this payload's dictionary is completed by:
   * its URL, its content hash (or development revision), and the groups it
   * provides. Present only for a scoped payload delivered with pruning; the
   * browser loads it before hydration, so the first render has every key.
   */
  readonly translationAssets?: HydrationTranslationAssets;
  /**
   * The params the SERVER matched for this request — `bundle.route.params`
   * (`server/execute-page-request.ts:288`), carried untransformed. Same reason
   * `name` is here: the browser must not re-derive them from
   * `location.pathname`, because deriving them IS a second matcher.
   *
   * OPTIONAL, and ungated on purpose — see {@link metadata} below for the rule
   * both new keys share. The server always emits it (`{}` for a route with no
   * dynamic segments), so absence means the payload came from a producer that
   * predates this key; `currentRoute()` then reports `{}` rather than failing a
   * page over an accessor.
   */
  readonly params?: Readonly<Record<string, string>>;
  /**
   * The page metadata the server resolved at stage 8, carried WHOLE — the same
   * `MetadataOutput` `<Head/>` rendered into the document on the first request.
   *
   * Client navigation resolves new metadata without re-rendering the document
   * root. Carry it so the navigation runtime can update the head and readers
   * beneath #vessel see the active page's metadata.
   *
   * OPTIONAL, deliberately: `bundle.metadata` is itself optional
   * (`server/execute-page-request.ts:296`) — a page that exports no `metadata`
   * produces none, and a loader short-circuit skips stage 8 entirely. Gating a
   * key the server is right not to produce would make `readHydrationPayload`
   * throw on a valid page. Present-but-not-an-object is still MALFORMED and
   * still throws; only ABSENT is accepted.
   */
  readonly metadata?: MetadataOutput;
  /**
   * Present only when the server selected the application-owned error page for
   * this response. Atomic rather than two independently optional top-level
   * fields: a status without an error (or the reverse) cannot describe a tree
   * the browser can hydrate.
   *
   * `name` above intentionally remains the ORIGINAL matched route. This field
   * selects the `ErrorPage` module projected into that route's client
   * composition; it does not turn the error page into a second browsable route.
   */
  readonly errorPage?: SerializedErrorPageProps;
  /**
   * True when the failure page was rendered without the layouts (a layout with a
   * loader whose loader never ran). The browser leaves those layouts out of the
   * tree too, so it hydrates the markup the server rendered.
   */
  readonly layoutSkipped?: true;
  /**
   * Top-level `pageData` key names, in declaration order, that a `defer()`
   * call produced (Stage 2 implementation contract, rule 3) — a page
   * component reads each with `use()` and must NOT be handed a bare value.
   * Omitted — not `[]` — when nothing is deferred, so the hard-navigate
   * completeness check keeps seeing the same six required keys either way.
   *
   * Two wire shapes share this one marker, and the client tells them apart by
   * whether the key is still present on `pageData`:
   *
   *   - STREAMED (the document, and NDJSON navigations): the key is REMOVED
   *     from `pageData` — its value is a live Promise, not JSON-safe — and
   *     settles later through a `__WARLOCK_DEFER__` chunk/line
   *     (`defer-registry.ts`'s `prepareDeferredPageData`).
   *   - INLINED (a `serverCache` route's JSON representation, which never
   *     streams — see `build-hydration-payload.ts`'s `inlinedDeferredKeys`):
   *     the key STAYS on `pageData`, already resolved. The client wraps it in
   *     an already-fulfilled thenable (`fetch-page-data.ts`'s
   *     `reviveInlinedDeferredValues`) so `use()` reads it synchronously —
   *     RELEASE BLOCKER fix, a bare resolved value used to reach `use()`
   *     unwrapped ("Minified React error #438").
   */
  readonly deferred?: readonly string[];
  /**
   * The page action's result for this render (page-actions A10): `data` on
   * success, or the failure's `errors`/`values`. OPTIONAL and never in the
   * required list — a payload without it is valid. Present-but-not-an-object
   * is malformed.
   */
  readonly actionData?: Readonly<Record<string, unknown>>;
  /**
   * The request's session snapshot (sessions W3), `{ user }` today. OPTIONAL
   * and never in the required list — a missing key reads as a guest. An object
   * so it can grow; present-but-not-an-object is malformed.
   */
  readonly session?: Readonly<Record<string, unknown>>;
};

export const PAYLOAD_SCRIPT_ID = "__WARLOCK_DATA__";

/**
 * The hydration MOUNT point id — a different id from {@link PAYLOAD_SCRIPT_ID}.
 * `id="root"` used to collide with common embeds and third-party widgets that
 * also reach for `#root` (analytics snippets, payment SDKs, dev extensions),
 * so the framework's own mount point is namespaced instead. Single source of
 * truth for both the App shell (`components/default-app.tsx`) that renders
 * `<div id={HYDRATION_ROOT_ID}>` and the client entry
 * (`client/hydrate-page.tsx`) that resolves it via `getElementById` — apps and
 * docs that cannot import this constant use the literal `vessel` instead.
 */
export const HYDRATION_ROOT_ID = "vessel";

const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

/** Escape JSON text for raw insertion into an application/json script. */
export function escapePayload(json: string): string {
  return json
    .split("<")
    .join("\\u003c")
    .split(">")
    .join("\\u003e")
    .split(LINE_SEPARATOR)
    .join("\\u2028")
    .split(PARAGRAPH_SEPARATOR)
    .join("\\u2029");
}

/**
 * What `<Head/>`/`<Scripts/>` need to render real elements instead of the
 * framework injecting them by string surgery post-render (Suki, room seq
 * 1205): the resolved page metadata and the exact payload the hydration
 * script will read back. Provided once, around the root element, before
 * the page renders (`render-page.ts`'s stage 9 — the bundle is already
 * complete by then). Universal: no server-only imports, so the client's
 * hydration entry (a later slice) can provide the same shape from the parsed
 * payload script.
 */
export type DocumentContextValue = {
  metadata: MetadataOutput | undefined;
  payload: HydrationDocumentPayloadSource;
  islandModuleUrl?: string;
  traceSerialization?: (serialize: () => string) => string;
  /**
   * The nonce/lang/dir SLOTS: fed by the render provider from CORE request
   * fields — request nonce, request locale — never from app-owned `shared`
   * keys, which an app can overwrite. The provider-side
   * wiring is a separate slice, so these are absent at runtime until it
   * lands; every reader must treat them as optional.
   */
  nonce?: string;
  lang?: string;
  dir?: string;
  /**
   * This page's resolved stylesheet URLs, in cascade order (root, then
   * outer-to-inner layouts, then the page). Rendered by `<Head/>` as
   * render-blocking `<link rel="stylesheet">` tags — streaming SSR renders
   * the document through React instead of splicing strings into it after the
   * fact (`create-page-route-handler.ts`'s old `installStylesheets`), so it
   * now has to travel through this context like every other document slot.
   * Absent or empty means no stylesheets for this page, never a failed
   * resolution.
   */
  stylesheetUrls?: readonly string[];
  /** Critical declared faces for this rendered document, deduplicated by URL. */
  fontPreloads?: readonly import("../fonts/types").FontPreload[];
  /**
   * The generated `@font-face` rules, when they are small enough to ride in the
   * document (`web.fontStylesheet.inlineMaxBytes`). `<Head/>` renders them as a
   * `<style>` carrying {@link nonce}; the font stylesheet is then absent from
   * {@link stylesheetUrls}. Absent means the stylesheet is linked, or the app
   * declares no fonts.
   */
  fontStylesheetCss?: string;
  /**
   * `fetchpriority` for the hydration `<link rel="modulepreload">` tags
   * (`web.scripts.preloadPriority`). A `<Head preloadPriority>` prop wins over
   * it. Absent renders no attribute.
   */
  modulePreloadPriority?: import("./scripts-config").ModulePreloadPriority;
  /**
   * The browser module appended after the server-rendered document, rendered
   * by `<Scripts/>` as a `<script type="module">` carrying the same `nonce`
   * as the hydration payload script. Same Stage 1 move as
   * {@link stylesheetUrls} — this used to be a post-render splice
   * (`installHydrationClientModule`); it is now real React output, gated by
   * the same non-hydrating check the payload script already uses (a
   * `renderPageFailure` document, which has no trustworthy triple to
   * hydrate against, never gets one — regardless of whether this URL is
   * present).
   */
  hydrationClientModuleUrl?: string;
  /** Multi-site bootstrap marker carried with the initial document slots. */
  siteKey?: string;
  /**
   * Modules the browser can discover early through `<Head/>`: the selected
   * hydration entry, its static imports, and the matched route's page, layout,
   * root and setup dependencies. The executable entry renders in `<Scripts/>`.
   */
  hydrationClientModulePreloadUrls?: readonly string[];
  /**
   * The `<link rel="alternate" hreflang>` set for THIS request — design note
   * §D.2, built by `server/resolve-locale-alternates.ts` and rendered
   * verbatim by `<Head/>`. `undefined` for a page that is not locale-routed
   * at all (strategy `"none"` and not a `:locale` route), and also whenever
   * the page's own resolved `metadata.alternates` is set (`render-page.ts`) —
   * an author who declared explicit per-locale hreflang targets (per-locale
   * content slugs) owns the whole set, so the framework never renders a
   * second, possibly-conflicting one alongside it. `<Head/>` still renders
   * `metadata.alternates` itself, through `resolveMetadataDescriptors`, same
   * as any other metadata-driven `<link>`.
   */
  localeAlternates?: readonly { readonly hreflang: string; readonly href: string }[];
  /**
   * The runtime locale-routing table for THIS request — released blocker fix:
   * a PRODUCTION browser build resolves `web.localeRouting` at BUILD time
   * (`vite/page-registry-plugin.ts` + `build/generate-locale-routing.ts`,
   * exported as `virtual:warlock/pages`'s `localeRouting`), which is wrong
   * whenever the app config wasn't loaded at build time or differs per
   * environment — the browser then hydrates with `{ strategy: "none" }` even
   * though the server is actively locale-routing, and `<Link>`
   * prefixing/`changeLocaleCode` go dead in prod.
   *
   * The fix: the SERVER document carries the table it actually resolved.
   * `<Head/>` (`components/head.ts`) renders it as a
   * `<meta name="warlock-locale-routing">` tag; the hydration entry
   * (`entry/publish-document-locale-routing.ts`) reads that meta BEFORE
   * mount and publishes it, falling back to the build-time
   * `virtual:warlock/pages` value only when the meta is absent or malformed.
   * Set by `resolveDocumentLocaleRouting()` (`server/resolve-locale-alternates.ts`)
   * from `readLocaleRouting()` — the SAME published table `localeAlternates`
   * above is built from — under the identical strategy-none/`:locale`-route
   * gate, so `undefined` here means the page is not locale-routed at all.
   */
  localeRouting?: LocaleRouting;
  /**
   * The browser route table for THIS page document: the named API routes its
   * client code can reach (`build/client-api-routes.ts`), never Core's whole
   * registry. A client navigation carries the same field for the new page, and
   * `client/install-payload-api-routes.ts` publishes it. Absent when the
   * document has none to offer; `<Scripts/>` then emits no table.
   */
  namedApiRoutes?: NamedApiRouteMetadata;
  /**
   * The browser-applied config values that differ from their defaults
   * (`web.prefetch`, `web.localePreference`), resolved once per process by
   * `server/client-runtime-config.ts`. `<Scripts/>` renders them as their own
   * `<script id="__WARLOCK_CLIENT_CONFIG__">`; absent when every value is at
   * its default, so such pages embed nothing.
   */
  clientConfig?: ClientRuntimeConfig;
};

export const DocumentContext = sharedContext<DocumentContextValue | undefined>(
  "WarlockDocumentContext",
  undefined,
);

/**
 * Require the page pipeline's universal document state. The payload id and
 * escaping helpers remain exported above for the existing server seam.
 */
export function useDocumentContext(componentName: string): DocumentContextValue {
  const value = useContext(DocumentContext);

  if (!value) {
    throw new Error(
      `<${componentName}/> was rendered outside the page pipeline's document context ` +
        "(web/src/components/document-context.ts). Fix: only render it inside " +
        "an App/Layout/Page component tree the pipeline itself renders.",
    );
  }

  return value;
}
