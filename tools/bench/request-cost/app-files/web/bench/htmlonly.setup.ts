import type { PageConfig } from "@warlock.js/web";

export const config = {
  route: { path: "/bench/htmlonly", name: "bench.htmlonly" },
  hydrate: false,
  metadata: { title: "Bench HTML only" },
} satisfies PageConfig;
