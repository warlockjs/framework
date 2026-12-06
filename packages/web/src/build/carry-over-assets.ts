import { copyFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { ChunkIntegrityRecord } from "../vite/chunk-integrity";

/**
 * Copies the previous build's hashed client files that the new build does not
 * have into the new client output, so a server still running the previous
 * build (and browser tabs still open on it) keep finding the files its pages
 * name until the new build is started.
 *
 * Only files the previous integrity record names are carried, and the record
 * written by the new build never lists them, so a file lives for exactly one
 * further build and the directory does not grow. Precompressed `.br` / `.gz`
 * siblings travel with their file. A name the new build already emitted is
 * never overwritten.
 *
 * Returns the carried file names (POSIX, relative to the client directory).
 */
export async function carryOverPreviousAssets(
  previousClientDir: string,
  nextClientDir: string,
  previous: ChunkIntegrityRecord | undefined,
): Promise<string[]> {
  if (previous === undefined || !existsSync(previousClientDir)) return [];

  const carried: string[] = [];

  for (const file of Object.keys(previous.files)) {
    const source = path.join(previousClientDir, ...file.split("/"));
    const target = path.join(nextClientDir, ...file.split("/"));

    // A name outside the client directory never comes from a genuine record.
    if (path.relative(nextClientDir, target).startsWith("..")) continue;
    if (existsSync(target) || !existsSync(source)) continue;

    await mkdir(path.dirname(target), { recursive: true });

    for (const suffix of ["", ".br", ".gz"]) {
      if (existsSync(source + suffix) && !existsSync(target + suffix)) {
        await copyFile(source + suffix, target + suffix);
      }
    }

    carried.push(file);
  }

  return carried;
}
