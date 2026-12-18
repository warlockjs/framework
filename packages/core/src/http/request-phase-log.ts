import type { LogLevel } from "@warlock.js/logger";
import { log } from "@warlock.js/logger";
import type { Request } from "./request";
import { isExcludedFromRequestLog } from "./request-log/request-log-exclusions";
import { getRequestSettings } from "./request-settings";
import { onResponseClose } from "./response-close";

/**
 * Level for a per-phase request log line (start, middleware, validation,
 * handler, response). Routine progress lines (`info`, `success`) drop to
 * `debug` so a polled endpoint leaves one summary line per request, not six.
 * Warnings and errors keep their level. `http.logPhases: "info"` restores
 * the verbose output.
 */
export function phaseLogLevel(level: LogLevel = "info"): LogLevel {
  if (level !== "info" && level !== "success") return level;

  return getRequestSettings().logPhasesAsInfo ? level : "debug";
}

/**
 * Level of the one-line request summary for a response `status`.
 *
 * A 5xx is `error`, because it is the server's fault and an alert should fire
 * on it. A 404 and a 422 are the client's mistake and happen all day (a bot
 * probing URLs, a user mistyping a field), so they are `debug`. Every other
 * status, including the rest of the 4xx, is `info`.
 */
export function summaryLevel(status: number): "debug" | "info" | "error" {
  if (status >= 500) return "error";

  if (status === 404 || status === 422) return "debug";

  return "info";
}

/**
 * Arm the one-line request summary: written when the response closes, with
 * method, path, status, duration and request id, at the level
 * {@link summaryLevel} gives the status. This is the only line a request
 * writes at `info`; the per-phase lines are `debug`.
 *
 * Nothing is written for a path registered with `excludeFromRequestLog` (a
 * private path must not reach the log), and a static file (a route served by
 * `router.file()` and its relatives) writes nothing unless it fails with a
 * 5xx. Does nothing unless `http.log` is on. Never throws.
 */
export function armRequestSummary(request: Request): void {
  try {
    if (!getRequestSettings().log) return;

    const reply = request.response?.baseResponse;
    const raw = reply?.raw;

    if (!raw || typeof raw.once !== "function") return;

    // The response's shared `close` listener, not one of its own.
    onResponseClose(raw, () => {
      try {
        const status = reply.statusCode;
        const level = summaryLevel(status);

        if (request.route?.$staticFile && level !== "error") return;

        // No channel keeps this level: skip building the line.
        if (log.isEnabled?.(level) === false) return;

        const durationMs = Date.now() - request.startTime;
        const method = request.method;
        const path = String(request.path ?? "");

        if (isExcludedFromRequestLog(path)) return;

        log[level](
          "request",
          "completed",
          `${method} ${path} ${status} ${durationMs}ms [${request.id}]`,
          { requestId: request.id, method, path, status, durationMs },
        );
      } catch {
        // A summary line must never disturb the request.
      }
    });
  } catch {
    // Same: logging is best effort.
  }
}
