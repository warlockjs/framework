import type { PageConfig } from "@warlock.js/web";
// @ts-ignore plain .mjs shared with the bench's loader-only timing; the extension is needed for .mjs
import { loadDbPage } from "./bench-db.server.mjs";

export async function loader() {
  return loadDbPage();
}

export const config = {
  route: { path: "/bench/db", name: "bench.db" },
  metadata: { title: "Bench database page" },
} as const satisfies PageConfig<typeof loader>;
