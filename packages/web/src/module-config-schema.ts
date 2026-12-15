/** Shared source/runtime surface for page, layout, and document modules. */
export type PageModuleKind = "page" | "layout" | "root";

/** Error and fallback pages inherit the hydration policy of the request. */
export function isSpecialPageModule(sourceFile: string): boolean {
  const name = sourceFile.split(/[\\/]/).at(-1);
  return /^(?:404|error|forbidden)\.(?:page\.tsx|setup\.ts)$/.test(name ?? "");
}

export const MODULE_EXPORT_NAMES = [
  "config",
  "loader",
  "register",
  "action",
  "actions",
  "ErrorBoundary",
  "default",
] as const;

export const MODULE_CONFIG_KEYS = {
  page: [
    "route",
    "cache",
    "live",
    "refresh",
    "middleware",
    "validation",
    "metadata",
    "hydrate",
    "islands",
    "loaders",
    "fontPreload",
    "sitemap",
    "action",
    "actions",
    "apiRoutes",
    "translations",
    "uploads",
  ],
  layout: [
    "prefix",
    "middleware",
    "metadata",
    "fontPreload",
    "sitemap",
    "apiRoutes",
    "translations",
  ],
  root: ["middleware", "strictMode", "metadata", "fontPreload", "apiRoutes", "translations"],
} as const satisfies Record<PageModuleKind, readonly string[]>;
