/**
 * The inline payload budget: how many bytes of one rendered document's
 * hydration data the application may embed, measured per document and reported
 * once per route when it is exceeded.
 *
 * "Inline payload" is what the document carries for the browser: the
 * `#__WARLOCK_DATA__` script (page, layout and app data, translations, session
 * and the other hydration slots) plus the named API route table. Each section
 * is measured as the devalue text the document actually embeds, so the sum is
 * what a visitor downloads in the HTML for that page.
 *
 * CONFIGURATION is `build.budgets.payload` (core's `PayloadBudget`):
 *
 *   `page`   the default limit per document, `"64kb"` when omitted;
 *   `pages`  route-path globs (`*`, `**`, `?`) overriding `page`, the later
 *            matching entry winning, the same rule as the client budgets;
 *   `mode`   `"warn"` (default) logs a warning, `"error"` logs at error level.
 *            Neither ever fails a request. `warlock build` also checks the
 *            sections it can measure (`../build/payload-budget-estimate`), and
 *            with `"error"` fails the build.
 *
 * The limits are resolved at BUILD time for production (`PageManifest.payloadBudget`)
 * and read from the live config in development, so the same numbers apply in
 * both. The full measurement is a runtime one: a page's payload depends on
 * its loaders, which only a request can run, so `warlock build --json` does not
 * report it.
 *
 * Depends on nothing but devalue, so the production manifest path can import it.
 */
import { stringify } from "devalue";
import type { HydrationDocumentPayloadSource } from "../components/document-context";
import { INLINE_PAYLOAD_OMITTED_DOCUMENT_SLOTS } from "../components/document-slot-marker";
import type { NamedApiRouteMetadata } from "../routing/named-api-routes";
import type { PagePayloadBudget } from "./page-manifest";

/** The limit a document gets when the application configures none. */
export const DEFAULT_PAYLOAD_BUDGET_BYTES = 64 * 1024;

/** The sections a document's inline payload is split into. */
export type PayloadSection =
  | "page"
  | "layout"
  | "app"
  | "translations"
  | "routes"
  | "session"
  | "other";

export const PAYLOAD_SECTIONS: readonly PayloadSection[] = [
  "page",
  "layout",
  "app",
  "translations",
  "routes",
  "session",
  "other",
];

/** One rendered document's inline payload, measured in bytes. */
export type PayloadMeasurement = {
  /** The sum of every section. */
  readonly total: number;
  readonly sections: Readonly<Record<PayloadSection, number>>;
};

/** Bytes of a value's devalue text as the document embeds it; `undefined` is not embedded. */
export function serializedBytes(value: unknown): number {
  if (value === undefined) return 0;
  return Buffer.byteLength(stringify(value), "utf8");
}

/**
 * Devalue text of data sections the caller already serialized (the payload's
 * serializability check produces it), measured instead of serializing the
 * same value again. Each entry must be the text of the matching payload key.
 */
export type KnownPayloadSectionText = {
  readonly app?: string;
  readonly layout?: string;
  readonly page?: string;
};

function sectionBytes(value: unknown, known: string | undefined): number {
  if (value === undefined) return 0;
  return known === undefined ? serializedBytes(value) : Buffer.byteLength(known, "utf8");
}

/** The payload keys that are measured as sections of their own. */
const SECTION_KEYS: ReadonlySet<string> = new Set([
  "pageData",
  "layoutData",
  "appData",
  "translations",
  "session",
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const OMITTED_DOCUMENT_SLOTS: ReadonlySet<string> = new Set(INLINE_PAYLOAD_OMITTED_DOCUMENT_SLOTS);

/** The document slot record without the slots the document does not embed in the payload, built in one pass. */
function withoutOmittedSlots(record: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const name of Object.keys(record)) {
    if (!OMITTED_DOCUMENT_SLOTS.has(name)) kept[name] = record[name];
  }
  return kept;
}

/**
 * The route table's size per table object: the cached table is one object for
 * the process (`resolveCachedNamedApiRoutes`), so it is measured once.
 */
const routeBytes = new WeakMap<object, number>();

function routesBytes(routes: NamedApiRouteMetadata | undefined): number {
  if (routes === undefined || routes === null) return 0;
  const known = routeBytes.get(routes);
  if (known !== undefined) return known;
  const bytes = serializedBytes(routes);
  routeBytes.set(routes, bytes);
  return bytes;
}

/**
 * The document's inline payload size as one number, without the per-section
 * split: the data sections come from the text the caller already produced,
 * and everything else the payload carries (translations, session and the
 * other slots) is serialized once as a single remainder instead of three
 * times. This is what runs for every rendered document; the split below runs
 * only for a document found over its limit, where the diagnostic needs it.
 *
 * The remainder is one devalue text, so it is a few bytes off the sum of the
 * three sections measured apart (a value shared between them is written once,
 * and the wrapper is counted once).
 */
export function measureDocumentPayloadTotal(
  payload: HydrationDocumentPayloadSource,
  routes: NamedApiRouteMetadata | undefined,
  known: KnownPayloadSectionText = {},
): number {
  const rest: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(payload)) {
    if (key !== "pageData" && key !== "layoutData" && key !== "appData") rest[key] = value;
  }

  if (isPlainRecord(rest.document)) rest.document = withoutOmittedSlots(rest.document);

  return (
    sectionBytes(payload.pageData, known.page) +
    sectionBytes(payload.layoutData, known.layout) +
    sectionBytes(payload.appData, known.app) +
    routesBytes(routes) +
    serializedBytes(rest)
  );
}

/**
 * Splits the document's inline payload into its sections. `routes` is the
 * named API route table, which the document carries beside the payload.
 */
export function measureDocumentPayload(
  payload: HydrationDocumentPayloadSource,
  routes: NamedApiRouteMetadata | undefined,
  known: KnownPayloadSectionText = {},
): PayloadMeasurement {
  const sections: Record<PayloadSection, number> = {
    page: sectionBytes(payload.pageData, known.page),
    layout: sectionBytes(payload.layoutData, known.layout),
    app: sectionBytes(payload.appData, known.app),
    translations: serializedBytes(payload.translations),
    routes: routesBytes(routes),
    session: serializedBytes(payload.session),
    other: 0,
  };

  // Everything the payload carries that is not one of the sections above. The
  // route table travels in its own script and the locale-routing table in its
  // own meta tag, so the copies the payload's `document` slot holds are not
  // measured: the document does not embed them there (`components/scripts.ts`).
  const other: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!SECTION_KEYS.has(key)) other[key] = value;
  }
  if (isPlainRecord(other.document)) {
    other.document = withoutOmittedSlots(other.document);
  }
  sections.other = serializedBytes(other);

  const total = PAYLOAD_SECTIONS.reduce((sum, section) => sum + sections[section], 0);

  return { total, sections };
}

/**
 * The largest top-level keys of the data sections (`pageData.products`, ...),
 * for the diagnostic line. Computed only when a document is over budget, so a
 * document within budget pays for nothing beyond the section sizes.
 */
export function largestPayloadKeys(
  payload: HydrationDocumentPayloadSource,
  count = 3,
): { readonly key: string; readonly bytes: number }[] {
  const entries: { key: string; bytes: number }[] = [];
  const dataSections = [
    ["pageData", payload.pageData],
    ["layoutData", payload.layoutData],
    ["appData", payload.appData],
  ] as const;

  for (const [section, data] of dataSections) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) continue;
    for (const [key, value] of Object.entries(data)) {
      entries.push({ key: `${section}.${key}`, bytes: serializedBytes(value) });
    }
  }

  return entries.sort((a, b) => b.bytes - a.bytes || a.key.localeCompare(b.key)).slice(0, count);
}

const SIZE_PATTERN = /^(\d+(?:\.\d+)?)\s*(b|kb|mb)$/i;
const UNITS: Readonly<Record<string, number>> = { b: 1, kb: 1024, mb: 1024 * 1024 };

/** `"64kb"`, `"1.5mb"` or `"4096b"` as bytes. */
export function parsePayloadSize(size: string): number {
  const match = SIZE_PATTERN.exec(size.trim());
  if (!match) {
    throw new Error(
      `Invalid payload budget ${JSON.stringify(size)}: use bytes, kb or mb, e.g. "64kb".`,
    );
  }
  const bytes = Number(match[1]) * (UNITS[match[2]?.toLowerCase() ?? ""] ?? 0);
  if (!Number.isFinite(bytes)) throw new Error(`Invalid payload budget ${JSON.stringify(size)}.`);
  return bytes;
}

/**
 * The route-path glob rule `build.budgets` uses (`*`, `**`, `?`). Any other
 * glob syntax is refused, so a pattern cannot silently match nothing.
 */
export function payloadPatternMatches(pattern: string, routePath: string): boolean {
  return compilePayloadPattern(pattern).test(routePath);
}

/** Compiled route-path globs, by pattern: a configured budget has a handful, matched per request. */
const compiledPatterns = new Map<string, RegExp>();

function compilePayloadPattern(pattern: string): RegExp {
  const known = compiledPatterns.get(pattern);
  if (known !== undefined) return known;

  if (/[[\]{}()!\\]/.test(pattern)) {
    throw new Error(
      `Invalid payload budget pattern ${JSON.stringify(pattern)}: supported wildcards are *, ** and ?.`,
    );
  }
  let expression = "^";
  for (let index = 0; index < pattern.length; index++) {
    const character = pattern[index];
    if (character === "*" && pattern[index + 1] === "*") {
      index++;
      if (pattern[index + 1] === "/") {
        expression += "(?:.*/)?";
        index++;
      } else expression += ".*";
    } else if (character === "*") expression += "[^/]*";
    else if (character === "?") expression += "[^/]";
    else expression += character?.replace(/[.+^$|]/g, "\\$&") ?? "";
  }
  const compiled = new RegExp(`${expression}$`);
  compiledPatterns.set(pattern, compiled);
  return compiled;
}

/** The configuration shape `build.budgets.payload` takes, as the user writes it. */
export type PayloadBudgetConfig = {
  readonly page?: string;
  readonly pages?: Readonly<Record<string, string>>;
  readonly mode?: "warn" | "error";
};

/**
 * Resolves the configured budget to bytes, validating every size and pattern
 * up front. The result is what both the build and the runtime carry.
 */
export function resolvePayloadBudget(config: PayloadBudgetConfig | undefined): PagePayloadBudget {
  const mode = config?.mode ?? "warn";
  if (mode !== "warn" && mode !== "error") {
    throw new Error('build.budgets.payload.mode must be "warn" or "error".');
  }
  const page =
    config?.page === undefined ? DEFAULT_PAYLOAD_BUDGET_BYTES : parsePayloadSize(config.page);
  const pages = Object.entries(config?.pages ?? {}).map(([pattern, size]) => {
    payloadPatternMatches(pattern, "");
    return { pattern, bytes: parsePayloadSize(size) };
  });

  return { page, pages, mode };
}

/** The limit and mode for one route path: the page default, overridden by the last matching pattern. */
export function payloadBudgetFor(
  budget: PagePayloadBudget,
  routePath: string,
): { readonly bytes: number; readonly mode: "warn" | "error" } {
  let bytes = budget.page;
  for (const entry of budget.pages) {
    if (payloadPatternMatches(entry.pattern, routePath)) bytes = entry.bytes;
  }
  return { bytes, mode: budget.mode };
}

/** The limit per route path, per resolved budget: the budget and the route table are fixed for the process. */
const limitsByBudget = new WeakMap<
  PagePayloadBudget,
  Map<string, { readonly bytes: number; readonly mode: "warn" | "error" }>
>();

function cachedPayloadBudgetFor(
  budget: PagePayloadBudget,
  routePath: string,
): { readonly bytes: number; readonly mode: "warn" | "error" } {
  let limits = limitsByBudget.get(budget);
  if (limits === undefined) {
    limits = new Map();
    limitsByBudget.set(budget, limits);
  }
  const known = limits.get(routePath);
  if (known !== undefined) return known;
  const limit = payloadBudgetFor(budget, routePath);
  limits.set(routePath, limit);
  return limit;
}

/** Route names already reported in this process: one line per route, never per request. */
const reportedRoutes = new Set<string>();

/** Test seam: forget which routes were already reported. */
export function resetPayloadBudgetReports(): void {
  reportedRoutes.clear();
}

const kb = (bytes: number): string => `${(bytes / 1024).toFixed(1)}kb`;

/** Bytes as the budget report prints them: `12.3kb`. */
export const formatBytes = kb;

/** The one diagnostic line for an over-budget route, with its breakdown. */
export function formatPayloadBudgetReport(input: {
  readonly route: string;
  readonly path: string;
  readonly total: number;
  readonly limit: number;
  readonly measurement: PayloadMeasurement;
  readonly keys: readonly { readonly key: string; readonly bytes: number }[];
}): string {
  const sections = PAYLOAD_SECTIONS.map(
    (section) => `${section} ${kb(input.measurement.sections[section])}`,
  ).join(", ");
  const keys = input.keys.map((entry) => `${entry.key} (${kb(entry.bytes)})`).join(", ");
  return (
    `Route ${JSON.stringify(input.route)} (${input.path}) embeds ${kb(input.total)} of inline payload, ` +
    `over its ${kb(input.limit)} budget. Sections: ${sections}.` +
    (keys.length > 0 ? ` Largest keys: ${keys}.` : "") +
    " Load less data on this page, or raise build.budgets.payload for it."
  );
}

/**
 * Checks one rendered document against its budget and reports an overage once
 * per route. Never throws: a budget is advisory, and a render must not fail
 * because its diagnostic could not be produced.
 */
export function reportPayloadBudget(input: {
  readonly budget: PagePayloadBudget;
  readonly route: { readonly name: string; readonly path: string };
  readonly payload: HydrationDocumentPayloadSource;
  readonly routes: NamedApiRouteMetadata | undefined;
  /** Section text the caller already produced; see {@link KnownPayloadSectionText}. */
  readonly serialized?: KnownPayloadSectionText;
}): void {
  // Checked before measuring: a route is reported once per process, and a route
  // already reported needs no further measuring.
  if (reportedRoutes.has(input.route.name)) return;

  try {
    const { bytes, mode } = cachedPayloadBudgetFor(input.budget, input.route.path);
    // One number first; the per-section split is only for the report.
    const total = measureDocumentPayloadTotal(input.payload, input.routes, input.serialized);
    if (total <= bytes) return;

    const measurement = measureDocumentPayload(input.payload, input.routes, input.serialized);

    reportedRoutes.add(input.route.name);
    const message = formatPayloadBudgetReport({
      route: input.route.name,
      path: input.route.path,
      total,
      limit: bytes,
      measurement,
      keys: largestPayloadKeys(input.payload),
    });

    if (mode === "error") console.error(`[warlock:web] ${message}`);
    else console.warn(`[warlock:web] ${message}`);
  } catch (error) {
    reportedRoutes.add(input.route.name);
    console.warn(
      `[warlock:web] Could not measure the inline payload of route ${JSON.stringify(input.route.name)}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
