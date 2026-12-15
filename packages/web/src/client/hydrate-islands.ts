import type { ComponentType } from "react";

const scheduled = new WeakSet<Element>();
type IslandModules = Record<string, () => Promise<{ default: ComponentType<any> }>>;

/** Load the runtime and registered components only when a rendered island is ready. */
export function hydrateIslands(modules: IslandModules, root: ParentNode = document): void {
  for (const node of root.querySelectorAll<HTMLElement>("[data-warlock-island]")) {
    const name = node.dataset.warlockIsland!;
    if (scheduled.has(node) || !Object.hasOwn(modules, name)) continue;

    const load = modules[name]!;
    scheduled.add(node);
    let observer: IntersectionObserver | undefined;
    let idle: number | undefined;
    let started = false;
    const run = () => {
      if (started) return;
      started = true;
      observer?.disconnect();
      if (idle !== undefined) window.cancelIdleCallback?.(idle);
      node.removeEventListener("focusin", run);
      node.removeEventListener("pointerover", run);
      if (!node.isConnected) {
        scheduled.delete(node);
        return;
      }

      void Promise.all([import("./render-island"), Promise.resolve().then(load)])
        .then(([{ renderIsland }, module]) => {
          if (node.isConnected) renderIsland(node, module.default);
          else scheduled.delete(node);
        })
        .catch((error) => {
          scheduled.delete(node);
          console.error("[warlock:web] Could not hydrate island", name, error);
        });
    };

    if (node.dataset.when === "visible" && typeof IntersectionObserver === "function") {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) run();
        },
        { rootMargin: "200px" },
      );
      observer.observe(node);
    } else if (node.dataset.when === "idle" && typeof window.requestIdleCallback === "function") {
      idle = window.requestIdleCallback(run, { timeout: 1000 });
    } else {
      run();
    }

    if (!started) {
      node.addEventListener("focusin", run);
      node.addEventListener("pointerover", run);
    }
  }
}
