import { describe, expect, it } from "vitest";
import {
  cspAllowsInlineStyle,
  DEFAULT_FONT_STYLESHEET_INLINE_MAX_BYTES,
  inlineFontStylesheet,
  resolveFontStylesheetInlineMaxBytes,
} from "./stylesheet-config";

const rules = '@font-face{font-family:"Display";src:url("/assets/font-1.woff2");}';

describe("web.fontStylesheet.inlineMaxBytes", () => {
  it("defaults to 4096 bytes", () => {
    expect(DEFAULT_FONT_STYLESHEET_INLINE_MAX_BYTES).toBe(4096);
    expect(resolveFontStylesheetInlineMaxBytes(undefined)).toBe(4096);
    expect(resolveFontStylesheetInlineMaxBytes({})).toBe(4096);
    expect(inlineFontStylesheet(rules, undefined)).toBe(rules);
    expect(inlineFontStylesheet("a".repeat(4096), {})).toHaveLength(4096);
    expect(inlineFontStylesheet("a".repeat(4097), {})).toBeUndefined();
  });

  it("takes an override", () => {
    expect(resolveFontStylesheetInlineMaxBytes({ inlineMaxBytes: 100 })).toBe(100);
    expect(inlineFontStylesheet(rules, { inlineMaxBytes: rules.length })).toBe(rules);
    expect(inlineFontStylesheet(rules, { inlineMaxBytes: rules.length - 1 })).toBeUndefined();
    expect(inlineFontStylesheet("a".repeat(5000), { inlineMaxBytes: 8192 })).toHaveLength(5000);
  });

  it("never inlines at 0", () => {
    expect(inlineFontStylesheet(rules, { inlineMaxBytes: 0 })).toBeUndefined();
  });

  it("counts UTF-8 bytes, not characters", () => {
    const accented = '@font-face{font-family:"é";}';

    expect(inlineFontStylesheet(accented, { inlineMaxBytes: accented.length })).toBeUndefined();
    expect(inlineFontStylesheet(accented, { inlineMaxBytes: accented.length + 1 })).toBe(accented);
  });

  it("has nothing to inline for an empty stylesheet", () => {
    expect(inlineFontStylesheet("", {})).toBeUndefined();
    expect(inlineFontStylesheet(undefined, {})).toBeUndefined();
  });

  it("escapes < so a family name cannot close the element", () => {
    expect(inlineFontStylesheet('@font-face{font-family:"</style><b";}', {})).toBe(
      '@font-face{font-family:"\\3c /style>\\3c b";}',
    );
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "4096"])(
    "rejects %j, naming the key and the value",
    (value) => {
      expect(() => resolveFontStylesheetInlineMaxBytes({ inlineMaxBytes: value as never })).toThrow(
        new TypeError(
          `web.fontStylesheet.inlineMaxBytes must be a non-negative integer (bytes, 0 never inlines); received ${JSON.stringify(value)}.`,
        ),
      );
    },
  );
});

describe("cspAllowsInlineStyle", () => {
  it("allows inline styles without a policy", () => {
    expect(cspAllowsInlineStyle(undefined)).toBe(true);
    expect(cspAllowsInlineStyle({ enabled: false })).toBe(true);
  });

  it("refuses under the default policy (style-src 'self')", () => {
    expect(cspAllowsInlineStyle({ enabled: true })).toBe(false);
    expect(cspAllowsInlineStyle({ enabled: true, directives: { "style-src": ["'self'"] } })).toBe(
      false,
    );
  });

  it("allows 'unsafe-inline' unless a nonce or hash switches it off", () => {
    expect(
      cspAllowsInlineStyle({
        enabled: true,
        directives: { "style-src": ["'self'", "'unsafe-inline'"] },
      }),
    ).toBe(true);
    expect(
      cspAllowsInlineStyle({
        enabled: true,
        directives: { "style-src": ["'self'", "'unsafe-inline'", "'sha256-abc='"] },
      }),
    ).toBe(false);
  });

  it("reads style-src-elem first", () => {
    expect(
      cspAllowsInlineStyle({
        enabled: true,
        directives: { "style-src": ["'self'"], "style-src-elem": ["'unsafe-inline'"] },
      }),
    ).toBe(true);
  });
});
