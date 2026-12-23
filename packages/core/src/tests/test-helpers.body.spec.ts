import http from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestRequestClient, type TestRequestClient } from "./test-helpers";

let server: http.Server;
let client: TestRequestClient;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/keep-body") {
      req.resume();
      res.writeHead(307, { location: "/echo" });
      res.end();
      return;
    }

    const chunks: Buffer[] = [];

    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      res.end(
        JSON.stringify({
          contentType: req.headers["content-type"] ?? null,
          body: Buffer.concat(chunks).toString(),
        }),
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  client = createTestRequestClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

type Echo = { contentType: string | null; body: string };

const echo = async (response: Promise<Response>) => (await (await response).json()) as Echo;

const stream = (text: string) => new Blob([text]).stream();

function form() {
  const data = new FormData();
  data.append("pageUrl", "/world");
  return data;
}

describe("request helpers: bodies that are not JSON", () => {
  it.each(["post", "put", "patch"] as const)("%s sends FormData as multipart", async (method) => {
    const sent = await echo(client[method]("/echo", form()));

    expect(sent.contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(sent.body).toContain('name="pageUrl"');
    expect(sent.body).toContain("/world");
  });

  it.each([
    ["Blob", () => new Blob(["hi"], { type: "text/csv" }), "text/csv"],
    [
      "URLSearchParams",
      () => new URLSearchParams({ a: "hi" }),
      "application/x-www-form-urlencoded;charset=UTF-8",
    ],
    ["ArrayBuffer", () => new TextEncoder().encode("hi").buffer, null],
    ["typed array", () => new TextEncoder().encode("hi"), null],
    ["Buffer", () => Buffer.from("hi"), null],
    ["ReadableStream", () => stream("hi"), null],
    ["Node stream", () => Readable.from([Buffer.from("hi")]), null],
  ])("sends a %s unchanged", async (_name, body, contentType) => {
    const sent = await echo(client.post("/echo", body()));

    expect(sent.contentType).toBe(contentType);
    expect(sent.body).toContain("hi");
  });

  it("keeps a content type the caller set", async () => {
    const sent = await echo(
      client.post("/echo", stream("hi"), { headers: { "content-type": "text/plain" } }),
    );

    expect(sent).toEqual({ contentType: "text/plain", body: "hi" });
  });

  it("sends a stream passed as options.body to delete", async () => {
    const sent = await echo(client.delete("/echo", { body: stream("hi") }));

    expect(sent.body).toBe("hi");
  });

  it("sends FormData and streams to a named host", async () => {
    const upload = await echo(client.post("/echo", form(), { host: "admin.localhost" }));
    const streamed = await echo(
      client.post("/keep-body", stream("hi"), { host: "admin.localhost" }),
    );

    expect(upload.contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(upload.body).toContain("/world");
    expect(streamed.body).toBe("hi");
  });

  it("still sends a string and a plain object as JSON", async () => {
    expect(await echo(client.post("/echo", "hi"))).toEqual({
      contentType: "application/json",
      body: '"hi"',
    });
    expect(await echo(client.post("/echo", { a: 1 }))).toEqual({
      contentType: "application/json",
      body: '{"a":1}',
    });
  });
});
