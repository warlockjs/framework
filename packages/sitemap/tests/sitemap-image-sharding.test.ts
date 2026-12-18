import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SitemapIndex } from "../src/sitemap-index";

let directory: string | undefined;

afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

describe("SitemapIndex image shard accounting", () => {
  it("includes image markup and xmlns:image in the byte-accounted shard", async () => {
    directory = await mkdtemp(join(tmpdir(), "warlock-sitemap-images-"));
    const outputDir = join(directory, "sitemaps");
    const index = new SitemapIndex({
      baseUrl: "https://example.test",
      maxUrlsPerFile: 1_000,
      maxBytesPerFile: 1,
    }).addSource(() => [
      { path: "/products/one", images: [{ loc: "https://cdn.example.test/images/one.jpg" }] },
      { path: "/products/two", images: [{ loc: "https://cdn.example.test/images/two.jpg" }] },
    ]);

    const result = await index.saveTo(outputDir);

    expect(result.files).toHaveLength(2);
    expect(await readFile(result.files[0]!.path, "utf8")).toContain("xmlns:image");
  });

  it("resolves a root-relative image against the baseUrl and drops an unusable one", async () => {
    directory = await mkdtemp(join(tmpdir(), "warlock-sitemap-images-"));
    const outputDir = join(directory, "sitemaps");
    const onImageDropped = vi.fn();
    const index = new SitemapIndex({ baseUrl: "https://example.test", onImageDropped }).addSource(
      () => [
        {
          path: "/work/olfa",
          images: [{ loc: "/assets/work/olfa.webp" }, { loc: "not a url" }],
        },
      ],
    );

    const result = await index.saveTo(outputDir);
    const shard = await readFile(result.files[0]!.path, "utf8");

    expect(shard).toContain("<image:loc>https://example.test/assets/work/olfa.webp</image:loc>");
    expect(shard).not.toContain("not a url");
    expect(onImageDropped).toHaveBeenCalledTimes(1);
  });
});
