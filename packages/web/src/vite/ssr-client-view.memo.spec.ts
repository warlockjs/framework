import type { Plugin } from "vite";
import { beforeEach, describe, expect, it, vi } from "vitest";

const counts = vi.hoisted(() => ({ projectModule: 0, projectSetupRegisterModule: 0 }));

vi.mock("./projection", async (importOriginal) => {
  const original = await importOriginal<typeof import("./projection")>();
  return {
    ...original,
    projectModule: (...args: Parameters<typeof original.projectModule>) => {
      counts.projectModule++;
      return original.projectModule(...args);
    },
    projectSetupRegisterModule: (
      ...args: Parameters<typeof original.projectSetupRegisterModule>
    ) => {
      counts.projectSetupRegisterModule++;
      return original.projectSetupRegisterModule(...args);
    },
  };
});

import {
  clientEnvironmentOnly,
  createSsrBoundaryState,
  type SsrBoundaryState,
} from "./ssr-client-view";

const APP_ROOT = process.platform === "win32" ? "C:/fixture" : "/fixture";
const PAGE = `${APP_ROOT}/src/web/home.page.tsx`;
const SETUP_FILE = `${APP_ROOT}/src/web/layout.setup.ts`;

const serverContext = { environment: { config: { consumer: "server" } } };

function transformOf(plugin: Plugin) {
  if (typeof plugin.transform === "function") return plugin.transform;
  if (plugin.transform && typeof plugin.transform === "object") return plugin.transform.handler;
  throw new Error("expected transform hook");
}

/** A gate that hands back the code it was given, so the view is observable. */
function gate(name: string, seen: string[]): Plugin {
  return {
    name,
    transform(code) {
      seen.push(code);
      return { code };
    },
  };
}

function gates(state: SsrBoundaryState, seen: string[] = []) {
  return [
    transformOf(clientEnvironmentOnly(gate("warlock:gate-a-resolve", seen), state)),
    transformOf(clientEnvironmentOnly(gate("warlock:gate-b-secrets", seen), state)),
  ] as const;
}

const run = (transform: ReturnType<typeof transformOf>, code: string, id: string) =>
  transform.call(serverContext as any, code, id, { moduleType: "tsx" });

const pageWith = (dep: string) =>
  `import { x } from "${dep}";\nexport default function Page() { return x; }\n`;

describe("clientViewOf memo", () => {
  beforeEach(() => {
    counts.projectModule = 0;
    counts.projectSetupRegisterModule = 0;
  });

  it("runs one projection when both gates ask for the same id and code", async () => {
    const state = createSsrBoundaryState(APP_ROOT);
    const [a, b] = gates(state);
    const code = pageWith("./a");

    await run(a, code, PAGE);
    await run(b, code, PAGE);

    expect(counts.projectModule).toBe(1);
    expect([...(state.clientImportsByModule.get(PAGE) ?? [])]).toEqual(["./a"]);
  });

  it("runs a new projection for changed code and returns the new view", async () => {
    const state = createSsrBoundaryState(APP_ROOT);
    const seen: string[] = [];
    const [a, b] = gates(state, seen);

    await run(a, pageWith("./a"), PAGE);
    await run(b, pageWith("./a"), PAGE);
    expect(counts.projectModule).toBe(1);

    await run(a, pageWith("./b"), PAGE);
    await run(b, pageWith("./b"), PAGE);

    expect(counts.projectModule).toBe(2);
    expect([...(state.clientImportsByModule.get(PAGE) ?? [])]).toEqual(["./b"]);
    expect(seen.at(-1)).toContain("./b");

    // The old entry is gone: going back to the first code projects again.
    await run(a, pageWith("./a"), PAGE);
    expect(counts.projectModule).toBe(3);
    expect([...(state.clientImportsByModule.get(PAGE) ?? [])]).toEqual(["./a"]);
  });

  it("does not share views between two boundary states", async () => {
    const first = createSsrBoundaryState(APP_ROOT);
    const second = createSsrBoundaryState(APP_ROOT);
    const code = pageWith("./a");

    await run(gates(first)[0], code, PAGE);
    await run(gates(second)[0], code, PAGE);

    expect(counts.projectModule).toBe(2);
    expect(second.clientImportsByModule.get(PAGE)).not.toBe(first.clientImportsByModule.get(PAGE));
  });

  it("does not cache a refusal: a bad raw setup file throws again, then passes once fixed", async () => {
    const state = createSsrBoundaryState(APP_ROOT);
    const [a] = gates(state);
    // A top-level call only a server export reads: the register projection refuses it.
    const bad = `import { requireUser } from "./require-user";\nconst guard = requireUser({});\nexport const loader = async () => guard;\nexport function register() {}\n`;

    await expect(run(a, bad, SETUP_FILE)).rejects.toThrow(
      /ProjectionAmbiguityError|refused to guess/,
    );
    await expect(run(a, bad, SETUP_FILE)).rejects.toThrow(
      /ProjectionAmbiguityError|refused to guess/,
    );

    const good = `export function register() { return 1; }\n`;
    await expect(run(a, good, SETUP_FILE)).resolves.toBeNull();
  });
});
