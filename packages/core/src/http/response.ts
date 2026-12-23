import type { CookieSerializeOptions } from "@fastify/cookie";
import type { OutgoingHttpHeaders } from "node:http";
import config from "@mongez/config";
import type { EventSubscription } from "@mongez/events";
import events from "@mongez/events";
import { isIterable, isPlainObject, isScalar } from "@mongez/supportive-is";
import type { LogLevel } from "@warlock.js/logger";
import { log } from "@warlock.js/logger";
import type { ValidationResult } from "@warlock.js/seal";
import { phaseLogLevel } from "./request-phase-log";
import { getRequestSettings } from "./request-settings";
import type { ValidationResponseConfiguration } from "../validation/types";
import { validationFailureStatus } from "../validation/validation-failure-status";
import type { FastifyReply } from "fastify";
import fs from "fs";
import mime from "mime";
import path from "path";
import type React from "react";
import { type ReactNode } from "react";
import { Application } from "../application/application";
import { getConfigVersion } from "../config/config-getter";
import {
  LOCALE_COOKIE_NAME,
  LOCALE_PREFERENCE_COOKIE_NAME,
  resolveLocaleConfiguration,
} from "../config/locale-configuration";
import { UnknownLocaleError } from "../errors/unknown-locale-error";
import type { Route } from "../router";
import { StorageFile } from "../storage";
import { renderReact } from "./../react";
import type { Request } from "./request";
import { prepareStreamCompression } from "./compression";
import { resolveByteRange, statFile } from "./file-range";
import { evaluateConditionalRequest } from "./conditional-request";
import { flushPendingCookies } from "./flush-pending-cookies";
import { streamReactResponse, type PipeableReactStream } from "./stream-react-response";
import { createBoundedStreamQueue, validateStreamQueueOptions } from "./bounded-stream-queue";
import { createRetainedTail, createStreamTransport } from "./stream-transport";
import type {
  ResponseEvent,
  ResponseSSEController,
  ResponseSSEOptions,
  ResponseSSEMessageOptions,
  ResponseStreamController,
  ResponseStreamOptions,
} from "./types";
import type { XMLable } from "./xmlable";

/** Default for `web.localePreference.maxAge`: one year, in seconds. */
const DEFAULT_LOCALE_COOKIE_MAX_AGE_SECONDS = 31_536_000;

let localeCookieMaxAgeSeconds = DEFAULT_LOCALE_COOKIE_MAX_AGE_SECONDS;
let localeCookieMaxAgeVersion = -1;

/**
 * The lifetime of the locale cookies, `web.localePreference.maxAge`: the same
 * key the web package writes its preference cookie with. Read and validated
 * once, and again only after the config changes.
 */
function localeCookieMaxAge(): number {
  const version = getConfigVersion();

  if (version === localeCookieMaxAgeVersion) return localeCookieMaxAgeSeconds;

  const maxAge: unknown =
    config.get("web.localePreference.maxAge") ?? DEFAULT_LOCALE_COOKIE_MAX_AGE_SECONDS;

  if (typeof maxAge !== "number" || !Number.isInteger(maxAge) || maxAge < 1) {
    throw new TypeError(
      "Invalid web.localePreference.maxAge: expected an integer number of seconds (1 or more). " +
        `Received ${JSON.stringify(maxAge) ?? String(maxAge)}.`,
    );
  }

  localeCookieMaxAgeSeconds = maxAge;
  localeCookieMaxAgeVersion = version;

  return maxAge;
}

type CookieValue = string | number | boolean | Record<string, any> | Array<any>;

/**
 * Cookie options accepted by `response.cookie()`.
 *
 * Extends Fastify's `CookieSerializeOptions` with `raw` — set to `true` to
 * skip the default `JSON.stringify` of the value and write it as-is. Use for
 * plain-string cookies (session tokens, opaque IDs) that shouldn't be JSON-quoted.
 *
 * When `raw: true`, non-string values are coerced via `String(value)`. The
 * read side (`request.cookie(name)`) tries `JSON.parse` first and falls back
 * to the raw string on parse failure, so round-tripping a raw string cookie
 * Just Works.
 */
export type CookieOptions = CookieSerializeOptions & {
  /**
   * Skip JSON.stringify and write the value as-is.
   *
   * @default false
   */
  raw?: boolean;
};

export enum ResponseStatus {
  OK = 200,
  CREATED = 201,
  ACCEPTED = 202,
  MOVED_PERMANENTLY = 301,
  FOUND = 302,
  SEE_OTHER = 303,
  NOT_MODIFIED = 304,
  TEMPORARY_REDIRECT = 307,
  PERMANENT_REDIRECT = 308,
  NO_CONTENT = 204,
  BAD_REQUEST = 400,
  UNAUTHORIZED = 401,
  FORBIDDEN = 403,
  NOT_FOUND = 404,
  METHOD_NOT_ALLOWED = 405,
  REQUEST_TIMEOUT = 408,
  CONFLICT = 409,
  GONE = 410,
  CONTENT_TOO_LARGE = 413,
  UNSUPPORTED_MEDIA_TYPE = 415,
  UNPROCESSABLE_ENTITY = 422,
  TOO_MANY_REQUESTS = 429,
  INTERNAL_SERVER_ERROR = 500,
  NOT_IMPLEMENTED = 501,
  BAD_GATEWAY = 502,
  SERVICE_UNAVAILABLE = 503,
  GATEWAY_TIMEOUT = 504,
}

/**
 * Any standard HTTP status code (RFC 9110 and the common extensions), `100` to `599`.
 *
 * Use it where a status is declared by number, for example the keys of a route's
 * `responseSchema`. `ResponseStatus` names the codes the framework sends itself and is
 * assignable to this type, but it is not exhaustive, so a code it does not list never
 * blocks a contract.
 */
export type HttpStatusCode =
  | 100
  | 101
  | 102
  | 103
  | 200
  | 201
  | 202
  | 203
  | 204
  | 205
  | 206
  | 207
  | 208
  | 226
  | 300
  | 301
  | 302
  | 303
  | 304
  | 305
  | 307
  | 308
  | 400
  | 401
  | 402
  | 403
  | 404
  | 405
  | 406
  | 407
  | 408
  | 409
  | 410
  | 411
  | 412
  | 413
  | 414
  | 415
  | 416
  | 417
  | 418
  | 421
  | 422
  | 423
  | 424
  | 425
  | 426
  | 428
  | 429
  | 431
  | 451
  | 500
  | 501
  | 502
  | 503
  | 504
  | 505
  | 506
  | 507
  | 508
  | 510
  | 511;

/**
 * Options for sending files
 */
export type SendFileOptions = {
  cacheTime?: number;
  immutable?: boolean;
  inline?: boolean;
  filename?: string;
};

/**
 * Options for sending buffers
 */
export type SendBufferOptions = SendFileOptions & {
  contentType?: string;
  etag?: string;
};

/**
 * The cookie flags every response cookie gets unless something overrides them.
 *
 * Computed per call rather than hoisted to a constant because `secure` depends
 * on the environment, which is not known at module-evaluation time.
 *
 * `secure` is relaxed in development only: a `Secure` cookie is dropped by the
 * browser over plain http, which would silently break every local login. It
 * stays on everywhere else, including test and staging.
 */
function secureCookieDefaults(): CookieSerializeOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: !Application.isDevelopment,
  };
}

/**
 * Make a value safe for a single-line SSE field (`event:`, `id:`): line breaks
 * would end the field and inject the rest as new fields or events, and the
 * spec makes a client ignore an `id` containing NUL. All three are removed.
 */
export function toSingleLineSseField(value: unknown): string {
  return String(value).replace(/[\r\n\0]/g, "");
}

const responseEventNames = new Map<string, string>();

/** The `@mongez/events` name of a response event, built once per event. */
function responseEventName(event: string): string {
  let name = responseEventNames.get(event);

  if (name === undefined) {
    name = `response.${event}`;
    responseEventNames.set(event, name);
  }

  return name;
}

/** A slot whose value an async `toJSON()` is still producing. */
class PendingValue {
  public constructor(public readonly promise: Promise<unknown>) {}
}

export class Response {
  /**
   * Current route
   */
  protected route!: Route;

  /**
   * Underlying Fastify reply — a public escape hatch to capabilities the
   * framework's high-level helpers don't yet cover.
   *
   * **Prefer framework methods first**: `response.send()`, `response.header()`,
   * `response.cookie()`, `response.sendFile()`, `response.stream()`, etc.
   * They wire status codes, content-type detection, the event lifecycle, and
   * the cache-pattern replay path correctly.
   *
   * **Reach for `baseResponse` only** when the framework genuinely lacks a
   * helper for what you need — and when you do, file an issue so we can add
   * it. Streaming and SSE are the precedent here: they bypass `send()`
   * deliberately because the framework didn't ship chunked-write support
   * natively at the time. Reaching here for non-streaming work means a
   * missing helper, not an answer.
   */
  public baseResponse!: FastifyReply;

  /**
   * Current status code
   */
  protected currentStatusCode = 200;

  /**
   * Current response body
   */
  protected currentBody: any;

  /**
   * Request object
   */
  public request!: Request;

  /**
   * Internal events related to this particular response object
   */
  protected events = new Map<string, any[]>();

  /**
   * Parsed body
   * This will return the parsed body of the response
   * Please note that if this property is called before the response is sent, it will return undefined
   */
  public parsedBody: any;

  /**
   * Get raw response
   */
  public get raw() {
    return this.baseResponse.raw;
  }

  /**
   * Get Current response body
   */
  public get body() {
    return this.currentBody;
  }

  /**
   * Set response body
   */
  public set body(body: any) {
    this.currentBody = body;
  }

  /**
   * Add event on sending response
   */
  public onSending(callback: any) {
    this.events.set("sending", [...(this.events.get("sending") || []), callback]);

    return this;
  }

  /**
   * Add event on sent response
   */
  public onSent(callback: any) {
    this.events.set("sent", [...(this.events.get("sent") || []), callback]);

    return this;
  }

  /**
   * Set the Fastify response object
   */
  public setResponse(response: FastifyReply) {
    this.baseResponse = response;

    // Listen to the 'finish' event to track when response is fully sent
    // This works for all response types: JSON, streams, buffers, files, etc.
    this.baseResponse.raw.once("finish", () => {
      this.request.endTime = Date.now();
    });

    return this;
  }

  /**
   * Reset the response state
   */
  public reset() {
    this.route = {} as Route;
    this.currentBody = null;
    this.currentStatusCode = 200;
  }

  /**
   * Set current route
   */
  public setRoute(route: Route) {
    this.route = route;

    return this;
  }

  /**
   * Get the content type
   */
  public get contentType() {
    return this.baseResponse.getHeader("Content-Type");
  }

  /**
   * Set the content type
   */
  public setContentType(contentType: string) {
    this.baseResponse.header("Content-Type", contentType);

    return this;
  }

  /**
   * Get the status code
   */
  public get statusCode(): number {
    return this.currentStatusCode ?? this.baseResponse.statusCode;
  }

  /**
   * Check if response status is ok
   */
  public get isOk() {
    return this.currentStatusCode >= 200 && this.currentStatusCode < 300;
  }

  /**
   * Check if the response has been sent
   */
  public get sent() {
    return this.baseResponse.sent;
  }

  /**
   * Add a listener to the response event
   */
  public static on(
    event: ResponseEvent,
    listener: (response: Response) => void,
  ): EventSubscription {
    return events.subscribe(responseEventName(event), listener);
  }

  /**
   * Trigger the response event
   */
  protected static trigger(event: ResponseEvent, ...args: any[]): true | Promise<unknown> {
    // Nothing subscribed: nothing to wait for. Listeners, when there are
    // any, still run on a later turn of the event loop. Not an `async`
    // function so the common no-listener case allocates no promise.
    if (!Response.hasListeners(event)) return true;

    // make a timeout to make sure the request events is executed first
    return new Promise((resolve) => {
      setImmediate(async () => {
        await events.triggerAllAsync(responseEventName(event), ...args);
        resolve(true);
      });
    });
  }

  /** Whether any `Response.on(event)` listener is registered. */
  protected static hasListeners(event: ResponseEvent): boolean {
    return events.subscriptions(responseEventName(event)).length > 0;
  }

  /**
   * Parse the body for sending (see {@link parse}). Returns the parsed value
   * itself when nothing in the body is async, and a promise only when an
   * async `toJSON()` is still running: plain data needs no extra promise
   * (each one costs async-context propagation). An override may be `async`.
   */
  protected parseBody(): unknown {
    const pending: Promise<unknown>[] = [];
    const parsed = this.parseNode(this.currentBody, pending);

    if (parsed instanceof PendingValue) return parsed.promise;

    if (pending.length > 0) return Promise.all(pending).then(() => parsed);

    return parsed;
  }

  /**
   * Parse the given value: call `toJSON()` on anything that has one (models,
   * resources, dates), turn a `Map` into an object and any other iterable
   * into an array, and await every async `toJSON()`.
   *
   * Plain data with nothing to convert is returned as it is, without a copy;
   * a container is copied only when one of its children changed, so
   * caller-owned (e.g. cached) objects are never rewritten. Every `toJSON()`
   * in the tree is started in one synchronous pass and the async ones are
   * awaited together.
   */
  public async parse(value: any): Promise<any> {
    const pending: Promise<unknown>[] = [];
    const parsed = this.parseNode(value, pending);

    if (parsed instanceof PendingValue) return await parsed.promise;

    if (pending.length > 0) await Promise.all(pending);

    return parsed;
  }

  /**
   * One synchronous step of {@link parse}. Returns the value itself when
   * nothing under it changed, the converted value, or a {@link PendingValue}
   * for an async `toJSON()`; the latter's slot is filled through `pending`.
   */
  protected parseNode(value: any, pending: Promise<unknown>[]): any {
    // if it is a falsy value, return it
    if (!value || isScalar(value)) return value;

    // binary and stream bodies pass through untouched (Buffer has a `toJSON`)
    if (Buffer.isBuffer(value) || value instanceof Uint8Array || typeof value.pipe === "function") {
      return value;
    }

    // a Map serialises as a plain object rather than an array of pairs
    if (value instanceof Map) {
      return this.parseNode(Object.fromEntries(value), pending);
    }

    // if it has a `toJSON` method, call it; its output is used as it is
    if (value.toJSON) {
      value.request = this.request;

      const output = value.toJSON();

      if (output !== null && output !== undefined && typeof output.then === "function") {
        return new PendingValue(Promise.resolve(output));
      }

      return output;
    }

    // if it is iterable, an array or array-like object then parse each item
    if (isIterable(value)) {
      const isArray = Array.isArray(value);
      const items: any[] = isArray ? value : Array.from(value);
      // A non-array iterable is already copied by `Array.from`.
      let copy: any[] | undefined = isArray ? undefined : items;

      for (let index = 0; index < items.length; index++) {
        const item = items[index];
        const parsed = this.parseNode(item, pending);

        if (parsed === item) continue;

        copy ??= items.slice();

        this.assignParsed(copy, index, parsed, pending);
      }

      return copy ?? items;
    }

    // if not plain object, then return it
    if (!isPlainObject(value)) {
      return value;
    }

    let copy: Record<string, any> | undefined;

    for (const key in value) {
      const child = value[key];
      const parsed = this.parseNode(child, pending);

      if (parsed === child) continue;

      if (copy === undefined) {
        copy = {};

        for (const name in value) {
          copy[name] = value[name];
        }
      }

      this.assignParsed(copy, key, parsed, pending);
    }

    return copy ?? value;
  }

  /** Put a parsed child into its (copied) container, now or once it resolves. */
  private assignParsed(
    target: any,
    key: string | number,
    parsed: any,
    pending: Promise<unknown>[],
  ) {
    if (parsed instanceof PendingValue) {
      target[key] = undefined;
      pending.push(
        parsed.promise.then((resolved) => {
          target[key] = resolved;
        }),
      );

      return;
    }

    target[key] = parsed;
  }

  /**
   * Make a log message
   */
  public log(message: string, level: LogLevel = "info") {
    if (!getRequestSettings().log) return;

    const type = phaseLogLevel(level);

    // No channel keeps this level: skip building the entry and its snapshot.
    // (A partial test double without `isEnabled` keeps every line.)
    if (log.isEnabled?.(type) === false) return;

    log.log({
      module: "response",
      action: this.route.method + " " + this.route.path.replace("/*", "") + `:${this.request.id}`,
      message,
      type,
      context: {
        request: this.request.toLogSnapshot(),
        response: { statusCode: this.statusCode },
      },
    });
  }

  /**
   * Check if returning response is json
   */
  public get isJson() {
    return this.getHeader("Content-Type") === "application/json";
  }

  /**
   * Send the response
   * @param data - Response data
   * @param statusCode - HTTP status code
   * @param triggerEvents - Whether to trigger response events (default: true)
   */
  public async send(data?: any, statusCode?: number, triggerEvents = true): Promise<Response> {
    // Defensive guard against double-send. The underlying Fastify reply silently
    // ignores subsequent sends once `sent === true`, which has historically hidden
    // middleware bugs (cache-pattern replay paths that returned `baseResponse.send`
    // ended up re-entering `Response.send` with the FastifyReply as the body).
    // Surfacing the misuse via `error`-level log makes the bug loud without
    // crashing production traffic.
    if (this.baseResponse.sent) {
      log.error(
        "response",
        "send",
        `send() called on already-sent response (request:${this.request?.id ?? "unknown"}) — likely a middleware bug`,
      );

      return this;
    }

    if (statusCode) {
      this.currentStatusCode = statusCode;
    }

    if (data === this) return this;

    if (data !== undefined) {
      this.currentBody = data;
    }

    if (!this.currentStatusCode) {
      this.currentStatusCode = 200;
    }

    this.log("Sending response");
    // Auto-pick `application/json` only when no content-type was set by the caller.
    // This preserves explicit overrides (e.g. `application/vnd.api+json` from a
    // cache replay, `application/problem+json` from an RFC 7807 error response)
    // while keeping the convenience default for the common object-body path.
    if (Array.isArray(this.currentBody) || isPlainObject(this.currentBody)) {
      if (!this.baseResponse.getHeader("Content-Type")) {
        this.setContentType("application/json");
      }
    }

    if (triggerEvents) {
      if (Response.hasListeners("sending")) await Response.trigger("sending", this);

      const sendingCallbacks = this.runEventCallbacks("sending");

      if (sendingCallbacks) await sendingCallbacks;

      if (this.isJson) {
        if (Response.hasListeners("sendingJson")) await Response.trigger("sendingJson", this);

        const jsonCallbacks = this.runEventCallbacks("sendingJson");

        if (jsonCallbacks) await jsonCallbacks;

        if (this.isOk) {
          if (Response.hasListeners("sendingSuccessJson")) {
            await Response.trigger("sendingSuccessJson", this);
          }

          const successCallbacks = this.runEventCallbacks("sendingSuccessJson");

          if (successCallbacks) await successCallbacks;
        }
      }
    }

    // parse the body and make sure it is transformed to sync data instead of async data
    if (typeof this.currentBody !== "string") {
      // Awaited only when parsing is still running (an async `toJSON()`).
      const parsed = this.parseBody();

      this.parsedBody = parsed instanceof Promise ? await parsed : parsed;
    } else {
      this.parsedBody = data;
    }

    // Set the status first
    this.baseResponse.status(this.currentStatusCode);

    // Then send the response with the parsed body
    await this.baseResponse.send(this.parsedBody);

    this.log("Response sent");

    if (triggerEvents) this.fireSentEvents();

    return this;
  }

  /**
   * The per-response callbacks of an event, run in order and awaited; returns
   * `undefined` (nothing to await) when there are none.
   */
  private runEventCallbacks(event: ResponseEvent): Promise<void> | undefined {
    const callbacks = this.events.get(event);

    if (!callbacks || callbacks.length === 0) return undefined;

    return (async () => {
      for (const callback of callbacks) {
        await callback(this);
      }
    })();
  }

  /**
   * Fire the post-send lifecycle (`sent`, `success`, status-specific and `error`
   * events). Every helper that writes to the Fastify reply directly (noContent,
   * redirect, sendFile, sendBuffer, sendImage, downloadFile) goes through here.
   */
  protected fireSentEvents(statusCode?: number) {
    if (statusCode) this.currentStatusCode = statusCode;

    // trigger the sent event
    Response.trigger("sent", this);

    for (const callback of this.events.get("sent") || []) {
      callback(this);
    }

    // trigger the success event if the status code is 2xx
    if (this.currentStatusCode >= 200 && this.currentStatusCode < 300) {
      Response.trigger("success", this);
    }

    // trigger the successCreate event if the status code is 201
    if (this.currentStatusCode === 201) {
      Response.trigger("successCreate", this);
    }

    // trigger the badRequest event if the status code is 400
    if (this.currentStatusCode === 400) {
      Response.trigger("badRequest", this);
    }

    // trigger the unauthorized event if the status code is 401
    if (this.currentStatusCode === 401) {
      Response.trigger("unauthorized", this);
    }

    // trigger the forbidden event if the status code is 403
    if (this.currentStatusCode === 403) {
      Response.trigger("forbidden", this);
    }

    // trigger the notFound event if the status code is 404
    if (this.currentStatusCode === 404) {
      Response.trigger("notFound", this);
    }

    // trigger the content too large event if the status code is 413
    if (this.currentStatusCode === 413) {
      Response.trigger("contentTooLarge", this);
    }

    // trigger the throttled event if the status code is 429
    if (this.currentStatusCode === 429) {
      Response.trigger("throttled", this);
    }

    // trigger the serverError event if the status code is 500
    if (this.currentStatusCode === 500) {
      Response.trigger("serverError", this);
    }

    // trigger the error event if the status code is 4xx or 5xx
    if (this.currentStatusCode >= 400) {
      Response.trigger("error", this);
    }
  }

  /** Send a bare 304 and fire the lifecycle. */
  protected send304() {
    const reply = this.baseResponse.status(304).send();

    this.fireSentEvents(304);

    return reply;
  }

  /** Send a bare 412 (a failed `If-Match` / `If-Unmodified-Since`) and fire the lifecycle. */
  protected send412() {
    const reply = this.baseResponse.status(412).send();

    this.fireSentEvents(412);

    return reply;
  }

  /** Send a raw stream/buffer body and fire the lifecycle. */
  protected sendRaw(body: any) {
    const reply = this.baseResponse.send(body);

    this.fireSentEvents(this.baseResponse.statusCode);

    return reply;
  }

  /**
   * Replay a previously-captured response shape — used by cache-pattern
   * middlewares (idempotency, response cache) to send a cached response
   * without re-running the controller.
   *
   * Preserves the cached status code, content-type, and any extra headers,
   * then sends the body through the standard `send()` pipeline so the full
   * event lifecycle still fires (`sent`, `success`, status-specific events).
   * That keeps cross-cutting observers (logger, metrics, audit) consistent
   * between fresh and replayed responses.
   *
   * @example
   * // Inside a cache-pattern middleware on HIT:
   * return response.header("X-Cache", "HIT").replay({
   *   status: cached.status,
   *   body: cached.body,
   *   contentType: cached.contentType,
   * });
   */
  public replay(cached: {
    status: number;
    body: unknown;
    contentType?: string;
    headers?: Record<string, string>;
  }): Promise<Response> {
    this.setStatusCode(cached.status);

    if (cached.contentType) {
      this.setContentType(cached.contentType);
    }

    if (cached.headers) {
      for (const [name, value] of Object.entries(cached.headers)) {
        this.header(name, value);
      }
    }

    return this.send(cached.body);
  }

  /**
   * Send html response
   */
  public html(data: string, statusCode?: number) {
    return this.setContentType("text/html").send(data, statusCode);
  }

  /**
   * Render the given react component
   */
  public render(element: React.ReactElement | React.ComponentType, status = 200) {
    return this.setStatusCode(status).html(renderReact(element));
  }

  /**
   * Send an xml response.
   *
   * Accepts either a raw XML string or an `XMLable` — anything with a
   * `toXML()` method, structurally typed so packages like
   * `@warlock.js/sitemap` never need to import core. This is the BOUNDED
   * path only: a very large document should be streamed from generated
   * files instead of passed through here.
   */
  public xml(body: string | XMLable, statusCode?: number) {
    if (typeof body === "string") {
      return this.setContentType("application/xml").send(body, statusCode);
    }

    if (typeof body?.toXML !== "function") {
      throw new TypeError(
        "response.xml() expects a string or an XMLable value (an object with a toXML() method).",
      );
    }

    return this.setContentType("application/xml").send(body.toXML(), statusCode);
  }

  /**
   * Send plain text response
   */
  public text(data: string, statusCode?: number) {
    return this.setContentType("text/plain").send(data, statusCode);
  }

  /**
   * Create a streaming response for progressive/chunked data sending
   *
   * This method allows you to send data in chunks and control when the response ends.
   * Perfect for progressive rendering or streaming large responses.
   *
   * @example
   * ```ts
   * const stream = response.stream("text/html");
   * stream.send("<html><body>");
   * stream.send("<h1>Hello</h1>");
   * stream.render(<MyComponent />);
   * stream.send("</body></html>");
   * stream.end();
   *
   * // Long-lived or high-volume streams: wait for the client to catch up
   * for await (const line of output) {
   *   if (!(await stream.write(line))) break; // client is gone
   * }
   * ```
   *
   * Written chunks are not kept: after `end()`, `response.body` holds only the
   * last `retainChunks` chunks (none by default), so a stream that runs for
   * hours costs the same memory as one that runs for seconds.
   *
   * @param contentType - The content type for the stream (default: "text/plain")
   * @returns Stream controller with send(), write(), render(), drain() and end() methods
   */
  public stream(
    contentType = "text/plain",
    options: ResponseStreamOptions = {},
  ): ResponseStreamController {
    validateStreamQueueOptions(options);
    this.header("Cache-Control", "no-cache");
    this.applyStreamHeaders(options.headers);
    this.removeHeader("Content-Length");
    this.setContentType(contentType);
    if (this.isHttp11()) {
      this.header("Transfer-Encoding", "chunked");
    }
    this.header("X-Content-Type-Options", "nosniff");
    this.keepLongLivedConnectionAlive();

    // Trigger sending events
    Response.trigger("sending", this);
    for (const callback of this.events.get("sending") || []) {
      callback(this);
    }

    this.log("Starting stream");

    const raw = this.baseResponse.raw;
    // Bounded: only the most recent `retainChunks` chunks, for logging/debugging.
    const retained = createRetainedTail<any>(options.retainChunks);
    const transport = createStreamTransport(raw, {
      disconnectMessage: "The client disconnected from the stream",
      onClientDisconnected: () => this.log("Stream client disconnected"),
    });
    const queue = createBoundedStreamQueue(raw, transport, options);
    let bounded = options.maxQueuedBytes !== undefined;

    // Write headers to start the stream
    // Note: We use raw here because we need chunked encoding control
    // This is the only valid use case for bypassing Fastify's abstraction
    this.flushPendingCookies();
    raw.writeHead(this.statusCode, this.getHeaders() as any);

    /**
     * `false` when nothing should be written: after a client disconnect the
     * write is a silent no-op (the producer learns it through `signal`,
     * `write()` or `ended`); after `end()` it is a programming error.
     */
    const canWrite = (action: string): boolean => {
      if (transport.disconnected) return false;

      if (transport.closed || queue.ending) {
        throw new Error(`Cannot ${action}: stream has already ended`);
      }

      return true;
    };

    const writeChunk = (chunk: string | Uint8Array): boolean => {
      if (bounded) {
        if (!queue.enqueue(chunk)) return false;
      } else raw.write(chunk);
      retained.push(chunk);
      return true;
    };

    const controller: ResponseStreamController = {
      enqueue: (data) => {
        bounded = true;
        if (transport.closed || queue.ending) return false;
        return writeChunk(data);
      },
      /**
       * Send a chunk of data to the client. Does not wait for the client.
       * @param data - Data to send (string or Buffer)
       */
      send: (data: any) => {
        if (canWrite("send data")) writeChunk(data);

        return this;
      },

      /**
       * Send a chunk and wait until the client has taken it.
       * @returns `true` once the transport can accept more, `false` if the
       * stream ended or the client disconnected (stop producing).
       */
      write: (data: any): Promise<boolean> => {
        if (transport.closed || queue.ending) return Promise.resolve(false);

        writeChunk(data);

        return queue.waitForDrain();
      },

      /**
       * Render a React component and send it as a chunk
       * @param element - React element or component to render
       */
      render: (element: ReactNode) => {
        if (canWrite("render")) writeChunk(renderReact(element));

        return this;
      },

      /**
       * Wait until buffered output has been flushed to the client.
       */
      drain: () => queue.waitForDrain(),

      /**
       * End the stream and trigger completion events
       */
      end: () => {
        if (transport.closed || queue.ending) {
          return this;
        }

        queue.finish(() => {
          transport.finish();

          // Only the bounded tail is kept, for logging/debugging.
          this.currentBody = retained.items;
          this.parsedBody = retained.items;

          // End the response
          raw.end();

          this.log("Stream ended");

          // Trigger sent events
          Response.trigger("sent", this);
          for (const callback of this.events.get("sent") || []) {
            callback(this);
          }

          // Trigger success event if status is 2xx
          if (this.isOk) {
            Response.trigger("success", this);
          }

          // Trigger status-specific events
          if (this.currentStatusCode === 201) {
            Response.trigger("successCreate", this);
          }
        });
        return this;
      },

      /**
       * Register a handler to be called when the client disconnects.
       */
      onDisconnect: (handler: () => void) => {
        transport.onDisconnect(handler);

        return controller;
      },

      /**
       * Aborted when the client disconnects (not when `end()` is called).
       */
      signal: transport.signal,

      /**
       * Whether the transport is holding more than its high-water mark.
       */
      get backpressured() {
        return queue.backpressured;
      },

      get dropped() {
        return queue.dropped;
      },

      /**
       * Check if the stream has ended (either via end() or client disconnect)
       */
      get ended() {
        return transport.closed || queue.ending;
      },
    };

    return controller;
  }

  /**
   * Pipe a React server stream (`renderToPipeableStream`) onto this
   * response — the Stage 1 streaming SSR seam. Writes the already-committed
   * status and headers, then pipes; aborts the React render if the client
   * disconnects before the stream finishes.
   *
   * This is the ONLY sanctioned way for `@warlock.js/web` to put a React
   * stream on the wire: it never touches `response.raw` itself, it calls
   * this method, which does (`stream-react-response.ts`).
   *
   * @example
   * ```ts
   * const pipeableStream = await renderPageToPipeableStream(element);
   * await response.streamReact(pipeableStream);
   * ```
   */
  public streamReact(pipeableStream: PipeableReactStream): Promise<void> {
    Response.trigger("sending", this);
    for (const callback of this.events.get("sending") || []) {
      callback(this);
    }

    this.flushPendingCookies();

    // `http.compression`: decided here because this stream never passes
    // through the reply's `onSend` hooks.
    const encoding = prepareStreamCompression(this.baseResponse, this, this.statusCode);

    return streamReactResponse({
      raw: this.baseResponse.raw,
      statusCode: this.statusCode,
      headers: this.getHeaders() as OutgoingHttpHeaders,
      pipeableStream,
      encoding,
    }).then(() => {
      Response.trigger("sent", this);
      for (const callback of this.events.get("sent") || []) {
        callback(this);
      }

      if (this.isOk) {
        Response.trigger("success", this);
      }
    });
  }

  /**
   * Create a Server-Sent Events (SSE) stream
   *
   * SSE is a standard for pushing real-time updates from server to client.
   * Perfect for live notifications, progress updates, or real-time data feeds.
   *
   * @example
   * ```ts
   * const sse = response.sse();
   *
   * // Send events
   * sse.send("message", { text: "Hello!" });
   * sse.send("notification", { type: "info", message: "Update available" }, "msg-123");
   *
   * // Long-lived or high-volume streams: wait for the client to catch up
   * for await (const line of terminalOutput) {
   *   if (!(await sse.write("output", { line }))) break; // client is gone
   * }
   *
   * // Keep connection alive
   * const keepAlive = setInterval(() => sse.comment("ping"), 30000);
   *
   * // Clean up when done
   * clearInterval(keepAlive);
   * sse.end();
   * ```
   *
   * Sent events are not kept: after `end()`, `response.body` holds only the
   * last `retainEvents` events (none by default), so a stream that runs for
   * hours costs the same memory as one that runs for seconds.
   *
   * @returns SSE controller with send(), write(), drain(), comment(), and end() methods
   */
  public sse(options: ResponseSSEOptions = {}): ResponseSSEController {
    validateStreamQueueOptions(options);
    this.header("Cache-Control", "no-cache, no-store, must-revalidate");
    this.applyStreamHeaders(options.headers);
    this.removeHeader("Content-Length");
    if (this.isHttp11()) {
      this.header("Transfer-Encoding", "chunked");
    }
    this.setContentType("text/event-stream");
    this.header("X-Accel-Buffering", "no");
    this.keepLongLivedConnectionAlive();

    // Trigger sending events
    Response.trigger("sending", this);
    for (const callback of this.events.get("sending") || []) {
      callback(this);
    }

    this.log("Starting SSE stream");

    const raw = this.baseResponse.raw;

    // Bounded: only the most recent `retainEvents` events, for logging/debugging.
    const retained = createRetainedTail<{ event?: string; data: unknown; id?: string }>(
      options.retainEvents,
    );
    // Detects client disconnect: marks the stream ended silently, aborts
    // `signal` and runs the `onDisconnect` handlers.
    const transport = createStreamTransport(raw, {
      disconnectMessage: "The client disconnected from the SSE stream",
      onClientDisconnected: () => this.log("SSE client disconnected"),
    });
    const queue = createBoundedStreamQueue(raw, transport, options);
    let bounded = options.maxQueuedBytes !== undefined;

    // Write headers to start the stream
    this.flushPendingCookies();
    raw.writeHead(this.statusCode, this.getHeaders() as any);

    const writeMessage = (
      event: string | undefined,
      data: unknown,
      id?: string,
      messageOptions: ResponseSSEMessageOptions = {},
    ): boolean => {
      if (messageOptions.raw && typeof data !== "string")
        throw new TypeError("Raw SSE data must be a string");
      const safeEvent = event === undefined ? undefined : toSingleLineSseField(event);
      const safeId = id === undefined ? undefined : toSingleLineSseField(id);
      const payload = messageOptions.raw ? data : JSON.stringify(data);
      let message = "";
      if (safeId) message += `id: ${safeId}\n`;
      if (safeEvent !== undefined) message += `event: ${safeEvent}\n`;
      message +=
        String(payload)
          .split(/\r\n|\r|\n/)
          .map((line) => `data: ${line}\n`)
          .join("") + "\n";
      if (bounded) {
        if (!queue.enqueue(message)) return false;
      } else raw.write(message);
      retained.push({ event, data, id });
      return true;
    };

    const waitForDrain = () => queue.waitForDrain();

    const controller: ResponseSSEController = {
      enqueue: (event, data, id, messageOptions) => {
        bounded = true;
        if (transport.closed || queue.ending) return false;
        return writeMessage(event, data, id, messageOptions);
      },
      /**
       * Send an SSE event
       * @param event - Event name (e.g., "message", "chunk", "done")
       * @param data - Event data (will be JSON stringified)
       * @param id - Optional event ID for client-side Last-Event-ID tracking (reconnect support)
       */
      send: (
        event: string | undefined,
        data: unknown,
        id?: string,
        messageOptions?: ResponseSSEMessageOptions,
      ): ResponseSSEController => {
        // Silent no-op after disconnect — background jobs should not crash when
        // the client drops mid-stream. The onDisconnect handler handles cleanup.
        if (transport.closed || queue.ending) return controller;

        writeMessage(event, data, id, messageOptions);

        return controller;
      },

      /**
       * Send an SSE event and wait until the client has taken it.
       * @returns `true` once the transport can accept more, `false` if the
       * stream ended or the client disconnected (stop producing).
       */
      write: (
        event: string | undefined,
        data: unknown,
        id?: string,
        messageOptions?: ResponseSSEMessageOptions,
      ): Promise<boolean> => {
        if (transport.closed || queue.ending) return Promise.resolve(false);

        writeMessage(event, data, id, messageOptions);

        return waitForDrain();
      },

      /**
       * Wait until buffered output has been flushed to the client.
       */
      drain: waitForDrain,

      /**
       * Send a comment (keeps connection alive, invisible to client)
       * Useful for preventing timeout on long-lived connections
       * @param text - Comment text
       */
      comment: (text: string): ResponseSSEController => {
        // Silent no-op after disconnect
        if (transport.closed || queue.ending) return controller;

        // One `:` line per line of text, so a line break in `text` cannot
        // start a real field.
        const lines = String(text).split(/\r\n|\r|\n/);

        const message = `${lines.map((line) => `: ${line}`).join("\n")}\n\n`;
        if (bounded) queue.enqueue(message);
        else raw.write(message);

        return controller;
      },

      /**
       * End the SSE stream and trigger completion events
       */
      end: (): ResponseSSEController => {
        if (transport.closed || queue.ending) return controller;

        queue.finish(() => {
          transport.finish();

          // Only the bounded tail is kept, for logging/debugging.
          this.currentBody = retained.items;
          this.parsedBody = retained.items;

          // End the response
          raw.end();

          this.log("SSE stream ended");

          // Trigger sent events
          Response.trigger("sent", this);
          for (const callback of this.events.get("sent") || []) {
            callback(this);
          }

          // Trigger success event if status is 2xx
          if (this.isOk) {
            Response.trigger("success", this);
          }
        });
        return controller;
      },

      /**
       * Register a handler to be called when the client disconnects.
       * Use this to clean up EventEmitter listeners, cancel background jobs, etc.
       *
       * @example
       * ```ts
       * const sse = response.sse();
       * const listener = (chunk) => sse.send("chunk", { chunk });
       * eventBus.on(aiMessageId, listener);
       * sse.onDisconnect(() => eventBus.off(aiMessageId, listener));
       * ```
       */
      onDisconnect: (handler: () => void): ResponseSSEController => {
        transport.onDisconnect(handler);
        return controller;
      },

      /**
       * Aborted when the client disconnects (not when `end()` is called).
       */
      signal: transport.signal,

      /**
       * Whether the transport is holding more than its high-water mark.
       */
      get backpressured() {
        return queue.backpressured;
      },

      get dropped() {
        return queue.dropped;
      },

      /**
       * Check if the stream has ended (either via end() or client disconnect)
       */
      get ended() {
        return transport.closed || queue.ending;
      },
    };

    return controller;
  }

  /**
   * Set the status code
   */
  public setStatusCode(statusCode: number) {
    this.currentStatusCode = statusCode;

    return this;
  }

  /**
   * Redirect the user to another route
   */
  public redirect(url: string, statusCode = 302) {
    this.baseResponse.redirect(url, statusCode);
    this.fireSentEvents(statusCode);

    return this;
  }

  /**
   * Permanent redirect
   */
  public permanentRedirect(url: string) {
    this.baseResponse.redirect(url, 301);
    this.fireSentEvents(301);

    return this;
  }

  /**
   * Get the response time
   */
  public getResponseTime() {
    return this.baseResponse.elapsedTime;
  }

  protected isHttp11(): boolean {
    const request = this.baseResponse.raw.req;
    return request?.httpVersionMajor === 1 && request.httpVersionMinor >= 1;
  }

  /** Apply cache/application overrides without letting callers change framing. */
  protected applyStreamHeaders(headers: Record<string, string> = {}) {
    const protectedHeaders = new Set([
      "content-length",
      "transfer-encoding",
      "content-type",
      "connection",
      "keep-alive",
      "proxy-connection",
      "upgrade",
    ]);

    for (const [name, value] of Object.entries(headers)) {
      if (!protectedHeaders.has(name.toLowerCase())) this.header(name, value);
    }
  }

  /**
   * Ask a long-lived response (`sse()`, `stream()`) to keep its connection
   * open, unless a graceful shutdown already marked it `Connection: close`
   * (see `beginHttpDrain`). The reply's own headers win over the raw ones at
   * `writeHead`, so setting keep-alive unconditionally would undo the drain
   * and hold the server's `close()` until the shutdown budget runs out.
   */
  protected keepLongLivedConnectionAlive() {
    if (!this.isHttp11()) {
      for (const name of [
        "connection",
        "keep-alive",
        "proxy-connection",
        "upgrade",
        "transfer-encoding",
      ]) {
        this.removeHeader(name);
      }
      return;
    }

    const current = this.baseResponse.raw.getHeader("connection");

    if (typeof current === "string" && current.toLowerCase() === "close") {
      this.header("Connection", "close");
      return;
    }

    this.header("Connection", "keep-alive");
  }

  /**
   * Remove a specific header
   */
  public removeHeader(key: string) {
    this.baseResponse.removeHeader(key);

    return this;
  }

  /**
   * Get a specific header
   */
  public getHeader(key: string) {
    return this.baseResponse.getHeader(key);
  }

  /**
   * Get the response headers
   */
  /**
   * Serialise cookies parked by `response.cookie()` into the `set-cookie`
   * header. Must run right before any raw `writeHead`, which bypasses
   * `@fastify/cookie`'s `onSend` flush.
   */
  public flushPendingCookies() {
    flushPendingCookies(this.baseResponse);

    return this;
  }

  public getHeaders() {
    return this.baseResponse.getHeaders();
  }

  /**
   * Set multiple headers
   */
  public headers(headers: Record<string, string>) {
    this.baseResponse.headers(headers);

    return this;
  }

  /**
   * Set the response header
   */
  public header(key: string, value: any) {
    this.baseResponse.header(key, value);

    return this;
  }

  /**
   * Set a cookie on the response.
   *
   * Values are JSON-stringified by default so structured cookies round-trip
   * cleanly with `request.cookie(name)`. Pass `{ raw: true }` to skip the
   * JSON wrapping for plain-string cookies (session tokens, opaque IDs).
   *
   * **Secure by default.** `httpOnly: true`, `sameSite: "lax"`, and — outside
   * development — `secure: true` are applied unless you override them. These
   * are the flags whose absence never fails a test and is fatal in production:
   * without `httpOnly` any injected script can read the cookie, without
   * `secure` it travels in cleartext, without `sameSite` it rides along on
   * cross-site requests. Opting out is explicit, per call or via
   * `http.cookies.options`.
   *
   * Precedence, lowest to highest: framework defaults → `http.cookies.options`
   * → the per-call `options` argument.
   *
   * @example
   * // JSON-wrapped (default) — round-trips with request.cookie()
   * response.cookie("prefs", { theme: "dark" }, { maxAge: 3600 });
   *
   * @example
   * // Raw string — no JSON quoting; useful for tokens / opaque IDs
   * response.cookie("session", "abc.def.ghi", { raw: true });
   *
   * @example
   * // Deliberately readable by client-side JS
   * response.cookie("theme", "dark", { httpOnly: false });
   *
   * @example
   * // Tamper-proof: signed with http.cookies.secret, read with request.signedCookie()
   * response.cookie("cartOwner", ownerId, { signed: true });
   *
   * With `http.cookies.json: false`, string values are written as-is (like
   * `raw: true`), matching how `request.cookie()` then reads them.
   */
  public cookie(name: string, value: CookieValue, options: CookieOptions = {}) {
    const { raw, ...cookieOptions } = options;
    const defaultOptions = config.get("http.cookies.options", {});
    const writeRaw =
      raw || (typeof value === "string" && config.get("http.cookies.json") === false);
    const serializedValue = writeRaw ? String(value) : JSON.stringify(value);
    const mergedCookieOptions = {
      ...secureCookieDefaults(),
      ...defaultOptions,
      ...cookieOptions,
    };

    if (
      mergedCookieOptions.signed &&
      typeof (this.baseResponse as { signCookie?: unknown }).signCookie !== "function"
    ) {
      throw new Error(
        `Cannot sign cookie "${name}": http.cookies.secret is not set. Set it (for example from a COOKIE_SECRET environment variable), or drop \`signed: true\`.`,
      );
    }

    if (
      typeof mergedCookieOptions.maxAge === "number" &&
      Number.isFinite(mergedCookieOptions.maxAge)
    ) {
      mergedCookieOptions.maxAge = Math.trunc(mergedCookieOptions.maxAge);
    }

    this.baseResponse.setCookie(name, serializedValue, mergedCookieOptions);

    return this;
  }

  /**
   * Set the active locale for subsequent requests.
   *
   * Writes two cookies, both with the new value, for the whole site (`Path=/`):
   *
   * - `locale`, `HttpOnly`, with the flags of `response.cookie()`. Every option
   *   set in `http.cookies.options` applies to it, `path` and `maxAge` /
   *   `expires` included. It is written raw and unsigned, as
   *   `request.locale` reads it.
   * - `warlock.locale-preference`, readable by scripts and limited to the
   *   current host, the cookie `changeLocaleCode()` writes in the browser.
   *   `request.locale` reads it before the `locale` header and cookie.
   *
   * Both live for `web.localePreference.maxAge` seconds (default one year).
   *
   * A `locale` cookie an earlier response stored on a folder path (such as
   * `/api`) is still sent first for that folder, and the server cannot know the
   * folder to delete it. The preference cookie outranks it, so `request.locale`
   * returns the new locale there too.
   *
   * Any `Set-Cookie` this emits revokes public cacheability for the response,
   * including a page that opted into `public, max-age` — a per-visitor
   * locale cookie replayed from a shared cache would hand visitor A's locale
   * to visitor B.
   *
   * @throws {UnknownLocaleError} when `locale` is outside the app's
   * configured `app.localeCodes` allow-list. Silently accepting an
   * unconfigured locale would set a cookie the app can never actually serve.
   * @throws {TypeError} when `web.localePreference.maxAge` is not a positive integer.
   *
   * @example
   * response.setLocale("ar");
   */
  public setLocale(locale: string) {
    const { localeCodes } = resolveLocaleConfiguration(
      config.get("app.localeCode"),
      config.get("app.localeCodes"),
    );

    if (localeCodes !== undefined && !localeCodes.includes(locale)) {
      throw new UnknownLocaleError(locale, localeCodes);
    }

    const maxAge = localeCookieMaxAge();
    const configured: CookieSerializeOptions = config.get("http.cookies.options", {});
    // A configured `expires` must not be overridden by a `Max-Age`.
    const lifetime = configured.expires === undefined ? { maxAge } : {};

    this.cookie(LOCALE_COOKIE_NAME, locale, {
      path: "/",
      ...lifetime,
      ...configured,
      raw: true,
      signed: false,
    });

    // Host-only, script-readable and `Lax` by contract with the browser code
    // that rewrites it, so an application's cookie options must not change those.
    return this.cookie(LOCALE_PREFERENCE_COOKIE_NAME, locale, {
      raw: true,
      signed: false,
      path: "/",
      sameSite: "lax",
      httpOnly: false,
      domain: undefined,
      partitioned: undefined,
      expires: undefined,
      maxAge,
    });
  }

  /**
   * Clear a cookie from the response
   *
   * @example
   * response.clearCookie('token', { path: '/' });
   */
  public clearCookie(name: string, options?: CookieSerializeOptions) {
    const defaultOptions = config.get("http.cookies.options", {});
    this.baseResponse.clearCookie(name, { ...defaultOptions, ...options });

    return this;
  }

  /**
   * Clear every cookie NAME the current request sent — best-effort, not
   * exhaustive: HTTP gives the server no way to discover a cookie's `Path`
   * or `Domain`, only the name, so a cookie originally set on a `path` or
   * `domain` other than the one this call targets (the framework default,
   * or whatever is passed here / configured via `http.cookies.options`)
   * will NOT be deleted, and nothing will report that — the browser just
   * silently ignores a `Set-Cookie` whose scope doesn't match. Pass an
   * explicit `path` / `domain` for cookies the app knows it owns on a
   * non-default scope; call `clearCookie()` per name for anything else.
   *
   * @example
   * response.clearCookies();
   * response.clearCookies({ path: '/admin' });
   */
  public clearCookies(options?: CookieSerializeOptions) {
    for (const name of Object.keys(this.request.cookies)) {
      this.clearCookie(name, options);
    }

    return this;
  }

  /**
   * Alias to header method
   */
  public setHeader(key: string, value: any) {
    return this.header(key, value);
  }

  /**
   * Send an error response with status code 500
   */
  public serverError(data: any) {
    return this.send(data, 500);
  }

  /**
   * Send a forbidden response with status code 403
   */
  public forbidden(
    data: any = {
      error: "You are not allowed to access this resource, FORBIDDEN",
    },
  ) {
    return this.send(data, 403);
  }

  /**
   * Send a service unavailable response with status code 503
   */
  public serviceUnavailable(data: any) {
    return this.send(data, 503);
  }

  /**
   * Send an unauthorized response with status code 401
   */
  public unauthorized(
    data: any = {
      error: "unauthorized",
    },
  ) {
    return this.send(data, 401);
  }

  /**
   * Send a not found response with status code 404
   */
  public notFound(
    data: any = {
      error: "notFound",
    },
  ) {
    return this.send(data, 404);
  }

  /**
   * Send a bad request response with status code 400
   */
  public badRequest(data: any) {
    return this.send(data, 400);
  }

  /**
   * Send a content too large response with status code 413
   */
  public contentTooLarge(data: any) {
    return this.send(data, 413);
  }

  /**
   * Send a success response with status code 201
   */
  public successCreate(data: any) {
    return this.send(data, 201);
  }

  /**
   * Send a success response
   */
  public success(data: any = { success: true }) {
    return this.send(data);
  }

  /**
   * Send a no content response with status code 204
   */
  public noContent() {
    const reply = this.baseResponse.status(204).send();

    this.fireSentEvents(204);

    return reply;
  }

  /**
   * Send an accepted response with status code 202
   * Used for async operations that have been accepted but not yet processed
   */
  public accepted(data: any = { message: "Request accepted for processing" }) {
    return this.send(data, 202);
  }

  /**
   * Send a conflict response with status code 409
   */
  public conflict(data: any = { error: "Resource conflict" }) {
    return this.send(data, 409);
  }

  /**
   * Send a too many requests response with status code 429
   */
  public tooManyRequests(data: any) {
    return this.send(data, 429);
  }

  /**
   * Send an unprocessable entity response with status code 422
   * Used for semantic validation errors
   */
  public unprocessableEntity(data: any) {
    return this.send(data, 422);
  }

  /**
   * Apply response options (cache, disposition, etag)
   * Shared helper for sendFile and sendBuffer
   */
  /**
   * Build an RFC 6266–safe `Content-Disposition` value for a file name.
   *
   * HTTP header values must be ISO-8859-1; Node's `setHeader` throws
   * `ERR_INVALID_CHAR` on any other byte, so a raw `filename="تقرير.pdf"` would
   * crash the response (a 500 the moment the name is non-ASCII). RFC 6266 solves
   * this with two parameters emitted together:
   *   - `filename="<ascii>"`     — sanitised ASCII fallback for legacy clients
   *   - `filename*=UTF-8''<pct>` — RFC 5987 ext-value; modern browsers restore
   *                                the real (e.g. Arabic) name.
   */
  private contentDisposition(type: "inline" | "attachment", rawName: string): string {
    // Strip CR/LF first so a crafted file name can never inject extra headers.
    const name = (rawName || "file").replace(/[\r\n]/g, "");

    // ASCII fallback: replace quote/backslash + every non-printable-ASCII byte
    // (covers all multibyte characters) so the quoted-string is always legal.
    const ascii =
      name
        .replace(/["\\]/g, "_")
        .replace(/[^\x20-\x7E]/g, "_")
        .trim() || "file";

    // Pure-ASCII name → the quoted form is enough; no ext-value needed.
    if (!/[^\x20-\x7E]/.test(name)) {
      return `${type}; filename="${ascii}"`;
    }

    // RFC 5987 ext-value. `encodeURIComponent` leaves ' ( ) * unescaped, but they
    // are not valid `attr-char`, so percent-encode those too.
    const encoded = encodeURIComponent(name).replace(
      /['()*]/g,
      (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase(),
    );

    return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
  }

  private applyResponseOptions(
    options: SendBufferOptions,
    defaultFilename?: string,
    lastModified?: Date,
  ): boolean {
    // Set content type if provided
    if (options.contentType) {
      this.baseResponse.type(options.contentType);
    }

    // Set cache headers if specified
    if (options.cacheTime) {
      const cacheControl = options.immutable
        ? `public, max-age=${options.cacheTime}, immutable`
        : `public, max-age=${options.cacheTime}`;
      this.header("Cache-Control", cacheControl);
      this.header("Expires", new Date(Date.now() + options.cacheTime * 1000).toUTCString());
    }

    // Set ETag if provided (for conditional requests)
    if (options.etag) {
      this.header("ETag", options.etag);
    }

    // Conditional request headers, evaluated only against validators this
    // response actually has: If-Match compares strongly, If-None-Match weakly
    // (RFC 9110 §13.1), in the §13.2.2 order.
    if (options.etag || lastModified) {
      const outcome = evaluateConditionalRequest({
        method: this.request.method,
        etag: options.etag,
        lastModified,
        ifMatch: this.request.header("if-match"),
        ifNoneMatch: this.request.header("if-none-match"),
        ifModifiedSince: this.request.header("if-modified-since"),
        ifUnmodifiedSince: this.request.header("if-unmodified-since"),
      });

      if (outcome === "not-modified") {
        this.log("Content not modified, sending 304");
        this.send304();
        return true; // Indicates a response was sent
      }

      if (outcome === "precondition-failed") {
        this.log("Precondition failed, sending 412");
        this.send412();
        return true;
      }
    }

    // Set Content-Disposition if inline or filename is specified
    if (options.inline !== undefined || options.filename) {
      const disposition = options.inline ? "inline" : "attachment";
      const filename = options.filename || defaultFilename || "file";
      this.header("Content-Disposition", this.contentDisposition(disposition, filename));
    }

    return false; // No 304 sent
  }

  /**
   * Send a file as a response.
   *
   * Answers a single `Range: bytes=…` request with 206 and only those bytes
   * (`If-Range` honoured), so media can be seeked and downloads resumed; an
   * unsatisfiable range answers 416. A multi-range request gets the whole file.
   */
  public async sendFile(filePath: string | StorageFile, options?: number | SendFileOptions) {
    if (filePath instanceof StorageFile) {
      filePath = filePath.absolutePath!;
    }

    this.log(`Sending file: ${filePath}`);

    // One stat answers both "does it exist" and the validators below.
    const stats = await statFile(filePath);

    if (!stats) {
      return this.notFound({
        error: "File Not Found",
      });
    }

    try {
      // Normalize options to object format
      const opts = typeof options === "number" ? { cacheTime: options } : options || {};

      const lastModified = stats.mtime;

      // Generate ETag based on file size and modification time
      const etag = `"${stats.size}-${stats.mtime.getTime()}"`;

      // Set Last-Modified header
      this.header("Last-Modified", lastModified.toUTCString());
      this.header("ETag", etag);
      this.header("Accept-Ranges", "bytes");

      // Set content type
      const contentType = this.getFileContentType(filePath);
      this.baseResponse.type(contentType);

      // Apply common response options (cache, disposition)
      const defaultFilename = path.basename(filePath);
      // Applies If-Match / If-Unmodified-Since / If-None-Match /
      // If-Modified-Since against the ETag and mtime (RFC 9110 §13.2.2).
      const answered = this.applyResponseOptions(
        { ...opts, etag, contentType },
        defaultFilename,
        lastModified,
      );
      if (answered) return this.baseResponse;

      const range = resolveByteRange({
        method: this.request.method,
        range: this.request.header("range"),
        ifRange: this.request.header("if-range"),
        etag,
        lastModified,
        size: stats.size,
      });

      if (range === "unsatisfiable") {
        this.log("Requested range not satisfiable, sending 416");
        this.removeHeader("Content-Type");
        const reply = this.baseResponse
          .status(416)
          .header("Content-Range", `bytes */${stats.size}`)
          .send();

        this.fireSentEvents(416);

        return reply;
      }

      if (range) {
        this.baseResponse.status(206);
        this.currentStatusCode = 206;
        this.header("Content-Range", `bytes ${range.start}-${range.end}/${stats.size}`);
        this.header("Content-Length", String(range.end - range.start + 1));
      } else {
        this.header("Content-Length", String(stats.size));
      }

      // Use streaming for efficient file sending
      const stream = fs.createReadStream(
        filePath,
        range ? { start: range.start, end: range.end } : undefined,
      );

      // A read failure is answered by the server's error handler, which
      // keeps the client body opaque: file system messages carry absolute
      // paths. The detail stays in the log.
      stream.on("error", (error) => {
        this.log(`Error reading file: ${error.message}`, "error");
      });

      // Send the stream (endTime will be set by finish event listener)
      return this.sendRaw(stream);
    } catch (error: any) {
      this.log(`Error sending file: ${error.message}`, "error");
      return this.serverError({
        error: "Error sending file",
      });
    }
  }

  /**
   * Send buffer as a response
   * Useful for dynamically generated content (e.g., resized images, generated PDFs)
   */
  public sendBuffer(buffer: Buffer, options?: number | SendBufferOptions) {
    this.log("Sending buffer");

    // Normalize options to object format
    const opts = typeof options === "number" ? { cacheTime: options } : options || {};

    // Apply common response options (cache, disposition, etag)
    const answered = this.applyResponseOptions(opts);
    if (answered) return this.baseResponse;

    // Note: endTime is set in the main send() method for non-streaming responses
    return this.sendRaw(buffer);
  }

  /**
   * Send an Image instance as a response
   * Automatically detects image format and sets content type
   */
  public async sendImage(
    image: any, // Type as 'any' to avoid circular dependency with Image class
    options?: number | (Omit<SendBufferOptions, "contentType"> & { contentType?: string }),
  ) {
    this.log("Sending image");

    // Normalize options to object format
    const opts = typeof options === "number" ? { cacheTime: options } : options || {};

    // Get image metadata to determine format
    const metadata = await image.metadata();
    const format = metadata.format || "jpeg";

    // Convert image to buffer
    const buffer = await image.toBuffer();

    // Auto-set content type if not provided
    const contentType = opts.contentType || `image/${format}`;

    // Auto-generate ETag if not provided
    // Format: "format-widthxheight-size" (e.g., "jpeg-800x600-45231")
    // This catches changes in dimensions, quality, filters, and format
    if (!opts.etag) {
      const width = metadata.width || 0;
      const height = metadata.height || 0;
      opts.etag = `"${format}-${width}x${height}-${buffer.length}"`;
    }

    // Apply common response options with auto-detected content type
    const answered = this.applyResponseOptions({ ...opts, contentType });
    if (answered) return this.baseResponse;

    // Note: endTime is set in the main send() method for non-streaming responses
    return this.sendRaw(buffer);
  }

  /**
   * Send file and cache it
   * Cache time in seconds
   * Cache time will be one year
   */
  public sendCachedFile(path: string | StorageFile, cacheTime = 31536000) {
    return this.sendFile(path, cacheTime);
  }

  /**
   * Download the given file path
   */
  public download(path: string, filename?: string) {
    return this.downloadFile(path, filename);
  }

  /**
   * Download the given file path
   */
  public async downloadFile(filePath: string, filename?: string) {
    // Check if file exists first
    if (!(await statFile(filePath))) {
      return this.notFound({
        error: "File Not Found",
      });
    }

    try {
      if (!filename) {
        filename = path.basename(filePath);
      }

      this.baseResponse.header(
        "Content-Disposition",
        this.contentDisposition("attachment", filename),
      );

      // this.baseResponse.header("Content-Type", this.getFileContentType(filePath));
      this.baseResponse.header("Content-Type", "application/octet-stream");

      const stream = fs.createReadStream(filePath);

      // A read failure is answered by the server's error handler, which
      // keeps the client body opaque; the detail stays in the log.
      stream.on("error", (error) => {
        this.log(`Error reading file for download: ${error.message}`, "error");
      });

      // Send the stream (endTime will be set by finish event listener)
      return this.sendRaw(stream);
    } catch (error: any) {
      this.log(`Error downloading file: ${error.message}`, "error");
      return this.serverError({
        error: "Error downloading file",
      });
    }
  }

  /**
   * Get content type of the given path
   */
  public getFileContentType(filePath: string) {
    const type = mime.getType(filePath) || "application/octet-stream";
    return type;
  }

  /**
   * Answer a failed schema validation.
   *
   * Uses the global `validation.response.body(result, route)` hook when it is
   * configured and returns a body; otherwise the framework body,
   * `{ [errors]: [{ [inputKey], [inputError] }] }`. The status is
   * `validation.response.status` (422 by default) either way.
   */
  public async failedSchema(result: ValidationResult) {
    const settings: ValidationResponseConfiguration = config.get("validation.response", {});
    const { errors, inputKey, inputError } = {
      errors: "errors",
      inputKey: "input",
      inputError: "error",
      ...settings,
    };
    const status = validationFailureStatus();

    // The client's mistake, already visible as a 422 in the request's summary
    // line: a progress line at debug, not an error.
    log.debug("request", "validation", `${this.request.id} - Validation failed`);

    if (typeof settings.body === "function") {
      const body = await settings.body(result, this.request.route);

      if (body !== undefined) {
        return this.send(body, status);
      }
    }

    return this.send(
      {
        [errors]: result.errors.map((error) => ({
          [inputKey]: error.input,
          [inputError]: error.error,
        })),
      },
      status,
    );
  }
}
