import { afterEach, describe, expect, it, vi } from "vitest";
import { createLocaleChanger } from "./client/navigation/change-locale-code";
import type { RefreshRuntime, RefreshablePage } from "./client/navigation/refresh";
import {
  DEFAULT_LOCALE_PREFERENCE_MAX_AGE_SECONDS,
  applyLocalePreferenceConfig,
  resolveLocalePreferenceConfig,
} from "./locale-preference-config";
import { stringify } from "devalue";

describe("resolveLocalePreferenceConfig", () => {
  it("defaults to one year when the key is absent", () => {
    expect(DEFAULT_LOCALE_PREFERENCE_MAX_AGE_SECONDS).toBe(31_536_000);
    expect(resolveLocalePreferenceConfig(undefined)).toEqual({ maxAge: 31_536_000 });
    expect(resolveLocalePreferenceConfig({})).toEqual({ maxAge: 31_536_000 });
  });

  it("keeps a configured max age", () => {
    expect(resolveLocalePreferenceConfig({ maxAge: 86_400 })).toEqual({ maxAge: 86_400 });
  });

  it.each([0, -1, 1.5, "1d", Number.NaN])(
    "throws a TypeError naming web.localePreference.maxAge for %s",
    (value) => {
      expect(() => resolveLocalePreferenceConfig({ maxAge: value })).toThrow(TypeError);
      expect(() => resolveLocalePreferenceConfig({ maxAge: value })).toThrow(
        "web.localePreference.maxAge",
      );
    },
  );

  it("rejects a value that is not an object", () => {
    expect(() => resolveLocalePreferenceConfig("1d")).toThrow("web.localePreference");
  });
});

describe("the locale preference cookie", () => {
  const payload = (locale: string) => ({
    appData: {},
    layoutData: {},
    pageData: {},
    shared: {},
    name: "products.list",
    locale,
    translations: {},
  });

  let raw = "";

  function stubBrowser(): void {
    raw = "";
    vi.stubGlobal("window", {
      location: { href: "https://app.test/products", protocol: "https:", assign: vi.fn() },
      history: { replaceState: vi.fn(), pushState: vi.fn() },
    });
    vi.stubGlobal("document", {
      documentElement: { lang: "en", dir: "ltr" },
      get cookie() {
        return raw.split(";")[0] ?? "";
      },
      set cookie(value: string) {
        raw = value;
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        url,
        text: async () => stringify(payload("ar")),
      })),
    );
  }

  async function switchToArabic(): Promise<void> {
    const page: RefreshablePage = {
      payload: payload("en"),
      tree: "tree",
      routeSource: payload("en"),
    };
    let current = page;
    const runtime: RefreshRuntime = {
      readCurrent: () => current,
      writeCurrent: (next) => {
        current = next;
      },
      buildTree: async () => "tree:ar",
      claimTicket: () => ({ isCurrent: () => true, signal: new AbortController().signal }),
    };

    await createLocaleChanger(runtime)("ar");
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    applyLocalePreferenceConfig(undefined);
  });

  it("is written with a one-year Max-Age by default", async () => {
    stubBrowser();
    await switchToArabic();

    expect(raw).toContain("Max-Age=31536000;");
  });

  it("is written with the configured Max-Age", async () => {
    stubBrowser();
    applyLocalePreferenceConfig(resolveLocalePreferenceConfig({ maxAge: 3600 }));
    await switchToArabic();

    expect(raw).toContain("Max-Age=3600;");
  });
});
