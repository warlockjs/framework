import { Response } from "@warlock.js/core";
import { getLayoutDataDefinition } from "../layout-data";
import type { PipelineLoader } from "./execute-page-request.types";
import { readLayoutData } from "./layout-data";
import { recordLayoutLoaderValue } from "./layout-loader-capture";
import { isLoaderShortCircuit } from "./settle-page-response";

/**
 * Folds the layout chain into the pipeline's layout loader for either page
 * installer. Ordinary loaders take turns from outermost to innermost and
 * keep their existing short-circuit behavior. Adjacent public data sources
 * in the same group start together and settle in layout order.
 *
 * Only the rendering host's value reaches its LayoutProps. Each layout's
 * metadata still receives the data produced at its position in the chain.
 */
export function foldLayoutLoaders(
  loaders: readonly (PipelineLoader | undefined)[],
  hostIndex: number,
): PipelineLoader {
  return async (context) => {
    let hostData: unknown;
    let index = 0;

    while (index < loaders.length) {
      context.signal?.throwIfAborted();
      const loader = loaders[index];
      const definition = getLayoutDataDefinition(loader);

      if (definition?.group !== undefined) {
        const groupReads: Promise<unknown>[] = [];

        for (let nextIndex = index; nextIndex < loaders.length; nextIndex++) {
          const next = getLayoutDataDefinition(loaders[nextIndex]);
          if (next?.group !== definition.group) break;

          const read = readLayoutData(next, context);
          // Observe every rejection even when an outer member fails first.
          void read.catch(() => undefined);
          groupReads.push(read);
        }

        for (const read of groupReads) {
          const value = await read;
          recordLayoutLoaderValue(context, index, value);
          if (index === hostIndex) hostData = value;
          index++;
        }
        continue;
      }

      if (!loader) {
        recordLayoutLoaderValue(context, index, undefined);
        index++;
        continue;
      }

      const value = definition ? await readLayoutData(definition, context) : await loader(context);
      context.signal?.throwIfAborted();
      if (value instanceof Response || isLoaderShortCircuit(value)) return value;
      recordLayoutLoaderValue(context, index, value);
      if (index === hostIndex) hostData = value;
      index++;
    }

    return hostData;
  };
}
