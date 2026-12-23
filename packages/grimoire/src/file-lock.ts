/**
 * A lock between processes around a read-merge-write of one file, for writers
 * that can finish at the same moment (several test runs, several browser runs).
 *
 * The lock is `<target>.lock`, created exclusively, holding the owner's pid,
 * host and a token. It is taken over when the owner's process is gone (same
 * host) or the file is older than the stale limit. A lock is only ever removed
 * by whoever holds the claim file of its token
 * (`<target>.lock.<token>.claim<n>`), so two waiters can never both remove it,
 * and nobody removes a lock that replaced the one they looked at.
 *
 * Node builtins only.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";

/** How long a writer waits for the lock before it gives up, in milliseconds. */
const DEFAULT_LOCK_WAIT_MS = 60_000;

/** A lock older than this is abandoned, whatever its owner looks like, in milliseconds. */
const DEFAULT_LOCK_STALE_MS = 30_000;

// fixed: polling schedule of the lock; the delay doubles from the first value up to the second.
const FIRST_POLL_MS = 5;
// fixed: longest single wait between two attempts.
const LONGEST_POLL_MS = 100;
// fixed: attempts of an operation Windows refuses while another process has the file open (about 4 s).
const BUSY_ATTEMPTS = 30;
// fixed: longest single wait between two such attempts.
const LONGEST_BUSY_WAIT_MS = 150;

/** Options of `withFileLock()`. */
export type FileLockOptions = {
  /** Longest wait for the lock, in milliseconds. Default 60000. */
  waitMs?: number;
  /** Age after which a lock is taken over, in milliseconds. Default 30000. */
  staleMs?: number;
};

/** The lock stayed held for the whole wait. */
export class FileLockTimeoutError extends Error {
  public constructor(
    public readonly lockFile: string,
    waitMs: number,
  ) {
    super(
      `the lock file ${lockFile} was still held after ${Math.round(waitMs / 1000)}s. Delete it if no other run is active.`,
    );
    this.name = "FileLockTimeoutError";
  }
}

type LockRecord = { pid: number; host: string; token: string };

/** What a lock or claim file says now. */
type Held = { token: string; record: LockRecord | null; ageMs: number };

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException)?.code;

/** Windows reports a file another process holds (or is deleting) as one of these. */
const isBusy = (error: unknown): boolean =>
  process.platform === "win32" && ["EPERM", "EBUSY", "EACCES"].includes(codeOf(error) ?? "");

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Run `work`, again while Windows reports the file as busy (a rename over a file being read). */
export async function retryBusy<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (!isBusy(error) || attempt >= BUSY_ATTEMPTS) throw error;

      await sleep(Math.min(10 * 2 ** (attempt - 1), LONGEST_BUSY_WAIT_MS));
    }
  }
}

async function remove(file: string): Promise<void> {
  try {
    await retryBusy(() => unlink(file));
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw error;
  }
}

/** Create `file` with `record`; `false` when it already exists. */
async function createExclusive(file: string, record: LockRecord): Promise<boolean> {
  try {
    await writeFile(file, JSON.stringify(record), { flag: "wx" });

    return true;
  } catch (error) {
    if (codeOf(error) === "EEXIST" || isBusy(error)) return false;

    throw error;
  }
}

/** `null` when the file is gone (or cannot be looked at just now). */
async function inspect(file: string): Promise<Held | null> {
  try {
    const { mtimeMs } = await stat(file);
    const text = await readFile(file, "utf8");
    let record: LockRecord | null = null;

    try {
      const value = JSON.parse(text) as Partial<LockRecord> | null;

      if (
        value !== null &&
        Number.isSafeInteger(value.pid) &&
        (value.pid as number) > 0 &&
        typeof value.host === "string" &&
        typeof value.token === "string" &&
        /^[\w-]+$/.test(value.token)
      ) {
        record = value as LockRecord;
      }
    } catch {
      // Still being written, or damaged: only its age can retire it.
    }

    return { token: record?.token ?? "unreadable", record, ageMs: Date.now() - mtimeMs };
  } catch (error) {
    if (codeOf(error) === "ENOENT" || isBusy(error)) return null;

    throw error;
  }
}

function isStale(held: Held, staleMs: number): boolean {
  if (held.record !== null && held.record.host === hostname()) {
    try {
      // Signal 0 only asks whether the process exists.
      process.kill(held.record.pid, 0);
    } catch (error) {
      if (codeOf(error) === "ESRCH") return true;
    }
  }

  return held.ageMs > staleMs;
}

/**
 * Remove the lock holding `token`, unless someone else is already doing it.
 * A claim left by a crashed process is passed over by taking the next number.
 */
async function removeLock(
  lockFile: string,
  token: string,
  own: LockRecord,
  staleMs: number,
  stillRemovable: (held: Held) => boolean,
): Promise<void> {
  const claimFile = (index: number) => `${lockFile}.${token}.claim${index}`;
  let index = 0;

  while (!(await createExclusive(claimFile(index), own))) {
    const claim = await inspect(claimFile(index));

    if (claim === null || !isStale(claim, staleMs)) return;

    index++;
  }

  try {
    const held = await inspect(lockFile);

    if (held !== null && held.token === token && stillRemovable(held)) await remove(lockFile);
  } finally {
    for (let at = 0; at <= index; at++) await remove(claimFile(at));
  }
}

/**
 * Run `action` while holding the lock of `target`, then release it (also when
 * `action` throws). The folder of `target` is created when missing.
 *
 * @throws {FileLockTimeoutError} when the lock stays held for `waitMs`; `action` did not run.
 */
export async function withFileLock<T>(
  target: string,
  action: () => Promise<T>,
  options: FileLockOptions = {},
): Promise<T> {
  const waitMs = options.waitMs ?? DEFAULT_LOCK_WAIT_MS;
  const staleMs = options.staleMs ?? DEFAULT_LOCK_STALE_MS;
  const lockFile = `${target}.lock`;
  const own: LockRecord = { pid: process.pid, host: hostname(), token: randomUUID() };
  const deadline = Date.now() + waitMs;
  let poll = FIRST_POLL_MS;

  await mkdir(path.dirname(lockFile), { recursive: true });

  while (!(await createExclusive(lockFile, own))) {
    const held = await inspect(lockFile);

    if (held !== null && isStale(held, staleMs)) {
      await removeLock(lockFile, held.token, own, staleMs, (now) => isStale(now, staleMs));
    }

    if (Date.now() >= deadline) throw new FileLockTimeoutError(lockFile, waitMs);

    // Jitter, so waiters that arrived together do not keep colliding.
    await sleep(poll * (0.5 + Math.random() / 2));
    poll = Math.min(poll * 2, LONGEST_POLL_MS);
  }

  try {
    return await action();
  } finally {
    // A failed release is left to the takeover; it must not hide what `action` did.
    await removeLock(lockFile, own.token, own, staleMs, () => true).catch(() => {});
  }
}
