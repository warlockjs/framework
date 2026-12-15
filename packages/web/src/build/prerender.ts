import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { PrerenderOptions } from "../configurations";
import type { PrerenderRecord } from "../server/prerender-store";

export function validatePrerender(options: PrerenderOptions) {
  const origin = new URL(options.origin);
  if (!["https:", "http:"].includes(origin.protocol) || origin.origin !== options.origin)
    throw new Error("web.prerender.origin must be an HTTP origin without credentials or path.");
  if (
    !Array.isArray(options.paths) ||
    !options.paths.length ||
    new Set(options.paths).size !== options.paths.length ||
    options.paths.some(
      (item) =>
        typeof item !== "string" || !/^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/.test(item),
    )
  )
    throw new Error(
      "web.prerender.paths needs unique absolute paths with plain segments and no query or trailing slash.",
    );
  if (options.criticalCss !== undefined && typeof options.criticalCss !== "boolean")
    throw new Error("web.prerender.criticalCss must be a boolean.");
  return origin;
}

// Boot only the just-built application in a separate process. The HTTP
// connector exposes inject() here and never listens on the application's port.
const worker = String.raw`
import {readFile,writeFile} from "node:fs/promises";
const [entry,job]=process.argv.slice(1);
const {host,paths,https}=JSON.parse(await readFile(job,"utf8"));
const state=globalThis[Symbol.for("warlock.web.prerender")]={https};
await import(entry);
if(!state.server)throw new Error("Prerender requires the HTTP connector.");
const records=[];
for (const url of paths){
  state.record=undefined;
  const reply=await state.server.inject({method:"GET",url,headers:{host,"accept":"text/html","accept-encoding":"identity"}});
  await new Promise(resolve=>setImmediate(resolve));
  if(reply.statusCode!==200 || reply.headers["set-cookie"] ||
     !String(reply.headers["cache-control"]).startsWith("public,") ||
     !String(reply.headers["content-type"]).startsWith("text/html") ||
     !state.record || state.record.entry.body!==reply.body)
    throw new Error("Cannot prerender "+url+". Expected an eligible public serverCache page without cookies or a nonce.");
  records.push({...state.record,path:url});
}
await writeFile(job,JSON.stringify(records));
process.exit(0);
`;

export async function prerenderPages(
  appRoot: string,
  outDir: string,
  entryFile: string,
  options: PrerenderOptions,
) {
  const origin = validatePrerender(options);
  const job = path.join(outDir, "prerender.json");
  await writeFile(
    job,
    JSON.stringify({
      host: origin.host,
      https: origin.protocol === "https:",
      paths: options.paths,
    }),
  );
  const run = promisify(execFile);
  await run(
    process.execPath,
    ["--input-type=module", "-e", worker, pathToFileURL(path.resolve(outDir, entryFile)).href, job],
    {
      cwd: appRoot,
      env: { ...process.env, NODE_ENV: "production", WARLOCK_ROLES: "web" },
      timeout: 120_000,
      killSignal: "SIGKILL",
      maxBuffer: 4 * 1024 * 1024,
    },
  );
  const records: PrerenderRecord[] = JSON.parse(await readFile(job, "utf8"));
  if (!Array.isArray(records) || records.length !== options.paths.length)
    throw new Error("Prerender stopped before every page completed.");
  let processor: { process: (html: string) => Promise<string> } | undefined;
  if (options.criticalCss) {
    const require = createRequire(path.join(appRoot, "package.json"));
    let Beasties;
    try {
      Beasties = require("beasties");
    } catch (cause) {
      throw new Error(
        "web.prerender.criticalCss needs Beasties in your project. Run npm install -D beasties.",
        { cause },
      );
    }
    processor = new Beasties({
      path: path.join(outDir, "client"),
      publicPath: "/",
      pruneSource: false,
      remote: false,
      preload: "swap",
      logLevel: "warn",
    });
  }
  for (const record of records) {
    const folder = path.join(outDir, "static", record.path.slice(1));
    await mkdir(folder, { recursive: true });
    const { entry } = record;
    if (processor) {
      if (!record.htmlOnly)
        throw new Error("Use hydrate: false for critical CSS extraction on " + record.path);
      entry.body = await processor.process(entry.body);
    }
    await writeFile(path.join(folder, "index.html"), entry.body);
  }
  await writeFile(job, JSON.stringify(records));
}
