---
title: "Runtime skills"
description: ai.skills() and the skills agent option — a progressive-disclosure metadata catalog plus an on-demand loadSkill tool, backed by directory / url / store sources.
sidebar:
  order: 5
  label: "Runtime skills"
---

A **skill is text injected into an agent's context — it never runs code.** `ai.skills(config)` builds a `SkillsContract`: the mechanism behind the first-class `skills` agent option. The agent always injects a cheap **metadata catalog** (one line per in-scope skill) and registers a `loadSkill` tool so the model pulls a skill's full **body** only when it needs it — progressive disclosure. Bodies stay withheld until loaded, keeping context lean.

## The first-class agent option (the supported way)

```ts
import { ai } from "@warlock.js/ai";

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

When `skills` is set the agent owns the runtime flow at execute time: it adds the always-injected catalog (and, under `inject`, the preloaded bodies) behind your system prompt as a separate block, auto-registers `loadSkill` (plus `saveSkill` only when a `review` gate is configured), and threads the run id so `maxLoadsPerRun` is enforced per execution. **Omitted ⇒ no skills behaviour; the agent runs byte-for-byte as before.** The option accepts a raw `SkillsConfig` (the agent builds the `SkillsContract` for you) or a pre-built instance.

## Factory config — `SkillsConfig`

```ts
const lib = ai.skills({
  name: "build-skills", // surfaced in analytics + the catalog block
  sources: [{ type: "directory", path: "./agent-skills" }], // >= 1; later source wins on name clash
  inject: { select: "semantic", topK: 2, embedder }, // body-injection policy (see below)
  maxLoadsPerRun: 4, // cap on loadSkill calls per run. default 5
  scope: { tags: ["frontend"] }, // only skills whose tags intersect are catalogued
  review: { approve, store }, // Phase 2 — absent ⇒ saveSkill is NOT exposed
  analytics: (event) => track(event), // optional efficacy sink (errors swallowed)
});
```

At least one source is required — the factory throws otherwise.

### Sources — `SkillSource` (discriminated by `type`, never `kind`)

- `{ type: "directory", path }` — reads `path/<folder>/SKILL.md` off the local filesystem (lazy `node:fs/promises`).
- `{ type: "url", url, headers?, policy? }` — fetches a JSON manifest of skills through the [outbound policy](/v/latest/ai/reliability/outbound-policy/). `headers` (an auth token, an API key) are sent to the manifest's origin only — a redirect to another host drops them. A failed fetch is not cached: the next `list()` / `loadSkill` tries again.
- `{ type: "store", store }` — any `SkillsStoreContract`, e.g. the shipped `MockSkillsStore`.

Sources merge in order; a later source wins on a name collision.

### Injection — `inject` (`SkillInjectMode`)

The metadata catalog is **always** injected (it's cheap). `inject` controls whether any **bodies** are auto-injected up front:

- **omitted** (default) — inject NO bodies; the model pulls them via `loadSkill`. Pure progressive disclosure.
- `"all"` — inject every body up front (small libraries only).
- `{ select: "semantic", topK, embedder?, threshold? }` — embed the run input, rank the catalog by cosine similarity, and inject the top-`topK` bodies. Needs an embedder (passed here, or lazily auto-resolved). This is the **semantic preload**: it front-loads the skills the input is most likely to need, while still leaving the rest pullable on demand.

### Catalog placement and detail

The catalog sits **behind** your system prompt as its own block, built once at the start of a run and left as it is for every later trip. Editing a skill therefore never changes the prompt text in front of it, so a provider's prompt cache for your own prompt stays valid. An adapter with prompt caching receives the two parts as `ModelCallOptions.systemBlocks` (stable prompt first) and can put the cache breakpoint between them (the Anthropic adapter does, with `cacheControl.breakpoints` set: one text block per part, the marker on the first); the system message itself still carries the joined text.

```ts
ai.skills({
  name: "build-skills",
  sources: [{ type: "directory", path: "./agent-skills" }],
  catalogDetail: "summary", // "summary" (default, first sentence) | "full" | "names"
  catalogPlacement: "after", // "after" (default) | "before" (the earlier order: catalog in front)
});
```

`catalogDetail` sets how much of each description the catalog carries. For a library of ten skills the catalog measured 1,191 tokens per call with full descriptions, 731 with first sentences and 117 with names only. `"names"` suits descriptions that are long or that the model rarely needs to choose between.

The `loaded` analytics event carries `tokens`, the estimated size of the body. With `agent({ promptComposition: true })` each trip's report also lists every loaded skill with its tokens.

### Protecting skill bodies from tool-result clearing

With `contextEditing.clearToolResults` set, the agent adds `loadSkill` (and `saveSkill` when a `review` gate is set) to the clear-exclude list, merged with any `exclude` you pass, on both the client-side edit and the native hint. A loaded skill body is not cleared and re-read. Set `protectFromClearing: false` to let those results be cleared like any other.

### Retiring unused skill bodies — `retention`

A loaded body is resent on every later trip. `retention` replaces a body the assistant has not referred to for `afterTurns` turns with a one-line note naming the skill and how to load it again, and drops the thinking blocks of the turns after the edit (a provider that signs reasoning against the earlier history rejects them once it changes). It is **off by default**.

```ts
ai.skills({
  name: "build-skills",
  sources,
  retention: { afterTurns: 3, cacheTtlMs: 300_000 },
});
```

A skill counts as used when its name appears in the assistant's text or in the input of a tool call within the last `afterTurns` turns; a later load of the same skill supersedes an earlier body at once.

Rewriting the history makes the provider write its prompt cache again for everything after the edit, so the rule does nothing while the cache is warm: it acts only when more than `cacheTtlMs` (default five minutes) has passed since the last model call. The age comes from the previous trip of the run, else from the newest message `timestamp` in the history you pass in; with neither the cache state is unknown and nothing is edited. `cacheTtlMs: 0` skips the check.

The break-even is about `19 x H / S` later calls, where `H` is the tokens of history after the skill and `S` the skill's tokens: with `S` = 3,750 and `H` = 2,000 the rewrite pays for itself after about ten calls, with a larger `H` it takes longer. Illustration on a four-turn run (not a benchmark): a 3,750-token body loaded on trip 1 and never referred to is resent on trips 2 to 4, 11,250 tokens; retired before trip 3 on a cold cache, it costs about 40 tokens on trips 3 and 4.

### Scoping — `scope`

`scope: { tags: [...] }` filters the catalog to skills whose own `tags` intersect the requested set. A role-scoped agent only ever sees the skills relevant to its job, keeping the always-injected catalog block small.

### `maxLoadsPerRun`

Default 5. Caps `loadSkill` calls in a single run so the model can't loop forever pulling bodies. Exhaustion is an **error result the model self-corrects from**, never a throw: `loadSkill` returns `{ error: "skill load budget exhausted" }` and the run continues.

## How `loadSkill` works

The agent registers one `loadSkill` tool per run, closing over a per-run counter. Its input is `{ name: string; version?: number }`; on success it returns the skill **body**, which the agent loop feeds straight back to the model as a `role: "tool"` message — so the loaded procedure is visible on the next trip. Both failure modes are error results, not throws:

- past `maxLoadsPerRun` ⇒ `{ error: "skill load budget exhausted" }`;
- unknown skill ⇒ `{ error: "unknown skill: <name>" }`.

## `SkillRecord` and the catalog

```ts
type SkillRecord = {
  name: string; // stable slug — the SKILL.md folder name (or store key)
  description: string; // single-line description — the catalog line
  version: number; // monotonic; a promotion bumps this. defaults to 1
  body: string; // the full SKILL.md body, loaded on demand
  tags?: string[]; // role / context tags for scope filtering
  type: "authored" | "promoted" | "candidate";
  metadata?: Record<string, unknown>;
};
```

The catalog entry is a `Pick<SkillRecord, "name" | "description" | "version" | "tags" | "type">` — `body` is structurally absent, the type-level guarantee that the catalog never carries skill bodies.

## `MockSkillsStore` — the in-memory store

Ships with the package; backs tests and small/ephemeral libraries with zero external dependencies. Construct it directly (it's a concrete utility store, not a factory-fronted primitive):

```ts
import { ai, MockSkillsStore } from "@warlock.js/ai";

const store = new MockSkillsStore([
  {
    name: "scaffold-form",
    description: "Scaffold a react-form",
    version: 1,
    body: "...",
    type: "authored",
  },
]);

const lib = ai.skills({ name: "build", sources: [{ type: "store", store }] });
```

It holds the latest record per name, lists only non-`candidate` skills, and supports the Phase-2 `saveCandidate` / `promote` lifecycle.

## Phase 2 — self-authoring (inert by default)

An agent can author a new skill, but **the machinery is inert unless you wire a `review` gate**. With no `review`:

- the `saveSkill` tool is **never registered** — a candidate can't be written, let alone injected.

With a `review` gate, `saveSkill` is exposed; it writes an INERT `type: "candidate"` (filtered out of the catalog and `loadSkill`). A candidate is only ever surfaced after the **default-DENY** gate promotes it:

```ts
const lib = ai.skills({
  name: "self-improving",
  sources: [{ type: "store", store }],
  review: {
    store, // where promoted skills are written
    approve: async (candidate) => {
      // a policy fn, a validator agent, or a human callback — all reduce to this Promise
      return { approve: candidate.body.length > 50, reason: "too thin" };
    },
  },
});
```

`approve` resolving `{ approve: true }` promotes the candidate to a new audited VERSION; anything else — including a throw, treated as deny — keeps it inert. The gate is default-DENY by design: nothing the agent writes becomes live without an explicit approval.

Candidates are kept apart from live skills and bound to what was reviewed:

- **A candidate never touches a live skill.** Saving a candidate under the name of a promoted or authored skill leaves that skill catalogued and loadable; only a promotion replaces it.
- **Promotion is bound to the approved content.** `runReviewGate` calls `store.promote(candidate.name, { description, body, tags })`, and the built-in stores promote only a stored candidate with exactly that content. A different candidate written under the same name while the reviewer was deciding is never promoted; the store throws instead. A custom store receives the same second argument.
- **Existing names are refused by default.** `saveSkill` returns an error result asking for a new name when the library (or the review store) already serves a skill by that name. Set `review.allowUpdates: true` to let the agent propose updates to existing skills (they still go through the gate).
- **Input limits.** `saveSkill` accepts a `name` of 1–64 letters, digits, `-` or `_` (starting with a letter or digit), a `description` up to 500 characters, a `body` up to 16,384 characters and at most 10 `tags` of up to 32 characters each. Anything larger is refused as invalid tool input, so the model retries within the limits.

```ts
review: {
  store,
  approve,
  allowUpdates: true, // default false — let saveSkill propose a new version of an existing skill
},
```

### `proceduralSkillStore` storage

`proceduralSkillStore({ embedder, store })` keeps a catalog index (`<namespace>.__skills__.index`) and one key per live skill, so listing the catalog and `loadSkill` are a single cache read each — no embedding call and no similarity scan on every run, and no 1,000-skill ceiling. Candidates live under their own keys until promoted; a promoted skill is also remembered in the procedural memory tier. Skills stored by an earlier release (one procedural memory per name) are read once with a similarity recall and copied to this layout the first time the index is missing.

## When to use runtime skills

- Reach for skills when an agent has **many** possible procedures but only needs a few per run — a catalog plus on-demand loading keeps every run's context small while the full library stays reachable.
- Use [`ai.systemPrompt`](/v/latest/ai/prompts/write-system-prompts/) instead for the always-on persona and instructions — that's the fixed framing, not a pullable catalog.
- Use [`ai.memory`](/v/latest/ai/reliability/persist-ai-data/) for accumulated factual recall across runs; use [`ai.rag`](/v/latest/ai/rag/run-rag/) for grounding answers in a document corpus. Skills are _procedures the model loads_, not _facts it recalls_ or _documents it cites_.

## Related

- [Write system prompts](/v/latest/ai/prompts/write-system-prompts/) — the always-on framing, complementary to a pullable catalog.
- [Persist AI data](/v/latest/ai/reliability/persist-ai-data/) — `ai.memory` recall tiers.
- [Run RAG](/v/latest/ai/rag/run-rag/) — document grounding with citations.
- [Define tools](/v/latest/ai/tools/define-tools/) — the tool surface `loadSkill` / `saveSkill` are built on.
