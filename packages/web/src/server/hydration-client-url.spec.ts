import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HYDRATION_CLIENT_ENTRY_NAME } from "../vite/hydration-entries";
import { CLIENT_ASSET_URL_PREFIX } from "./client-asset-url-prefix";
import {
  resolveHydrationClientModulePreloadUrls,
  resolveHydrationClientUrl,
  resolveSiteHydrationClientModulePreloadUrls,
  resolveSiteHydrationClientUrls,
  WebClientAssetPrefixViolationError,
  WebClientManifestEntryMissingError,
  WebClientManifestMalformedError,
  WebClientManifestMissingError,
} from "./hydration-client-url";

const temporaryDirectories: string[] = [];

function makeClientDir(manifestContents?: string): string {
  const clientDir = fs.mkdtempSync(path.join(os.tmpdir(), "warlock-client-"));
  temporaryDirectories.push(clientDir);

  if (manifestContents !== undefined) {
    fs.mkdirSync(path.join(clientDir, ".vite"), { recursive: true });
    fs.writeFileSync(path.join(clientDir, ".vite", "manifest.json"), manifestContents, "utf-8");
  }

  return clientDir;
}

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    fs.rmSync(temporaryDirectories.pop() as string, { recursive: true, force: true });
  }
});

describe("resolveHydrationClientUrl", () => {
  it("returns '/' + entry.file for the hydration entry the client build wrote", () => {
    const clientDir = makeClientDir(
      JSON.stringify({
        "src/entry/index.ts": {
          name: HYDRATION_CLIENT_ENTRY_NAME,
          file: "assets/hydration-abc123.js",
          isEntry: true,
        },
      }),
    );

    expect(resolveHydrationClientUrl({ clientDir })).toBe("/assets/hydration-abc123.js");
  });

  /**
   * THE REGRESSION THIS FILE FAILED TO CATCH ONCE.
   *
   * The resolver used to index the manifest by `manifest[HYDRATION_CLIENT_ENTRY_NAME]`,
   * and the fixtures above used to be written with the entry name as the KEY —
   * so code and test agreed with each other and disagreed with Vite, which
   * keys by source path and records the name in a `name` field. Every real
   * production boot died with `WebClientManifestEntryMissingError` reporting a
   * drift that had not happened.
   *
   * Two entries alongside the real one, both plausible near-misses: a shared
   * chunk carrying the same `name` but no `isEntry`, and a second entry with a
   * different name. Neither may be selected.
   */
  it("finds the entry by its `name` field in a real Vite manifest, never by key", () => {
    const clientDir = makeClientDir(
      JSON.stringify({
        "_hydration-shared.js": {
          name: HYDRATION_CLIENT_ENTRY_NAME,
          file: "assets/hydration-shared-000.js",
        },
        "src/pages/home.page.tsx": {
          name: "home.page",
          file: "assets/home.page-zzz999.js",
          isEntry: true,
        },
        "src/entry/index.ts": {
          name: HYDRATION_CLIENT_ENTRY_NAME,
          file: "assets/hydration-real42.js",
          isEntry: true,
        },
      }),
    );

    expect(resolveHydrationClientUrl({ clientDir })).toBe("/assets/hydration-real42.js");
  });

  it("raises WebClientManifestMissingError naming the exact path when the file is absent", () => {
    const clientDir = makeClientDir();

    try {
      resolveHydrationClientUrl({ clientDir });
      expect.unreachable("expected a missing-manifest failure");
    } catch (error) {
      expect(error).toBeInstanceOf(WebClientManifestMissingError);
      expect((error as Error).message).toContain(path.join(clientDir, ".vite", "manifest.json"));
    }
  });

  it("raises WebClientManifestMalformedError on unparsable JSON, wrapping the cause", () => {
    const clientDir = makeClientDir("{ not json");

    try {
      resolveHydrationClientUrl({ clientDir });
      expect.unreachable("expected a malformed-manifest failure");
    } catch (error) {
      expect(error).toBeInstanceOf(WebClientManifestMalformedError);
      expect((error as Error).cause).toBeInstanceOf(SyntaxError);
    }
  });

  it("raises WebClientManifestMalformedError when the manifest root is not an object", () => {
    const clientDir = makeClientDir("[]");

    expect(() => resolveHydrationClientUrl({ clientDir })).toThrowError(
      WebClientManifestMalformedError,
    );
  });

  it("raises WebClientManifestEntryMissingError naming key and path on entry drift", () => {
    const clientDir = makeClientDir(JSON.stringify({ "some-other-entry": { file: "a.js" } }));

    try {
      resolveHydrationClientUrl({ clientDir });
      expect.unreachable("expected an entry-missing failure");
    } catch (error) {
      expect(error).toBeInstanceOf(WebClientManifestEntryMissingError);
      expect((error as Error).message).toContain(HYDRATION_CLIENT_ENTRY_NAME);
      expect((error as Error).message).toContain(path.join(clientDir, ".vite", "manifest.json"));
    }
  });

  it("never falls back when the entry exists without a file string", () => {
    const clientDir = makeClientDir(JSON.stringify({ [HYDRATION_CLIENT_ENTRY_NAME]: {} }));

    expect(() => resolveHydrationClientUrl({ clientDir })).toThrowError(
      WebClientManifestEntryMissingError,
    );
  });

  it("raises WebClientAssetPrefixViolationError when the entry file sits outside the assets dir", () => {
    const clientDir = makeClientDir(
      JSON.stringify({
        "src/entry/index.ts": {
          name: HYDRATION_CLIENT_ENTRY_NAME,
          file: "entry-abc.js",
          isEntry: true,
        },
      }),
    );

    let resolved: string | undefined;
    let thrown: unknown;

    try {
      resolved = resolveHydrationClientUrl({ clientDir });
    } catch (error) {
      thrown = error;
    }

    expect(resolved, "a non-assets entry must not resolve to a URL").toBeUndefined();
    expect(thrown).toBeInstanceOf(WebClientAssetPrefixViolationError);
    expect((thrown as Error).message).toContain("entry-abc.js");
  });

  it("returns a URL under the one shared client-asset prefix, by construction", () => {
    const clientDir = makeClientDir(
      JSON.stringify({
        "src/entry/index.ts": {
          name: HYDRATION_CLIENT_ENTRY_NAME,
          file: "assets/hydration-abc123.js",
          isEntry: true,
        },
      }),
    );

    expect(resolveHydrationClientUrl({ clientDir }).startsWith(CLIENT_ASSET_URL_PREFIX)).toBe(true);
  });
});

describe("resolveHydrationClientModulePreloadUrls", () => {
  it("returns the entry and its static dependency as modulepreload URLs", () => {
    const clientDir = makeClientDir(
      JSON.stringify({
        "src/entry/index.ts": {
          name: HYDRATION_CLIENT_ENTRY_NAME,
          file: "assets/hydration-abc123.js",
          isEntry: true,
          imports: ["_vendor-react-shared.js"],
        },
        "_vendor-react-shared.js": {
          file: "assets/vendor-react-def456.js",
        },
      }),
    );

    expect(resolveHydrationClientModulePreloadUrls({ clientDir })).toEqual([
      "/assets/hydration-abc123.js",
      "/assets/vendor-react-def456.js",
    ]);
  });

  it("preloads script files from a static manifest graph that also contains assets", () => {
    const clientDir = makeClientDir(
      JSON.stringify({
        "src/entry/index.ts": {
          name: HYDRATION_CLIENT_ENTRY_NAME,
          file: "assets/hydration.js",
          isEntry: true,
          imports: ["src/web/root.tsx", "_graphic.svg", "_runtime.mjs"],
        },
        "src/web/root.tsx": { file: "assets/root.css", isEntry: true },
        "_graphic.svg": { file: "assets/graphic.svg" },
        "_runtime.mjs": { file: "assets/runtime.mjs" },
      }),
    );

    expect(resolveHydrationClientModulePreloadUrls({ clientDir })).toEqual([
      "/assets/hydration.js",
      "/assets/runtime.mjs",
    ]);
  });

  it("walks static imports transitively, in encounter order, deduped", () => {
    const clientDir = makeClientDir(
      JSON.stringify({
        "src/entry/index.ts": {
          name: HYDRATION_CLIENT_ENTRY_NAME,
          file: "assets/hydration-abc123.js",
          isEntry: true,
          imports: ["_vendor-react-shared.js", "_warlock-runtime-shared.js"],
        },
        "_vendor-react-shared.js": {
          file: "assets/vendor-react-def456.js",
          imports: ["_scheduler-shared.js"],
        },
        "_scheduler-shared.js": {
          file: "assets/scheduler-ghi789.js",
        },
        "_warlock-runtime-shared.js": {
          file: "assets/vendor-react-def456.js",
        },
      }),
    );

    expect(resolveHydrationClientModulePreloadUrls({ clientDir })).toEqual([
      "/assets/hydration-abc123.js",
      "/assets/vendor-react-def456.js",
      "/assets/scheduler-ghi789.js",
    ]);
  });

  it("never walks dynamicImports — a page chunk must not be preloaded eagerly", () => {
    const clientDir = makeClientDir(
      JSON.stringify({
        "src/entry/index.ts": {
          name: HYDRATION_CLIENT_ENTRY_NAME,
          file: "assets/hydration-abc123.js",
          isEntry: true,
          dynamicImports: ["src/pages/home.page.tsx"],
        },
        "src/pages/home.page.tsx": {
          file: "assets/home.page-zzz999.js",
          isEntry: true,
        },
      }),
    );

    expect(resolveHydrationClientModulePreloadUrls({ clientDir })).toEqual([
      "/assets/hydration-abc123.js",
    ]);
  });

  it("drops an imported chunk file outside the served client-asset prefix", () => {
    const clientDir = makeClientDir(
      JSON.stringify({
        "src/entry/index.ts": {
          name: HYDRATION_CLIENT_ENTRY_NAME,
          file: "assets/hydration-abc123.js",
          isEntry: true,
          imports: ["_outside.js"],
        },
        "_outside.js": {
          file: "vendor-react-def456.js",
        },
      }),
    );

    expect(resolveHydrationClientModulePreloadUrls({ clientDir })).toEqual([
      "/assets/hydration-abc123.js",
    ]);
  });

  it("preloads the entry alone when it has no imports", () => {
    const clientDir = makeClientDir(
      JSON.stringify({
        "src/entry/index.ts": {
          name: HYDRATION_CLIENT_ENTRY_NAME,
          file: "assets/hydration-abc123.js",
          isEntry: true,
        },
      }),
    );

    expect(resolveHydrationClientModulePreloadUrls({ clientDir })).toEqual([
      "/assets/hydration-abc123.js",
    ]);
  });

  it("returns an empty array, never throws, when the manifest is missing", () => {
    const clientDir = makeClientDir();

    expect(resolveHydrationClientModulePreloadUrls({ clientDir })).toEqual([]);
  });

  it("returns an empty array, never throws, on malformed JSON", () => {
    const clientDir = makeClientDir("{ not json");

    expect(resolveHydrationClientModulePreloadUrls({ clientDir })).toEqual([]);
  });

  it("returns an empty array, never throws, when the hydration entry itself is missing", () => {
    const clientDir = makeClientDir(JSON.stringify({ "some-other-entry": { file: "a.js" } }));

    expect(resolveHydrationClientModulePreloadUrls({ clientDir })).toEqual([]);
  });
});

describe("resolveSiteHydrationClientUrls", () => {
  const multiSiteManifest = JSON.stringify({
    "esm/entry/index.mjs?warlock-site=landing": {
      name: "hydration-landing",
      isEntry: true,
      file: `${CLIENT_ASSET_URL_PREFIX.slice(1)}/hydration-landing-abc.js`,
    },
    "esm/entry/index.mjs?warlock-site=tenant": {
      name: "hydration-tenant",
      isEntry: true,
      file: `${CLIENT_ASSET_URL_PREFIX.slice(1)}/hydration-tenant-def.js`,
    },
  });

  it("maps each site to its own emitted hydration entry (no single `hydration` entry exists)", () => {
    const clientDir = makeClientDir(multiSiteManifest);

    expect(resolveSiteHydrationClientUrls({ clientDir, sites: ["landing", "tenant"] })).toEqual({
      landing: `${CLIENT_ASSET_URL_PREFIX}/hydration-landing-abc.js`,
      tenant: `${CLIENT_ASSET_URL_PREFIX}/hydration-tenant-def.js`,
    });
  });

  it("refuses by name a site the client build has no entry for", () => {
    const clientDir = makeClientDir(multiSiteManifest);

    expect(() =>
      resolveSiteHydrationClientUrls({ clientDir, sites: ["landing", "platform"] }),
    ).toThrow(WebClientManifestEntryMissingError);
    expect(() => resolveSiteHydrationClientUrls({ clientDir, sites: ["platform"] })).toThrow(
      /hydration-platform/,
    );
  });
});

describe("resolveSiteHydrationClientModulePreloadUrls", () => {
  const twoSiteManifest = JSON.stringify({
    "entry.ts?warlock-site=a": {
      file: "assets/hydration-a-1.js",
      name: "hydration-a",
      isEntry: true,
      imports: ["_shared.js", "_only-a.js"],
    },
    "entry.ts?warlock-site=b": {
      file: "assets/hydration-b-1.js",
      name: "hydration-b",
      isEntry: true,
      imports: ["_shared.js"],
    },
    "_shared.js": { file: "assets/shared-1.js" },
    "_only-a.js": { file: "assets/only-a-1.js" },
  });

  it("gives each site its own entry and imports, with the shared chunk in both", () => {
    const clientDir = makeClientDir(twoSiteManifest);

    expect(resolveSiteHydrationClientModulePreloadUrls({ clientDir, sites: ["a", "b"] })).toEqual({
      a: ["/assets/hydration-a-1.js", "/assets/shared-1.js", "/assets/only-a-1.js"],
      b: ["/assets/hydration-b-1.js", "/assets/shared-1.js"],
    });
  });

  it("gives a site with no entry, or a missing manifest, an empty list without throwing", () => {
    expect(
      resolveSiteHydrationClientModulePreloadUrls({
        clientDir: makeClientDir(twoSiteManifest),
        sites: ["c"],
      }),
    ).toEqual({ c: [] });

    expect(
      resolveSiteHydrationClientModulePreloadUrls({ clientDir: makeClientDir(), sites: ["a"] }),
    ).toEqual({ a: [] });
  });

  it("uses the same preload order for single-site builds", () => {
    const clientDir = makeClientDir(
      JSON.stringify({
        "entry.ts": {
          file: "assets/hydration-1.js",
          name: HYDRATION_CLIENT_ENTRY_NAME,
          isEntry: true,
          imports: ["_v.js"],
        },
        "_v.js": { file: "assets/vendor-1.js" },
      }),
    );

    expect(resolveHydrationClientModulePreloadUrls({ clientDir })).toEqual([
      "/assets/hydration-1.js",
      "/assets/vendor-1.js",
    ]);
  });
});
