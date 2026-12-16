---
name: update-packages
description: 'Keep a project current with `warlock update` — bump every `@warlock.js/*` dependency in package.json to its latest published version (range operator preserved), then run the lockfile-detected package manager install. Also covers the `warlock dev` update notice, its `u` update-and-restart keyboard shortcut, and the `devServer.checkForUpdates` toggle. Triggers: `warlock update`, `--no-install`, `--dry-run`, `--check`, `checkForUpdates`, `fetchLatestVersion`, `isNewerVersion`; "update warlock packages", "upgrade the framework", "is there a new warlock version", "update notice in the dev server", "press u to update", "dev server keyboard shortcut", "update check offline", "bump @warlock.js/* to latest"; typical CLI `warlock update`. Skip: dev/build/start runtime — the `run-app` topic; writing a custom command — the `write-cli-command` topic; installing a NEW feature package (auth, mail, storage) — that is `warlock add`; releasing/publishing the framework — workspace release tooling, not this command.'
---

# Warlock — update the framework

`warlock update` upgrades a project's Warlock packages in one step, and `warlock dev` tells you when an upgrade is available. Because the whole `@warlock.js/*` family ships in **lockstep** — every package shares one version — keeping them in sync is the normal case, and this command does exactly that.

## Read what changed first

Before upgrading, run `npx warlock release-notes --from <current>` (the version in
`package.json`, e.g. `5.36`). It prints the summary of every release after it, oldest
first, led by a combined list of breaking changes, from files shipped in the installed
`@warlock.js/core`. It also checks warlockjs.dev for releases newer than the installed one
(without `--to` the range runs to the latest release; `--offline` skips the check, and a
failed check only adds one warning line). It needs no booted app; `--json` prints the same as
data, with `installedVersion`, `latestVersion` and per release `installed` and `source`
(`"bundled"`, `"remote"` or `"npm"`). An older core still reads current notes: it asks the release
host, and `--version <v>` falls back to the summary published inside `@warlock.js/core@<v>` on npm
when the host has nothing or cannot be reached. `--host <https address>` or
`WARLOCK_RELEASE_NOTES_URL` points it at another host.
Run `npx warlock release-notes --json` before upgrading and before reporting a framework
bug: a newer release may already have fixed it. Read it, then run `warlock update` or `warlock upgrade`. Both end with a
`What's new:` line naming the command.

## `warlock update` vs `warlock upgrade`

`warlock update` updates packages and refreshes unchanged project skills.
When a release has breaking changes, use
`warlock upgrade --from <current> --to <version>` (`--dry-run` first), e.g.
`warlock upgrade --from 5.30 --to 5.31.0`: it moves the packages to that release
AND applies the code edits its breaking changes need, listing the rest with
`file:line`. Pass `--from`: the command ships with the new release, so once it
is installed the detected `@warlock.js/core` is already the target. See the
`upgrade-from-5-29` topic.

To learn what an upgrade will break before touching the project, run
`warlock upgrade --check --from <current> --to <version>`. It copies the app
(without `node_modules`, `.git` and `storage`) to a temporary directory, applies
the upgrade there, installs there with the detected package manager, then runs
typings, typecheck, `warlock doctor` and the `unit` Vitest project, and reports
the breaking changes that hit the app and each step's result. The real project
is never written. It runs one command at a time at low priority with a heap cap
(`--memory-mb`, default 4096) and a time limit (`--timeout-minutes`, default 20);
`--skip-install` stops after applying the upgrade to the copy, `--keep` leaves
the copy on disk. Exit code 1 when a step failed.

## `warlock update`

```bash
warlock update                  # bump every @warlock.js/* dep to latest, then install
warlock update --no-install     # rewrite package.json only; install yourself later
warlock update --dry-run        # show what would change; touch nothing
warlock update --check          # same, but exit 1 when behind — a CI gate
warlock update --no-skills      # update packages and leave root skills alone
warlock update --skills-only    # use installed templates without a registry request
warlock update --skills-only --diff  # show differences without writing
```

| Flag            | Type    | Purpose                                                                             |
| --------------- | ------- | ----------------------------------------------------------------------------------- |
| `--no-install`  | boolean | Rewrite the versions in `package.json` without running the package manager install. |
| `--dry-run`     | boolean | Report which packages would be updated without writing package.json or installing.  |
| `--check`       | boolean | Like `--dry-run`, but **exits 1** when any package is behind.                       |
| `--no-skills`   | boolean | Skip the root project skill refresh.                                                |
| `--skills-only` | boolean | Compare existing project skills with the installed core and update known originals. |
| `--diff`        | boolean | With `--skills-only`, show a read-only diff including local edits.                  |

`--check` is the CI form — its exit code carries the answer:

| Exit | Meaning                                   |
| ---- | ----------------------------------------- |
| `0`  | Every `@warlock.js/*` package is current. |
| `1`  | At least one package is behind.           |
| `2`  | A registry lookup failed.                 |

Both flags imply a dry run, so neither ever writes to `package.json`.

**Project skills.** After a successful install or when packages are already current,
`warlock update` checks each existing `skills/<name>/SKILL.md` at the app root.
It replaces a file only when its SHA-256 matches an earlier Create Warlock
template for that skill, ignoring CRLF versus LF. It leaves local edits, unknown
versions, unrelated skills and `AGENTS.md` alone. Deleted and optional skills
stay absent. Linked paths are skipped with a warning.

`--no-install` skips the refresh. After installing manually or upgrading from a CLI
that predates this feature, run `warlock update --skills-only` once. Use
`--skills-only --diff` to inspect local changes privately before merging them.
`--skills-only --check` is read-only and exits 1 for pending stock updates.
Custom files alone do not fail this check. Package previews cannot inspect future
templates until the new core is installed.

When the app declares agent-kit and allows local copies, Warlock runs
`agent-kit sync --skills-only` after changes. It preserves `agentKit.pick` and
`agentKit.omit`. A package-only allowlist can exclude local copies. Agents can
still read the updated files directly from the project root. Check older
`AGENTS.md` files for local instructions that conflict with an updated skill.

What it does, in order:

1. Reads the project's root `package.json`.
2. Collects every `@warlock.js/*` package across `dependencies` and `devDependencies`. Only the `@warlock.js/` scope is considered — `create-warlock` and unrelated dependencies are never touched.
3. Looks up each package's latest version on the npm registry, in parallel.
4. Rewrites each matching spec, **preserving the range operator**: `^4.2.0` → `^4.3.0`, `~4.2.0` → `~4.3.0`, an exact `4.2.0` → `4.3.0`. Specs that are not a plain semver — `workspace:*`, `*`, `latest`, git/file URLs — are left exactly as written, and any package already at or ahead of latest is skipped.
5. Runs the project's install to reconcile `node_modules`. The package manager is chosen in this order, and the command always prints which one it picked and why:
   1. the `packageManager` field in `package.json`;
   2. the manager that installed `node_modules` (the marker it left there: npm's `node_modules/.package-lock.json`, the pnpm `.pnpm` folder or `.modules.yaml`, yarn's `.yarn-state.yml` or `.yarn-integrity`, bun's `.bun`);
   3. the nearest lockfile that lists every dependency in `package.json`; when several remain, `bun.lock` wins and otherwise the most recently modified one;
   4. a workspace file, only when no lockfile exists at all.

   A stale workspace file next to an old lockfile never outranks the lockfile your installs actually use. Skipped with `--no-install`.

With npm it first removes the `@warlock.js/*`, `vite`, `vitest`, `@vitest/*` and `@vitejs/*` entries from `package-lock.json`, so one `npm install` re-resolves them together (the family's peers name each other). **Use npm 11.6.2 or newer**: npm 10.9, bundled with Node 22.15, can fail with `ERESOLVE` or an arborist `edgesOut` crash; the command warns when npm is older, and `npx npm@11 install` is the way around it.

The family's packages pin each other to the exact same version (lockstep), so a mixed set is not a valid install. `warlock check` reports it as `WL8010`; fix it with `warlock update`. `warlock upgrade` never moves a package down: one already newer than `--to` is left and listed.

| Lockfile                 | Manager |
| ------------------------ | ------- |
| `bun.lock` / `bun.lockb` | bun     |
| `package-lock.json`      | npm     |
| `yarn.lock`              | yarn    |
| `pnpm-lock.yaml`         | pnpm    |
| _none_                   | npm     |

Each manager runs its own install command (`warlock add` uses the matching add command). Set `"packageManager"` in `package.json` to pin the choice.

Among lockfiles of equal standing, Bun is checked **first**: a Bun project may also carry a `yarn.lock` (Bun writes one for tooling compatibility), and matching the `yarn.lock` there would run the wrong installer against the wrong lockfile. `warlock update` and `warlock add` share this detection, so they can never disagree.

Re-running on an already-current project is a no-op: nothing resolves as newer, so it prints "All @warlock.js packages are already up to date" and exits without writing or installing.

**Offline is not "up to date".** If _every_ registry lookup fails, the command says so and changes nothing:

```
⚠ Could not reach the npm registry — no versions were changed. Check your connection and try again.
```

If the install fails after the versions were rewritten, `package.json` (and `package-lock.json`, when it was pruned) is put back as it was and the CLI exits non-zero; run `warlock update --no-install` and then your install to apply the versions anyway. With npm older than 11.6.2 the command refuses before changing anything and names the version it found.

## The dev-server update notice

On start, `warlock dev` checks npm for a newer `@warlock.js/core` and prints a one-line notice when one exists:

```
  ⚡ A new version of Warlock.js is available  4.8.2 → 4.9.0
     Press u to update all @warlock.js packages and restart
     Changelog  https://warlockjs.dev/changelog/
```

Core's version stands in for the whole family (lockstep), so a single lookup is enough. The check is **best-effort and non-blocking** — it runs fire-and-forget after the server is ready, never delays or breaks startup, and stays silent on any failure (offline, registry down, timeout). Its abort budget is 5s, much shorter than the `warlock update` command's, so a hanging network leaves nothing behind.

**The answer is cached for 24 hours** in `.warlock/update-check.json`, so a normal day of dev-server restarts costs one registry lookup rather than one per boot. Three deliberate details: a **failed** lookup is never cached (one flaky moment must not silence the notice for a day), an entry stamped in the _future_ is ignored (a clock that moves backwards would otherwise pin the cache as fresh forever), and the entry is **dropped** once `u` actually applies an update, so the next boot compares against the version you just installed.

### The `u` shortcut

Pressing `u` on that notice runs the whole upgrade without leaving the dev server:

1. The shortcut is disarmed and the terminal handed back, so the package manager owns stdin.
2. Every `@warlock.js/*` dependency is rewritten to latest and installed — exactly what `warlock update` does.
3. The worker shuts down (freeing the http port) and exits `75`; the `warlock dev` supervisor spawns a replacement on the new version. See the `run-app` topic for the supervisor.

What happens when it doesn't go to plan:

| Situation                     | Result                                                                                                   |
| ----------------------------- | -------------------------------------------------------------------------------------------------------- |
| Registry unreachable          | Nothing changes, the server keeps serving, and `u` is re-armed for a retry.                              |
| Install failed                | `package.json` keeps the new versions; `u` is **not** re-armed — finish the install and restart by hand. |
| Restart could not be launched | The notice tells you to restart manually.                                                                |

The shortcut is only offered when stdin is an interactive TTY. When it isn't (CI, piped stdin, a process supervisor), the notice falls back to the `Run npx warlock update` line instead — it never silently does nothing.

`u` joins the dev server's standing shortcut bar (`r` restart, `c` clear, `q` quit, `h` help) — press `h` to list whatever is armed. See the `run-app` topic for the bar and the raw-mode / `Ctrl+C` contract.

It is automatically skipped when:

- `process.env.CI` is set (CI runs),
- stdout is not a TTY (piped / non-interactive shells),
- `process.env.NO_UPDATE_NOTIFIER` is set, or
- `devServer.checkForUpdates` is `false`.

```ts title="warlock.config.ts"
import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  devServer: {
    checkForUpdates: false, // silence the "update available" notice
  },
});
```

## Building blocks

Two small zero-dependency utilities back the tooling and are exported from `@warlock.js/core`:

- `fetchLatestVersion(name, timeoutMs?)` — the latest published version of an npm package, or `undefined` on any failure. Never throws.
- `isNewerVersion(latest, current)` — `true` when `latest` is a strictly newer semver than `current`. Compares `major.minor.patch` and orders a stable release above its prereleases.

## Gotchas

- **Bun projects are detected first.** A `bun.lock` or `bun.lockb` wins over any other lockfile in the same project.
- **Only the `@warlock.js/` scope is updated.** Mongez packages (`@mongez/*`), `create-warlock`, and everything else are left alone — update those with your package manager directly.
- **Non-semver specs are intentionally skipped.** A `workspace:*` or `*` dependency stays as written; `update` will not pin it to a concrete version.
- **The notice never blocks dev.** If npm is unreachable, `warlock dev` behaves exactly as before — no delay, no error, no notice, and no `u` shortcut.
- **`u` is not offered without a TTY.** Don't expect it in CI logs or piped output; the notice prints the command instead.
- **`warlock update` is not `warlock add`.** `add` installs a _new_ feature package and runs its setup hooks; `update` only bumps the versions of packages you already depend on.

## See also

- The `run-app` topic — `warlock dev` / `build` / `start` and the `devServer.*` config knobs.
- The `write-cli-command` topic — author your own `warlock <cmd>`.
- The `configure-app` topic — `warlock.config.ts` shape and `defineConfig`.
