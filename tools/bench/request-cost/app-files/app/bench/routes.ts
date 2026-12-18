/** Bench-only JSON endpoint. */
import { router, type RequestHandler } from "@warlock.js/core";

const body = {
  id: 42,
  title: "A post about monitors",
  tags: ["a", "b", "c", "d"],
  author: { id: 7, name: "Ann", email: "ann@example.com" },
  comments: Array.from({ length: 6 }, (_, index) => ({
    id: index,
    text: "A comment with some words in it",
    likes: index * 3,
  })),
};

const benchJson: RequestHandler = async ({ response }) => response.success(body);

router.get("/api/bench/json", benchJson, { public: true });

// Bisection point: a plain Fastify route on Warlock's own server instance. It runs every
// global hook and plugin Warlock registers, but not Warlock's router or handler pipeline.
router.afterScanning((_router, server) => {
  server.get("/api/bench/raw-json", async () => ({ data: body }));
});
