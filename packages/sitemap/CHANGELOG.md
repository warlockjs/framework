# Changelog — @warlock.js/sitemap

All notable changes to `@warlock.js/sitemap` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). `@warlock.js/*` packages are released in lockstep — every package shares the same version number, so a version below may list only the changes that affected this package.

## 5.74.0 - 2026-12-18

### Added

- `onImageDropped` option on `Sitemap` and `SitemapIndex`, called with a `SitemapImageDropped` (`route`, `path`, `loc`, `reason`) for each image left out.

### Changed

- **BREAKING (only for code relying on the throw)** An image whose `loc` cannot be written as an absolute HTTP(S) URL is dropped and the page is still listed. Without `onImageDropped`, a warning is written once per route. Before, `add()` threw and a web app's `/sitemap.xml` answered 500.

### Fixed

- A root-relative image `loc` (`/assets/work/a.webp`) is resolved against the sitemap's `baseUrl`, keeping its path prefix, instead of failing the document.

## 5.53.0 - 2026-11-11

### Upgrading

- A path with spaces or non-ASCII characters is written encoded (`/posts/café` becomes `/posts/caf%C3%A9`), and `entries()` reports the encoded path; `/posts/café` and `/posts/caf%C3%A9` are now one entry.

### Security

- Sitemap paths are percent-encoded as the sitemap protocol requires: spaces, non-ASCII text (as UTF-8) and control characters become `%XX` escapes, and a `%` that does not start an escape becomes `%25`. A path built from user data (a slug with a control character) could make the whole file invalid XML. `escapeXml` also drops characters XML 1.0 cannot carry. Already-encoded paths and query strings are unchanged.

### Changed

- Shards are compressed off the main thread (`gzip: true` no longer blocks the event loop), and each URL block is rendered once instead of twice. The written files are byte-identical.

## 5.34.3 - 2026-10-20

### Changed

- The agent skill now exports as `warlock-js-sitemap`; package discovery descriptions stay within 450 characters.

## 5.32.0 - 2026-10-18

### Changed

- Pin the package development compiler to TypeScript 7.0.2 and use explicit Node types and source roots with supported module resolution.

## 5.28.0 - 2026-10-01

### Changed

- `llms.txt` now lists every skill topic with its description (frontmatter in CRLF files was skipped).

## 5.20.0 - 2026-09-24

### Added

- `SitemapEntry.images` emits the Google image sitemap extension, validates
  absolute HTTP(S) image URLs, and limits each URL to 1,000 images with a
  caller-visible diagnostic.
- `SitemapIndexOptions.shardPathPrefix` controls public shard links in an
  index without changing the files written by `saveTo()`.

### Changed

- Refined grouped skill discovery guidance and regenerated package llms
  projections.

## 5.19.0 - 2026-09-23

### Changed

- Refined package skill-discovery descriptions and regenerated the llms projections.

## 5.16.0 - 2026-09-18

### Upgrading

- The 5.15 connector API is gone. In a Warlock app, remove `sitemapConnector()` from `warlock.config.ts` and `src/config/sitemap.ts`, then configure `web.sitemap` in `src/config/web.ts` (`warlock add sitemap` writes this section). Outside Warlock, build the sitemap with `new Sitemap({ baseUrl })`.

### Added

- `SitemapIndex`: streams entries into size-capped shards plus a master index, and optionally writes `.xml.gz` files. It publishes the whole output directory atomically and marks it with `.sitemap-set.json`.
- `Sitemap.publishTo(outDir, fileName?)`, and `saveTo()` now writes atomically (temp file, then rename, with retries on Windows `EPERM`/`EBUSY`).
- `UnownedOutputDirectoryError`: publishing refuses to replace a non-empty directory that lacks the ownership marker.

### Changed

- **BREAKING:** the package no longer depends on any framework. The connector API is removed: `sitemapConnector()`, `collectSitemapEntries()`, the `SitemapConfig` config module, `MissingPublicUrlError`, `NoPageRegistryError` and `RoutablePage`. Use the `Sitemap` builder class instead (`new Sitemap({ baseUrl })`, `add` / `addMany` / `declareRoute`, `toXML` / `saveTo`). Warlock apps configure `web.sitemap` in `@warlock.js/web` instead.
- `baseUrl` is validated in the constructor (`InvalidBaseUrlError`). Entries are keyed by path, and `duplicates()` reports every collision.
- Dropped the `@warlock.js/core` and `@warlock.js/web` dependencies.

## 5.15.0 - 2026-09-18

### Added

- New package: runtime `sitemap.xml` generation. Walks the page registry at runtime, applies the framework's exclusion rules (not-found route, error page, `metadata.robots: noindex`, `sitemap: false`), collects the entries a page's `sitemap` export returns, and reports — in development — any dynamic route left with no `sitemap` export so it is never silently dropped from the generated XML.
- Zero runtime dependencies, in the same spirit as `@warlock.js/fs`: XML serialization is string-building plus escaping, and needs no library.
- Usable in three ways: standalone in any Node app (`collectSitemapEntries` + `buildSitemapXml`, no Warlock at all), in an API-only Warlock app via `sitemapConnector({ entries })`, and in a Warlock web app from the page registry. `@warlock.js/core` and `@warlock.js/web` are **optional** peers — everything except `sitemapConnector()` imports nothing from either, and the connector reaches them only through a lazy `import()`.
- `sitemapConnector({ entries })` merges app-supplied entries with page-derived ones, deduplicated by path with the app-supplied entry winning. With neither source available the connector refuses to boot (`NoPageRegistryError`) instead of serving an empty `<urlset>` that looks correct.
