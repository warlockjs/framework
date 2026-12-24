// @ts-check
/**
 * Generate the unified Warlock.js changelog from each package's CHANGELOG.md
 * plus the release-level metadata in src/data/releases.json.
 *
 * Sources:
 *   - <pkg>/CHANGELOG.md   → the typed CHANGES (### Added/Changed/Fixed/...).
 *   - src/data/releases.json → the release DATE + reader-facing headline, highlights and upgrade notes.
 *
 * Output (src/data/changelog.json) is grouped FOR A UNIFIED MONOREPO RELEASE:
 * each release lists its changes by TYPE (Added, Changed, Fixed, Deprecated,
 * Removed), and every line records which package it belongs to — so a reader
 * scans "what was Added across the whole release", with the package on each
 * line. A release with no typed changes (the baseline) lists its packages as
 * chips instead.
 *
 * Run via `yarn sync:changelog` (also on predev/prebuild). Commit the JSON.
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DOCS_ROOT = resolve(here, "..");
const WORKSPACE_ROOT = resolve(DOCS_ROOT, "..");
const PNPM_WORKSPACE = resolve(WORKSPACE_ROOT, "pnpm-workspace.yaml");
const RELEASES_META = resolve(DOCS_ROOT, "src/data/releases.json");
const LATEST_DOCS = resolve(DOCS_ROOT, "src/content/docs/v/latest");
const OUT_DIR = resolve(DOCS_ROOT, "src/data");
const OUT_FILE = resolve(OUT_DIR, "changelog.json");

// `## [Unreleased]` blocks are staged in each package but kept off the site.
const SHOW_UNRELEASED = false;

// Section order on the page (Keep-a-Changelog, the order requested).
// `⚠ BREAKING` is surfaced first when a package's CHANGELOG flags a
// breaking change with that heading, so the most consequential change
// in a release reads at the top of the package block.
const TYPE_ORDER = [
  "⚠ BREAKING",
  "New",
  "Added",
  "Changed",
  "Fixed",
  "Deprecated",
  "Removed",
  "Security",
  "Dependencies",
];

/** @typedef {{ title: string | null, items: string[] }} ChangeCategory */
/** @typedef {{ version: string, date: string | null, categories: ChangeCategory[] }} ChangelogVersion */
/** @typedef {{ publishedAt?: unknown, date?: string, summary?: string, headline?: string, highlights?: string[], upgradeNotes?: string[], featured?: string[], matrix?: unknown, matrixRows?: unknown }} ReleaseMeta */
/** @typedef {Record<string, ReleaseMeta>} ReleaseMetaMap */
/** @typedef {{ name: string, slug: string, byType: Map<string, string[]> }} PackageBucket */
/** @typedef {{ date: string | null, pkgs: Map<string, PackageBucket>, present: { name: string, slug: string }[] }} VersionBucket */
/** @typedef {{ workspaces?: string[] | { packages?: string[] } }} WorkspacePackage */

/** @param {unknown} error */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function slugOf(/** @type {string} */ name) {
  const i = name.lastIndexOf("/");
  return i === -1 ? name : name.slice(i + 1);
}

function escapeHtml(/** @type {string} */ s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Minimal, controlled inline-markdown → HTML (inline code, links, bold). */
function renderInline(/** @type {string} */ md) {
  let s = escapeHtml(md.trim());
  s = s.replace(/`([^`]+)`/g, (_m, code) => `<code>${code}</code>`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text, url) => `<a href="${url}">${text}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, (_m, b) => `<strong>${b}</strong>`);
  return s;
}

/** Where each family of error codes is explained: one heading per code. */
const ERROR_CODE_PAGES = [
  { file: "core/cli/error-codes.md", url: "/v/latest/core/cli/error-codes/" },
  { file: "grimoire/guides/04-check.mdx", url: "/v/latest/grimoire/guides/04-check/" },
];

/** @type {Map<string, string> | null} */ let errorCodeUrls = null;

/** Every error code that has its own heading in the docs, with the link to it. */
function loadErrorCodeUrls() {
  if (errorCodeUrls) return errorCodeUrls;
  errorCodeUrls = new Map();
  for (const { file, url } of ERROR_CODE_PAGES) {
    const path = resolve(LATEST_DOCS, file);
    if (!existsSync(path)) continue;
    for (const [, code] of readFileSync(path, "utf8").matchAll(/^#+ `?((?:WL|GR)\d{4})`?\s*$/gm)) {
      if (code) errorCodeUrls.set(code, `${url}#${code.toLowerCase()}`);
    }
  }
  return errorCodeUrls;
}

/**
 * Link each error code (`WL9031`, `GR9006`) in rendered HTML to its entry in
 * the docs. Text that is already a link, a longer code sample such as
 * `npx warlock explain WL9031`, and a code without an entry stay as they are.
 */
export function linkErrorCodes(
  /** @type {string} */ html,
  /** @type {Map<string, string>} */ urls = loadErrorCodeUrls(),
) {
  const link = (/** @type {string} */ code, /** @type {string} */ inner) => {
    const url = urls.get(code);
    return url ? `<a href="${url}">${inner}</a>` : inner;
  };
  return html.replace(
    /<a [^>]*>.*?<\/a>|<code>(.*?)<\/code>|\b(?:WL|GR)\d{4}\b/gs,
    (match, /** @type {string | undefined} */ sample) => {
      if (match.startsWith("<a ")) return match;
      return link(sample ?? match, match);
    },
  );
}

function parseVersionHeading(/** @type {string} */ raw) {
  let text = raw.trim();
  let version = text;
  let date = null;
  const m = text.match(/^(.*?)\s+(?:—|–|-)\s+(.+)$/);
  if (m) {
    version = m[1].trim();
    date = m[2].trim();
  }
  version = version.replace(/^\[(.+)\]$/, "$1").trim();
  return { version, date };
}

/** Parse one CHANGELOG.md into ordered version blocks. */
function parseChangelog(/** @type {string} */ md) {
  const lines = md.split(/\r?\n/);
  /** @type {ChangelogVersion[]} */ const versions = [];
  /** @type {ChangelogVersion | null} */ let cur = null;
  /** @type {ChangeCategory | null} */ let curCat = null;
  let inItem = false;

  for (const line of lines) {
    const vMatch = line.match(/^##\s+(.+?)\s*$/);
    if (vMatch && !line.startsWith("###")) {
      const { version, date } = parseVersionHeading(vMatch[1]);
      cur = { version, date, categories: [] };
      versions.push(cur);
      curCat = null;
      inItem = false;
      continue;
    }
    if (!cur) continue;

    const cMatch = line.match(/^###\s+(.+?)\s*$/);
    if (cMatch) {
      curCat = { title: cMatch[1].trim(), items: [] };
      cur.categories.push(curCat);
      inItem = false;
      continue;
    }

    const bMatch = line.match(/^[-*]\s+(.+)$/);
    if (bMatch) {
      if (!curCat) {
        curCat = { title: null, items: [] };
        cur.categories.push(curCat);
      }
      curCat.items.push(bMatch[1].trim());
      inItem = true;
      continue;
    }

    if (!line.trim()) {
      inItem = false;
      continue;
    }
    if (inItem && curCat && curCat.items.length) {
      curCat.items[curCat.items.length - 1] += " " + line.trim();
    }
  }

  return versions;
}

// Full SemVer 2.0.0 grammar (https://semver.org/#backusnaur-form-grammar-for-valid-semver-versions).
// Numeric core identifiers must not carry leading zeros; prerelease identifiers
// follow the same rule when purely numeric, but may otherwise be alphanumeric.
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

/** Parse a SemVer string, throwing a clear error on anything malformed. */
function parseSemver(/** @type {string} */ version) {
  const m = typeof version === "string" ? SEMVER_RE.exec(version) : null;
  if (!m) {
    throw new Error(`Invalid SemVer version: ${JSON.stringify(version)}`);
  }
  const [, major, minor, patch, prerelease] = m;
  return { major, minor, patch, prerelease };
}

// Compare two numeric-core identifiers (decimal strings with no leading
// zeros) without ever widening them to `Number`, so arbitrarily large core
// numbers can't lose precision: same-length decimal strings compare in the
// same order numerically as they do lexically, so length is the only thing
// that has to be checked first.
function compareNumericCore(/** @type {string} */ a, /** @type {string} */ b) {
  if (a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

function isNumericIdentifier(/** @type {string} */ id) {
  return /^\d+$/.test(id);
}

// Per the SemVer spec: numeric identifiers compare numerically; identifiers
// with letters/hyphens compare by ASCII order; numeric identifiers always
// sort below alphanumeric ones.
function compareIdentifier(/** @type {string} */ x, /** @type {string} */ y) {
  const xNum = isNumericIdentifier(x);
  const yNum = isNumericIdentifier(y);
  if (xNum && yNum) return compareNumericCore(x, y);
  if (xNum !== yNum) return xNum ? -1 : 1;
  return x < y ? -1 : x > y ? 1 : 0;
}

// A release outranks its own prerelease; when both have a prerelease, compare
// dot-separated identifiers left to right, and a shorter equal-prefix loses.
function comparePrerelease(
  /** @type {string | undefined} */ a,
  /** @type {string | undefined} */ b,
) {
  if (a === undefined && b === undefined) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;

  const ai = a.split(".");
  const bi = b.split(".");
  const len = Math.min(ai.length, bi.length);
  for (let i = 0; i < len; i++) {
    const c = compareIdentifier(ai[i], bi[i]);
    if (c !== 0) return c;
  }
  return ai.length - bi.length;
}

/** Ascending SemVer 2.0.0 precedence comparator; build metadata is ignored. */
export function compareSemverAsc(/** @type {string} */ a, /** @type {string} */ b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  return (
    compareNumericCore(pa.major, pb.major) ||
    compareNumericCore(pa.minor, pb.minor) ||
    compareNumericCore(pa.patch, pb.patch) ||
    comparePrerelease(pa.prerelease, pb.prerelease)
  );
}

export function cmpVersionDesc(/** @type {string} */ a, /** @type {string} */ b) {
  return -compareSemverAsc(a, b);
}

const releaseDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const RELEASE_NOTES_BASE = "https://github.com/warlockjs/framework/blob/main/releases";

/** Keep only non-empty strings from a hand-edited list. */
function stringList(/** @type {unknown} */ value) {
  return Array.isArray(value)
    ? value.filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim())
    : [];
}

/**
 * Older `summary` paragraphs end with release-process sentences (lockstep
 * note, generator-matrix scope, gate and registry confirmation). Readers do not
 * need them, so they are cut from the rendered text; the data keeps them.
 */
function withoutProcessNotes(/** @type {string} */ summary) {
  return summary
    .replace(/\s*Generator matrix scope:[\s\S]*$/, "")
    .replace(/\s*Lockstep release across all \d+ packages\./, "")
    .trim();
}

/**
 * The reader-facing part of a release entry: a one-line headline, a few
 * bullets of what changed for users, optional upgrade notes and a link to the
 * full release notes. Process records such as `matrix` stay in releases.json
 * for the release tooling and are deliberately not carried to the page. An
 * older entry with only a `summary` paragraph still renders through
 * `summaryHtml`.
 */
export function releaseEntryFields(/** @type {ReleaseMeta} */ meta, /** @type {string} */ version) {
  const headline = typeof meta.headline === "string" && meta.headline.trim() ? meta.headline : null;
  return {
    headlineHtml: headline ? renderInline(headline) : null,
    highlights: stringList(meta.highlights).map((item) => linkErrorCodes(renderInline(item))),
    upgradeNotes: stringList(meta.upgradeNotes).map((item) => linkErrorCodes(renderInline(item))),
    summaryHtml: !headline && meta.summary ? renderInline(withoutProcessNotes(meta.summary)) : null,
    notesUrl: /^\d+\.\d+\.\d+$/.test(version)
      ? `${RELEASE_NOTES_BASE}/${version}-summary.md`
      : null,
  };
}

function formatPublishedAt(/** @type {unknown} */ publishedAt) {
  if (typeof publishedAt !== "string" || !publishedAt.trim()) return null;
  const date = new Date(publishedAt);
  return Number.isNaN(date.getTime()) ? null : releaseDateFormatter.format(date);
}

function versionId(/** @type {string} */ v) {
  if (/unreleased/i.test(v)) return "unreleased";
  return "v" + v.replace(/[^\w.]/g, "").replace(/\./g, "-");
}

async function loadReleaseMeta() {
  /** @type {ReleaseMetaMap} */ const out = {};
  if (!existsSync(RELEASES_META)) return out;
  try {
    /** @type {unknown} */ const raw = JSON.parse(await readFile(RELEASES_META, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    for (const [version, meta] of Object.entries(raw)) {
      if (!version.startsWith("_") && meta && typeof meta === "object" && !Array.isArray(meta))
        out[version] = meta;
    }
    return out;
  } catch (err) {
    console.warn("releases.json could not be parsed — continuing without it:", errorMessage(err));
    return out;
  }
}

async function loadWorkspaceEntries(/** @type {WorkspacePackage} */ rootPkg) {
  const packageJsonEntries = Array.isArray(rootPkg.workspaces)
    ? rootPkg.workspaces
    : rootPkg.workspaces?.packages;
  if (Array.isArray(packageJsonEntries)) return packageJsonEntries;
  if (!existsSync(PNPM_WORKSPACE)) return [];

  const yaml = await readFile(PNPM_WORKSPACE, "utf8");
  /** @type {string[]} */ const entries = [];
  let inPackages = false;
  for (const line of yaml.split(/\r?\n/)) {
    if (/^packages:\s*$/.test(line)) {
      inPackages = true;
      continue;
    }
    if (!inPackages) continue;
    if (/^\S/.test(line)) break;
    const match = line.match(/^\s+-\s+(.+?)\s*$/);
    if (!match) continue;
    entries.push(match[1].replace(/^(['"])(.*)\1$/, "$2"));
  }
  return entries;
}

async function main() {
  // In a docs-only checkout (e.g. the GitHub Pages CI build) the sibling
  // packages + the workspace package.json aren't present. Skip regeneration
  // and keep the committed changelog.json — it's generated locally where the
  // packages exist, then committed (same pattern as the site llms.txt files).
  const rootPkgPath = resolve(WORKSPACE_ROOT, "package.json");
  if (!existsSync(rootPkgPath)) {
    console.log(
      `changelog: workspace package.json not found (${rootPkgPath}) — keeping the ` +
        `committed changelog.json (docs-only checkout).`,
    );
    return;
  }

  /** @type {WorkspacePackage} */ const rootPkg = JSON.parse(await readFile(rootPkgPath, "utf8"));
  const entries = await loadWorkspaceEntries(rootPkg);
  const meta = await loadReleaseMeta();

  // version -> { date, typed: Map<type, [{package,slug,html}]>, present: [{name,slug}] }
  /** @type {Map<string, VersionBucket>} */ const byVersion = new Map();
  /** @type {Map<string, string>} */ const seenPackages = new Map();
  /** @type {string[]} */ const scanned = [];

  // Each version bucket groups changes BY PACKAGE: pkgs is a Map<slug, {name,
  // slug, byType: Map<type, html[]>}>. order preserves first-seen package order
  // for stable output.
  const bucketFor = (/** @type {string} */ version) => {
    if (!byVersion.has(version)) {
      byVersion.set(version, { date: null, pkgs: new Map(), present: [] });
    }
    const bucket = byVersion.get(version);
    if (!bucket) throw new Error(`Could not create changelog bucket for ${version}`);
    return bucket;
  };

  for (const entry of entries) {
    const dir = resolve(WORKSPACE_ROOT, entry);
    const pkgPath = resolve(dir, "package.json");
    if (!existsSync(pkgPath)) continue;

    /** @type {{ private?: boolean, name?: string }} */ const pkg = JSON.parse(
      await readFile(pkgPath, "utf8"),
    );
    if (pkg.private || !pkg.name) continue;

    const clPath = resolve(dir, "CHANGELOG.md");
    if (!existsSync(clPath)) continue;
    scanned.push(pkg.name);

    const md = await readFile(clPath, "utf8");
    const slug = slugOf(pkg.name);

    for (const v of parseChangelog(md)) {
      if (!SHOW_UNRELEASED && /unreleased/i.test(v.version)) continue;

      const hasItems = v.categories.some((c) => c.items.length);
      if (!hasItems && !meta[v.version]) continue;

      const bucket = bucketFor(v.version);
      if (!bucket.date && v.date) bucket.date = v.date;
      bucket.present.push({ name: pkg.name, slug });
      seenPackages.set(slug, pkg.name);

      // Fold this package's typed changes under the package (then by type).
      for (const cat of v.categories) {
        if (!cat.title || !cat.items.length) continue; // skip loose/empty
        if (!bucket.pkgs.has(slug)) {
          bucket.pkgs.set(slug, { name: pkg.name, slug, byType: new Map() });
        }
        const byType = bucket.pkgs.get(slug)?.byType;
        if (!byType) continue;
        if (!byType.has(cat.title)) byType.set(cat.title, []);
        const arr = byType.get(cat.title);
        if (!arr) continue;
        for (const item of cat.items) arr.push(linkErrorCodes(renderInline(item)));
      }
    }
  }

  // Versions that only exist in releases.json (e.g. a notes-only release).
  for (const version of Object.keys(meta)) {
    if (!SHOW_UNRELEASED && /unreleased/i.test(version)) continue;
    bucketFor(version);
  }

  // Package changelogs may already stage the next release. releases.json is
  // the site's publication boundary: keep older package-only history, but do
  // not surface anything newer than its newest authored release entry.
  const latestPublishedVersion = Object.keys(meta)
    .filter((v) => !/unreleased/i.test(v))
    .sort(cmpVersionDesc)[0];

  const versionKeys = [...byVersion.keys()]
    .filter((v) => SHOW_UNRELEASED || !/unreleased/i.test(v))
    .filter((v) => !latestPublishedVersion || cmpVersionDesc(v, latestPublishedVersion) >= 0)
    .sort(cmpVersionDesc);

  /** @type {Set<string>} */ const shownSlugs = new Set();

  const releases = versionKeys.map((version) => {
    const bucket = byVersion.get(version);
    if (!bucket) throw new Error(`Missing changelog bucket for ${version}`);
    const m = meta[version] || {};
    const date = formatPublishedAt(m.publishedAt) || m.date || bucket.date || null;

    // Group BY PACKAGE: one block per package, with per-type counts + a
    // type-tagged item list (ordered by TYPE_ORDER within the package).
    const pkgBlocks = [...bucket.pkgs.values()].map((p) => {
      /** @type {{ type: string, n: number }[]} */ const counts = [];
      /** @type {{ type: string, html: string }[]} */ const items = [];
      for (const type of TYPE_ORDER) {
        const arr = p.byType.get(type);
        if (!arr || !arr.length) continue;
        counts.push({ type, n: arr.length });
        for (const html of arr) items.push({ type, html });
      }
      shownSlugs.add(p.slug);
      return { name: p.name, slug: p.slug, total: items.length, counts, items };
    });

    // Featured packages (per-release `featured` in releases.json) float to the
    // top in the listed order; the rest follow most-changed-first, then alpha.
    const featured = Array.isArray(m.featured) ? m.featured : [];
    const featuredRank = (/** @type {string} */ name) => {
      const i = featured.indexOf(name);
      return i === -1 ? Number.MAX_SAFE_INTEGER : i;
    };
    pkgBlocks.sort(
      (a, b) =>
        featuredRank(a.name) - featuredRank(b.name) ||
        b.total - a.total ||
        a.name.localeCompare(b.name),
    );

    const mode = pkgBlocks.length ? "detail" : "notes";

    return {
      version: /unreleased/i.test(version) ? "Unreleased" : version,
      id: versionId(version),
      date,
      isUnreleased: /unreleased/i.test(version),
      ...releaseEntryFields(m, version),
      mode,
      packages: pkgBlocks,
    };
  });

  const packages = [...seenPackages.entries()]
    .filter(([slug]) => shownSlugs.has(slug))
    .map(([slug, name]) => ({ name, slug }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const out = {
    _generated:
      "GENERATED by scripts/generate-changelog.mjs from each package's CHANGELOG.md + src/data/releases.json. Do not edit by hand — run `yarn sync:changelog`.",
    packages,
    releases,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(OUT_FILE, JSON.stringify(out, null, 2) + "\n", "utf8");

  console.log(
    `changelog: scanned ${scanned.length} package(s), ${releases.length} release(s) ` +
      `[${releases.map((r) => `${r.version}:${r.mode}`).join(", ")}], unreleased ${SHOW_UNRELEASED ? "shown" : "hidden"}`,
  );
}

// Guard so `import` (e.g. from the test file) never triggers a full run —
// only executing this file directly (`node scripts/generate-changelog.mjs`) does.
const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) {
  main().catch((err) => {
    console.error("generate-changelog failed:", err);
    process.exit(1);
  });
}
