/** The `<changefreq>` values the sitemap protocol defines. */
export type ChangeFreq = "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";

/**
 * One language version of a page, serialised as
 * `<xhtml:link rel="alternate" hreflang="…" href="…"/>`.
 *
 * `hreflang` is not interpreted: `en`, `en-GB` and `x-default` are all just
 * values. This package understands the PROTOCOL concept of an alternate; it
 * does not understand anybody's locale system, and it never derives a
 * locale-prefixed path for you.
 */
export type SitemapAlternate = {
  readonly hreflang: string;
  /** A path resolved against `baseUrl`, or an absolute URL used as given. */
  readonly path: string;
};

/** One image associated with a page URL in Google's image sitemap extension. */
export type SitemapImage = {
  /**
   * An absolute HTTP(S) URL, or a root-relative path (`/assets/a.webp`) that is
   * resolved against the sitemap's `baseUrl`. It may point at a verified
   * external CDN. Any other value drops the image, not the entry.
   */
  readonly loc: string;
};

/**
 * One image the sitemap dropped because its `loc` cannot be written as an
 * absolute HTTP(S) URL. The page's own entry is still emitted.
 */
export type SitemapImageDropped = {
  readonly route?: string;
  /** The `path` of the entry the image belonged to. */
  readonly path: string;
  /** The `loc` as given. */
  readonly loc: unknown;
  /** Why it was dropped, in one sentence. */
  readonly reason: string;
};

export type SitemapImageLimitExceeded = {
  readonly route?: string;
  readonly dropped: number;
};

/**
 * One `<url>` block. Only `path` is required; `name` and `route` are carried
 * for the diagnostics in `routes()` and `duplicates()` and never serialised.
 */
export type SitemapEntry = {
  /** The CONCRETE path: `/posts/123`. A pattern is not a URL. */
  readonly path: string;
  /** Optional label for the route this came from: `post-details`. */
  readonly name?: string;
  /** Optional pattern this came from: `/posts/:id`. */
  readonly route?: string;
  readonly lastmod?: string | Date;
  readonly changefreq?: ChangeFreq;
  readonly priority?: number;
  /** Language versions of THIS page, conventionally including itself. */
  readonly alternates?: readonly SitemapAlternate[];
  /** Images discoverable from this page. At most 1,000 are emitted per URL. */
  readonly images?: readonly SitemapImage[];
};

/**
 * An entry after normalisation: the path carries its leading slash, the
 * builder's defaults have been folded in, and `lastmod` is always the
 * serialised string — a `Date` is resolved once, at `add()`, so `toXML()`
 * stays pure and repeatable.
 */
export type ResolvedSitemapEntry = Omit<SitemapEntry, "lastmod"> & {
  readonly lastmod?: string;
};

export type SitemapOptions = {
  /** Absolute origin: `https://example.com` or `https://example.com/base`. */
  readonly baseUrl: string;
  /** Applied to every entry that does not set its own. */
  readonly changefreq?: ChangeFreq;
  readonly priority?: number;
  readonly lastmod?: string | Date;
  /** Called once per route when an entry exceeds Google's 1,000-image limit. */
  readonly onImageLimitExceeded?: (event: SitemapImageLimitExceeded) => void;
  /**
   * Called for every image dropped because its `loc` is not an HTTP(S) URL or a
   * root-relative path. Without it, one `console.warn` is issued per route.
   */
  readonly onImageDropped?: (event: SitemapImageDropped) => void;
};

/**
 * How many URLs a route contributed. A `count: 0` row is the interesting one:
 * the route was declared and produced nothing, so a whole section is missing.
 */
export type RouteSummary = {
  readonly route: string;
  readonly count: number;
};

/**
 * A path that was added more than once. The later add wins silently, so this
 * is the only way a caller can see it happened.
 */
export type DuplicateReport = {
  readonly path: string;
  /** Always >= 2. */
  readonly count: number;
  /** The `route` of each add, in order, so colliding sources are nameable. */
  readonly routes: readonly (string | undefined)[];
};
