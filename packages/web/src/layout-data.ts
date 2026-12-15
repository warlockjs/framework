import type { PipelineLoader, PipelineLoaderContext } from "./server/execute-page-request.types";

/** The inputs a public layout data source can vary on. */
export type LayoutDataScope = {
  readonly host: string;
  readonly locale: string;
  readonly site?: string;
  readonly tenantKey?: string;
};

export type LayoutDataOptions = {
  /** Adjacent data sources with the same group start together, after earlier groups. */
  readonly group?: string;
  /** A deployment-wide key unique to the source, with TTL in seconds. */
  readonly cache?: {
    readonly key: string;
    readonly ttl: number;
    readonly tags: readonly string[];
  };
};

const layoutDataOptions = Symbol.for("warlock.web.layoutData");

export type LayoutDataDefinition<T = unknown> = LayoutDataOptions & {
  readonly read: (scope: LayoutDataScope) => T | Promise<T>;
};

export function getLayoutDataDefinition(
  loader: PipelineLoader | undefined,
): LayoutDataDefinition | undefined {
  return (loader as { [layoutDataOptions]?: LayoutDataDefinition } | undefined)?.[
    layoutDataOptions
  ];
}

export function publicLayoutScope({ request, site }: PipelineLoaderContext): LayoutDataScope {
  const host = site?.host ?? request.header("host");

  return {
    host: typeof host === "string" ? host.trim().toLowerCase() : "",
    locale: request.locale,
    site: site?.key,
    tenantKey: site?.tenantKey,
  };
}

/** Declare a data-only layout loader. Access checks belong in middleware. */
export function defineLayoutData<T>(
  options: LayoutDataOptions,
  read: (scope: LayoutDataScope) => T | Promise<T>,
) {
  if (!isOptionsObject(options, ["group", "cache"]) || typeof read !== "function") {
    throw new TypeError("defineLayoutData requires an options object and a data callback.");
  }

  const { group, cache } = options;

  if (group !== undefined && !isNonEmptyString(group)) {
    throw new TypeError("Layout data group must be a non-empty string.");
  }

  if (
    cache !== undefined &&
    (!isOptionsObject(cache, ["key", "ttl", "tags"]) ||
      !isNonEmptyString(cache.key) ||
      !Number.isSafeInteger(cache.ttl) ||
      cache.ttl < 1 ||
      !Array.isArray(cache.tags) ||
      cache.tags.length === 0 ||
      !Array.from(cache.tags).every(isNonEmptyString))
  ) {
    throw new TypeError(
      "Layout data caching requires a key, a positive TTL in seconds and non-empty tags.",
    );
  }

  const definition: LayoutDataDefinition<T> = Object.freeze({
    read,
    group,
    cache:
      cache &&
      Object.freeze({ key: cache.key, ttl: cache.ttl, tags: Object.freeze([...cache.tags]) }),
  });

  return Object.assign(async (context: PipelineLoaderContext) => read(publicLayoutScope(context)), {
    [layoutDataOptions]: definition,
  });
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isOptionsObject(value: unknown, keys: readonly string[]): boolean {
  if (value === null || typeof value !== "object") return false;

  const prototype = Object.getPrototypeOf(value);
  return (
    (prototype === Object.prototype || prototype === null) &&
    Reflect.ownKeys(value).every((key) => typeof key === "string" && keys.includes(key))
  );
}
