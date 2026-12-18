import config from "@mongez/config";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_PUBLIC_FILE_CACHE_MAX_AGE_SECONDS,
  publicFileCachePolicy,
  readPublicFilesConfig,
  resetPublicFilesConfigForTests,
  resolvePublicFilesConfig,
} from "./public-files-config";

afterEach(() => {
  config.set("web", {});
  resetPublicFilesConfigForTests();
});

describe("resolvePublicFilesConfig (web.publicFiles)", () => {
  it("defaults to 300 seconds and no rules", () => {
    const resolved = resolvePublicFilesConfig(undefined);

    expect(DEFAULT_PUBLIC_FILE_CACHE_MAX_AGE_SECONDS).toBe(300);
    expect(resolved.maxAge).toBe(300);
    expect(resolved.rules).toEqual([]);
  });

  it("takes an override of maxAge, including 0", () => {
    expect(resolvePublicFilesConfig({ maxAge: 3600 }).maxAge).toBe(3600);
    expect(resolvePublicFilesConfig({ maxAge: 0 }).maxAge).toBe(0);
  });

  it.each([
    [{ maxAge: -1 }, /web\.publicFiles\.maxAge.*Received -1/],
    [{ maxAge: 1.5 }, /web\.publicFiles\.maxAge.*Received 1\.5/],
    [{ maxAge: "1y" }, /web\.publicFiles\.maxAge.*Received "1y"/],
    [{ cache: "images/**" }, /web\.publicFiles\.cache: expected an array/],
    [{ cache: [null] }, /web\.publicFiles\.cache\[0\]: expected an object/],
    [{ cache: [{ maxAge: 10 }] }, /web\.publicFiles\.cache\[0\]\.match/],
    [{ cache: [{ match: "/images/**", maxAge: 10 }] }, /web\.publicFiles\.cache\[0\]\.match/],
    [
      { cache: [{ match: "a/**", maxAge: 1 }, { match: "b/**" }] },
      /web\.publicFiles\.cache\[1\]\.maxAge/,
    ],
    [
      { cache: [{ match: "a/**", maxAge: 1, immutable: "yes" }] },
      /web\.publicFiles\.cache\[0\]\.immutable/,
    ],
    [[], /web\.publicFiles: expected an object/],
  ])("throws a TypeError naming the key for %j", (value, message) => {
    expect(() => resolvePublicFilesConfig(value)).toThrow(TypeError);
    expect(() => resolvePublicFilesConfig(value)).toThrow(message);
  });
});

describe("publicFileCachePolicy", () => {
  const resolved = resolvePublicFilesConfig({
    cache: [
      { match: "fonts/**", maxAge: 31_536_000, immutable: true },
      { match: "**/*.{png,webp}", maxAge: 86_400 },
      { match: "*.ico", maxAge: 600 },
    ],
  });

  it("matches folders, extensions anywhere, braces and root-level wildcards", () => {
    expect(publicFileCachePolicy(resolved, "fonts/a/b.woff2")).toEqual({
      maxAge: 31_536_000,
      immutable: true,
    });
    expect(publicFileCachePolicy(resolved, "images/x/logo.png").maxAge).toBe(86_400);
    expect(publicFileCachePolicy(resolved, "logo.webp").maxAge).toBe(86_400);
    expect(publicFileCachePolicy(resolved, "favicon.ico").maxAge).toBe(600);
  });

  it("does not let * cross a folder and falls back to the default for no match", () => {
    expect(publicFileCachePolicy(resolved, "icons/favicon.ico")).toEqual({
      maxAge: 300,
      immutable: false,
    });
  });
});

describe("readPublicFilesConfig", () => {
  it("reads web.publicFiles once per process", () => {
    config.set("web", { publicFiles: { maxAge: 10 } });
    expect(readPublicFilesConfig().maxAge).toBe(10);

    config.set("web", { publicFiles: { maxAge: 20 } });
    expect(readPublicFilesConfig().maxAge).toBe(10);
  });

  it("throws on first read when the configured value is invalid", () => {
    config.set("web", { publicFiles: { maxAge: -5 } });

    expect(() => readPublicFilesConfig()).toThrow(/web\.publicFiles\.maxAge/);
  });
});
