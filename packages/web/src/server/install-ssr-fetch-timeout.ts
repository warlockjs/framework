import type { ViteDevServer } from "vite";
import { resolveSsrFetchTimeoutMs, withSsrFetchTimeout } from "./ssr-fetch-timeout";

/**
 * Route the dev server's `ssrLoadModule()` through a module runner whose fetch
 * timeout is configurable, and name the module that timed out.
 *
 * Vite's legacy `ssrLoadModule()` compatibility runner hard-codes its
 * transport's 60s invoke timeout. Supplying the transport to our own
 * `ModuleRunner` is the supported seam; the transport still rides Vite's SSR
 * channel for module fetches.
 *
 * The runner is created with `hmr: false`. No server module accepts hot
 * updates, so with HMR on every save would arrive as a `full-reload`: the
 * runner would clear every evaluated module and re-import each entry that
 * reaches the saved file before any request asked for it. With it off a save
 * only invalidates Vite's module graph; the next `ssrLoadModule()` re-fetches
 * and re-evaluates the changed module and what imports it, and unrelated
 * modules keep their evaluation.
 *
 * Its own module so the connector's tests can replace this one step while
 * still driving a fake Vite server.
 */
export async function installSsrFetchTimeout(vite: ViteDevServer, option?: number): Promise<void> {
  const { createServerModuleRunnerTransport } = await import("vite");
  const { ModuleRunner } = await import("vite/module-runner");

  const timeoutMs = resolveSsrFetchTimeoutMs(option);
  let fetchingModuleId: string | undefined;
  const transport = createServerModuleRunnerTransport({ channel: vite.environments.ssr.hot });
  const send = transport.send!;

  transport.send = (payload) => {
    if (
      payload.type === "custom" &&
      payload.event === "vite:invoke" &&
      payload.data.name === "fetchModule"
    ) {
      const moduleId = payload.data.data[0];
      if (typeof moduleId === "string") fetchingModuleId = moduleId;
    }

    return send(payload);
  };

  const runner = new ModuleRunner({
    hmr: false,
    transport: {
      ...transport,
      send: transport.send!,
      timeout: timeoutMs,
    },
  });

  vite.ssrLoadModule = (moduleId) =>
    withSsrFetchTimeout(
      () => fetchingModuleId ?? moduleId,
      () => runner.import(moduleId),
      timeoutMs,
    );

  const close = vite.close.bind(vite);
  vite.close = async () => {
    await runner.close();
    await close();
  };
}
