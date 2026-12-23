import { vi } from "vitest";
import { hasLocalPostgres, startLocalPostgres } from "../helpers/local-database-harness";
import { defineAuthHardeningSuite, type HardeningSuiteOptions } from "./hardening-suite";
import { defineRenewalConcurrencySuite } from "./renewal-concurrency-suite";

/**
 * Local Postgres run of the auth hardening and renewal suites. Skips unless
 * `LOCAL_PG_DATABASE`, `LOCAL_PG_USER` and `LOCAL_PG_PASSWORD` are set
 * (`LOCAL_PG_HOST` / `LOCAL_PG_PORT` default to 127.0.0.1:5432), e.g.:
 *
 *   LOCAL_PG_DATABASE=auth_itest LOCAL_PG_USER=auth LOCAL_PG_PASSWORD=secret \
 *     vitest run --config vitest.integration.config.ts tests/integration/local
 */
const configValues = vi.hoisted(() => ({}) as Record<string, unknown>);

vi.mock("@warlock.js/core", async () =>
  (await import("../../../src/test-support/fake-core")).fakeCoreModule(configValues),
);

const options: HardeningSuiteOptions = {
  available: hasLocalPostgres(),
  start: startLocalPostgres,
  configValues,
};

defineAuthHardeningSuite("Postgres", options);
defineRenewalConcurrencySuite("Postgres", options);
