import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { router } from "./router";

const sourceFile = "router-already-sent.spec";

/** A Fastify instance whose log lines are collected instead of written. */
function serverWithLog() {
  const lines: string[] = [];
  const server = Fastify({
    logger: {
      level: "warn",
      stream: { write: (line: string) => void lines.push(line) },
    },
  });

  return { server, lines };
}

describe("router: a route that already answered", () => {
  let server: FastifyInstance | undefined;

  afterEach(async () => {
    await server?.close();
    router.removeRoutesBySourceFile(sourceFile);
  });

  for (const mode of ["production", "dev"] as const) {
    it(`does not make Fastify build an already-sent error in ${mode}`, async () => {
      await router.withSourceFile(sourceFile, async () => {
        router.get("/answered", async ({ response }) => response.success({ ok: true }));
        router.get("/returned", async () => ({ value: 1 }));
      });

      const created = serverWithLog();

      server = created.server;

      if (mode === "dev") router.scanDevServer(server);
      else router.scan(server);

      await server.ready();

      const answered = await server.inject({ method: "GET", url: "/answered" });
      const returned = await server.inject({ method: "GET", url: "/returned" });

      expect(answered.statusCode).toBe(200);
      expect(answered.json()).toMatchObject({ ok: true });
      expect(returned.statusCode).toBe(200);
      expect(returned.json()).toMatchObject({ value: 1 });
      expect(created.lines.filter((line) => line.includes("FST_ERR_REP_ALREADY_SENT"))).toEqual([]);
    });
  }
});
