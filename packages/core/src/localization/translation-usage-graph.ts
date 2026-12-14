import fs from "node:fs";
import path from "node:path";
import {
  EMPTY_TRANSLATION_USAGE,
  mergeTranslationUsage,
  readTranslationDeclaration,
  scanTranslationSource,
  translationDeclarationUsage,
  usageOf,
  type TranslationUsage,
} from "./translation-usage";

/** Source files the walk reads. */
const CODE_FILE = /\.[cm]?[jt]sx?$/;

/** Extensions tried, in order, for an extension-less specifier. */
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs"];

export type TranslationGraphInput = {
  /** The client entry files a render can execute: the page, its layouts, the root and error pages. */
  readonly entries: readonly string[];
  /**
   * Setup files whose `config.translations` declare keys static analysis cannot
   * see. An exhaustive declaration (`{ keys, exhaustive: true }`) covers every
   * computed lookup in the walked files.
   */
  readonly setupFiles?: readonly string[];
  /**
   * Setup files whose `config.translations` only add keys. Their `exhaustive`
   * flag is ignored: use it for files that belong to other pages' renders, such
   * as the error pages' setup files, which must not cover unrelated pages.
   */
  readonly keysOnlySetupFiles?: readonly string[];
  /** Source text of a file, or `undefined` when it cannot be read. */
  readonly readSource: (file: string) => string | undefined;
  /** Resolves a specifier imported by `importer` to a project file, or `undefined` for a package. */
  readonly resolveImport: (specifier: string, importer: string) => string | undefined;
  /**
   * Scans one file for the keys it uses and the specifiers it imports. Defaults to
   * reading through `readSource`; a filesystem caller passes a cached scan.
   */
  readonly scanFile?: (file: string) => TranslationFileScan;
  /** Reads one setup file's declaration. Defaults to reading through `readSource`. */
  readonly readSetupDeclaration?: (file: string) => TranslationSetupDeclaration;
};

/** What one file's text yields: its usage and its import specifiers, or why it has none. */
export type TranslationFileScan =
  | { readonly type: "ok"; readonly usage: TranslationUsage; readonly imports: readonly string[] }
  | { readonly type: "unreadable" }
  | { readonly type: "unparsable"; readonly message: string };

/** What one setup file declares. */
export type TranslationSetupDeclaration = {
  readonly usage: TranslationUsage;
  readonly exhaustive: boolean;
};

type CachedScan = { readonly stamp: string; readonly scan: TranslationFileScan };
type CachedDeclaration = {
  readonly stamp: string;
  readonly declaration: TranslationSetupDeclaration;
};

/**
 * What was derived from each file's text, shared by every page walk in the
 * process and keyed by absolute path. An entry is used only while the file's
 * stamp is unchanged, and is dropped when the file is gone, so
 * the maps never hold more than the files that were on disk at their last check.
 * Import resolution is never cached: it depends on other files existing.
 */
const scanCache = new Map<string, CachedScan>();
const declarationCache = new Map<string, CachedDeclaration>();

/** Forget every cached file scan. For specs. */
export function resetTranslationScanCache(): void {
  scanCache.clear();
  declarationCache.clear();
}

/**
 * The stamp of a file, or `undefined` when it is not on disk: modification
 * time, change time, size and inode, read as exact integers (`bigint: true`).
 *
 * Modification time and size alone miss a rewrite of the same length whose
 * modification time was put back. Putting it back is itself a metadata change,
 * so the change time moves; a file replaced through a rename has a new inode. A
 * `chmod` also changes the stamp, which only costs one re-read.
 */
function statStamp(file: string): string | undefined {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat === undefined
    ? undefined
    : `${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}:${stat.ino}`;
}

export type TranslationGraphResult = {
  /** The union of every reachable file's usage and the declared keys. */
  readonly usage: TranslationUsage;
  /** Every project file the walk read, so a caller can tell when the answer may have changed. */
  readonly files: readonly string[];
};

/**
 * Walk the client module graph from `entries` and union what every reachable
 * file can look up.
 *
 * The walk follows value imports, re-exports and dynamic `import()` into
 * project files only. A package is not followed: packages do not carry
 * application translation keys. Fail closed: a reachable file that cannot be
 * read or parsed makes the whole graph dynamic, so the caller ships everything
 * rather than a set that might be missing a key.
 */
export function analyzeTranslationGraph(input: TranslationGraphInput): TranslationGraphResult {
  const seen = new Set<string>();
  const files: string[] = [];
  const usages: TranslationUsage[] = [];
  const scanned: TranslationUsage[] = [];
  let exhaustive = false;
  const queue = [...input.entries];

  const readDeclaration =
    input.readSetupDeclaration ?? ((file: string) => readDeclarations(input.readSource, file));

  for (const setupFile of input.setupFiles ?? []) {
    files.push(setupFile);
    const declared = readDeclaration(setupFile);
    usages.push(declared.usage);
    if (declared.exhaustive) exhaustive = true;
  }

  for (const setupFile of input.keysOnlySetupFiles ?? []) {
    files.push(setupFile);
    usages.push(readDeclaration(setupFile).usage);
  }

  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    files.push(file);

    const scan = (input.scanFile ?? ((target) => scanText(input.readSource, target)))(file);

    if (scan.type === "unreadable") {
      usages.push(unreadable(file, "the file could not be read"));
      continue;
    }

    if (scan.type === "unparsable") {
      usages.push(unreadable(file, `the file could not be parsed (${scan.message})`));
      continue;
    }

    scanned.push(scan.usage);

    for (const specifier of scan.imports) {
      const resolved = input.resolveImport(specifier, file);
      if (resolved !== undefined && !seen.has(resolved)) queue.push(resolved);
    }
  }

  // Computed lookups are covered by an exhaustive declaration. A file that
  // could not be read or parsed stays dynamic: its lookups are unknown.
  const covered = exhaustive
    ? scanned.map((usage) => usageOf({ ...usage, dynamic: false, dynamicSites: [] }))
    : scanned;

  return { usage: mergeTranslationUsage([...usages, ...covered]), files };
}

function scanText(
  readSource: (file: string) => string | undefined,
  file: string,
): TranslationFileScan {
  const text = readSource(file);
  if (text === undefined) return { type: "unreadable" };

  try {
    const scan = scanTranslationSource(file, text);
    return { type: "ok", usage: scan.usage, imports: scan.imports };
  } catch (error) {
    return { type: "unparsable", message: error instanceof Error ? error.message : String(error) };
  }
}

/** `scanText` against the filesystem, reusing the result while the file's stamp is unchanged. */
function scanFileCached(file: string): TranslationFileScan {
  const stamp = statStamp(file);

  if (stamp === undefined) {
    scanCache.delete(file);
    return { type: "unreadable" };
  }

  const cached = scanCache.get(file);
  if (cached !== undefined && cached.stamp === stamp) return cached.scan;

  const text = readSourceFile(file);

  if (text === undefined) {
    scanCache.delete(file);
    return { type: "unreadable" };
  }

  // The stamp was taken before the read: a save in between leaves an older
  // stamp, so the next check re-reads rather than serving stale text.
  const scan = scanText(() => text, file);
  scanCache.set(file, { stamp, scan });

  return scan;
}

function readDeclarationCached(file: string): TranslationSetupDeclaration {
  const stamp = statStamp(file);

  if (stamp === undefined) {
    declarationCache.delete(file);
    return readDeclarations(readSourceFile, file);
  }

  const cached = declarationCache.get(file);
  if (cached !== undefined && cached.stamp === stamp) return cached.declaration;

  const text = readSourceFile(file);

  if (text === undefined) {
    declarationCache.delete(file);
    return readDeclarations(() => undefined, file);
  }

  // A malformed declaration throws, as it does uncached, and is not stored.
  const declaration = readDeclarations(() => text, file);
  declarationCache.set(file, { stamp, declaration });

  return declaration;
}

function readDeclarations(
  readSource: (file: string) => string | undefined,
  setupFile: string,
): TranslationSetupDeclaration {
  const text = readSource(setupFile);
  if (text === undefined) {
    return { usage: unreadable(setupFile, "the setup file could not be read"), exhaustive: false };
  }

  const declaration = readTranslationDeclaration(setupFile, text);
  if (declaration === undefined) return { usage: EMPTY_TRANSLATION_USAGE, exhaustive: false };

  return {
    usage: mergeTranslationUsage(
      declaration.entries.map((entry) => translationDeclarationUsage(entry, setupFile)),
    ),
    exhaustive: declaration.exhaustive,
  };
}

/** A dynamic usage that names the file which forced it. */
function unreadable(file: string, reason: string): TranslationUsage {
  return usageOf({
    dynamic: true,
    dynamicSites: [{ file, line: 1, column: 1, text: `<${reason}>` }],
  });
}

/**
 * Resolve a specifier for the translation graph: relative paths, and the
 * `web/` and `app/` conventions under the source root. Anything else is a
 * package and resolves to `undefined`.
 */
export function resolveSourceImport(
  specifier: string,
  importer: string,
  appSrcRoot: string,
): string | undefined {
  let base: string;

  if (specifier.startsWith(".")) {
    base = path.resolve(path.dirname(importer), specifier);
  } else if (specifier.startsWith("web/") || specifier.startsWith("app/")) {
    base = path.join(appSrcRoot, specifier);
  } else {
    return undefined;
  }

  const candidates = [
    base,
    ...SOURCE_EXTENSIONS.map((extension) => `${base}${extension}`),
    ...SOURCE_EXTENSIONS.map((extension) => path.join(base, `index${extension}`)),
  ];

  // TypeScript sources imported with their emitted `.js` extension.
  if (/\.jsx?$/.test(base)) {
    const stripped = base.replace(/\.jsx?$/, "");
    candidates.push(...SOURCE_EXTENSIONS.map((extension) => `${stripped}${extension}`));
  }

  // Only code is walked: a JSON, CSS or asset import carries no translation lookup.
  return candidates.find((candidate) => CODE_FILE.test(candidate) && isFile(candidate));
}

function isFile(candidate: string): boolean {
  return fs.statSync(candidate, { throwIfNoEntry: false })?.isFile() === true;
}

/** Read a file as UTF-8, or `undefined` when it is missing or unreadable. */
export function readSourceFile(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

/**
 * Analyze a page's client graph against the filesystem: the convenience the
 * build and the development server both use. Each file is read and scanned once
 * per change and shared by every page's walk. `appSrcRoot` is the application's
 * `src` directory, which the `web/` and `app/` specifiers resolve against.
 */
export function analyzePageTranslationUsage(input: {
  readonly appSrcRoot: string;
  readonly entries: readonly string[];
  readonly setupFiles?: readonly string[];
  readonly keysOnlySetupFiles?: readonly string[];
}): TranslationGraphResult {
  return analyzeTranslationGraph({
    entries: input.entries,
    setupFiles: input.setupFiles,
    keysOnlySetupFiles: input.keysOnlySetupFiles,
    readSource: readSourceFile,
    scanFile: scanFileCached,
    readSetupDeclaration: readDeclarationCached,
    resolveImport: (specifier, importer) =>
      resolveSourceImport(specifier, importer, input.appSrcRoot),
  });
}
