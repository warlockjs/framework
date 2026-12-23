/**
 * Warlock.js Test Helpers
 *
 * Utilities for testing Warlock.js applications.
 */

import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
import zlib from "node:zlib";
import { config } from "../config";
import { getHttpReadyReport } from "../http/ready-report";
import { TEST_SERVER_PORT_ENV_KEY } from "./test-server-port-channel";
import { resolveTestServerUrl } from "./worker-test-server";

/**
 * Get the test server base URL
 */
export function getTestServerUrl(): string {
  // `startHttpTestServer` publishes the port it actually bound. Test workers are
  // separate processes whose own config resolves `http.port` from `.env`, so
  // without this a suite started on an explicit port would send every request to
  // the `.env` port instead of the one the server is listening on.
  const publishedPort = process.env[TEST_SERVER_PORT_ENV_KEY];

  // Same-process fallback: a test that boots the HTTP connector directly
  // (rather than through `startHttpTestServer`'s cross-process channel) never
  // writes `TEST_SERVER_PORT_ENV_KEY`, so without this the next fallback —
  // `config.key("http.port", 2031)` — was the only source left, and it holds
  // the CONFIGURED port, not the bound one. For `http.port: 0` that is `0`,
  // producing `http://host:0` even though `HttpConnector.start()` had already
  // recorded the real bound port right here in `ready-report.ts`.
  const boundPort = getHttpReadyReport()?.port;

  // `config.key`'s default only substitutes for `undefined` — `0` is a
  // defined configured value, not an absent one — so it cannot be trusted to
  // paper over an unresolved port 0 either. `boundPort` is read first for
  // that exact reason.
  const port = publishedPort || boundPort || config.key("http.port", 2031);
  const host = config.key("http.host", "localhost");
  return `http://${host}:${port}`;
}

/**
 * Options of every request helper: the standard `fetch` options plus `host`.
 *
 * `host` is the `Host` header the server sees, for apps that route by host (one
 * site per domain). `fetch` always sends the URL's own host and drops a `Host`
 * header, so a request that sets `host` (or `headers.host`) is sent through
 * `node:http` instead; it returns the same `Response`.
 */
export type TestRequestInit = RequestInit & {
  /** The `Host` header to send, for example `"admin.localhost"`. Wins over `headers.host`. */
  host?: string;
};

/**
 * Simple HTTP request helper for test server
 * Uses native fetch - lightweight, no extra dependencies
 */
export async function testRequest(path: string, options: TestRequestInit = {}): Promise<Response> {
  return sendRequest(await resolveTestServerUrl(), path, options, false);
}

/**
 * The single place a request is actually built.
 *
 * `serializedJson` says whether THIS module turned the caller's value into a
 * JSON string. It is the only thing that justifies setting a JSON content type:
 * a `FormData` body carries a multipart boundary the runtime generates, and
 * labelling it `application/json` produces a request no server can parse.
 * A content type the caller sets explicitly is always sent as given.
 */
async function sendRequest(
  baseUrl: string | Promise<string>,
  path: string,
  options: TestRequestInit,
  serializedJson: boolean,
): Promise<Response> {
  const base = await baseUrl;
  const url = path.startsWith("/") ? `${base}${path}` : `${base}/${path}`;

  // Normalised through `Headers` rather than object-spread: `RequestInit.headers`
  // may be a record, a `Headers` instance, or a list of `[name, value]` tuples,
  // and spreading the last two silently produces an object with numeric keys —
  // the header is simply lost, with no error anywhere.
  const headers = new Headers(options.headers);

  if (serializedJson && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const { host: hostOption, ...init } = options;

  // `fetch` refuses a streaming body unless the request says it is half duplex.
  if (isStreamBody(init.body)) (init as { duplex?: "half" }).duplex = "half";

  const host = hostOption ?? headers.get("host") ?? undefined;

  if (host === undefined) return fetch(url, { ...init, headers });

  headers.delete("host");

  return sendWithHost(url, host, init, headers);
}

// fixed: the same cap `fetch` applies to a redirect chain
const MAX_REDIRECTS = 20;

/**
 * Send a request whose `Host` header differs from the URL's host.
 *
 * Built on `node:http` because `fetch` cannot send one. The request is first
 * normalised through `Request` (so a string, `FormData`, `URLSearchParams`,
 * `Blob` or byte body gets the same content type it would get with `fetch`),
 * then written to the socket; the reply is turned back into a `Response`, with
 * compressed bodies decoded and `redirect` honoured like `fetch` does.
 */
async function sendWithHost(
  url: string,
  host: string,
  init: RequestInit,
  headers: Headers,
  redirects = 0,
): Promise<Response> {
  const request = new Request(url, { ...init, headers });
  const hasBody = request.body !== null && request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? Buffer.from(await request.arrayBuffer()) : undefined;

  const outgoing: Record<string, string> = {};
  request.headers.forEach((value, name) => {
    outgoing[name] = value;
  });
  outgoing.host = host;
  if (!outgoing["accept-encoding"]) outgoing["accept-encoding"] = "gzip, deflate, br";
  if (body) outgoing["content-length"] = String(body.length);

  const target = new URL(url);
  const transport = target.protocol === "https:" ? https : http;

  const incoming = await new Promise<http.IncomingMessage>((resolve, reject) => {
    const outgoingRequest = transport.request(
      target,
      { method: request.method, headers: outgoing, signal: init.signal ?? undefined },
      resolve,
    );

    outgoingRequest.on("error", reject);
    outgoingRequest.end(body);
  });

  const status = incoming.statusCode ?? 200;
  const location = incoming.headers.location;

  if (location && [301, 302, 303, 307, 308].includes(status) && init.redirect !== "manual") {
    incoming.resume();

    if (init.redirect === "error") {
      throw new TypeError(`Redirect to ${location} was refused (redirect: "error")`);
    }

    if (redirects >= MAX_REDIRECTS) throw new TypeError("Too many redirects");

    const next = new URL(location, url);
    const toGet =
      status === 303 || ((status === 301 || status === 302) && request.method === "POST");
    const nextHeaders = new Headers(headers);

    if (toGet) {
      nextHeaders.delete("content-type");
      nextHeaders.delete("content-length");
    }

    // A stream can be read only once, so a redirect that keeps the body resends
    // the bytes already read from it.
    const keptInit = isStreamBody(init.body) ? { ...init, body } : init;

    return sendWithHost(
      next.href,
      // A redirect to another origin is addressed by that origin's own host.
      next.host === target.host ? host : next.host,
      toGet ? { ...init, method: "GET", body: undefined } : keptInit,
      nextHeaders,
      redirects + 1,
    );
  }

  const encoding = String(incoming.headers["content-encoding"] ?? "").toLowerCase();
  const decoder =
    request.method === "HEAD"
      ? undefined
      : encoding === "gzip" || encoding === "x-gzip"
        ? zlib.createGunzip()
        : encoding === "deflate"
          ? zlib.createInflate()
          : encoding === "br"
            ? zlib.createBrotliDecompress()
            : undefined;

  // Raw header pairs, so several `set-cookie` lines stay several lines.
  const responseHeaders = new Headers();
  for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
    const name = incoming.rawHeaders[index] as string;
    if (decoder && ["content-encoding", "content-length"].includes(name.toLowerCase())) continue;
    responseHeaders.append(name, incoming.rawHeaders[index + 1] as string);
  }

  const emptyBody = request.method === "HEAD" || [101, 204, 205, 304].includes(status);
  const stream = decoder ? incoming.pipe(decoder) : incoming;
  const response = new Response(
    emptyBody ? null : (Readable.toWeb(stream) as unknown as ReadableStream),
    { status, statusText: incoming.statusMessage ?? "", headers: responseHeaders },
  );

  if (emptyBody) incoming.resume();

  Object.defineProperty(response, "url", { value: url });
  Object.defineProperty(response, "redirected", { value: redirects > 0 });

  return response;
}

/** A `ReadableStream`, or any other async iterable of bytes such as a Node stream. */
function isStreamBody(body: unknown): boolean {
  return (
    body instanceof ReadableStream ||
    (typeof body === "object" && body !== null && Symbol.asyncIterator in body)
  );
}

/** A body `fetch` encodes itself, so it is sent unchanged with `fetch`'s own content type. */
function isRawBody(body: unknown): body is BodyInit {
  return (
    body instanceof FormData ||
    body instanceof Blob ||
    body instanceof URLSearchParams ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body) ||
    isStreamBody(body)
  );
}

/**
 * Serialize a body for a JSON request.
 *
 * `undefined` means the caller omitted the argument; every other value —
 * including `false`, `0`, `""` and `null` — is a legal JSON document and must
 * be sent. The old check was `body ? JSON.stringify(body) : undefined`, which
 * dropped all four.
 */
function jsonBody(body: unknown): string | undefined {
  return body === undefined ? undefined : JSON.stringify(body);
}

/**
 * The request helpers, bound to one server.
 *
 * The `body` of `post`, `put` and `patch` is sent as JSON, except `FormData`,
 * `Blob`, `URLSearchParams`, `ArrayBuffer`, typed arrays and streams, which are
 * sent unchanged with the content type `fetch` gives them. A `content-type` in
 * `options.headers` always wins.
 */
export type TestRequestClient = {
  request(path: string, options?: TestRequestInit): Promise<Response>;
  get(path: string, options?: TestRequestInit): Promise<Response>;
  post(path: string, body?: unknown, options?: TestRequestInit): Promise<Response>;
  put(path: string, body?: unknown, options?: TestRequestInit): Promise<Response>;
  patch(path: string, body?: unknown, options?: TestRequestInit): Promise<Response>;
  delete(path: string, options?: TestRequestInit): Promise<Response>;
};

/**
 * Request helpers bound to `baseUrl` (a string, or a function read on every
 * request). `testGet()` and friends are this, bound to the shared test server;
 * `createTestHttpServer()` returns one bound to its own port.
 *
 * @example
 * const client = createTestRequestClient("http://127.0.0.1:4100");
 * await client.post("/posts", { title: "Hello" });
 */
export function createTestRequestClient(
  baseUrl: string | (() => string | Promise<string>),
): TestRequestClient {
  const base = () => (typeof baseUrl === "function" ? baseUrl() : baseUrl);
  const send = (method: string, path: string, body: unknown, options: TestRequestInit = {}) => {
    const raw = isRawBody(body);

    return sendRequest(
      base(),
      path,
      { ...options, method, body: raw ? body : jsonBody(body) },
      !raw && body !== undefined,
    );
  };

  return {
    request: (path, options = {}) => sendRequest(base(), path, options, false),
    get: (path, options = {}) => sendRequest(base(), path, { ...options, method: "GET" }, false),
    post: (path, body, options) => send("POST", path, body, options),
    put: (path, body, options) => send("PUT", path, body, options),
    patch: (path, body, options) => send("PATCH", path, body, options),
    delete: (path, options = {}) =>
      sendRequest(base(), path, { ...options, method: "DELETE" }, false),
  };
}

const sharedServer = createTestRequestClient(() => resolveTestServerUrl());

/**
 * GET request helper
 */
export async function testGet(path: string, options: TestRequestInit = {}): Promise<Response> {
  return sharedServer.get(path, options);
}

/**
 * POST request helper
 */
export async function testPost(
  path: string,
  body?: unknown,
  options: TestRequestInit = {},
): Promise<Response> {
  return sharedServer.post(path, body, options);
}

/**
 * PUT request helper
 */
export async function testPut(
  path: string,
  body?: unknown,
  options: TestRequestInit = {},
): Promise<Response> {
  return sharedServer.put(path, body, options);
}

/**
 * DELETE request helper
 */
export async function testDelete(path: string, options: TestRequestInit = {}): Promise<Response> {
  return sharedServer.delete(path, options);
}

/**
 * PATCH request helper
 */
export async function testPatch(
  path: string,
  body?: unknown,
  options: TestRequestInit = {},
): Promise<Response> {
  return sharedServer.patch(path, body, options);
}

/**
 * Parse JSON response with type safety
 */
export async function parseJsonResponse<T>(response: Response): Promise<T> {
  return response.json() as Promise<T>;
}

/**
 * Assert response status and return parsed JSON
 */
export async function expectJson<T>(response: Response, expectedStatus = 200): Promise<T> {
  if (response.status !== expectedStatus) {
    const text = await response.text();
    throw new Error(`Expected status ${expectedStatus}, got ${response.status}. Body: ${text}`);
  }
  return parseJsonResponse<T>(response);
}
