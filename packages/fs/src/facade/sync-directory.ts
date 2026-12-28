import nodePath from "node:path";
import { syncDirs as dirs } from "./sync-dirs";
import { SyncFile } from "./sync-file";
import type { HashAlgorithm } from "../hash";
import type {
  CopyOptions,
  FileStats,
  ListOptions,
  MoveOptions,
  WalkEntry,
  WalkOptions,
} from "./options";

/**
 * A lazy, **immutable** handle to a directory path. The constructor does zero
 * IO; path helpers (`name`/`parent`/`file`/`dir`) are pure `node:path`.
 * `copy`/`move` return a NEW handle to the destination. `listFiles`/`listDirs`
 * return `SyncFile`/`SyncDirectory` handles (not bare strings).
 *
 * @example
 * const src = fs.sync.dir("src");
 * for (const f of src.listFiles({ recursive: true })) {
 *   if (f.extension === ".ts") { ... }
 * }
 */
export class SyncDirectory {
  public constructor(public readonly path: string) {}

  /** Basename of this directory (`"users"`). */
  public get name(): string {
    return nodePath.basename(this.path);
  }

  /** Handle to the parent directory (pure path — no IO). */
  public parent(): SyncDirectory {
    return new SyncDirectory(nodePath.dirname(this.path));
  }

  /** Handle to a child file (pure path — no IO). */
  public file(...segments: string[]): SyncFile {
    return new SyncFile(nodePath.join(this.path, ...segments));
  }

  /** Handle to a child directory (pure path — no IO). */
  public dir(...segments: string[]): SyncDirectory {
    return new SyncDirectory(nodePath.join(this.path, ...segments));
  }

  public ensure(): void {
    return dirs.ensure(this.path);
  }

  public remove(): void {
    return dirs.remove(this.path);
  }

  public empty(): void {
    return dirs.empty(this.path);
  }

  public exists(): boolean {
    return dirs.exists(this.path);
  }

  public isEmpty(): boolean {
    return dirs.isEmpty(this.path);
  }

  public count(): number {
    return dirs.count(this.path);
  }

  public copy(to: string, options?: CopyOptions): SyncDirectory {
    dirs.copy(this.path, to, options);
    return new SyncDirectory(to);
  }

  public move(to: string, options?: MoveOptions): SyncDirectory {
    dirs.move(this.path, to, options);
    return new SyncDirectory(to);
  }

  public stats(): FileStats {
    return dirs.stats(this.path);
  }

  public size(): number {
    return dirs.size(this.path);
  }

  public list(options?: ListOptions): string[] {
    return dirs.list(this.path, options);
  }

  public listFiles(options?: ListOptions): SyncFile[] {
    return dirs.listFiles(this.path, options).map((path) => new SyncFile(path));
  }

  public listDirs(options?: ListOptions): SyncDirectory[] {
    return dirs.listDirs(this.path, options).map((path) => new SyncDirectory(path));
  }

  public walk(options?: WalkOptions): Iterable<WalkEntry> {
    return dirs.walk(this.path, options);
  }

  public hash(algorithm?: HashAlgorithm): string {
    return dirs.hash(this.path, algorithm);
  }
}
