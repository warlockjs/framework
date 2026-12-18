import { config, getConfigVersion } from "../config/config-getter";
import {
  resolveLocaleConfiguration,
  type LocaleConfiguration,
} from "../config/locale-configuration";

/** Default for `http.input.maxArrayIndex`. */
const DEFAULT_MAX_INPUT_ARRAY_INDEX = 1000;

/** Default for `http.input.maxDepth`. */
const DEFAULT_MAX_INPUT_DEPTH = 32;

/** Header the request id is echoed in when `http.requestId.header` is not set. */
const DEFAULT_REQUEST_ID_RESPONSE_HEADER = "X-Request-Id";

/** How the request id is echoed on the response (`http.requestId`). */
export type RequestIdResponseHeader = {
  /** `false` when `http.requestId.enabled` is `false`. */
  enabled: boolean;
  /** `http.requestId.header` as configured, default `X-Request-Id`. */
  name: string;
};

/**
 * The config values every request reads, resolved together.
 *
 * - `log`: `http.log`
 * - `logPhasesAsInfo`: `http.logPhases === "info"`
 * - `locale`: `app.localeCode` and `app.localeCodes`, resolved
 * - `maxInputArrayIndex`: `http.input.maxArrayIndex` (default 1000)
 * - `maxInputDepth`: `http.input.maxDepth` (default 32)
 * - `cookiesJson`: `http.cookies.json !== false`
 * - `middleware`: `http.middleware`
 * - `requestIdHeader`: how `http.requestId` shapes the response header
 */
export type RequestSettings = {
  log: boolean;
  logPhasesAsInfo: boolean;
  locale: LocaleConfiguration;
  maxInputArrayIndex: number;
  maxInputDepth: number;
  cookiesJson: boolean;
  requestIdHeader: RequestIdResponseHeader;
  /** `http.middleware`, the reference as configured (read, never copied). */
  middleware: any;
};

let resolved: RequestSettings | undefined;
let resolvedVersion = -1;

function resolveRequestSettings(): RequestSettings {
  const requestId = config.key("http.requestId") || {};
  const maxArrayIndex = config.key("http.input.maxArrayIndex");
  const maxDepth = config.key("http.input.maxDepth");

  return {
    log: Boolean(config.key("http.log")),
    logPhasesAsInfo: config.key("http.logPhases") === "info",
    locale: resolveLocaleConfiguration(config.key("app.localeCode"), config.key("app.localeCodes")),
    maxInputArrayIndex:
      typeof maxArrayIndex === "number" && Number.isInteger(maxArrayIndex) && maxArrayIndex >= 0
        ? maxArrayIndex
        : DEFAULT_MAX_INPUT_ARRAY_INDEX,
    maxInputDepth:
      typeof maxDepth === "number" && Number.isInteger(maxDepth) && maxDepth >= 1
        ? maxDepth
        : DEFAULT_MAX_INPUT_DEPTH,
    cookiesJson: config.key("http.cookies.json") !== false,
    middleware: config.key("http.middleware"),
    requestIdHeader: {
      enabled: requestId.enabled !== false,
      name: requestId.header || DEFAULT_REQUEST_ID_RESPONSE_HEADER,
    },
  };
}

/**
 * The request settings, read from config once and kept until the config
 * changes (a `set`, `unset` or `remove`, see `getConfigVersion`). One number
 * compare per request instead of a dot-path walk for each setting.
 */
export function getRequestSettings(): RequestSettings {
  const version = getConfigVersion();

  if (resolved === undefined || version !== resolvedVersion) {
    resolved = resolveRequestSettings();
    resolvedVersion = version;
  }

  return resolved;
}

/** Test-only: forget the cached request settings. */
export function resetRequestSettingsForTests(): void {
  resolved = undefined;
}
