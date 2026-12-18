import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearPositionalHandlerSuspects,
  inspectHandlerSignature,
  listPositionalHandlerSuspects,
  looksLikePositionalHandler,
} from "./positional-handler-diagnostics";
import { router } from "./router";
import type { RequestHandler } from "./types";

const route = { method: "GET" as const, path: "/", sourceFile: "src/app/routes.ts" };

describe("positional handler diagnostics", () => {
  beforeEach(() => {
    clearPositionalHandlerSuspects();
    Reflect.set(router, "routes", []);
  });

  afterEach(() => {
    clearPositionalHandlerSuspects();
    Reflect.set(router, "routes", []);
  });

  it("flags a v4-style user handler", () => {
    inspectHandlerSignature((request: unknown, response: unknown) => [request, response], route);

    expect(listPositionalHandlerSuspects()).toHaveLength(1);
  });

  it("does not flag a page route whose framework-built handler takes two parameters", () => {
    const pageHandler = (context: unknown, fallback: unknown) => [context, fallback];

    expect(looksLikePositionalHandler(pageHandler)).toBe(true);

    inspectHandlerSignature(pageHandler, { ...route, isPage: true });

    expect(listPositionalHandlerSuspects()).toEqual([]);
  });

  it("does not flag a route installed with isPage: true through the router", () => {
    const pageHandler = ((context: unknown, fallback: unknown) => [
      context,
      fallback,
    ]) as unknown as RequestHandler;

    router.get("/about", pageHandler, { isPage: true });

    expect(listPositionalHandlerSuspects()).toEqual([]);
  });

  it("still flags the same handler on an ordinary route through the router", () => {
    const userHandler = ((request: unknown, response: unknown) => [
      request,
      response,
    ]) as unknown as RequestHandler;

    router.get("/legacy", userHandler);

    expect(listPositionalHandlerSuspects().map((suspect) => suspect.path)).toEqual(["/legacy"]);
  });
});
