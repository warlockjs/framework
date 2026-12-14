import path from "node:path";
import type { ProductionBundleGlobal } from "./production-bundle";
import { resolvePageRouteIdentity } from "../routing/route-identity";
import type { Router } from "@warlock.js/core";
import type { ViteDevServer } from "vite";
// Type-only: `./install-page-routes` is the development installer and reaches
// `@babel/parser` through `../build/read-module-config`. `web-connector.ts`
// imports this module statically for `registeredPageFiles`, so its values are
// loaded inside `pageRoutesNeedReplacement`, which only development calls.
import type { InstalledPageRoute } from "./install-page-routes";
import { normalizePageModule } from "./normalize-page-module";
import { isNotFoundPageFile } from "./not-found-page";
import type { PageFileChanges } from "./page-file-change";
import { isErrorPageFilePath } from "./page-file-change";
import { TRANSLATION_ROUTE_SOURCE_FILE } from "./translation-route";

function pathKey(file: string): string {
  const normalized = path.resolve(file).replace(/\\/g, "/");

  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

/**
 * Every real page file currently represented in the route table. This includes
 * a custom `404.page.tsx`, which is intentionally absent from the public page
 * table because it has no linkable URL of its own.
 */
export function registeredPageFiles(
  routes: ReturnType<Router["list"]>,
  appSrcRoot: string,
): string[] {
  const sourceRoot = path.dirname(appSrcRoot);

  return [
    ...new Set(
      routes
        .filter((route) => route.isPage && route.sourceFile && !route.sourceFile.startsWith("\0"))
        .map((route) => path.resolve(sourceRoot, route.sourceFile)),
    ),
  ];
}

/**
 * Exact route-source owners replaced by a live page-table transaction: every
 * page owner, plus the translation table route, which the page installer
 * registers again on every install and so must be released with the pages.
 */
export function pageRouteSourceFiles(routes: ReturnType<Router["list"]>): string[] {
  return [
    ...new Set(
      routes
        .filter(
          (route) =>
            route.sourceFile &&
            (route.isPage || route.sourceFile === TRANSLATION_ROUTE_SOURCE_FILE),
        )
        .map((route) => route.sourceFile),
    ),
  ];
}

/**
 * The development page installer. Guarded so a production bundle leaves it, the
 * page scanner and the Babel parser out; see `./production-bundle`.
 */
async function loadInstallPageRoutes(): Promise<typeof import("./install-page-routes")> {
  if (!(globalThis as ProductionBundleGlobal).__WARLOCK_PRODUCTION_BUNDLE__) {
    return import("./install-page-routes");
  }

  throw new Error("Page hot reload is not part of a production bundle.");
}

/**
 * Inspect only in-place page edits. Vite's SSR graph is invalidated explicitly
 * before evaluation because core's file watcher and Vite's watcher have no
 * ordering contract. Component-only edits compare equal and stay in Fast
 * Refresh; route, name and hydration changes replace the installed handler.
 */
export async function pageRoutesNeedReplacement(
  changes: PageFileChanges,
  options: {
    vite: ViteDevServer;
    appSrcRoot: string;
    installedPages: readonly InstalledPageRoute[];
  },
): Promise<boolean> {
  let replace = changes.added.length > 0 || changes.removed.length > 0;

  if (changes.inspectionNeeded.length === 0) return replace;

  const { filesystemPageFileFor, loadComposedModule } = await loadInstallPageRoutes();

  const installedByFile = new Map(
    options.installedPages.map((page) => [pathKey(page.file), page] as const),
  );

  for (const file of changes.inspectionNeeded) {
    // An error boundary has no installed router route to compare against. Its
    // namespace is projected into every client composition, so any edit must
    // replace the generated table; do not load it here just to inspect it.
    if (isErrorPageFilePath(file)) return true;

    options.vite.environments.ssr.moduleGraph.onFileChange(file);
    // Composed with its setup file, then normalized: the declared route lives
    // in `config.route`, and a raw `route` export is illegal.
    const rawModule = await loadComposedModule(options.vite, file);
    let pageModule: ReturnType<typeof normalizePageModule>;

    try {
      pageModule = normalizePageModule(rawModule, "page", file);
    } catch {
      // An invalid module must enter the transaction so the installer rejects
      // it without touching live routes.
      replace = true;
      continue;
    }

    // A valid 404 page has no route identity. Its component body remains Vite
    // HMR territory.
    if (isNotFoundPageFile(file)) {
      if (pageModule.route !== undefined) replace = true;
      continue;
    }

    const installed = installedByFile.get(pathKey(file));
    if (installed === undefined) {
      replace = true;
      continue;
    }

    const next = resolvePageRouteIdentity(
      pageModule.route,
      filesystemPageFileFor(file, options.appSrcRoot),
      file,
    );
    if (
      next.path !== installed.declaredPath ||
      next.name !== installed.name ||
      pageModule.hydrate !== installed.hydrate
    ) {
      replace = true;
    }
  }

  return replace;
}
