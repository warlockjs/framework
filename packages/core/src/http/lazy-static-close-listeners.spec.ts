/**
 * A `public/` file response must stay well under Node's limit of 10 `close`
 * listeners per response: the 11th makes Node print `MaxListenersExceededWarning`
 * on every file request (5.75.0 did, for fonts, images and favicons alike).
 */
import config from "@mongez/config";
import Fastify, { type FastifyInstance } from "fastify";
import http from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerLazyStatic } from "./lazy-static";
import { Request } from "./request";
import { armRequestSummary } from "./request-phase-log";
import { resetRequestSettingsForTests } from "./request-settings";
import { Response } from "./response";
import { trackConnectionsForDrain } from "./server";

/** The most `close` listeners a file response may carry; Node warns above 10. */
const LISTENER_BUDGET = 6;

const FILES = ["font.woff2", "logo.webp", "favicon.ico"];

let server: FastifyInstance | undefined;
let root = "";
let closeCounts: number[] = [];
let warnings: Error[] = [];

const originalEmit = http.ServerResponse.prototype.emit;
const onWarning = (warning: Error) => warnings.push(warning);

function get(port: number, file: string): Promise<number> {
  return new Promise((resolve, reject) => {
    http
      .get(
        {
          host: "127.0.0.1",
          port,
          path: `/public/${file}`,
          headers: { "accept-encoding": "br, gzip" },
          agent: false,
        },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode ?? 0));
        },
      )
      .on("error", reject);
  });
}

beforeEach(() => {
  config.set("http", { log: true });
  resetRequestSettingsForTests();
  closeCounts = [];
  warnings = [];
  process.on("warning", onWarning);
  // listeners on the response at the moment it closes
  http.ServerResponse.prototype.emit = function (
    this: http.ServerResponse,
    event: string,
    ...args: unknown[]
  ) {
    if (event === "close") closeCounts.push(this.listenerCount("close"));

    return originalEmit.call(this, event, ...(args as unknown as []));
  } as typeof originalEmit;
  root = mkdtempSync(path.join(tmpdir(), "warlock-close-listeners-"));

  for (const file of FILES) writeFileSync(path.join(root, file), "x".repeat(2048));
});

afterEach(async () => {
  process.off("warning", onWarning);
  http.ServerResponse.prototype.emit = originalEmit;
  config.set("http", undefined);
  resetRequestSettingsForTests();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

describe("public file responses and the close listener budget", () => {
  it.each(FILES)(
    "%s (Accept-Encoding: br, gzip) stays within the listener budget without a warning",
    async (file) => {
      server = Fastify();
      trackConnectionsForDrain(server.server);
      // What the router does for every request: claim the request id and arm the summary line.
      server.addHook("onRequest", async (fastifyRequest, reply) => {
        const request = new Request();
        const response = new Response();

        response.setResponse(reply);
        response.request = request;
        request.response = response;
        request.setRequest(fastifyRequest);
        armRequestSummary(request);
      });
      // A plugin that adds one close listener per request, like @fastify/multipart 10.1.10.
      server.addHook("onRequest", async (_request, reply) => {
        reply.raw.once("close", () => undefined);
      });
      registerLazyStatic(server, { root, prefix: "/public/" });
      await server.listen({ host: "127.0.0.1", port: 0 });

      const port = (server.server.address() as { port: number }).port;

      // the first request initializes the static plugin, the rest take the ready path
      for (let index = 0; index < 3; index++) expect(await get(port, file)).toBe(200);

      // process warnings are emitted on the next tick
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(closeCounts).toHaveLength(3);
      for (const count of closeCounts) expect(count).toBeLessThanOrEqual(LISTENER_BUDGET);
      expect(warnings.filter((warning) => warning.name === "MaxListenersExceededWarning")).toEqual(
        [],
      );
    },
  );
});
