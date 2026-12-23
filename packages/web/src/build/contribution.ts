/**
 * Web's build-time half — the object a `WebConnector` hands to
 * `warlock build` as its `build` contribution.
 *
 * KEPT DELIBERATELY LIGHT: everything this
 * module imports statically is a type or `node:path`. The heavy halves — the
 * filesystem discovery/barrel generator, and the Vite client build — are
 * `await import(...)`ed INSIDE the hooks, so a config file that merely
 * constructs the connector never drags Vite, React or the page graph into its
 * static import graph.
 *
 * {@link WebBuildOptions} carries JSON-SERIALIZABLE VALUES ONLY (constraint
 * B): no plugin instances, no functions, no class instances. Anything heavy is
 * constructed inside a hook after that hook's dynamic import.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type {
  ConnectorBuildContext,
  ConnectorBuildContribution,
  ConnectorBuildGenerateResult,
} from "@warlock.js/core";
import type { PluginOption } from "vite";
import type { SitesConfig } from "../sites/site-config.types";
import { siteLocaleCodesOf } from "./site-locale-codes";
import { resolveClientChunkMode, type ClientChunksOption } from "../vite/client-chunk-mode";
import type { ClientCodeSplitting } from "../vite/build-client";
import { clientVisibleRouteNames } from "../routing/named-api-routes";
import { resolvePayloadBudget } from "../server/payload-budget";
import type { TranslationBuildOptions } from "./translation-manifest";

export type WebBuildOptions = {
  /** Source directory name under the app root. Default: `"src"`. */
  srcDir?: string;
  /**
   * Absolute path to the `@warlock.js/web` package root, which holds the
   * hydration entry (packaged as `esm/entry/index.mjs`, with a source
   * fallback at `src/entry/index.ts` for this checkout).
   *
   * Defaults to this module's own package root, derived from `import.meta.url`
   * at emit time. Set it explicitly when the build process loads this module
   * through a transform that rewrites `import.meta` (e.g. a CJS config
   * pipeline) — the derivation is the only thing here that depends on it.
   *
   * Derived or configured, the root is VERIFIED at emit time against
   * `<root>/package.json`'s `name`; a root that is not `@warlock.js/web`
   * throws {@link WebPackageRootResolutionError} rather than being guessed at.
   */
  webRoot?: string;
  /**
   * NOT SUPPORTED. The client bundle always lands at `<build.outdir>/client`,
   * the layout the runtime half reads (`resolveHydrationClientUrl`) — the
   * runtime does not yet consult a relocated path. Setting this option throws
   * {@link ClientOutDirNotSupportedError}.
   */
  clientOutDir?: string;
  /** Client-build resolve aliases: specifier -> absolute path. */
  aliases?: Record<string, string>;
  /** Extra package names to keep external to the client bundle. */
  external?: string[];
  /** Build-safe snapshot of `src/config/web.ts`'s static `sites` shape. */
  sites?: SitesConfig;
  /** `web.moduleBoundary`: `"warn"` (default), `"error"` or `"off"` for browser imports of non-browser-safe module files. */
  moduleBoundary?: "error" | "warn" | "off";
  /**
   * App-root-relative folders or files that hold test-only code (helpers
   * imported only by specs). The production build's page-graph scan skips
   * them, so they may use `import.meta.url`. Spec/test files and `__tests__` /
   * `__mocks__` folders are always skipped. Example: `["src/web/shared/testing"]`.
   */
  testOnly?: string[];
  /**
   * Translation delivery. `sharedGroups` (default `["app", "common"]`) are
   * shipped once per locale as hashed, immutable assets; `prune` (default
   * `true`) inlines only the keys each page can reach. See the web translations
   * guide.
   */
  translations?: TranslationBuildOptions;
  /**
   * The previous build to compare the client bundle's file names with: the path of its
   * `client/.vite/warlock-integrity.json`, or of the build output directory that holds it.
   * Default: the record the current `build.outdir` already holds. A file name the previous
   * build used for different bytes fails the build.
   */
  previousBuild?: string;
  /**
   * How the browser bundle is split into files: `"split"` (default: a React vendor chunk,
   * the entry, and a lazy chunk per page plus shared chunks), `"merged"` (the same lazy page
   * loading with small shared chunks packed together, far fewer files) or `"single"` (one
   * JavaScript entry and one stylesheet, dynamic imports inlined; single-site apps only).
   * `{ mode: "merged", minSize?, maxSize?, minShareCount? }` tunes the merged group (bytes;
   * defaults 20 KiB, 300 KiB and 2). Its `pageClass: (page) => string` names the class of each
   * page, such as `"public"` or `"member"`: modules are then packed per set of classes, and a
   * public page never downloads a merged module that only member pages need.
   * Chunk names still follow their final bytes, and the integrity check, preload lists and
   * payload budgets work in every mode.
   *
   * `build.singleBundle` in core's build config does not change this. For a desktop or
   * offline app, set both.
   */
  chunks?: ClientChunksOption;
  /**
   * Adjust the Rolldown code-splitting options of the client build. Receives the options the
   * `chunks` mode produces (`false` for `"single"`) and returns the options to use. To keep
   * member- or admin-only modules out of the chunks public pages download, use `pageClass` in
   * the `chunks` object form instead. A Vite plugin's `outputOptions` hook can change the same
   * options and runs after this.
   */
  codeSplitting?: (defaults: ClientCodeSplitting) => ClientCodeSplitting;
  /**
   * Write a `.br` and a `.gz` copy next to every client asset. Default `true`. Turn it off when
   * the files are served from local disk and the copies only add files.
   */
  precompress?: boolean;
};

function resolveClientOutDir(context: ConnectorBuildContext): string {
  return path.resolve(context.appRoot, context.options.outdir, "client");
}

/**
 * `build.clientOutDir` was set.
 *
 * The production runtime hardcodes where it reads the client bundle from
 * (`<outdir>/client`, via `resolveHydrationClientUrl`) — it does not yet
 * consult the build config for a relocated path. A build that honored a
 * custom `clientOutDir` would therefore produce an artifact the runtime
 * cannot find, silently. Rejected at build start, before any work happens,
 * rather than left to surface later as a missing-bundle failure in
 * production.
 */
export class ClientOutDirNotSupportedError extends Error {
  public constructor() {
    super(
      '"build.clientOutDir" is not supported: the production server reads the client bundle ' +
        "from its default location and does not consult this option, so a build honoring it " +
        "would produce an artifact production cannot serve correctly. Remove " +
        '"build.clientOutDir" from the build config.',
    );
    this.name = "ClientOutDirNotSupportedError";
  }
}

/** The package name every candidate web root must declare to be one. */
const WEB_PACKAGE_NAME = "@warlock.js/web";

/**
 * The resolved `@warlock.js/web` root is not that package.
 *
 * Same posture as the manifest resolver's three named errors: a root that
 * cannot be proven is REJECTED, never quietly
 * repaired by walking upwards or falling back to `process.cwd()`. A wrong root
 * would otherwise surface much later as an unintelligible Vite entry failure.
 */
export class WebPackageRootResolutionError extends Error {
  public constructor(webRoot: string, reason: string, cause?: unknown) {
    super(
      `Cannot resolve the "${WEB_PACKAGE_NAME}" package root: "${webRoot}" ${reason}. ` +
        "Pass `webRoot` explicitly in the web build options to point at the package root " +
        `whose package.json declares "name": "${WEB_PACKAGE_NAME}".`,
      { cause },
    );
    this.name = "WebPackageRootResolutionError";
  }
}

/**
 * Proves that `webRoot` really is the `@warlock.js/web` package root by reading
 * `<webRoot>/package.json` and matching its `name`. Returns the path unchanged.
 */
export function assertWebPackageRoot(webRoot: string): string {
  const manifestPath = path.join(webRoot, "package.json");

  let raw: string;

  try {
    raw = readFileSync(manifestPath, "utf-8");
  } catch (error) {
    throw new WebPackageRootResolutionError(webRoot, "has no readable package.json", error);
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new WebPackageRootResolutionError(
      webRoot,
      "has a package.json that is not valid JSON",
      error,
    );
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new WebPackageRootResolutionError(
      webRoot,
      "has a package.json whose root is not a JSON object",
    );
  }

  const name = (parsed as { name?: unknown }).name;

  if (name !== WEB_PACKAGE_NAME) {
    throw new WebPackageRootResolutionError(
      webRoot,
      `declares package name ${JSON.stringify(name)}, not "${WEB_PACKAGE_NAME}"`,
    );
  }

  return webRoot;
}

export async function resolveWebPackageRoot(configured: string | undefined): Promise<string> {
  if (configured !== undefined) {
    return assertWebPackageRoot(path.resolve(configured));
  }

  const { fileURLToPath } = await import("node:url");

  // `web/src/build/contribution.ts` published as `web/esm/build/contribution.js`
  // — two levels up is the package root under both layouts.
  return assertWebPackageRoot(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".."),
  );
}

/**
 * Builds web's `ConnectorBuildContribution`.
 *
 * `generate` writes the page barrel into `ctx.productionDir` and patches
 * esbuild; `emit` produces the client bundle esbuild cannot. The two share one
 * closure facts — how many pages exist, the discovered route table, and the
 * exact app-public file list. A build with zero pages skips the hydration
 * bundle but still copies public files when present. `generate` itself does
 * NOT skip: the barrel and its entry import are emitted either way, so the
 * runtime can tell a page-free web build from a build without web.
 *
 * Connector plugins are a separate argument rather than a `WebBuildOptions`
 * field: the app constructs them once, the factory snapshots that array for
 * both dev and build, and this module keeps Vite as a type-only import until
 * `emit` dynamically loads the real client builder.
 */
export function createWebBuildContribution(
  options: WebBuildOptions = {},
  connectorPlugins: readonly PluginOption[] = [],
): ConnectorBuildContribution {
  if (options.clientOutDir !== undefined) {
    throw new ClientOutDirNotSupportedError();
  }

  // Fail at config time, not after the server bundle is built.
  resolveClientChunkMode(options.chunks);

  if (options.codeSplitting !== undefined && typeof options.codeSplitting !== "function") {
    throw new TypeError(
      "Invalid web build option codeSplitting: use a function that returns the code-splitting options.",
    );
  }

  if (options.precompress !== undefined && typeof options.precompress !== "boolean") {
    throw new TypeError(
      `Invalid web build option precompress: ${JSON.stringify(options.precompress)}. Use true or false.`,
    );
  }

  let pageCount = 0;
  let estimates: readonly import("./payload-budget-estimate").PagePayloadEstimate[] = [];
  let prerender: import("../configurations").PrerenderOptions | undefined;
  let loaderMode: "serial" | "parallel" = "serial";
  let pageRoutes: import("./generate-pages-barrel").PageRoutesManifest = {
    version: 1,
    routes: [],
  };
  let publicFiles: string[] = [];
  let translationAssets: readonly { readonly fileName: string; readonly body: string }[] = [];
  let previousIntegrity: import("../vite/chunk-integrity").ChunkIntegrityRecord | undefined;
  // The previous build's client directory, read in `generate` while `outdir` still holds it.
  // `emit` writes the new client into a temp directory, so this is where old files are carried from.
  let previousClientDir: string | undefined;
  // `<build.outdir>/client`, read in `generate`: where the client is published, named in the build log.
  let publishedClientDir: string | undefined;
  let sites: SitesConfig | undefined;
  let fonts: readonly import("../fonts/types").WebFont[] | undefined;
  let assetsConfig: import("../server/assets-config").WebAssetsConfig | undefined;
  let moduleBoundary: "error" | "warn" | "off" | undefined;

  return {
    async generate(context: ConnectorBuildContext): Promise<ConnectorBuildGenerateResult | void> {
      const { generatePagesBarrel, WEB_ENTRY_IMPORT, WEB_ESBUILD_PATCH } =
        await import("./generate-pages-barrel");
      const { collectPublicFiles } = await import("./public-files");
      const { cssModulesServerPlugin } = await import("./css-module-esbuild-plugin");
      const { loadWebBuildConfig } = await import("./load-web-build-config");

      // The previous build's name-to-bytes record, read now: `outdir` still holds that build
      // here, and the client bundle replaces it when `emit` runs.
      const { readChunkIntegrity } = await import("../vite/chunk-integrity");
      publishedClientDir = resolveClientOutDir(context);
      previousClientDir =
        options.previousBuild === undefined
          ? path.resolve(context.appRoot, context.options.outdir, "client")
          : undefined;
      previousIntegrity = await readChunkIntegrity(
        options.previousBuild === undefined
          ? path.resolve(context.appRoot, context.options.outdir, "client")
          : path.resolve(context.appRoot, options.previousBuild),
      );

      // Sitemap (v5.16 contract Part 6 rule 1, revised): `warlock build` does
      // NOT generate the sitemap. It cannot: the application's config is not
      // loaded in the build process (`web.sitemap.enabled` is unreadable
      // here — `resolveSitemapConfig()` would silently read its default,
      // `false`, every time), and even a config that WAS readable would still
      // need `listRoutablePages`'s `import()` of each page's SOURCE file,
      // which is exactly what the generated bundle does not carry. Production
      // boot generates instead (`WebConnector.boot()` ->
      // `registerWebHttpRoutes` -> `regenerateSitemap()`, reading the page
      // manifest, never a source file).
      //
      // Logged unconditionally, once per build, rather than gated on
      // `web.sitemap.enabled`: that flag cannot be read here (see above), and
      // a silent skip is the exact defect this line replaces.
      console.log(
        "[warlock:web] sitemap: `warlock build` never generates the sitemap; when web.sitemap is enabled it is generated at runtime boot (web.sitemap.regenerate.onBoot)",
      );

      publicFiles = await collectPublicFiles(path.join(context.appRoot, "public"));
      // Core's production builder only evaluates its generated config-loader
      // inside the server bundle. Build hooks therefore import this one config
      // module directly, then retain only the serialisable site shape.
      const webConfig = await loadWebBuildConfig(context.appRoot);
      sites = options.sites ?? webConfig.sites;
      fonts = webConfig.fonts;
      assetsConfig = webConfig.assets;
      prerender = webConfig.prerender;
      loaderMode = webConfig.loaders ?? "serial";
      const localeCodes = webConfig.localeCodes;
      moduleBoundary = options.moduleBoundary ?? webConfig.moduleBoundary;

      const payloadBudget = resolvePayloadBudget(context.options.budgets?.payload);

      const result = await generatePagesBarrel({
        appRoot: context.appRoot,
        productionDir: context.productionDir,
        srcDir: options.srcDir,
        localeCodes,
        siteLocaleCodes: siteLocaleCodesOf(sites),
        // Derived from `resolveClientOutDir` — the SAME function `emit` passes
        // to the Vite build below — so the path baked into the manifest and
        // the path the bundle is written to are one expression, not two that
        // happen to agree today.
        // POSIX-normalised inline rather than via the generator's `toPosix`:
        // this module's static graph is `node:path` and types only, and the
        // generator is reached by `await import` precisely to keep it that way.
        clientDir: path
          .relative(context.appRoot, resolveClientOutDir(context))
          .split(path.sep)
          .join("/"),
        publicFiles,
        sites,
        testOnly: options.testOnly,
        // Core's snapshot is checked just below; until then no names means no page
        // embeds a route, and the check refuses the build before anything is written.
        clientApiRouteNames: clientVisibleRouteNames(context.namedApiRoutes ?? []),
        // `build.budgets.payload`, validated and resolved here so a bad size fails the build.
        payloadBudget,
        translations: options.translations,
      });

      translationAssets = result.translationAssets;
      pageCount = result.pageCount;
      pageRoutes = result.pageRoutes;

      if (context.namedApiRoutes === undefined) {
        throw new Error(
          "Web build requires Core's fresh named API route snapshot. Run this contribution through ProductionBuilder with the Web connector configured.",
        );
      }

      const { writeRouteTypes } = await import("./write-route-types");
      await writeRouteTypes({
        appRoot: context.appRoot,
        pages: pageRoutes.routes,
        apis: context.namedApiRoutes,
      });

      // `build.budgets.payload`, the part the build can measure: translations and the route
      // table of every page. Page data is loaded per request and is measured at runtime.
      const { formatPayloadBudgetOverages, payloadBudgetOverages } =
        await import("./payload-budget-estimate");
      estimates = result.estimatePayloads(context.namedApiRoutes);
      const overages = payloadBudgetOverages(estimates, payloadBudget);

      if (overages.length > 0) {
        const message = formatPayloadBudgetOverages(overages);

        if (payloadBudget.mode === "error") throw new Error(message);

        console.warn(`[warlock:web] ${message}`);
      }

      // Contributed unconditionally, zero pages included: the barrel is always
      // written, and the entry has to IMPORT it for the empty table to reach
      // the runtime. Withholding this line on zero pages would leave the
      // manifest absent, which is the runtime's signal for "never built with
      // web" — the exact confusion the always-written barrel removes.
      //
      // The CSS Modules plugin takes the SAME root the client build passes as
      // `cssModulesRoot` (`buildWarlockHydrationClient`'s `appRoot`), so the
      // server class map and the client stylesheet hash identically.
      return {
        entryImports: [WEB_ENTRY_IMPORT],
        esbuild: { ...WEB_ESBUILD_PATCH, plugins: [cssModulesServerPlugin(context.appRoot)] },
      };
    },

    // `warlock generate.typings`: the same writer and the same inputs `generate`
    // uses (page discovery + Core's named API snapshot), minus the barrel and
    // every other build artifact.
    async typings(context: ConnectorBuildContext): Promise<void> {
      if (context.namedApiRoutes === undefined) {
        throw new Error(
          "Web typings require Core's fresh named API route snapshot. Run this contribution through `warlock generate.typings` with the Web connector configured.",
        );
      }

      const { discoverPageRoutes } = await import("./generate-pages-barrel");
      const { loadWebBuildConfig } = await import("./load-web-build-config");
      const { writeRouteTypes } = await import("./write-route-types");

      const routes = discoverPageRoutes({
        appRoot: context.appRoot,
        srcDir: options.srcDir,
        sites: options.sites ?? (await loadWebBuildConfig(context.appRoot)).sites,
        // One page with an unsupported route path must not stop typings for the
        // rest: name it, leave it out, and keep generating.
        onUnsupportedRoute: (error) =>
          console.warn(
            `[warlock:web] Typings skip a page: ${error.message}\n` +
              `Typings for every other page were still generated.`,
          ),
      });

      await writeRouteTypes({
        appRoot: context.appRoot,
        pages: routes.routes,
        apis: context.namedApiRoutes,
      });
    },

    async emit(context: ConnectorBuildContext): Promise<void> {
      if (pageCount > 0) {
        const { buildWarlockHydrationClient } = await import("../vite");
        const { appConventionAliases } = await import("../vite/app-convention-aliases");
        const { tsconfigPathAliases } = await import("../vite/tsconfig-path-aliases");

        // The app-tree convention (`web/*`, `app/*`) the dev server installs must
        // also reach the production build, from the SAME definition — see
        // `app-convention-aliases.ts`. Caller-supplied aliases come first so a
        // caller can win a conflict, matching the dev server's ordering.
        const callerAliases = Object.entries(options.aliases ?? {}).map(([find, replacement]) => ({
          find,
          replacement,
        }));

        const { clientBudgetModules, writeClientBudgetReport } =
          await import("./client-budget-report");

        await buildWarlockHydrationClient({
          appRoot: context.appRoot,
          webRoot: await resolveWebPackageRoot(options.webRoot),
          srcDir: options.srcDir,
          moduleBoundary,
          outDir: resolveClientOutDir(context),
          logOutDir: publishedClientDir,
          resolveAliases: [
            ...callerAliases,
            ...appConventionAliases(path.join(context.appRoot, options.srcDir ?? "src")),
            ...tsconfigPathAliases(context.appRoot),
          ],
          external: options.external,
          sites,
          fonts,
          previousIntegrity,
          chunks: options.chunks,
          codeSplitting: options.codeSplitting,
          plugins: [...connectorPlugins, clientBudgetModules(context.appRoot)],
        });

        await writeClientBudgetReport({
          estimates,
          loaderMode,
          appRoot: context.appRoot,
          outdir: path.resolve(context.appRoot, context.options.outdir),
          srcDir: options.srcDir,
          sites,
        });

        // Precompressed siblings for the hashed client bundle (card `011315ae`)
        // — production's `preCompressed: true` static serving
        // (`../server/web-connector.ts`, `productionAssetsDirectoryOptions`)
        // reads exactly this `<file>.br` / `<file>.gz` layout. Must run AFTER
        // the client build writes `assets/`, and only when it did.
        // Hashed shared translation tables (`translations/<locale>.<hash>.json`),
        // written before precompression so they get `.br`/`.gz` siblings too.
        const { writeTranslationAssets } = await import("./emit-translation-assets");
        await writeTranslationAssets(
          path.join(resolveClientOutDir(context), "assets"),
          translationAssets,
        );

        if (translationAssets.length > 0) {
          // The record lists the hashed tables too, so the next build carries them over for a
          // server still running this one (see `carryOverPreviousAssets`).
          const { recordChunkIntegrity, writeChunkIntegrity } =
            await import("../vite/chunk-integrity");
          const clientDir = resolveClientOutDir(context);
          await writeChunkIntegrity(clientDir, await recordChunkIntegrity(clientDir));
        }

        if (options.precompress !== false) {
          const { precompressAssets } = await import("./precompress-assets");
          await precompressAssets(path.join(resolveClientOutDir(context), "assets"), {
            minBytes: assetsConfig?.precompressMinBytes,
          });
        }
      }

      if (pageCount > 0 && previousClientDir !== undefined) {
        // The new client is assembled in a temp directory and published by one rename; keep the
        // previous build's hashed files in it so a server still running that build keeps serving them.
        const { carryOverPreviousAssets } = await import("./carry-over-assets");
        await carryOverPreviousAssets(
          previousClientDir,
          resolveClientOutDir(context),
          previousIntegrity,
        );
      }

      if (publicFiles.length > 0) {
        const { copyPublicFiles } = await import("./public-files");
        await copyPublicFiles(
          path.join(context.appRoot, "public"),
          path.join(resolveClientOutDir(context), "public"),
          publicFiles,
        );
      }

      if (prerender !== undefined) {
        const { prerenderPages } = await import("./prerender");
        await prerenderPages(
          context.appRoot,
          path.resolve(context.appRoot, context.options.outdir),
          context.options.outFile,
          prerender,
        );
      }
      const { writePageRoutesManifest } = await import("./page-routes-manifest");
      await writePageRoutesManifest(
        path.resolve(context.appRoot, context.options.outdir),
        pageRoutes,
      );
    },
  };
}
