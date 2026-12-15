/** Only numeric observations and recognized phase labels survive the import. */
const phaseNames = new Set([
  "page.middleware",
  "page.cache",
  "loader",
  "payload.build",
  "payload.serialize",
  "render.shell",
  "stream.end",
  "translations",
  "named-api-routes",
  "defer.settle",
  "query",
  "hydration",
]);
const cacheStatuses = new Set(["hit", "miss", "stale", "bypass"]);
type Row = Record<string, unknown>;
function object(value: unknown): value is Row {
  return typeof value === "object" && !!value && !Array.isArray(value);
}
function duration(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw new Error("Trace durations must be finite non-negative milliseconds.");
  return value;
}
function percentile(values: number[]) {
  // Keep the distributed source compatible with projects using the ES2022 library.
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    p75Ms: sorted[Math.ceil(sorted.length * 0.75) - 1]!,
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1]!,
  };
}
type Observations = { timings: Map<string, number[]>; cache: Map<string, number>; samples: number };
export function readPerformanceTraces(input: string) {
  let rows: unknown;
  try {
    rows = JSON.parse(input);
  } catch {
    try {
      rows = input
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line));
    } catch {
      throw new Error("Expected JSON or one JSON trace per line.");
    }
  }
  const byPage = new Map<string, Observations>();
  if (!Array.isArray(rows)) rows = [rows];
  if (!Array.isArray(rows) || !rows.length) throw new Error("No performance traces.");
  for (const sample of rows) {
    if (!object(sample)) throw new Error("Expected a trace object.");
    const route = sample.route ?? sample.page;
    if (typeof route !== "string" || !route.trim())
      throw new Error("Each trace requires a route pattern.");
    const row: Observations = byPage.get(route) ?? {
      timings: new Map(),
      cache: new Map(),
      samples: 0,
    };
    byPage.set(route, row);
    let observed = false;
    const add = (name: string, ms: unknown) => {
      observed = true;
      const list = row.timings.get(name) ?? [];
      list.push(duration(ms));
      row.timings.set(name, list);
    };
    if (sample.durationMs !== undefined) add("request", sample.durationMs);
    if (sample.hydrationMs !== undefined) add("hydration", sample.hydrationMs);
    for (const field of ["phases", "queries"] as const) {
      const entries = sample[field] ?? [];
      if (!Array.isArray(entries)) throw new Error("Trace phases and queries must be arrays.");
      for (const entry of entries) {
        if (!object(entry)) throw new Error("Invalid trace item.");
        const name = field === "queries" ? "query" : entry.name;
        if (typeof name !== "string" || !phaseNames.has(name)) continue;
        const attrs = object(entry.attrs) ? entry.attrs : {};
        const level = attrs.level;
        add(
          name === "loader" && (level === "app" || level === "layout" || level === "page")
            ? "loader." + level
            : name,
          entry.durationMs,
        );
        if (
          name === "page.cache" &&
          typeof attrs.status === "string" &&
          cacheStatuses.has(attrs.status)
        )
          row.cache.set(attrs.status, (row.cache.get(attrs.status) ?? 0) + 1);
      }
    }
    if (!observed) throw new Error("Each trace requires at least one recognized timing.");
    row.samples++;
  }
  return byPage;
}
export function summarizeTraces(data: Observations | undefined, recommendations: string[]) {
  if (!data) return;
  const timings = Object.fromEntries(
    [...data.timings].map(([key, list]) => [key, percentile(list)]),
  );
  const cache = Object.fromEntries(data.cache);
  if ((cache.miss ?? 0) > (cache.hit ?? 0) + (cache.stale ?? 0))
    recommendations.push(
      "More page cache misses than hits. Check variant counts, TTLs and invalidation frequency.",
    );
  if ((timings.query?.p75Ms ?? 0) >= 50)
    recommendations.push(
      "Inspect slow queries and repeated reads in the request waterfall before caching results.",
    );
  if ((timings["payload.serialize"]?.p75Ms ?? 0) >= 10)
    recommendations.push(
      "Project fewer loader fields and paginate collections before serialization.",
    );
  if ((timings.hydration?.p75Ms ?? 0) >= 100)
    recommendations.push(
      "Profile hydration on the target device. Try independent islands for isolated controls.",
    );
  let slowest: string | undefined;
  let longest = 0;
  for (const [phase, timing] of Object.entries(timings)) {
    if (phase.startsWith("loader") && timing.p75Ms > longest) {
      slowest = phase;
      longest = timing.p75Ms;
    }
  }
  if (slowest && longest >= 50)
    recommendations.push(
      "Inspect " + slowest + " at p75. Defer nonessential page data or reuse public layout data.",
    );
  return { samples: data.samples, timings, cache };
}
