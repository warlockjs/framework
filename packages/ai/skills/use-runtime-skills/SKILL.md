---
name: use-runtime-skills
description: 'Progressive-disclosure agent skills with ai.skills({...}) and the first-class `skills` option on ai.agent — an always-injected cheap metadata catalog plus an on-demand loadSkill tool, backed by directory / url / store sources. Covers inject ("all" | {select:"semantic",topK,embedder}), maxLoadsPerRun, scope tags, the MockSkillsStore, semantic preload, and the inert-by-default Phase-2 self-authoring (saveSkill + default-DENY review gate → promote). Triggers: `ai.skills`, `SkillsConfig`, `SkillsContract`, `SkillSource`, `SkillInjectMode`, `SkillRecord`, `SkillCatalogEntry`, `loadSkill`, `loadSkillTool`, `saveSkill`, `saveSkillTool`, `SkillReviewGate`, `runReviewGate`, `MockSkillsStore`, `proceduralSkillStore`, `maxLoadsPerRun`, `inject`, `scope`, `review`, the agent `skills:` option; ''give an agent loadable skills'', ''progressive disclosure of instructions'', ''catalog of skills the model pulls on demand'', ''semantic preload of skill bodies'', ''let an agent author and review a skill''; typical import `import { ai } from "@warlock.js/ai"`. Skip: composing static system prompts — the `write-system-prompt` topic; durable agent memory tiers — the `use-ai-memory` topic; defining callable tools — the `define-ai-tool` topic.'
---

# `ai.skills()` — runtime skills with progressive disclosure

A **skill is text injected into an agent's context — it never runs code.** `ai.skills(config)` builds a `SkillsContract`: the mechanism behind the first-class `skills` agent option. The agent always injects a cheap **metadata catalog** (one line per in-scope skill) and registers a `loadSkill` tool so the model pulls a skill's full **body** only when it needs it (progressive disclosure). Bodies are withheld until loaded — keeping context lean.

## The first-class agent option (the supported way)

```ts
import { ai } from "@warlock.js/ai";
import { OpenAISDK } from "@warlock.js/ai-openai";

const openai = new OpenAISDK({ apiKey: process.env.OPENAI_API_KEY! });

const agent = ai.agent({
  model: openai.model({ name: "gpt-4o" }),
  systemPrompt: "You are a build assistant.",
  skills: {
    // a SkillsConfig OR an ai.skills(...) instance
    name: "build-skills",
    sources: [{ type: "directory", path: "./agent-skills" }],
  },
});
```

When `skills` is set the agent owns the runtime flow at execute time: it adds the always-injected catalog (and, under `inject`, the preloaded bodies) behind your system prompt as a separate block, auto-registers `loadSkill` (plus `saveSkill` only when a `review` gate is configured), and threads the run id so `maxLoadsPerRun` is enforced per execution. **Omitted ⇒ no skills behavior; the agent runs byte-for-byte as today.** The option accepts a raw `SkillsConfig` (the agent passes it to `skills()` for you) or a pre-built `SkillsContract`.

## Factory config — `SkillsConfig`

```ts
const lib = ai.skills({
  name: "build-skills", // surfaced in analytics + the catalog block
  sources: [{ type: "directory", path: "./agent-skills" }], // >= 1; later source wins on name clash
  inject: { select: "semantic", topK: 2, embedder }, // body-injection policy (see below)
  maxLoadsPerRun: 4, // cap on loadSkill calls per run. default 5
  scope: { tags: ["frontend"] }, // only skills whose tags intersect are catalogued
  catalogDetail: "summary", // "summary" (default) | "full" | "names"
  catalogPlacement: "after", // "after" (default, behind the system prompt) | "before"
  protectFromClearing: true, // default: keep skill bodies out of clearToolResults
  retention: { afterTurns: 3 }, // off by default; retire unused bodies
  review: { approve, store }, // Phase 2 — absent ⇒ saveSkill is NOT exposed
  analytics: (event) => track(event), // optional efficacy sink (errors swallowed)
});
```

### Catalog placement and detail — `catalogPlacement`, `catalogDetail`

The catalog sits **behind** the developer's system prompt as its own block, frozen for the life of a run, so editing a skill never changes the text in front of it and a provider's prompt cache for that prefix survives. The agent passes the two parts as `ModelCallOptions.systemBlocks` (stable prompt first); an adapter with prompt caching emits one text block per part and marks the first (the Anthropic adapter does, with `cacheControl.breakpoints` set). `catalogPlacement: "before"` restores the older catalog-first order and sends no blocks.

`catalogDetail` sets how much of each description the catalog carries: `"summary"` (default, the first sentence), `"full"`, or `"names"` (name and version only). For ten skills the catalog measured 1,191 tokens at full detail, 731 at first sentences, 117 at names only.

### Protecting bodies from clearing — `protectFromClearing`

With `contextEditing.clearToolResults` set, the agent adds `loadSkill` (and `saveSkill` when a `review` gate is set) to the clear-exclude list, merged with the caller's own `exclude`, on both the client-side edit and the native hint, so a loaded body is not cleared and re-read. `protectFromClearing: false` lets those results be cleared like any other.

### Retiring unused bodies — `retention`

`retention: { afterTurns, cacheTtlMs? }` replaces a loaded body the assistant has not referred to for `afterTurns` turns with a one-line reload note, and drops the thinking blocks of the turns after the edit. **Off by default.** A skill counts as used when its name appears in the assistant's text or a tool call's input within the last `afterTurns` turns; a later load of the same skill supersedes the earlier body. Rewriting the history re-pays the prompt-cache write for everything after the edit, so the rule acts only once `cacheTtlMs` (default 300000) has passed since the last model call, and does nothing while the cache is warm; `0` skips the check. The cache age comes from the run's previous trip, else the newest message `timestamp`; with neither, nothing is edited.

### Sources — `SkillSource` (discriminated by `type`, never `kind`)

- `{ type: "directory", path }` — reads `path/<folder>/SKILL.md` off disk (lazy `node:fs/promises`).
- `{ type: "url", url, headers?, policy?, cacheTtlMs? }` — `urlSource(url, options)` fetches a JSON manifest of skills through the shared `guardedFetch` / `OutboundPolicy` guard (scheme/host allowlist, post-DNS private-IP deny, byte cap, timeout, per-hop redirect revalidation) — never a raw `fetch()`. A remote skill source is a prompt supply chain (bodies flow straight into model context), so every fetched record is also runtime-validated before it can be served. `policy` tunes the guard (e.g. `hostAllowlist`); see the `secure-outbound-requests` topic. The result is cached for the source's lifetime, or `cacheTtlMs` when set; a failed fetch is never cached (the next call retries). `headers` go to the manifest's origin only — a cross-origin redirect drops them unless named in `policy.crossOriginHeaders`.
- `{ type: "store", store }` — any `SkillsStoreContract`, e.g. `MockSkillsStore`.

Sources merge in order; a later source wins on a name collision.

### Injection — `inject` (`SkillInjectMode`)

The metadata catalog is **always** injected (it's cheap). `inject` controls whether any **bodies** are auto-injected up front:

- **omitted** (default) — inject NO bodies; the model pulls them via `loadSkill`. Pure progressive disclosure.
- `"all"` — inject every body up front (small libraries only).
- `{ select: "semantic", topK, embedder?, threshold? }` — embed the run input, rank the catalog by cosine similarity, inject the top-`topK` bodies. Needs an embedder (passed here, or lazily auto-resolved).

## `SkillsContract` surface

```ts
interface SkillsContract {
  readonly name: string;
  catalog(scopeInput?: string): Promise<SkillCatalogEntry[]>; // cheap metadata, body omitted
  catalogPrompt(scopeInput?: string): Promise<string>; // catalog rendered as a system block
  preload(input: string): Promise<SkillRecord[]>; // bodies per `inject`; [] when omitted
  tools(runId?: string): AgentToolEntry<any, any>[]; // loadSkill always; saveSkill iff review
}
```

A `SkillCatalogEntry` is `Pick<SkillRecord, "name"|"description"|"version"|"tags"|"type">` — the **structural omission of `body`** is the type-level guarantee the catalog never carries skill bodies. A `SkillRecord` adds the full `body` plus `type: "authored" | "promoted" | "candidate"`.

The tool names are exported as `LOAD_SKILL_TOOL_NAME` (`"loadSkill"`) and `SAVE_SKILL_TOOL_NAME`
(`"saveSkill"`), so a `contextEditing` exclude list, a policy or an analytics filter can name them without
hard-coding a string.

## `maxLoadsPerRun` — a budget, not a throw

`loadSkill` calls are capped per run (default 5). Exhaustion is an **error RESULT the model self-corrects from**, never a throw — the tool returns `{ error }` and the loop continues. `runId` scopes both the budget and analytics correlation.

## Stores

```ts
import { ai, MockSkillsStore } from "@warlock.js/ai";

const store = new MockSkillsStore([
  { name: "scaffold", description: "Scaffold a form", version: 1, body: "...", type: "authored" },
]);
const lib = ai.skills({ name: "build", sources: [{ type: "store", store }] });
```

`MockSkillsStore` is an in-memory `SkillsStoreContract` that ships with the package (construct via `new` — it is a concrete test/utility store, not a factory-fronted primitive). It holds the latest record per name, filters out `candidate`s from `list()` / `load()`, and exposes `saveCandidate` / `promote`. `proceduralSkillStore` is also exported (unifies proven procedural memories with named skills).

## Phase 2 — self-authoring (inert by default)

Self-authoring is **gated and OFF unless a `review` gate is wired**:

- Without `review`, the `saveSkill` tool is **never registered** — a candidate can never be written, let alone injected.
- With `review: { approve, store }`, `saveSkill` writes an **INERT** `type: "candidate"` (`version: 0`), filtered out of every catalog/load until promoted.
- Candidates are stored apart from live skills: a candidate saved under the name of a live skill never replaces or hides it. `runReviewGate` promotes with `store.promote(candidate.name, { description, body, tags })`, so only the content that was approved is promoted — the built-in stores throw when the stored candidate differs.
- `saveSkill` refuses the name of a skill the library already serves unless `review.allowUpdates: true` (default `false`), and limits input: `name` 1–64 of `[A-Za-z0-9_-]`, `description` ≤ 500 chars, `body` ≤ 16,384 chars, ≤ 10 `tags` of ≤ 32 chars.
- `proceduralSkillStore` lists and loads through a catalog index and per-skill keys (one cache read, no embedding call per run); skills from earlier releases are copied over once.
- The `SkillReviewGate.approve(candidate)` is **default-DENY**: only `{ approve: true }` promotes the candidate to a new audited version (`promote` → `type: "promoted"`, `version + 1`). Anything else — `{ approve: false }`, a malformed result, or a **throw** (fail-closed) — keeps it inert. `runReviewGate(candidate, gate, emit?)` runs this and never throws (a throwing gate is a denial), emitting `promoted` / `denied` analytics events.

The three interchangeable approve shapes — a policy fn, a validator agent, a human callback — all reduce to one `Promise<{ approve: boolean; reason? }>`.

## Analytics

The optional `analytics` sink fires `catalogued` / `loaded` / `saved` / `promoted` / `denied` events `{ type, skill, version, runId?, tokens?, outcome? }`. `loaded` carries `tokens`, the estimated size of the body. (`used` is on the event union for callers that record a skill's application themselves; the library does not emit it.) Errors from the sink are swallowed (mirroring the agent's `onUsage` / `onComplete`), so analytics never crash a run.

## See also

- The `write-system-prompt` topic — static persona / instruction blocks (vs. dynamic loaded skills)
- The `use-ai-memory` topic — the procedural memory tier `proceduralSkillStore` unifies with
- The `run-ai-agent` topic — the agent the `skills` option attaches to
- The `secure-outbound-requests` topic — the `guardedFetch` / `OutboundPolicy` guard the `url` source's manifest fetch runs through
