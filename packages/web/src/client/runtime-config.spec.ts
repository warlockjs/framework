import { afterEach, describe, expect, it } from "vitest";
import {
  getLocalePreferenceConfig,
  resolveLocalePreferenceConfig,
} from "../locale-preference-config";
import { getPrefetchConfig, resolvePrefetchConfig } from "./navigation/prefetch-config";
import {
  CLIENT_CONFIG_SCRIPT_ID,
  applyClientRuntimeConfig,
  buildClientRuntimeConfig,
  readClientConfigScript,
  readDocumentClientConfig,
} from "./runtime-config";

function documentWith(text: string | undefined): Document {
  return {
    getElementById: (id: string) =>
      id === CLIENT_CONFIG_SCRIPT_ID && text !== undefined ? { textContent: text } : null,
  } as unknown as Document;
}

afterEach(() => {
  applyClientRuntimeConfig(undefined);
});

describe("buildClientRuntimeConfig", () => {
  it("returns nothing when every value is at its default", () => {
    expect(
      buildClientRuntimeConfig(resolvePrefetchConfig({}), resolveLocalePreferenceConfig({})),
    ).toBeUndefined();
  });

  it("carries only the fields that differ from the defaults", () => {
    expect(
      buildClientRuntimeConfig(
        resolvePrefetchConfig({ ttl: 5000, maxInFlight: 2 }),
        resolveLocalePreferenceConfig({ maxAge: 60 }),
      ),
    ).toEqual({ prefetch: { ttl: 5000 }, localePreference: { maxAge: 60 } });

    expect(
      buildClientRuntimeConfig(
        resolvePrefetchConfig({}),
        resolveLocalePreferenceConfig({ maxAge: 60 }),
      ),
    ).toEqual({ localePreference: { maxAge: 60 } });
  });
});

describe("reading the document's config", () => {
  it("applies the embedded values and defaults the rest", () => {
    readDocumentClientConfig(
      documentWith(
        JSON.stringify({ prefetch: { hoverDelay: 120 }, localePreference: { maxAge: 90 } }),
      ),
    );

    expect(getPrefetchConfig().hoverDelay).toBe(120);
    expect(getPrefetchConfig().ttl).toBe(30_000);
    expect(getLocalePreferenceConfig().maxAge).toBe(90);
  });

  it("uses the defaults when the document carries no config", () => {
    readDocumentClientConfig(documentWith(JSON.stringify({ prefetch: { hoverDelay: 120 } })));
    readDocumentClientConfig(documentWith(undefined));

    expect(getPrefetchConfig().hoverDelay).toBe(65);
    expect(readClientConfigScript(documentWith(undefined))).toBeUndefined();
  });

  it("falls back to the defaults on malformed or invalid values", () => {
    readDocumentClientConfig(documentWith("{not json"));
    expect(getPrefetchConfig().hoverDelay).toBe(65);

    readDocumentClientConfig(documentWith(JSON.stringify({ prefetch: { ttl: -5 } })));
    expect(getPrefetchConfig().ttl).toBe(30_000);
  });
});
