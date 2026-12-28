import {
  appendFileSync,
  constants,
  copyFileSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { ensureDirectory } from "../dirs";
import { fileExists, pathExists } from "../exists";
import { hashFile, type HashAlgorithm } from "../hash";
import { getFile, getJsonFile } from "../read";
import { unlink } from "../remove";
import { lastModified, stats } from "../stats";
import { rethrowWriteError, writeStagedSync } from "./write-content";
import { mergeValues } from "./merge-values";
import { moveSync } from "./sync-move";
import {
  normalizeStats,
  type CopyOptions,
  type MergeJsonOptions,
  type ReadOptions,
  type SyncReadJsonOptions,
  type WriteOptions,
  type WriteJsonOptions,
} from "./options";

function get(path: string): string;
function get(path: string, options: ReadOptions & { encoding: null }): Buffer;
function get(path: string, options: { encoding?: BufferEncoding }): string;
function get(path: string, options: ReadOptions): string | Buffer;
function get(path: string, options?: ReadOptions): string | Buffer {
  return options?.encoding === null
    ? readFileSync(path)
    : readFileSync(path, options?.encoding ?? "utf-8");
}

function requireSync<T>(value: T): T {
  if (typeof (value as { then?: unknown } | null)?.then === "function") {
    // A rejected editor promise must not become an unhandled rejection.
    void Promise.resolve(value).catch(() => undefined);
    throw new TypeError("fs.sync requires a synchronous value");
  }
  return value;
}

function getJson<T = unknown>(path: string, options?: SyncReadJsonOptions<T>): T {
  if (options?.schema !== undefined)
    throw new TypeError("Use fs.files.getJson for schema validation");
  try {
    return getJsonFile<T>(path);
  } catch (error) {
    if (options && "default" in options && (error as NodeJS.ErrnoException).code === "ENOENT") {
      return requireSync(options.default as T);
    }
    throw error;
  }
}

function put(path: string, content: string | Buffer, options?: WriteOptions): void {
  if (options?.ensureDir !== false) ensureDirectory(dirname(path));
  try {
    if (options?.atomic || Buffer.isBuffer(content)) return writeStagedSync(path, content, options);
    writeFileSync(path, content, {
      encoding: options?.encoding,
      flag: options?.overwrite === false ? "wx" : "w",
    });
  } catch (error) {
    rethrowWriteError(path, error, options);
  }
}

function putJson(path: string, value: unknown, options?: WriteJsonOptions): void {
  put(path, JSON.stringify(requireSync(value), null, options?.indent ?? 2), options);
}

function append(path: string, content: string | Buffer, options?: WriteOptions): void {
  if (options?.ensureDir !== false) ensureDirectory(dirname(path));
  appendFileSync(path, content, options?.encoding);
}

function ensure(path: string): void {
  if (!pathExists(path)) append(path, "");
}

function* readLines(path: string): Generator<string> {
  const text = getFile(path);
  let start = 0;
  for (const match of text.matchAll(/\r\n|[\r\n]/g)) {
    yield text.slice(start, match.index);
    start = match.index! + match[0].length;
  }
  if (start < text.length) yield text.slice(start);
}

export const syncFiles = {
  get,
  getJson,
  put,
  putJson,
  create(path: string, content: string | Buffer, options?: WriteOptions) {
    put(path, content, { ...options, overwrite: false });
  },
  createJson(path: string, value: unknown, options?: WriteJsonOptions) {
    putJson(path, value, { ...options, overwrite: false });
  },
  exists: fileExists,
  remove: unlink,
  copy(from: string, to: string, options?: CopyOptions) {
    ensureDirectory(dirname(to));
    const exclusive = options?.errorOnExist || options?.overwrite === false;
    copyFileSync(from, to, exclusive ? constants.COPYFILE_EXCL : 0);
  },
  move: moveSync,
  stats: (path: string) => normalizeStats(path, stats(path)),
  lastModified,
  hash: hashFile,
  append,
  prepend(path: string, content: string | Buffer, options?: WriteOptions) {
    let existing: Buffer;
    try {
      existing = readFileSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return put(path, content, options);
    }
    const prefix = typeof content === "string" ? Buffer.from(content, options?.encoding) : content;
    put(path, Buffer.concat([prefix, existing]), options);
  },
  appendLine: (path: string, line: string) => append(path, `${line}\n`),
  appendJsonLine: (path: string, value: unknown) =>
    append(path, `${JSON.stringify(requireSync(value))}\n`),
  size: (path: string) => stats(path).size,
  isEmpty: (path: string) => stats(path).size === 0,
  ensure,
  touch(path: string) {
    ensure(path);
    const now = new Date();
    utimesSync(path, now, now);
  },
  edit(path: string, editor: (content: string) => string) {
    put(path, requireSync(editor(getFile(path))));
  },
  editJson<T = unknown>(path: string, editor: (value: T) => T, options?: WriteJsonOptions) {
    putJson(path, editor(getJson<T>(path)), options);
  },
  mergeJson<T = Record<string, unknown>>(
    path: string,
    partial: Partial<T>,
    options?: MergeJsonOptions,
  ) {
    putJson(path, mergeValues(getJson<T>(path), requireSync(partial), options?.deep), options);
  },
  ensureJson<T>(path: string, fallback: T, options?: WriteJsonOptions): T {
    if (pathExists(path)) return getJson<T>(path);
    putJson(path, fallback, options);
    return fallback;
  },
  checksumMatches(path: string, expected: string, algorithm?: HashAlgorithm) {
    return hashFile(path, algorithm) === expected.toLowerCase();
  },
  readLines,
};
