# Handoff: Warlock.js 5.77.0

Written 2026-12-23. Everything a new session needs to build and publish 5.77.0.

- **Status page:** https://shoof.mentoor.io/s/01a2a2b0-1765-7937-aa14-467e569ce62a (project `warlockjs`)
- **Task details:** `docs/tasks.md`, one entry per task
- **Page source and repro scripts:** `findings/v5.77.0/`, start with its `README.md`. Git ignores this folder, so it
  exists only on this server.

## Goal

One release with all 30 tasks (owner, 2026-12-23). Nothing is started. No package code has changed since the `v5.76.0` tag.

## Tasks

| Group | Tasks |
| --- | --- |
| Bugs | T-339 (first: a production start can crash), T-340..T-347, T-349, T-350 |
| Improvements | T-348, T-351..T-354, T-361, T-364, T-366, T-252, T-253 |
| Not confirmed yet | T-266, T-355, T-356, T-358, T-359, T-360, T-362, T-363 |
| Waiting for the owner | T-357 |

- **Not confirmed:** reproduce each one first (its next step is in the task). If it can't be reproduced, leave it out of
  the release and tell the owner.
- **T-340 and T-354** were checked by reading the source only, so write a failing test before the fix.
- **T-357:** guards are recognised by name (`auth` or `guard`). Recommended: no change, close it. The owner has not
  answered yet.
- **T-252:** needs the DejaVu Sans font files (regular, bold, oblique, bold oblique). This server has only DejaVu Sans
  Mono. If the files can't be had, move the task to a later release.
- **T-366:** its `warlock check` rules are warnings, not errors, because existing apps have hundreds of direct model
  calls. Cleaning up those apps is not part of this release.

## Steps

1. Read `AGENTS.md`, then "Next release" and the task entries in `docs/tasks.md`.
2. Reproduce the unconfirmed tasks and settle the list.
3. Fix in parallel, split by package so agents don't share files. Every fix ships its test, docs page, skill update and
   `CHANGELOG.md` entry. The scripts in `findings/v5.77.0/repro/` are the starting point for the tests.
4. One reviewer checks the whole diff, then runs all typechecks and tests once, through `/root/.claude/bin/heavy-run`.
5. Release with `skills/release-the-warlock-family/SKILL.md`. Minor releases are pre-approved: publish when the gate is green.
6. Move finished tasks to `docs/tasks.completed.md` and send the owner the release mail with its PDF deck.

## Keeping the page current

Change the `status` of a task in `findings/v5.77.0/tasks.mjs` (`todo`, `doing`, `done`), and set `confirmed` once it is
reproduced. Then, from the repository root:

```bash
node findings/v5.77.0/build.mjs
shoof publish findings/v5.77.0/site/index.html --project warlockjs \
  --organization 01a297fd-4240-72de-8fbe-fff1bc2c97b0 --id 01a2a2b0-1765-7937-aa14-467e569ce62a \
  --title "Warlock.js 5.77.0 · Release tasks" --source findings/v5.77.0/site/index.html --by claude
```

Keep the page as it is: one table, details in the side panel, only tasks we will work on. New findings go on this page,
not on a page of their own.

Delete this file once 5.77.0 is published.
