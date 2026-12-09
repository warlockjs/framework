import type { ToolConfig } from "../contracts/tool.contract";
import { catalogue, type ToolCatalogue } from "./catalogue";
import type { ToolContract } from "./tool";

export type ResolveDeferredToolsOptions = {
  /** True when the model's adapter maps `defer` to a provider-side tool search. */
  native: boolean;
};

export type ResolvedDeferredTools = {
  /** The tools to send: reordered for a native adapter, catalogue-fronted otherwise. */
  tools: ToolConfig[];
  /** Present only when deferred tools were withheld and the framework serves them. */
  catalogue?: ToolCatalogue;
};

/**
 * Apply `ToolConfig.defer` for one request. A native adapter gets the tools
 * untouched except that deferred ones move last, so the cached prefix of the
 * others stays stable. Any other adapter gets the non-deferred tools plus the
 * `tool_search` / `tool_call` pair of a catalogue over the deferred ones.
 * With no deferred tool the input array is returned as is.
 *
 * @example
 * const { tools, catalogue } = resolveDeferredTools(agentTools, { native: false });
 */
export function resolveDeferredTools(
  tools: ToolConfig[],
  options: ResolveDeferredToolsOptions,
): ResolvedDeferredTools {
  if (!tools.some((entry) => entry.defer === true)) {
    return { tools };
  }

  const core = tools.filter((entry) => entry.defer !== true);
  const deferred = tools.filter((entry) => entry.defer === true);

  if (options.native) {
    return { tools: [...core, ...deferred] };
  }

  // The catalogue serves whole tool contracts, so a bare config with no
  // `invoke` cannot be withheld — say so here rather than failing later
  // inside the catalogue's dispatch.
  const bare = [...core, ...deferred].find(
    (entry) => typeof (entry as ToolContract).invoke !== "function",
  );

  if (bare) {
    throw new Error(
      `Tool "${bare.name}" must be built with ai.tool() before it can be deferred: a bare tool config has no invoke().`,
    );
  }

  const built = catalogue({
    core: core as ToolContract[],
    searchable: deferred as ToolContract[],
  });

  return { tools: built.tools, catalogue: built };
}
