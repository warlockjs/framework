/**
 * A request id is tracked only while its response is open: closing the
 * response releases it, and the tracking map does not keep finished requests.
 */
import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { Request } from "./request";
import { Response } from "./response";

function incoming(requestId: string) {
  const raw = Object.assign(new EventEmitter(), { writableEnded: false, destroyed: false });
  const response = new Response();

  response.baseResponse = { raw } as never;

  const request = new Request();

  request.response = response;
  request.setRequest({
    method: "GET",
    url: "/x",
    headers: { "x-request-id": requestId },
    query: {},
    params: {},
  } as never);

  return { request, raw };
}

function inFlightCount(): number {
  return (Request as unknown as { inFlightIds: Map<string, Request> }).inFlightIds.size;
}

describe("request id release on response close", () => {
  it("frees the id when the response closes", () => {
    const first = incoming("release-id-1");

    expect(incoming("release-id-1").request.id).not.toBe("release-id-1");

    first.raw.emit("close");

    expect(incoming("release-id-1").request.id).toBe("release-id-1");
  });

  it("removes the entry on close, so finished requests are not kept", () => {
    const before = inFlightCount();
    const opened = Array.from({ length: 20 }, (_, index) => incoming(`release-many-${index}`));

    expect(inFlightCount()).toBe(before + 20);

    for (const { raw } of opened) raw.emit("close");

    expect(inFlightCount()).toBe(before);
  });

  it("a late close of an old request does not free an id a newer request now owns", () => {
    const first = incoming("release-id-3");

    first.raw.writableEnded = true;

    const second = incoming("release-id-3");

    expect(second.request.id).toBe("release-id-3");

    first.raw.emit("close");

    expect(incoming("release-id-3").request.id).not.toBe("release-id-3");
  });
});
