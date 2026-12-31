import type { BuildOptions } from "esbuild";

export type TsconfigJsxOptions = Partial<
  Pick<BuildOptions, "jsx" | "jsxImportSource" | "jsxFactory" | "jsxFragment">
>;

/**
 * The esbuild JSX options the app's tsconfig `compilerOptions` ask for.
 *
 * esbuild reads a tsconfig only for files its own resolver found, so a file a
 * plugin resolved (a wildcard path alias) needs them as build options.
 * `react-jsxdev` maps to the automatic runtime without its development half,
 * which does not work under `NODE_ENV=production`.
 *
 * These cannot change a file esbuild resolved itself: there its own tsconfig
 * lookup wins over build options, the user's included.
 */
export function tsconfigJsxOptions(
  compilerOptions: Record<string, unknown> = {},
): TsconfigJsxOptions {
  const { jsx, jsxImportSource, jsxFactory, jsxFragmentFactory } = compilerOptions;
  const mode = typeof jsx === "string" ? jsx.toLowerCase() : undefined;
  const options: TsconfigJsxOptions = {};

  if (mode === "react-jsx" || mode === "react-jsxdev") options.jsx = "automatic";
  else if (mode === "react") options.jsx = "transform";

  if (typeof jsxImportSource === "string") options.jsxImportSource = jsxImportSource;
  if (typeof jsxFactory === "string") options.jsxFactory = jsxFactory;
  if (typeof jsxFragmentFactory === "string") options.jsxFragment = jsxFragmentFactory;

  return options;
}
