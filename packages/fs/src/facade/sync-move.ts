import { lstatSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { ensureDirectory } from "../dirs";
import type { MoveOptions } from "./options";

/** Same-filesystem rename. Cross-device moves report EXDEV. */
export function moveSync(from: string, to: string, options?: MoveOptions): void {
  if (options?.overwrite === false && lstatSync(to, { throwIfNoEntry: false })) {
    throw new Error(`fs.sync: destination "${to}" already exists`);
  }
  if (options?.ensureDir !== false) ensureDirectory(dirname(to));
  renameSync(from, to);
}
