import { beginHydration } from "../client/hydration-timing";
import { createElement } from "react";
import { buildHydrationDocument } from "../client/build-hydration-document";
import { buildHydratedTree } from "../client/build-hydrated-tree";
import { hydratePage } from "../client/hydrate-page";
import { NavigationRoot } from "../client/navigation/navigation-root";
import { readDocumentPrefetchModuleHints } from "../client/navigation/prefetch-module-hints";
import type { ClientPageEntry } from "../client/runtime/types";
import type { LocaleRouting } from "../routing/locale-routing";
import { publishRouteTable } from "../routing/route-table";
import { readDocumentClientConfig } from "../client/runtime-config";
import { publishDocumentLocaleRouting } from "./publish-document-locale-routing";
import { publishDocumentNamedApiRoutes } from "./publish-document-named-api-routes";

/** Starts hydration and navigation with the registry supplied by the document's entry. */
export function startHydration(
  pages: readonly ClientPageEntry[],
  localeRouting: LocaleRouting,
  strictMode: boolean,
): void {
  beginHydration();
  // Publish before the first React render so Link and href() can resolve names
  // and use the locale strategy from the server-rendered document.
  publishRouteTable(pages, "hydration client entry");
  publishDocumentLocaleRouting(localeRouting);
  publishDocumentNamedApiRoutes();
  // Applied before the first render: prefetch timing and the locale cookie lifetime.
  readDocumentClientConfig();
  readDocumentPrefetchModuleHints(document);

  // NavigationRoot renders the initial tree verbatim, then swaps it on navigation.
  hydratePage(
    async (payload) => {
      return buildHydratedTree(pages, payload, (tree, app) =>
        buildHydrationDocument(
          app,
          payload,
          createElement(NavigationRoot, {
            pages,
            initialPayload: payload,
            initialTree: tree,
            buildTree: buildHydratedTree,
          }),
        ),
      );
    },
    { strictMode, documentRoot: true },
  );
}
