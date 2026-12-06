import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { carryOverPreviousAssets } from "./carry-over-assets";

describe("carryOverPreviousAssets", () => {
  let root: string;
  let previousDir: string;
  let nextDir: string;

  async function put(dir: string, file: string, body: string): Promise<void> {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await writeFile(path.join(dir, file), body);
  }

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "warlock-carry-over-"));
    previousDir = path.join(root, "previous");
    nextDir = path.join(root, "next");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("copies recorded files the new build lacks, with compressed siblings, and keeps new files", async () => {
    await put(previousDir, "assets/a-111.js", "old a");
    await put(previousDir, "assets/a-111.js.br", "br");
    await put(previousDir, "assets/b-222.js", "old b");
    await put(previousDir, "assets/unrecorded-333.js", "never recorded");
    await put(nextDir, "assets/b-222.js", "new b");
    await put(nextDir, "assets/c-444.js", "new c");

    const carried = await carryOverPreviousAssets(previousDir, nextDir, {
      version: 1,
      files: { "assets/a-111.js": "x", "assets/b-222.js": "y" },
    });

    expect(carried).toEqual(["assets/a-111.js"]);
    expect(await readFile(path.join(nextDir, "assets/a-111.js"), "utf8")).toBe("old a");
    expect(await readFile(path.join(nextDir, "assets/a-111.js.br"), "utf8")).toBe("br");
    expect(await readFile(path.join(nextDir, "assets/b-222.js"), "utf8")).toBe("new b");
    expect((await readdir(path.join(nextDir, "assets"))).sort()).toEqual([
      "a-111.js",
      "a-111.js.br",
      "b-222.js",
      "c-444.js",
    ]);
  });

  it("does nothing without a previous record or directory", async () => {
    expect(await carryOverPreviousAssets(previousDir, nextDir, undefined)).toEqual([]);
    expect(
      await carryOverPreviousAssets(previousDir, nextDir, {
        version: 1,
        files: { "assets/a.js": "x" },
      }),
    ).toEqual([]);
  });

  it("ignores a recorded name that escapes the client directory", async () => {
    await put(root, "secret.txt", "secret");
    await put(previousDir, "assets/a.js", "a");

    const carried = await carryOverPreviousAssets(previousDir, nextDir, {
      version: 1,
      files: { "../secret.txt": "x" },
    });

    expect(carried).toEqual([]);
  });
});
