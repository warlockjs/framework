/**
 * URL prefixes the persistent request log never records, registered at run
 * time by framework packages that serve their own private routes (the
 * devtools production monitor registers its secret path, so neither the path
 * nor a sign-in body reaches the log files).
 */

const excludedPrefixes = new Map<string, number>();

/** Bumped whenever a rule is added or removed, so a memoized answer can tell it is stale. */
let exclusionsVersion = 0;

function normalize(prefix: string): string {
  const trimmed = prefix.trim().replace(/\/+$/, "");

  return trimmed === "" ? "" : trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

/**
 * Stops the request log from recording requests whose URL path is `prefix`
 * or starts with `prefix + "/"`. Returns a function that removes the rule.
 */
export function excludeFromRequestLog(prefix: string): () => void {
  const key = normalize(prefix);

  // The root would hide every request; refuse it.
  if (key === "") return () => undefined;

  excludedPrefixes.set(key, (excludedPrefixes.get(key) ?? 0) + 1);
  exclusionsVersion++;

  let removed = false;

  return () => {
    if (removed) return;

    removed = true;
    exclusionsVersion++;

    const count = (excludedPrefixes.get(key) ?? 1) - 1;

    if (count <= 0) excludedPrefixes.delete(key);
    else excludedPrefixes.set(key, count);
  };
}

/** Whether `urlPath` (no query string) falls under a registered exclusion. */
export function isExcludedFromRequestLog(urlPath: string): boolean {
  if (excludedPrefixes.size === 0) return false;

  for (const prefix of excludedPrefixes.keys()) {
    if (
      urlPath === prefix ||
      (urlPath.length > prefix.length &&
        urlPath.charCodeAt(prefix.length) === 47 &&
        urlPath.startsWith(prefix))
    ) {
      return true;
    }
  }

  return false;
}

/**
 * A check for one route's requests: {@link isExcludedFromRequestLog} on a
 * request's URL (query string allowed), answered from the last URL it saw
 * while no rule has been added or removed. A route's URL repeats (a fixed
 * path), so a request costs one string compare; with no rule registered at all
 * it costs nothing beyond that. Create one per route handler.
 */
export function createRequestLogExclusionCheck(): (url: string) => boolean {
  let lastUrl: string | undefined;
  let lastVersion = -1;
  let lastAnswer = false;

  return (url) => {
    if (excludedPrefixes.size === 0) return false;

    if (url === lastUrl && exclusionsVersion === lastVersion) return lastAnswer;

    const queryStart = url.indexOf("?");

    lastAnswer = isExcludedFromRequestLog(queryStart === -1 ? url : url.slice(0, queryStart));
    lastUrl = url;
    lastVersion = exclusionsVersion;

    return lastAnswer;
  };
}
