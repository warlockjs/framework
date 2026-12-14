import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request } from "@warlock.js/core";
import { parse, stringify } from "devalue";
import type { HydrationDocumentPayloadSource } from "../hydration-payload";
import {
  isPageRefreshKeys,
  isPageRefreshRevision,
  PAGE_REFRESH_HEADER,
  PAGE_REFRESH_REVISION_HEADER,
  PAGE_REFRESH_UNCHANGED,
  type PageRefreshOptions,
} from "../page-refresh";
import { navigationHydrationPayload } from "./build-hydration-payload";

export type PageRefreshSetup = { options: PageRefreshOptions; generation: string };
export type PreparedPageRefresh = {
  revision: string;
  payload: HydrationDocumentPayloadSource;
  body: string;
  options: PageRefreshOptions;
};

let revisionKey: Buffer | undefined;
const moduleGenerations = new WeakMap<object, number>();
let moduleGeneration = 0;

/** Replaced server modules and restarted processes force a fresh baseline. */
export function pageRefreshGeneration(modules: readonly unknown[]): string {
  return modules
    .map((module) => {
      if (module === null || typeof module !== "object") return 0;
      const current = moduleGenerations.get(module);
      if (current !== undefined) return current;
      moduleGeneration += 1;
      moduleGenerations.set(module, moduleGeneration);
      return moduleGeneration;
    })
    .join(",");
}

function digest(namespace: string, value: string): string {
  revisionKey ??= randomBytes(32);
  return createHmac("sha256", revisionKey)
    .update(namespace)
    .update("\0")
    .update(value)
    .digest("base64url");
}

function sameDigest(left: string | undefined, right: string | undefined): boolean {
  return (
    left !== undefined &&
    right !== undefined &&
    left.length === right.length &&
    timingSafeEqual(Buffer.from(left, "ascii"), Buffer.from(right, "ascii"))
  );
}

function plainPageData(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype
  );
}

/**
 * Separate the changeable top-level values from the rest of the payload.
 * devalue visits each object once per call. Seeing an object in two calls
 * means the wire graph crosses a boundary a partial response could sever.
 */
function partitionDigests(
  payload: HydrationDocumentPayloadSource,
  keys: readonly string[],
  scope: string,
): string[] {
  const { pageData } = payload;
  if (!plainPageData(pageData)) return [];

  const selected = new Set(keys);
  const pageKeys = Object.keys(pageData);
  const retained = Object.fromEntries(
    Object.entries(pageData).filter(([key]) => !selected.has(key)),
  );
  const objects = new WeakSet<object>();
  let independent = true;
  const reducers = {
    observe(value: unknown) {
      if (typeof value !== "object" || value === null) return;
      if (value === pageData || objects.has(value)) independent = false;
      objects.add(value);
    },
  };
  const retainedText = stringify([pageKeys, { ...payload, pageData: retained }], reducers);
  const hashes = keys.map((key) => digest(scope, stringify(pageData[key], reducers)));
  return independent ? [digest(scope, retainedText), ...hashes] : [];
}

/**
 * Bind the revision to the exact request and complete navigation payload.
 * Only opaque digests travel to the browser. The server keeps no payloads.
 */
export function preparePageRefresh(
  original: HydrationDocumentPayloadSource,
  request: Request,
  setup: PageRefreshSetup,
): PreparedPageRefresh | undefined {
  if (request.method !== "GET" || original.deferred !== undefined) return undefined;
  if (original.errorPage !== undefined || original.actionData !== undefined) return undefined;
  if (request.locals.authDerived === true && original.session === undefined) return undefined;

  const scope = digest(
    "scope",
    JSON.stringify([
      setup.generation,
      setup.options,
      request.protocol,
      request.hostname,
      request.header("host"),
      request.originalUrl,
      request.site?.key,
      request.header("authorization"),
      request.header("cookie"),
      original.document?.hydrationClientModuleUrl,
    ]),
  );
  try {
    const navigationPayload = navigationHydrationPayload(original);
    const body = stringify(navigationPayload);
    const full = digest(scope, body);
    // Work from the actual response bytes for partials so serialization
    // observes the exact same values and graph for the baseline and patch.
    const payload =
      setup.options.keys === undefined
        ? navigationPayload
        : (parse(body) as HydrationDocumentPayloadSource);
    const parts =
      setup.options.keys === undefined ? [] : partitionDigests(payload, setup.options.keys, scope);
    const unsigned = ["1", scope, full, ...parts].join(".");
    return {
      payload,
      body,
      options: setup.options,
      revision: `${unsigned}.${digest("revision", unsigned)}`,
    };
  } catch {
    // Let the ordinary response path report any real serialization failure.
    return undefined;
  }
}

export function selectPageRefresh(
  request: Request,
  prepared: PreparedPageRefresh,
):
  | { type: "unchanged" }
  | { type: "partial"; base: string; data: Record<string, unknown> }
  | undefined {
  const { options } = prepared;
  const previous = request.header(PAGE_REFRESH_REVISION_HEADER);
  if (!isPageRefreshRevision(previous)) return undefined;

  const askedFor = request.header(PAGE_REFRESH_HEADER);
  if (askedFor === PAGE_REFRESH_UNCHANGED) {
    if (options.unchanged === true && sameDigest(previous, prepared.revision)) {
      return { type: "unchanged" };
    }

    return undefined;
  }

  if (typeof askedFor !== "string" || !askedFor.startsWith("keys=")) return undefined;
  const keys = askedFor.slice(5).split(",");
  const allowed = options.keys;
  const { pageData } = prepared.payload;
  if (!isPageRefreshKeys(keys) || allowed === undefined || !plainPageData(pageData))
    return undefined;
  if (keys.some((key) => !allowed.includes(key) || !Object.hasOwn(pageData, key))) return undefined;

  const baseline = previous.split(".");
  const signature = baseline.pop();
  if (signature === undefined || !sameDigest(signature, digest("revision", baseline.join("."))))
    return undefined;
  const [, priorScope, , priorRetained, ...priorKeys] = baseline;
  const [, currentScope, , currentRetained, ...currentKeys] = prepared.revision.split(".");
  currentKeys.pop();
  if (priorKeys.length !== allowed.length || currentKeys.length !== allowed.length)
    return undefined;

  // The URL/identity scope, everything outside the opt-in keys and every key
  // the caller wants to retain must match the browser's exact baseline.
  if (!sameDigest(priorScope, currentScope) || !sameDigest(priorRetained, currentRetained))
    return undefined;
  if (
    allowed.some(
      (key, index) => !keys.includes(key) && !sameDigest(priorKeys[index], currentKeys[index]),
    )
  ) {
    return undefined;
  }

  return {
    type: "partial",
    base: signature,
    data: Object.fromEntries(keys.map((key) => [key, pageData[key]])),
  };
}
