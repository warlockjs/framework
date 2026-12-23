import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileLockTimeoutError, withFileLock } from "./file-lock";

/** The pid of a process that has already exited. */
const deadPid = (): number => spawnSync(process.execPath, ["-e", ""]).pid as number;

describe("withFileLock", () => {
  let root: string;
  let target: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "grimoire-lock-"));
    target = path.join(root, "count.json");
    writeFileSync(target, "0");
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const increment = () =>
    withFileLock(target, async () => {
      const count = Number(await readFile(target, "utf8"));

      await new Promise((resolve) => setTimeout(resolve, 2));
      await writeFile(target, String(count + 1));
    });

  const lockWith = (pid: number, host = hostname()): void =>
    writeFileSync(`${target}.lock`, JSON.stringify({ pid, host, token: "left-behind" }));

  it("lets one writer in at a time and leaves no lock behind", async () => {
    await Promise.all(Array.from({ length: 20 }, increment));

    expect(readFileSync(target, "utf8")).toBe("20");
    expect(readdirSync(root)).toEqual(["count.json"]);
  });

  it("releases the lock when the action throws", async () => {
    await expect(
      withFileLock(target, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    expect(readdirSync(root)).toEqual(["count.json"]);
  });

  it("takes over the lock of a dead process, one waiter at a time", async () => {
    lockWith(deadPid());

    await Promise.all(Array.from({ length: 20 }, increment));

    expect(readFileSync(target, "utf8")).toBe("20");
    expect(readdirSync(root)).toEqual(["count.json"]);
  });

  it("takes over even when a takeover was left half done", async () => {
    lockWith(deadPid());
    writeFileSync(
      `${target}.lock.left-behind.claim0`,
      JSON.stringify({ pid: deadPid(), host: hostname(), token: "crashed" }),
    );

    await increment();

    expect(readdirSync(root)).toEqual(["count.json"]);
  });

  it("takes over a lock older than the stale limit, also an unreadable one", async () => {
    const old = new Date(Date.now() - 120_000);

    for (const write of [
      () => lockWith(process.pid, "another-host"),
      () => writeFileSync(`${target}.lock`, ""),
    ]) {
      write();
      utimesSync(`${target}.lock`, old, old);
      await increment();
    }

    expect(readFileSync(target, "utf8")).toBe("2");
  });

  it("gives up after the wait, naming the lock file, and leaves the other lock alone", async () => {
    lockWith(process.pid);
    let ran = false;

    const attempt = withFileLock(
      target,
      async () => {
        ran = true;
      },
      { waitMs: 50 },
    );

    await expect(attempt).rejects.toThrow(FileLockTimeoutError);
    await expect(attempt).rejects.toThrow(`${target}.lock`);
    expect(ran).toBe(false);
    expect(readFileSync(`${target}.lock`, "utf8")).toContain("left-behind");
  });

  it("does not remove a lock that replaced its own", async () => {
    await withFileLock(target, async () => lockWith(process.pid));

    expect(readFileSync(`${target}.lock`, "utf8")).toContain("left-behind");
  });
});
