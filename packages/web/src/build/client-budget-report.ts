import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import type { Manifest, Plugin } from "vite";
import {
  combinedStylesheetKey,
  findManifestKey,
  isStylesheetFile,
} from "../server/client-manifest";
import { setupRegistrationModuleId } from "./page-setup-file";
import type { PagePayloadEstimate } from "./payload-budget-estimate";
import { discoverPages } from "./discover-pages";
import type { SitesConfig } from "../sites/site-config.types";
import {
  hydrationSiteEntryName,
  HYDRATION_CLIENT_ENTRY_NAME,
  ISLANDS_CLIENT_ENTRY_NAME,
} from "../vite/hydration-entries";

type ChunkModules = Record<string, { id: string; bytes: number }[]>;
const MODULE_REPORT = ".vite/budget-modules.json";
const posix = (value: string) => value.split(path.sep).join("/");

/**
 * Per-module sizes are the gzip size of each module's rendered code on its own,
 * the same unit as page totals and budgets. A module gzipped alone compresses a
 * little worse than inside its chunk, so the sum can exceed the chunk's gzip
 * size; it is a ranking, not an exact share. Rollup's `renderedLength` (raw
 * bytes) is not used: it is not comparable with the gzip budget.
 */
export function clientBudgetModules(appRoot: string): Plugin {
  return {
    name: "warlock-client-budget-modules",
    generateBundle(_options, bundle) {
      const chunks: ChunkModules = {};
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        chunks[output.fileName] = Object.entries(output.modules).map(([id, module]) => ({
          id: path.isAbsolute(id) ? posix(path.relative(appRoot, id)) : id,
          bytes: module.code ? gzipSync(module.code).length : 0,
        }));
      }
      this.emitFile({ type: "asset", fileName: MODULE_REPORT, source: JSON.stringify(chunks) });
    },
  };
}

export type ClientBudgetPageInput = {
  page: string;
  source: string;
  modules: string[];
  /** Error and forbidden modules count towards the conservative budget only. */
  fallbackModules?: string[];
  fallbackSetups?: string[];
  hydrate?: false;
  islands?: true;
  estimate?: PagePayloadEstimate;
  loaderLevels?: ("app" | "layout" | "page")[];
  loaderMode?: "serial" | "parallel";
  htmlOnlyCandidate?: boolean;
  /**
   * Modules that may legitimately be absent from the bundle. A setup file's
   * browser projection holds only its `register` hook; when there is none the
   * projection is empty and the bundler drops it, so it adds no bytes.
   */
  optionalModules?: string[];
  entry: string;
};

/** Traverse static imports once, including cycles/diamonds; deferred graphs stay separate. */
export async function measureClientBudgets(options: {
  manifest: Manifest;
  chunks: ChunkModules;
  pages: ClientBudgetPageInput[];
  readAsset: (file: string) => Promise<Uint8Array>;
}) {
  const { manifest, chunks } = options;
  const measured = new Map<string, Promise<number>>();
  function size(file: string) {
    let pending = measured.get(file);
    if (!pending) {
      pending = options.readAsset(file).then((bytes) => gzipSync(bytes).length);
      measured.set(file, pending);
    }
    return pending;
  }
  function closure(roots: string[]) {
    const visited = new Set<string>();
    function visit(key: string) {
      if (visited.has(key)) return;
      const chunk = manifest[key];
      if (!chunk) throw new Error(`Client budget manifest references missing chunk ${key}.`);
      visited.add(key);
      for (const dependency of chunk.imports ?? []) visit(dependency);
    }
    roots.forEach(visit);
    return visited;
  }
  function assets(keys: Set<string>) {
    const js = new Set<string>();
    const css = new Set<string>();
    for (const key of keys) {
      const chunk = manifest[key];
      if (!chunk) continue;
      if (/\.(?:m?js)$/.test(chunk.file)) js.add(chunk.file);
      else if (isStylesheetFile(chunk.file)) css.add(chunk.file);
      for (const file of chunk.css ?? []) css.add(file);
    }
    return { js, css };
  }
  async function total(files: Set<string>) {
    return (await Promise.all([...files].map(size))).reduce((sum, bytes) => sum + bytes, 0);
  }
  // Index once: avoid rescanning every emitted module for each page/layout.
  const keysByFile = new Map<string, string[]>();
  for (const [key, chunk] of Object.entries(manifest)) {
    const keys = keysByFile.get(chunk.file) ?? [];
    keys.push(key);
    keysByFile.set(chunk.file, keys);
  }
  const keysByModule = new Map<string, Set<string>>();
  for (const [file, modules] of Object.entries(chunks)) {
    for (const module of modules) {
      const keys = keysByModule.get(module.id) ?? new Set<string>();
      for (const key of keysByFile.get(file) ?? []) keys.add(key);
      keysByModule.set(module.id, keys);
    }
  }
  const combined = combinedStylesheetKey(manifest);
  function moduleKeys(id: string): Iterable<string> {
    const keys = keysByModule.get(id);
    if (keys !== undefined && keys.size > 0) return keys;

    // Vite can discard the JS placeholder for a CSS-only module after the
    // budget plugin records it, leaving the source id in the CSS manifest only.
    const key = findManifestKey(manifest, id);
    return key !== undefined && isStylesheetFile(manifest[key]?.file) ? [key] : [];
  }
  const pages = [];
  for (const page of options.pages) {
    const htmlOnly = page.hydrate === false;
    const entryName = page.islands ? ISLANDS_CLIENT_ENTRY_NAME : htmlOnly ? undefined : page.entry;
    const roots =
      entryName === undefined
        ? []
        : Object.entries(manifest)
            .filter(([, chunk]) => chunk.isEntry && chunk.name === entryName)
            .map(([key]) => key);
    if (entryName !== undefined && roots.length !== 1) {
      if (page.islands) {
        throw new Error(`Create src/web/islands.client.ts for the islands page ${page.page}.`);
      }
      throw new Error(
        `Client budget cannot find a unique ${entryName} hydration entry for ${page.page}.`,
      );
    }
    const entryGraph = closure(roots);
    const entryFiles = assets(entryGraph).js;
    if (combined !== undefined) roots.push(combined);
    const addModule = (id: string) => {
      const keys = [...moduleKeys(id)];
      if (keys.length === 0)
        throw new Error(`Client budget cannot locate module ${id} for ${page.page}.`);
      roots.push(...keys);
    };
    for (const id of page.modules) addModule(id);
    for (const id of page.optionalModules ?? []) roots.push(...moduleKeys(id));
    const normal = closure(roots);
    const visit = assets(normal);
    if (!htmlOnly) {
      for (const id of page.fallbackModules ?? []) addModule(id);
      for (const id of page.fallbackSetups ?? []) roots.push(...moduleKeys(id));
    }
    const first = closure(roots);
    // HTML-only pages use the page graph for stylesheet links. Only the island
    // entry's graph can fetch JS on those pages, including shared components
    // whose JS is also reachable through the page's stylesheet graph.
    const loadedGraph = htmlOnly ? entryGraph : first;
    const deferred = new Set<string>();
    const pending = [...loadedGraph];
    const scanned = new Set<string>();
    while (pending.length) {
      const key = pending.pop();
      if (key === undefined || scanned.has(key)) continue;
      scanned.add(key);
      for (const dependency of manifest[key]?.dynamicImports ?? []) {
        for (const item of closure([dependency])) {
          if (!loadedGraph.has(item)) deferred.add(item);
          pending.push(item);
        }
      }
    }
    const initial = assets(first);
    if (htmlOnly) {
      initial.js = entryFiles;
      visit.js = entryFiles;
    }
    const dynamic = assets(deferred);
    for (const file of initial.js) dynamic.js.delete(file);
    for (const file of initial.css) dynamic.css.delete(file);
    const ranked = (files: Set<string>) => {
      const weights = new Map<string, number>();
      for (const file of files) {
        for (const module of chunks[file] ?? [])
          weights.set(module.id, (weights.get(module.id) ?? 0) + module.bytes);
      }
      return [...weights]
        .map(([id, bytes]) => ({ id, bytes }))
        .filter((module) => module.bytes > 0)
        .sort((a, b) => b.bytes - a.bytes || a.id.localeCompare(b.id))
        .slice(0, 10);
    };
    const estimate = page.estimate;
    pages.push({
      page: page.page,
      source: page.source,
      js: await total(initial.js),
      css: await total(initial.css),
      dynamic: { js: await total(dynamic.js), css: await total(dynamic.css) },
      files: [...initial.js, ...initial.css].sort(),
      modules: ranked(initial.js),
      performance: {
        hydration: page.islands
          ? ("islands" as const)
          : htmlOnly
            ? ("html-only" as const)
            : ("client" as const),
        htmlOnlyCandidate: page.htmlOnlyCandidate ?? false,
        entryJs: await total(entryFiles),
        visit: { js: await total(visit.js), css: await total(visit.css) },
        modules: ranked(new Set([...visit.js].filter((file) => !entryFiles.has(file)))),
        loaderLevels: page.loaderLevels ?? [],
        loaderMode: page.loaderMode ?? ("serial" as const),
        ...(estimate && !htmlOnly
          ? { payload: { ...estimate.sections, locale: estimate.locale } }
          : {}),
      },
    });
  }
  return {
    version: 1 as const,
    compression: "gzip" as const,
    moduleCompression: "gzip" as const,
    pages,
    violations: [],
  };
}

export async function writeClientBudgetReport(options: {
  appRoot: string;
  outdir: string;
  srcDir?: string;
  sites?: SitesConfig;
  estimates?: readonly PagePayloadEstimate[];
  loaderMode?: "serial" | "parallel";
}): Promise<void> {
  const clientDir = path.join(options.outdir, "client");
  const manifest: Manifest = JSON.parse(
    await readFile(path.join(clientDir, ".vite/manifest.json"), "utf8"),
  );
  const chunks: ChunkModules = JSON.parse(
    await readFile(path.join(clientDir, MODULE_REPORT), "utf8"),
  );
  const levels = new Map<string, ("app" | "layout" | "page")[]>();
  const candidates = new Set<string>();
  const discovered = discoverPages({
    ...options,
    onPageAnalysis: (file, names, candidate) => {
      levels.set(file, names);
      if (candidate) candidates.add(file);
    },
  });
  const estimates = new Map(options.estimates?.map((row) => [row.source, row]));
  const relative = (file: string) => posix(path.relative(options.appRoot, file));
  const pages: ClientBudgetPageInput[] = discovered
    .filter((page) => page.type === "page")
    .map((page) => {
      const errorPage = discovered.find(
        (entry) => entry.type === "error" && entry.site === page.site,
      );
      const forbiddenPage = discovered.find(
        (entry) => entry.type === "forbidden" && entry.site === page.site,
      );
      return {
        page: page.routePath,
        estimate: estimates.get(relative(page.pageFile)),
        hydrate: page.hydrate,
        islands: page.islands,
        htmlOnlyCandidate: candidates.has(page.pageFile),
        loaderMode: page.loaders ?? options.loaderMode,
        loaderLevels: levels.get(page.pageFile),
        source: relative(page.pageFile),
        entry:
          page.site === undefined ? HYDRATION_CLIENT_ENTRY_NAME : hydrationSiteEntryName(page.site),
        modules: [page.pageFile, ...page.layouts, ...(page.appFile ? [page.appFile] : [])].map(
          relative,
        ),
        fallbackModules: [
          ...(errorPage ? [errorPage.pageFile] : []),
          ...(forbiddenPage ? [forbiddenPage.pageFile] : []),
        ].map(relative),
        optionalModules: [page.setupFile, ...(page.layoutSetupFiles ?? []), page.appSetupFile]
          .filter((file): file is string => file !== undefined)
          .map((file) => setupRegistrationModuleId(relative(file))),
        fallbackSetups: [errorPage?.setupFile, forbiddenPage?.setupFile]
          .filter((file): file is string => file !== undefined)
          .map((file) => setupRegistrationModuleId(relative(file))),
      };
    });
  const report = await measureClientBudgets({
    manifest,
    chunks,
    pages,
    readAsset: (file) => {
      const absolute = path.resolve(clientDir, file);
      if (!absolute.startsWith(`${clientDir}${path.sep}`))
        throw new Error(`Invalid client asset path ${file}.`);
      return readFile(absolute);
    },
  });
  await writeFile(
    path.join(options.outdir, "build-budgets.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );
}
