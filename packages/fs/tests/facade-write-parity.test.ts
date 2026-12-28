import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fs, pathExistsAsync } from "../src/index";
import { withTempDir } from "./helpers";

vi.mock("../src/exists", { spy: true });

let root: string;
let cleanup: () => Promise<void>;
beforeEach(async () => {
  ({ dir: root, cleanup } = await withTempDir());
});
afterEach(() => {
  vi.clearAllMocks();
  return cleanup();
});

describe("file write options", () => {
  it.each(["ensure", "touch"] as const)(
    "%s never truncates a concurrent creation",
    async (operation) => {
      const file = path.join(root, "race");
      vi.mocked(pathExistsAsync).mockImplementationOnce(async (target) => {
        // The path was missing at the check and another writer claims it before the write.
        fs.sync.files.create(target, "keep");
        return false;
      });
      await fs.files[operation](file);
      expect(fs.sync.files.get(file)).toBe("keep");
    },
  );

  it("preserves arbitrary bytes when prepending binary and encoded content", async () => {
    const file = path.join(root, "binary");
    await fs.files.put(file, Buffer.from([255, 0, 254]));
    await fs.files.prepend(file, Buffer.from([128]));
    await fs.files.prepend(file, "A", { encoding: "utf16le" });
    expect(fs.sync.files.get(file, { encoding: null })).toEqual(
      Buffer.from([65, 0, 128, 255, 0, 254]),
    );
  });

  it("honors encoding and parent creation options on atomic replacements", async () => {
    const file = path.join(root, "nested/file");
    await expect(
      fs.files.put(file, "no", { atomic: true, ensureDir: false }),
    ).rejects.toMatchObject({ code: "ENOENT" });
    await expect(fs.files.put(file, Buffer.from("no"), { ensureDir: false })).rejects.toMatchObject(
      { code: "ENOENT" },
    );
    expect(fs.sync.dirs.isEmpty(root)).toBe(true);
    await fs.files.put(file, "old");
    await fs.files.put(file, "مرحبا", { atomic: true, encoding: "utf16le", ensureDir: false });
    expect(fs.sync.files.get(file, { encoding: "utf16le" })).toBe("مرحبا");
    await expect(fs.files.put(path.dirname(file), "invalid", { atomic: true })).rejects.toThrow();
    expect(fs.sync.dirs.list(root)).toEqual([path.dirname(file)]);
  });
});
