import { describe, expect, it } from "vitest";
import { Request } from "./request";

function requestFor(url: string): Request {
  const request = new Request();

  request.baseRequest = { url, headers: {} } as never;

  return request;
}

describe("Request.path", () => {
  it("drops the query string and keeps url unchanged", () => {
    const request = requestFor("/settings?locale=en");

    expect(request.path).toBe("/settings");
    expect(request.url).toBe("/settings?locale=en");
  });

  it("drops a hash", () => {
    expect(requestFor("/settings#top").path).toBe("/settings");
    expect(requestFor("/settings?a=1#top").path).toBe("/settings");
  });

  it("keeps the root path", () => {
    expect(requestFor("/").path).toBe("/");
    expect(requestFor("/?x=1").path).toBe("/");
    expect(requestFor("/?x=1").url).toBe("/?x=1");
  });

  it("reads an empty url as the root path", () => {
    expect(requestFor("").path).toBe("/");
  });
});
