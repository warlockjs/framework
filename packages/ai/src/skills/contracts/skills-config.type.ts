import type { EmbedderContract } from "../../contracts/embedder.contract";
import type { OutboundPolicy } from "../../security/outbound-policy.type";
import type { SkillRecord } from "./skill-record.type";
import type { SkillsStoreContract } from "./skills-store.contract";

/**
 * Where skills come from. Discriminated by `type` (never `kind`):
 *
 * - `directory` — reads `path/<folder>/SKILL.md` off the local
 *   filesystem (via `node:fs/promises`, lazily imported).
 * - `url` — `fetch()`es a JSON manifest of skills. A remote URL skill
 *   source is a **prompt supply chain** — its bodies flow straight into
 *   model context — so the fetch is hardened by an {@link OutboundPolicy}
 *   and every manifest record is runtime-validated before use (S3).
 * - `store` — a pass-through to any {@link SkillsStoreContract}
 *   (e.g. `MockSkillsStore`).
 */
export type SkillSource =
  | { type: "directory"; path: string }
  | {
      type: "url";
      url: string;
      headers?: Record<string, string>;
      /**
       * Fetch controls for the manifest (S3): scheme + host allowlist,
       * post-DNS private-IP deny, max bytes, timeout, injectable fetch.
       * Defaults to the strict `OutboundPolicy` (https-only, private-IP
       * deny on, 5 MiB cap, 10s). Set a `hostAllowlist` to pin trusted
       * manifest hosts.
       */
      policy?: OutboundPolicy;
      /**
       * Cache the fetched manifest for this many ms before refetching.
       * Omitted ⇒ cached for the source's lifetime (the prior behavior).
       */
      cacheTtlMs?: number;
    }
  | { type: "store"; store: SkillsStoreContract };

/**
 * Body-injection policy.
 *
 * - `"all"` — inject every body up front (small libraries only).
 * - `{ select: "semantic", topK }` — embed the run input, rank the
 *   catalog by cosine similarity, inject the top-`topK` bodies. Needs an
 *   embedder (passed via `embedder`, or lazily auto-resolved).
 */
export type SkillInjectMode =
  | "all"
  | {
      select: "semantic";
      topK: number;
      embedder?: EmbedderContract;
      threshold?: number;
    };

/**
 * Default-DENY promotion gate for self-authored skills (Phase 2).
 *
 * `approve(candidate)` resolves `{ approve: true }` to promote the
 * candidate to a new audited VERSION; anything else (including a throw,
 * treated as deny) keeps it INERT. The three interchangeable shapes a
 * team might use — a policy fn, a validator agent, a human callback — all
 * reduce to this one Promise.
 */
export type SkillReviewGate = {
  /** Resolve `{ approve: true }` to promote; anything else keeps the candidate inert. */
  approve: (candidate: SkillRecord) => Promise<{ approve: boolean; reason?: string }>;
  /** Where promoted skills are written. Required when `review` is set. */
  store: SkillsStoreContract;
  /**
   * Let the `saveSkill` tool propose a candidate under the name of a skill
   * the library already serves (an update that replaces it once approved).
   * Default `false`: the tool refuses such a name and asks the model for a
   * new one, so text reaching the agent cannot queue a replacement for an
   * existing skill.
   */
  allowUpdates?: boolean;
};

/**
 * Efficacy-analytics event fired across a skill's lifecycle. Errors from
 * the sink are swallowed (mirroring the agent's `onUsage`/`onComplete`).
 *
 * The library emits `catalogued`, `loaded`, `saved`, `promoted` and
 * `denied`. `used` is reserved for callers that record a skill's
 * application from their own code; nothing in the framework emits it.
 */
export type SkillAnalyticsEvent = {
  type: "catalogued" | "loaded" | "used" | "saved" | "promoted" | "denied";
  skill: string;
  version: number;
  runId?: string;
  /**
   * Estimated tokens of the skill body, set on `loaded` events (about four
   * characters per token).
   */
  tokens?: number;
  outcome?: "completed" | "failed";
};

/**
 * How much of each skill's description the catalog carries:
 *
 * - `"summary"` (default) — the first sentence of the description.
 * - `"full"` — the whole description.
 * - `"names"` — the name and version only.
 */
export type SkillCatalogDetail = "full" | "summary" | "names";

/**
 * Where the catalog (and any preloaded bodies) sits in the system prompt:
 *
 * - `"after"` (default) — behind the developer's system prompt, as a
 *   separate block, so a skill edit never changes the stable prefix.
 * - `"before"` — in front of the developer's prompt, the order earlier
 *   releases used.
 */
export type SkillCatalogPlacement = "after" | "before";

/**
 * Retire loaded skill bodies from the history. Off unless set.
 *
 * Rewriting the history costs the prompt-cache write price for every
 * message after the edit, so the rule acts only when the cache has
 * expired (`cacheTtlMs` since the last model call) and does nothing while
 * it is still warm.
 */
export type SkillRetentionConfig = {
  /**
   * A loaded skill whose name has not appeared in the assistant's last
   * `afterTurns` turns is replaced by a one-line reload note. At least 1.
   */
  afterTurns: number;
  /**
   * How long after the last model call the prompt cache is assumed warm.
   * Default 300000 (five minutes). `0` skips the check and always edits.
   * The age comes from the previous trip of this run, else from the newest
   * message `timestamp` in the history; with neither, the cache state is
   * unknown and nothing is edited.
   */
  cacheTtlMs?: number;
};

/** The skills options the agent reads at run time (see {@link SkillsConfig}). */
export type SkillsRuntimeSettings = Pick<
  SkillsConfig,
  "catalogPlacement" | "protectFromClearing" | "retention"
>;

/**
 * Configuration for the `skills(config)` factory.
 *
 * The metadata **catalog is always injected** (it's cheap); `inject`
 * controls whether any BODIES are auto-injected up front. Default is
 * catalog-only — the model pulls bodies on demand via `loadSkill`.
 */
export type SkillsConfig = {
  /** Stable identifier — surfaced in analytics + the catalog system block. */
  name: string;
  /** One or more sources, merged in order; later sources win on name collision. */
  sources: SkillSource[];
  /**
   * Body-injection policy. Omitted (default) ⇒ inject NO bodies; the model
   * pulls them via `loadSkill`. See {@link SkillInjectMode}.
   */
  inject?: SkillInjectMode;
  /** Hard cap on `loadSkill` calls per run. Default 5. Prevents body-load loops. */
  maxLoadsPerRun?: number;
  /** Role / context scoping — only skills whose tags intersect are catalogued. */
  scope?: { tags?: string[] };
  /** Phase 2 — self-authoring gate. Absent ⇒ the `saveSkill` tool is NOT exposed. */
  review?: SkillReviewGate;
  /**
   * How much of each description the catalog carries. Default `"summary"`
   * (the first sentence). See {@link SkillCatalogDetail}.
   */
  catalogDetail?: SkillCatalogDetail;
  /**
   * Where the catalog sits in the system prompt. Default `"after"`: behind
   * the developer's prompt as its own block, frozen for the run. Set
   * `"before"` for the old order. See {@link SkillCatalogPlacement}.
   */
  catalogPlacement?: SkillCatalogPlacement;
  /**
   * Keep `loadSkill` (and `saveSkill` with a `review` gate) out of
   * `contextEditing.clearToolResults`, merged into the caller's `exclude`.
   * Default `true`; `false` lets the clearing rule remove skill bodies.
   */
  protectFromClearing?: boolean;
  /** Replace unused loaded skill bodies with a reload note. Off by default. */
  retention?: SkillRetentionConfig;
  /** Optional sink for efficacy analytics (load/use/outcome). */
  analytics?: (event: SkillAnalyticsEvent) => void | Promise<void>;
};
