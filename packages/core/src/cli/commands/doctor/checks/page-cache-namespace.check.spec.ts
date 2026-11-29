import { afterEach, describe, expect, it } from "vitest";
import type { DoctorBootContext } from "../check.types";
import { pageCacheNamespaceCheck } from "./page-cache-namespace.check";

const slot = Symbol.for("warlock.web.pageCacheBoot");
const bootContext = {} as DoctorBootContext;

function setState(state: unknown): void {
  (globalThis as Record<symbol, unknown>)[slot] = state;
}

afterEach(() => setState(undefined));

describe("doctor page-cache check", () => {
  it("is silent when web recorded nothing", async () => {
    expect(await pageCacheNamespaceCheck.run(bootContext)).toBeUndefined();
  });

  it("is silent when the slot holds another shape", async () => {
    setState({ problem: "no namespace" });

    expect(await pageCacheNamespaceCheck.run(bootContext)).toBeUndefined();
  });

  it("is silent when no route uses serverCache", async () => {
    setState({ serverCacheRoutes: 0, problem: "x" });

    expect(await pageCacheNamespaceCheck.run(bootContext)).toBeUndefined();
  });

  it("warns, naming the fix, when the namespace does not resolve", async () => {
    setState({ serverCacheRoutes: 2, problem: "no namespace" });

    const result = await pageCacheNamespaceCheck.run(bootContext);

    expect(result?.status).toBe("warn");
    expect(result?.detail).toContain("PAGE_CACHE_NAMESPACE");
  });

  it("is ok when the namespace resolves", async () => {
    setState({ serverCacheRoutes: 1, problem: undefined });

    expect((await pageCacheNamespaceCheck.run(bootContext))?.status).toBe("ok");
  });
});
