let started: number | undefined;
export function beginHydration() {
  started = globalThis.performance?.now?.();
}
export function commitHydration() {
  if (started === undefined) return;
  const start = started;
  started = undefined;
  try {
    performance.measure("warlock.hydration", { start });
  } catch {
    // Older User Timing implementations cannot accept a numeric start.
  }
}
