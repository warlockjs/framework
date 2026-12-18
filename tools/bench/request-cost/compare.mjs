#!/usr/bin/env node
// Before/after table from two result files written by run.mjs.
// Usage: node compare.mjs <before.json> <after.json> [--server warlock|bare]
// Prints a Markdown table: CPU per request, requests per second and p99 for both runs with the change in percent.
// A negative CPU change is an improvement; a positive req/s change is an improvement.
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArguments } from "./lib.mjs";

const options = parseArguments(process.argv.slice(2));
const [beforeFile, afterFile] = options._;
if (!beforeFile || !afterFile) {
  console.error("Usage: node compare.mjs <before.json> <after.json> [--server warlock|bare]");
  process.exit(2);
}
const server = options.server ?? "warlock";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const before = read(beforeFile);
const after = read(afterFile);

const rowsOf = (run) =>
  new Map(run.results.filter((row) => row.server === server).map((row) => [row.type, row]));
const beforeRows = rowsOf(before);
const afterRows = rowsOf(after);

const change = (from, to) =>
  from ? `${to <= from ? "" : "+"}${(((to - from) / from) * 100).toFixed(0)}%` : "-";
const describe = (run, file) =>
  `${run.label ?? path.basename(file)}${run.app?.core ? ` (core ${run.app.core}` : " ("}${run.app?.log ? `${run.app.core ? ", " : ""}log ${run.app.log}` : ""})`;

const lines = [
  `Request cost on ${server}: ${describe(before, beforeFile)} -> ${describe(after, afterFile)}`,
  "",
  "| Request | CPU before (us) | CPU after (us) | CPU change | req/s before | req/s after | req/s change | p99 before (ms) | p99 after (ms) |",
  "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
];
const missing = [];
for (const [type, a] of beforeRows) {
  const b = afterRows.get(type);
  if (!b) {
    missing.push(`${a.name} (only in ${beforeFile})`);
    continue;
  }
  lines.push(
    `| ${a.name} | ${a.cpuUsPerReq} | ${b.cpuUsPerReq} | ${change(a.cpuUsPerReq, b.cpuUsPerReq)} | ${a.rps} | ${b.rps} | ${change(a.rps, b.rps)} | ${a.p99ms} | ${b.p99ms} |`,
  );
}
for (const [type, b] of afterRows)
  if (!beforeRows.has(type)) missing.push(`${b.name} (only in ${afterFile})`);
console.log(lines.join("\n"));
if (missing.length) console.log(`\nNot compared: ${missing.join("; ")}`);
if (before.loaderOnly && after.loaderOnly) {
  const share = (run) => {
    const row = run.results.find((r) => r.type === "page-db" && r.server === "warlock");
    return row ? `${row.cpuUsPerReq - run.loaderOnly.cpuUsPerCall} us` : "-";
  };
  console.log(
    `\nDatabase page: loader alone ${before.loaderOnly.cpuUsPerCall} -> ${after.loaderOnly.cpuUsPerCall} us per call; ` +
      `framework share (page-db minus loader) ${share(before)} -> ${share(after)}.`,
  );
}
const warnings = [];
if (
  before.settings &&
  after.settings &&
  JSON.stringify(before.settings) !== JSON.stringify(after.settings)
) {
  warnings.push("the two runs used different settings (rounds, durations or connections)");
}
if (before.app?.log && after.app?.log && before.app.log !== after.app.log)
  warnings.push(`log level differs (${before.app.log} vs ${after.app.log})`);
if (warnings.length) console.log(`\nWarning: ${warnings.join("; ")}.`);
