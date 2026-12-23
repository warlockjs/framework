---
name: test-browser
description: Write or repair browser e2e specs using warlock e2e and @warlock.js/core/e2e, with owned app fixtures, direct CDP interaction, responsive screenshots and run evidence. Use for real browser flows, click races or viewport overflow; use test-http for API-only tests.
---

# Browser e2e

Use `@warlock.js/core/e2e`, a Node-only subpath, and default-export `defineE2E` from
`e2e/*.e2e.ts`. Run `npx warlock e2e`. The CLI loads TypeScript itself; no Vitest
bootstrap, Playwright, Puppeteer or external browser server is needed.

Every run copies the app into a temporary directory, excludes symlinks and dotenv files
(the app's `.env.e2e`, else `.env`, is read as the base of the app's environment, `app.envFile`
names another one or `false` none), links installed dependencies for reads, seeds its own environment and
owns the app/browser process groups. Keep foreground commands in the fixture;
never use a shared dev server or daemonize. Map the disposable `dataRoot` into the
app's actual storage/database config. The harness cannot infer that mapping.
`prepare` is where seeds and fake executables belong; `app.path` is relative to the
copied app. Do not install dependencies through the shared `node_modules` link.

## Complete standalone spec

This spec creates its own small app; it can be pasted into an existing project
with core installed and run with `npx warlock e2e`.

```ts
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { defineE2E } from "@warlock.js/core/e2e";

export default defineE2E({
  app: {
    start: [process.execPath, "form-fixture.mjs"],
    portFromFile: true,
    path: ["fake-bin"],
    env: ({ dataRoot }) => ({ FORM_DATA: dataRoot }),
    prepare: async ({ directory, dataRoot }) => {
      await mkdir(join(directory, "fake-bin"));
      await writeFile(join(dataRoot, "prefix.txt"), "Saved");
      await writeFile(
        join(directory, "form-fixture.mjs"),
        `
        import { createServer } from 'node:http';
        import { readFileSync, writeFileSync } from 'node:fs';
        import { join } from 'node:path';
        const prefix = readFileSync(join(process.env.FORM_DATA, 'prefix.txt'), 'utf8');
        const server = createServer((request, response) => {
          if (request.url === '/favicon.ico') { response.writeHead(204); response.end(); return; }
          response.setHeader('Content-Type', 'text/html');
          response.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'
            + '<input id="name"><button id="save"><span>Save</span></button><h1 id="result">Ready</h1>'
            + '<script>document.querySelector("#save").onclick=()=>{history.pushState({},"","/saved");document.querySelector("#result").textContent='
            + JSON.stringify(prefix) + '+" "+document.querySelector("#name").value}</script>');
        });
        server.listen(0, '127.0.0.1', () => writeFileSync(process.env.WARLOCK_E2E_PORT_FILE, String(server.address().port)));
      `,
      );
    },
  },
  run: async ({ page, step }) => {
    await page.goto("/");
    await step("save the form", async () => {
      await page.fill("#name", "Ada");
      await page.type("#name", " Lovelace");
      await page.waitForNavigation(() => page.click("#save"), { url: "/saved" });
      await page.waitFor({ selector: "#result", text: "Saved Ada Lovelace" });
    });
    await page.captureViewports("saved");
  },
});
```

For an existing app, replace `prepare` and `start`; default start is
`[process.execPath, "dist/app.js"]`. Optional
`build: [process.execPath, "node_modules/@warlock.js/core/bin/warlock.js", "build"]`
builds inside the copy; `buildTimeoutMs` (default 120 seconds) bounds it, separately from the
app's `startupTimeoutMs` (default 30 seconds), which bounds only the wait for the readiness
response and starts after the build. Setting only `startupTimeoutMs` keeps bounding both. A timeout
error names the phase, and a build timeout says the build process was still running when the budget
ran out — an app build script that prints its own success line and does not exit still times out.
The spec's own `timeoutMs` (default 120 seconds) is the budget for the whole run (build, app start,
browser, spec body) and bounds both phase budgets from above: raise it too for a slow build.
The app runs with `WARLOCK_E2E=1`. Supply app-specific test service variables via `env` and
exclude production data directories with `exclude: ["storage", "data"]`.
By default the fixture supplies an OS-assigned `PORT`/`HTTP_PORT`. Prefer the
port-file handshake above when the app supports binding `0` itself.

## Env per run and parallel workers

`--app-env-file <path>` replaces `app.envFile` and the `.env.e2e`/`.env` lookup (relative to and
inside the app directory, missing file fails; `--env-file` is Node's own option). `--env KEY=VALUE` (repeatable) wins over the file and
`app.env`; `HOST`, `HTTP_HOST`, `PORT`, `HTTP_PORT`, `WARLOCK_E2E*`, `PATH`, `HOME` and the
temp/config/cache variables are refused.

`--workers <n>` (default 1) runs n specs at once. `{worker}` in an `--env` value is the worker
number (1..n), also `WARLOCK_E2E_WORKER` in the app and `worker` on the fixture context:
`npx warlock e2e --workers 4 --env DB_NAME=app_e2e_{worker}`. Specs sharing one database must not
run with more than one worker unless each worker has its own, already provisioned.

## Interaction and evidence

- Use `page.click` for scrolling, settled boxes and hit testing, including a fresh
  check after hover. Do not replace it with `element.click()` or fixed sleeps. It scrolls a target
  into view only when it is not already fully visible, so a click on a sticky header or any pinned
  control leaves the document scroll where it was and a criterion about scroll position holds.
- `fill` clears editable content, then sends CDP text input; `type` appends Unicode
  text. Values do not appear in step names. `type` does not simulate shortcuts.
- `waitFor({ selector, text, url, timeoutMs })` combines conditions. With a selector and
  text, any visible match of the selector may hold the text, not only the first. Arm navigation
  **before** clicking with `waitForNavigation(() => page.click(...))`.
- `setViewport({ name, width, height, mobile })`, `assertViewport()` and
  `screenshot(name)` are available independently. `captureViewports(name)` checks
  and captures 1280×800 desktop and 390×844 phone by default, restoring the
  original viewport. `viewports` overrides the list. Final captures are automatic except on an
  empty `about:blank` when no scene navigated. Keep Grimoire scene filtering enabled
  for focused runs. Check evidence for real failures even when it has zero screenshots.
  Final captures are also skipped on a document that is not HTML (JSON, text, an image). A mobile
  viewport whose document reports a wider layout width fails the step: a document without a viewport
  meta tag lays out 980 px wide on a phone, so add the tag to the page.
- Overflow compares document/body scrollWidth **and innerWidth** against the
  requested width, so a phone that expands to 448 px fails. Keep the viewport meta
  tag; inspect the reported widest element IDs, classes and dimensions.
- Health requires zero console errors, exceptions, HTTP statuses >=400 and failed
  loads (including cancellation). Narrow exceptions use
  `allowConsoleErrors: [/^Expected warning$/]` and
  `allowNetworkFailures: [{ url: "/missing", status: 404 }]`. Canceled-request rules
  can match `errorText`. Strings match substrings; regexps are also accepted.
- `allowPendingRequests: ["/events"]` exempts an intentional stream from network
  idle, without allowing its errors. `waitForNetworkIdle()` remains available. It does not wait for a
  request left behind by a navigation or a removed frame, nor for a worker's own script.
- `page.mockRequests(rules)` fakes the server for a failure screen: a rule is `{ url, status?, body?,
  headers? }` or `{ url, fail: "unreachable" }`, the first matching rule wins and other requests go
  through; `page.clearMocks()` stops it. A faked failure still counts in the evidence, so list the URL
  under `allowNetworkFailures`. `page.setExtraHeaders({ locale: "ar" })` sends headers with every request.
- Sandboxed and cross-site iframes run in their own browser process; the page attaches to them,
  so their requests count toward network idle, their console output and failed requests reach the
  evidence, and `mockRequests()` / `setExtraHeaders()` apply inside them (also when set after the
  frame loaded). Selector helpers still act on the main document only. Do not list a frame's URL
  in `allowPendingRequests` to work around a stuck network idle; that is no longer needed.
- `page.evaluate<T>(expression)` is an escape hatch for assertions in the main
  document. Selector helpers do not enter frames or closed shadow roots.

Use `--browser /path/to/chrome` or `WARLOCK_E2E_BROWSER` if discovery fails.
Set `browser.startupTimeoutMs` (default 30 seconds) when the browser is slow to start, for example on shared CI runners.
`--no-sandbox` is added automatically when the process runs as root (uid 0); put `--no-sandbox`
or `--enable-sandbox` in `browser.args` to decide it yourself. On Windows, command arrays should invoke JS tools
through `process.execPath`, avoiding `.cmd` executables that require a shell.

Read `.warlock/e2e/run-*/evidence.json` and the PNGs/logs on failure. Evidence keeps
allowed errors, step timings, viewport dimensions and recorded process identities.
`--out` changes the evidence parent; `--path ./fake-bin,./engine-bin` prepends fake
binary paths. `runE2E(spec, { outputDirectory, browser, path, signal, envFile, env, worker })` is the
programmatic runner; `E2ERunError.result` exposes evidence on failure.

Cleanup verifies the unique supervisor command line before stopping only its
recorded process group (Windows: verified PID tree). It retains disposable files
if ownership verification fails and reports the failure in evidence. Do not add
process-name or port-based kills to a spec.

## Accessibility checks

Call `await page.assertAccessible()` after the content is visible and again after
opening menus, dialogs or validation feedback. The harness reads its pinned local
axe-core distribution and injects it with CDP `Runtime.evaluate`; it never fetches
a CDN script or adds axe to the app bundle. A missing dependency, injection error,
unmatched selector or scan exception fails the step.

```ts
await page.assertAccessible();
await page.assertAccessible({
  selector: "main",
  tags: ["wcag2a", "wcag2aa", "wcag21aa"],
  allow: [{ id: "color-contrast", selector: ".legacy-caption" }],
  timeoutMs: 30_000,
});
```

Defaults run all enabled axe rules on the document. `tags` uses axe's `runOnly`
tag filter; `selector` limits the scanned region. Allowances match exact rule IDs
and, when supplied, an exact single-element target selector. Omitting `selector`
from an allowance permits that rule everywhere; keep exceptions narrow. Nested
frame/shadow targets cannot match a simple selector allowance. Allowed nodes stay
in evidence with `allowed: true`; other nodes of the same rule still fail.

Evidence's `accessibility` array contains URL, viewport, timestamp, violations
with rule IDs and target selectors, and incomplete checks for manual review.
Incomplete checks do not fail automatically. A passing automated scan does not
replace keyboard, screen-reader, focus-order or contrast review. See the
[axe API](https://github.com/dequelabs/axe-core/blob/develop/doc/API.md) for scan
semantics. Run at both 390 and 1280 pixels with `assertViewport()` as well.

## Watched development checks

Use an owned app copy with `app.env: { NODE_ENV: "development" }` and
`app.start: [process.execPath, "node_modules/@warlock.js/core/bin/warlock.js", "dev"]`.
Do not attach to an existing server. The fixture's `directory` is available in
`run`; use `node:fs/promises` to edit only files inside that copy.

Wait for a visible revision marker after each edit; a successful file write alone
does not prove watcher invalidation or browser hydration. Exercise several edits,
including setup-file creation, changes and removal. After each revision, request
the page again, exercise a hydrated control, check imported `shared` in loaders
and middleware, and verify concurrent requests keep distinct values. Do not
allowlist request-store or hydration errors to make these checks pass.

For forms beneath layouts, compare server-rendered IDs with the hydrated hook
values (for example expose the hook value in a click handler), check repeated
instances, label `for` and ARIA references, then navigate away and back. Comparing
DOM IDs alone can miss a mismatch: React may retain the server attribute while
client handlers capture another ID. Capture evidence and screenshots at every
revision. Do not replace React's `useId()` globally or hide hydration warnings.
