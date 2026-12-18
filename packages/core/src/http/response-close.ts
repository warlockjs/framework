/**
 * One `close` listener per response, shared by every core feature that must
 * run when the response is done (request id release, the request summary line,
 * connection draining).
 *
 * Node warns (`MaxListenersExceededWarning`) at the 11th `close` listener on a
 * response, and Fastify, `@fastify/multipart` and app plugins already add
 * several of their own. Each core feature adding its own listener would eat
 * that budget on every request, so they register a callback here instead and
 * the response carries a single listener for all of them.
 */

/** What a response must offer: Node's `ServerResponse` and `Http2ServerResponse` both do. */
export type CloseEmitter = {
  once?: (event: "close", listener: () => void) => unknown;
};

const callbacksByResponse = new WeakMap<object, Array<() => void>>();

/**
 * Run `callback` once when `response` closes. A throwing callback never stops
 * the others. A response without `once` (a test double) is ignored, as is a
 * response that has already closed (its `close` never fires again).
 */
export function onResponseClose(response: CloseEmitter | undefined, callback: () => void): void {
  if (!response || typeof response.once !== "function") return;

  const pending = callbacksByResponse.get(response);

  if (pending) {
    pending.push(callback);

    return;
  }

  const callbacks = [callback];

  callbacksByResponse.set(response, callbacks);

  response.once("close", () => {
    callbacksByResponse.delete(response);

    for (const run of callbacks) {
      try {
        run();
      } catch {
        // One feature's cleanup must not skip the others.
      }
    }
  });
}
