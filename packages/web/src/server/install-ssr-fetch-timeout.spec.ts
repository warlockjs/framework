/**
 * `installSsrFetchTimeout` against a REAL vite dev server in middleware mode.
 * The runner it installs must not turn a save into a `full-reload`: nothing is
 * evaluated until the next load, the next load sees the edit, and a module the
 * edit does not reach keeps its evaluation.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { installSsrFetchTimeout } from "./install-ssr-fetch-timeout";

const evalsKey = "__installSsrFetchTimeoutSpecEvals";

type Harness = {
  vite: ViteDevServer;
  evals: string[];
  save: (name: string, body: string) => Promise<void>;
  close: () => Promise<void>;
};

let harness: Harness | undefined;

afterEach(async () => {
  await harness?.close();
  harness = undefined;
});

async function boot(): Promise<Harness> {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "warlock-ssr-timeout-")));
  const evals: string[] = [];
  (globalThis as Record<string, unknown>)[evalsKey] = evals;

  const write = (name: string, body: string) => fs.writeFile(path.join(root, name), body, "utf8");
  const record = (name: string) => `globalThis.${evalsKey}.push("${name}");`;
  const shared = (value: number) => `${record("shared")} export const value = ${value};\n`;

  await write("shared.js", shared(1));
  await write(
    "a.js",
    `import { value } from "./shared.js"; ${record("a")} export default value;\n`,
  );
  await write(
    "b.js",
    `import { value } from "./shared.js"; ${record("b")} export default value;\n`,
  );
  await write("c.js", `${record("c")} export default 3;\n`);

  const vite = await createServer({
    root,
    configFile: false,
    appType: "custom",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false },
  });

  await installSsrFetchTimeout(vite);

  const save = async (name: string, body: string) => {
    // Wait for the watcher's own event, then give the server's change handler
    // (which would send the reload) a moment to run before looking.
    const changed = new Promise<void>((resolve) => {
      vite.watcher.on("change", (file) => {
        if (file === path.join(root, name)) resolve();
      });
    });
    await write(name, body);
    await changed;
    await new Promise((resolve) => setTimeout(resolve, 300));
  };

  return {
    vite,
    evals,
    save,
    close: async () => {
      delete (globalThis as Record<string, unknown>)[evalsKey];
      await vite.close();
      await fs.rm(root, { recursive: true, force: true });
    },
  };
}

describe("installSsrFetchTimeout runner", () => {
  it("evaluates nothing on a save, re-evaluates only what the edit reaches on the next load, and keeps unrelated modules", async () => {
    harness = await boot();
    const { vite, evals, save } = harness;

    for (const entry of ["/a.js", "/b.js", "/c.js"]) await vite.ssrLoadModule(entry);
    evals.length = 0;

    await save("shared.js", `globalThis.${evalsKey}.push("shared"); export const value = 2;\n`);

    // A save triggers no evaluation until something asks for the module.
    expect(evals).toEqual([]);

    // The next load sees the edit and evaluates only the changed module chain.
    const a = (await vite.ssrLoadModule("/a.js")) as { default: number };
    expect(a.default).toBe(2);
    expect(evals).toEqual(["shared", "a"]);

    // A module the edit does not reach keeps its evaluation.
    evals.length = 0;
    await vite.ssrLoadModule("/c.js");
    expect(evals).toEqual([]);
  }, 30_000);
});
