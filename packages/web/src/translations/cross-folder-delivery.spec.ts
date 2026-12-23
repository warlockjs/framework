/**
 * What a production payload carries, computed the way `warlock build` and the
 * production start compute it: usage from each page's client graph, keywords
 * from the route-locale files, then delivery.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildRouteLocaleManifest } from "../build/build-route-locale-manifest";
import type { DiscoveredRoutablePage } from "../build/discover-pages";
import { buildTranslationManifest } from "../build/translation-manifest";
import { createRouteTranslationsResolver } from "../server/route-translations";
import { productionTranslationDelivery } from "../server/translation-delivery";

let root: string;

function write(file: string, text: string): void {
  const absolute = path.join(root, file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, text, "utf8");
}

const PAGES = ["about", "plain", "helper", "helper/direct", "me"].map(
  (name) => `src/web/${name}/index.page.tsx`,
);
const LOCALES = ["src/web/me/locales.json", "src/web/helper/locales.json"];

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "warlock-cross-folder-"));

  write("src/web/root.tsx", "export default function Root() { return null; }");
  write(
    "src/web/me/locales.json",
    JSON.stringify({
      back: { title: { en: "Back" }, hint: { en: "Go back" } },
      secret: { en: "Only the account page" },
    }),
  );
  write(
    "src/web/helper/locales.json",
    JSON.stringify(
      Object.fromEntries(
        Array.from({ length: 40 }, (_, index) => [
          `label${index}`,
          { en: `Label number ${index}` },
        ]),
      ),
    ),
  );
  write(
    "src/web/shared/back-link.tsx",
    `export const BackLink = () => <a>{trans("me.back.title")}</a>;`,
  );
  write(
    "src/web/about/index.page.tsx",
    `import { BackLink } from "web/shared/back-link";\nexport default () => <BackLink />;`,
  );
  write(
    "src/web/plain/index.page.tsx",
    "export default ({ name }) => <p>{trans(`me.back.${name}`)}</p>;",
  );
  write(
    "src/web/helper/index.page.tsx",
    `import { useTrans } from "@warlock.js/web";
import { format } from "web/shared/format";
export default () => {
  const t = useTrans();
  return <p>{t("helper.label1")} {format(t)}</p>;
};`,
  );
  write(
    "src/web/shared/format.ts",
    "export const format = (translate) => translate('helper.label2');",
  );
  write(
    "src/web/helper/direct/index.page.tsx",
    `export default () => <p>{trans("helper.label1")} {trans("helper.label2")}</p>;`,
  );
  write("src/web/me/index.page.tsx", `export default () => <p>{trans("me.secret")}</p>;`);
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function build(prune = true, setupFile?: string) {
  const webRoot = path.join(root, "src/web");
  const relativeTo = (file: string) => path.relative(root, file).split(path.sep).join("/");
  const pages = PAGES.map((file): DiscoveredRoutablePage => ({
    type: "page",
    routeName: file,
    routePath: `/${file.split("/")[2]}`,
    pageFile: path.join(root, file),
    ...(setupFile !== undefined && path.dirname(setupFile) === path.dirname(file)
      ? { setupFile: path.join(root, setupFile) }
      : {}),
    webRoot,
    layouts: [],
    middlewareLayouts: [],
    appFile: path.join(webRoot, "root.tsx"),
  }));

  return buildTranslationManifest({
    srcRoot: path.join(root, "src"),
    pages,
    localeFiles: LOCALES.map((file) => ({ sourceFile: path.join(root, file), webRoot })),
    relativeTo,
    options: { prune },
  });
}

/** The page dictionary a production payload inlines. */
function delivered(page: string, prune = true, setupFile?: string) {
  const { manifest } = build(prune, setupFile);
  const locales = buildRouteLocaleManifest(
    {
      pages: PAGES.map((pageFile) => ({ pageFile, webRoot: "src/web" })),
      localeFiles: LOCALES.map((sourceFile) => ({ sourceFile, webRoot: "src/web" })),
    },
    {
      localeCodes: ["en"],
      localeCode: "en",
      readSource: (file) => fs.readFileSync(path.join(root, file), "utf8"),
    },
  )!;
  const resolve = createRouteTranslationsResolver(
    locales,
    productionTranslationDelivery({ sources: locales.sources, translations: manifest }),
  )!;

  return resolve(`src/web/${page}/index.page.tsx`, "en").delivered!.keywords;
}

describe("a key owned by another route folder", () => {
  it("is delivered when a shared component names it", () => {
    expect(delivered("about")).toEqual({ me: { back: { title: "Back" } } });
  });

  it("is delivered when a static prefix reaches it, and nothing else of the folder", () => {
    expect(delivered("plain")).toEqual({ me: { back: { title: "Back", hint: "Go back" } } });
  });
});

describe("with pruning off", () => {
  it("still borrows the keys a page names", () => {
    expect(delivered("about", false)).toEqual({ me: { back: { title: "Back" } } });
  });
});

describe("with pruning off and a config.translations that cannot be read", () => {
  const setup = "src/web/about/index.setup.ts";

  afterEach(() => {
    fs.rmSync(path.join(root, setup), { force: true });
    vi.restoreAllMocks();
  });

  it("warns and still builds the page's own dictionary", () => {
    write(setup, "export const config = { translations: ownKeys };");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(delivered("about", false, setup)).toEqual({});
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("config.translations"));
    expect(() => delivered("about", true, setup)).toThrow("config.translations");
  });
});

describe("a translator handed to a helper", () => {
  it("ships the page's whole folder dictionary and reports the size", () => {
    const keywords = delivered("helper") as { helper: Record<string, string> };

    expect(Object.keys(keywords.helper)).toHaveLength(40);
    expect(build().dynamicPages).toEqual([
      expect.stringMatching(
        /^src\/web\/helper\/index\.page\.tsx: .+ of translations inline, caused by src\/web\/helper\/index\.page\.tsx:\d+  t$/,
      ),
    ]);
    expect(delivered("helper/direct")).toEqual({
      helper: { label1: "Label number 1", label2: "Label number 2" },
    });
  });
});
