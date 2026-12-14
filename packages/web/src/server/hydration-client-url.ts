/** Resolve the hydration entry and preload graph from Vite's production manifest. */
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  findSiteHydrationEntryFile,
  HYDRATION_CLIENT_ENTRY_NAME,
  hydrationSiteEntryName,
} from "../vite/hydration-entries";
import { CLIENT_ASSET_URL_PREFIX } from "./client-asset-url-prefix";
import {
  findManifestKey,
  readClientManifest as readCachedClientManifest,
  type ClientManifest,
} from "./client-manifest";

export interface ResolveHydrationClientUrlOptions {
  /** Absolute path to the client build output dir: `<outdir>/client`. */
  clientDir: string;
}

/** The manifest file is absent — the client build never ran, or ran elsewhere. */
export class WebClientManifestMissingError extends Error {
  public constructor(manifestPath: string, cause: unknown) {
    super(
      `Cannot resolve the hydration client URL: the Vite client manifest "${manifestPath}" is missing or unreadable. ` +
        "This app was started in production without its `warlock build` client artifacts.",
      { cause },
    );
    this.name = "WebClientManifestMissingError";
  }
}

/** The manifest file exists but is not parsable JSON, or is not a JSON object. */
export class WebClientManifestMalformedError extends Error {
  public constructor(manifestPath: string, cause: unknown) {
    super(
      `Cannot resolve the hydration client URL: the Vite client manifest "${manifestPath}" is not valid JSON object content.`,
      { cause },
    );
    this.name = "WebClientManifestMalformedError";
  }
}

/**
 * The manifest parses but carries no usable `hydration` entry.
 *
 * The entry name is a shared contract between the build (`build-client.ts`
 * rollup input) and this runtime read; drift fails loudly HERE. Nobody adds a
 * default.
 */
export class WebClientManifestEntryMissingError extends Error {
  public constructor(manifestPath: string, entryName: string) {
    super(
      `Cannot resolve the hydration client URL: the Vite client manifest "${manifestPath}" has no "${entryName}" entry pointing to a JavaScript file. ` +
        "The build and runtime hydration entry names have drifted.",
    );
    this.name = "WebClientManifestEntryMissingError";
  }
}

/**
 * The manifest names an entry file that does NOT live under the asset
 * directory `CLIENT_ASSET_URL_PREFIX` is mounted from.
 *
 * Serving it would 404 — the static route only exposes that one directory —
 * so the artifact is rejected at boot instead of at first page view.
 */
export class WebClientAssetPrefixViolationError extends Error {
  public constructor(manifestPath: string, file: string) {
    super(
      `Cannot resolve the hydration client URL: the Vite client manifest "${manifestPath}" points its entry at "${file}", ` +
        `which is not under the "${CLIENT_ASSET_URL_PREFIX}" asset directory this framework serves. ` +
        "This client artifact was not produced by this framework's client build configuration. " +
        "Re-run the client build instead of hand-editing the manifest or the build output.",
    );
    this.name = "WebClientAssetPrefixViolationError";
  }
}

/** A manifest record can point directly at an extracted asset such as CSS. */
function isModuleScriptFile(file: unknown): file is string {
  return typeof file === "string" && /\.m?js$/i.test(file);
}

/** Vite manifest keys are source paths. The input name is stored in each entry. */
function findHydrationEntryKey(manifest: ClientManifest, name: string): string | undefined {
  return Object.keys(manifest).find(
    (key) => manifest[key]?.isEntry === true && manifest[key]?.name === name,
  );
}

export function resolveHydrationClientUrl(options: ResolveHydrationClientUrlOptions): string {
  const { manifestPath, manifest } = readClientManifest(options.clientDir);
  const key = findHydrationEntryKey(manifest, HYDRATION_CLIENT_ENTRY_NAME);
  const file = key === undefined ? undefined : manifest[key]?.file;

  if (!isModuleScriptFile(file)) {
    throw new WebClientManifestEntryMissingError(manifestPath, HYDRATION_CLIENT_ENTRY_NAME);
  }

  return assetUrl(manifestPath, file);
}

/**
 * Multi-site builds emit one `hydration-<site>` entry per site and no single
 * `hydration` entry. Resolved once at boot, like the single-site URL, with the
 * same no-fallback rule: a site without its entry refuses to boot by name.
 */
export function resolveSiteHydrationClientUrls(options: {
  clientDir: string;
  sites: readonly string[];
}): Record<string, string> {
  const { manifestPath, manifest } = readClientManifest(options.clientDir);
  const urls: Record<string, string> = {};

  for (const site of options.sites) {
    const file = findSiteHydrationEntryFile(
      manifest as Parameters<typeof findSiteHydrationEntryFile>[0],
      site,
    );

    if (!isModuleScriptFile(file)) {
      throw new WebClientManifestEntryMissingError(manifestPath, hydrationSiteEntryName(site));
    }

    urls[site] = assetUrl(manifestPath, file);
  }

  return urls;
}

function assetUrl(manifestPath: string, file: string): string {
  const url = `/${file}`;

  // The prefix is DERIVED from CLIENT_ASSET_URL_PREFIX, never restated: this
  // file must not carry a second copy of the literal the constant owns.
  if (!url.startsWith(`${CLIENT_ASSET_URL_PREFIX}/`)) {
    throw new WebClientAssetPrefixViolationError(manifestPath, file);
  }

  // Past this point the returned URL starts with CLIENT_ASSET_URL_PREFIX by
  // construction — which is exactly what the static-file route mounting
  // `<clientDir>/assets` at that same imported symbol relies on.
  return url;
}

function readClientManifest(clientDir: string): {
  manifestPath: string;
  manifest: ClientManifest;
} {
  const manifestPath = path.join(clientDir, ".vite", "manifest.json");

  let raw: string;

  try {
    raw = readFileSync(manifestPath, "utf-8");
  } catch (error) {
    throw new WebClientManifestMissingError(manifestPath, error);
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new WebClientManifestMalformedError(manifestPath, error);
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new WebClientManifestMalformedError(
      manifestPath,
      new TypeError("The manifest root is not a JSON object."),
    );
  }

  return { manifestPath, manifest: parsed as ClientManifest };
}

/** The emitted hydration entry and its static imports, in preload order. */
export function resolveHydrationClientModulePreloadUrls(
  options: ResolveHydrationClientUrlOptions,
): string[] {
  return entryModulePreloadUrls(
    readCachedClientManifest(options.clientDir),
    HYDRATION_CLIENT_ENTRY_NAME,
  );
}

/** Each site preloads its own entry and the static dependencies of that entry. */
export function resolveSiteHydrationClientModulePreloadUrls(options: {
  clientDir: string;
  sites: readonly string[];
}): Record<string, string[]> {
  const manifest = readCachedClientManifest(options.clientDir);
  return Object.fromEntries(
    options.sites.map((site) => [
      site,
      entryModulePreloadUrls(manifest, hydrationSiteEntryName(site)),
    ]),
  );
}

function entryModulePreloadUrls(manifest: ClientManifest | undefined, name: string): string[] {
  if (manifest === undefined || Array.isArray(manifest)) return [];
  const key = findHydrationEntryKey(manifest, name);
  return key === undefined ? [] : collectModulePreloadUrls(manifest, [key]);
}

/** Walk static imports only. Dynamic imports include pages unrelated to this request. */
function collectModulePreloadUrls(
  manifest: ClientManifest,
  keys: readonly string[],
  preloaded: readonly string[] = [],
  entryUrl?: string,
): string[] {
  const urls = new Set(preloaded);
  const visited = new Set<string>();

  const visit = (key: string) => {
    if (visited.has(key)) return;
    visited.add(key);

    const node = manifest[key];
    if (isModuleScriptFile(node?.file)) {
      const url = `/${node.file}`;
      if (url !== entryUrl && url.startsWith(`${CLIENT_ASSET_URL_PREFIX}/`)) urls.add(url);
    }

    if (Array.isArray(node?.imports)) {
      for (const imported of node.imports) {
        if (typeof imported === "string") visit(imported);
      }
    }
  };

  for (const key of keys) visit(key);
  return [...urls];
}

/**
 * Append the matched route's root, layout, page and setup registration chunks
 * and their static dependencies. A source may be absent from the manifest
 * when its code is inlined or shares an already preloaded chunk.
 */
export function routeModulePreloadUrls(options: {
  clientDir: string;
  sourceFiles: readonly string[];
  entryPreloadUrls: readonly string[] | undefined;
  hydrationClientModuleUrl: string | undefined;
}): readonly string[] | undefined {
  const manifest = readCachedClientManifest(options.clientDir);
  if (manifest === undefined) return options.entryPreloadUrls;

  const keys: string[] = [];
  for (const sourceFile of options.sourceFiles) {
    const key = findManifestKey(manifest, sourceFile);
    if (key !== undefined) keys.push(key);
  }
  const urls = collectModulePreloadUrls(
    manifest,
    keys,
    options.entryPreloadUrls,
    options.hydrationClientModuleUrl,
  );
  return urls.length === 0 ? options.entryPreloadUrls : urls;
}

let siteHydrationUrls: Readonly<Record<string, string>> | undefined;

/** Installed by the production connector at boot from {@link resolveSiteHydrationClientUrls}. */
export function connectSiteHydrationUrls(urls: Readonly<Record<string, string>> | undefined): void {
  siteHydrationUrls = urls;
}

/** The emitted hydration entry for `site` in a production multi-site build, if one was connected. */
export function siteHydrationUrl(site: string): string | undefined {
  return siteHydrationUrls?.[site];
}

let siteHydrationPreloadUrls: Readonly<Record<string, readonly string[]>> | undefined;

/** Installed by the production connector at boot from {@link resolveSiteHydrationClientModulePreloadUrls}. */
export function connectSiteHydrationPreloadUrls(
  urls: Readonly<Record<string, readonly string[]>> | undefined,
): void {
  siteHydrationPreloadUrls = urls;
}

/** The entry preloads of `site` in a production multi-site build, if a list was connected. */
export function siteHydrationPreloads(site: string): readonly string[] | undefined {
  return siteHydrationPreloadUrls?.[site];
}
