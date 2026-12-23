import { describe, expect, it } from "vitest";
import {
  clientCodeSplitting,
  HYDRATION_CODE_SPLITTING,
  MERGED_CHUNK_MAX_SIZE,
  MERGED_CHUNK_MIN_SIZE,
  VENDOR_REACT_CHUNK_NAME,
} from "./build-client";
import {
  CLIENT_CHUNK_MODES,
  resolveClientChunkMode,
  resolveClientChunks,
} from "./client-chunk-mode";

describe("resolveClientChunkMode", () => {
  it("defaults to split", () => {
    expect(resolveClientChunkMode(undefined)).toBe("split");
  });

  it.each(CLIENT_CHUNK_MODES)("accepts %s", (mode) => {
    expect(resolveClientChunkMode(mode)).toBe(mode);
  });

  it("rejects anything else with the accepted values in the message", () => {
    expect(() => resolveClientChunkMode("tiny")).toThrow(
      /"split", "merged", "single" or \{ mode: "merged"/,
    );
    expect(() => resolveClientChunkMode(true)).toThrow(TypeError);
  });
});

describe("resolveClientChunks", () => {
  it("fills the merged defaults for the string forms", () => {
    expect(resolveClientChunks("merged")).toEqual({
      mode: "merged",
      merged: { minSize: MERGED_CHUNK_MIN_SIZE, maxSize: MERGED_CHUNK_MAX_SIZE, minShareCount: 2 },
    });
  });

  it("accepts the object form and keeps unset fields at their defaults", () => {
    expect(resolveClientChunks({ mode: "merged", maxSize: 100_000, minShareCount: 3 })).toEqual({
      mode: "merged",
      merged: { minSize: MERGED_CHUNK_MIN_SIZE, maxSize: 100_000, minShareCount: 3 },
    });
    expect(resolveClientChunkMode({ mode: "merged" })).toBe("merged");
  });

  it("accepts a pageClass function", () => {
    const pageClass = () => "public";

    expect(resolveClientChunks({ mode: "merged", pageClass }).merged.pageClass).toBe(pageClass);
    expect(resolveClientChunks({ mode: "merged" }).merged).not.toHaveProperty("pageClass");
  });

  it("names pageClass when it is not a function", () => {
    expect(() => resolveClientChunks({ mode: "merged", pageClass: "member" })).toThrow(
      /pageClass must be a function/,
    );
  });

  it.each([
    { mode: "split" },
    { mode: "merged", minSize: 0 },
    { mode: "merged", maxSize: -1 },
    { mode: "merged", minShareCount: 1.5 },
    { mode: "merged", minSize: "20" },
    { mode: "merged", minSize: 500, maxSize: 100 },
    [],
    null,
  ])("rejects %j", (value) => {
    expect(() => resolveClientChunks(value)).toThrow(TypeError);
  });

  it("builds the shared group from the resolved options and passes the defaults to a codeSplitting hook", () => {
    const { merged } = resolveClientChunks({
      mode: "merged",
      minSize: 1,
      maxSize: 2,
      minShareCount: 4,
    });
    const options = clientCodeSplitting("merged", merged);

    if (options === false) throw new Error("merged must keep code splitting on");

    expect(options.groups[1]).toMatchObject({ minSize: 1, maxSize: 2, minShareCount: 4 });
  });
});

describe("clientCodeSplitting", () => {
  it("keeps today's groups for split", () => {
    expect(clientCodeSplitting("split")).toBe(HYDRATION_CODE_SPLITTING);
  });

  it("turns code splitting off for single, which inlines dynamic imports", () => {
    expect(clientCodeSplitting("single")).toBe(false);
  });

  it("keeps the React vendor group and packs shared modules by size for merged", () => {
    const options = clientCodeSplitting("merged");

    if (options === false) throw new Error("merged must keep code splitting on");

    const [vendor, shared] = options.groups as Array<{
      name: string | ((id: string) => string | undefined);
      priority: number;
      minShareCount?: number;
      minSize?: number;
      maxSize?: number;
    }>;

    expect(typeof vendor!.name).toBe("function");
    expect(
      (vendor!.name as (id: string) => string | undefined)("/x/node_modules/react/index.js"),
    ).toBe(VENDOR_REACT_CHUNK_NAME);
    expect((vendor!.name as (id: string) => string | undefined)("/x/src/page.tsx")).toBeUndefined();
    expect(vendor!.priority).toBeGreaterThan(shared!.priority);
    expect(shared).toMatchObject({
      name: "shared",
      minShareCount: 2,
      minSize: MERGED_CHUNK_MIN_SIZE,
      maxSize: MERGED_CHUNK_MAX_SIZE,
    });
  });
});
