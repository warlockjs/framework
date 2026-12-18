import config from "@mongez/config";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_RECENT_TRANSLATION_TABLES,
  readRecentTranslationTables,
  resetTranslationTablesConfigForTests,
  resolveRecentTranslationTables,
} from "./translation-tables-config";

afterEach(() => {
  config.set("web", {});
  resetTranslationTablesConfigForTests();
});

describe("web.translations.recentTables", () => {
  it("defaults to 8", () => {
    expect(DEFAULT_RECENT_TRANSLATION_TABLES).toBe(8);
    expect(resolveRecentTranslationTables(undefined)).toBe(8);
    expect(readRecentTranslationTables()).toBe(8);
  });

  it("takes an override", () => {
    expect(resolveRecentTranslationTables(3)).toBe(3);
  });

  it.each([0, -1, 2.5, "8"])("throws a TypeError naming the key for %j", (value) => {
    expect(() => resolveRecentTranslationTables(value)).toThrow(TypeError);
    expect(() => resolveRecentTranslationTables(value)).toThrow(/web\.translations\.recentTables/);
  });

  it("reads the config key once per process", () => {
    config.set("web", { translations: { recentTables: 2 } });
    expect(readRecentTranslationTables()).toBe(2);

    config.set("web", { translations: { recentTables: 6 } });
    expect(readRecentTranslationTables()).toBe(2);
  });
});
