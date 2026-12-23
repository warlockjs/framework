# AGENTS.md

> This file is the single source of truth for instructions given to AI coding
> agents working in this project. Tool-specific files (`CLAUDE.md`,
> `.gemini/GEMINI.md`, `.github/copilot-instructions.md`, `CONVENTIONS.md`, …)
> are **derived** from this file by
> [agent-kit](https://github.com/hassanzohdy/agent-kit). Edit **this** file, then
> run `npm run skills:sync` (or `npx agent-kit sync`) to regenerate them — never edit
> the derived files directly.

## Project overview

This is a [Warlock.js](https://warlockjs.dev) application — a full-stack
TypeScript, Node.js framework: APIs plus server-rendered React pages. The
framework and its companion libraries ship under the `@warlock.js/*` scope
(`core`, `web`, `cascade`, `cache`, `seal`, `auth`, `logger`, `fs`,
`scheduler`, …). API code lives under `src/app/**`, organized one module per
domain noun; pages, layouts and the document root live under `src/web/**` (the
`warlock-js-web` skill covers them).

## Skills come first — read them before anything else

**Before you work out how any package or framework feature works, read the
matching skill.** Skills are the authoritative, maintained source of truth for how
to use this project's packages and conventions. They are short and task-focused.

Whenever you need to know how to use a package (`@warlock.js/*`, `@mongez/*`) or
how to do a task (write a controller, define a model, add a migration, validate
input, cache, schedule a job, …), follow this order **strictly**:

1. **Read the relevant `SKILL.md` first.** Match the package name or the task to a
   skill's `name` / `description` / triggers, load that skill, and follow it.
2. **Only if no skill matches**, fall back to the package's own
   types / source / README under `node_modules/<pkg>`.
3. **The public internet is the last resort, not the first.** Do not web-search
   for how a `@warlock.js/*` or `@mongez/*` API works while a skill for it exists —
   the skill is more current and project-correct than anything online.

**Do not reverse-engineer how a package works by grepping for similar or existing
source files and copying their usage before you have checked the skills.** Existing
code can be outdated, mid-refactor, or simply wrong; the skill is the contract.
The rule is: **skill first, source second, web last.**

## Where skills live

- **Project conventions** — read `skills/<name>/SKILL.md` at the project root
  directly. These files are authoritative even when your agent's allowlist
  excludes local skill copies.
- **Package skills** — how to use each installed `@warlock.js/*` / `@mongez/*`
  package. These are synced from `node_modules` into your agent's skills
  directory on every install (Claude Code → `.claude/skills/`, Cursor →
  `.cursor/skills/`, GitHub Copilot → `.github/skills/`, Codex → `.codex/skills/`,
  and the equivalent directory for other agents).

Each package with several skills arrives as **one grouped skill**: a router
`SKILL.md` that lists its topics, plus one file per topic opened on demand. Open the
router, pick the topic, then read that topic's file.

If a skill you expect is missing, run `npm run skills:sync` (it also runs
automatically on `postinstall`).

Only packages listed in `agentKit.pick` in `package.json` are synced: the
`@warlock.js/*` and `@mongez/*` packages this project depends on (`warlock add`
appends the ones it installs). A skill is an instruction your agent follows, so
add a third-party package there only after reading its `skills/` folder; drop
single skills with `agentKit.omit`.

## Available project skills (`skills/`)

- **api-design** — HTTP conventions: response envelopes, status codes, pagination,
  typed controllers, resources, and routes.
- **code-standards** — TypeScript style: `interface` (contracts) vs `type` (data),
  access modifiers on every class member, no `any`, single-responsibility files
  with the documented naming suffixes, JSDoc on the public surface.
- **web-code-standards** — `src/web/**` feature boundaries, page/setup ownership, components, hooks, CSS, locales, accessible browser rendering and SSR performance checks with `optimize-ssr-performance` and `optimize-client-performance`.
- **data-and-persistence** — modeling, storing, and migrating data with
  `@warlock.js/cascade` (money as integer minor units, migrations, indexes).
- **module-boundaries** — how modules under `src/app/**` relate; one domain noun
  per module; what may import what.
- **security-baseline** — input validation at every boundary via `@warlock.js/seal`
  schemas, authentication, and secrets handling.
- **observability-and-resilience** — structured logging, retries, timeouts, and
  avoiding N+1 work.
- **testing-strategy** — Vitest test pyramid with `*.unit.spec.ts` unit tests and `*.test.ts` integration tests in `src/app/<module>/tests/`.
- **git-workflow** — conventional commits, branching, PRs, and CI gates.

## Project map (Grimoire, experimental)

`grimoire/` describes what this app does and where things are. Read the **`use-the-grimoire`** skill
before you search the code. Use the Grimoire MCP tools when your client has them; otherwise
`warlock scry --search "<request>"` first, since its answer now includes the files that change with the top hit. For every task:

1. `npx warlock scry --search "<the whole request>"`.
2. `npx warlock scry --impact <top file>` and read the `changes with` lines: they are the files that usually
   change with it.
3. Use grep only for literal text, or when the answer says `weak match`.

When you add or change behaviour, follow its sibling skills (`write-a-feature`, `record-a-change`,
`describe-an-app`, `document-a-file`, `backfill-a-grimoire`). Never edit files Warlock generates
(`grimoire/book/`, `index.json`, `bookmap.json`, `*.bookmap.json`).

## Drift controls

- Before you stop, run `npx warlock grimoire guard` and fix what it reports (the Claude Code `Stop` hook in `.claude/settings.json` runs it too). It checks the change against its task (the one you name, else the one task `in progress`): files outside the task's features and `Files:` line, deleted `@proves` tests, removed criteria or cases, edited locked tests, protected areas, and the code rules on the lines you add. With no task to read, the hook lets you stop and only notes it, so set your task's status to `in progress` first. When the hook stopped you once and you still cannot fix a finding, it lets you stop the second time; say in your report what is left.
- A task body can carry `Files:`, `Features:`, `Locked:`, `Touches:` and `Removes:` lines. Never edit a file named in `Locked:`: change the code, not the test. Ask the owner when the test itself looks wrong.
- Protected areas (migrations, auth, config, lockfile, new dependencies, the public API) change only when the task names them in `Touches:`. Approve a deliberate API change with `npx warlock grimoire approve api`.
- Never add `.only` or `.skip` to a test, and never delete an assertion to make a test pass.
- Every commit message names its task (`T-12`); the CI job `grimoire-guard` rejects commits without one.
- Code rules (`rules:` in `grimoire/settings.md`): logical CSS only (`ms-4`, `text-start`, `margin-inline-start`, never `ml-4`, `text-left`, `margin-left`), no generic error text ("Something went wrong"), discriminator fields named `type` (never `kind`), no `.js` in relative imports. When a physical side or a plain text is really meant, write `grimoire-allow <rule>: <why>` in a comment on that line or the line above.

## Screenshots and the design system

- Write the `design-system` feature first, and name `design-system` under `## Affects and affected by` in every flow with a `page` step. Its flows cover direction (RTL), components and error messages.
- Show a criterion with a scene in `e2e/*.e2e.ts`: `// @shows <feature>/<flow> AC-n` directly above `await shows(context, "<feature>/<flow> AC-n", async ({ page, language, path }) => { … })`. The scene runs once per language in `grimoire/settings.md` and saves one screenshot each; a throw fails that language. `page.mockRequests([...])` fakes a failed or unreachable server for the failure cases.
- `warlock e2e` starts a copy of the app with the environment from `.env.e2e` (else `.env`) and sets `WARLOCK_E2E=1`. Put the test database and `CACHE_DRIVER=memory` in `.env.e2e`; it is git-ignored like every env file.
- Screenshots are captured for the features a change touches (`screenshots: changed`); `GRIMOIRE_SHOTS=all npx warlock e2e` captures everything. A flow that has nothing to look at says `screenshots: false` in its front matter.
- The owner approves images and changed flows, criteria and cases: `warlock grimoire approve <id|feature/flow>` (or the tab). Never edit `grimoire/approved/` or `grimoire/screenshots/approved/` yourself, and list every `GR4017`, `GR4018` and `GR4019` from `warlock grimoire check` in your report.
- `src/web/dev/components.page.tsx` renders the app's controls for review; it answers "not found" outside development and end-to-end runs (`WARLOCK_E2E=1`). Add a control there when you add one to the app. In a multi-site app the page lives under the site that reviews controls: `src/web/$sites/<key>/dev/components.page.tsx`.

## Commands

- `npm run dev` — start the dev server (`warlock dev`)
- `npm run build` — type-check then build for production (`tsc && warlock build`)
- `npm run start` — start the production server (`warlock start`)
- `npm run migrate` / `npm run migrate.fresh` / `npm run migrate.list` — run migrations
- `npm run seed` — run database seeders
- `npm run lint` / `npm run format` / `npm run tsc` — lint and format with the selected toolchain, and type-check (`tsc --noEmit`)
- `pnpm format:file <paths>` — format only the files you changed (`npm run format` and `format:check` cover the whole `./src` tree, so other people's work gets rewritten); run it on your own files after editing them
- `npx warlock check` — verify a change: typecheck, lint, the affected tests and the framework's conventions in one report (`--changed` for only what changed); run it after every change and loop until it exits 0
- `npm run skills:sync` — re-sync skills from `node_modules` and regenerate the
  derived per-agent files from this `AGENTS.md`

## Upgrading Warlock.js

Read what changed before you bump anything:

1. `npx warlock release-notes --from <current version>` (the version in
   `package.json`, e.g. `5.36`) prints every later release, oldest first, led by
   the combined breaking changes. It reads the notes bundled in
   `node_modules/@warlock.js/core/releases/`, so it works offline; plain
   `npx warlock release-notes` shows the installed version's notes.
2. `npx warlock update` moves every `@warlock.js/*` dependency to the latest
   version and installs (`--dry-run` previews). When a release has breaking changes,
   `npx warlock upgrade --from <current> --to <version>` also applies the code
   edits they need.
3. Review any customized project skills with `npx warlock update --skills-only --diff`.
   The updater refreshes recognized originals automatically. Preserve local conventions
   and check this guide for conflicting instructions.
4. Follow each release's **Upgrade notes**.
5. Run `npx warlock check` and loop until it exits 0.

## Code style

Follow the `code-standards` skill for all
TypeScript — read it before writing or reviewing any `.ts` / `.tsx`. In short:
`interface` for contracts and `type` for data shapes, no `any`, access modifiers
on every class member, single-responsibility files with the documented naming
suffixes, and JSDoc on the public surface. The bar is senior-level clean code, not
"it compiles."

Under `src/app/<module>/`, use kebab-case filenames and match the export to the file.

- `services/create-order.service.ts` exports `createOrderService`. Every service function ends in `Service`.
- `utils/calculate-tax.util.ts` exports `calculateTax`. Put standalone helpers and constants in `utils/*.util.ts`, including `utils/max-order-lines.util.ts` for `MAX_ORDER_LINES`.
- `schema/create-order.schema.ts` exports `createOrderSchema` and its inferred type `CreateOrderSchema`.
- **Data access goes through a repository** (`repositories/orders.repository.ts`, extending `RepositoryManager`): services and controllers never call a model directly. See "Data access" in `code-standards`.

When testing is enabled, put new module tests in `src/app/<module>/tests/`.
For example, test `services/create-order.service.ts` in `tests/create-order.service.unit.spec.ts`
within the same module. Plain `.spec.ts` and `.test.ts` files boot the app in the
generated Vitest config. Neither project picks up unit specs in a project-root `tests/` folder.

## Boundaries

- Respect **module-boundaries** — do not reach across module internals.
- Never weaken the **security-baseline** — always validate input at boundaries.
- `npx warlock check` enforces these rules whichever linter the project uses:
  pass `request.validated()` (never `request.all()`) to queries and services
  (`WL9005`), give every POST/PUT/PATCH/DELETE route auth middleware or an
  explicit `public: true` (`WL9006`), wrap request-supplied redirect targets in
  `safeRedirect()` (`WL9007`), keep raw emails, tokens and request bodies out of
  logs (`WL9008`) and bound regexes that run on request input (`WL9009`). Each
  problem carries its fix; `npx warlock explain <CODE>` prints it again.
- Follow **git-workflow** for commits and branches; do not commit or push unless
  explicitly asked.
- When you are unsure how a package or feature works, **stop and read its skill**
  rather than guessing from other files or the web.

## Schema & model conventions (read before writing a model or schema)

Three things that trip everyone up on a fresh app:

- **Seal fields are REQUIRED by default.** `v.string()` is already required —
  omitting `.required()` does NOT make a field optional. Use `.optional()` to
  make one optional. `.required()` still exists (it lets you set a custom "this
  field is required" message), but it is redundant on a plain field, so the
  generated code and these docs don't use it.
- **Declare server-set foreign keys on the MODEL schema.** A controller that
  sets a column the client doesn't send (e.g. `authorId: request.locals.user.id`) must
  still have that column declared on the model's seal schema
  (`authorId: v.number()`), or `Model.create()` rejects it as an unknown key.
  The client-facing request schema and the model schema are separate, so this
  does not let a client send the FK.
- **Read model data with `get()` / `toJSON()`, never `model.field`.** A model
  instance does not expose its columns as direct properties — `post.title` is
  `undefined` at runtime and a type error. Use `post.get("title")`, or
  `post.toJSON()` in a page loader (resources are the serialization gate).

## This app (generated)

`warlock dev` rewrites everything between the two markers below from the
running app — modules, routes, models, installed skills and the commands to
verify a change. Edit outside the markers; turn it off with
`devServer.agentsMd: false` in `warlock.config.ts`.

<!-- warlock:generated:start -->

Run `npx warlock dev` (or `npx warlock agents-md --write`) to fill this section.

<!-- warlock:generated:end -->
