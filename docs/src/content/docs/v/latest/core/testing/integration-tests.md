---
title: "Integration tests"
description: End-to-end walkthrough — install the test feature, wire global + worker setup, write the first controller test against a real HTTP server, layer auth, and structure the suite as the module grows.
sidebar:
  order: 2
  label: "Integration tests"
---

You've got a CRUD module shipped. The unit tests cover the service layer. Now you want to assert the full route — middleware, validation, controller, response shape — over a real HTTP request. This recipe walks the full path from "I haven't installed test support yet" to "I have an integration test suite for a controller."

We'll test a `products` controller. Substitute your own module name as you read.

## Step 1 — Install test support

```bash
pnpm warlock add test
```

That command drops two files into the project:

```
src/test-setup.ts           ← runs setupTest in each worker
vite.config.ts              ← wires setupFiles, sets the include pattern
```

It also adds `vitest`, `@vitest/coverage-v8`, `vite`, `@mongez/vite` to `devDependencies`, and registers four scripts in `package.json`:

```json
"test": "vitest run",
"test:coverage": "vitest run --coverage",
"test:ui": "vitest --ui",
"test:watch": "vitest --watch"
```

You don't need to edit any of the three generated files for a basic suite. The defaults are correct.

## Step 2 — Verify the bootstrap

The generated files should look like this. Confirm they match before you write the first test.
A web app needs no extra file: its pages are served by each worker's own server.

```ts title="src/test-setup.ts"
import { setupTest } from "@warlock.js/core";

await setupTest({ connectors: true });
```

```ts title="vite.config.ts"
import { lowerStage3Decorators } from "@warlock.js/core";
import mongezVite from "@mongez/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [lowerStage3Decorators(), mongezVite()],
  test: {
    globalSetup: "./src/test-global-setup.ts",
    setupFiles: ["./src/test-setup.ts"],
    environment: "node",
    globals: false,
    include: ["src/app/**/*.{test,spec}.ts"],
  },
});
```

`lowerStage3Decorators()` **must** be the first entry in `plugins` — it lowers the native stage-3 decorators (`@RegisterModel`, `@BelongsTo`, …) with esbuild before the rest of the transform pipeline can mangle them, so decorated Cascade models load under Vitest. Drop it or reorder it and every model load throws a `SyntaxError`.

With Vitest 5 projects, list the plugin only in the root config: inline projects
extend the file that declares them by default, and repeating it inside a project
makes Vitest warn `applies the same plugin multiple times`. Use `extends: true`
(inherit, the generated layout) or `extends: false` (own plugins) explicitly.

`setupFiles` runs in each worker (it gives each worker its own database connection). An optional `globalSetup` runs ONCE in the main vitest process; use it only for the shared-server case below.

### Keep Vitest setup out of development

`warlock dev` (and `warlock build`) load your app's `vite.config.ts`. Anything you put there for tests runs in development too. Guard vitest-only setup:

```ts title="vite.config.ts"
if (process.env.VITEST) {
  Object.assign(process.env, testEnv); // test database, test keys...
}
```

### One server per worker, or a shared one

In an API-only app there is no global server. The first request helper call in a test file (`testGet`, `actingAs`, ...) starts an HTTP server inside the worker, on a free port, and the file's later calls reuse it. It reads the worker's own database, so a row created in worker 2 is visible to a request made in worker 2. The next file starts its own server.

In an app with `@warlock.js/web` the worker's server also starts the web connector (one Vite per worker, started on the worker's first request), so pages render against the worker's own database and a test that writes rows then loads a page sees them. `warlock add test` generates no `src/test-global-setup.ts` for it.

An app generated before this change may still have `src/test-global-setup.ts` and a `globalSetup` line. It keeps working: while the shared server's port is published the helpers use it, in the main process, against the database of worker 1, so such an app should run with `maxWorkers: 1`. To move to the worker servers, delete the file and the `globalSetup` line from `vite.config.ts`.

### Running on a port of your own

`startHttpTestServer()` binds `http.port` — the same port `warlock dev` uses. Pass one explicitly to run the suite alongside a live dev server, or to run two suites at once:

```ts title="src/test-global-setup.ts"
export async function setup() {
  await startHttpTestServer({ port: 3999 });
}
```

Or let the OS pick a free one:

```ts title="src/test-global-setup.ts"
export async function setup() {
  await startHttpTestServer({ port: 0 });
}
```

With `port: 0` there is nothing to preflight; once the server has bound, the port it took is published to the workers.

The explicit port wins over `HTTP_PORT` in `.env`. It has to be passed here — `startHttpTestServer()` bootstraps the app itself and that bootstrap re-reads `.env`, so setting `process.env.HTTP_PORT` before the call has no effect.

`testGet` and friends follow automatically — the bound port is published to the test workers, so `getTestServerUrl()` targets the server that is actually listening.

Either way the port is checked before the server binds, so a collision reads as an instruction rather than a stack trace:

```
Port 2031 is already in use on localhost. Stop the dev server (or whatever else is
listening on port 2031) and run again, or start on a free port — e.g.
startHttpTestServer({ port: 2032 }).
```

## Step 3 — Write the first test

Drop a file under `src/app/products/tests/`:

```ts title="src/app/products/tests/products.controller.test.ts"
import { describe, expect, it } from "vitest";
import { expectJson, testGet } from "@warlock.js/core";

describe("GET /products", () => {
  it("returns 200 with an array", async () => {
    const response = await testGet("/products");
    const body = await expectJson<{ products: unknown[] }>(response);

    expect(Array.isArray(body.products)).toBe(true);
  });
});
```

Run it:

```bash
pnpm test products.controller
```

The HTTP server boots in the main process, your worker thread spawns, the test fires a `GET /products` over `fetch`, the controller runs, and the response gets parsed. If the route doesn't exist yet, you get a clear `Expected status 200, got 404` failure — `expectJson` includes the response body in the error message so you can see what came back.

## Step 4 — Add a create-and-read flow

```ts
import { authService } from "@warlock.js/auth";
import { expectJson, testGet, testPost } from "@warlock.js/core";
import { User } from "../../users/models/user";

describe("POST /products", () => {
  it("creates a product and returns it", async () => {
    const user = await User.create({
      email: `creator-${Date.now()}@e.com`,
      password: "secret",
    });
    const { accessToken } = await authService.createTokenPair(user);

    const create = await testPost(
      "/products",
      { name: "Test Pen", price: 5 },
      { headers: { Authorization: `Bearer ${accessToken.token}` } },
    );

    const { product } = await expectJson<{
      product: { id: string; name: string };
    }>(create, 201);

    expect(product.name).toBe("Test Pen");

    // Read back over HTTP
    const list = await testGet("/products");
    const { products } = await expectJson<{
      products: Array<{ id: string }>;
    }>(list);

    expect(products.some((p) => p.id === product.id)).toBe(true);
  });
});
```

Three things worth pulling out:

1. **The user is created from the worker.** `User.create(...)` uses the worker's DB connection. The HTTP server has its own connection but reads from the same physical DB, so the row is visible.
2. **The token comes from `authService`.** Don't hand-craft JWTs — the auth middleware loads the user by ID from the token, so the user must exist in the DB and the token signature must match the configured secret.
3. **`expectJson<T>(response, status)` does double duty.** It asserts the status code AND parses the typed body in one call. The generic gives you autocomplete on the result.

## Step 5 — Test the validation path

```ts
describe("POST /products — validation", () => {
  it("rejects missing required fields with 400", async () => {
    const response = await testPost("/products", { name: "" });
    const body = await expectJson<{ errors: Array<{ key: string }> }>(response, 400);

    expect(body.errors.some((e) => e.key === "name")).toBe(true);
    expect(body.errors.some((e) => e.key === "price")).toBe(true);
  });

  it("rejects negative price", async () => {
    const response = await testPost("/products", { name: "Pen", price: -1 });
    const body = await expectJson<{ errors: Array<{ key: string }> }>(response, 400);

    expect(body.errors.some((e) => e.key === "price")).toBe(true);
  });
});
```

The validation middleware sits between routing and the controller. These tests exercise it without your test having to know its internals — you just assert "400 with the error shape Warlock guarantees."

## Step 6 — Hoist an auth helper

When most of your tests need a logged-in user, the bearer-token boilerplate gets repetitive. Pull it into a helper:

```ts title="src/test-utils/auth-test-helpers.ts"
import { authService } from "@warlock.js/auth";
import { User } from "src/app/users/models/user";

export async function createUserAndToken(overrides: Partial<{ email: string }> = {}) {
  const user = await User.create({
    email: overrides.email ?? `user-${Date.now()}@e.com`,
    password: "test-secret",
  });

  const { accessToken } = await authService.createTokenPair(user);

  return {
    user,
    accessToken,
    authHeader: { Authorization: `Bearer ${accessToken.token}` },
  };
}
```

Then your tests get a lot shorter:

```ts
const { authHeader } = await createUserAndToken();

const response = await testPost("/products", { name: "Pen", price: 5 }, { headers: authHeader });
```

The `Date.now()` in the email is a cheap way to keep tests parallel-safe — different files get different emails, so the unique constraint on `email` doesn't bite.

## Reaching a host-routed site

An app with several sites (one per domain) routes by the request's `Host` header. `fetch` always sends the URL's own host, so a plain `testGet("/")` reaches the default site. Pass `host` to any request helper to address another one:

```ts
const response = await testGet("/", { host: "admin.localhost" });

expect(response.status).toBe(200);
```

`headers: { host: "admin.localhost" }` works the same, and `host` wins when both are given. `testPost`, `testPut`, `testPatch`, `testDelete`, `testRequest`, `actingAs()` clients and the client of `createTestHttpServer()` all accept it. A request that names a host is sent through `node:http`; the result is the same standard `Response` (status, headers with every `set-cookie`, decoded body), `redirect: "manual"` and `signal` are honoured, and a redirect keeps the host. Requests without a host are unchanged.

## Step 7 — Clean up between tests

Vitest doesn't wrap test files in transactions, so data persists across tests within the run. For most cases an `afterEach` truncate is enough:

```ts
import { afterEach } from "vitest";
import { Product } from "../models/product";

afterEach(async () => {
  await Product.query().delete();
});
```

If your controller writes to multiple models (orders + line items + inventory adjustments), truncate them in dependency order to avoid FK violations:

```ts
afterEach(async () => {
  await LineItem.query().delete();
  await Order.query().delete();
});
```

Tests inside one file run sequentially within a worker, so `afterEach` is enough for intra-file isolation. Cross-file isolation is handled by Vitest's parallel-file model — separate workers, separate test data sets per file.

## Step 8 — Test the error paths

For a controller that throws domain errors:

```ts title="src/app/products/services/get-product.service.ts"
import { ResourceNotFoundError } from "@warlock.js/core";

export async function getProductService(id: string) {
  const product = await productsRepository.find(id);
  if (!product) throw new ResourceNotFoundError("product.notFound");
  return product;
}
```

The HTTP test:

```ts
it("returns 404 when product not found", async () => {
  const response = await testGet("/products/nonexistent_id");
  await expectJson(response, 404);
});
```

The framework's error middleware translates `ResourceNotFoundError` to a 404 response. You don't need to test the middleware's translation — you test the contract: "non-existent ID → 404."

## Step 9 — Organize the suite as it grows

For a module with many controller tests, group by route:

```
src/app/products/tests/
  products.controller.list.test.ts        ← GET /products
  products.controller.create.test.ts      ← POST /products
  products.controller.update.test.ts      ← PATCH /products/:id
  products.controller.delete.test.ts      ← DELETE /products/:id
```

Or by behavior:

```
src/app/products/tests/
  products.controller.happy-path.test.ts
  products.controller.validation.test.ts
  products.controller.auth.test.ts
  products.controller.errors.test.ts
```

Either works. The first is easier to find when you're fixing a specific endpoint. The second is easier to scan when you're reviewing test coverage for a cross-cutting concern.

## Common pitfalls

- **`globalSetup` failed silently → all tests get `fetch failed`.** If you use a `globalSetup`, check that `src/test-global-setup.ts` exports `setup` and `teardown` (not default exports). A typo in the export name = no error at compile time, just every HTTP test failing.
- **Vitest waits about ten seconds after a green run, then prints `something prevents N Vite servers from exiting`.** Something in the global-setup process kept an open handle after `stopHttpTestServer()`. The test server stops a started `@warlock.js/scheduler` scheduler with the other connectors, so a `scheduler.start()` in a module's `main.ts` is covered. A timer, socket or watcher you open yourself in a module is not: close it in `Application.onShutdown(...)`, or `unref()` it when it is background work. Run `vitest run --reporter=hanging-process` to see what is still open.
- **A route's `serverOptions.config` is not applied.** The test server runs the development dispatcher, which cannot forward the per-route config Fastify plugins read (for example a per-route `multipartOptions` file limit), so such a route is held to the global `http.fileUploadLimit` and the server logs a warning at boot. The in-process helpers (`createTestHttpServer`, the integration harness) use the production scan and apply it. The route-level `uploads: { maxTotalSize }` works in both.
- **Per-route `serverOptions.bodyLimit` is honoured.** The test server runs the development dispatcher, which enforces each route's `bodyLimit` (and runs its `preParsing` hooks) the way a production build does, so a route that raises its limit can be tested before release.
- **Calling a route's `serverOptions` hook directly fails to typecheck (TS2740).** Hooks are typed with `this: FastifyInstance`; call them as `hook.call(fastify, request, reply)`. See [route options](../the-basics/routing-deep.md).
- **Port conflict with running dev server.** If `pnpm start` is running on `:2031`, the preflight stops the run with `Port 2031 is already in use` before anything binds. Stop the dev server, or start the suite on a free port: `startHttpTestServer({ port: 3999 })`.
- **JWT signed against a different secret.** Make sure `JWT_SECRET` (or whatever your auth config reads) is in `.env`. The test server reads the same env as the dev server — no `.env.test` overlay by default.
- **`User.create(...)` for fixtures hits the `useHashedPassword()` transformer.** Pass the plain password; the model hashes it on save. Tokens generated via `authService` use the hashed password from the DB, so the round-trip is consistent.
- **Don't `await testPost(...)` once and reuse `response`.** `Response.json()` consumes the body stream — call `expectJson` (or `parseJsonResponse`) at most once per response.

## Where to go from here

- For pure unit tests against services/repos/models (no HTTP), see the [Testing guide → Mode 1](../testing/testing.md#mode-1--unit-tests) and `test-service/SKILL.md`.
- For the full HTTP helper reference, see `test-http/SKILL.md`.
- For mail tests (assert "the welcome email got sent"), see the [Mail guide → Test mailbox](../digging-deeper/mail.md).

## Signed-in HTTP requests

`actingAs(user)` from `@warlock.js/core/tests` issues a real persisted access token
through an Auth-compatible model and returns a client with `get`, `post`, `put`,
`patch`, `delete` and `request` methods. Authentication middleware and account
policies still run. `actingAs()` requires `NODE_ENV="test"` before issuing a
credential. No global credential or test-only middleware is installed.
Cookie-only auth middleware needs the app's login route rather than this Bearer client.

```ts
import { actingAs, expectJson } from "@warlock.js/core/tests";

const client = await actingAs(user); // your fixture creates the user
try {
  const body = await expectJson<{ count: number }>(await client.get("/notifications/unread-count"));
  expect(body.count).toBe(0);
} finally {
  await client.dispose(); // revoke only this client's token
}
```

Clients remain independent during parallel requests. Extra request headers and
signals are supported, while Authorization always identifies the bound user.
Use the anonymous helpers to test 401s, and your actual login route to test
password/cookie behavior. Clean up fixture users and data separately.

## Response contracts from declared schemas

`assertResponseContracts` from `@warlock.js/core/tests` sends HTTP requests and
asserts the serialized JSON body against the handler's `responseSchema` for the
actual status. It reuses Core's OpenAPI schema translation, including resource
classes, nested objects, arrays, nullable casts and resource self references.
It checks required fields and primitive types without coercion; extra fields
are allowed. URL/date format annotations are not checked beyond their declared
JSON shape. Builders, computed resolvers and resources without a static shape
fail with a diagnostic rather than silently passing.

```ts
import { it } from "vitest";
import { router } from "@warlock.js/core";
import { assertResponseContracts } from "@warlock.js/core/tests";

it("matches product response declarations", async () => {
  await assertResponseContracts({
    routes: router.list().filter((route) => route.path === "/products"),
    cases: () => [{ path: "/products?page=1&limit=10", status: 200 }],
    requireAllStatuses: true,
  });
});
```

With the shared test server, retain `startHttpTestServer({ port: 0 })` in global
setup and `setupTest` in the worker. The routes and their handler schemas must
also be loaded in the worker running this assertion (import their routes module
there); global setup runs in a different process. Omit `routes` to discover all
registered routes with `responseSchema` in that worker. Empty discovery fails.
Explicit routes lacking a schema also fail.

Static GET routes default to one request without headers. Parameterized routes
and non-GET methods require explicit `cases(route)` fixtures; an empty case
list fails. Each case can supply a concrete `path`, `init` (headers, serialized
body, etc.) and expected `status`. Supply fixtures with valid IDs, seeded data,
authentication and invalid inputs to exercise the desired outcomes. An `all` route also needs a concrete fixture `method`. Redirects
are not followed. POST/PUT/PATCH/DELETE fixtures execute real side effects;
use isolated test data and clean it up.

Undeclared response statuses fail. Only statuses actually returned are checked
by default; `requireAllStatuses: true` additionally fails if any declared status
has no exercised fixture. HEAD, 204 and 304 responses must have an empty body; declare it with
`{ body: {} }`. Other statuses must carry matching JSON.

For an in-process server, pass `client: app` from `createTestHttpServer()` and
close it in teardown. For signed-in requests, pass `client: await actingAs(user)`
and dispose that client afterward. These clients use the same assertion and
run the real HTTP middleware and serialization paths.
