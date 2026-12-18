/**
 * JSON-decoding of cookie values: a missing cookie and a plain string never
 * reach `JSON.parse` (it would only throw and be caught), JSON-looking values
 * still decode, and a malformed JSON-looking value comes back as the string.
 */
import config from "@mongez/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Request } from "./request";

function requestWithCookies(cookies: Record<string, string>) {
  const request = new Request();

  request.setRequest({
    method: "GET",
    url: "/",
    headers: {},
    query: {},
    params: {},
    cookies,
  } as never);

  return request;
}

describe("cookie value decoding", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    config.set("http", undefined);
  });

  it("returns the default for a missing cookie without calling JSON.parse", () => {
    const parse = vi.spyOn(JSON, "parse");
    const request = requestWithCookies({});

    expect(request.cookie("token")).toBeUndefined();
    expect(request.cookie("token", "fallback")).toBe("fallback");
    expect(request.cookie("count", 5)).toBe(5);
    expect(request.cookie("list", [1])).toEqual([1]);
    expect(parse).not.toHaveBeenCalled();
  });

  it("returns a plain string unchanged without calling JSON.parse", () => {
    const parse = vi.spyOn(JSON, "parse");
    const request = requestWithCookies({ name: "alice", word: "tomorrow", empty: "" });

    expect(request.cookie("name")).toBe("alice");
    expect(request.cookie("word")).toBe("tomorrow");
    expect(request.cookie("empty")).toBe("");
    expect(parse).not.toHaveBeenCalled();
  });

  it("decodes JSON cookies", () => {
    const request = requestWithCookies({
      object: '{"a":1}',
      array: "[1,2]",
      string: '"x"',
      number: "42",
      negative: "-3.5",
      yes: "true",
      no: "false",
      nothing: "null",
      spaced: " 7",
    });

    expect(request.cookie("object")).toEqual({ a: 1 });
    expect(request.cookie("array")).toEqual([1, 2]);
    expect(request.cookie("string")).toBe("x");
    expect(request.cookie("number")).toBe(42);
    expect(request.cookie("negative")).toBe(-3.5);
    expect(request.cookie("yes")).toBe(true);
    expect(request.cookie("no")).toBe(false);
    expect(request.cookie("nothing")).toBeNull();
    expect(request.cookie("spaced")).toBe(7);
  });

  it("returns a malformed JSON-looking value as the string", () => {
    const request = requestWithCookies({
      object: "{not json",
      array: "[1,",
      number: "12abc",
      word: "trueish",
    });

    expect(request.cookie("object")).toBe("{not json");
    expect(request.cookie("array")).toBe("[1,");
    expect(request.cookie("number")).toBe("12abc");
    expect(request.cookie("word")).toBe("trueish");
  });

  it("keeps the raw string when json is turned off", () => {
    const request = requestWithCookies({ object: '{"a":1}' });

    expect(request.cookie("object", undefined, { json: false })).toBe('{"a":1}');
  });
});
