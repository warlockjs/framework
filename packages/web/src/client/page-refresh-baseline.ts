import { stringify } from "devalue";
import type { HydrationDocumentPayloadSource } from "../hydration-payload";
import { isPageRefreshRevision } from "../page-refresh";

type PageRefreshBaseline = { readonly revision: string; readonly serialized: string };
const baselines = new WeakMap<HydrationDocumentPayloadSource, PageRefreshBaseline>();

/**
 * Capture the received value before application code can see it. Loader
 * data may contain mutable values such as Maps, Sets, and Dates.
 */
export function recordPageRefreshBaseline(payload: HydrationDocumentPayloadSource): boolean {
  const { refreshRevision: revision, deferred } = payload;
  if (!isPageRefreshRevision(revision) || deferred !== undefined) return false;
  try {
    baselines.set(payload, { revision, serialized: stringify(payload) });
    return true;
  } catch {
    return false;
  }
}

export function readPageRefreshBaseline(
  payload: HydrationDocumentPayloadSource,
): PageRefreshBaseline | undefined {
  return baselines.get(payload);
}

/** Whether this payload still represents the data the server sent. */
export function hasIntactPageRefreshBaseline(payload: HydrationDocumentPayloadSource): boolean {
  const baseline = baselines.get(payload);
  if (baseline === undefined) return false;
  try {
    return baseline.serialized === stringify(payload);
  } catch {
    return false;
  }
}
