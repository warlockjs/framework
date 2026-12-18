import config from "@mongez/config";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_HASHED_ASSET_MAX_AGE_SECONDS,
  DEFAULT_PRECOMPRESS_MIN_BYTES,
  readAssetsConfig,
  resetAssetsConfigForTests,
  resolveAssetsConfig,
} from "./assets-config";
import { productionAssetsDirectoryOptions } from "./web-connector";

afterEach(() => {
  config.set("web", {});
  resetAssetsConfigForTests();
});

describe("web.assets", () => {
  it("defaults to one year and 1024 bytes", () => {
    expect(DEFAULT_HASHED_ASSET_MAX_AGE_SECONDS).toBe(31_536_000);
    expect(DEFAULT_PRECOMPRESS_MIN_BYTES).toBe(1024);
    expect(resolveAssetsConfig(undefined)).toEqual({
      hashedMaxAge: 31_536_000,
      precompressMinBytes: 1024,
    });
  });

  it("takes overrides", () => {
    expect(resolveAssetsConfig({ hashedMaxAge: 3600, precompressMinBytes: 0 })).toEqual({
      hashedMaxAge: 3600,
      precompressMinBytes: 0,
    });
  });

  it.each([
    [{ hashedMaxAge: 0 }, /web\.assets\.hashedMaxAge.*Received 0/],
    [{ hashedMaxAge: "1y" }, /web\.assets\.hashedMaxAge.*Received "1y"/],
    [{ precompressMinBytes: -1 }, /web\.assets\.precompressMinBytes.*Received -1/],
    [{ precompressMinBytes: 10.5 }, /web\.assets\.precompressMinBytes/],
    [true, /web\.assets: expected an object/],
  ])("throws a TypeError naming the key for %j", (value, message) => {
    expect(() => resolveAssetsConfig(value)).toThrow(TypeError);
    expect(() => resolveAssetsConfig(value)).toThrow(message);
  });

  it("reads web.assets once per process", () => {
    config.set("web", { assets: { hashedMaxAge: 100 } });
    expect(readAssetsConfig().hashedMaxAge).toBe(100);

    config.set("web", { assets: { hashedMaxAge: 200 } });
    expect(readAssetsConfig().hashedMaxAge).toBe(100);
  });

  it("hands the directory mount the year in milliseconds by default and the override when set", () => {
    expect(productionAssetsDirectoryOptions("/client").maxAge).toBe(31_536_000_000);

    config.set("web", { assets: { hashedMaxAge: 3600 } });
    resetAssetsConfigForTests();
    expect(productionAssetsDirectoryOptions("/client").maxAge).toBe(3_600_000);

    expect(productionAssetsDirectoryOptions("/client", { hashedMaxAge: 60 }).maxAge).toBe(60_000);
    expect(productionAssetsDirectoryOptions("/client").immutable).toBe(true);
  });
});
