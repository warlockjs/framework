import { readdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { fs, SyncDirectory, SyncFile, type WriteOptions } from "../src/index";
import { withTempDir } from "./helpers";

const { files, dirs } = fs.sync;
let root: string;
let cleanup: () => Promise<void>;
const at = (name: string) => path.join(root, name);

beforeEach(async () => {
  ({ dir: root, cleanup } = await withTempDir());
});
afterEach(() => cleanup());

describe("fs.sync", () => {
  it("uses the same file verbs with direct results and synchronous errors", () => {
    expect(new Set(Object.keys(files))).toEqual(new Set(Object.keys(fs.files)));
    expect(new Set(Object.keys(dirs))).toEqual(
      new Set(Object.keys(fs.dirs).filter((key) => key !== "moveNoReplace")),
    );
    const file = at("a/b.txt");
    expectTypeOf(files.create).returns.toEqualTypeOf<void>();
    expectTypeOf(fs.files.create).returns.toEqualTypeOf<Promise<void>>();
    expect(() => files.get(file)).toThrow();
    expect(files.create(file, "hello")).toBeUndefined();
    expectTypeOf(files.get(file)).toEqualTypeOf<string>();
    expectTypeOf(files.get(file, { encoding: null })).toEqualTypeOf<Buffer>();
    expect(files.get(file)).toBe("hello");
    expect(fs.sync.exists(file)).toBe(true);
    expect(files.exists(root)).toBe(false);
    expect(dirs.exists(file)).toBe(false);
    expect(() => files.create(file, "lost", { overwrite: true })).toThrow(/overwrite/);
    expect(files.get(file)).toBe("hello");
    files.put(file, "abc");
    expect(files.stats(file)).toMatchObject({ name: "b.txt", size: 3, type: "file" });
    expect(files.lastModified(file)).toBeInstanceOf(Date);
    files.remove(file);
    files.remove(file);
    expect(files.exists(file)).toBe(false);
  });

  it("supports encoded text, binary and staged writes with explicit parent creation", () => {
    const file = at("dir/data");
    expect(() => files.create(file, "no", { ensureDir: false })).toThrow();
    expect(() => files.put(file, Buffer.from("no"), { ensureDir: false })).toThrow();
    files.put(file, "سلام", { encoding: "utf16le", atomic: true });
    expect(files.get(file, { encoding: "utf16le" })).toBe("سلام");
    files.put(file, Buffer.from([255, 0, 1]));
    files.prepend(file, Buffer.from([2]));
    files.append(file, Buffer.from([3]));
    expect(files.get(file, { encoding: null })).toEqual(Buffer.from([2, 255, 0, 1, 3]));
    expect(() => files.put(at("dir"), "invalid", { atomic: true })).toThrow();
    expect(readdirSync(at("dir"))).toEqual(["data"]);
  });

  it("handles JSON defaults, creation, edits and safe deep merges", () => {
    const file = fs.sync.file(at("a/config.json"));
    expect(file.getJson({ default: 5 })).toBe(5);
    expect(file.exists()).toBe(false);
    file.createJson({ a: { b: 1 } }, { indent: 4 });
    expect(file.get()).toContain('    "a"');
    expect(() => file.createJson(5)).toThrow();
    file.mergeJson(JSON.parse('{"a":{"c":2,"__proto__":1},"constructor":3}'), { deep: true });
    expect(file.getJson()).toEqual({ a: { b: 1, c: 2 } });
    file.editJson<{ a: { b: number } }>((obj) => ({ a: { b: obj.a.b + 1 } }), { atomic: true });
    expect(file.getJson()).toEqual({ a: { b: 2 } });
    expect(() => file.editJson(async () => 10)).toThrow(/synchronous/);
    expect(file.getJson()).toEqual({ a: { b: 2 } });
    // @ts-expect-error Async validators are unavailable on the blocking API.
    expect(() => file.getJson({ schema: {} })).toThrow(/schema/);
    file.put("bad");
    expect(() => file.getJson({ default: 5 })).toThrow(SyntaxError);
    file.remove();
    expect(files.ensureJson(file.path, { a: 1 })).toEqual({ a: 1 });
    expect(files.ensureJson(file.path, { a: 2 })).toEqual({ a: 1 });
    files.mergeJson(file.path, { b: 2 });
    expect(file.getJson()).toEqual({ a: 1, b: 2 });
  });

  it("appends, prepends, edits and iterates lines without promises", () => {
    const file = fs.sync.file(at("log"));
    file.ensure();
    expect(file.isEmpty()).toBe(true);
    expect([...file.readLines()]).toEqual([]);
    file.append("b\r\n\rc\n");
    file.prepend("a");
    file.ensure();
    file.edit((value) => value.toUpperCase());
    files.appendLine(file.path, "D");
    file.appendJsonLine({ x: 1 });
    file.touch();
    expect([...file.readLines()]).toEqual(["AB", "", "C", "D", '{"x":1}']);
    file.remove();
    file.touch();
    expect(file.size()).toBe(0);
    file.remove();
    file.prepend("end");
    expect([...files.readLines(file.path)]).toEqual(["end"]);
  });

  it("returns immutable sync handles across copy, rename, move and navigation", () => {
    const dir = fs.sync.dir(at("src"));
    const file = dir.file("name.log");
    expect(dir.exists()).toBe(false);
    file.create("abc");
    expect(file.basename).toBe("name");
    expect(file.extension).toBe(".log");
    expect(file.parent()).toEqual(dir);
    expect(dir.parent().path).toBe(root);
    const copy = file.copyTo(dir.dir("copy"));
    expect(copy).toBeInstanceOf(SyncFile);
    expect(copy.get()).toBe("abc");
    expect(() => file.copy(copy.path, { errorOnExist: true })).toThrow();
    expect(() => file.move(copy.path, { overwrite: false })).toThrow();
    expect(() => file.move(at("missing/x"), { ensureDir: false })).toThrow();
    const moved = copy.rename("moved").moveTo(dir);
    expect(moved.path).toBe(at("src/moved"));
    expect(copy.exists()).toBe(false);
    expect(moved.get()).toBe("abc");
    expect(moved.stats().lastModified).toEqual(moved.lastModified());
    expect(file.move(at("dest/test")).get()).toBe("abc");
    expect(file.exists()).toBe(false);
    expect(dir.listDirs()[0]).toBeInstanceOf(SyncDirectory);
    expect(dir.listFiles()[0]).toBeInstanceOf(SyncFile);
  });

  it("walks, lists, hashes, copies and empties trees", async () => {
    const tree = fs.sync.dir(at("tree"));
    tree.ensure();
    tree.ensure();
    const file = tree.file("inner", "x");
    file.put("abc");
    tree.file("other").put("defg");
    expect(tree.stats().type).toBe("directory");
    expect(tree.count()).toBe(2);
    expect(tree.size()).toBe(7);
    expect(tree.list()).toHaveLength(2);
    expect(tree.list({ recursive: true })).toHaveLength(3);
    expect(tree.listFiles({ recursive: true })).toHaveLength(2);
    expect(tree.listDirs({ recursive: true })).toHaveLength(1);
    expect([...tree.walk({ recursive: false })]).toHaveLength(2);
    expect([...tree.walk()]).toContainEqual({ name: "x", type: "file", path: file.path });
    expect(fs.sync.hash.file(file.path)).toBe(await fs.hash.file(file.path));
    expect(file.hash()).toBe(fs.sync.hash.string("abc"));
    expect(
      files.checksumMatches(file.path, fs.sync.hash.buffer(Buffer.from("abc")).toUpperCase()),
    ).toBe(true);
    expect(fs.sync.hash.dir(tree.path, "sha512")).toBe(await fs.hash.dir(tree.path, "sha512"));
    const copy = tree.copy(at("copy"));
    expect(() => tree.copy(copy.path, { overwrite: false })).toThrow();
    const moved = copy.move(at("moved"));
    expect(copy.exists()).toBe(false);
    expect(moved.hash()).toBe(tree.hash());
    moved.empty();
    expect(moved.isEmpty()).toBe(true);
    moved.remove();
    expect(moved.exists()).toBe(false);
  });

  it.skipIf(process.platform === "win32")("terminates on a directory symlink loop", () => {
    symlinkSync(root, at("loop"), "dir");
    expect([...dirs.walk(root, { followSymlinks: true })]).toEqual([
      { path: at("loop"), name: "loop", type: "directory" },
    ]);
  });
});

describe("exclusive writes", () => {
  const cases: [string, string | Buffer, WriteOptions][] = [
    ["plain", "first", {}],
    ["atomic", "first", { atomic: true }],
    ["buffer", Buffer.from("first"), {}],
  ];
  it.each(cases)(
    "%s creation has one winner and leaves no temporary files",
    async (_, content, options) => {
      const target = at("winner");
      const results = await Promise.allSettled([
        fs.files.create(target, content, options),
        fs.files.put(target, "second", { ...options, overwrite: false }),
      ]);
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(results.find((result) => result.status === "rejected")).toMatchObject({
        reason: { code: "EEXIST" },
      });
      expect(files.get(target)).toBe(results[0].status === "fulfilled" ? "first" : "second");
      expect(() => files.put(target, content, { ...options, overwrite: false })).toThrow(
        /overwrite/,
      );
      expect(readdirSync(root)).toEqual(["winner"]);
    },
  );

  it.each(cases)(
    "%s async creation cannot overwrite a synchronous winner",
    async (_, content, options) => {
      const target = at("winner");
      const pending = fs.files.create(target, content, options);
      files.create(target, "sync", options);
      await expect(pending).rejects.toMatchObject({ code: "EEXIST" });
      expect(files.get(target)).toBe("sync");
      expect(readdirSync(root)).toEqual(["winner"]);
    },
  );

  it("uses exclusive JSON writes and respects encoding and missing parents", async () => {
    const target = at("config.json");
    await fs.files.createJson(target, { version: 1 }, { atomic: true });
    expect(() => files.createJson(target, { version: 2 })).toThrow(/overwrite/);
    await expect(fs.files.putJson(target, {}, { overwrite: false })).rejects.toMatchObject({
      code: "EEXIST",
    });
    expect(files.getJson(target)).toEqual({ version: 1 });
    await expect(
      fs.files.create(at("missing/x"), "abc", { atomic: true, ensureDir: false }),
    ).rejects.toMatchObject({ code: "ENOENT" });
    await fs.files.create(at("encoded"), "مرحبا", { atomic: true, encoding: "utf16le" });
    expect(files.get(at("encoded"), { encoding: "utf16le" })).toBe("مرحبا");
  });

  it.skipIf(process.platform === "win32")(
    "refuses a dangling symlink without writing through it",
    async () => {
      symlinkSync(at("missing"), at("link"));
      expect(() => files.create(at("link"), "x")).toThrow(/overwrite/);
      await expect(fs.files.create(at("link"), "y", { atomic: true })).rejects.toThrow(/overwrite/);
      expect(fs.sync.exists(at("missing"))).toBe(false);
    },
  );
});
