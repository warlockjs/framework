// Loader-only timing for the page-db row: CPU microseconds of the page's five queries without the framework.
// run.mjs calls this after the servers are stopped; `node db-loader.mjs [--dir <work dir>] [--calls 20000]` runs it alone.
// framework share of the page-db row = its Warlock CPU minus this number.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appName, benchRoot, defaultWorkDir, integerOption, parseArguments } from "./lib.mjs";

/** Returns { calls, cpuUsPerCall } for `calls` runs of the db page's loader on the bench app's database. */
export async function measureLoader(workDir, calls = 20000) {
  process.env.BENCH_DB ??= path.join(workDir, appName, "bench-data", "bench.sqlite");
  const { loadDbPage } = await import(
    path.join(benchRoot, "app-files/web/bench/bench-db.server.mjs")
  );
  for (let index = 0; index < 2000; index++) await loadDbPage();
  const before = process.cpuUsage();
  for (let index = 0; index < calls; index++) await loadDbPage();
  const used = process.cpuUsage(before);
  return { calls, cpuUsPerCall: Math.round((used.user + used.system) / calls) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = parseArguments(process.argv.slice(2));
  const result = await measureLoader(
    path.resolve(options.dir ?? defaultWorkDir),
    integerOption(options, "calls", 20000),
  );
  console.log(JSON.stringify(result));
}
