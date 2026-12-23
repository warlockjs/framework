import { realpathSync } from "node:fs";
import path from "node:path";
import {
  isDiscoveredRoutablePage,
  type DiscoveredPage,
  type DiscoveredRoutablePage,
} from "../build/discover-pages";
import { setupRegistrationModuleId } from "../build/page-setup-file";
import { isNotFoundPageFile } from "../server/not-found-page";
import { toPosix } from "../shared/to-posix";
import type { MergedChunkPage, ResolvedClientChunks } from "./client-chunk-mode";

/** The part of the bundler's chunking context the merged groups read. */
export type ChunkingContext = {
  getModuleInfo(id: string): {
    importedIds: readonly string[];
    dynamicallyImportedIds: readonly string[];
  } | null;
};

/** Which modules each class of page starts from, before the bundler's module graph is known. */
export type MergedChunkClasses = {
  /** Every class name, sorted. */
  names: readonly string[];
  /** Page, layout and root modules by the classes that render them. */
  roots: readonly { module: string; classes: readonly string[] }[];
};

const CLASS_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** A source file as the bundler names it: symlinks resolved, forward slashes. */
function bundledId(file: string): string {
  try {
    return toPosix(realpathSync(file));
  } catch {
    return toPosix(file);
  }
}

function pageModules(page: DiscoveredPage): string[] {
  const layouts = isDiscoveredRoutablePage(page) ? page.layouts : [];
  const layoutSetups = isDiscoveredRoutablePage(page) ? (page.layoutSetupFiles ?? []) : [];
  const files = [page.pageFile, ...layouts, page.appFile];
  const setupFiles = [page.setupFile, ...layoutSetups, page.appSetupFile];
  const isPresent = (file: string | undefined): file is string => file !== undefined;

  return [
    ...files.filter(isPresent).map(bundledId),
    ...setupFiles.filter(isPresent).map((file) => setupRegistrationModuleId(bundledId(file))),
  ];
}

function describePage(page: DiscoveredRoutablePage, appRoot: string): MergedChunkPage {
  return {
    name: page.routeName,
    path: page.routePath,
    file: toPosix(path.relative(appRoot, page.pageFile)),
    ...(page.guard === undefined ? {} : { guard: page.guard }),
    ...(page.site === undefined ? {} : { site: page.site }),
  };
}

/**
 * Asks `chunks.pageClass` for the class of every page. The error, forbidden and
 * not-found pages can replace any page, so they belong to every class.
 */
export function classifyPages(
  pages: readonly DiscoveredPage[],
  appRoot: string,
  pageClass: (page: MergedChunkPage) => string,
): MergedChunkClasses {
  const names = new Set<string>();
  const classesByModule = new Map<string, Set<string>>();
  const everyClassModules = new Set<string>();

  for (const page of pages) {
    if (!isDiscoveredRoutablePage(page) || isNotFoundPageFile(page.pageFile)) {
      for (const module of pageModules(page)) everyClassModules.add(module);
      continue;
    }

    const described = describePage(page, appRoot);
    const name: unknown = pageClass(described);

    if (typeof name !== "string" || !CLASS_NAME.test(name)) {
      throw new TypeError(
        `Invalid web build option chunks.pageClass: it returned ${JSON.stringify(name)} for the page ` +
          `"${described.name}" (${described.file}). Return a class name of letters, digits, "-" and "_", such as "public".`,
      );
    }

    names.add(name);
    for (const module of pageModules(page)) {
      const classes = classesByModule.get(module) ?? new Set<string>();
      classes.add(name);
      classesByModule.set(module, classes);
    }
  }

  const sortedNames = [...names].sort();

  return {
    names: sortedNames,
    roots: [
      ...[...classesByModule].map(([module, classes]) => ({ module, classes: [...classes] })),
      ...[...everyClassModules].map((module) => ({ module, classes: sortedNames })),
    ],
  };
}

export type MergedClassGroupsOptions = {
  classes: MergedChunkClasses;
  merged: ResolvedClientChunks["merged"];
  /**
   * Entry modules every document may load. Only their static imports count: the
   * page registry inside the hydration entry names every page dynamically.
   */
  entryModules?: readonly string[];
  /** Modules any page may load, together with everything they import. */
  everyClassModules?: readonly string[];
};

/**
 * The merged groups when pages have classes: modules are packed only with
 * modules that the same set of classes reaches, so a page never downloads a
 * merged module that no page of its class can use.
 *
 * One group per set SIZE, largest first. A captured module takes its
 * dependencies along, and a dependency is always reached by at least the
 * classes that reach its importer. Taking the wider sets first (and without a
 * minimum size, which would release them again) keeps a module every class
 * needs from being pulled into the chunk of one class.
 */
export function mergedClassGroups({
  classes,
  merged,
  entryModules = [],
  everyClassModules = [],
}: MergedClassGroupsOptions) {
  let reachedBy: Map<string, Set<string>> | undefined;

  function resolveReach(context: ChunkingContext): Map<string, Set<string>> {
    const reach = new Map<string, Set<string>>();
    const imports = new Map<string, { all: string[]; static: string[] }>();

    // Copied at once: the bundler reuses the returned arrays.
    const importsOf = (id: string) => {
      let known = imports.get(id);
      if (known === undefined) {
        const info = context.getModuleInfo(id);
        const importedIds = [...(info?.importedIds ?? [])];
        known = {
          static: importedIds,
          all: [...importedIds, ...(info?.dynamicallyImportedIds ?? [])],
        };
        imports.set(id, known);
      }
      return known;
    };

    const mark = (className: string, roots: readonly string[], follow: "all" | "static") => {
      const visited = new Set<string>();
      const pending = [...roots];

      for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
        if (visited.has(id)) continue;
        visited.add(id);
        const reachedClasses = reach.get(id) ?? new Set<string>();
        reachedClasses.add(className);
        reach.set(id, reachedClasses);
        pending.push(...importsOf(id)[follow]);
      }
    };

    for (const name of classes.names) {
      const roots = classes.roots.filter((root) => root.classes.includes(name));
      mark(name, [...roots.map(({ module }) => module), ...everyClassModules], "all");
      mark(name, entryModules, "static");
    }

    return reach;
  }

  function classesOf(id: string, context: ChunkingContext): readonly string[] {
    reachedBy ??= resolveReach(context);
    const reached = reachedBy.get(id);

    // Reached from no page (a plugin's own module, for example): any page may load it.
    return reached === undefined
      ? classes.names
      : classes.names.filter((name) => reached.has(name));
  }

  return classes.names
    .map((_, index) => classes.names.length - index)
    .map((size) => ({
      name: (id: string, context?: ChunkingContext) => {
        if (context === undefined) {
          throw new TypeError(
            "With chunks.pageClass, the name function of a merged group needs its second argument: " +
              "pass on the context the bundler gives your own name function.",
          );
        }

        const names = classesOf(id, context);
        if (names.length !== size) return undefined;
        return size === classes.names.length ? "shared" : `shared-${names.join("-")}`;
      },
      debugName: `shared by ${size} page ${size === 1 ? "class" : "classes"}`,
      minShareCount: merged.minShareCount,
      minSize: size === 1 ? merged.minSize : 0,
      maxSize: merged.maxSize,
      priority: 1,
    }));
}
