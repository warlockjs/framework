// Summarise a .cpuprofile from profile.mjs: self time by package and by function, inclusive time of framework frames.
// Usage: WINDOW_MS=7000 node analyze-profile.mjs <file.cpuprofile> [requests]
import { readFileSync } from "node:fs";

const [, , file, requestsArg] = process.argv;
const profile = JSON.parse(readFileSync(file, "utf8"));
const requests = Number(requestsArg) || 0;
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);

// Keep only the measured load window: the WINDOW_MS before the last busy sample (boot and shutdown excluded).
const WINDOW_MS = Number(process.env.WINDOW_MS ?? 8000);
const times = [];
let clock = profile.startTime;
for (const d of profile.timeDeltas) times.push((clock += d));
let lastBusy = times.length - 1;
while (lastBusy > 0 && byId.get(profile.samples[lastBusy]).callFrame.functionName === "(idle)")
  lastBusy--;
const windowEnd = times[lastBusy] - 300_000; // drop the shutdown tail
const windowStart = windowEnd - WINDOW_MS * 1000;
const keep = (i) => times[i] >= windowStart && times[i] <= windowEnd;
profile.samples = profile.samples.filter((_, i) => keep(i));
profile.timeDeltas = profile.timeDeltas.filter((_, i) => keep(i));
// Self time per node from samples and time deltas (microseconds).
const self = new Map();
profile.samples.forEach((id, i) =>
  self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0)),
);
const total = [...self.values()].reduce((a, b) => a + b, 0);
const idle = [...self.entries()]
  .filter(([id]) =>
    ["(idle)", "(program)", "(garbage collector)"].includes(byId.get(id).callFrame.functionName),
  )
  .reduce(
    (acc, [id, t]) => (
      (acc[byId.get(id).callFrame.functionName] =
        (acc[byId.get(id).callFrame.functionName] ?? 0) + t),
      acc
    ),
    {},
  );

function pkgOf(url) {
  if (!url) return "(native/vm)";
  if (url.startsWith("node:")) return "node:" + url.slice(5).split("/")[0];
  const m = url.match(/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/);
  if (m) return m[1];
  if (url.includes("/dist/")) return "app dist";
  return url.split("/").slice(-2).join("/");
}
const short = (url) =>
  url
    ? url
        .replace(/^.*node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?/, "")
        .replace(/^file:\/\//, "")
    : "";

const busy = total - (idle["(idle)"] ?? 0);
const fmt = (us) =>
  requests
    ? `${(us / requests).toFixed(1).padStart(7)} us/req`
    : `${(us / 1000).toFixed(1).padStart(8)} ms`;
console.log(`profile ${file}`);
console.log(
  `busy ${(busy / 1000).toFixed(0)} ms of ${(total / 1000).toFixed(0)} ms; GC ${fmt(idle["(garbage collector)"] ?? 0)}; (program) ${fmt(idle["(program)"] ?? 0)}; requests ${requests}`,
);

const tally = (keyOf) => {
  const m = new Map();
  for (const [id, t] of self) {
    const n = byId.get(id);
    if (["(idle)", "(root)"].includes(n.callFrame.functionName)) continue;
    const k = keyOf(n);
    m.set(k, (m.get(k) ?? 0) + t);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

console.log("\nSELF TIME BY PACKAGE");
for (const [k, t] of tally((n) => pkgOf(n.callFrame.url)).slice(0, 14))
  console.log(`${fmt(t)}  ${((t / busy) * 100).toFixed(1).padStart(5)}%  ${k}`);

console.log("\nSELF TIME BY FUNCTION (top 30)");
for (const [k, t] of tally(
  (n) =>
    `${n.callFrame.functionName || "(anonymous)"}  ${short(n.callFrame.url)}:${n.callFrame.lineNumber + 1}`,
).slice(0, 30))
  console.log(`${fmt(t)}  ${((t / busy) * 100).toFixed(1).padStart(5)}%  ${k}`);

// Inclusive time per function (counted once per sample even under recursion).
const inclusive = new Map();
profile.samples.forEach((id, i) => {
  const seen = new Set();
  for (let cur = id; cur !== undefined; cur = parent.get(cur)) {
    const cf = byId.get(cur).callFrame;
    const k = `${cf.functionName || "(anonymous)"}  ${short(cf.url)}:${cf.lineNumber + 1}`;
    if (seen.has(k)) continue;
    seen.add(k);
    inclusive.set(k, (inclusive.get(k) ?? 0) + (profile.timeDeltas[i] ?? 0));
  }
});
console.log("\nINCLUSIVE TIME, warlock/fastify/zlib/react frames (top 45)");
for (const [k, t] of [...inclusive.entries()]
  .filter(([k]) =>
    /@warlock\.js|fastify|find-my-way|avvio|zlib|react-dom|@mongez|devalue|app dist|dist\//.test(k),
  )
  .sort((a, b) => b[1] - a[1])
  .slice(0, 45))
  console.log(`${fmt(t)}  ${((t / busy) * 100).toFixed(1).padStart(5)}%  ${k}`);
