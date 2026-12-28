import { createHash } from "node:crypto";
import { cpSync, lstatSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { ensureDirectory } from "../dirs";
import { directoryExists } from "../exists";
import { hashFile, type HashAlgorithm } from "../hash";
import { list, listDirectories, listFiles } from "../list";
import { removeDirectory } from "../remove";
import { moveSync } from "./sync-move";
import {
  normalizeStats,
  type CopyOptions,
  type ListOptions,
  type WalkEntry,
  type WalkOptions,
} from "./options";

function* walk(root: string, options?: WalkOptions): Generator<WalkEntry> {
  const stack = [root];
  const visited = new Set<string>();
  while (stack.length) {
    const dir = stack.pop()!;
    if (options?.followSymlinks) {
      const { dev, ino } = statSync(dir, { bigint: true });
      const identity = `${dev}:${ino}`;
      if (visited.has(identity)) continue;
      visited.add(identity);
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const isDirectory =
        entry.isSymbolicLink() && options?.followSymlinks
          ? statSync(path).isDirectory()
          : entry.isDirectory();
      yield { path, name: entry.name, type: isDirectory ? "directory" : "file" };
      if (isDirectory && options?.recursive !== false) stack.push(path);
    }
  }
}

function collect(root: string, type?: WalkEntry["type"]): string[] {
  const paths: string[] = [];
  for (const entry of walk(root)) {
    if (!type || type === entry.type) paths.push(entry.path);
  }
  return paths;
}

function hash(path: string, algorithm?: HashAlgorithm): string {
  const digest = createHash(algorithm ?? "sha256");
  const files = collect(path, "file");
  files.sort();
  for (const file of files) {
    const name = relative(path, file).split(sep).join("/");
    digest.update(`${name}\0${hashFile(file, algorithm)}\n`);
  }
  return digest.digest("hex");
}

export const syncDirs = {
  ensure: ensureDirectory,
  remove: removeDirectory,
  empty(path: string) {
    ensureDirectory(path);
    for (const child of list(path)) removeDirectory(child);
  },
  exists: directoryExists,
  copy(from: string, to: string, options?: CopyOptions) {
    const exclusive = options?.errorOnExist || options?.overwrite === false;
    if (exclusive && lstatSync(to, { throwIfNoEntry: false })) {
      throw new Error(`fs.sync.dirs.copy: destination "${to}" already exists`);
    }
    cpSync(from, to, {
      recursive: true,
      force: !exclusive,
      errorOnExist: !!exclusive,
      dereference: options?.dereference ?? false,
    });
  },
  move: moveSync,
  stats: (path: string) => normalizeStats(path, statSync(path)),
  size(path: string) {
    let total = 0;
    for (const entry of walk(path)) {
      if (entry.type === "file") total += statSync(entry.path).size;
    }
    return total;
  },
  count: (path: string) => readdirSync(path).length,
  isEmpty: (path: string) => readdirSync(path).length === 0,
  list: (path: string, options?: ListOptions) => (options?.recursive ? collect(path) : list(path)),
  listFiles: (path: string, options?: ListOptions) =>
    options?.recursive ? collect(path, "file") : listFiles(path),
  listDirs: (path: string, options?: ListOptions) =>
    options?.recursive ? collect(path, "directory") : listDirectories(path),
  walk,
  hash,
};
