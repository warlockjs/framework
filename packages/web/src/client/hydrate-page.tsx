import { createElement, StrictMode, startTransition, type ReactNode } from "react";
import { LocaleProvider } from "../localization";
import { scopedPayloadTranslations } from "./install-payload-translations";
import { hydrateRoot, type RootOptions } from "react-dom/client";
import {
  DocumentContext,
  HYDRATION_ROOT_ID,
  type DocumentContextValue,
} from "../components/document-context";
import { readHydrationPayload, type HydrationDocumentPayloadSource } from "../hydration-payload";
import { hydrateShared } from "../shared";
import { readClientConfigScript } from "./runtime-config";
import { readNamedApiRoutes } from "../routing/named-api-routes";
import { LOCALE_ROUTING_META_NAME } from "../routing/locale-routing-meta-name";
import type { LocaleRouting } from "../routing/locale-routing";
import { installSession } from "../session/use-user";
import { LevelErrorBoundary } from "./build-hydrated-tree";
import { describeHydrationMismatch, formatHydrationMismatch } from "./describe-hydration-mismatch";
import { DefaultErrorBoundary } from "./default-error-boundary";
import { replayStashedNavigationFailure } from "./navigation-failure-stash";
import { reportClientError } from "./report-client-error";
import { installStreamClosedRejection, prepareDeferredPageData } from "./runtime/defer-registry";
import { installHydrationSite } from "./hydrate-site";
import { readDocumentSlots } from "./read-document-slots";

/**
 * Installs the `window`-level floor of card 1db238ca's client error
 * reporting: an uncaught `window` error and an unhandled promise rejection
 * each report exactly once through `reportClientError` (console floor plus
 * the app-owned `onClientError` callback, when registered). Guarded by
 * {@link windowErrorReportersInstalled} so a second `hydratePage()` call in
 * the SAME document (a test harness re-invoking it, most notably) never
 * double-registers the listeners.
 */
let windowErrorReportersInstalled = false;

function installWindowErrorReporters(): void {
  if (windowErrorReportersInstalled) return;
  if (typeof window === "undefined") return;

  windowErrorReportersInstalled = true;

  window.addEventListener("error", (event: ErrorEvent) => {
    reportClientError("an uncaught window error", event.error ?? event.message, {
      kind: "window-error",
      pathname: window.location.pathname,
    });
  });

  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    reportClientError("an unhandled promise rejection", event.reason, {
      kind: "unhandled-rejection",
      pathname: window.location.pathname,
    });
  });
}

/**
 * The server's locale-routing table, read back from the
 * `<meta name="warlock-locale-routing">` tag `<Head/>` rendered from it. The
 * document's inline payload leaves its own copy out (`components/scripts.ts`),
 * so this is how the hydrated `<Head/>` renders the same tag. Parsed as-is,
 * so re-serializing it yields the exact `content` the server wrote.
 */
function readDocumentLocaleRouting(): LocaleRouting | undefined {
  const content = document
    .querySelector(`meta[name="${LOCALE_ROUTING_META_NAME}"]`)
    ?.getAttribute("content");

  if (!content) return undefined;

  try {
    return JSON.parse(content) as LocaleRouting;
  } catch {
    return undefined;
  }
}

/** Test-only: allow a spec to re-install the listeners against a fresh `window`. */
export function resetWindowErrorReportersForTests(): void {
  windowErrorReportersInstalled = false;
}

/**
 * Development only: names the first mismatching node of a hydration error,
 * read from the diff React 19 puts in the error message. Logs nothing when
 * the error carries no diff.
 */
export function logHydrationMismatchInDevelopment(error: unknown): void {
  if (!import.meta.env?.DEV) return;

  const mismatch = describeHydrationMismatch(error instanceof Error ? error.message : "");

  if (mismatch) console.warn(formatHydrationMismatch(mismatch));
}

/**
 * `hydrateRoot`'s own React 19 error hooks, wired to the SAME reporting seam
 * (card 1db238ca) — `onRecoverableError` fires for a hydration mismatch React
 * recovered from by re-rendering client-side; `onCaughtError`/`onUncaughtError`
 * fire for an error an app boundary caught/failed to catch DURING this
 * hydration render specifically (framework boundary failures after hydration
 * go through `DefaultErrorBoundary` instead — see `default-error-boundary.tsx`).
 */
const hydrationErrorHooks: Pick<
  RootOptions,
  "onRecoverableError" | "onCaughtError" | "onUncaughtError"
> = {
  onRecoverableError: (error) => {
    logHydrationMismatchInDevelopment(error);
    reportClientError("React recovered from a hydration mismatch", error, {
      kind: "hydration",
      pathname: typeof window === "undefined" ? undefined : window.location.pathname,
    });
  },
  onCaughtError: (error, errorInfo) => {
    // Root options live for the root's WHOLE lifetime. The framework's own
    // boundaries already report from `componentDidCatch`, so reporting them
    // here too would log every floor catch twice.
    const boundary = errorInfo?.errorBoundary;

    if (boundary instanceof LevelErrorBoundary || boundary instanceof DefaultErrorBoundary) return;

    reportClientError("an error was caught by an app boundary", error, {
      kind: "boundary",
      pathname: typeof window === "undefined" ? undefined : window.location.pathname,
    });
  },
  onUncaughtError: (error) => {
    reportClientError("an uncaught error reached hydration with no boundary", error, {
      kind: "hydration",
      pathname: typeof window === "undefined" ? undefined : window.location.pathname,
    });
  },
};

/**
 * Receives the VALIDATED payload and returns the ReactNode to hydrate. A
 * callback rather than a ready-made ReactNode: composing the real Layout(Page)
 * tree needs `payload.layoutData`/`pageData`/`shared`, which only exist after
 * `readHydrationPayload()` has already succeeded — building the tree first and
 * validating second would get the order backwards.
 *
 * A Promise is allowed because the real composer resolves the page's chunk
 * through the registry's dynamic `import()`. Returning it does NOT move the
 * payload check later: the callback is still only reached once the payload has
 * validated, and only the tree it produces is awaited.
 */
export type BuildHydratedTree = (
  payload: HydrationDocumentPayloadSource,
) => ReactNode | Promise<ReactNode>;

/** Client-entry flags resolved from static build configuration. */
export type HydratePageOptions = {
  /** Apply React's development checks to the complete hydrated tree. */
  strictMode?: boolean;
  /** The entry composes the complete server document, preserving useId ancestry. */
  documentRoot?: boolean;
};

function isPromise(value: ReactNode | Promise<ReactNode>): value is Promise<ReactNode> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * When the payload carries a `deferred` key list (Stage 2 implementation
 * contract, rule 3), replaces each deferred `pageData` entry with a
 * registry-backed promise BEFORE hydration, and arms the stream-closed
 * rejection for `DOMContentLoaded`. Absent `deferred` leaves `pageData`
 * completely untouched and installs nothing on `window` — this is the one
 * branch point between the deferred and non-deferred hydration paths, so
 * every other line of `hydratePage` stays byte-for-byte the same either way.
 */
function prepareDeferredPayload(payload: HydrationDocumentPayloadSource): void {
  if (payload.deferred === undefined) return;

  if (isPlainRecord(payload.pageData)) {
    prepareDeferredPageData(payload.pageData, payload.deferred);
  }

  installStreamClosedRejection();
}

/**
 * The awaited path's failure sink. By the time a `buildTree` promise rejects
 * the synchronous stack is gone, so there is no caller left to throw at — and
 * an un-attached rejection is a blank console, which is the silent-failure
 * class this pipeline keeps regressing into. Reported loudly, and deliberately
 * WITHOUT touching `#vessel`: the server's markup is correct and visible, it is
 * only un-hydrated, so clearing it would turn a degraded page into a blank one.
 */
function reportHydrationFailure(error: unknown): void {
  console.error(
    "Warlock hydration failed after the page tree was requested. The server-rendered " +
      "markup is left on screen un-hydrated; #vessel was not cleared.",
    error,
  );
}

/**
 * The entry supplies a complete document tree and sets `documentRoot`, keeping
 * React's useId ancestry identical to SSR. The vessel is still required as the
 * stable navigation container. Subtree callers may omit the option.
 * `readHydrationPayload` (web/src/hydration-payload.ts)
 * is the one place ABSENT/MALFORMED are decided, so this
 * function does not re-implement that check — reusing it is what keeps the
 * two throw messages from drifting apart at a second site. On ABSENT/MALFORMED
 * it throws before touching `#vessel`, so the server-rendered markup stays
 * visible; nothing is cleared or re-rendered.
 *
 * Order is load-bearing and unchanged by the async tree: payload validated,
 * shared snapshot installed, `#vessel` resolved and its absence thrown on — all
 * SYNCHRONOUSLY, so those three failures still reject the call itself — and
 * only then is the tree built and, if it is a promise, awaited. Nothing is
 * cleared on any failure path.
 */
export function hydratePage(buildTree: BuildHydratedTree, options: HydratePageOptions = {}): void {
  installWindowErrorReporters();
  // FIRST, before anything in this document can fail: if the previous document
  // fell back to this full load because of an error, log that ROOT CAUSE ahead
  // of whatever this one reports next.
  replayStashedNavigationFailure();
  installHydrationSite(document);

  const payload = readHydrationPayload(document);

  // NOT installed here: `installPayloadTranslations` (`install-payload-
  // translations.ts`) is called from inside `buildTree` itself —
  // `entry/index.ts`'s callback runs `buildHydratedTree`, which is also the
  // one function every navigation, `refresh()` and `changeLocaleCode()` swap
  // funnels through — so installing here too would extend the same locale
  // twice on every initial hydration for no second effect. `useTrans()`
  // (`../localization.tsx`) reads `@mongez/localization`'s process-global
  // table, and nothing else on the client ever fills it; `buildTree` is still
  // called, and awaited, before `mount()` below, so the table is filled
  // before the first client render regardless of which callback does it.
  prepareDeferredPayload(payload);

  hydrateShared(payload.shared);
  // SessionContext supplies this value only during SSR. Seed the client store
  // before React's first render so useUser() hydrates against the same user.
  // On a full load the prefetch cache is empty, making its eviction harmless.
  installSession(payload.session);

  const mountElement = document.getElementById(HYDRATION_ROOT_ID);

  if (mountElement === null) {
    throw new Error(
      `Warlock hydration aborted: no element with id "${HYDRATION_ROOT_ID}" was found. The ` +
        `server is expected to render <div id="${HYDRATION_ROOT_ID}"> as the hydration mount ` +
        "point (web/src/components/default-app.tsx)." +
        legacyRootHint(),
    );
  }

  // The document's route table travels in its own script, not in the payload's
  // `document` slot (`<Scripts/>` leaves the copy out so the table ships once).
  // The entry has already published it, so the server's context is rebuilt from
  // that: without it `<Scripts/>` would render no table script here and the
  // hydrated tree would not match the server's markup.
  const namedApiRoutes = payload.document?.namedApiRoutes ?? readNamedApiRoutes();
  // Same for the locale-routing table, which travels in its own meta tag.
  const localeRouting = payload.document?.localeRouting ?? readDocumentLocaleRouting();
  // And for the browser-applied config values, which travel in their own script.
  const clientConfig = payload.document?.clientConfig ?? readClientConfigScript(document);

  const value: DocumentContextValue = {
    // The slots the inline payload leaves out, rebuilt from the document's own
    // elements; a payload that still carries one (an older server) wins.
    ...readDocumentSlots(document),
    ...payload.document,
    ...(namedApiRoutes === undefined ? {} : { namedApiRoutes }),
    ...(localeRouting === undefined ? {} : { localeRouting }),
    ...(clientConfig === undefined ? {} : { clientConfig }),
    metadata: payload.metadata,
    payload,
  };

  // Hydrated as a transition: at default priority React hydrates the whole
  // tree in one task that never yields (a ~470ms long task on a throttled
  // phone for a modest page). A transition lane lets the reconciler yield
  // between units of work, and a click during hydration still hydrates its
  // target first.
  const mount = (tree: ReactNode): void => {
    const content =
      options.documentRoot === true ? (
        <LocaleProvider locale={payload.locale} translations={scopedPayloadTranslations(payload)}>
          {tree}
        </LocaleProvider>
      ) : (
        tree
      );
    startTransition(() => {
      hydrateRoot(
        options.documentRoot === true ? document : mountElement,
        options.strictMode === true ? (
          createElement(
            StrictMode,
            undefined,
            <DocumentContext.Provider value={value}>{content}</DocumentContext.Provider>,
          )
        ) : (
          <DocumentContext.Provider value={value}>{content}</DocumentContext.Provider>
        ),
        hydrationErrorHooks,
      );
    });
  };

  const tree = buildTree(payload);

  if (isPromise(tree)) {
    // `void` on an ALREADY-handled chain: the rejection handler is attached
    // here, so nothing escapes as an unhandled rejection.
    void tree.then(mount, reportHydrationFailure);

    return;
  }

  mount(tree);
}

/**
 * Apps created before 5.14 may still render `<div id="root">` in their own
 * `src/web/root.tsx`; name the rename instead of only reporting a missing id.
 */
function legacyRootHint(): string {
  if (document.getElementById("root") === null) {
    return "";
  }

  return (
    ` Found <div id="root"> instead: the hydration mount was renamed to "${HYDRATION_ROOT_ID}" ` +
    "in 5.14; update src/web/root.tsx."
  );
}
