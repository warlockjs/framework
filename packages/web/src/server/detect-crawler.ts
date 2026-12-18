/**
 * Crawler detection for the fully-resolved-document mode — the ONLY reader
 * of `web.streaming.crawlers` (`streaming-config.ts` merely declares the
 * shape and reads it off `config.get`).
 *
 * A non-JS search/social crawler never executes the defer-bootstrap script,
 * so it would index the shell forever with the deferred sections missing —
 * it has no chance to observe a later chunk the way a browser does.
 * Detecting it and switching to the await-and-inline path (`render-page.ts`'s
 * `finishRender`) inlines that content into the HTML before the first byte,
 * so indexing needs nothing else. The document still carries the normal
 * `__WARLOCK_DEFER__` settlement scripts, so a JS-capable crawler hydrates
 * the same as a browser would.
 */
import { getConfigVersion, type Request } from "@warlock.js/core";
import { resolveCrawlersConfig } from "./streaming-config";

/**
 * The built-in, case-insensitive user-agent list — replaced wholesale (never
 * merged) by a configured `userAgents` list. Kept as real `RegExp`s, not
 * strings, so a configured replacement takes the exact same shape.
 */
export const DEFAULT_CRAWLER_USER_AGENTS: readonly RegExp[] = [
  /googlebot/i,
  /bingbot/i,
  /yandex/i,
  /duckduckbot/i,
  /baiduspider/i,
  /slurp/i,
  /applebot/i,
  /facebookexternalhit/i,
  /twitterbot/i,
  /linkedinbot/i,
  /discordbot/i,
  /slackbot/i,
  /telegrambot/i,
  /whatsapp/i,
  /embedly/i,
  /pinterest/i,
];

// fixed: an internal memory bound on the per-User-Agent memo, not a tunable; real traffic repeats a handful of agents
const MAX_MEMOIZED_USER_AGENTS = 512;

/**
 * The crawler config and the per-User-Agent answers, kept until the config
 * changes (`getConfigVersion()`): a page request then costs one version
 * compare and one map lookup instead of a config walk and a regex scan.
 */
let memoVersion = -1;
let memoCrawlers: ReturnType<typeof resolveCrawlersConfig>;
const userAgentAnswers = new Map<string, boolean>();

/** Test-only: forget the memoized crawler config and answers. */
export function resetCrawlerDetectionForTests(): void {
  memoVersion = -1;
  userAgentAnswers.clear();
}

/**
 * True when `request` should receive every deferred value already resolved
 * and inlined into the document before the first byte, rather than streamed
 * after the shell.
 *
 * Precedence, per the lead's fixed decisions: `web.streaming.crawlers ===
 * false` always answers `false` (detection is off, full stop — a configured
 * `detect` never even runs); a configured `detect` wins outright over the
 * user-agent list; otherwise the (possibly configured) `userAgents` list is
 * matched against the request's `User-Agent` header.
 */
export function isCrawlerRequest(request: Request): boolean {
  const version = getConfigVersion();

  if (version !== memoVersion) {
    memoCrawlers = resolveCrawlersConfig();
    memoVersion = version;
    userAgentAnswers.clear();
  }

  const crawlers = memoCrawlers;

  if (crawlers === false) return false;

  // A configured `detect` reads the whole request: never memoized.
  if (crawlers?.detect) return crawlers.detect(request);

  const userAgent = String(request.header("user-agent", "") ?? "");

  if (!userAgent) return false;

  let answer = userAgentAnswers.get(userAgent);

  if (answer === undefined) {
    const patterns = crawlers?.userAgents ?? DEFAULT_CRAWLER_USER_AGENTS;

    answer = patterns.some((pattern) => pattern.test(userAgent));

    if (userAgentAnswers.size >= MAX_MEMOIZED_USER_AGENTS) userAgentAnswers.clear();

    userAgentAnswers.set(userAgent, answer);
  }

  return answer;
}
