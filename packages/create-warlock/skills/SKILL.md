---
name: create-warlock
description: 'Scaffold Warlock apps with `npm create warlock@latest` or `npx create-warlock`; the CLI entry exports `parseFlags`, `packageVersion` and default `createApp`. Use for "create a project", "start a backend or SSR app", choose a database, AI adapters, features or linting, and automate setup with `--yes` and `--pm=npm`. Not this package → @warlock.js/core for extending an existing app; @warlock.js/web for page APIs.'
---

# create-warlock — scaffold a new project

`create-warlock` builds a fresh Warlock.js project: it copies the `warlock` template, substitutes the project name, wires the chosen database driver into `.env` (or, when you opt out with `--db=none`, removes `src/config/database.ts`), derives `agent-kit` targets into the generated project, then delegates every optional package install to the project's own `warlock add` so dependency versions are never duplicated by the scaffolder.

For a Web project, keep the generated `web-code-standards` skill and its AGENTS entry. They direct page work to the installed Web SSR and client performance skills. Check query counts, transferred bytes and interaction behavior on the first representative page before adjusting the starter budgets.

## The shape

```bash
# Default: choose API-only or full-stack web, then a database unless a DB flag already answered it
npx create-warlock my-app

# Fully headless — one command scaffolds the whole app, no prompts at all
npx create-warlock my-app --yes --db=postgres --features=test,redis --ai=ai-openai

# The one structural fork
npx create-warlock my-web-app --yes --stack=web

# No database at all
npx create-warlock my-api --yes --no-db --features=test

# The full long-form wizard, one prompt at a time
npx create-warlock --interactive
```

The first positional argument is the project name; it also becomes the directory created under the current working directory. If that directory already exists, the command aborts — it never overwrites.

## Three modes

1. **Default (a TTY, no `--yes`, no `--interactive`)** — asks the project name (if not already given), API-only or full-stack web (`--stack`), then a database unless `--db` or `--no-db` already supplied it. The stack is the only choice that changes the generated app's shape.
2. **`--yes` (or no TTY at all — CI, a script, an agent harness)** — fully headless. Every answer comes from a flag or its default; nothing is ever prompted, and stdin is never read.
3. **`--interactive` (alias `--customize`)** — the full long-form wizard: project name, package manager, database driver, features, AI providers, lint/format toolchain, git, JWT — one prompt after another, exactly like earlier `create-warlock` releases.

**Without a terminal, `--yes` is not required.** When stdin is not a TTY — CI, a
script, a container, an agent harness — the scaffolder does not try to prompt,
regardless of which of the three modes was requested. If the flags already
answer everything it needs, it simply scaffolds. Prompting is the fallback,
not the precondition.

Only a question that genuinely cannot be answered stops the run, and in practice
that is just the project name, the one required answer with no default:

```
A project name is required and no terminal is available to ask for one. Pass it as
the first argument or --name=<name>. Non-interactive flags: --yes, --pm=npm,
--db=<driver>|--no-db, --features=<list>, --ai=<list>, --lint=<oxc>, --git|--no-git, --jwt|--no-jwt.
```

## After scaffolding: the decisions summary

Because almost every choice defaults silently, `create-warlock` prints what it
decided right after scaffolding, e.g.:

```
Using npm · database: none · lint: oxc · agent-kit targets: claude
Features: none
  change these — package manager: --pm, database: --db/--no-db, agents: --agents,
  features: --features, ai: --ai, lint: --lint, git: --git/--no-git, jwt: --jwt/--no-jwt — or
  re-run with --interactive for the full wizard.
```

## Flags

| Flag                           | Takes value | Default                                                                                        | Purpose                                                                                                 |
| ------------------------------ | ----------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `<positional>` / `--name`      | yes         | — (required)                                                                                   | Project name + target directory.                                                                        |
| `--stack`                      | yes         | `api`                                                                                          | `api` or `web` — the structural choice; `web` seeds `web`, `shadcn`, and `design-system` by default.    |
| `--db`                         | yes         | `mongodb`                                                                                      | Database driver key (`mongodb`, `postgres`, or `none`).                                                 |
| `--no-db`                      | no          | —                                                                                              | Opt out of a database — shorthand for `--db=none`.                                                      |
| `--pm`                         | yes         | inferred (`npm_config_user_agent` / system)                                                    | Package manager — use `npm` for the commands in this guide.                                             |
| `--features`                   | yes (CSV)   | none, or `["web", "shadcn", "design-system"]` when `--stack=web` and `--features` is not given | Comma-separated optional feature keys. An explicit `--features` always wins over the `--stack` default. |
| `--lint`                       | yes         | `oxc`                                                                                          | `oxc` (Oxlint/Oxfmt); removed or invalid values fail before writes.                                     |
| `--ai`                         | yes (CSV)   | none                                                                                           | Comma-separated AI provider keys (auto-pulls `@warlock.js/ai`).                                         |
| `--agents`                     | yes (CSV)   | `claude`                                                                                       | Comma-separated `agent-kit` targets — see below.                                                        |
| `--git` / `--no-git`           | no          | off                                                                                            | Initialize a Git repo (`git init` + `main` branch + initial commit).                                    |
| `--jwt` / `--no-jwt`           | no          | off                                                                                            | Generate JWT secrets via the project's `jwt` script.                                                    |
| `--yes` / `-y`                 | no          | off                                                                                            | Fully headless mode.                                                                                    |
| `--interactive`, `--customize` | no          | off                                                                                            | Restore the full long-form wizard.                                                                      |

If selected feature dependencies do not install, JWT generation is skipped and reported rather than retried through
the package manager.

Value flags accept either `--db=postgres` or `--db postgres`. Unknown `--pm` / `--db` / `--features` / `--ai` / `--agents` / `--lint` values fail fast before any write or install.

`--help`/`-h` and `--version`/`-v` short-circuit before anything else — no prompt, filesystem write, or network call, and `--help` wins even over a positional project name. `--version` prints the installed `create-warlock` version. `--help` lists every flag above together with its default.

## `--agents` and agent-kit targets

`--agents` picks which `agent-kit` targets the generated project derives
docs/skills for (written into the scaffolded `package.json`'s `agentKit.targets`
when it differs from the default). The default, `claude`, is a tiny built-in
fallback that always works — even fully offline. Any other target
(`cursor`, `codex`, `kiro`, `copilot`, `antigravity`, `opencode`, `amp`,
`goose`, …) is validated against the list published at
https://mongez.js.org/agent-kit/llms.txt, fetched once and cached locally. If
that fetch fails for an explicitly requested non-default target, the run fails
visibly and names every target it _could_ determine — it never silently
guesses.

Every scaffold also writes `agentKit.pick`: the allowlist of packages whose
skills `agent-kit sync` copies into the agent's skills folder — the
`@warlock.js/*` and `@mongez/*` packages in the generated `package.json`.
`warlock add` appends the ones it installs later. Without the allowlist, sync
would copy the `skills/` folder of every package in `node_modules`, transitive
ones included.

## Valid keys

**Database drivers** (`--db`):

| Key        | Default port | Status                                                                   |
| ---------- | ------------ | ------------------------------------------------------------------------ |
| `mongodb`  | 27017        | available                                                                |
| `postgres` | 5432         | available                                                                |
| `mysql`    | 3306         | coming soon (disabled in the wizard)                                     |
| `none`     | —            | opt out — no driver, no driver package, `src/config/database.ts` removed |

**Features** (`--features`): `react`, `react-email`, `mail`, `ses`, `image`, `s3`, `redis`, `scheduler`, `herald`, `socket`, `test`, `access`, `web`, `tailwind`, `shadcn`, `mantine`, `notifications`, `process`.

**AI providers / packages** (`--ai`): `ai-openai`, `ai-google`, `ai-anthropic`, `ai-bedrock`, `ai-ollama`, plus the capability packages `ai-tools`, `ai-panoptic`, `ai-workspace`. Any pick auto-pulls the core `@warlock.js/ai` package.

## Interactive selectors

The default flow and Customize both use the same database selector: MongoDB
and PostgreSQL, with MySQL shown as disabled, then **None**. **None** is
`--db=none` / `--no-db`: no driver feature is added, `src/config/database.ts` is removed, and so is everything model-backed: the `users`, `auth` and `posts` example modules, `src/config/auth.ts`, the `@warlock.js/auth` dependency and typings augmentation, the `guarded` route helper, the migrate / seed / jwt scripts, and the `DB_*` entries in `.env`. JWT secret generation is skipped. Home, contact, locale, uploads and shared stay. A supplied database
flag skips the default-flow selector.

In Customize's AI multiselect, pressing Enter with no selection skips AI.
**None** is the last option and also skips AI when it is the sole choice.
Selecting **None** alongside a provider or capability is invalid: the wizard
shows a warning and returns to that selector with the non-**None** choices
retained for correction. Noninteractive `--ai` flag semantics are unchanged.

> The scaffolder holds **no dependency versions** for these — the keys map to `warlock add <key>`, whose feature map in `@warlock.js/core` is the single source of truth. A feature that resolves there will install; one that does not is rejected.

## What gets generated

```
my-app/
├─ .env                         # copied from .env.example, name + DB driver/port substituted
├─ .env.example
├─ .gitignore                   # renamed from the template's _.gitignore
├─ package.json                 # "name" set to the project name
├─ tsconfig.json
├─ warlock.config.ts
└─ src/
   ├─ config/                   # app, auth, cache, database, http, log, mail, repository, storage, tests, validation
   └─ app/
      ├─ auth/                  # controllers, schema, services, requests, utils, OTP model + migration
      ├─ users/                 # model, migration, resource, repository, create + list controllers, schema, events, seeds, commands
      ├─ posts/                 # sample module — model, migration, resource, schema, create + update controllers
      ├─ uploads/               # routes.ts mounts core's uploadedFileController; named image variants go in src/config/uploads.ts
      └─ shared/                # router/locale utils, home page, scheduler
```

The template ships a working auth module (login / logout / logout-all / refresh / me / forgot + reset password via OTP), a `users` module, and a sample `posts` module — all using the current framework surface: schemas via `v` from `@warlock.js/seal`, controllers typed with `GuardedRequestHandler` carrying a `.validation = { schema }`, models on `@warlock.js/cascade`, and declarative migrations via `Migration.create`.

Starter defaults to keep when editing the template: `fileUploadLimit` 10 MB, CORS limited to `CORS_ORIGINS`, `compression: true`, 1-hour access tokens with 7-day rotating refresh tokens (`accessToken` / `refreshToken` keys, never `jwt`) stored as digests (`hashTokensAtRest: true`), a production `ConsoleLog({ minLevel: "info" })`, `maxSize: 10_000` on the memory caches, `.env.*` git-ignored, `/users` behind `adminMiddleware` (`role: "admin"`), post updates limited to the author, and reset codes from `node:crypto` stored as a keyed hash with a 5-attempt cap and an `["email", "ip"]` throttle.

## Setup steps the scaffolder runs

1. Copy template → substitute name → wire `DB_DRIVER` / `DB_PORT` into `.env` (or, for `--db=none`, remove `src/config/database.ts` and the model-backed modules, see below) → write `agentKit.pick` and any non-default `--agents` targets (`agentKit.targets`) into `package.json`.
2. Install base dependencies (so the `warlock` binary exists).
3. `npx --no warlock add <driver> <features...> <ai...> --no-install`, then one batched install. The `<driver>` is omitted for `--db=none`. `npx --no` runs the project's own bin and never downloads the unrelated `warlock` package from the registry.
4. Remove the scaffold-only `minimumReleaseAgeExclude` from `pnpm-workspace.yaml`, then `git init` (if `--git`).
5. `jwt` script (if `--jwt`) — otherwise `npx --no warlock --warm-cache`.
6. Print the decisions summary.

Failures surface the error and halt; there is no rollback. After it finishes, `cd my-app` and run the dev server.

## Gotchas

- **The target directory must not already exist** — the command exits rather than merge into it.
- **`--db=none` / `--no-db` scaffolds without a database** — no driver, no driver package, `src/config/database.ts` is deleted, and the model-backed example modules (`users`, `auth`, `posts`) with `src/config/auth.ts`, `@warlock.js/auth`, the `guarded` route helper, the migrate / seed / jwt scripts and every `DB_*` line in `.env` are removed (JWT generation is skipped). The app boots with no database; add one later with `warlock add mongodb|postgres`.
- **`--ai` never takes `ai` itself.** Pick a provider (`ai-openai`, …); the core `@warlock.js/ai` package is pulled in transitively.
- **`mysql` is disabled** in the wizard; passing `--db=mysql` resolves the driver record but the driver is marked coming-soon.
- **Versions are not the scaffolder's job.** If a feature installs the wrong version, the fix is in core's `warlock add` feature map, not here.

## See also

- The `run-app` topic of the `warlock-js-core` skill — `warlock dev` / `build` / `start` once the project exists.
- The `create-module` topic of the `warlock-js-core` skill — generate a new module inside the project.
- The `add-connector` topic of the `warlock-js-core` skill — what `warlock add` wires when a feature pulls a connector.

The project-ready summary wraps the complete feature list to your terminal width.
Terminals narrower than 50 columns get a plain list; piped output uses 80 columns.

## Custom feature groups

`--customize` opens a section menu for optional features. Open a section to edit
its checklist; **Select all** includes the remaining features while preserving
items you explicitly unticked. The category cursor stays on the last edited
section. Section
counts update when returning to the menu, and **Continue** keeps the selection.
Flags preselect their existing feature keys. Both menus and checklists retain
terminal paging. The decisions overview previews up to six feature/AI keys with
a total count; the success screen shows the complete list.

## Oxlint and Oxfmt

Oxlint **1.88.0** and Oxfmt **0.73.0** are the only supported tools. New apps
pin TypeScript **7.0.2** and include `.oxlintrc.json`, `.oxfmtrc.json`,
`.oxfmtignore`, and VS Code settings for `oxc.oxc-vscode`.
`--lint=oxc` is optional; `--lint=eslint` fails with the 5.34.0 removal message.
The wizard has no toolchain choice.

```bash
npm create warlock@latest my-app -- --yes
cd my-app
npm run lint:check
npm run format:check
```

Oxlint enables `"categories": { "correctness": "error" }`, unused-variable/import
checks, explicit class accessibility and type-import style. Oxfmt sorts imports
with `"sortImports": { "newlinesBetween": false, "internalPattern": ["app/", "web/", "@shared/"] }`.
It keeps built-ins, packages, internal aliases and relative imports in one block.
Formatting retains unused imports; lint reports them. Local package scripts use
`oxlint`, `oxfmt` and `tsc` directly. The non-mutating scripts are `lint:check`
and `format:check`. Background checks run TypeScript and configured Oxlint.

## Migration

ESLint and Prettier support was removed in **5.34.0**. Oxlint/Oxfmt is the only
supported toolchain. `--lint eslint` and `healthCheckers.eslint` are removed.
Install the new core release and `ts-morph`, then migrate an existing app:

```bash
npm install --save-dev ts-morph
npx warlock upgrade --from 5.33 --to 5.34.0 --dry-run
npx warlock upgrade --from 5.33 --to 5.34.0
npm install
npm run format
npm run lint:check
npx warlock check
```

The `oxc-toolchain-removal` step reapplies the preserved 5.33 `oxc-toolchain`
migration when legacy configs, scripts or dependencies remain. Apps upgrading
from 5.32 can still use `npx warlock upgrade --from 5.32 --to 5.33.0` first.
It replaces standard scripts/dependencies, pins TypeScript 7.0.2, updates generated
editor settings, removes `healthCheckers.eslint` and selects Oxlint. A generated
`.prettierignore` becomes `.oxfmtignore`; Oxfmt scripts read it explicitly.

Literal custom rules are translated without executing the config. Per-folder
`no-restricted-imports` and `no-restricted-exports` become Oxlint overrides with
file/exclusion patterns. Supported `@typescript-eslint/*` rules become native
`typescript/*` rules (or native base rules). Options are checked against the
pinned Oxlint 1.88.0 schema. Type-aware equivalents enable `options.typeAware`
and add `oxlint-tsgolint@7.0.2004` to the app's dev dependencies.
`unused-imports/no-unused-imports` uses `no-unused-vars` with safe import fixes;
Oxlint shares the severity for imports and variables, so differing active
severities are reported for review.

Only unsupported rules/options, computed or imported settings, selectors such
as `no-restricted-syntax`, and conflicting existing Oxc rules need manual review.
Each finding names its source `file:line`, rule and affected file patterns.
Fully ported lint configs are removed; configs with findings remain for reference
until those findings are addressed. Existing Oxc rules are kept on conflict.
`--dry-run --json` reports the same plan without writes. Customized formatting,
editor settings and nonstandard scripts can also require review.

**Upgrading:** new and migrated template configs enable
`"categories": { "correctness": "error" }`. Address the additional diagnostics;
existing Oxc configs retain their categories. A real lockfile beside a workspace
marker determines the installer: `package-lock.json` plus `pnpm-workspace.yaml`
without `pnpm-lock.yaml` now produces `npm install`.

## Starter browser checks

Full-stack web projects include `e2e/home.e2e.ts`. Run `npx warlock e2e` with
Chrome or Edge installed. The spec builds and starts an owned app copy, visits
`/` at 1280×800 and 390×844, then calls `page.assertAccessible()`,
`page.assertViewport()` and `page.screenshot("home")`. API-only scaffolds omit
this web spec. The fixture excludes dotenv files and production data directories;
provide disposable service configuration explicitly if you add database-backed
features. A database-free scaffold needs no external database.

## Test projects

`npx create-warlock my-project --yes --features=test` delegates to `warlock add test`:
unit `*.spec.ts` outside `tests/` runs without Warlock setup, integration `*.test.ts`
and specs under `tests/` use framework setup and the generated cleanup runner.
The template pins Vitest 5.0.5. See the generated `testing-strategy` skill for
`setupTest({ mode: "unit", importModule })`, opt-in `tests.lifetime: "worker"`,
`tests.resetBetweenFiles`, profiling and the changed-tests release gate.

## Shared form controls

`npx create-warlock app --yes --stack=web` includes Tailwind, shadcn primitives
and the app-owned design system. `--features=tailwind,shadcn` also includes it.
An explicit `--features` replaces the preset. Import the generated default
exports from `web/design-system/components/<kebab-name>`; use `Form` from
`@mongez/react-form` directly. For example:

```tsx
import TextInput from "web/design-system/components/text-input";

<TextInput id="profile-name" name="name" label="Name" hint="Display name" />;
```

All fourteen controls, props and hooks are documented by the Web
`build-accessible-controls` topic and the generated `web-code-standards` skill.
Existing apps use `npx warlock add tailwind`, then `npx warlock add design-system`.

`--ui=<shadcn|mantine|none>` (or `--features=mantine`) picks the UI kit for web apps;
`--ui=mantine` scaffolds the Mantine kit without Tailwind, with the same design-system
controls. The kits exclude each other, so `shadcn` plus `mantine` is refused before any
file is written. The interactive "Full-stack web" choice asks for the kit.

Starter controllers include `responseSchema`. Keep these contracts aligned when changing returned bodies, for example `homePageController.responseSchema = { 200: { body: { message: "string", version: "string", docs: "string" } } };`.

Feature picker labels stay compact enough for a 40-column terminal; hints are shortened or omitted when necessary. The existing-Tailwind design controls choice keeps its feature value when its display label is shortened.

For generated form controls, return the save promise from `onSubmit` to finish the form's submitting lifecycle before a second submission. In jsdom control tests, provide a scoped ResizeObserver adapter because jsdom does not calculate layout.

## Scaffold details

- Features with a native build script are approved for pnpm: `image` (`sharp`), `queue` and `bull-board` (`msgpackr-extract`).
- `npm run format:file -- <paths>` formats only the given files; `format` and `format:check` cover all of `./src`.
- `warlock e2e` reads `.env.e2e` (else `.env`) and sets `WARLOCK_E2E=1`; the starter's components page and memory cache fallback follow it. In a multi-site app the components page lives under `src/web/$sites/<key>/dev/`.
