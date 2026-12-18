import { describe, expect, it } from "vitest";
import config from "@mongez/config";
import { getTranslationsList } from "@mongez/localization";
import { LocaleDictionaryError, parseLocaleDictionary } from "./parse-locale-dictionary";
import { registerLocaleDictionary } from "./register-locale-dictionary";

const sourceFile = "app/locales.json";
const localeCodes = ["en", "ar"] as const;
const parse = (source: string, defaultNamespace = "products") =>
  parseLocaleDictionary({ sourceFile, source, defaultNamespace, localeCodes });

describe("parseLocaleDictionary", () => {
  it("uses its supplied namespace, flattens nested entries, and lets $group override it", () => {
    expect(
      parse('{"title":{"en":"Products","ar":"المنتجات"},"card":{"add":{"en":"Add","ar":"أضف"}}}'),
    ).toEqual({
      sourceFile,
      group: "products",
      entries: {
        "products.title": { en: "Products", ar: "المنتجات" },
        "products.card.add": { en: "Add", ar: "أضف" },
      },
    });
    expect(
      parse('{"$group":"account.settings","email":{"en":"Email","ar":"البريد"}}'),
    ).toMatchObject({ group: "account.settings" });
    expect(parse("{}", "")).toMatchObject({ group: "", entries: {} });
  });

  it("allows source-only locale dictionaries while validating generic locale shapes", () => {
    expect(
      parseLocaleDictionary({
        sourceFile,
        source: '{"title":{"en":"Title","pt-BR":"Título"}}',
        defaultNamespace: "products",
      }),
    ).toMatchObject({ entries: { "products.title": { en: "Title", "pt-BR": "Título" } } });
    expect(() =>
      parseLocaleDictionary({
        sourceFile,
        source: '{"title":{"en_US":"Title"}}',
        defaultNamespace: "products",
      }),
    ).toThrow(/invalid locale code/);
  });

  it.each([
    ["empty group", '{"$group":"","title":{"en":"Title","ar":"العنوان"}}', /cannot be empty/],
    [
      "empty group segment",
      '{"$group":"products..card","title":{"en":"Title","ar":"العنوان"}}',
      /empty segments/,
    ],
    [
      "reserved group segment",
      '{"$group":"products.prototype","title":{"en":"Title","ar":"العنوان"}}',
      /reserved/,
    ],
    ["dotted key", '{"$group":"products","a.b":{"en":"Title","ar":"العنوان"}}', /cannot contain/],
    ["reserved key", '{"$group":"products","__proto__":{"en":"Title","ar":"العنوان"}}', /reserved/],
    ["nested group", '{"$group":"products","card":{"$group":"card"}}', /only allowed at the root/],
    ["empty nested object", '{"$group":"products","card":{}}', /cannot be empty/],
    ["missing locale", '{"$group":"products","title":{"en":"Title"}}', /missing locale/],
    [
      "mixed nesting",
      '{"$group":"products","card":{"en":"Card","title":{"en":"Title","ar":"العنوان"}}}',
      /cannot mix/,
    ],
    [
      "duplicate escaped key",
      '{"title":{"en":"A","\\u0065n":"B","ar":"العنوان"}}',
      /duplicate JSON property/,
    ],
    ["trailing comma", '{"title":{"en":"A","ar":"ب"},}', /object keys must be JSON strings/],
    [
      "non-JSON whitespace",
      '{\u00a0"title":{"en":"A","ar":"ب"}}',
      /object keys must be JSON strings/,
    ],
  ])("refuses %s with the source file and key in its diagnostic", (_name, source, message) => {
    expect(() => parse(source)).toThrow(LocaleDictionaryError);
    expect(() => parse(source)).toThrow(message);
    expect(() => parse(source)).toThrow(sourceFile);
  });
});

describe("parseLocaleDictionary with unconfigured locale codes", () => {
  it("drops locale codes the app does not configure and reports a warning", () => {
    const parsed = parseLocaleDictionary({
      sourceFile,
      source: '{"title":{"en":"Title","ar":"العنوان"},"card":{"add":{"en":"Add","ar":"أضف"}}}',
      defaultNamespace: "products",
      localeCodes: ["en"],
    });

    expect(parsed.entries).toEqual({
      "products.title": { en: "Title" },
      "products.card.add": { en: "Add" },
    });
    expect(parsed.warnings).toHaveLength(1);
    expect(parsed.warnings?.[0]).toContain('Ignored locale "ar" (2 entries)');
    expect(parsed.warnings?.[0]).toContain(sourceFile);
  });

  it("reports one warning per file however many keys and ignored locales it has", () => {
    const keys = Array.from({ length: 50 }, (_, index) => index);
    const source = JSON.stringify(
      Object.fromEntries(
        keys.map((index) => [
          `key${index}`,
          { en: "Text", ar: "نص", ...(index < 5 ? { fr: "Texte" } : {}) },
        ]),
      ),
    );
    const parsed = parseLocaleDictionary({
      sourceFile,
      source,
      defaultNamespace: "products",
      localeCodes: ["en"],
    });

    expect(Object.keys(parsed.entries)).toHaveLength(50);
    expect(parsed.warnings).toHaveLength(1);
    expect(parsed.warnings?.[0]).toContain('"ar" (50 entries)');
    expect(parsed.warnings?.[0]).toContain('"fr" (5 entries)');
    expect(parsed.warnings?.[0]).toContain(sourceFile);
  });

  it("counts a single ignored entry in the singular", () => {
    const parsed = parseLocaleDictionary({
      sourceFile,
      source: '{"title":{"en":"Title","ar":"العنوان"}}',
      defaultNamespace: "products",
      localeCodes: ["en"],
    });

    expect(parsed.warnings).toHaveLength(1);
    expect(parsed.warnings?.[0]).toContain('"ar" (1 entry)');
  });

  it("reports no warning when every locale is configured", () => {
    const parsed = parseLocaleDictionary({
      sourceFile,
      source: '{"title":{"en":"Title","ar":"العنوان"}}',
      defaultNamespace: "products",
      localeCodes: ["en", "ar"],
    });

    expect(parsed.warnings).toBeUndefined();
  });

  it("still requires every configured locale", () => {
    expect(() =>
      parseLocaleDictionary({
        sourceFile,
        source: '{"title":{"ar":"العنوان"}}',
        defaultNamespace: "products",
        localeCodes: ["en"],
      }),
    ).toThrow(/missing locale/);
  });
});

describe("registerLocaleDictionary", () => {
  it("registers flattened module dictionaries globally and removes stale entries on cleanup", () => {
    config.set("app.localeCodes", ["en", "ar"]);
    const cleanup = registerLocaleDictionary({
      sourceFile: "src/app/posts/utils/locales.json",
      source: JSON.stringify({ card: { title: { en: "Posts", ar: "مقالات" } } }),
      defaultNamespace: "posts",
    });

    expect((getTranslationsList() as any).en.posts.card.title).toBe("Posts");
    expect((getTranslationsList() as any).ar.posts.card.title).toBe("مقالات");
    cleanup();
    expect((getTranslationsList() as any).en.posts?.card?.title).toBeUndefined();
  });

  it("fails when two JSON dictionaries own the same key", () => {
    const first = registerLocaleDictionary({
      sourceFile: "src/app/first/utils/locales.json",
      source: JSON.stringify({ $group: "shared", title: { en: "First", ar: "الأول" } }),
      defaultNamespace: "first",
    });

    expect(() =>
      registerLocaleDictionary({
        sourceFile: "src/app/second/utils/locales.json",
        source: JSON.stringify({ $group: "shared", title: { en: "Second", ar: "الثاني" } }),
        defaultNamespace: "second",
      }),
    ).toThrow("src/app/first/utils/locales.json");
    first();
  });
});
