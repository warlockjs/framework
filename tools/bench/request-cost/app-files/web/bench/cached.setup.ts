import type { PageConfig } from "@warlock.js/web";

export const config = {
  route: { path: "/bench/cached", name: "bench.cached" },
  cache: { public: true, maxAge: 60, serverCache: true, tags: ["bench"] },
  metadata: { title: "Bench cached" },
} satisfies PageConfig;
