import { compareVersions, parseVersion } from "../upgrade/version";
import { parseReleaseNote, type ReleaseNote } from "./release-notes";

/** Where the documentation site publishes the release summaries. The only host the command contacts. */
export const RELEASE_NOTES_URL = "https://warlockjs.dev/release-notes.json";

/** The environment variable that points the command at another host (the `--host` flag wins over it). */
export const RELEASE_NOTES_HOST_ENV = "WARLOCK_RELEASE_NOTES_URL";

/** The npm package whose published files carry the fallback summaries. */
export const NPM_PACKAGE = "@warlock.js/core";

/** Longest response body accepted, in bytes. */
export const RELEASE_NOTES_MAX_BYTES = 2 * 1024 * 1024;

const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_RELEASES = 1_000;

/** The releases the site publishes: every one is parsed like a bundled summary. */
export type RemoteReleaseNotes = {
  /** The newest published version. */
  latest: string;
  /** Oldest first. */
  releases: ReleaseNote[];
};

export type RemoteReleaseNotesResult =
  | { ok: true; data: RemoteReleaseNotes }
  | { ok: false; reason: string };

type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal; headers?: Record<string, string>; redirect?: "error" },
) => Promise<Response>;

export type FetchRemoteReleaseNotesOptions = {
  /** Abort budget in milliseconds (default 5000). */
  timeoutMs?: number;
  /** Longest accepted body in bytes (default 2 MB). */
  maxBytes?: number;
  /** The fetch implementation (default: the global `fetch`). */
  fetch?: FetchLike;
  /** The address to read (default: the documentation site's). Must be an HTTPS warlockjs.dev address. */
  url?: string;
  /**
   * A host the operator chose (`--host` or `WARLOCK_RELEASE_NOTES_URL`) that
   * replaces `url`. Any HTTPS address is accepted, because the operator typed it.
   */
  host?: string;
};

/** Whether an address is HTTPS on warlockjs.dev. */
function isTrustedUrl(url: string): boolean {
  try {
    const parsed = new URL(url);

    return parsed.protocol === "https:" && parsed.hostname === "warlockjs.dev";
  } catch {
    return false;
  }
}

/** Whether an address is HTTPS (any host). */
function isHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

/** Read a response body as text, stopping as soon as it passes `maxBytes`. */
async function readCapped(response: Response, maxBytes: number): Promise<string | undefined> {
  const declared = Number(response.headers.get("content-length"));

  if (Number.isFinite(declared) && declared > maxBytes) return undefined;

  if (!response.body) {
    const text = await response.text();

    return Buffer.byteLength(text) > maxBytes ? undefined : text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) break;

    size += value.byteLength;

    if (size > maxBytes) {
      await reader.cancel();
      return undefined;
    }

    chunks.push(value);
  }

  return Buffer.concat(chunks).toString("utf8");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validate the published JSON and turn it into release notes. Returns the
 * reason when the shape is wrong. The summaries are kept as text and only ever
 * printed: nothing in the payload is executed or followed.
 */
export function parseRemoteReleaseNotes(json: unknown): RemoteReleaseNotesResult {
  if (!isPlainObject(json) || !Array.isArray(json.releases)) {
    return { ok: false, reason: "unexpected response shape" };
  }

  if (json.releases.length > MAX_RELEASES) return { ok: false, reason: "too many releases" };

  const releases: ReleaseNote[] = [];

  for (const entry of json.releases) {
    if (!isPlainObject(entry)) return { ok: false, reason: "unexpected response shape" };

    const { version, summary } = entry;

    if (
      typeof version !== "string" ||
      typeof summary !== "string" ||
      !/^\d+\.\d+\.\d+$/.test(version) ||
      !parseVersion(version)
    ) {
      return { ok: false, reason: "unexpected response shape" };
    }

    releases.push(parseReleaseNote(version, summary));
  }

  releases.sort((a, b) => compareVersions(a.version, b.version));

  const newest = releases.at(-1)?.version;
  const latest =
    typeof json.latest === "string" && parseVersion(json.latest) ? json.latest : newest;

  if (!latest) return { ok: false, reason: "no releases listed" };

  return { ok: true, data: { latest, releases } };
}

/**
 * Fetch the release notes the documentation site publishes. Never throws:
 * a network error, timeout, non-200 status, oversized body, non-JSON body or
 * wrong shape all resolve to `{ ok: false, reason }`.
 */
export async function fetchRemoteReleaseNotes(
  options: FetchRemoteReleaseNotesOptions = {},
): Promise<RemoteReleaseNotesResult> {
  const url = options.host ?? options.url ?? RELEASE_NOTES_URL;

  if (options.host !== undefined) {
    if (!isHttpsUrl(url))
      return { ok: false, reason: "the configured host is not an https address" };
  } else if (!isTrustedUrl(url)) {
    return { ok: false, reason: "address is not https://warlockjs.dev" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const response = await (options.fetch ?? fetch)(url, {
      signal: controller.signal,
      headers: { accept: "application/json" },
      // A redirect could leave warlockjs.dev, so it counts as a failed check.
      redirect: "error",
    });

    if (!response.ok) return { ok: false, reason: `HTTP ${response.status}` };

    const body = await readCapped(response, options.maxBytes ?? RELEASE_NOTES_MAX_BYTES);

    if (body === undefined) return { ok: false, reason: "response too large" };

    let json: unknown;

    try {
      json = JSON.parse(body);
    } catch {
      return { ok: false, reason: "response is not valid JSON" };
    }

    return parseRemoteReleaseNotes(json);
  } catch (error) {
    return {
      ok: false,
      reason: controller.signal.aborted
        ? "timed out"
        : error instanceof Error
          ? error.message
          : "network error",
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Where the npm-published summary of a version is read: the file inside the published package, through jsDelivr. */
export function npmReleaseNoteUrl(version: string): string {
  return `https://cdn.jsdelivr.net/npm/${NPM_PACKAGE}@${version}/releases/${version}-summary.md`;
}

export type NpmReleaseNoteResult = { ok: true; note: ReleaseNote } | { ok: false; reason: string };

/**
 * Read one release summary from the published `@warlock.js/core` package on
 * npm (`releases/<version>-summary.md`), so a project on an older core can read
 * notes for a release the configured host does not list. Never throws.
 */
export async function fetchNpmReleaseNote(
  version: string,
  options: Pick<FetchRemoteReleaseNotesOptions, "timeoutMs" | "maxBytes" | "fetch"> = {},
): Promise<NpmReleaseNoteResult> {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !parseVersion(version)) {
    return { ok: false, reason: "not a full version" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const response = await (options.fetch ?? fetch)(npmReleaseNoteUrl(version), {
      signal: controller.signal,
      redirect: "error",
    });

    if (response.status === 404) {
      return { ok: false, reason: `${NPM_PACKAGE}@${version} has no release summary on npm` };
    }

    if (!response.ok) return { ok: false, reason: `HTTP ${response.status}` };

    const body = await readCapped(response, options.maxBytes ?? RELEASE_NOTES_MAX_BYTES);

    if (body === undefined) return { ok: false, reason: "response too large" };

    return { ok: true, note: parseReleaseNote(version, body) };
  } catch (error) {
    return {
      ok: false,
      reason: controller.signal.aborted
        ? "timed out"
        : error instanceof Error
          ? error.message
          : "network error",
    };
  } finally {
    clearTimeout(timer);
  }
}
