import { env } from "@warlock.js/core";

/**
 * Where the server-side page cache (`route.cache.serverCache`) keeps its pages.
 *
 * On a shared cache backend (redis, pg/database, file) the namespace must be
 * stable and unique to this deployment, so staging and production on one
 * backend never read or invalidate each other's pages. Set `PAGE_CACHE_NAMESPACE`
 * to choose it; otherwise it is the app name plus the environment.
 */
const pageCacheConfigurations = {
  namespace:
    env("PAGE_CACHE_NAMESPACE") || `${env("APP_NAME", "store")}-${env("NODE_ENV", "development")}`,
};

export default pageCacheConfigurations;
