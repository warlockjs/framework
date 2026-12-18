import { describe, expect, it, vi } from "vitest";
import { InvalidSitemapEntryError } from "../src/errors";
import { Sitemap } from "../src/sitemap";

describe("Sitemap images", () => {
  it("keeps the first 1,000 images and reports one overflow per route", () => {
    const onImageLimitExceeded = vi.fn();
    const images = Array.from({ length: 1_002 }, (_, index) => ({
      loc: `https://cdn.example.test/${index}.jpg`,
    }));
    const sitemap = new Sitemap({ baseUrl: "https://example.test", onImageLimitExceeded });

    sitemap.add({ path: "/products/one", route: "/products/:slug", images });
    sitemap.add({ path: "/products/two", route: "/products/:slug", images });

    expect(sitemap.entries()[0]?.images).toHaveLength(1_000);
    expect(onImageLimitExceeded).toHaveBeenCalledTimes(1);
    expect(onImageLimitExceeded).toHaveBeenCalledWith({ route: "/products/:slug", dropped: 2 });
  });

  it("resolves a root-relative image location against the baseUrl", () => {
    const sitemap = new Sitemap({ baseUrl: "https://example.test" });

    sitemap.add({ path: "/work/olfa", images: [{ loc: "/assets/work/olfa.webp" }] });

    expect(sitemap.entries()[0]?.images).toEqual([
      { loc: "https://example.test/assets/work/olfa.webp" },
    ]);
    expect(sitemap.toXML()).toContain(
      "<image:loc>https://example.test/assets/work/olfa.webp</image:loc>",
    );
  });

  it("keeps a baseUrl path prefix when resolving a root-relative image", () => {
    const sitemap = new Sitemap({ baseUrl: "https://example.test/base/" });

    sitemap.add({ path: "/one", images: [{ loc: "/a b.webp" }] });

    expect(sitemap.entries()[0]?.images).toEqual([{ loc: "https://example.test/base/a%20b.webp" }]);
  });

  it("drops an unusable image with a report and still emits the entry", () => {
    const onImageDropped = vi.fn();
    const sitemap = new Sitemap({ baseUrl: "https://example.test", onImageDropped });

    expect(() =>
      sitemap.add({
        path: "/one",
        route: "/one",
        images: [
          { loc: "ftp://cdn.example.test/image.jpg" },
          { loc: "https://cdn.example.test/ok.jpg" },
          { loc: "//cdn.example.test/protocol-relative.jpg" },
          { loc: "relative.jpg" },
          { loc: "" },
          {} as { loc: string },
        ],
      }),
    ).not.toThrow();

    expect(sitemap.entries()[0]?.images).toEqual([{ loc: "https://cdn.example.test/ok.jpg" }]);
    expect(onImageDropped).toHaveBeenCalledTimes(5);
    expect(onImageDropped).toHaveBeenCalledWith(
      expect.objectContaining({
        route: "/one",
        path: "/one",
        loc: "ftp://cdn.example.test/image.jpg",
      }),
    );
    expect(sitemap.toXML()).toContain("<loc>https://example.test/one</loc>");
  });

  it("warns once per route when no onImageDropped reporter is set", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sitemap = new Sitemap({ baseUrl: "https://example.test" });

    sitemap.add({ path: "/one", route: "/:slug", images: [{ loc: "nope" }, { loc: "nope-2" }] });
    sitemap.add({ path: "/two", route: "/:slug", images: [{ loc: "nope-3" }] });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("/:slug");
    warn.mockRestore();
  });

  it("still throws for an invalid entry path or a non-array images value", () => {
    const sitemap = new Sitemap({ baseUrl: "https://example.test" });

    expect(() => sitemap.add({ path: "" })).toThrow(InvalidSitemapEntryError);
    expect(() => sitemap.add({ path: "/x", images: "nope" as never })).toThrow(
      InvalidSitemapEntryError,
    );
  });
});
