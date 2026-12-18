import config from "@mongez/config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerLocaleDictionary } from "./register-locale-dictionary";

describe("registerLocaleDictionary", () => {
  const disposers: Array<() => void> = [];
  let previousLocaleCodes: unknown;

  beforeEach(() => {
    previousLocaleCodes = config.get("app.localeCodes");
    config.set("app.localeCodes", ["en"]);
  });

  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    config.set("app.localeCodes", previousLocaleCodes);
    vi.restoreAllMocks();
  });

  it("emits one WL1010 per file, however many keys carry an ignored locale", () => {
    const emit = vi.spyOn(process, "emitWarning").mockImplementation(() => undefined);
    const sourceFile = "src/app/register-once/utils/locales.json";

    disposers.push(
      registerLocaleDictionary({
        sourceFile,
        source: JSON.stringify({
          a: { en: "A", ar: "ا" },
          b: { en: "B", ar: "ب" },
          c: { en: "C", ar: "ج", fr: "c" },
        }),
        defaultNamespace: "registeronce",
      }),
    );

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[0]).toContain(sourceFile);
    expect(emit.mock.calls[0]?.[0]).toContain('"ar" (3 entries)');
    expect(emit.mock.calls[0]?.[1]).toEqual({ code: "WL1010" });
  });

  it("emits one WL1010 for each file that has ignored locales", () => {
    const emit = vi.spyOn(process, "emitWarning").mockImplementation(() => undefined);

    for (const name of ["first", "second"])
      disposers.push(
        registerLocaleDictionary({
          sourceFile: `src/app/${name}/utils/locales.json`,
          source: JSON.stringify({ a: { en: "A", ar: "ا" }, b: { en: "B", ar: "ب" } }),
          defaultNamespace: `perfile${name}`,
        }),
      );

    expect(emit).toHaveBeenCalledTimes(2);
  });
});
