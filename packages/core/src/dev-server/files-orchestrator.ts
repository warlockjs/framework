import { colors } from "@mongez/copper";
import { init } from "es-module-lexer";
import { fileURLToPath } from "node:url";
import type { MessagePort } from "node:worker_threads";
import { warlockConfigManager } from "../warlock-config/warlock-config.manager";
import { getDevelopmentAppModuleRegistry } from "./app-module-registry";
import { DependencyGraph } from "./dependency-graph";
import { devLogDim, devLogSuccess } from "./dev-logger";
import { FileEventHandler } from "./file-event-handler";
import { FileManager } from "./file-manager";
import { FileOperations } from "./file-operations";
import { FilesWatcher, createIgnoredMatcher } from "./files-watcher";
import { FILE_PROCESSING_BATCH_SIZE } from "./flags";
import { defaultHealthCheckers } from "./health-checker/default-health-checkers";
import type {
  BuiltInHealthCheckerOptions,
  FileHealthCheckerContract,
} from "./health-checker/file-health-checker.contract";
import { FilesHealthcareManager } from "./health-checker/files-healthcare.manager";
import { buildTranspileInit } from "./loader/build-transpile-init.js";
import { trackLoaderPortAcks, type LoaderPortAcks } from "./loader/loader-port-acks";
import { registerLoader } from "./loader/register-loader";
import { ManifestManager } from "./manifest-manager";
import { ModuleLoader } from "./module-loader";
import { packageJsonManager } from "./package-json-manager";
import { Path } from "../utils/normalized-path";
import { SpecialFilesCollector } from "./special-files-collector";
import { tsconfigManager } from "./tsconfig-manager";
import { ensureWarlockDirectory, getFilesFromDirectory } from "./utils";
import { MODULE_LOCALE_JSON_GLOBS } from "../localization/module-locale-paths";

/** Module dictionaries, relative to `src/`; matches what `isLocaleFile` accepts as JSON. */
export const MODULE_LOCALES_JSON_GLOB = `{${MODULE_LOCALE_JSON_GLOBS.join(",")}}`;

/**
 * Register a cleanup callback that fires before the current module is
 * unloaded by HMR. Stack-inspects the caller so user code doesn't need to
 * thread the FileManager through.
 */
export function onCleanup(callback: () => any) {
  if (globalThis.__currentModuleFile) {
    globalThis.__currentModuleFile.addCleanup(callback);
    return;
  }

  const stack = new Error().stack;
  const callerLine = stack?.split("\n")[2];
  const match = callerLine?.match(/\((.+?):\d+:\d+\)/) || callerLine?.match(/at (.+?):\d+:\d+/);
  const rawCaller = match?.[1];

  // Loaded modules report `file:///…?v=N`; turn that back into a plain path.
  const callerFile = rawCaller?.startsWith("file://")
    ? fileURLToPath(rawCaller.replace(/\?.*$/, ""))
    : rawCaller;

  if (!callerFile) return;
  const fileManager = filesOrchestrator.files.get(Path.toRelative(callerFile));
  fileManager?.addCleanup(callback);
}

/**
 * Top-level coordinator for the dev server's file system.
 *
 * Owns: file discovery, the dependency graph, the manifest, the special-files
 * index, the file watcher, and the lifecycle of the ESM loader hook (which
 * provides cache-busting via `?v=N` version tokens).
 */
export class FilesOrchestrator {
  public readonly filesWatcher = new FilesWatcher();
  public readonly files = new Map<string, FileManager>();
  private readonly manifest = new ManifestManager(this.files);
  private readonly dependencyGraph = new DependencyGraph();
  private readonly healthCheckerManager = new FilesHealthcareManager(this.files);
  public readonly specialFilesCollector = new SpecialFilesCollector();
  public readonly moduleLoader = new ModuleLoader(this.specialFilesCollector);
  public readonly fileOperations: FileOperations;
  private readonly eventHandler: FileEventHandler;

  /** Main-thread end of the MessageChannel to the loader hook worker. */
  private loaderPort: MessagePort | null = null;

  /** `sync`/`sync-ack` round trips on {@link loaderPort}; never holds the process open. */
  private loaderAcks: LoaderPortAcks | null = null;

  /**
   * Files bumped since the last `flushVersionBumps()`. They are published to
   * the development app-module carrier only once the hook thread acknowledged
   * the bump, so a subscriber that imports the published URL cannot get the
   * previous instance.
   */
  private pendingBumpedPaths: string[] = [];

  public isInitialized = false;

  public constructor() {
    this.fileOperations = new FileOperations(
      this.files,
      this.dependencyGraph,
      this.manifest,
      this.specialFilesCollector,
    );

    this.eventHandler = new FileEventHandler(
      this.fileOperations,
      this.manifest,
      this.dependencyGraph,
      this.files,
    );
  }

  /** Release resources owned by a test-server boot, including module timers/listeners. */
  public async dispose(): Promise<void> {
    const results = await Promise.allSettled([this.filesWatcher.close()]);
    results.push(...(await Promise.allSettled([this.eventHandler.dispose()])));
    results.push(
      ...(await Promise.allSettled([
        this.healthCheckerManager.shutdown(),
        this.moduleLoader.dispose(this.files.values()),
      ])),
    );
    this.files.clear();
    this.specialFilesCollector.collect(this.files);
    this.loaderAcks?.dispose();
    this.loaderAcks = null;
    this.loaderPort = null;
    this.pendingBumpedPaths = [];
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length)
      throw new AggregateError(
        failures.map((result) => result.reason),
        "Test runtime disposal failed",
      );
    // Node's registered loader hook is process-scoped and cannot be unregistered.
    // Keep isInitialized true so another boot does not stack another hook.
  }

  public async add(
    relativePath: string,
    options?: { followDependencies?: boolean },
  ): Promise<FileManager> {
    return this.fileOperations.addFile(relativePath, options);
  }

  public async load<T>(relativePath: string, type = "other") {
    // Guarantee the ESM loader hook is registered before we import anything.
    // `load()` is the dynamic-import entrypoint, so it is the one place that
    // must satisfy `init()`'s documented precondition ("Must be called before
    // any user src/ module is dynamically imported") on its own — it cannot
    // assume a caller ran `init()` first.
    //
    // The CLI command-resolution path proves why: `cliCommandsLoader.load()`
    // imports a project command module during command *lookup* (before the
    // command's own `execute()` runs), whereas `loadPreloaders()` only calls
    // `init()` from *inside* `execute()`. So a `warlock <command>` whose
    // command file imports an `app/*` alias or a `.ts` sibling was imported
    // with no hook registered and died on `ERR_MODULE_NOT_FOUND` (f9d8f99f).
    //
    // `init()` is idempotent (guarded by `isInitialized`), so this is a no-op
    // on the dev-server path, which already calls it explicitly at startup.
    await this.init();

    const fileManager = await this.add(relativePath);
    return this.moduleLoader.loadModule<T>(fileManager, fileManager.type || type);
  }

  public getDependencyGraph(): DependencyGraph {
    return this.dependencyGraph;
  }

  public getInvalidationChain(file: string): string[] {
    return this.dependencyGraph.getInvalidationChain(file);
  }

  public getFiles(): Map<string, FileManager> {
    return this.files;
  }

  public getHealthCheckerManager(): FilesHealthcareManager {
    return this.healthCheckerManager;
  }

  /**
   * Initialise managers and register the ESM loader hook. Must be called
   * before any user `src/` module is dynamically imported.
   */
  public async init(options: { skipLoader?: boolean } = {}) {
    if (this.isInitialized) return;
    this.isInitialized = true;

    await init;
    await Promise.all([tsconfigManager.init(), packageJsonManager.init()]);

    // The loader hook writes itself into .warlock/, so ensure the dir exists.
    await ensureWarlockDirectory();

    if (options.skipLoader) return;

    const devServerConfig = await warlockConfigManager.lazyGet("devServer");
    const transpileInit = buildTranspileInit(
      tsconfigManager.tsconfig?.compilerOptions,
      devServerConfig?.transpileCacheDebug === true,
    );

    this.loaderPort = await registerLoader(transpileInit);
    this.loaderAcks = trackLoaderPortAcks(this.loaderPort);

    // The carrier exists only where core's loader hook is installed: it tells
    // the web connector's Vite bridge which native `file://` URLs it may import,
    // and a native import resolves extensionless specifiers and strips TypeScript
    // only through that hook. Without the hook (`skipLoader`, the Vitest test
    // runtime that imports app modules through its own graph) the bridge stays
    // inert and Vite evaluates app modules itself. Web creates its bridge after
    // `init()`, so it can still subscribe before the first bump happens.
    getDevelopmentAppModuleRegistry();
  }

  /**
   * Tell the hook worker a file changed. The next `import()` of it will get
   * a fresh `?v=N` URL → Node cache miss → fresh content.
   */
  public bumpVersion(absolutePath: string): void {
    if (!this.loaderPort) return;

    this.loaderPort.postMessage({ type: "bump", absolutePath });
    this.pendingBumpedPaths.push(absolutePath);
  }

  /**
   * Wait until the hook worker has processed every pending bump.
   *
   * `postMessage` is async — without this, a follow-up `import()` may
   * resolve before the worker increments the counter and Node will return
   * the cached old module.
   */
  public flushVersionBumps(): Promise<void> {
    if (!this.loaderAcks) return Promise.resolve();

    // Everything posted before this `sync` message is processed by the hook
    // thread before it answers, so exactly this batch is safe to publish on ack.
    const bumpedPaths = this.pendingBumpedPaths;
    this.pendingBumpedPaths = [];

    return this.loaderAcks.sync().then(() => {
      const appModules = getDevelopmentAppModuleRegistry();

      for (const absolutePath of bumpedPaths) appModules.bump(absolutePath);
    });
  }

  /**
   * Discover files on disk, reconcile against the manifest, build the dep
   * graph, and persist the new manifest. Idempotent.
   */
  public async initializeAll() {
    const [filesInFilesystem, manifestExists] = await Promise.all([
      this.getAllFilesFromFilesystem(),
      this.manifest.init(),
    ]);

    if (!manifestExists) {
      await this.processFiles(filesInFilesystem);
    } else {
      await this.reconcileFiles(filesInFilesystem);
    }

    this.dependencyGraph.build(this.files);
    this.fileOperations.updateFileDependents();
    this.fileOperations.syncFilesToManifest();
    await this.manifest.save();
  }

  public async checkHealth(files: { added: string[]; changed: string[]; deleted: string[] }) {
    const filesToCheck = [...files.added, ...files.changed]
      .map((file) => this.files.get(Path.toRelative(file)))
      .filter((file): file is FileManager => !!file);

    const filesToDelete = files.deleted
      .map((file) => this.files.get(Path.toRelative(file)))
      .filter((file): file is FileManager => !!file);

    await this.healthCheckerManager.onFileChanges(filesToCheck);
    this.healthCheckerManager.removeFiles(filesToDelete);
    this.healthCheckerManager.checkFiles(filesToCheck);
  }

  public async startCheckingHealth(
    healthCheckers?: FileHealthCheckerContract[] | BuiltInHealthCheckerOptions,
  ): Promise<void> {
    devLogDim("Started File Health Checks in the background.");

    const checkers = Array.isArray(healthCheckers)
      ? healthCheckers
      : defaultHealthCheckers(healthCheckers);
    await this.healthCheckerManager.setHealthCheckers(checkers).initialize();
    await this.healthCheckerManager.validateAllFiles();
  }

  /**
   * Glob the src directory, returning relative paths: every `.ts`/`.tsx`
   * file plus each module's `utils/locales.json` and `utils/locales/<feature>.json`.
   *
   * The JSON dictionaries must be in the boot set: the module loader
   * registers them like any other locale file, but a code-only glob left them
   * out, so `t()` printed raw keys until the watcher reported an edit.
   */
  public async getAllFilesFromFilesystem(): Promise<string[]> {
    const [codePaths, localePaths] = await Promise.all([
      getFilesFromDirectory(),
      getFilesFromDirectory(undefined, MODULE_LOCALES_JSON_GLOB),
    ]);

    return Array.from(
      new Set([...codePaths, ...localePaths].map((absPath) => Path.toRelative(absPath))),
    );
  }

  /**
   * Process every file from scratch — used when no manifest exists.
   */
  private async processFiles(filePaths: string[]) {
    devLogDim(`processing ${filePaths.length} files...`);
    await runInBatches(filePaths, FILE_PROCESSING_BATCH_SIZE, async (relativePath) => {
      const fileManager = new FileManager(
        Path.toAbsolute(relativePath),
        this.files,
        this.fileOperations,
      );
      this.files.set(relativePath, fileManager);
      await fileManager.process();
    });
    devLogSuccess(`processed ${filePaths.length} files`);
  }

  private async reconcileFiles(filesInFilesystem: string[]) {
    const filesInManifest = new Set(this.manifest.getAllFilePaths());
    const filesInFilesystemSet = new Set(filesInFilesystem);

    const newFiles = filesInFilesystem.filter((f) => !filesInManifest.has(f));
    const deletedFiles = Array.from(filesInManifest).filter((f) => !filesInFilesystemSet.has(f));
    const existingFiles = filesInFilesystem.filter((f) => filesInManifest.has(f));

    if (newFiles.length > 0 || deletedFiles.length > 0) {
      devLogDim(
        `reconciling: ${colors.green(newFiles.length)} new, ${colors.red(deletedFiles.length)} deleted, ${colors.blue(existingFiles.length)} existing`,
      );
    }

    await this.processFiles(newFiles);

    for (const relativePath of deletedFiles) {
      this.manifest.removeFile(relativePath);
      this.files.delete(relativePath);
    }

    await runInBatches(existingFiles, FILE_PROCESSING_BATCH_SIZE, async (relativePath) => {
      const fileManager = new FileManager(
        Path.toAbsolute(relativePath),
        this.files,
        this.fileOperations,
      );
      this.files.set(relativePath, fileManager);
      await fileManager.init(this.manifest.getFile(relativePath));
    });
  }

  public async watchFiles() {
    devLogSuccess("watching for file changes (not serving yet)");

    this.filesWatcher.onFileChange((p, settleMs) =>
      this.eventHandler.handleFileChange(p, settleMs),
    );
    this.filesWatcher.onFileAdd((p, settleMs) => this.eventHandler.handleFileAdd(p, settleMs));
    this.filesWatcher.onFileDelete((p, settleMs) =>
      this.eventHandler.handleFileDelete(p, settleMs),
    );

    const watchConfig = warlockConfigManager.get("devServer")?.watch;
    if (watchConfig?.include?.length) {
      this.eventHandler.setIncludeMatcher(createIgnoredMatcher(watchConfig.include));
    }

    await this.filesWatcher.watch(watchConfig);
  }
}

async function runInBatches<T>(
  items: T[],
  size: number,
  fn: (item: T) => Promise<unknown>,
): Promise<void> {
  if (items.length === 0) return;
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
  }
}

export const filesOrchestrator = new FilesOrchestrator();
