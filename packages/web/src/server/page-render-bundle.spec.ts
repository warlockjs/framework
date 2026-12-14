import { expect, it, vi } from "vitest";
import { markNonHydrating } from "./page-render-bundle";

it("exposes the non-hydrating marker to a separately evaluated document component", async () => {
  const payload = markNonHydrating({ name: "article" });

  vi.resetModules();
  const { isNonHydrating } = await import("./page-render-bundle");

  expect(isNonHydrating(payload)).toBe(true);
  expect(isNonHydrating({ ...payload })).toBe(false);
  expect(JSON.stringify(payload)).toBe('{"name":"article"}');
});
