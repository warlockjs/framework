import esbuild from "esbuild";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tsconfigJsxOptions } from "./tsconfig-jsx-options";
import { tsconfigPathAliases } from "./tsconfig-path-aliases";

describe("tsconfigJsxOptions", () => {
  it.each(["react-jsx", "react-jsxdev", "React-JSX"])("maps %s to the automatic runtime", (jsx) => {
    expect(tsconfigJsxOptions({ jsx })).toEqual({ jsx: "automatic" });
  });

  it("maps the classic runtime and its factories", () => {
    expect(
      tsconfigJsxOptions({ jsx: "react", jsxFactory: "h", jsxFragmentFactory: "Fragment" }),
    ).toEqual({ jsx: "transform", jsxFactory: "h", jsxFragment: "Fragment" });
  });

  it("carries jsxImportSource", () => {
    expect(tsconfigJsxOptions({ jsx: "react-jsx", jsxImportSource: "preact" })).toEqual({
      jsx: "automatic",
      jsxImportSource: "preact",
    });
  });

  it("sets nothing for other values or a missing setting", () => {
    expect(tsconfigJsxOptions({ jsx: "preserve" })).toEqual({});
    expect(tsconfigJsxOptions({ jsx: "react-native" })).toEqual({});
    expect(tsconfigJsxOptions()).toEqual({});
  });
});

describe("tsconfigJsxOptions with a wildcard path alias", () => {
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), "warlock-tsconfig-jsx-"));
    mkdirSync(path.join(root, "src/app"), { recursive: true });
    writeFileSync(
      path.join(root, "src/entry.ts"),
      `import { view } from "app/view";\nconsole.log(view());`,
    );
    writeFileSync(path.join(root, "src/app/view.tsx"), `export const view = () => <div>hi</div>;`);
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("emits the automatic runtime for an alias-imported .tsx", async () => {
    const result = await esbuild.build({
      platform: "node",
      format: "esm",
      bundle: true,
      write: false,
      logLevel: "silent",
      entryPoints: [path.join(root, "src/entry.ts")],
      outfile: path.join(root, "out.js"),
      packages: "external",
      plugins: [
        tsconfigPathAliases({ baseUrl: path.join(root, "src"), paths: { "app/*": ["app/*"] } }),
      ],
      ...tsconfigJsxOptions({ jsx: "react-jsx" }),
    });
    const output = result.outputFiles[0]!.text;

    expect(output).toContain("react/jsx-runtime");
    expect(output).not.toContain("React.createElement");
  });

  it("leaves a relative import to its own tsconfig, whatever the build options say", async () => {
    const app = path.join(root, "relative");
    mkdirSync(app);
    writeFileSync(
      path.join(app, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { jsx: "react-jsx" } }),
    );
    writeFileSync(path.join(app, "entry.ts"), `export { view } from "./view";`);
    writeFileSync(path.join(app, "view.tsx"), `export const view = () => <div>hi</div>;`);

    const result = await esbuild.build({
      platform: "node",
      format: "esm",
      bundle: true,
      write: false,
      logLevel: "silent",
      entryPoints: [path.join(app, "entry.ts")],
      outfile: path.join(app, "out.js"),
      packages: "external",
      jsx: "transform",
    });

    expect(result.outputFiles[0]!.text).toContain("react/jsx-runtime");
  });
});
