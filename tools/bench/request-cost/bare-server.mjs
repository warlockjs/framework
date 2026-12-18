// Bare Fastify doing the same work as the bench app's routes (public file, JSON, cached page, uncached page),
// with the app's own React and the Fastify copy that the app's @warlock.js/core resolves.
// Started by run.mjs; listens on 127.0.0.1 only.
// Usage: node bare-server.mjs <port> <app root>
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import zlib from "node:zlib";

const [, , port, appRoot] = process.argv;
const core = createRequire(
  realpathSync(path.join(appRoot, "node_modules/@warlock.js/core/package.json")),
);
const appRequire = createRequire(path.join(appRoot, "package.json"));
const fastify = core("fastify")({ logger: false });
const React = appRequire("react");
const { renderToString } = appRequire("react-dom/server");

const body = {
  id: 42,
  title: "A post about monitors",
  tags: ["a", "b", "c", "d"],
  author: { id: 7, name: "Ann", email: "ann@example.com" },
  comments: Array.from({ length: 6 }, (_, index) => ({
    id: index,
    text: "A comment with some words in it",
    likes: index * 3,
  })),
};

let html = Buffer.from("<!doctype html><p>not set</p>");
let htmlBr = zlib.brotliCompressSync(html);

const rows = Array.from({ length: 40 }, (_, index) => index);
const BenchPage = () =>
  React.createElement(
    "main",
    null,
    React.createElement("h1", null, "Bench page"),
    React.createElement(
      "ul",
      null,
      rows.map((row) =>
        React.createElement(
          "li",
          { key: row },
          `Row ${row}: some ordinary text that a content page would show.`,
        ),
      ),
    ),
  );

await fastify.register(core("@fastify/static"), {
  root: path.join(appRoot, "public"),
  prefix: "/",
});
fastify.addContentTypeParser("*", { parseAs: "buffer" }, (_req, buf, done) => done(null, buf));
fastify.get("/__ready", async () => "ok");
fastify.post("/__html", async (request) => {
  html = request.body;
  htmlBr = zlib.brotliCompressSync(html);
  return "ok";
});
fastify.get("/api/bench/json", async () => ({ data: body }));
fastify.get("/bench/cached", async (request, reply) => {
  reply.type("text/html; charset=utf-8");
  if (/\bbr\b/.test(request.headers["accept-encoding"] ?? "")) {
    reply.header("content-encoding", "br");
    return htmlBr;
  }
  return html;
});
fastify.get("/bench/plain", async (_request, reply) => {
  reply.type("text/html; charset=utf-8");
  return `<!doctype html><html lang="en"><head><title>Bench plain</title></head><body>${renderToString(React.createElement(BenchPage))}</body></html>`;
});

await fastify.listen({ port: Number(port), host: "127.0.0.1" });
