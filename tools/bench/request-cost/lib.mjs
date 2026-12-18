// Shared helpers for the request-cost bench: argument parsing, an HTTP load generator, server CPU from /proc,
// and process-group handling. Plain Node, no dependencies.
import http from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const benchRoot = path.dirname(fileURLToPath(import.meta.url));
// Outside this repository on purpose: an app scaffolded inside a pnpm workspace gets no build approvals
// (create-warlock leaves them to the workspace), so pnpm 11 refuses esbuild's build script.
export const defaultWorkDir = path.join(os.homedir(), ".cache", "warlock-request-cost-bench");

/** The nearest `pnpm-workspace.yaml` at or above `dir`, or `undefined`. */
export function findPnpmWorkspace(dir) {
  for (let current = path.resolve(dir); ; current = path.dirname(current)) {
    const candidate = path.join(current, "pnpm-workspace.yaml");
    if (existsSync(candidate)) return candidate;
    if (path.dirname(current) === current) return undefined;
  }
}
/** Project name (and folder, inside the work dir) of the scaffolded bench app. */
export const appName = "wlbench";

/** `--name value`, `--name=value` and bare `--flag` into an object; positional arguments into `_`. */
export function parseArguments(argv, { booleans = [] } = {}) {
  const options = { _: [] };
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (!argument.startsWith("--")) {
      options._.push(argument);
      continue;
    }
    const [rawName, inline] = argument.slice(2).split(/=(.*)/s);
    if (inline !== undefined) options[rawName] = inline;
    else if (booleans.includes(rawName)) options[rawName] = true;
    else options[rawName] = argv[++index];
  }
  return options;
}

export function integerOption(options, name, fallback) {
  if (options[name] === undefined) return fallback;
  const value = Number(options[name]);
  if (!Number.isInteger(value) || value < 1)
    throw new Error(`--${name} must be a positive integer, got "${options[name]}"`);
  return value;
}

/** One request on a keep-alive agent. */
export function send(agent, port, target) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        host: "127.0.0.1",
        port,
        path: target.path,
        method: target.method ?? "GET",
        agent,
        headers: target.headers ?? {},
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            body: Buffer.concat(chunks),
            headers: response.headers,
          }),
        );
      },
    );
    request.on("error", reject);
    request.end(target.body);
  });
}

/** Closed-loop load: `connections` workers send back to back for `ms`. Returns counts, statuses and latency quantiles. */
export async function load(agent, port, target, ms, connections) {
  const end = Date.now() + ms;
  const latencies = [];
  const statuses = {};
  await Promise.all(
    Array.from({ length: connections }, async () => {
      while (Date.now() < end) {
        const started = process.hrtime.bigint();
        const response = await send(agent, port, target);
        latencies.push(Number(process.hrtime.bigint() - started) / 1e6);
        statuses[response.status] = (statuses[response.status] ?? 0) + 1;
      }
    }),
  );
  latencies.sort((a, b) => a - b);
  const quantile = (p) =>
    latencies[Math.min(latencies.length - 1, Math.floor(p * latencies.length))];
  return { count: latencies.length, statuses, p50: quantile(0.5), p99: quantile(0.99) };
}

function clockTickMicroseconds() {
  try {
    return 1e6 / Number(execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }).trim());
  } catch {
    return 1e6 / 100;
  }
}

export const TICK_US = clockTickMicroseconds();

/** CPU ticks (user + system) used so far by every process in the process group `pgid`. Linux only. */
export function groupTicks(pgid) {
  let ticks = 0;
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    let stat;
    try {
      stat = readFileSync(`/proc/${entry}/stat`, "utf8");
    } catch {
      continue;
    }
    // After the ")" closing the command name: [0] state, [2] pgrp, [11] utime, [12] stime.
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    if (Number(fields[2]) === pgid) ticks += Number(fields[11]) + Number(fields[12]);
  }
  return ticks;
}

/** Start a command as the leader of its own process group (pgid === pid). */
export function startGroup(command, args, { cwd, stdout = "ignore", env = {} }) {
  return spawn(command, args, {
    cwd,
    detached: true,
    stdio: ["ignore", stdout, "inherit"],
    env: { ...process.env, ...env },
  });
}

/** Stop the group a bench started, by its recorded pid. Never by name or port. */
export function stopGroup(child) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {}
}

export async function waitForServer(agent, port, urlPath, timeoutMs = 90_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      if ((await send(agent, port, { path: urlPath })).status < 500) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`port ${port} did not answer ${urlPath} within ${timeoutMs / 1000} s`);
}

/** True when something already listens on 127.0.0.1:`port`. */
export function portInUse(port) {
  return new Promise((resolve) => {
    const request = http.request(
      { host: "127.0.0.1", port, path: "/", method: "HEAD", timeout: 1000 },
      (response) => {
        response.resume();
        resolve(true);
      },
    );
    request.on("error", (error) => resolve(error.code !== "ECONNREFUSED"));
    request.on("timeout", () => {
      request.destroy();
      resolve(true);
    });
    request.end();
  });
}
