import { randomUUID } from "node:crypto";
import { link, open, unlink, writeFile } from "node:fs/promises";
import { closeSync, linkSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ensureDirectoryAsync } from "../dirs";
import { renameSyncWithRetry, renameWithRetry } from "../retry-rename";
import type { WriteOptions } from "./options";

function temporaryPath(path: string): string {
  return join(dirname(path), `.warlock-${randomUUID()}.tmp`);
}

export function rethrowWriteError(path: string, error: unknown, options?: WriteOptions): never {
  if (options?.overwrite === false && (error as NodeJS.ErrnoException)?.code === "EEXIST") {
    throw Object.assign(
      new Error(`fs.files: refusing to overwrite existing path "${path}" (overwrite:false)`, {
        cause: error,
      }),
      { code: "EEXIST", path },
    );
  }
  throw error;
}

/** Exclusive creation uses an exclusive open for plain text. A hard link publishes a complete staged file
 * without ever replacing the winner of a concurrent create. */
export async function writeContent(
  path: string,
  content: string | Buffer,
  options: WriteOptions = {},
): Promise<void> {
  const encoding = options.encoding ?? "utf-8";
  if (options.ensureDir !== false) await ensureDirectoryAsync(dirname(path));
  try {
    if (!options.atomic && typeof content === "string") {
      await writeFile(path, content, { encoding, flag: options.overwrite === false ? "wx" : "w" });
      return;
    }
    const temp = temporaryPath(path);
    const handle = await open(temp, "wx");
    let renamed = false;
    try {
      try {
        await handle.writeFile(content, encoding);
      } finally {
        await handle.close();
      }
      if (options.overwrite === false) {
        await link(temp, path);
      } else {
        await renameWithRetry(temp, path);
        renamed = true;
      }
    } finally {
      if (!renamed) await unlink(temp);
    }
  } catch (error) {
    rethrowWriteError(path, error, options);
  }
}

/** Stage beside the target, then either claim an unused name or replace it. */
export function writeStagedSync(
  path: string,
  content: string | Buffer,
  options?: WriteOptions,
): void {
  const temp = temporaryPath(path);
  const fd = openSync(temp, "wx");
  let renamed = false;
  try {
    try {
      writeFileSync(fd, content, options?.encoding);
    } finally {
      closeSync(fd);
    }
    if (options?.overwrite === false) {
      linkSync(temp, path);
    } else {
      renameSyncWithRetry(temp, path);
      renamed = true;
    }
  } finally {
    if (!renamed) unlinkSync(temp);
  }
}
