/** Several `vitest run` processes that end at the same moment keep all their results. */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RUNS = 4;
const ROUNDS = 3;
const require = createRequire(import.meta.url);
const vitestBin = path.join(path.dirname(require.resolve("vitest/package.json")), "vitest.mjs");
const reporter = fileURLToPath(new URL("./index.ts", import.meta.url)).replaceAll("\\", "/");

describe("grimoireReporter across processes", () => {
  let root: string;
  const specs = Array.from({ length: RUNS }, (_, index) => `tests/run${index}.spec.mjs`);

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), "grimoire-parallel-"));
    mkdirSync(path.join(root, "tests"));
    writeFileSync(path.join(root, "package.json"), '{"name":"race","type":"module"}');
    writeFileSync(
      path.join(root, "vitest.config.mjs"),
      `import { grimoireReporter } from ${JSON.stringify(reporter)};\n` +
        `export default { cacheDir: "./.cache", test: { globals: true, reporters: [grimoireReporter()] } };\n`,
    );
    specs.forEach((spec, index) =>
      writeFileSync(
        path.join(root, spec),
        `// @proves shop/cart AC-${index + 1}\n` +
          `it("passes", async () => { await new Promise((done) => setTimeout(done, Math.max(0, Number(process.env.END_AT) - Date.now()))); });\n`,
      ),
    );
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const run = (spec: string, endAt: number) =>
    new Promise<void>((resolve, reject) => {
      let output = "";
      const child = spawn(process.execPath, [vitestBin, "run", spec], {
        cwd: root,
        env: { ...process.env, END_AT: String(endAt) },
      });

      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("exit", (code) =>
        code === 0 ? resolve() : reject(new Error(`${spec} exit ${code}\n${output}`)),
      );
    });

  it("loses no result", async () => {
    const store = path.join(root, "grimoire/book/test-results.json");

    for (let round = 0; round < ROUNDS; round++) {
      rmSync(store, { force: true });

      const endAt = Date.now() + 4000;

      await Promise.all(specs.map((spec) => run(spec, endAt)));

      const { results } = JSON.parse(readFileSync(store, "utf8")) as { results: unknown[] };

      expect(results).toHaveLength(RUNS);
    }
  }, 120_000);
});
