import { realpathSync, statSync } from "node:fs";
import path from "node:path";
import type { AliasOptions, PluginOption, Rollup } from "vite";
import { toPosix } from "../shared/to-posix";
import { assertViteVersion } from "./assert-vite-version";
import {
  assertChunkIntegrity,
  readChunkIntegrity,
  recordChunkIntegrity,
  writeChunkIntegrity,
  type ChunkIntegrityRecord,
} from "./chunk-integrity";
import {
  MERGED_CHUNK_MAX_SIZE,
  MERGED_CHUNK_MIN_SHARE_COUNT,
  MERGED_CHUNK_MIN_SIZE,
  resolveClientChunks,
  type ClientChunkMode,
  type ClientChunksOption,
  type ResolvedClientChunks,
} from "./client-chunk-mode";
import { cssModulesConfig } from "./css-modules-config";
import { finalizeChunkNames } from "./finalize-chunk-names";
import {
  createHydrationClientEntry,
  createHydrationSiteInputs,
  ISLANDS_CLIENT_ENTRY_NAME,
  type HydrationClientEntry,
} from "./hydration-entries";
import {
  mergedClassGroups,
  type ChunkingContext,
  type MergedChunkClasses,
  type MergedClassGroupsOptions,
} from "./merged-chunk-classes";

export interface BuildHydrationClientOptions {
  /** Absolute path to the optional island registry entry. */
  islands?: string;
  /** `@warlock.js/web` root containing the packaged or checkout hydration entry. */
  webRoot: string;
  /**
   * Absolute output directory for the client bundle — REQUIRED.
   *
   * Was hardcoded to `<webRoot>/dist/client`, which wrote the artifacts into
   * the framework package rather than the app's build output. The caller owns
   * the build layout (`<outdir>/client`), so it passes the
   * directory; `manifestPath` is derived from it.
   */
  outDir: string;
  /** The caller-composed projection and boundary-gate plugin pipeline. */
  plugins: readonly PluginOption[];
  /** The caller-owned application and workspace source aliases. */
  resolveAliases: AliasOptions;
  /** Optional peers that must remain external to this bundler pipeline. */
  external?: Rollup.ExternalOption;
  /**
   * Project root the CSS Modules class names are hashed against — the same root
   * the server bundle uses, so SSR and client class names match.
   */
  cssModulesRoot?: string;
  /** Multi-site mode: one `hydration-<site>` rollup entry per key. Absent = the single `hydration` entry. */
  sites?: readonly string[];
  /** Application root the build's log paths are shown relative to. Logging only; never used to read or write files. */
  logRoot?: string;
  /**
   * The directory the build log names as the output, when the bundle is written somewhere else first
   * (the production build assembles it in a temp folder and publishes it to `<outdir>/client`). Logging
   * only; defaults to `outDir`.
   */
  logOutDir?: string;
  /**
   * The previous build's name-to-bytes record. Absent: the record the output
   * directory already holds from its last build is used. After the build, a
   * file name that maps to different bytes than the record fails the build.
   */
  previousIntegrity?: ChunkIntegrityRecord;
  /** How the bundle is split into files. Default `"split"`. A mode name, or `{ mode: "merged", minSize?, maxSize?, minShareCount?, pageClass? }`. */
  chunks?: ClientChunksOption;
  /** The app's pages by class. Required when `chunks.pageClass` is set; see `classifyPages`. */
  pageClasses?: MergedChunkClasses;
  /**
   * Adjust Rolldown code splitting. Receives the options this build would use
   * for the chosen `chunks` mode (`false` for `"single"`) and returns the options
   * to use instead, for example to add a group or raise a group's `minShareCount`.
   */
  codeSplitting?: (defaults: ClientCodeSplitting) => ClientCodeSplitting;
}

/**
 * Rewrites the output directory prefix Vite prints (`path.relative(root, outDir)`,
 * relative to the `@warlock.js/web` package dir — `../../../../apps/web/dist/client/`
 * from a monorepo app) so it reads relative to the app root instead.
 *
 * Chosen over `root: appRoot`: `root` also anchors PostCSS/Tailwind config lookup,
 * `publicDir` and index resolution, and none of those can be proven unaffected
 * without a real build. The logger touches only the printed text.
 */
export function formatBuildLogMessage(
  message: string,
  paths: { viteRoot: string; logRoot: string; outDir: string; logOutDir?: string },
): string {
  const printed = `${toPosix(path.relative(paths.viteRoot, paths.outDir))}/`;
  const wanted = `${toPosix(path.relative(paths.logRoot, paths.logOutDir ?? paths.outDir))}/`;
  return printed === wanted ? message : message.split(printed).join(wanted);
}

export type HydrationClientBuildOutput = Rollup.RollupOutput | Rollup.RollupOutput[];

/** React, ReactDOM, JSX runtimes and their scheduler share one cached chunk. */
export const VENDOR_REACT_CHUNK_NAME = "vendor-react";
export const WARLOCK_RUNTIME_CHUNK_NAME = "warlock-runtime";

/** Identify the React runtime even in a nested pnpm install. */
export function warlockHydrationManualChunks(id: string): string | undefined {
  if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) {
    return VENDOR_REACT_CHUNK_NAME;
  }

  return undefined;
}

export const HYDRATION_CODE_SPLITTING = {
  groups: [
    { name: warlockHydrationManualChunks, priority: 10, debugName: VENDOR_REACT_CHUNK_NAME },
  ],
};

export {
  CLIENT_CHUNK_MODES,
  MERGED_CHUNK_MAX_SIZE,
  MERGED_CHUNK_MIN_SHARE_COUNT,
  MERGED_CHUNK_MIN_SIZE,
  resolveClientChunkMode,
  resolveClientChunks,
  type ClientChunkMode,
  type ClientChunksOption,
  type MergedChunkOptions,
  type MergedChunkPage,
} from "./client-chunk-mode";

/** The Rolldown `codeSplitting` value of a client build (`false` turns splitting off). */
export type ClientCodeSplitting =
  | false
  | {
      groups: Array<{
        name: string | ((id: string, context?: ChunkingContext) => string | undefined);
        priority?: number;
        minShareCount?: number;
        minSize?: number;
        maxSize?: number;
        [option: string]: unknown;
      }>;
      [option: string]: unknown;
    };

/** The cacheable React and hydration runtime groups take precedence over merged app modules. */
export function clientCodeSplitting(
  mode: ClientChunkMode,
  merged: ResolvedClientChunks["merged"] = {
    minSize: MERGED_CHUNK_MIN_SIZE,
    maxSize: MERGED_CHUNK_MAX_SIZE,
    minShareCount: MERGED_CHUNK_MIN_SHARE_COUNT,
  },
  runtimeModuleId?: string,
  hasIslands = false,
  pageClasses?: Omit<MergedClassGroupsOptions, "merged">,
): ClientCodeSplitting {
  if (mode === "single") return false;

  if (mode === "split" && runtimeModuleId === undefined) return HYDRATION_CODE_SPLITTING;

  const groups: Exclude<ClientCodeSplitting, false>["groups"] = [
    ...HYDRATION_CODE_SPLITTING.groups,
  ];
  if (runtimeModuleId !== undefined) {
    // Capture the runtime's dependencies together. The generated registry
    // and its dynamic page imports stay in the entry, outside this group.
    groups.push({
      name: WARLOCK_RUNTIME_CHUNK_NAME,
      test: (id: string) => id === runtimeModuleId,
      priority: 9,
      // Keep dependencies shared with an island entry out of the navigation
      // chunk, so loading a shared helper does not download the full runtime.
      ...(hasIslands ? { entriesAware: true } : {}),
    });
  }

  if (mode === "merged" && pageClasses !== undefined && pageClasses.classes.names.length > 0) {
    groups.push(...mergedClassGroups({ ...pageClasses, merged }));
  } else if (mode === "merged") {
    groups.push({
      name: "shared",
      minShareCount: merged.minShareCount,
      minSize: merged.minSize,
      maxSize: merged.maxSize,
      priority: 1,
    });
  }

  return { groups };
}

export interface BuildHydrationClientResult {
  entry: HydrationClientEntry;
  outDir: string;
  manifestPath: string;
  output: HydrationClientBuildOutput;
}

function assertEntryFile(entry: HydrationClientEntry): void {
  let entryStat: ReturnType<typeof statSync>;

  try {
    entryStat = statSync(entry.sourcePath);
  } catch (error) {
    throw new Error(
      `Cannot build the hydration client: entry "${entry.sourcePath}" is missing or unreadable.`,
      { cause: error },
    );
  }

  if (!entryStat.isFile()) {
    throw new Error(
      `Cannot build the hydration client: entry "${entry.sourcePath}" is not a file.`,
    );
  }
}

function assertBuildOptions(options: BuildHydrationClientOptions): void {
  if (!options || typeof options !== "object") {
    throw new TypeError("Cannot build the hydration client: options are required.");
  }

  if (!Array.isArray(options.plugins) || options.plugins.length === 0) {
    throw new TypeError(
      "Cannot build the hydration client: the caller must provide its composed boundary plugins.",
    );
  }

  if (options.resolveAliases === undefined || options.resolveAliases === null) {
    throw new TypeError(
      "Cannot build the hydration client: the caller must provide its resolve aliases.",
    );
  }

  // An EMPTY table is rejected too, and that is the whole point of this branch.
  //
  // The not-null check above looks like it already covers a missing alias table.
  // It did not: the call site read `options.aliases ?? {}`, and `??` manufactures
  // an empty object that is neither undefined nor null — so the guard passed and
  // the build proceeded misconfigured, failing much later with a bare Rollup
  // "failed to resolve import" that named none of this.
  //
  // An app whose source uses alias imports cannot be built with zero aliases, so
  // absent and present-but-empty are the same error and must be reported the same
  // way, here, by name.
  if (
    (Array.isArray(options.resolveAliases) && options.resolveAliases.length === 0) ||
    (!Array.isArray(options.resolveAliases) && Object.keys(options.resolveAliases).length === 0)
  ) {
    throw new TypeError(
      "Cannot build the hydration client: the resolve alias table is empty. " +
        "App source that imports via `web/*` or `app/*` cannot resolve without it.",
    );
  }

  if (typeof options.outDir !== "string" || options.outDir.trim().length === 0) {
    throw new TypeError(
      "Cannot build the hydration client: the caller must provide an absolute outDir.",
    );
  }
}

/**
 * Builds the browser hydration entries. Vite is an optional peer and is
 * imported only after the caller explicitly invokes this build operation.
 */
export async function buildHydrationClient(
  options: BuildHydrationClientOptions,
): Promise<BuildHydrationClientResult> {
  assertBuildOptions(options);

  const entry = createHydrationClientEntry(options.webRoot);
  assertEntryFile(entry);

  const outDir = path.resolve(options.outDir);
  // Read before the build: `emptyOutDir` removes the previous record with the rest.
  const previousIntegrity = options.previousIntegrity ?? (await readChunkIntegrity(outDir));
  const manifestPath = path.join(outDir, ".vite/manifest.json");
  const { build, createLogger, version } = await import("vite");
  assertViteVersion(version);
  const viteRoot = options.webRoot;
  const logger = createLogger();
  const logRoot = options.logRoot;
  const logOutDir = options.logOutDir === undefined ? undefined : path.resolve(options.logOutDir);
  const customLogger = {
    ...logger,
    info: (message: string, logOptions?: Parameters<typeof logger.info>[1]) =>
      logger.info(
        logRoot === undefined
          ? message
          : formatBuildLogMessage(message, { viteRoot, logRoot, outDir, logOutDir }),
        logOptions,
      ),
  };
  const siteNames =
    options.sites !== undefined && options.sites.length > 0 ? options.sites : undefined;
  const { mode: chunkMode, merged: mergedChunks } = resolveClientChunks(options.chunks);

  if (chunkMode === "single" && options.islands !== undefined) {
    throw new Error('Island entries require code splitting. Set chunks to "merged" or "split".');
  }
  if (chunkMode === "single" && siteNames !== undefined) {
    throw new Error(
      'web build option chunks: "single" cannot be used with several sites: each site has its own ' +
        'hydration entry, and one file cannot hold more than one. Use "merged", or build one site per app.',
    );
  }
  if (mergedChunks.pageClass !== undefined && options.pageClasses === undefined) {
    throw new TypeError(
      "Cannot build the hydration client: chunks.pageClass needs the pageClasses build option.",
    );
  }
  const entryPath = realpathSync(entry.sourcePath);
  const runtimeModuleId = toPosix(
    path.join(path.dirname(entryPath), `start-hydration${path.extname(entryPath)}`),
  );
  const hydrationInputs =
    siteNames === undefined
      ? { [entry.name]: entry.sourcePath }
      : createHydrationSiteInputs(entry, siteNames);
  const viteResult = await build({
    root: viteRoot,
    customLogger,
    appType: "custom",
    configFile: false,
    plugins: [...options.plugins],
    // Mirrors dev-server-config: one React copy for entry and pages.
    resolve: { alias: options.resolveAliases, dedupe: ["react", "react-dom"] },
    ...(options.cssModulesRoot === undefined
      ? {}
      : {
          css: {
            ...cssModulesConfig(options.cssModulesRoot),
            // Vite itself stays rooted at the framework package for the
            // hydration entry, so make PostCSS discovery explicitly match the
            // application's root as it does in dev. Plugin config hooks still
            // merge after this inline baseline and may override `postcss`.
            postcss: options.cssModulesRoot,
          },
        }),
    build: {
      copyPublicDir: false,
      // One stylesheet in single mode; a split stylesheet is one more file to ship.
      ...(chunkMode === "single" ? { cssCodeSplit: false } : {}),
      emptyOutDir: true,
      manifest: true,
      outDir,
      target: "es2022",
      rolldownOptions: {
        external: options.external,
        input: {
          ...hydrationInputs,
          ...(options.islands === undefined
            ? {}
            : { [ISLANDS_CLIENT_ENTRY_NAME]: options.islands }),
        },
        output: {
          assetFileNames: "assets/[name]-[hash][extname]",
          chunkFileNames: "assets/[name]-[hash].js",
          entryFileNames: "assets/[name]-[hash].js",
          format: "es",
          // The caller seams for chunking are `options.chunks` (mode and merged
          // group sizes), `options.codeSplitting` (adjusts the options built
          // below) and, last, a plugin's `outputOptions` hook, which runs on
          // the merged output options and can replace anything set here.
          //
          // Vite 8 bundles with Rolldown, where the function form of Rollup's
          // `manualChunks` is deprecated in favour of `codeSplitting` groups
          // (https://vite.dev/guide/migration, "Removed" / "Deprecated").
          codeSplitting: (options.codeSplitting ?? ((defaults) => defaults))(
            clientCodeSplitting(
              chunkMode,
              mergedChunks,
              runtimeModuleId,
              options.islands !== undefined,
              options.pageClasses === undefined
                ? undefined
                : {
                    classes: options.pageClasses,
                    entryModules: Object.values(hydrationInputs).map((input) =>
                      input.replace(entry.sourcePath, toPosix(entryPath)),
                    ),
                    everyClassModules: [
                      runtimeModuleId,
                      ...(options.islands === undefined
                        ? []
                        : [toPosix(realpathSync(options.islands))]),
                    ],
                  },
            ),
          ),
        },
      },
      watch: null,
    },
  });

  if (!Array.isArray(viteResult) && !("output" in viteResult)) {
    await viteResult.close();
    throw new Error("Cannot build the hydration client: Vite unexpectedly returned a watcher.");
  }

  // Every chunk is renamed after its final bytes and byte-identical chunks are
  // merged, before the manifest is read by anything else.
  const emitted = (Array.isArray(viteResult) ? viteResult : [viteResult]).flatMap(
    (result) => result.output,
  );
  const chunks = emitted
    .filter((item): item is Rollup.OutputChunk => item.type === "chunk")
    .map((item) => ({ fileName: item.fileName, isEntry: item.isEntry }));

  if (chunks.length > 0) {
    await finalizeChunkNames({ outDir, chunks });

    const record = await recordChunkIntegrity(outDir);
    assertChunkIntegrity(previousIntegrity, record);
    await writeChunkIntegrity(outDir, record);
  }

  return { entry, outDir, manifestPath, output: viteResult };
}
