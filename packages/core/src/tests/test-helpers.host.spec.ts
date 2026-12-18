import http from "node:http";
import type { AddressInfo } from "node:net";
import zlib from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestRequestClient, type TestRequestClient } from "./test-helpers";

let server: http.Server;
let client: TestRequestClient;
let origin: string;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];

    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString();

      if (req.url === "/gzip") {
        res.writeHead(200, { "content-type": "text/plain", "content-encoding": "gzip" });
        res.end(zlib.gzipSync(`host=${req.headers.host}`));
        return;
      }

      if (req.url === "/redirect") {
        res.writeHead(302, { location: "/echo" });
        res.end();
        return;
      }

      if (req.url === "/empty") {
        res.writeHead(204);
        res.end();
        return;
      }

      res.writeHead(201, {
        "content-type": "application/json",
        "set-cookie": ["a=1", "b=2"],
      });
      res.end(
        JSON.stringify({
          host: req.headers.host,
          method: req.method,
          contentType: req.headers["content-type"],
          body,
        }),
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  client = createTestRequestClient(origin);
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe("request helpers: the host option", () => {
  it("keeps the URL's own host when no host is asked for", async () => {
    const body = await (await client.get("/echo")).json();

    expect(body.host).toBe(origin.replace("http://", ""));
  });

  it("sends the Host header named by the `host` option", async () => {
    const response = await client.get("/echo", { host: "admin.localhost" });

    expect(response.status).toBe(201);
    expect((await response.json()).host).toBe("admin.localhost");
  });

  it("honours an explicit `headers.host`, and `host` wins over it", async () => {
    expect(
      (await (await client.get("/echo", { headers: { host: "shop.localhost" } })).json()).host,
    ).toBe("shop.localhost");
    expect(
      (
        await (
          await client.get("/echo", {
            host: "admin.localhost",
            headers: { host: "shop.localhost" },
          })
        ).json()
      ).host,
    ).toBe("admin.localhost");
  });

  it("sends a JSON body, its content type and the host together", async () => {
    const response = await client.post("/echo", { name: "Ada" }, { host: "admin.localhost" });
    const body = await response.json();

    expect(body).toMatchObject({
      host: "admin.localhost",
      method: "POST",
      contentType: "application/json",
      body: JSON.stringify({ name: "Ada" }),
    });
  });

  it("returns a standard Response: status, headers (every set-cookie), url, json()", async () => {
    const response = await client.get("/echo", { host: "admin.localhost" });

    expect(response).toBeInstanceOf(Response);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
    expect(response.url).toBe(`${origin}/echo`);
  });

  it("decodes a compressed body like fetch does", async () => {
    const response = await client.get("/gzip", { host: "admin.localhost" });

    expect(await response.text()).toBe("host=admin.localhost");
    expect(response.headers.get("content-encoding")).toBeNull();
  });

  it("follows a redirect with the same host, and `redirect: manual` stops at it", async () => {
    const followed = await client.get("/redirect", { host: "admin.localhost" });

    expect(followed.redirected).toBe(true);
    expect((await followed.json()).host).toBe("admin.localhost");

    const manual = await client.get("/redirect", { host: "admin.localhost", redirect: "manual" });

    expect(manual.status).toBe(302);
    expect(manual.headers.get("location")).toBe("/echo");
  });

  it("returns an empty body for a 204", async () => {
    const response = await client.get("/empty", { host: "admin.localhost" });

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
  });
});
