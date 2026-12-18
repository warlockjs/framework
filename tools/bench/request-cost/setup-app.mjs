#!/usr/bin/env node
// Scaffolds and builds the bench app that run.mjs measures.
//
// Usage: node setup-app.mjs --version <x.y.z> [--dir <work dir>] [--log info|warn] [--pm pnpm] [--force] [--skip-build]
//        node setup-app.mjs --local [--builds <dir>] [--scaffold-version <x.y.z|latest>] [same options]
//
//   --version <x.y.z>   scaffold `create-warlock@<x.y.z>` from npm; the app installs that release of the family.
//   --local             measure this checkout. The app is scaffolded from npm, then every @warlock.js package it
//                       installed is replaced (pnpm `overrides` with `file:` paths) by a BUILD of the package from
//                       this repository: `<builds>/<package>/<version>` or `<builds>/<package>`, where <builds>
//                       defaults to tools/release/builds/@warlock.js and <version> is packages/core/package.json's.
//                       Build the packages first (see README.md); a missing build is an error that names it.
//   --log info|warn     console log level of the production channel (default info: the scaffold's own level).
//   --dir <work dir>    default ~/.cache/warlock-request-cost-bench (must be outside any pnpm workspace,
//                       this repository included). The app lands in <dir>/wlbench.
//   --force             replace an existing <dir>/wlbench that this script created.
//   --skip-build        scaffold and configure, do not run `warlock build`.
//
// Installs and builds are heavy: on a shared server run the whole script through your resource wrapper.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { appName, benchRoot, defaultWorkDir, findPnpmWorkspace, parseArguments } from "./lib.mjs";
import { seedDatabase } from "./seed-db.mjs";

const options = parseArguments(process.argv.slice(2), {
  booleans: ["local", "force", "skip-build", "help"],
});
if (options.help) {
  console.log(
    readFileSync(new URL(import.meta.url), "utf8")
      .split("\n")
      .slice(1, 18)
      .map((line) => line.replace(/^\/\/ ?/, ""))
      .join("\n"),
  );
  process.exit(0);
}

const repoRoot = path.resolve(benchRoot, "../../..");
const workDir = path.resolve(options.dir ?? defaultWorkDir);
const appDir = path.join(workDir, appName);
const log = options.log ?? "info";
const pm = options.pm ?? "pnpm";
const fail = (message) => {
  console.error(message);
  process.exit(2);
};

if (!["info", "warn"].includes(log)) fail(`--log must be info or warn, got "${log}"`);
if (Boolean(options.version) === Boolean(options.local))
  fail("Pass exactly one of --version <x.y.z> or --local.");
if (options.version && !/^\d+\.\d+\.\d+$/.test(options.version))
  fail(`--version must look like 5.73.0, got "${options.version}"`);
if (pm !== "pnpm")
  fail("Only pnpm is supported (the scaffold's overrides and install flags are pnpm's).");

const repoVersion = JSON.parse(
  readFileSync(path.join(repoRoot, "packages/core/package.json"), "utf8"),
).version;
const scaffoldVersion = options.version ?? options["scaffold-version"] ?? "latest";

const run = (command, args, cwd) => {
  console.error(`$ ${[command, ...args].join(" ")}   (in ${cwd})`);
  execFileSync(command, args, { cwd, stdio: "inherit" });
};

// Locate the builds before touching anything, so a missing build fails fast.
let localBuilds = {};
const buildsDir = path.resolve(
  options.builds ?? path.join(repoRoot, "tools/release/builds/@warlock.js"),
);
function findBuild(name) {
  for (const candidate of [path.join(buildsDir, name, repoVersion), path.join(buildsDir, name)]) {
    if (existsSync(path.join(candidate, "package.json"))) return candidate;
  }
  return undefined;
}

if (existsSync(appDir)) {
  if (!options.force) fail(`${appDir} exists. Pass --force to replace it.`);
  if (!existsSync(path.join(workDir, "bench-app.json")))
    fail(`${appDir} was not created by this script (no bench-app.json); remove it yourself.`);
  rmSync(appDir, { recursive: true, force: true });
}
mkdirSync(workDir, { recursive: true });

const enclosingWorkspace = findPnpmWorkspace(workDir);
if (enclosingWorkspace)
  fail(
    `${workDir} is inside the pnpm workspace of ${enclosingWorkspace}. create-warlock leaves build ` +
      "approvals to an enclosing workspace, so the install fails (ERR_PNPM_IGNORED_BUILDS). Pick a --dir outside it.",
  );

// 1. Scaffold (installs dependencies from npm).
run(
  "npx",
  [
    "--yes",
    `create-warlock@${scaffoldVersion}`,
    appName,
    "--stack=web",
    "--no-db",
    "--no-git",
    `--pm=${pm}`,
    "--yes",
  ],
  workDir,
);

// 2. --local: swap the installed @warlock.js packages for builds of this checkout.
if (options.local) {
  const installed = readdirSync(path.join(appDir, "node_modules/.pnpm"))
    .map((entry) => /^@warlock\.js\+([^@]+)@/.exec(entry)?.[1])
    .filter(Boolean);
  const names = [...new Set(installed)].sort();
  const inRepository = names.filter((name) =>
    existsSync(path.join(repoRoot, "packages", name, "package.json")),
  );
  const missing = inRepository.filter((name) => !findBuild(name));
  if (missing.length) {
    fail(
      `No build found under ${buildsDir} for: ${missing.join(", ")} (looked for <name>/${repoVersion} and <name>).\n` +
        "Build them first (README.md, section 'Measuring this checkout'), or pass --builds <dir>.",
    );
  }
  localBuilds = Object.fromEntries(
    inRepository.map((name) => [`@warlock.js/${name}`, findBuild(name)]),
  );
  const workspaceFile = path.join(appDir, "pnpm-workspace.yaml");
  const existing = existsSync(workspaceFile) ? readFileSync(workspaceFile, "utf8") : "";
  if (/^overrides:/m.test(existing))
    fail(
      `${workspaceFile} already has an overrides block; merge ${Object.keys(localBuilds).length} file: overrides by hand.`,
    );
  const overrides = Object.entries(localBuilds).map(([name, dir]) => `  "${name}": "file:${dir}"`);
  writeFileSync(
    workspaceFile,
    // The scaffold's lockfile pins the release it came from; on the day of a release that version is younger than
    // pnpm's minimumReleaseAge and the reinstall is refused. This app only installs our own packages.
    `${existing.replace(/\s*$/, "\n")}\n# Added by tools/bench/request-cost/setup-app.mjs --local\nminimumReleaseAge: 0\noverrides:\n${overrides.join("\n")}\n`,
  );
  run("pnpm", ["install", "--no-frozen-lockfile"], appDir);
}

// 3. The bench routes, pages, the 58 KB public file and the seeded database.
cpSync(path.join(benchRoot, "app-files/app"), path.join(appDir, "src/app"), { recursive: true });
cpSync(path.join(benchRoot, "app-files/web"), path.join(appDir, "src/web"), { recursive: true });
mkdirSync(path.join(appDir, "public/bench"), { recursive: true });
writeFileSync(path.join(appDir, "public/bench/chunk.js"), publicChunk(59_448));
// The SQLite file the /bench/db page reads (node:sqlite, Node 22.5+); seeded here, opened read-only at run time.
seedDatabase(path.join(appDir, "bench-data/bench.sqlite"));

// 4. Configuration: the console log level, and a rate limit high enough that it never answers 429 (it still runs).
patch(
  "src/config/log.ts",
  /(productionConsoleLog = new ConsoleLog\(\{ minLevel: )"[a-z]+"/,
  `$1"${log}"`,
  log === "warn",
);
patch("src/config/http.ts", /(rateLimit: \{\s*max: )[\d_ *]+,/, "$1100_000_000,", true);

// 5. Build.
if (!options["skip-build"]) run(path.join(appDir, "node_modules/.bin/warlock"), ["build"], appDir);

const coreVersion = JSON.parse(
  readFileSync(path.join(appDir, "node_modules/@warlock.js/core/package.json"), "utf8"),
).version;
const info = {
  source: options.local ? "local" : "npm",
  requested: options.local ? `checkout ${repoVersion}` : options.version,
  scaffold: `create-warlock@${scaffoldVersion}`,
  core: coreVersion,
  log,
  localPackages: Object.keys(localBuilds).length ? localBuilds : undefined,
  built: !options["skip-build"],
  date: new Date().toISOString(),
  node: process.version,
};
writeFileSync(path.join(workDir, "bench-app.json"), `${JSON.stringify(info, null, 2)}\n`);
console.error(
  `\nbench app ready in ${appDir} (core ${coreVersion}, log ${log}). Next: node run.mjs --dir ${workDir}`,
);

/** Replace one pattern in an app file; `required` makes a miss an error, otherwise a warning. */
function patch(file, pattern, replacement, required) {
  const target = path.join(appDir, file);
  const text = readFileSync(target, "utf8");
  if (!pattern.test(text)) {
    const message = `${file}: expected text not found (${pattern}); the scaffold changed. Edit ${target} by hand.`;
    if (required) fail(message);
    console.error(`warning: ${message}`);
    return;
  }
  writeFileSync(target, text.replace(pattern, replacement));
}

/** Deterministic JavaScript-looking text of exactly `size` bytes, the same on every machine. */
function publicChunk(size) {
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648);
  let text = "/* bench public file */\n";
  for (let index = 0; text.length < size; index++) {
    text += `export const value${index} = ${next() % 100000}; function call${index}(a, b) { return a * ${next() % 97} + b; }\n`;
  }
  return text.slice(0, size - 1) + "\n";
}
