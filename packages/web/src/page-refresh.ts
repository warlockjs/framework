/** Transport options for refreshing a page after its loaders run. */
export type PageRefreshOptions = {
  /** Top-level page data keys eligible for `refresh({ keys })`. */
  readonly keys?: readonly string[];
  /** Acknowledge identical background responses for a page with live data. */
  readonly unchanged?: boolean;
};

export const PAGE_REFRESH_HEADER = "x-warlock-refresh";
export const PAGE_REFRESH_BASE_HEADER = "x-warlock-refresh-base";
export const PAGE_REFRESH_REVISION_HEADER = "x-warlock-refresh-revision";
export const PAGE_REFRESH_UNCHANGED = "unchanged";
export const PAGE_REFRESH_PARTIAL = "partial";

const KEY = /^[A-Za-z0-9_$-]{1,64}$(?!\s)/;
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const REVISION = /^1(?:\.[A-Za-z0-9_-]{43}){3,20}$(?!\s)/;

export function isPageRefreshRevision(value: unknown): value is string {
  return typeof value === "string" && value.length <= 882 && REVISION.test(value);
}

/** The final, authenticated component of a validated revision. */
export function pageRefreshSignature(revision: string): string {
  return revision.slice(revision.lastIndexOf(".") + 1);
}

export function isPageRefreshKeys(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 16 &&
    new Set(value).size === value.length &&
    Array.from(value).every(
      (key) => typeof key === "string" && KEY.test(key) && !RESERVED_KEYS.has(key),
    )
  );
}

export function isPageRefreshOptions(value: unknown): value is PageRefreshOptions {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const options = value as Record<string, unknown>;

  return (
    Object.keys(options).every((key) => key === "keys" || key === "unchanged") &&
    (options.unchanged === undefined || typeof options.unchanged === "boolean") &&
    (options.keys === undefined || isPageRefreshKeys(options.keys)) &&
    (options.keys !== undefined || options.unchanged === true)
  );
}
