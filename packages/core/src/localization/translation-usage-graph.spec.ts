import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzePageTranslationUsage, resetTranslationScanCache } from "./translation-usage-graph";

const COMPONENTS = 5;
const temporary: string[] = [];

function tempRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "warlock-translation-graph-"));
  temporary.push(root);
  return root;
}

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
}

type Project = {
  readonly src: string;
  readonly root: string;
  readonly layout: string;
  readonly pageA: string;
  readonly pageB: string;
  readonly components: readonly string[];
};

/** Two pages share a root, a layout and N components. */
function createProject(): Project {
  const src = path.join(tempRoot(), "src");
  const root = path.join(src, "web/root.tsx");
  const layout = path.join(src, "web/layout.tsx");
  const pageA = path.join(src, "web/a.page.tsx");
  const pageB = path.join(src, "web/b.page.tsx");
  const components = Array.from({ length: COMPONENTS }, (_, index) =>
    path.join(src, `web/components/c${index}.tsx`),
  );

  components.forEach((file, index) =>
    write(file, `export const c${index} = trans("shared.c${index}");`),
  );
  write(
    layout,
    `${components.map((_, index) => `import "./components/c${index}";`).join("\n")}\nexport default () => trans("shared.layout");`,
  );
  write(root, `import "./layout";\nexport default () => trans("shared.root");`);
  write(pageA, `import "./root";\nexport default () => trans("a.title");`);
  write(pageB, `import "./root";\nexport default () => trans("b.title");`);

  return { src, root, layout, pageA, pageB, components };
}

function walk(project: Project, page: string) {
  return analyzePageTranslationUsage({ appSrcRoot: project.src, entries: [page] });
}

describe("analyzePageTranslationUsage file scan cache", () => {
  let reads: string[];

  beforeEach(() => {
    resetTranslationScanCache();
    reads = [];
    const original = fs.readFileSync;
    vi.spyOn(fs, "readFileSync").mockImplementation(((
      file: fs.PathOrFileDescriptor,
      ...rest: unknown[]
    ) => {
      // Only the project's own files: the first scan in a process also loads the parser.
      if (String(file).includes("warlock-translation-graph-")) reads.push(String(file));
      return (original as (...args: unknown[]) => unknown)(file, ...rest);
    }) as typeof fs.readFileSync);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetTranslationScanCache();
    while (temporary.length > 0) fs.rmSync(temporary.pop() ?? "", { recursive: true, force: true });
  });

  it("reads only the second page's own file after the first page walked the shared graph", () => {
    const project = createProject();

    const first = walk(project, project.pageA);
    expect(reads).toHaveLength(COMPONENTS + 3);

    reads.length = 0;
    const second = walk(project, project.pageB);

    expect(reads).toEqual([project.pageB]);
    expect(second.usage.keys).toEqual(
      expect.arrayContaining(["b.title", "shared.root", "shared.layout", "shared.c0"]),
    );
    expect(first.usage.keys).toContain("a.title");
  });

  it("reads nothing on a repeat walk when no file changed", () => {
    const project = createProject();
    const first = walk(project, project.pageA);
    reads.length = 0;

    const again = walk(project, project.pageA);

    expect(reads).toEqual([]);
    expect(again).toEqual(first);
  });

  it("reads only the changed shared file for each page, and reflects the change", () => {
    const project = createProject();
    walk(project, project.pageA);
    walk(project, project.pageB);
    reads.length = 0;

    const shared = project.components[2] as string;
    write(shared, `export const changed = trans("shared.changed.key");`);

    const a = walk(project, project.pageA);
    expect(reads).toEqual([shared]);
    expect(a.usage.keys).toContain("shared.changed.key");
    expect(a.usage.keys).not.toContain("shared.c2");

    reads.length = 0;
    const b = walk(project, project.pageB);

    expect(reads).toEqual([]);
    expect(b.usage.keys).toContain("shared.changed.key");
    expect(b.usage.keys).not.toContain("shared.c2");
  });

  it("drops a deleted file and matches a fresh walk", () => {
    const project = createProject();
    walk(project, project.pageA);
    reads.length = 0;

    const gone = project.components[1] as string;
    fs.rmSync(gone);

    const after = walk(project, project.pageA);
    expect(reads).toEqual([]);

    resetTranslationScanCache();
    const fresh = walk(project, project.pageA);

    expect(after.usage).toEqual(fresh.usage);
    expect(after.usage.keys).not.toContain("shared.c1");
  });

  it("follows an import that starts resolving after a file is created", () => {
    const project = createProject();
    const late = path.join(project.src, "web/late.tsx");
    write(project.pageA, `import "./late";\nexport default () => trans("a.title");`);

    expect(walk(project, project.pageA).usage.keys).not.toContain("late.key");

    write(late, `export default () => trans("late.key");`);

    expect(walk(project, project.pageA).usage.keys).toContain("late.key");
  });

  /*
    A same-length rewrite whose modification time is set back to the exact value
    the cache saw. A fixed whole-second time keeps "the exact value" exact on
    every filesystem, so a stamp of modification time and size alone cannot see
    the rewrite.
  */
  const FIXED_TIME = 1_700_000_000;

  // Proven where the change time is known to move on a metadata write; the
  // replacement below covers Windows through the file id.
  it.skipIf(process.platform === "win32")(
    "re-reads an in-place rewrite of the same size whose modification time was put back",
    async () => {
      const project = createProject();
      const file = project.components[2] as string;
      fs.utimesSync(file, FIXED_TIME, FIXED_TIME);
      expect(walk(project, project.pageA).usage.keys).toContain("shared.c2");

      // Lets the change time move even where the kernel's file clock is coarse.
      await new Promise((resolve) => setTimeout(resolve, 50));
      // Same length: "shared.c2" -> "shared.x2".
      write(file, `export const c2 = trans("shared.x2");`);
      fs.utimesSync(file, FIXED_TIME, FIXED_TIME);
      expect(fs.statSync(file).mtimeMs).toBe(FIXED_TIME * 1000);

      reads.length = 0;
      const same = walk(project, project.pageA);
      expect(reads).toEqual([file]);
      expect(same.usage.keys).toContain("shared.x2");
      expect(same.usage.keys).not.toContain("shared.c2");

      resetTranslationScanCache();
      expect(walk(project, project.pageA).usage).toEqual(same.usage);
    },
  );

  it("re-reads a file replaced through a rename with the same size and modification time", () => {
    const project = createProject();
    const file = project.components[2] as string;
    fs.utimesSync(file, FIXED_TIME, FIXED_TIME);
    expect(walk(project, project.pageA).usage.keys).toContain("shared.c2");

    const replacement = `${file}.next`;
    write(replacement, `export const c2 = trans("shared.x2");`);
    fs.utimesSync(replacement, FIXED_TIME, FIXED_TIME);
    fs.renameSync(replacement, file);

    reads.length = 0;
    const same = walk(project, project.pageA);
    expect(reads).toEqual([file]);
    expect(same.usage.keys).toContain("shared.x2");
    expect(same.usage.keys).not.toContain("shared.c2");
  });
});
