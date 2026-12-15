import type { TranslationDeclaration } from "@warlock.js/core";
import type { BaseValidator } from "@warlock.js/seal";
import type { LivePageOptions } from "./live-page-data";
import type { PageRefreshOptions } from "./page-refresh";
import type { PageMetadata } from "./metadata";
import type { LoaderFunction } from "./props";
import type { RouteDeclaration } from "./route";
import type { PageCacheOptIn } from "./routing/route-identity";
import type { PipelineMiddleware } from "./server/execute-page-request.types";
import type { SitemapPageExport, SitemapPageOptions } from "./sitemap/sitemap-page-export";

/**
 * The validation forms accepted by a page's `config` export.
 * A whole-request schema and separate params/query schemas are alternatives.
 */
export type PageConfigValidation =
  | {
      readonly schema: BaseValidator;
      readonly validating?: readonly string[];
      readonly params?: never;
      readonly query?: never;
    }
  | {
      readonly params: BaseValidator;
      readonly query?: BaseValidator;
      readonly schema?: never;
      readonly validating?: never;
    }
  | {
      readonly params?: BaseValidator;
      readonly query: BaseValidator;
      readonly schema?: never;
      readonly validating?: never;
    };

/**
 * Settings for a page's `action` export, or for one of its named `actions`.
 * `validation` checks the submitted body (minus `_action`); a failure never
 * runs the action. `middleware` runs after app, layout, and page guards.
 */
export type PageActionConfig = {
  readonly validation?: BaseValidator;
  readonly middleware?: readonly PipelineMiddleware[];
};

/** Props of a page-owned, named server-rendered `ErrorBoundary` component. */
export type PageErrorBoundaryProps = {
  readonly error: unknown;
  /** HTTP status resolved for the error being rendered. */
  readonly status: number;
};

/**
 * Server/build policy for a page's single `config` export.
 *
 * `loader`, `register`, `ErrorBoundary`, and the default component stay
 * separate exports. `ErrorBoundary` is a component, not a config setting.
 * Every field is read on the server or during build. The client receives
 * resolved metadata and route data, not this object.
 */
/** A page's `uploads` declaration; the same shape as a route's `uploads` option. */
export type PageUploadsOption =
  | boolean
  | {
      readonly maxTotalSize?: number;
      /** Largest single file, in bytes; only stricter than `http.fileUploadLimit`. */
      readonly maxFileSize?: number;
      /** Most files in one request; only stricter than `http.multipart.files`. */
      readonly maxFiles?: number;
    };

export type PageConfig<TLoader extends LoaderFunction | undefined = undefined> = {
  /** An explicit literal URL declaration; omission uses the filesystem route. */
  readonly route?: RouteDeclaration;
  /** Response and server-cache policy; independent of URL identity. */
  readonly cache?: PageCacheOptIn;
  /** Override web.loaders for this page. Put access checks in middleware. */
  readonly loaders?: "serial" | "parallel";
  /** Re-run this page's loader pipeline when any dependency tag is invalidated. */
  readonly live?: LivePageOptions;
  /** Opt the page into named data refreshes or unchanged live responses. */
  readonly refresh?: PageRefreshOptions;
  /** Page guards run after ancestor guards. */
  readonly middleware?: readonly PipelineMiddleware[];
  /** Request input validated before the page loader runs. */
  readonly validation?: PageConfigValidation;
  /** Resolved after a successful loader, using its concrete return type. */
  readonly metadata?: PageMetadata<TLoader>;
  /** `false` serves this page as HTML with native document navigation. Use a boolean literal. */
  readonly hydrate?: boolean;
  /** Load the independent island registry on a page with hydrate: false. */
  readonly islands?: boolean;
  /** `false` suppresses declared font preloads for this page and its descendants. */
  readonly fontPreload?: boolean;
  /** Page sitemap policy or dynamic URL supplier. */
  readonly sitemap?: SitemapPageExport;
  /** Settings for the unnamed `action` export; requires that export. */
  readonly action?: PageActionConfig;
  /** Settings per named `actions` export, keyed by action name. */
  readonly actions?: Readonly<Record<string, PageActionConfig>>;
  /**
   * Browser route names this page uses but the build cannot see, such as a name
   * read from data: `["orders.show", "orders.*"]`. Each entry is a route name or
   * a `prefix.*` pattern. Routes a page's client code references by literal name
   * are included automatically; `clientVisible: false` routes never are.
   */
  readonly apiRoutes?: readonly string[];
  /**
   * Translation keys the build cannot see in the client code: a key, a group,
   * `prefix.*` or `*`. A string array adds keys; `{ keys, exhaustive: true }`
   * also states that the keys cover every computed lookup in this page's
   * graph, so the page ships the keys found in code plus these.
   */
  readonly translations?: TranslationDeclaration;
  /**
   * Declare that this page's actions take multipart uploads. The page's POST
   * route is marked `uploads`, which `http.multipart.routes: "declared"`
   * requires: without it a multipart body answers 415. An object also sets the
   * total upload size (`maxTotalSize`), the largest file (`maxFileSize`) and the
   * file count (`maxFiles`) for this page alone. Must be a literal (`true` or
   * `{ maxTotalSize: 10 * 1024 * 1024, maxFiles: 3 }`), read at build time.
   */
  readonly uploads?: PageUploadsOption;
};

/**
 * Settings for one positional layout. A layout can set a URL
 * prefix and inherited crawl defaults, but cannot declare a page route,
 * page cache policy, request validation, or sitemap URL supplier.
 */
export type LayoutConfig<TLoader extends LoaderFunction | undefined = undefined> = {
  /** A literal URL prefix composed with descendant page paths. */
  readonly prefix?: string;
  /** Guards inherited by descendant pages, outermost layout first. */
  readonly middleware?: readonly PipelineMiddleware[];
  /** Nearest-layout sitemap default; a supplier function is page-only. */
  readonly sitemap?: false | SitemapPageOptions;
  /** Static metadata defaults or a callback composing resolved child metadata. */
  readonly metadata?: PageMetadata<TLoader>;
  /** `false` suppresses declared font preloads for this page and its descendants. */
  readonly fontPreload?: boolean;
  /** Browser route names for every page that renders this layout (see `PageConfig.apiRoutes`). */
  readonly apiRoutes?: readonly string[];
  /**
   * Translation keys the build cannot see in the client code: a key, a group,
   * `prefix.*` or `*`. A string array adds keys; `{ keys, exhaustive: true }`
   * also states that the keys cover every computed lookup in this page's
   * graph, so the page ships the keys found in code plus these.
   */
  readonly translations?: TranslationDeclaration;
};

/**
 * Root settings. The root has no URL identity or prefix; sitewide
 * robots.txt and sitemap generation stay in global web configuration.
 */
export type RootConfig<TLoader extends LoaderFunction | undefined = undefined> = {
  /** App guards run before layout and page guards. */
  readonly middleware?: readonly PipelineMiddleware[];
  /** Render the application tree in React Strict Mode. */
  readonly strictMode?: boolean;
  readonly metadata?: PageMetadata<TLoader>;
  /** `false` suppresses declared font preloads for this page and its descendants. */
  readonly fontPreload?: boolean;
  /** Browser route names for every page in the application (see `PageConfig.apiRoutes`). */
  readonly apiRoutes?: readonly string[];
  /**
   * Translation keys the build cannot see in the client code: a key, a group,
   * `prefix.*` or `*`. A string array adds keys; `{ keys, exhaustive: true }`
   * also states that the keys cover every computed lookup in this page's
   * graph, so the page ships the keys found in code plus these.
   */
  readonly translations?: TranslationDeclaration;
};
