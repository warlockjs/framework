import fs from "node:fs";

/**
 * The change signal of one file, or `"missing"` when it is not on disk:
 * modification time, change time, size and inode, read as exact integers
 * (`bigint: true`, so nanosecond times and a 64-bit Windows file id keep every
 * digit).
 *
 * Modification time and size alone miss a rewrite of the same length whose
 * modification time was put back. Putting it back is itself a metadata change,
 * so the change time moves; a file replaced through a rename has a new inode.
 * A `chmod` also changes the stamp, which only costs one re-read.
 */
export function fileStamp(file: string): string {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat === undefined
    ? "missing"
    : `${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}:${stat.ino}`;
}
