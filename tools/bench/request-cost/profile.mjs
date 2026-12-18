// One capped CPU profile of the bench app: `warlock start` under NODE_OPTIONS=--cpu-prof, one server per scenario,
// a short warm-up, then a fixed load window. Writes <work dir>/profiles/<label>/<scenario>/*.cpuprofile plus
// requests.json (request counts per scenario, for per-request numbers in analyze-profile.mjs).
//
// Usage: node profile.mjs --label 5.74.0-warn [--only json,cache-hit] [--seconds 7] [--connections 16]
// Default scenarios and windows add up to about 30 s of profiled load. Run it through your resource wrapper.
import http from "node:http";
import { mkdirSync, openSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import {
  defaultWorkDir,
  appName,
  parseArguments,
  integerOption,
  send,
  load,
  startGroup,
  stopGroup,
  waitForServer,
  portInUse,
} from "./lib.mjs";

const options = parseArguments(process.argv.slice(2));
const workDir = options.dir ?? defaultWorkDir;
const appDir = path.join(workDir, appName);
const label = options.label ?? "profile";
const port = integerOption(options, "port", 47321);
const connections = integerOption(options, "connections", 16);
const warmMs = 2000;

const JSON_BODY = { "content-type": "application/json" };
const scenarios = [
  { id: "json", path: "/api/bench/json", seconds: 7 },
  { id: "cache-hit", path: "/bench/cached", seconds: 7 },
  {
    id: "post-valid",
    path: "/api/contact",
    method: "POST",
    headers: JSON_BODY,
    body: JSON.stringify({
      name: "Ann Lee",
      email: "ann@example.com",
      message: "Hello there, this is a message.",
    }),
    seconds: 5,
  },
  { id: "not-found", path: "/api/bench/missing", seconds: 4 },
  { id: "page-uncached", path: "/bench/plain", seconds: 7 },
  // Opt-in (--only public-file): the 58 KB `public/` file, served by the static plugin, not the router.
  { id: "public-file", path: "/bench/chunk.js", seconds: 7, optIn: true },
];
const only = (options.only ?? "").split(",").filter(Boolean);
const selected = only.length
  ? scenarios.filter((s) => only.includes(s.id))
  : scenarios.filter((s) => !s.optIn);
if (only.length && selected.length !== only.length) {
  console.error(`Unknown --only id. Known ids: ${scenarios.map((s) => s.id).join(", ")}`);
  process.exit(2);
}
if (!existsSync(path.join(appDir, "package.json"))) {
  console.error(`No bench app in ${appDir}. Run setup-app.mjs first.`);
  process.exit(2);
}
if (await portInUse(port)) {
  console.error(`127.0.0.1:${port} already answers; pick another with --port.`);
  process.exit(2);
}

const outRoot = path.join(workDir, "profiles", label);
const counts = {};
let current;
process.on("SIGINT", () => (stopGroup(current), process.exit(130)));
process.on("SIGTERM", () => (stopGroup(current), process.exit(143)));

for (const scenario of selected) {
  const dir = path.join(outRoot, scenario.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const seconds = options.seconds ? integerOption(options, "seconds", 7) : scenario.seconds;
  current = startGroup(path.join(appDir, "node_modules/.bin/warlock"), ["start"], {
    cwd: appDir,
    stdout: openSync(path.join(dir, "server.log"), "w"),
    env: {
      HTTP_PORT: String(port),
      HTTP_HOST: "127.0.0.1",
      BASE_URL: `http://127.0.0.1:${port}`,
      NODE_OPTIONS: `--cpu-prof --cpu-prof-dir=${dir} --cpu-prof-interval=200`,
    },
  });
  console.error(`${scenario.id}: started warlock (process group ${current.pid})`);
  const agent = new http.Agent({ keepAlive: true, maxSockets: connections });
  try {
    await waitForServer(agent, port, "/bench/cached");
    const probe = await send(agent, port, scenario);
    console.log(`${scenario.id}: preflight ${probe.status}`);
    await load(agent, port, scenario, warmMs, connections);
    const result = await load(agent, port, scenario, seconds * 1000, connections);
    counts[scenario.id] = { requests: result.count, seconds, statuses: result.statuses };
    console.log(
      `${scenario.id}: ${result.count} requests in ${seconds} s ${JSON.stringify(result.statuses)}`,
    );
  } finally {
    agent.destroy();
    stopGroup(current);
    await new Promise((resolve) =>
      current.exitCode !== null ? resolve() : current.on("exit", resolve),
    );
    // the worker writes its profile on exit
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  console.log(
    `${scenario.id}: ${readdirSync(dir)
      .filter((f) => f.endsWith(".cpuprofile"))
      .join(", ")}`,
  );
}
writeFileSync(path.join(outRoot, "requests.json"), JSON.stringify(counts, null, 2));
console.log(`profiles in ${outRoot}`);
