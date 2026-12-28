import nodePath from "node:path";
import { syncFiles as files } from "./sync-files";
import { SyncDirectory } from "./sync-directory";
import type { HashAlgorithm } from "../hash";
import type {
  CopyOptions,
  FileStats,
  MergeJsonOptions,
  MoveOptions,
  SyncReadJsonOptions,
  ReadOptions,
  WriteJsonOptions,
  WriteOptions,
} from "./options";

function dirPathOf(dir: string | SyncDirectory): string {
  return typeof dir === "string" ? dir : dir.path;
}

/**
 * A lazy, **immutable** handle to a file path. The constructor does zero IO;
 * path helpers (`name`/`extension`/`basename`/`parent`) are pure `node:path`.
 * `copy`/`move`/`copyTo`/`moveTo`/`rename` return a NEW handle to the
 * destination and never mutate `this.path`.
 *
 * @example
 * const pkg = fs.sync.file("package.json");
 * pkg.editJson<Pkg>((p) => ({ ...p, version: "4.7.0" }));
 * pkg.extension; // ".json"
 */
export class SyncFile {
  public constructor(public readonly path: string) {}

  /** Basename including extension (`"user.model.ts"`). */
  public get name(): string {
    return nodePath.basename(this.path);
  }

  /** Basename without extension (`"user.model"`). */
  public get basename(): string {
    return nodePath.basename(this.path, nodePath.extname(this.path));
  }

  /** Extension including the dot (`".ts"`), or `""` when there is none. */
  public get extension(): string {
    return nodePath.extname(this.path);
  }

  /** Handle to the parent directory (pure path — no IO). */
  public parent(): SyncDirectory {
    return new SyncDirectory(nodePath.dirname(this.path));
  }

  public get(): string;
  public get(options: ReadOptions & { encoding: null }): Buffer;
  public get(options: { encoding?: BufferEncoding }): string;
  public get(options: ReadOptions): string | Buffer;
  public get(options?: ReadOptions): string | Buffer {
    return files.get(this.path, (options ?? {}) as ReadOptions);
  }

  public getJson<T = unknown>(options?: SyncReadJsonOptions<T>): T {
    return files.getJson<T>(this.path, options);
  }

  public put(content: string | Buffer, options?: WriteOptions): void {
    return files.put(this.path, content, options);
  }

  public putJson(value: unknown, options?: WriteJsonOptions): void {
    return files.putJson(this.path, value, options);
  }

  public create(content: string | Buffer, options?: WriteOptions): void {
    files.create(this.path, content, options);
  }

  public createJson(value: unknown, options?: WriteJsonOptions): void {
    files.createJson(this.path, value, options);
  }

  public append(content: string | Buffer, options?: WriteOptions): void {
    return files.append(this.path, content, options);
  }

  public prepend(content: string | Buffer, options?: WriteOptions): void {
    return files.prepend(this.path, content, options);
  }

  public appendJsonLine(value: unknown): void {
    return files.appendJsonLine(this.path, value);
  }

  public edit(editor: (content: string) => string): void {
    return files.edit(this.path, editor);
  }

  public editJson<T = unknown>(editor: (value: T) => T, options?: WriteJsonOptions): void {
    return files.editJson<T>(this.path, editor, options);
  }

  public mergeJson<T = Record<string, unknown>>(
    partial: Partial<T>,
    options?: MergeJsonOptions,
  ): void {
    return files.mergeJson<T>(this.path, partial, options);
  }

  public exists(): boolean {
    return files.exists(this.path);
  }

  public isEmpty(): boolean {
    return files.isEmpty(this.path);
  }

  public ensure(): void {
    return files.ensure(this.path);
  }

  public touch(): void {
    return files.touch(this.path);
  }

  public remove(): void {
    return files.remove(this.path);
  }

  public copy(to: string, options?: CopyOptions): SyncFile {
    files.copy(this.path, to, options);
    return new SyncFile(to);
  }

  /** Copy into a directory, keeping this file's name. */
  public copyTo(dir: string | SyncDirectory, options?: CopyOptions): SyncFile {
    const target = nodePath.join(dirPathOf(dir), this.name);
    files.copy(this.path, target, options);
    return new SyncFile(target);
  }

  public move(to: string, options?: MoveOptions): SyncFile {
    files.move(this.path, to, options);
    return new SyncFile(to);
  }

  /** Move into a directory, keeping this file's name. */
  public moveTo(dir: string | SyncDirectory, options?: MoveOptions): SyncFile {
    const target = nodePath.join(dirPathOf(dir), this.name);
    files.move(this.path, target, options);
    return new SyncFile(target);
  }

  /** Rename within the same parent directory. */
  public rename(newName: string, options?: MoveOptions): SyncFile {
    const target = nodePath.join(nodePath.dirname(this.path), newName);
    files.move(this.path, target, options);
    return new SyncFile(target);
  }

  public stats(): FileStats {
    return files.stats(this.path);
  }

  public size(): number {
    return files.size(this.path);
  }

  public lastModified(): Date {
    return files.lastModified(this.path);
  }

  public hash(algorithm?: HashAlgorithm): string {
    return files.hash(this.path, algorithm);
  }

  public readLines(): Iterable<string> {
    return files.readLines(this.path);
  }
}
