---
name: generate-openapi
description: 'Generate an OpenAPI 3.1 document from the registered routes with `warlock generate.openapi` (default `storage/openapi/openapi.json`), write a Postman collection from it with `warlock generate.postman` (default `storage/postman/collection.json`), and read it live in the dev-only API docs page at `/__warlock/docs`. Documents paths, path/query parameters, request bodies from Seal validation, responses from `handler.responseSchema`, 401/422 and bearer/cookie security from `authMiddleware()`. Triggers: `generate.openapi`, `openApiGeneratorCommand`, `buildOpenApiDocument`, `getDevelopmentOpenApiDocument`, `generate.postman`, `openApiToPostmanCollection`, `getDevelopmentPostmanCollection`, `responseSchema`, `--include-pages`, `/__warlock/docs`; "OpenAPI", "Swagger", "API docs", "import my API into Postman or Insomnia", "document my routes". Skip: declaring response types on a handler — the `create-controller` topic; the devtools dashboard — the `warlock-js-devtools` skill; listing routes — the `warlock-routes` topic.'
---

# Warlock — generate an OpenAPI document

`warlock generate.openapi` writes an OpenAPI 3.1 JSON document derived from the routes your app registers. Nothing is annotated by hand: the document reads the route table, each handler's `validation`, `description` and `responseSchema`, and the auth middleware on the route.

```bash
npx warlock generate.openapi
# OpenAPI 3.1.0 written to <root>/storage/openapi/openapi.json (12 paths, 17 operations).
```

Routes are read in the same isolated registration child process `warlock build` uses: your route modules are imported, **no connector starts** (no database, cache or socket), and the running dev server is untouched. If the app cannot be loaded the command fails; gaps in a single route never fail it, they are printed as warnings. The child honours `WARLOCK_ROUTE_REGISTRATION_TIMEOUT_MS`.

## Options

| Option            | Default                                       | Meaning                                                                                                             |
| ----------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `--out`, `-o`     | `storage/openapi/openapi.json`                | Output file, relative to the project root. Parent folders are created.                                              |
| `--title`         | `name` in `package.json` (else `Warlock API`) | `info.title`. `info.version` is the `package.json` version (else `0.0.0`); `info.description` is its `description`. |
| `--server`        | `http://<host>:<port>` from the `http` config | `servers[0].url`. A wildcard host (`0.0.0.0`, `::`) becomes `localhost`.                                            |
| `--include-pages` | off                                           | Also document page (SSR) routes; each is a `200` with `text/html`.                                                  |

```bash
npx warlock generate.openapi --out docs/openapi.json --title "Shop API" --server https://api.shop.test
```

## What is documented

| Part                  | Source                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Paths                 | `:id` becomes `{id}`. An `all` route expands into one operation per verb (get, post, put, patch, delete, options, head).                                                                                                                                                                                                                                                                                                                   |
| `operationId`         | The route `name` (`name.<verb>` when an `all` route expands), else `<verb>_<path_slug>`. Duplicates are renamed with a warning.                                                                                                                                                                                                                                                                                                            |
| Tag                   | The first static path segment (`/users/:id` is tagged `users`).                                                                                                                                                                                                                                                                                                                                                                            |
| Summary / description | The route `label`; the route or handler `description`, plus a line about required user types and the cookie CSRF rule when the route is guarded.                                                                                                                                                                                                                                                                                           |
| Path parameters       | `validation.params` gives typed ones; a path segment with no schema is a required `string`.                                                                                                                                                                                                                                                                                                                                                |
| Request body / query  | `validation.schema`, converted with the Seal schema's JSON Schema output. It is the JSON request body for POST/PUT/PATCH and query parameters for GET/HEAD/DELETE, following `validating` the way validation reads the request.                                                                                                                                                                                                            |
| Responses             | `handler.responseSchema`, one response per declared status (see below). A route with no 2xx declared gets a `200` description only.                                                                                                                                                                                                                                                                                                        |
| `422`                 | Added when the route has `validation.schema`, shaped by `validation.response` (`errors`, `inputKey`, `inputError`, `status`; `Response.failedSchema` defaults to 422). Stored once as `components.schemas.ValidationFailed`. A route with only `validation.params` gets none. A custom failure body (`validation.onFailure`, `validation.response.body`) is documented from the `responseSchema` entry for its status instead (see below). |
| `401`                 | Added when the route is guarded, as `{ error: string }` (`components.schemas.Unauthorized`). A status you declare yourself is kept.                                                                                                                                                                                                                                                                                                        |
| Security              | `authMiddleware()` tags the middleware it returns with a `Symbol.for("warlock.auth")` descriptor (`{ sources, userTypes }`); core reads it without importing auth. A header source is `bearerAuth` (HTTP bearer), a cookie source is `cookieAuth` (API key in that cookie); header plus cookie is an OR. Only the schemes a route uses are emitted. Middleware without a descriptor adds nothing.                                          |

### Custom validation failure bodies

When a route shapes its own failure body, declare that status in `responseSchema`; the generator documents it instead of `ValidationFailed`:

```ts title="src/app/imports/controllers/create-import.controller.ts"
import type { RequestHandler } from "@warlock.js/core";
import { v } from "@warlock.js/seal";

const importSchema = v.object({ name: v.string().required() });

export const createImportController: RequestHandler = async ({ response }) =>
  response.successCreate({ id: "import-1" });

createImportController.validation = {
  schema: importSchema,
  onFailure: () => ({ status: 400, body: { error: "IMPORT_REQUEST_INVALID" } }),
};

createImportController.responseSchema = {
  201: { body: { id: "string" } },
  400: { body: { error: "string" } },
};
```

Undeclared, the configured failure status (`validation.response.status`, default 422) gets a description-only response, and a route-level `onFailure` also produces a warning. Any declared 4xx entry on a route with `onFailure` is trusted as its failure response.

### Responses from `responseSchema`

Every declared status becomes a response with its standard reason phrase as the description (`410` Gone, `502` Bad gateway, `504` Gateway timeout). Any standard code `100` to `599` is a valid key (`HttpStatusCode`).

The grammar is the one described in the `create-controller` topic ("Declaring response types with `responseSchema`" section): cast strings with suffixes, a resource, `[Resource]`, nested objects.

```ts
loginController.responseSchema = {
  200: { body: { user: UserResource, token: "string" } },
  400: { body: { error: "string" } },
};
```

becomes

```json
"200": {
  "description": "Successful response",
  "content": {
    "application/json": {
      "schema": {
        "type": "object",
        "properties": {
          "user": { "$ref": "#/components/schemas/UserResource" },
          "token": { "type": "string" }
        },
        "required": ["user", "token"]
      }
    }
  }
}
```

- A cast maps to JSON Schema: `string` and `localized` to `string`, `url`/`uploadsUrl`/`storageUrl` to `string` with `format: uri`, `number`/`float` to `number`, `int` to `integer`, `boolean`, `object`, `array`, and `date` to the default date object (`iso`, `format`, `timestamp`, `humanTime`). `x[]` is an array; `x?` is `type: [T, "null"]`.
- A resource becomes a `components.schemas` entry named after its export (`UserResource`) and every use is a `$ref`. Nested, lazy and `"self"` fields reference the same entry. A resource that is not exported from a `*.resource.ts(x)` file gets a generic name.
- Every listed key is marked `required`.

## Warnings

What cannot be described statically is documented as `{}` and listed after the run. Common ones: a field builder or resolver function in a resource, an unknown cast, a `validation.validate` hook (custom middleware is not documented), a `validation.schema` that is not an object schema, an already-documented method+path, and a malformed auth descriptor. Fix them by declaring the field with a cast string.

## Live in development

With `@warlock.js/devtools` installed (`warlock add devtools`), `warlock dev` serves the same document:

- `http://localhost:<port>/__warlock/docs` renders it with Scalar. The dashboard has an **API** tab that embeds the same page.
- `GET /__warlock/api/openapi.json` returns the raw document, rebuilt from the routes registered in the running process on every request; it answers `503` when the host provides no generator.
- It is built in-process by `getDevelopmentOpenApiDocument()` (exported from `@warlock.js/core`; it throws outside `warlock dev`), so it follows your edits with no CLI run. Page routes are not included; each distinct warning is logged once per process.
- Devtools is dev-only and loopback-only, and the page makes no outside request (Scalar is vendored, no CDN).

## Use the file in a client

The output is plain OpenAPI 3.1 JSON, so any tool that reads an OpenAPI file can use it: import `storage/openapi/openapi.json` into Postman or Insomnia (their Import action), or feed it to a client generator. Support for 3.1 is the tool's; if an old version refuses it, update the tool. Regenerate the file whenever routes change, or commit it if you publish it.

## Postman

`warlock generate.postman` writes a Postman Collection v2.1.0. It is derived from the OpenAPI document (the same registration child and options as `generate.openapi`), never from the routes directly, so the collection and the OpenAPI file always agree.

```bash
npx warlock generate.postman
# Postman collection written to <root>/storage/postman/collection.json (3 folders, 17 requests). Import it in Postman and set the {{token}} variable.
```

| Option            | Default                                       | Meaning                                                    |
| ----------------- | --------------------------------------------- | ---------------------------------------------------------- |
| `--out`, `-o`     | `storage/postman/collection.json`             | Output file, relative to the project root.                 |
| `--title`         | `name` in `package.json`                      | Collection name; the collection id is a stable hash of it. |
| `--server`        | `http://<host>:<port>` from the `http` config | Value of the `{{baseUrl}}` variable.                       |
| `--include-pages` | off                                           | Also include page (SSR) routes.                            |

What the collection contains:

- One folder per tag (the first path segment), in order of first appearance; untagged operations sit at the root.
- One request per operation, named by its summary (the route `label`) or `operationId`. `{id}` becomes the `:id` path variable; query parameters are rows (optional ones disabled); the operation description and parameter descriptions carry over.
- A JSON body with a `Content-Type` header and an **example generated from the schema** (strings by format such as `email` or `date-time`, `0`, `false`, the first `enum` value, one array item, resources resolved with cycles cut). A multipart body becomes form-data with file rows.
- A saved response for every declared status, with an example body.
- Collection variables `baseUrl` and `token`. When any route is guarded by `authMiddleware()`, the collection uses bearer auth with `{{token}}`; public routes are set to no auth so the token is not sent. A cookie-only route has a description note: Postman keeps cookies per domain, so sign in against `{{baseUrl}}` first.

To use it: in Postman choose **Import** and pick the file, open the collection's **Variables** tab, paste a token into `token` (for example the `token` from your login response), and adjust `baseUrl` if needed. Regenerate and re-import when routes change.

Programmatic use: `openApiToPostmanCollection(document, { title?, baseUrl? })` is exported from `@warlock.js/core` (pure and deterministic), and `getDevelopmentPostmanCollection()` returns `{ collection, warnings }` for the running dev process (it throws outside `warlock dev`, like `getDevelopmentOpenApiDocument`).

## Programmatic use

`buildOpenApiDocument(routes, context)` is exported from `@warlock.js/core`: a pure function from `router.list()` routes to `{ document, warnings }`. `context` carries `info`, `servers`, `includePages`, `resolveResourceName` and `validationResponse`. Use it to build the document inside your own tooling; the CLI uses the same function inside the registration child.

```ts
import { buildOpenApiDocument, router } from "@warlock.js/core";

const { document, warnings } = buildOpenApiDocument(router.list(), {
  info: { title: "Shop API", version: "1.0.0" },
});
```

## Gotchas

- **The document describes what you declare.** A route with no `responseSchema` documents only a `200` description; nothing is inferred from the controller body.
- **Export each resource from its own `*.resource.ts` file** so the schema component is named after it.
- **Seal validators are converted in the child process**, so the document always reflects the schema the app actually registers.
- **The 401 body is `{ error: string }`.** The auth middleware's real rejection also carries an `errorCode`; the document does not list it.

## See also

- The `create-controller` topic — `validation`, `description` and `responseSchema` on a handler.
- The `define-resource` topic — resources, which become `components.schemas`.
- The `warlock-routes` topic — list the routes the document is built from.
