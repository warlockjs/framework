import { parse } from "devalue";
import { recordPageRefreshBaseline } from "./client/page-refresh-baseline";
import { isLivePageOptions } from "./live-page-data";
import {
  PAYLOAD_SCRIPT_ID,
  type HydrationDocumentPayloadSource,
} from "./components/document-context";

export type { HydrationDocumentPayloadSource } from "./components/document-context";
export type {
  ErrorPageProps,
  SerializedErrorPageProps,
  SerializedPageError,
} from "./components/document-context";

/**
 * Exported so a payload-shape assertion can be written against the contract
 * itself. A spec that hardcodes its own copy of this list silently becomes a
 * claim about a PAST revision — that is exactly how the rev. 3 keys landed with
 * two specs still asserting the rev. 2 shape.
 */
export const REQUIRED_PAYLOAD_KEYS = [
  "appData",
  "layoutData",
  "pageData",
  "shared",
  "name",
  "locale",
  "translations",
] as const;

const ABSENT_PAYLOAD_MESSAGE =
  `Warlock hydration payload is absent: #${PAYLOAD_SCRIPT_ID}, owned by ` +
  "web/src/components/document-context.ts, was not found.";
const MALFORMED_PAYLOAD_MESSAGE = `Warlock hydration payload was found at #${PAYLOAD_SCRIPT_ID} but could not be read.`;

function malformedPayload(): never {
  throw new Error(MALFORMED_PAYLOAD_MESSAGE);
}

/**
 * The keys that are allowed to be ABSENT but not allowed to be wrong.
 *
 * `metadata`, `params` and `errorPage` are optional because the server is right
 * always produce them — a page with no `metadata` export resolves none, and a
 * older payload carries none of these additions. Failing a whole page over an
 * absent accessor would turn a compatible payload into a blank screen, so
 * absence is accepted.
 *
 * Present-but-not-an-object is a different claim entirely: it means something
 * produced a payload with these names meaning something else, and every reader
 * downstream would then be indexing a string. That is MALFORMED under the same
 * rule the required keys live by, so it throws. Arrays included — `typeof []`
 * is `"object"`, and an array of params is not params.
 */
export const OPTIONAL_OBJECT_PAYLOAD_KEYS = [
  "document",
  "metadata",
  "params",
  "errorPage",
  "actionData",
  "session",
] as const;

function isPlainObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const FORBIDDEN_SCOPED_TRANSLATION_KEYS = new Set(["__proto__", "prototype", "constructor"]);

/**
 * Scoped translations become an immutable client-side dictionary. Validate
 * their complete tree at the wire boundary so a malformed nested value cannot
 * throw during a provider render. The active-path set rejects devalue cycles
 * while still allowing an ordinary repeated object at independent branches.
 */
function isScopedTranslationTree(value: unknown, ancestors = new WeakSet<object>()): boolean {
  if (!isPlainObject(value)) return false;

  const record = value as Record<string, unknown>;
  const prototype = Object.getPrototypeOf(record);
  if (prototype !== Object.prototype && prototype !== null) return false;
  if (ancestors.has(record)) return false;

  ancestors.add(record);

  for (const key of Object.keys(record)) {
    if (FORBIDDEN_SCOPED_TRANSLATION_KEYS.has(key)) return false;

    const entry = record[key];
    if (typeof entry !== "string" && !isScopedTranslationTree(entry, ancestors)) {
      return false;
    }
  }

  ancestors.delete(record);

  return true;
}

function hasExactStringKeys(
  value: Record<PropertyKey, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const allowed = new Set([...required, ...optional]);
  const keys = Reflect.ownKeys(value);

  return (
    required.every((key) => Object.prototype.hasOwnProperty.call(value, key)) &&
    keys.every((key) => typeof key === "string" && allowed.has(key))
  );
}

/**
 * Validate the explicit serialization boundary, not an `Error` instance.
 * `JSON.stringify(new Error("boom"))` is normally `{}` because its useful
 * fields are non-enumerable; accepting that would hydrate an error page with a
 * different contract from the one the server rendered.
 */
function requireErrorPagePayload(value: unknown): void {
  if (!isPlainObject(value)) malformedPayload();

  const errorPage = value as Record<PropertyKey, unknown>;

  // `debug` (the development error details) rides along outside production.
  if (!hasExactStringKeys(errorPage, ["error", "status"], ["debug"])) malformedPayload();
  if (!isPlainObject(errorPage.error)) malformedPayload();
  if (errorPage.debug !== undefined && !isPlainObject(errorPage.debug)) malformedPayload();

  const error = errorPage.error as Record<PropertyKey, unknown>;

  // `errorCode` (production correlation id) and `errors` (sanitized page
  // validation issues) are what `serializePageError` really sends; anything
  // else is still refused.
  if (!hasExactStringKeys(error, ["name", "message"], ["stack", "errorCode", "errors"])) {
    malformedPayload();
  }
  if (typeof error.name !== "string" || typeof error.message !== "string") {
    malformedPayload();
  }
  if (error.stack !== undefined && typeof error.stack !== "string") malformedPayload();
  if (error.errorCode !== undefined && typeof error.errorCode !== "string") malformedPayload();
  if (error.errors !== undefined) requireValidationIssues(error.errors);

  // An error page carries the status the server answered with: a 4xx from a
  // thrown `HttpError` or a failed page validation, or a 5xx.
  if (
    typeof errorPage.status !== "number" ||
    !Number.isInteger(errorPage.status) ||
    errorPage.status < 400 ||
    errorPage.status > 599
  ) {
    malformedPayload();
  }
}

/** Each page-validation issue is exactly `{ input, type, error }`, all strings. */
function requireValidationIssues(value: unknown): void {
  if (!Array.isArray(value)) malformedPayload();

  for (const issue of value as unknown[]) {
    if (!isPlainObject(issue)) malformedPayload();

    const record = issue as Record<PropertyKey, unknown>;

    if (!hasExactStringKeys(record, ["input", "type", "error"])) malformedPayload();
    if (
      typeof record.input !== "string" ||
      typeof record.type !== "string" ||
      typeof record.error !== "string"
    ) {
      malformedPayload();
    }
  }
}

/**
 * The shared-table reference a scoped payload may carry: a non-empty URL and
 * hash, the groups it provides, and an optional development flag.
 */
function isTranslationAssets(value: unknown): boolean {
  if (!isPlainObject(value)) return false;

  const record = value as Record<string, unknown>;

  if (typeof record.url !== "string" || record.url.length === 0) return false;
  if (typeof record.hash !== "string" || record.hash.length === 0) return false;
  if (!Array.isArray(record.groups) || !record.groups.every((group) => typeof group === "string")) {
    return false;
  }

  if (
    record.latest !== undefined &&
    (typeof record.latest !== "string" || record.latest.length === 0)
  ) {
    return false;
  }

  return record.development === undefined || typeof record.development === "boolean";
}

/**
 * The single runtime gate for hydration payloads, regardless of whether they
 * arrived in the document or through a navigation data response.
 */
export function isHydrationPayload(value: unknown): value is HydrationDocumentPayloadSource {
  if (!isPlainObject(value)) return false;
  const live = (value as Record<string, unknown>).live;
  if (live !== undefined && !isLivePageOptions(live)) return false;

  for (const key of REQUIRED_PAYLOAD_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) return false;
  }

  if (typeof (value as Record<string, unknown>).name !== "string") return false;
  const locale = (value as Record<string, unknown>).locale;
  if (typeof locale !== "string" || locale.length === 0) return false;

  if (!isPlainObject((value as Record<string, unknown>).translations)) return false;

  const translationMode = (value as Record<string, unknown>).translationMode;
  if (translationMode !== undefined && translationMode !== "scoped") return false;
  if (
    translationMode === "scoped" &&
    !isScopedTranslationTree((value as Record<string, unknown>).translations)
  ) {
    return false;
  }

  const translationAssets = (value as Record<string, unknown>).translationAssets;
  if (translationAssets !== undefined && !isTranslationAssets(translationAssets)) return false;

  for (const key of OPTIONAL_OBJECT_PAYLOAD_KEYS) {
    const optional = (value as Record<string, unknown>)[key];

    if (optional !== undefined && !isPlainObject(optional)) return false;
  }

  const errorPage = (value as Record<string, unknown>).errorPage;
  if (errorPage !== undefined) {
    try {
      requireErrorPagePayload(errorPage);
    } catch {
      return false;
    }
  }

  return true;
}

/**
 * Read the fixed payload script without changing the server-rendered root.
 *
 * Extra fields are ignored. The gate owns the SEVEN required keys — absent or
 * malformed, both throw — plus a shape check on the three optional ones
 * ({@link OPTIONAL_OBJECT_PAYLOAD_KEYS}); it deliberately does not require
 * those to be present. `errorPage`, when present, is additionally validated as
 * one atomic `{ error, status }` selection with a serialized error and a
 * 4xx or 5xx status.
 */
export function readHydrationPayload(documentNode: Document): HydrationDocumentPayloadSource {
  const element = documentNode.getElementById(PAYLOAD_SCRIPT_ID);

  if (element === null) throw new Error(ABSENT_PAYLOAD_MESSAGE);

  let parsed: unknown;

  try {
    // devalue is the page-data wire format (standing ruling): this is what
    // lets Date/Map/Set/BigInt/undefined and repeated or cyclic references
    // survive the trip a plain `JSON.parse` would have flattened or thrown on.
    parsed = parse(element.textContent ?? "");
  } catch {
    malformedPayload();
  }

  if (!isHydrationPayload(parsed)) malformedPayload();

  recordPageRefreshBaseline(parsed);
  return parsed;
}
