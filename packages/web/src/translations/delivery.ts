/**
 * The translation delivery rules that the build (which writes the hashed
 * tables) and the server (which names them in the payload) must agree on.
 *
 * Both sides derive the shared tables from the same route-locale sources, with
 * the same canonical serialization and the same hash, so the URL the server
 * puts in a payload is always the file the build emitted. Nothing here touches
 * the browser: the browser only reads the URL and the shapes in `./types`.
 */
import { createHash } from "node:crypto";
import path from "node:path";
import type { Keywords } from "@mongez/localization";
import { isTranslationKeyUsed, usageOf, type TranslationUsage } from "@warlock.js/core";
import { CLIENT_ASSET_URL_PREFIX } from "../server/client-asset-url-prefix";
import {
  TRANSLATION_ASSET_DIRECTORY,
  TRANSLATION_TABLE_ROUTE_PREFIX,
  type SerializedTranslationUsage,
} from "./types";

/** One parsed route-locale file, reduced to what delivery needs: flattened key → locale → text. */
export type TranslationSourceEntries = {
  readonly entries: Readonly<Record<string, Readonly<Record<string, string>>>>;
};

/** A usage that reaches every key: what an unknown page, or a page with pruning turned off, gets. */
export const EVERYTHING_USAGE: TranslationUsage = usageOf({ dynamic: true });

const warnedDeclarations = new Set<string>();

/**
 * The usage of a page with `translations.prune: false`: it ships everything,
 * and the keys it names still say what to borrow from other route folders. A
 * `config.translations` that cannot be read only costs the borrowed keys here,
 * so it warns (once) instead of failing the page.
 */
export function unprunedUsage(analyze: () => TranslationUsage): TranslationUsage {
  try {
    return usageOf({ ...analyze(), dynamic: true });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    if (!warnedDeclarations.has(reason)) {
      warnedDeclarations.add(reason);
      console.warn(
        `[warlock:web] ${reason} The page ships its own folder's translations, but no key of another route folder until this is fixed.`,
      );
    }

    return EVERYTHING_USAGE;
  }
}

/** The top-level group a flattened key belongs to. */
export function groupOf(key: string): string {
  const dot = key.indexOf(".");
  return dot === -1 ? key : key.slice(0, dot);
}

/** Every locale code the sources carry, in first-seen order. */
export function localeCodesOf(sources: readonly TranslationSourceEntries[]): string[] {
  const codes = new Set<string>();

  for (const source of sources) {
    for (const perLocale of Object.values(source.entries)) {
      for (const code of Object.keys(perLocale)) codes.add(code);
    }
  }

  return [...codes];
}

function setLeaf(tree: Record<string, unknown>, key: string, value: string): void {
  const segments = key.split(".");
  let cursor = tree;

  for (const segment of segments.slice(0, -1)) {
    const existing = cursor[segment];
    if (existing === undefined) {
      const next: Record<string, unknown> = {};
      cursor[segment] = next;
      cursor = next;
      continue;
    }
    if (typeof existing !== "object" || existing === null) {
      throw new Error(`Translation key ${JSON.stringify(key)} collides with a namespace prefix.`);
    }
    cursor = existing as Record<string, unknown>;
  }

  cursor[segments[segments.length - 1] ?? key] = value;
}

/**
 * The shared table of one locale: every key whose group is shared, across every
 * source. Ownership is unique across route dictionaries, so the union is exact.
 */
export function sharedTableFor(
  sources: readonly TranslationSourceEntries[],
  locale: string,
  sharedGroups: readonly string[],
): Record<string, unknown> {
  const table: Record<string, unknown> = {};
  const groups = new Set(sharedGroups);

  for (const source of sources) {
    for (const [key, perLocale] of Object.entries(source.entries)) {
      const text = perLocale[locale];
      if (text !== undefined && groups.has(groupOf(key))) setLeaf(table, key, text);
    }
  }

  return table;
}

/** The whole table of one locale, every group included. Used by the development asset. */
export function fullTableFor(
  sources: readonly TranslationSourceEntries[],
  locale: string,
): Record<string, unknown> {
  const table: Record<string, unknown> = {};

  for (const source of sources) {
    for (const [key, perLocale] of Object.entries(source.entries)) {
      const text = perLocale[locale];
      if (text !== undefined) setLeaf(table, key, text);
    }
  }

  return table;
}

/** JSON with every object's keys sorted, so equal tables serialize to equal bytes. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map(sortKeys);

  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};

  for (const key of Object.keys(record).sort()) sorted[key] = sortKeys(record[key]);

  return sorted;
}

/** A content hash short enough for a URL and long enough that a collision is not a concern here. */
export function contentHash(body: string): string {
  return createHash("sha256").update(body).digest("hex").slice(0, 16);
}

/** The emitted file of one locale's shared table, relative to the client `assets` directory. */
export function sharedAssetFileName(locale: string, hash: string): string {
  return `${TRANSLATION_ASSET_DIRECTORY}/${locale}.${hash}.json`;
}

/** The URL a payload names for an emitted file. */
export function assetUrlFor(fileName: string): string {
  return `${CLIENT_ASSET_URL_PREFIX}/${fileName}`;
}

/** One locale's shared table, serialized and named the way the build emits and the server references it. */
export type SharedTranslationAsset = {
  readonly locale: string;
  readonly fileName: string;
  readonly body: string;
  readonly hash: string;
};

/**
 * Every locale's shared table, as the files the build writes. A locale whose
 * shared table has no keys (no source key lives in a shared group, or
 * `sharedGroups` is empty) has no file: nothing is emitted, referenced or fetched.
 */
export function sharedTranslationAssets(
  sources: readonly TranslationSourceEntries[],
  sharedGroups: readonly string[],
): SharedTranslationAsset[] {
  const assets: SharedTranslationAsset[] = [];

  for (const locale of localeCodesOf(sources)) {
    const table = sharedTableFor(sources, locale, sharedGroups);

    if (Object.keys(table).length === 0) continue;

    const body = canonicalJson(table);
    const hash = contentHash(body);

    assets.push({ locale, fileName: sharedAssetFileName(locale, hash), body, hash });
  }

  return assets;
}

/**
 * The page's own dictionary: its keys, minus the shared groups (which the
 * shared table already provides), restricted to what the usage can reach.
 */
export function pruneKeywords(
  keywords: Readonly<Keywords>,
  usage: TranslationUsage,
  sharedGroups: readonly string[],
): Keywords {
  const shared = new Set(sharedGroups);
  const pruned: Record<string, unknown> = {};

  for (const [name, value] of Object.entries(keywords)) {
    if (shared.has(name)) continue;

    const kept = pruneBranch(value, name, usage);
    if (kept !== undefined) pruned[name] = kept;
  }

  return pruned as Keywords;
}

function pruneBranch(value: unknown, key: string, usage: TranslationUsage): unknown {
  if (typeof value === "string") return isTranslationKeyUsed(usage, key) ? value : undefined;
  if (typeof value !== "object" || value === null) return undefined;

  const branch: Record<string, unknown> = {};

  for (const [name, child] of Object.entries(value as Record<string, unknown>)) {
    const kept = pruneBranch(child, `${key}.${name}`, usage);
    if (kept !== undefined) branch[name] = kept;
  }

  return Object.keys(branch).length === 0 ? undefined : branch;
}

/** A route-locale file with the web root that bounds the pages it may lend keys to. */
export type RouteTranslationSource = TranslationSourceEntries & { readonly webRoot: string };

function isInside(directory: string, file: string): boolean {
  const relative = path.relative(directory, file);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/**
 * A page's dictionary holds the locale files of its own folder chain. A shared
 * component may name a key another route folder owns, so every key the usage
 * names (a literal, a static prefix or a `config.translations` entry) is added
 * from the other files of the same web root. A computed lookup names nothing
 * and `"*"` covers the page's own chain only, so neither borrows. Shared groups
 * are left to the shared table. Returns `keywords` itself when nothing is added.
 */
export function borrowKeywords(
  keywords: Record<string, unknown>,
  input: {
    readonly sources: readonly RouteTranslationSource[];
    readonly pageFile: string;
    readonly locale: string;
    readonly usage: TranslationUsage;
    readonly sharedGroups: readonly string[];
  },
): Record<string, unknown> {
  const isNamed = translationKeyMatcher(
    usageOf({
      keys: input.usage.keys,
      prefixes: input.usage.prefixes.filter((prefix) => prefix !== ""),
      literals: input.usage.literals,
      literalPrefixes: input.usage.literalPrefixes,
    }),
  );
  const shared = new Set(input.sharedGroups);
  let borrowed: Record<string, unknown> | undefined;

  for (const source of input.sources) {
    if (!isInside(source.webRoot, input.pageFile)) continue;

    for (const [key, perLocale] of Object.entries(source.entries)) {
      const text = perLocale[input.locale];
      if (text === undefined || shared.has(groupOf(key)) || !isNamed(key)) continue;

      borrowed ??= copyTree(keywords);
      const segments = key.split(".");
      const leaf = segments.pop() as string;
      let cursor = borrowed;

      for (const segment of segments) {
        cursor = (cursor[segment] ??= Object.create(null)) as Record<string, unknown>;
      }

      cursor[leaf] = text;
    }
  }

  return borrowed ?? keywords;
}

function copyTree(tree: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const copy: Record<string, unknown> = Object.create(null);

  for (const [key, value] of Object.entries(tree)) {
    copy[key] =
      typeof value === "object" && value !== null
        ? copyTree(value as Record<string, unknown>)
        : value;
  }

  return copy;
}

/** The serialized form a production manifest stores for one page's usage. */
export function serializeUsage(usage: TranslationUsage): SerializedTranslationUsage {
  return {
    keys: [...usage.keys],
    prefixes: [...usage.prefixes],
    literals: [...usage.literals],
    literalPrefixes: [...usage.literalPrefixes],
    dynamic: usage.dynamic,
  };
}

/** The inverse of {@link serializeUsage}. */
export function usageFromRecord(record: SerializedTranslationUsage): TranslationUsage {
  return usageOf({
    keys: record.keys,
    prefixes: record.prefixes,
    literals: record.literals,
    literalPrefixes: record.literalPrefixes,
    dynamic: record.dynamic,
  });
}

/**
 * The unhashed URL of a locale's newest table. A client asks for it when the
 * hashed table a payload named is missing (another process, or an older
 * deployment), and the server answers with `no-cache`.
 */
export function translationLatestUrl(locale: string): string {
  return `${TRANSLATION_TABLE_ROUTE_PREFIX}/${locale}.json`;
}

/**
 * The part of a page's dictionary it must carry itself: every leaf the table
 * does not already hold with the same value, restricted to what the usage can
 * reach. A leaf the table holds is in the client's table, so it is never
 * inlined. A registration that changed a table value is not equal, so it
 * ships inline, like any other used key.
 */
export function pruneKeywordsAgainst(
  keywords: Readonly<Keywords>,
  usage: TranslationUsage,
  table: Readonly<Record<string, unknown>>,
): Keywords {
  const pruned: Record<string, unknown> = {};
  const isUsed = translationKeyMatcher(usage);

  for (const [name, value] of Object.entries(keywords)) {
    const kept = pruneBranchAgainst(value, name, isUsed, table[name]);
    if (kept !== undefined) pruned[name] = kept;
  }

  return pruned as Keywords;
}

/** Whether a usage reaches one key; see {@link translationKeyMatcher}. */
export type TranslationKeyMatcher = (key: string) => boolean;

const keyMatchers = new WeakMap<TranslationUsage, TranslationKeyMatcher>();

/**
 * `isTranslationKeyUsed` for one usage, indexed once: a pruning walk asks it
 * for every leaf of a locale's table, and the plain form scans the whole usage
 * per key. The answers are the same — a declared key reaches itself, its
 * subtree and its plural variants; a literal reaches itself and its plural
 * variants; a trailing-dot entry or a prefix reaches every key starting with
 * it — found here by looking up the key's own dot-boundary ancestors and
 * plural bases. Usages are frozen, so the index is kept per usage object.
 */
export function translationKeyMatcher(usage: TranslationUsage): TranslationKeyMatcher {
  const known = keyMatchers.get(usage);
  if (known !== undefined) return known;

  const matcher = createTranslationKeyMatcher(usage);
  keyMatchers.set(usage, matcher);

  return matcher;
}

function createTranslationKeyMatcher(usage: TranslationUsage): TranslationKeyMatcher {
  if (usage.dynamic) return () => true;

  const declared = new Set<string>();
  const literals = new Set<string>();
  const prefixes = [...usage.prefixes, ...usage.literalPrefixes];

  for (const key of usage.keys) {
    if (key.endsWith(".")) prefixes.push(key);
    else declared.add(key);
  }

  for (const literal of usage.literals) {
    if (literal.endsWith(".")) prefixes.push(literal);
    else literals.add(literal);
  }

  return (key) => {
    if (declared.has(key) || literals.has(key)) return true;

    // A declared key reaches its subtree: `key` sits under one of its
    // dot-boundary ancestors.
    for (let dot = key.indexOf("."); dot !== -1; dot = key.indexOf(".", dot + 1)) {
      if (declared.has(key.slice(0, dot))) return true;
    }

    // A plural variant is `<base>_<suffix>` with no dot in the suffix, so its
    // base ends at an underscore of the last segment.
    const lastDot = key.lastIndexOf(".");

    for (
      let underscore = key.indexOf("_", lastDot + 1);
      underscore !== -1;
      underscore = key.indexOf("_", underscore + 1)
    ) {
      const base = key.slice(0, underscore);
      if (declared.has(base) || literals.has(base)) return true;
    }

    return prefixes.some((prefix) => key.startsWith(prefix));
  };
}

function pruneBranchAgainst(
  value: unknown,
  key: string,
  isUsed: TranslationKeyMatcher,
  tableNode: unknown,
): unknown {
  if (typeof value === "string") {
    if (tableNode === value) return undefined;
    return isUsed(key) ? value : undefined;
  }

  if (typeof value !== "object" || value === null) return undefined;

  const branch: Record<string, unknown> = {};
  const tableRecord =
    typeof tableNode === "object" && tableNode !== null
      ? (tableNode as Record<string, unknown>)
      : undefined;

  for (const [name, child] of Object.entries(value as Record<string, unknown>)) {
    const kept = pruneBranchAgainst(child, `${key}.${name}`, isUsed, tableRecord?.[name]);
    if (kept !== undefined) branch[name] = kept;
  }

  return Object.keys(branch).length === 0 ? undefined : branch;
}
