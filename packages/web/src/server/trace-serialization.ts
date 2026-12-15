import {
  buildTracingContext,
  dispatchPhase,
  isTracingEnabled,
  type Request,
} from "@warlock.js/core";

/** Time the wire serializer without collecting response content. */
export function traceSerialization(request: Request, serialize: () => string) {
  if (!isTracingEnabled()) return serialize();
  const start = performance.now();
  const body = serialize();
  dispatchPhase(buildTracingContext(request), {
    name: "payload.serialize",
    startedAt: performance.timeOrigin + start,
    durationMs: performance.now() - start,
    attrs: { bytes: Buffer.byteLength(body) },
  });
  return body;
}
