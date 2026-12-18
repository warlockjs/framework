/**
 * Shared loader, route, translation and session data for both SSR and client
 * navigation. Only the document renderer needs the full set of asset slots.
 */
import { getKeywordsListOf } from "@mongez/localization";
import { DevalueError, stringify } from "devalue";
import type { HydrationDocumentPayloadSource } from "../components/document-context";
import type { PageDataBundle } from "./execute-page-request";
import { assertPageDataSerializable } from "./page-data-serialization-error";
import { globalTranslationDelivery } from "./global-translations";
import { markNonHydrating } from "./page-render-bundle";

/**
 * Levels without a loader resolve to `undefined`, but the hydration contract
 * requires every data key to be PRESENT.
 *
 * An intentional `null` is preserved — a loader that returned `null` said
 * something, and flattening it would erase that. Only "no data at all" becomes
 * an empty object.
 */
function serializableData(data: unknown): unknown {
  return data === undefined ? {} : data;
}

/** Attribute a session wire failure to the resolver that produced the user. */
function assertSessionUserSerializable(
  session: HydrationDocumentPayloadSource["session"],
  route: string,
): void {
  if (session === undefined) return;

  try {
    stringify(session.user);
  } catch (error) {
    if (error instanceof DevalueError) {
      throw new Error(
        `Cannot serialize the user returned by web.session's resolver for route "${route}" ` +
          `(key path: ${error.path.length > 0 ? error.path : "<root>"}): ${error.message}. ` +
          "The web.session resolver must return a plain user projection that devalue can put on the hydration wire.",
        { cause: error },
      );
    }

    throw error;
  }
}

/**
 * The WIRE view of `pageData` for a page that called `defer()` (Stage 2
 * implementation contract, rule 3): every resolved key untouched, every
 * DEFERRED key removed — a live `Promise` is not JSON-safe, and its
 * settlement streams separately as a `__WARLOCK_DEFER__` chunk
 * (`server/defer-emission.ts`), never inlined here. A page with no deferred
 * keys returns `pageData` completely unchanged.
 */
function wirePageData(pageData: unknown, deferredKeys: string[] | undefined): unknown {
  const resolved = serializableData(pageData);

  if (deferredKeys === undefined || deferredKeys.length === 0) return resolved;
  if (typeof resolved !== "object" || resolved === null) return resolved;

  const wire: Record<string, unknown> = { ...(resolved as Record<string, unknown>) };

  for (const key of deferredKeys) delete wire[key];

  return wire;
}

/** Optional payload keys supplied by the page-action and session stages. */
export type BuildHydrationPayloadExtras = {
  readonly actionData?: HydrationDocumentPayloadSource["actionData"];
  readonly session?: HydrationDocumentPayloadSource["session"];
};

type GlobalDelivery = NonNullable<ReturnType<typeof globalTranslationDelivery>>;

/** The global delivery a bundle already asked for, so one request prunes its table once. */
const globalDeliveries = new WeakMap<
  PageDataBundle,
  { delivery: GlobalDelivery; locale: string; delivered: ReturnType<GlobalDelivery["deliver"]> }
>();

/**
 * A data request builds the payload again for its response, and an error page
 * rebuilds it for its own document. Pruning the registry's table is
 * a walk over every key, so the result is kept on the request's bundle: one
 * walk per request instead of one per payload.
 */
function deliverGlobalOnce(bundle: PageDataBundle, locale: string) {
  const delivery = globalTranslationDelivery();

  if (delivery === undefined) return undefined;

  const known = globalDeliveries.get(bundle);

  if (known !== undefined && known.delivery === delivery && known.locale === locale) {
    return known.delivered;
  }

  const delivered = delivery.deliver(bundle.route.name, locale);
  globalDeliveries.set(bundle, { delivery, locale, delivered });

  return delivered;
}

/**
 * The devalue text of the three loader-data sections of a payload this module
 * built, produced by its serializability check. The payload budget reads them
 * instead of serializing the same values again (`payload-budget.ts`). Keyed by
 * the payload object, which no caller mutates between building and measuring.
 */
export type SerializedPayloadSections = {
  readonly app: string;
  readonly layout: string;
  readonly page: string;
};

const serializedSections = new WeakMap<object, SerializedPayloadSections>();

/** The section text {@link buildHydrationPayload} recorded for `payload`, if it built it. */
export function serializedPayloadSections(
  payload: HydrationDocumentPayloadSource,
): SerializedPayloadSections | undefined {
  return serializedSections.get(payload);
}

/** The payload object plus the values its serializability check covers. */
type AssembledPayload = {
  payload: HydrationDocumentPayloadSource;
  appData: unknown;
  layoutData: unknown;
  pageData: unknown;
  session: HydrationDocumentPayloadSource["session"];
};

/**
 * Validate the loader-data levels and the session user, in this order, with
 * the level and route attached to the first failure. Returns the text of the
 * three data levels.
 */
function assertPayloadSerializable(
  assembled: AssembledPayload,
  route: string,
): SerializedPayloadSections {
  // devalue is the wire format for every one of these (the ruling this file's
  // header already enforces for SHAPE now also covers SERIALIZABILITY): a
  // class instance, function or symbol a loader returned is caught HERE, with
  // the level and route attached, rather than surfacing later as an opaque
  // devalue throw from whichever wire path happens to serialize the combined
  // payload first.
  const app = assertPageDataSerializable(assembled.appData, "app", route);
  const layout = assertPageDataSerializable(assembled.layoutData, "layout", route);
  const page = assertPageDataSerializable(assembled.pageData, "page", route);
  assertSessionUserSerializable(assembled.session, route);

  return { app, layout, page };
}

export function buildHydrationPayload(
  bundle: PageDataBundle,
  locale: string,
  extras: BuildHydrationPayloadExtras = {},
  htmlOnly = false,
): HydrationDocumentPayloadSource {
  const assembled = assembleHydrationPayload(bundle, locale, extras);

  if (htmlOnly) return markNonHydrating(assembled.payload);

  const sections = assertPayloadSerializable(assembled, bundle.route.name);

  serializedSections.set(assembled.payload, sections);

  return assembled.payload;
}

/**
 * A swap keeps the original document. Drop its render-only slots while
 * retaining routing tables, site and locale data. The same projection is
 * used to compute a refresh revision from the initial SSR payload.
 */
export function navigationHydrationPayload(
  payload: HydrationDocumentPayloadSource,
): HydrationDocumentPayloadSource {
  if (payload.document === undefined) return payload;

  const {
    nonce: _nonce,
    stylesheetUrls: _styles,
    fontPreloads: _fonts,
    fontStylesheetCss: _fontCss,
    modulePreloadPriority: _priority,
    hydrationClientModuleUrl: _entry,
    hydrationClientModulePreloadUrls: _preloads,
    localeAlternates: _alternates,
    clientConfig: _clientConfig,
    ...document
  } = payload.document;

  return { ...payload, document };
}

/**
 * The devalue text of {@link buildHydrationPayload}'s payload — what a data
 * response, an NDJSON first line or a stored JSON variant sends.
 *
 * One serialization on success: the whole payload is serialized first, and
 * only when that fails are the levels checked one by one, so a failure still
 * raises the same {@link PageDataSerializationError} (level, key path, route)
 * that building the payload raises. A failure outside the checked levels
 * propagates as devalue reported it.
 */
export function serializeHydrationPayload(
  bundle: PageDataBundle,
  locale: string,
  extras: BuildHydrationPayloadExtras = {},
): string {
  const assembled = assembleHydrationPayload(bundle, locale, extras);

  try {
    return stringify(navigationHydrationPayload(assembled.payload));
  } catch (error) {
    assertPayloadSerializable(assembled, bundle.route.name);

    throw error;
  }
}

function assembleHydrationPayload(
  bundle: PageDataBundle,
  locale: string,
  extras: BuildHydrationPayloadExtras,
): AssembledPayload {
  if (bundle.routeTranslations !== undefined && bundle.routeTranslations.locale !== locale) {
    throw new Error(
      `Route translation snapshot locale ${JSON.stringify(bundle.routeTranslations.locale)} does not match payload locale ${JSON.stringify(locale)}.`,
    );
  }
  // Global-registry mode: the installed delivery prunes this route's keys and
  // publishes the shared table. Scoped payloads carry their own (see above).
  const globalDelivered =
    bundle.routeTranslations === undefined ? deliverGlobalOnce(bundle, locale) : undefined;
  const translationAssets =
    bundle.routeTranslations === undefined
      ? globalDelivered?.assets
      : bundle.routeTranslations.delivered?.assets;
  const appData = serializableData(bundle.appData);
  const layoutData = serializableData(bundle.layoutData);
  const pageData = wirePageData(bundle.pageData, bundle.deferredKeys);
  // `deferredKeys` (streamed, value removed from the wire) and
  // `inlinedDeferredKeys` (already awaited, value stays on the wire — see
  // `PageDataBundle.inlinedDeferredKeys`) are never both non-empty for the
  // same bundle, but both mean the same thing to the client: wrap this key
  // before handing it to `use()`.
  const deferredMarkerKeys = [
    ...(bundle.deferredKeys ?? []),
    ...(bundle.inlinedDeferredKeys ?? []),
  ];

  const session = extras.session ?? bundle.session;

  const payload: HydrationDocumentPayloadSource = {
    ...(bundle.document === undefined ? {} : { document: bundle.document }),
    appData,
    ...(bundle.live === undefined ? {} : { live: bundle.live }),
    layoutData,
    pageData,
    shared: serializableData(bundle.shared),
    // The server's own match, carried for the same reason `name` is: the params
    // are an ANSWER the router already gave, and re-deriving them in the
    // browser from `location.pathname` would be a second matcher disagreeing
    // with the server about the request it is hydrating. `{}` for a route with
    // no dynamic segments — a real answer, not a missing one.
    params: bundle.route.params,
    // Spread, so "the page produced no metadata" is the SAME shape here and on
    // the wire. `metadata: undefined` would be a key in the in-process object
    // and no key at all after `JSON.stringify` — one type, two payload shapes,
    // which is precisely the drift this file exists to prevent. Carried whole:
    // `<Head/>` renders every member of `MetadataOutput`, so anything narrowed
    // out here is a tag the first request has and a navigation does not.
    ...(bundle.metadata === undefined ? {} : { metadata: bundle.metadata }),
    ...(bundle.errorPage === undefined ? {} : { errorPage: bundle.errorPage }),
    ...(bundle.layoutSkipped === true ? { layoutSkipped: true as const } : {}),
    // The matched entry's own name, carried untransformed from stage 1
    // (`bundle.route.name` IS `matched.entry.name`, execute-page-request.ts).
    // The browser reads it to look up the page the server resolved rather than
    // re-matching the pathname — a second matcher can disagree with the server
    // about the very request it is hydrating, and on a client navigation it
    // would be disagreeing about a request the server already answered.
    name: bundle.route.name,
    locale,
    // ONLY `locale`'s own keywords — never `getTranslationsList()`'s full
    // table, which is every OTHER locale core globbed at boot too. `??  {}`
    // rather than propagating `null`: a locale with no registered keywords is
    // a valid, empty table for the browser, not a malformed payload
    // (`hydration-payload.ts`'s gate requires `translations` to be an
    // object).
    translations:
      bundle.routeTranslations !== undefined
        ? (bundle.routeTranslations.delivered?.keywords ?? bundle.routeTranslations.keywords)
        : (globalDelivered?.keywords ?? getKeywordsListOf(locale) ?? {}),
    ...(bundle.routeTranslations !== undefined ? { translationMode: "scoped" as const } : {}),
    // The shared table this page's translations are completed by. Scoped and
    // global payloads both carry one when delivery is installed; see
    // `translations/types.ts`.
    ...(translationAssets === undefined ? {} : { translationAssets }),
    // Same optional/never-empty rule as `metadata`/`errorPage` above — see
    // `HydrationDocumentPayloadSource.deferred`'s own doc comment.
    ...(deferredMarkerKeys.length === 0 ? {} : { deferred: deferredMarkerKeys }),
    // Omitted, never `undefined`, for the same in-process/wire parity reason as
    // `metadata` above.
    // A page action's outcome rides on the bundle (stage 5b), so every payload
    // writer carries it without each call site threading it through.
    ...((extras.actionData ?? bundle.actionData) === undefined
      ? {}
      : { actionData: extras.actionData ?? bundle.actionData }),
    // Stage 2.5 rides on the bundle, so the data (JSON/NDJSON) writers carry it too.
    ...(session === undefined ? {} : { session }),
  };

  return { payload, appData, layoutData, pageData, session };
}
