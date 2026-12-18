import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { MessagePort } from "node:worker_threads";
import { afterEach, describe, expect, it, vi } from "vitest";
import { container } from "../container";
import {
  DevelopmentAppModuleRegistry,
  getDevelopmentAppModuleRegistry,
} from "./app-module-registry";
import { FilesOrchestrator } from "./files-orchestrator";
import { trackLoaderPortAcks } from "./loader/loader-port-acks";

afterEach(() => {
  container.delete("development.appModules");
});

describe("DevelopmentAppModuleRegistry", () => {
  it("counts bumps per path, case- and slash-insensitively like the loader hook's version map", () => {
    const registry = new DevelopmentAppModuleRegistry();
    const listener = vi.fn();
    registry.subscribe(listener);
    const file = process.platform === "win32" ? "C:\\App\\src\\app\\a.ts" : "/App/src/app/a.ts";

    expect(registry.get(file)).toBeUndefined();

    registry.bump(file);
    registry.bump(file.toLowerCase().replaceAll("\\", "/"));

    expect(registry.get(file)?.generation).toBe(2);
    expect(registry.get(file)?.url.toLowerCase()).toBe(pathToFileURL(file).href.toLowerCase());
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ generation: 2 }));
  });

  it("isolates a throwing subscriber and supports unsubscribe", () => {
    const registry = new DevelopmentAppModuleRegistry();
    const survivor = vi.fn();
    registry.subscribe(() => {
      throw new Error("boom");
    });
    const unsubscribe = registry.subscribe(survivor);

    registry.bump("/App/src/app/a.ts");
    expect(survivor).toHaveBeenCalledOnce();

    unsubscribe();
    registry.bump("/App/src/app/a.ts");
    expect(survivor).toHaveBeenCalledOnce();
  });

  it("is a container singleton", () => {
    const registry = getDevelopmentAppModuleRegistry();

    expect(getDevelopmentAppModuleRegistry()).toBe(registry);
    expect(container.get("development.appModules")).toBe(registry);
  });
});

describe("FilesOrchestrator app-module publication", () => {
  it("publishes a bumped file only after the hook thread acknowledged the flush", async () => {
    const orchestrator = new FilesOrchestrator();
    const messages: Array<{ type: string; absolutePath?: string }> = [];
    let deliver: ((message: { type: string }) => void) | undefined;
    // A synchronous stand-in for the loader port, so each assertion sees
    // exactly what was posted at that point.
    const port = {
      postMessage: (message: { type: string; absolutePath?: string }) => messages.push(message),
      on: (_event: string, listener: (message: { type: string }) => void) => {
        deliver = listener;
      },
      ref: () => undefined,
      unref: () => undefined,
    };
    const internals = orchestrator as unknown as { loaderPort: unknown; loaderAcks: unknown };
    internals.loaderPort = port;
    internals.loaderAcks = trackLoaderPortAcks(port as unknown as MessagePort);
    const published = vi.fn();
    getDevelopmentAppModuleRegistry().subscribe(published);
    const file = process.platform === "win32" ? "C:\\App\\src\\app\\a.ts" : "/App/src/app/a.ts";

    orchestrator.bumpVersion(file);

    // Posted to the hook thread, but not visible to subscribers yet: importing
    // the new URL now could still resolve the previous version.
    expect(messages).toEqual([{ type: "bump", absolutePath: file }]);
    expect(published).not.toHaveBeenCalled();
    expect(getDevelopmentAppModuleRegistry().get(file)).toBeUndefined();

    let flushed = false;
    const flush = orchestrator.flushVersionBumps().then(() => {
      flushed = true;
    });
    expect(messages.at(-1)).toEqual({ type: "sync" });
    expect(published).not.toHaveBeenCalled();

    // The hook thread's `sync-ack`.
    deliver?.({ type: "sync-ack" });
    await flush;

    expect(flushed).toBe(true);
    expect(published).toHaveBeenCalledOnce();
    expect(getDevelopmentAppModuleRegistry().get(file)?.generation).toBe(1);
  });
});

describe("FilesOrchestrator without the loader hook (the Vitest test runtime)", () => {
  const originalCwd = process.cwd();
  let root: string | undefined;

  afterEach(() => {
    process.chdir(originalCwd);
    if (root) fs.rmSync(root, { recursive: true, force: true });
    root = undefined;
  });

  it("does not publish the carrier on construction", () => {
    container.delete("development.appModules");

    new FilesOrchestrator();

    expect(container.tryGet("development.appModules")).toBeUndefined();
  });

  it("leaves the carrier unset when init skips the loader, so Vite evaluates app modules", async () => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "warlock-skip-loader-")));
    fs.writeFileSync(path.join(root, "package.json"), `{ "name": "fixture", "type": "module" }`);
    fs.writeFileSync(path.join(root, "tsconfig.json"), `{ "compilerOptions": {} }`);
    process.chdir(root);
    container.delete("development.appModules");

    await new FilesOrchestrator().init({ skipLoader: true });

    expect(container.tryGet("development.appModules")).toBeUndefined();
  });
});
