# Workspace checks

`node scripts/check-public-text.mjs` (also `pnpm check:public-text`) scans the
git-tracked files under `packages/`, `docs/src/` and `docs/public/` (the deployed
llms files) for internal report identifiers and private application names, so
local build output (`esm/`, `cjs/`, `coverage/`, `.astro/`) never produces a hit.
Outside a git work tree it walks those directories instead, skipping dependency
directories and dist output. Configure the names in
`scripts/public-text.config.json`; matching is literal and case insensitive, for
identifiers as well as names. Binary files are excluded. Missing `packages/` or
`docs/src/` fails the check. Diagnostics name each file and line.
CI and the release gate both run this check before artifacts are built.

Run its regression tests with `node --test scripts/check-public-text.test.mjs`.

`node scripts/check-runtime-constants.mjs` (also `pnpm check:runtime-constants`) enforces the
runtime-constants rule from `AGENTS.md`: a column-0 `const UPPER_CASE = <number or numeric expression>` in
`packages/*/src` must be named `DEFAULT_*` or carry `// fixed: <reason>` on the line above. Specs, fixtures,
`.d.ts` and generated files are skipped. `scripts/runtime-constants-baseline.json` holds the backlog from before
the rule (keyed by file and name); only findings outside it fail, entries that no longer exist are listed as
stale (`--strict` fails on them), `--update` rewrites it and `--json` prints machine output. Exit codes are
documented in the script header. Tests: `node --test scripts/check-runtime-constants.test.mjs`.

`releases/` (the family release summaries) is scanned too. `@warlock.js/core` ships
those summaries for `warlock release-notes`, but a package ships only paths inside its own root, so `packages/core/releases/` holds a copy.
`node scripts/sync-release-notes.mjs` refreshes it (`--check` fails on a difference,
and CI runs that), and the release gate syncs it before checking the working tree and
refuses a version with no `releases/<version>-summary.md`. Tests:
`node --test scripts/sync-release-notes.test.mjs`.

## App skill snapshots

After changing `packages/create-warlock/templates/warlock/skills/`, run
`pnpm sync:app-skills` and include `packages/core/app-skills.json` in the same
change. The snapshot contains the current Markdown and SHA-256 hashes of earlier
templates per skill. The initial hashes came from Create Warlock release revisions
from 5.20 through 5.72. Only add known template versions to this history.
`packages/core/src/updater/app-skills.spec.ts` checks the snapshot against the
starter. Core ships it outside its own `skills/` to keep project and package
instructions separate.

## Oxlint adoption

`pnpm lint:oxlint` runs the exact pinned Oxlint version with the root
`.oxlintrc.json`: correctness and suspicious rules plus TypeScript, import, React
and Unicorn plugins. All package lint commands use Oxlint; formatting uses Oxfmt.
CI reports this step without blocking while existing diagnostics are addressed;
remove `continue-on-error` when the repository has no errors. The normal root
script exits nonzero for errors, so it can become blocking without changing rules.
Type-aware linting is not enabled in this initial configuration; it requires a
separate matching native type-checker dependency and configuration.

See the [official Oxlint configuration reference](https://oxc.rs/docs/guide/usage/linter/config-file-reference)
for supported rules and categories. The configuration regression test runs the
real pinned binary against failing and clean TypeScript fixtures.
