#!/usr/bin/env node
// Request-cost bench: server CPU per request for every request type, Warlock vs bare Fastify.
//
// Usage: node run.mjs [--dir <work dir>] [--label <name>] [--out <result.json>] [--rounds 2]
//                     [--warm-ms 2000] [--measure-ms 5000] [--connections 64] [--store-connections 16]
//                     [--only <id,id,...>] [--no-bare] [--port 47321] [--bare-port 47391]
//
// Needs the app that `setup-app.mjs` scaffolded and built (default work dir: ~/.cache/warlock-request-cost-bench). Starts `warlock start` and a
// bare Fastify server on 127.0.0.1, each in its own process group, measures, and stops only those two groups
// (by pid) in a finally block. It never connects to any other address, and it refuses to start when a port is taken.
// Linux only: CPU time comes from /proc. Run one bench at a time, never against production.
import http from "node:http";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { measureLoader } from "./db-loader.mjs";
import {
  TICK_US,
  appName,
  benchRoot,
  defaultWorkDir,
  groupTicks,
  integerOption,
  load,
  parseArguments,
  portInUse,
  send,
  startGroup,
  stopGroup,
  waitForServer,
} from "./lib.mjs";

const options = parseArguments(process.argv.slice(2), { booleans: ["no-bare", "help"] });
if (options.help) {
  console.log(
    readFileSync(new URL(import.meta.url), "utf8")
      .split("\n")
      .slice(1, 11)
      .map((line) => line.replace(/^\/\/ ?/, ""))
      .join("\n"),
  );
  process.exit(0);
}
if (process.platform !== "linux") {
  console.error("run.mjs reads CPU time from /proc and only runs on Linux.");
  process.exit(2);
}

const workDir = path.resolve(options.dir ?? defaultWorkDir);
const appDir = path.join(workDir, appName);
const rounds = integerOption(options, "rounds", 2);
const warmMs = integerOption(options, "warm-ms", 2000);
const measureMs = integerOption(options, "measure-ms", 5000);
const connections = integerOption(options, "connections", 64);
const storeConnections = integerOption(options, "store-connections", 16);
const warlockPort = integerOption(options, "port", 47321);
const barePort = integerOption(options, "bare-port", 47391);
const withBare = !options["no-bare"];
const label = options.label ?? new Date().toISOString().replace(/[:.]/g, "-");
const outFile = path.resolve(options.out ?? path.join(workDir, "results", `${label}.json`));

if (!existsSync(path.join(appDir, "package.json"))) {
  console.error(
    `No bench app in ${appDir}. Run: node setup-app.mjs --version <x.y.z>   (or --local)`,
  );
  process.exit(2);
}
const appInfo = existsSync(path.join(workDir, "bench-app.json"))
  ? JSON.parse(readFileSync(path.join(workDir, "bench-app.json"), "utf8"))
  : {};

const BR = { "accept-encoding": "br, gzip" };
const DATA = { "x-warlock-data": "1" };
const JSON_BODY = { "content-type": "application/json" };

/**
 * Request types. `bare` marks the types that bare Fastify serves too (same bytes, same load). `expect` is the
 * status the type must answer, checked before measuring so a broken route never produces a table.
 */
const types = [
  {
    id: "public-file",
    name: "public file (58 KB)",
    path: "/bench/chunk.js",
    expect: 200,
    bare: true,
  },
  { id: "json", name: "JSON route", path: "/api/bench/json", expect: 200, bare: true },
  {
    id: "raw-fastify",
    name: "raw Fastify route on Warlock's server",
    path: "/api/bench/raw-json",
    expect: 200,
  },
  { id: "not-found", name: "404 (no route)", path: "/api/bench/missing", expect: 404 },
  {
    id: "post-valid",
    name: "POST + validation",
    path: "/api/contact",
    method: "POST",
    headers: JSON_BODY,
    body: JSON.stringify({
      name: "Ann Lee",
      email: "ann@example.com",
      message: "Hello there, this is a message.",
    }),
    expect: 200,
  },
  {
    id: "post-422",
    name: "POST validation failure (422)",
    path: "/api/contact",
    method: "POST",
    headers: JSON_BODY,
    body: JSON.stringify({ name: "A" }),
    expect: 422,
  },
  { id: "asset-br", name: "built asset, br", path: () => assetPath, headers: BR, expect: 200 },
  { id: "cache-hit", name: "cache hit (page)", path: "/bench/cached", expect: 200, bare: true },
  {
    id: "cache-hit-br",
    name: "cache hit, br",
    path: "/bench/cached",
    headers: BR,
    expect: 200,
    bare: true,
  },
  {
    id: "data-cached",
    name: "page data request, cached",
    path: "/bench/cached",
    headers: DATA,
    expect: 200,
  },
  {
    id: "data-uncached",
    name: "page data request, uncached",
    path: "/bench/plain",
    headers: DATA,
    expect: 200,
  },
  { id: "html-only", name: "HTML-only page (no hydration)", path: "/bench/htmlonly", expect: 200 },
  {
    id: "page-uncached",
    name: "hydrated uncached page",
    path: "/bench/plain",
    expect: 200,
    bare: true,
  },
  {
    id: "data-db",
    name: "page data request, database loader",
    path: "/bench/db",
    headers: DATA,
    expect: 200,
    contains: '"products"',
  },
  {
    id: "page-db",
    name: "hydrated uncached page, database loader (5 queries)",
    path: "/bench/db",
    expect: 200,
    contains: "Bench database page",
  },
  {
    id: "store-identity",
    name: "74 KB store page, identity",
    path: "/bench/store",
    expect: 200,
    connections: storeConnections,
  },
  {
    id: "store-gzip",
    name: "74 KB store page, gzip",
    path: "/bench/store",
    headers: { "accept-encoding": "gzip" },
    expect: 200,
    connections: storeConnections,
  },
  {
    id: "store-br",
    name: "74 KB store page, br",
    path: "/bench/store",
    headers: { "accept-encoding": "br" },
    expect: 200,
    connections: storeConnections,
  },
];
let assetPath = "";
const only = (options.only ?? "").split(",").filter(Boolean);
const selected = only.length ? types.filter((type) => only.includes(type.id)) : types;
if (only.length && selected.length !== only.length) {
  console.error(`Unknown --only id. Known ids: ${types.map((type) => type.id).join(", ")}`);
  process.exit(2);
}

for (const port of withBare ? [warlockPort, barePort] : [warlockPort]) {
  if (await portInUse(port)) {
    console.error(
      `127.0.0.1:${port} already answers. Pick another with --port / --bare-port; this script never stops a process it did not start.`,
    );
    process.exit(2);
  }
}

mkdirSync(path.join(workDir, "logs"), { recursive: true });
mkdirSync(path.dirname(outFile), { recursive: true });
const resolvePath = (type) => (typeof type.path === "function" ? type.path() : type.path);
const request = (type) => ({ ...type, path: resolvePath(type) });

let agent = new http.Agent({ keepAlive: true, maxSockets: connections });
const warlock = startGroup(path.join(appDir, "node_modules/.bin/warlock"), ["start"], {
  cwd: appDir,
  stdout: openSync(path.join(workDir, "logs", `server-${label}.log`), "w"),
  env: {
    HTTP_PORT: String(warlockPort),
    HTTP_HOST: "127.0.0.1",
    BASE_URL: `http://127.0.0.1:${warlockPort}`,
  },
});
const bare = withBare
  ? startGroup(
      process.execPath,
      [path.join(benchRoot, "bare-server.mjs"), String(barePort), appDir],
      { cwd: benchRoot },
    )
  : undefined;
console.error(
  `started warlock (process group ${warlock.pid})${bare ? ` and bare Fastify (process group ${bare.pid})` : ""}; stopping only those on exit`,
);

const stopAll = () => {
  stopGroup(warlock);
  stopGroup(bare);
};
process.on("SIGINT", () => (stopAll(), process.exit(130)));
process.on("SIGTERM", () => (stopAll(), process.exit(143)));

async function measure(port, child, type) {
  const count = type.connections ?? connections;
  agent.destroy();
  agent = new http.Agent({ keepAlive: true, maxSockets: count });
  const target = request(type);
  await load(agent, port, target, warmMs, count);
  const before = groupTicks(child.pid);
  const started = Date.now();
  const result = await load(agent, port, target, measureMs, count);
  const seconds = (Date.now() - started) / 1000;
  const cpuUs = (groupTicks(child.pid) - before) * TICK_US;
  return {
    connections: count,
    rps: Math.round(result.count / seconds),
    statuses: result.statuses,
    cpuUsPerReq: Math.round(cpuUs / result.count),
    p50ms: +result.p50.toFixed(2),
    p99ms: +result.p99.toFixed(2),
    unexpected: Object.entries(result.statuses)
      .filter(([status]) => Number(status) !== type.expect)
      .reduce((sum, [, count]) => sum + count, 0),
  };
}

const rows = [];
let invalid = false;
try {
  await waitForServer(agent, warlockPort, "/bench/cached");
  const page = await send(agent, warlockPort, { path: "/bench/cached" });
  assetPath = /(?:href|src)="(\/assets\/[^"]+\.js)"/.exec(page.body.toString())?.[1] ?? "";
  if (bare) {
    await waitForServer(agent, barePort, "/__ready");
    await send(agent, barePort, { path: "/__html", method: "POST", body: page.body });
  }

  // Preflight: every selected type must answer the expected status on Warlock, and on bare where it is compared.
  const check = {};
  for (const type of selected) {
    const target = request(type);
    if (!target.path)
      throw new Error(
        `${type.id}: no path (the built asset was not found in the cached page's HTML)`,
      );
    const response = await send(agent, warlockPort, target);
    check[type.id] =
      `${response.status} ${response.body.length}B ${response.headers["content-encoding"] ?? "identity"} cache=${response.headers["x-warlock-cache"] ?? "-"}`;
    if (type.contains && !response.body.toString().includes(type.contains)) {
      invalid = true;
      console.error(
        `PREFLIGHT FAILED ${type.id}: the response lacks ${JSON.stringify(type.contains)} (the loader's data did not render)`,
      );
    }
    if (response.status !== type.expect) {
      invalid = true;
      console.error(
        `PREFLIGHT FAILED ${type.id}: expected ${type.expect}, got ${response.status} for ${target.path}`,
      );
    }
    if (bare && type.bare) {
      const reference = await send(agent, barePort, target);
      if (reference.status !== type.expect) {
        invalid = true;
        console.error(
          `PREFLIGHT FAILED ${type.id} on bare Fastify: expected ${type.expect}, got ${reference.status}`,
        );
      }
    }
  }
  if (invalid) throw new Error("preflight failed; no measurements taken");
  console.error(JSON.stringify({ label, app: appInfo, check }, null, 1));

  for (let round = 1; round <= rounds; round++) {
    for (const type of selected) {
      const servers = [["warlock", warlockPort, warlock]];
      if (bare && type.bare) servers.push(["bare", barePort, bare]);
      for (const [server, port, child] of servers) {
        const row = {
          round,
          server,
          type: type.id,
          name: type.name,
          ...(await measure(port, child, type)),
        };
        rows.push(row);
        console.error(JSON.stringify(row));
      }
    }
  }
} finally {
  stopAll();
  agent.destroy();
}

// Loader-only cost of the database page (the same five queries, no framework), measured once the servers are stopped.
const loaderOnly = selected.some((type) => type.id === "page-db")
  ? await measureLoader(workDir)
  : undefined;

// Lower CPU of the rounds per server and type, latency from that round (rounds agree within about 10%).
const results = [];
for (const type of selected) {
  for (const server of ["warlock", "bare"]) {
    const own = rows.filter((row) => row.type === type.id && row.server === server);
    if (!own.length) continue;
    const best = [...own].sort((a, b) => a.cpuUsPerReq - b.cpuUsPerReq)[0];
    results.push({
      ...best,
      round: undefined,
      rounds: own.map((row) => ({ round: row.round, cpuUsPerReq: row.cpuUsPerReq, rps: row.rps })),
    });
  }
}
writeFileSync(
  outFile,
  `${JSON.stringify(
    {
      label,
      date: new Date().toISOString(),
      node: process.version,
      app: appInfo,
      settings: { rounds, warmMs, measureMs, connections, storeConnections },
      loaderOnly,
      results,
    },
    null,
    2,
  )}\n`,
);

const cell = (value, suffix = "") => (value === undefined ? "-" : `${value}${suffix}`);
const table = [
  `Request cost, ${label}${appInfo.core ? `, @warlock.js/core ${appInfo.core}` : ""}${appInfo.log ? `, log level ${appInfo.log}` : ""}`,
  "",
  "| Request | Bare CPU (us) | Warlock CPU (us) | Ratio | Warlock req/s | p50 (ms) | p99 (ms) |",
  "|---|---:|---:|---:|---:|---:|---:|",
];
for (const type of selected) {
  const warlockRow = results.find((row) => row.type === type.id && row.server === "warlock");
  const bareRow = results.find((row) => row.type === type.id && row.server === "bare");
  if (!warlockRow) continue;
  const ratio = bareRow ? `${(warlockRow.cpuUsPerReq / bareRow.cpuUsPerReq).toFixed(1)}x` : "-";
  table.push(
    `| ${type.name} | ${cell(bareRow?.cpuUsPerReq)} | ${warlockRow.cpuUsPerReq} | ${ratio} | ${warlockRow.rps} | ${warlockRow.p50ms} | ${warlockRow.p99ms} |`,
  );
}
console.log(table.join("\n"));
if (loaderOnly) {
  const pageDb = results.find((row) => row.type === "page-db" && row.server === "warlock");
  console.log(
    `\nDatabase loader alone (the page's 5 queries, no framework): ${loaderOnly.cpuUsPerCall} us per call` +
      (pageDb
        ? `; framework share of the page-db row: ${pageDb.cpuUsPerReq - loaderOnly.cpuUsPerCall} us (${pageDb.cpuUsPerReq} - ${loaderOnly.cpuUsPerCall}).`
        : "."),
  );
}
const suspect = results.filter((row) => row.unexpected > 0);
if (suspect.length) {
  console.log(
    `\nWarning: ${suspect.map((row) => `${row.name} (${row.server}: ${row.unexpected} unexpected responses, ${JSON.stringify(row.statuses)})`).join("; ")}. ` +
      "The rate limit may still be on (raise http.rateLimit.max in the bench app) or a route is failing; do not trust those rows.",
  );
}
console.error(`\nresult written to ${outFile}`);
