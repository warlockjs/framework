import fs from "node:fs";
import path from "node:path";
import type { Router } from "@warlock.js/core";
import { collectPublicFilesSync } from "../build/public-files";
import {
  publicFileCachePolicy,
  readPublicFilesConfig,
  resolvePublicFilesConfig,
  type WebPublicFilesConfig,
} from "./public-files-config";

export class InvalidProductionPublicFileError extends Error {
  public constructor(publicFile: string) {
    super(
      `Cannot register production public file ${JSON.stringify(publicFile)}: ` +
        "the build manifest must contain a non-empty relative POSIX path with no " +
        "traversal segments.",
    );
    this.name = "InvalidProductionPublicFileError";
  }
}

export class MissingProductionPublicFileError extends Error {
  public constructor(publicFile: string, absoluteFile: string) {
    super(
      `Cannot register production public file ${JSON.stringify(publicFile)}: ` +
        "the successful build manifest recorded it, but " +
        `${JSON.stringify(absoluteFile)} is missing or not a file. ` +
        "Run `warlock build` again to replace the incomplete artifact.",
    );
    this.name = "MissingProductionPublicFileError";
  }
}

function assertRelativePublicFile(publicFile: string): string[] {
  const segments = publicFile.split("/");

  if (
    publicFile.length === 0 ||
    publicFile.startsWith("/") ||
    publicFile.includes("\\") ||
    segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")
  ) {
    throw new InvalidProductionPublicFileError(publicFile);
  }

  return segments;
}

/**
 * Report the `public/` files present on disk that the build manifest did not
 * record — i.e. files added after the last `warlock build`. They are not
 * registered (the manifest, not the disk, is what production serves), so
 * they will 404 until the app is rebuilt. A missing
 * `publicRoot` is the ordinary no-public-directory case, not staleness, and
 * {@link collectPublicFilesSync} already reports it as `[]`.
 */
function warnIfPublicBuildIsStale(
  publicRoot: string,
  publicFiles: readonly string[],
  warn: (message: string) => void,
): void {
  let onDisk: string[];

  try {
    onDisk = collectPublicFilesSync(publicRoot);
  } catch {
    return;
  }

  const recorded = new Set(publicFiles);
  const staleFiles = onDisk.filter((file) => !recorded.has(file));

  if (staleFiles.length === 0) return;

  const named = staleFiles.map((file) => `  - ${file}`).join("\n");

  warn(
    "[warlock:web] public/ is stale: the last `warlock build` did not see these files, " +
      "so they will 404 in production until the app is rebuilt:\n" +
      `${named}\n` +
      "Run `warlock build` again to include them.",
  );
}

/**
 * Register the exact app-public files recorded by the successful build.
 *
 * Each file's `Cache-Control` comes from `web.publicFiles`: the first
 * `cache` rule whose glob matches the file's path under `public/`, else
 * `maxAge` (default 300 seconds).
 * `options` replaces the configured value, for callers that already hold it.
 */
export function registerProductionPublicFiles(
  router: Router,
  clientDir: string,
  publicFiles: readonly string[],
  warn: (message: string) => void = console.warn,
  options?: WebPublicFilesConfig,
): void {
  const publicRoot = path.join(clientDir, "public");
  const cacheConfig =
    options === undefined ? readPublicFilesConfig() : resolvePublicFilesConfig(options);

  warnIfPublicBuildIsStale(publicRoot, publicFiles, warn);

  for (const publicFile of publicFiles) {
    const absoluteFile = path.join(publicRoot, ...assertRelativePublicFile(publicFile));

    let stat: fs.Stats;

    try {
      stat = fs.statSync(absoluteFile);
    } catch {
      throw new MissingProductionPublicFileError(publicFile, absoluteFile);
    }

    if (!stat.isFile()) {
      throw new MissingProductionPublicFileError(publicFile, absoluteFile);
    }

    const { maxAge, immutable } = publicFileCachePolicy(cacheConfig, publicFile);

    // `Response.sendFile` accepts `{ cacheTime, immutable }` as well as a bare number of
    // seconds; `Router.file` types its argument as a number only.
    router.file(
      `/${publicFile}`,
      absoluteFile,
      immutable ? ({ cacheTime: maxAge, immutable: true } as unknown as number) : maxAge,
    );
  }
}
