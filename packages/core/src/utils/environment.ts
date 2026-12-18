export type Environment = "development" | "production" | "test";

/**
 * How the framework hosts your code — the dev server (watcher + HMR) or the
 * bundled production output. A separate axis from {@link Environment}.
 */
export type RuntimeStrategy = "production" | "development";

/**
 * Reading `process.env` is a slow native call, and `environment()` runs on
 * every response. Outside a test runner the value is read once and kept;
 * `setEnvironment()` updates it. A value that is not set yet is never kept,
 * so an app that loads its `NODE_ENV` late still gets the real one.
 *
 * Under vitest the cache is off, because specs assign `process.env.NODE_ENV`
 * directly (`resetEnvironmentCacheForTests({ enabled: true })` turns it on
 * for the spec of the cache itself).
 */
let cachedEnvironment: Environment | undefined;

let environmentCacheEnabled = process.env.VITEST === undefined;

export function environment(): Environment {
  if (cachedEnvironment !== undefined) return cachedEnvironment;

  const raw = process.env.NODE_ENV as Environment | undefined;

  if (!raw) return "development";

  if (environmentCacheEnabled) cachedEnvironment = raw;

  return raw;
}

export function setEnvironment(env: Environment) {
  process.env.NODE_ENV = env;
  cachedEnvironment = undefined;
}

/** Test-only: drop the kept value, and optionally switch the cache on or off. */
export function resetEnvironmentCacheForTests(options: { enabled?: boolean } = {}): void {
  cachedEnvironment = undefined;

  if (options.enabled !== undefined) environmentCacheEnabled = options.enabled;
}
