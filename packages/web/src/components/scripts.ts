import { createElement, Fragment, type ReactElement } from "react";
import { stringify } from "devalue";
import { escapePayload, PAYLOAD_SCRIPT_ID, useDocumentContext } from "./document-context";
import {
  DOCUMENT_SLOT,
  DOCUMENT_SLOT_ATTRIBUTE,
  INLINE_PAYLOAD_OMITTED_DOCUMENT_SLOTS,
} from "./document-slot-marker";
import { isNonHydrating } from "../server/page-render-bundle";
import { CLIENT_CONFIG_SCRIPT_ID } from "../client/runtime-config";
import { NAMED_API_ROUTES_SCRIPT_ID } from "../entry/publish-document-named-api-routes";

const OMITTED_SLOTS: ReadonlySet<string> = new Set(INLINE_PAYLOAD_OMITTED_DOCUMENT_SLOTS);

export type ScriptsProps = {
  /** Per-request CSP nonce for the inline payload script (root.tsx:119). */
  nonce?: string;
};

/**
 * Renders the serialized loader data/`shared` payload, followed by the
 * hydration client entry module — both through React, so streaming SSR can
 * flush them as part of the normal render instead of needing a finished HTML
 * string to splice into. The client module used to be spliced into the
 * rendered HTML string after the fact
 * (`create-page-route-handler.ts`'s old `installHydrationClientModule`); it
 * is now real output from this component, in the same document-context slot
 * the payload script already reads, so both carry the request's CSP nonce
 * and both disappear together on a non-hydrating document.
 */
export function Scripts(props: ScriptsProps): ReactElement {
  const context = useDocumentContext("Scripts");
  if (isNonHydrating(context.payload))
    return context.islandModuleUrl
      ? createElement("script", {
          type: "module",
          src: context.islandModuleUrl,
          nonce: props.nonce ?? context.nonce,
        })
      : createElement(Fragment, null);

  const { payload, nonce, hydrationClientModuleUrl, namedApiRoutes, siteKey, clientConfig } =
    context;
  const { traceSerialization } = context;
  // The route table has its own script (below), and the locale-routing table
  // its own `<meta name="warlock-locale-routing">` tag (`<Head/>`), so the
  // copies the payload's `document` slot holds are left out of this one: each
  // would ship twice. The same goes for the stylesheet, preload, alternate and
  // entry-script slots: `<Head/>` and this component already render them as
  // elements. The browser rebuilds all of them from the document before it
  // hydrates (`client/hydrate-page.tsx`, `client/read-document-slots.ts`).
  const documentSource: Record<string, unknown> = payload.document ?? contextDocumentSlots(context);
  const documentSlots: Record<string, unknown> = {};
  for (const key of Object.keys(documentSource)) {
    if (!OMITTED_SLOTS.has(key)) documentSlots[key] = documentSource[key];
  }
  const documentPayload = { ...payload, document: documentSlots };

  // Explicit prop wins: v5/app's root.tsx passes `shared.nonce` today
  // (root.tsx:119) and must keep working unchanged. Only an absent prop falls
  // back to the framework's nonce slot (document-context.ts).
  const resolvedNonce = props.nonce ?? nonce;
  // Browsers hide a nonce from the DOM (`getAttribute("nonce")` reads "") whenever the
  // response carries a Content-Security-Policy header, which the default security headers
  // always send. Hydration would then report every nonced script as a mismatch.
  const nonceAttributes = { nonce: resolvedNonce, suppressHydrationWarning: true };

  return createElement(
    Fragment,
    null,
    // `dangerouslySetInnerHTML`, not children: the serializer's escaped output
    // must reach the document byte-for-byte. React's default child-text
    // escaping (HTML-entity escaping) would double-process it and corrupt the
    // JSON (spike P7's escaping contract).
    createElement("script", {
      id: PAYLOAD_SCRIPT_ID,
      // devalue is the page-data wire format (standing ruling): its output is
      // JSON-compatible text (no executable JS — `uneval` is never used here),
      // so this stays a valid `application/json` script even though it now
      // carries Date/Map/Set/BigInt/undefined/cyclic references JSON alone
      // cannot represent.
      type: "application/json",
      ...nonceAttributes,
      dangerouslySetInnerHTML: {
        __html: traceSerialization
          ? traceSerialization(() => escapePayload(stringify(documentPayload)))
          : escapePayload(stringify(documentPayload)),
      },
    }),
    namedApiRoutes === undefined
      ? null
      : createElement("script", {
          id: NAMED_API_ROUTES_SCRIPT_ID,
          type: "application/json",
          ...nonceAttributes,
          dangerouslySetInnerHTML: { __html: escapePayload(stringify(namedApiRoutes)) },
        }),
    clientConfig === undefined
      ? null
      : createElement("script", {
          id: CLIENT_CONFIG_SCRIPT_ID,
          type: "application/json",
          ...nonceAttributes,
          dangerouslySetInnerHTML: { __html: escapePayload(JSON.stringify(clientConfig)) },
        }),
    hydrationClientModuleUrl !== undefined
      ? createElement("script", {
          type: "module",
          ...nonceAttributes,
          src: hydrationClientModuleUrl,
          [DOCUMENT_SLOT_ATTRIBUTE]: DOCUMENT_SLOT.entry,
          ...(siteKey === undefined ? {} : { "data-warlock-site": siteKey }),
        })
      : null,
  );
}

/** The document context without its payload and metadata: the slots the payload carries when it has no `document` of its own. */
function contextDocumentSlots(context: object): Record<string, unknown> {
  const {
    payload: _payload,
    metadata: _metadata,
    traceSerialization: _trace,
    ...document
  } = context as Record<string, unknown>;
  return document;
}
