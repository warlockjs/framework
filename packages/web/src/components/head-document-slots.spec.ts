// @vitest-environment jsdom
import { createElement, Fragment } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readDocumentSlots } from "../client/read-document-slots";
import { DocumentContext, type DocumentContextValue } from "./document-context";
import { Head, type HeadProps } from "./head";
import { Scripts } from "./scripts";
import { resolveScriptsPreloadPriority } from "./scripts-config";

const css = '@font-face{font-family:"Display";src:url("/assets/font-1.woff2");}';

function context(overrides: Partial<DocumentContextValue> = {}): DocumentContextValue {
  return {
    metadata: undefined,
    nonce: "request-nonce",
    hydrationClientModuleUrl: "/entry.js",
    hydrationClientModulePreloadUrls: ["/entry.js", "/chunk.js"],
    stylesheetUrls: ["/app.css"],
    payload: {
      appData: {},
      layoutData: {},
      pageData: {},
      shared: {},
      name: "home",
      locale: "en",
      translations: {},
    },
    ...overrides,
  } as DocumentContextValue;
}

function tree(value: DocumentContextValue, props: HeadProps = {}) {
  return createElement(
    DocumentContext.Provider,
    { value },
    createElement(
      Fragment,
      null,
      createElement<HeadProps>(Head, props),
      createElement(Scripts, {}),
    ),
  );
}

const render = (value: DocumentContextValue, props: HeadProps = {}) =>
  renderToString(tree(value, props));

const preloadLinks = (html: string) => html.match(/<link rel="modulepreload"[^>]*>/g) ?? [];

describe("modulepreload fetch priority", () => {
  it("renders no attribute by default, exactly as before", () => {
    const links = preloadLinks(render(context()));

    expect(links).toHaveLength(2);
    for (const link of links) expect(link.toLowerCase()).not.toContain("fetchpriority");
  });

  it.each(["auto", "high", "low"] as const)(
    "renders %s from web.scripts.preloadPriority",
    (priority) => {
      const links = preloadLinks(render(context({ modulePreloadPriority: priority })));

      expect(links).toHaveLength(2);
      for (const link of links) expect(link).toContain(`fetchPriority="${priority}"`);
    },
  );

  it("lets the <Head preloadPriority> prop override the configured value", () => {
    const links = preloadLinks(
      render(context({ modulePreloadPriority: "low" }), { preloadPriority: "high" }),
    );

    for (const link of links) expect(link).toContain('fetchPriority="high"');
  });

  it("applies the prop alone when nothing is configured", () => {
    for (const link of preloadLinks(render(context(), { preloadPriority: "auto" })))
      expect(link).toContain('fetchPriority="auto"');
  });

  it("does not touch the font, translation or stylesheet links", () => {
    const html = render(
      context({
        modulePreloadPriority: "low",
        fontPreloads: [{ href: "/font.woff2", type: "font/woff2" }],
      }),
    );

    expect(html).toMatch(/<link rel="preload" as="font"[^>]*>/);
    expect(html.match(/fetchPriority/g)).toHaveLength(2);
  });

  it("names the prop and the value when it is not auto, high or low", () => {
    expect(() => render(context(), { preloadPriority: "urgent" as never })).toThrow(
      '<Head preloadPriority> must be "auto", "high" or "low"; received "urgent".',
    );
  });

  it("reads and validates web.scripts.preloadPriority", () => {
    expect(resolveScriptsPreloadPriority(undefined)).toBeUndefined();
    expect(resolveScriptsPreloadPriority(null)).toBeUndefined();
    expect(resolveScriptsPreloadPriority({})).toBeUndefined();
    expect(resolveScriptsPreloadPriority({ preloadPriority: "low" })).toBe("low");
    expect(() => resolveScriptsPreloadPriority({ preloadPriority: "fast" as never })).toThrow(
      'web.scripts.preloadPriority must be "auto", "high" or "low"; received "fast".',
    );
    expect(() => resolveScriptsPreloadPriority({ preloadPriority: 1 as never })).toThrow(
      "web.scripts.preloadPriority must be",
    );
  });

  it("is read back from the document, so hydration renders the same attribute", () => {
    const parsed = document.implementation.createHTMLDocument("");

    parsed.head.innerHTML = render(context({ modulePreloadPriority: "low" }));

    expect(readDocumentSlots(parsed).modulePreloadPriority).toBe("low");

    parsed.head.innerHTML = render(context());

    expect(readDocumentSlots(parsed)).not.toHaveProperty("modulePreloadPriority");
  });

  it("keeps the priority out of the inline payload", () => {
    const html = render(context({ modulePreloadPriority: "low", fontStylesheetCss: css }));

    expect(html).not.toContain("modulePreloadPriority");
    expect(html).not.toContain("fontStylesheetCss");
  });
});

describe("inline font stylesheet", () => {
  it("renders a nonced <style> in place of the stylesheet link", () => {
    const html = render(context({ fontStylesheetCss: css }));
    const style = /<style[^>]*>([^<]*)<\/style>/.exec(html);

    expect(style?.[0]).toContain('nonce="request-nonce"');
    expect(style?.[0]).toContain('data-wl="font-css"');
    expect(style?.[1]).toBe(css);
    expect(html).toContain('<link rel="stylesheet" href="/app.css"');
  });

  it("renders nothing when the stylesheet is linked", () => {
    expect(render(context())).not.toContain("<style");
  });

  it("is read back from the document verbatim", () => {
    const parsed = document.implementation.createHTMLDocument("");

    parsed.head.innerHTML = render(context({ fontStylesheetCss: css }));

    expect(readDocumentSlots(parsed).fontStylesheetCss).toBe(css);
    expect(readDocumentSlots(parsed).stylesheetUrls).toEqual(["/app.css"]);
  });
});
