/**
 * Both ends of a request's log entry.
 *
 * ## Why the completion line exists
 *
 * The router logged `Starting Request: <id>` and nothing else. A request that
 * hung for thirty seconds and one that returned in two milliseconds produced
 * **byte-identical output**, so the log could not answer the one question
 * anyone opens it to ask.
 *
 * Note what "detecting a hang" actually means. Nothing can log the completion
 * of a request that never completes — the mechanism is the **absence** of a
 * completion line beside a start line that has one. That only works if the
 * completion line is emitted on every settled path, **including a throw**,
 * which is why the error path here is not an afterthought.
 *
 * ## One line per request, at `info`
 *
 * The lines written here are the per-request progress lines (`Starting
 * Request`, `Completed Request`), so they are written at `debug` and only while
 * `http.log` is on. The line a production log keeps is the one-line summary
 * written when the response closes (`armRequestSummary`, in
 * `http/request-phase-log.ts`): method, path, status, duration and request id,
 * at a level that follows the status. Writing both at `info` doubled and
 * tripled the log for no new information.
 *
 * A request that **throws** is different: that is a fault, not progress, so
 * its line is written at `error` whatever `http.log` says.
 *
 * ## Ports rather than a direct `log` import
 *
 * The behaviour worth pinning down is *which lines come out, in which order,
 * at which level, when the run throws*. Injecting the sink and the clock makes
 * that assertable without a server, a socket or a fake timer.
 *
 * ## Tracing
 *
 * This function is the single funnel for both the success and throw paths
 * (the try/catch below), and it already reads the settled status via
 * `descriptor.statusCode()` after the run settles — the natural place to
 * fire `onRequestStart` / `onRequestEnd`, since that is when the response is
 * actually written and a trace can record what really happened. Gated on
 * `isTracingEnabled()` before building any context object, so a disabled app
 * pays one boolean check and allocates nothing extra.
 */
import type { Request } from "../http/request";
import { isRequestLogEnabled, recordRequestLogError } from "../http/request-log";
import { hasReportedRequestError } from "../http/report-request-error";
import { getRequestSettings } from "../http/request-settings";
import { takeHandledRequestError } from "../http/tracing/handled-request-error";
import {
  buildTracingContext,
  dispatchRequestEnd,
  dispatchRequestStart,
  isTracingEnabled,
} from "../http/tracing";

export type RequestLogEntry = {
  module: string;
  action: string;
  message: string;
  /**
   * Typed as the logger accepts it, not as `unknown`. These entries exist to be
   * handed to `log.info` / `warn` / `error`, whose parameter is
   * `Record<string, any>` — `unknown` was not assignable, so the adapter in
   * router.ts could not compile even though every real caller passes an object.
   */
  context?: Record<string, any>;
};

export type RequestLogPorts = {
  /**
   * Per-request progress lines. Optional: a sink without it drops them, so a
   * port object written before progress lines moved to `debug` keeps working.
   */
  debug?(entry: RequestLogEntry): void;
  info(entry: RequestLogEntry): void;
  warn(entry: RequestLogEntry): void;
  error(entry: RequestLogEntry): void;
  /** Monotonic milliseconds. Called exactly twice per request. */
  now(): number;
  /**
   * Whether an entry at `level` would be kept by any log channel. When it
   * returns `false` the entry (and its context) is not built at all.
   * Absent means every level is kept.
   */
  isEnabled?(level: "debug" | "info" | "warn" | "error"): boolean;
};

export type RequestLogDescriptor = {
  module: string;
  action: string;
  requestId: string;
  /**
   * Typed as the logger accepts it, not as `unknown`. These entries exist to be
   * handed to `log.info` / `warn` / `error`, whose parameter is
   * `Record<string, any>` — `unknown` was not assignable, so the adapter in
   * router.ts could not compile even though every real caller passes an object.
   *
   * A function is called at most once, the first time an entry is written,
   * so a context nobody logs is never built.
   */
  context?: Record<string, any> | (() => Record<string, any>);
  /**
   * Read AFTER the run settles — the status is decided during the request, so
   * capturing it up front would report the default on every entry.
   */
  statusCode(): number | undefined;
  /**
   * The `Request` instance, when tracing needs it to build
   * the `TracingContext` for `onRequestStart` / `onRequestEnd`. Optional —
   * absent, tracing dispatch for this request is skipped, which is correct
   * for any non-HTTP caller of this same lifecycle wrapper.
   */
  request?: Request;
};

type Level = "debug" | "info" | "warn" | "error";

export async function logRequestLifecycle<TResult>(
  ports: RequestLogPorts,
  descriptor: RequestLogDescriptor,
  run: () => Promise<TResult>,
): Promise<TResult> {
  const startedAt = ports.now();
  const tracingEnabled = isTracingEnabled();

  let context: Record<string, any> | undefined;
  let contextBuilt = false;

  // Progress lines follow `http.log`, like every other per-request line. Read
  // once per request, not per line.
  const progressLinesOn = getRequestSettings().log;

  const write = (level: Level, message: string): void => {
    const sink = ports[level];

    if (sink === undefined) return;

    if (ports.isEnabled?.(level) === false) return;

    if (!contextBuilt) {
      contextBuilt = true;
      context =
        typeof descriptor.context === "function" ? descriptor.context() : descriptor.context;
    }

    sink.call(ports, {
      module: descriptor.module,
      action: descriptor.action,
      message,
      context,
    });
  };

  if (progressLinesOn) write("debug", `Starting Request: ${descriptor.requestId}`);

  if (tracingEnabled && descriptor.request) {
    dispatchRequestStart(buildTracingContext(descriptor.request));
  }

  const finish = (level: Level, outcome: string, error?: unknown): void => {
    const duration = Math.round(ports.now() - startedAt);

    // The persistent request log attaches the error a request threw.
    if (error !== undefined && isRequestLogEnabled()) {
      recordRequestLogError(descriptor.requestId, error);
    }

    // A throw is a fault and is always written; a normal completion is progress.
    if (level === "error" || progressLinesOn) {
      write(level, `Completed Request: ${descriptor.requestId} — ${outcome} in ${duration}ms`);
    }

    if (tracingEnabled && descriptor.request) {
      // A 5xx core answered itself (the handler threw) carries the error it answered for.
      const handled = takeHandledRequestError(descriptor.request);

      dispatchRequestEnd(buildTracingContext(descriptor.request), {
        status: descriptor.statusCode(),
        durationMs: duration,
        error: error ?? handled,
      });
    }
  };

  try {
    const result = await run();

    const statusCode = descriptor.statusCode();

    finish("debug", statusCode === undefined ? "no status" : String(statusCode));

    return result;
  } catch (error) {
    // The throw is reported and then re-thrown untouched: this function
    // observes the request, it does not own its error handling.
    // A request whose 5xx error record is already written keeps that record as
    // the one `error` account of the failure; this line is progress, so `debug`.
    const recorded =
      descriptor.request !== undefined && hasReportedRequestError(descriptor.request);

    finish(
      recorded ? "debug" : "error",
      `threw ${error instanceof Error ? error.name : typeof error}`,
      error,
    );

    throw error;
  }
}
