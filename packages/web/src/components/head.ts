import { createElement, Fragment, type ReactElement } from "react";
import {
  MANAGED_DYNAMIC_ATTRIBUTE,
  resolveMetadataDescriptors,
  resolveViewport,
  type MetadataDescriptor,
} from "../metadata/metadata-descriptors";
import { isNonHydrating } from "../server/page-render-bundle";
import { useDocumentContext } from "./document-context";
import { translationPreloadLinks } from "./translation-preload";
import { DOCUMENT_SLOT, DOCUMENT_SLOT_ATTRIBUTE } from "./document-slot-marker";
import { assertModulePreloadPriority, type ModulePreloadPriority } from "./scripts-config";
import { LOCALE_ROUTING_META_NAME } from "../routing/locale-routing-meta-name";

function renderDescriptor(descriptor: MetadataDescriptor): ReactElement {
  switch (descriptor.kind) {
    case "title":
      return createElement("title", { key: descriptor.key }, descriptor.attrs.value);
    case "meta":
      return createElement("meta", {
        key: descriptor.key,
        [descriptor.attrs.attribute === "http-equiv" ? "httpEquiv" : descriptor.attrs.attribute]:
          descriptor.attrs.name,
        content: descriptor.attrs.content,
        ...(descriptor.dynamic ? { [MANAGED_DYNAMIC_ATTRIBUTE]: descriptor.key } : {}),
      });
    case "link": {
      const { crossorigin, hreflang, ...rest } = descriptor.attrs;

      return createElement("link", {
        key: descriptor.key,
        ...rest,
        ...(hreflang === undefined ? {} : { hrefLang: hreflang }),
        ...(crossorigin === undefined ? {} : { crossOrigin: crossorigin }),
        ...(descriptor.dynamic ? { [MANAGED_DYNAMIC_ATTRIBUTE]: descriptor.key } : {}),
      });
    }
  }
}

export type HeadProps = {
  /**
   * `fetchpriority` for the hydration `<link rel="modulepreload">` tags this
   * `<Head/>` renders, overriding `web.scripts.preloadPriority` for the page.
   * `"high"` or `"low"` hints the browser's scheduler, `"auto"` writes the
   * default explicitly. Omitted: the config value, and with none, no attribute.
   */
  preloadPriority?: ModulePreloadPriority;
};

/**
 * OPTIONAL placement override for the framework's `<head>` injection — the
 * page's `metadata` output, the stylesheet/preload tags and the
 * canonical/alternate links land here when it is present, and at the default
 * position when it is not (root.tsx:85-92). It says WHERE; its one prop,
 * {@link HeadProps.preloadPriority}, only tunes how the module preloads are
 * fetched.
 *
 * The metadata tags themselves come from {@link resolveMetadataDescriptors} —
 * the SAME ordered descriptor list `client/navigation/document-metadata.ts`
 * applies after a client-side navigation, so the two agree by construction
 * rather than by two hand-kept lists of fallback rules.
 */
export function Head(props: HeadProps = {}): ReactElement {
  const {
    metadata,
    fontPreloads,
    fontStylesheetCss,
    modulePreloadPriority,
    nonce,
    stylesheetUrls,
    localeAlternates,
    localeRouting,
    hydrationClientModulePreloadUrls,
    payload,
  } = useDocumentContext("Head");

  const viewport = resolveViewport(metadata);
  const hydrate = !isNonHydrating(payload);
  const preloadPriority =
    assertModulePreloadPriority(props.preloadPriority, "<Head preloadPriority>") ??
    modulePreloadPriority;

  return createElement(
    Fragment,
    null,
    createElement("meta", { charSet: "utf-8" }),
    // Document-level like the charset: rendered here, never managed
    // by client navigation. See `resolveViewport`.
    ...(viewport === undefined
      ? []
      : [createElement("meta", { key: "viewport", name: "viewport", content: viewport })]),
    // Discover the hydration entry, its static imports, and this route's setup
    // modules before the browser reaches the entry script in <Scripts/>.
    ...(hydrate ? (hydrationClientModulePreloadUrls ?? []) : []).map((url) =>
      createElement("link", {
        key: `modulepreload-${url}`,
        rel: "modulepreload",
        href: url,
        ...(preloadPriority === undefined ? {} : { fetchPriority: preloadPriority }),
        [DOCUMENT_SLOT_ATTRIBUTE]: DOCUMENT_SLOT.modulePreload,
      }),
    ),
    // The shared translation table the client fetches before hydrating.
    ...(hydrate ? translationPreloadLinks(payload?.translationAssets) : []),
    ...[...new Map((fontPreloads ?? []).map((face) => [face.href, face])).values()].map((face) =>
      createElement("link", {
        key: `font-${face.href}`,
        rel: "preload",
        as: "font",
        type: face.type,
        href: face.href,
        crossOrigin: "anonymous",
        [DOCUMENT_SLOT_ATTRIBUTE]: DOCUMENT_SLOT.fontPreload,
      }),
    ),
    ...resolveMetadataDescriptors(metadata).map(renderDescriptor),
    // Design note §D.2 — framework-owned, not a `MetadataDescriptor`: these
    // are derived from the request/route, never from a page's own
    // `metadata` export (which `resolveMetadataDescriptors` already covers
    // via `canonical`), so they need no slot in that descriptor list.
    ...(localeAlternates ?? []).map((alternate) =>
      createElement("link", {
        key: `alternate-${alternate.hreflang}`,
        rel: "alternate",
        hrefLang: alternate.hreflang,
        href: alternate.href,
        [DOCUMENT_SLOT_ATTRIBUTE]: DOCUMENT_SLOT.alternate,
      }),
    ),
    // RELEASE BLOCKER fix: carries the SERVER's runtime `LocaleRouting`
    // across the document boundary so the browser stops relying on the
    // build-time `virtual:warlock/pages` guess. `JSON.stringify` produces
    // the `content` attribute VALUE; React (not string concatenation) does
    // the HTML-attribute escaping when it renders this element, so there is
    // no manual escaping here. See `DocumentContextValue.localeRouting` and
    // `entry/publish-document-locale-routing.ts` (the reader).
    ...(localeRouting
      ? [
          createElement("meta", {
            key: "locale-routing",
            name: LOCALE_ROUTING_META_NAME,
            content: JSON.stringify(localeRouting),
          }),
        ]
      : []),
    // Rendered last, mirroring where the framework's old post-render splice
    // inserted them (right before `</head>`, after everything else the
    // document already put there) — see `stylesheetUrls` on
    // `DocumentContextValue`.
    // Small @font-face sets travel inline (`web.fontStylesheet`): no second
    // render-blocking request, and the request's CSP nonce rides on the element
    // (hidden from the DOM by the browser, so hydration skips the comparison).
    ...(fontStylesheetCss
      ? [
          createElement("style", {
            key: "font-css",
            nonce,
            suppressHydrationWarning: true,
            [DOCUMENT_SLOT_ATTRIBUTE]: DOCUMENT_SLOT.fontStyle,
            dangerouslySetInnerHTML: { __html: fontStylesheetCss },
          }),
        ]
      : []),
    ...(stylesheetUrls ?? []).map((url) =>
      createElement("link", {
        key: url,
        rel: "stylesheet",
        href: url,
        [DOCUMENT_SLOT_ATTRIBUTE]: DOCUMENT_SLOT.stylesheet,
      }),
    ),
  );
}
