import type { FastifyInstance } from "./server";

/** Private build process bridge. HTTP input cannot activate this mode. */
const slot = Symbol.for("warlock.web.prerender");
export function prerenderTarget() {
  return (
    globalThis as typeof globalThis & { [slot]?: { server?: FastifyInstance; https?: boolean } }
  )[slot];
}
