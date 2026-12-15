import { ISLANDS_CLIENT_ENTRY_NAME } from "../vite/hydration-entries";
import { readClientManifest } from "./client-manifest";

const slot = Symbol.for("warlock.web.islandModule");
const registry = globalThis as typeof globalThis & { [slot]?: string };

export function setIslandEntry(url?: string): void {
  registry[slot] = url;
}

export function islandEntry(): string {
  const url = registry[slot];
  if (url === undefined) {
    throw new Error("An islands page needs src/web/islands.client.ts. Rebuild the app.");
  }
  return url;
}

export function builtIslandEntry(clientDir: string): string | undefined {
  const entry = Object.values(readClientManifest(clientDir) ?? {}).find(
    (item) => item?.isEntry === true && item.name === ISLANDS_CLIENT_ENTRY_NAME,
  );
  return typeof entry?.file === "string" && /^assets\/[\w.-]+\.js$/.test(entry.file)
    ? `/${entry.file}`
    : undefined;
}
