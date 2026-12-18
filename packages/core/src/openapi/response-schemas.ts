import { isNullableResource } from "../resource/nullable-resource";
import type { SchemaRegistry } from "./schema-registry";
import type { OpenApiResponse, OpenApiSchema, WarningSink } from "./types";

/**
 * Description of every standard status code. The first block keeps the wording the
 * framework has always used; the rest are the reason phrases of the standard.
 */
const STATUS_TEXT: Record<string, string> = {
  "100": "Continue",
  "101": "Switching protocols",
  "102": "Processing",
  "103": "Early hints",
  "200": "Successful response",
  "201": "Created",
  "202": "Accepted",
  "203": "Non-authoritative information",
  "204": "No content",
  "205": "Reset content",
  "206": "Partial content",
  "207": "Multi-status",
  "208": "Already reported",
  "226": "IM used",
  "300": "Multiple choices",
  "301": "Moved permanently",
  "302": "Found",
  "303": "See other",
  "304": "Not modified",
  "305": "Use proxy",
  "307": "Temporary redirect",
  "308": "Permanent redirect",
  "400": "Bad request",
  "401": "Unauthorized",
  "402": "Payment required",
  "403": "Forbidden",
  "404": "Not found",
  "405": "Method not allowed",
  "406": "Not acceptable",
  "407": "Proxy authentication required",
  "408": "Request timeout",
  "409": "Conflict",
  "410": "Gone",
  "411": "Length required",
  "412": "Precondition failed",
  "413": "Content too large",
  "414": "URI too long",
  "415": "Unsupported media type",
  "416": "Range not satisfiable",
  "417": "Expectation failed",
  "418": "I'm a teapot",
  "421": "Misdirected request",
  "422": "Validation failed",
  "423": "Locked",
  "424": "Failed dependency",
  "425": "Too early",
  "426": "Upgrade required",
  "428": "Precondition required",
  "429": "Too many requests",
  "431": "Request header fields too large",
  "451": "Unavailable for legal reasons",
  "500": "Internal server error",
  "501": "Not implemented",
  "502": "Bad gateway",
  "503": "Service unavailable",
  "504": "Gateway timeout",
  "505": "HTTP version not supported",
  "506": "Variant also negotiates",
  "507": "Insufficient storage",
  "508": "Loop detected",
  "510": "Not extended",
  "511": "Network authentication required",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Human description of a status code for the required `description` of a response.
 */
export function describeStatus(status: string): string {
  return STATUS_TEXT[status] ?? `Status ${status}`;
}

/**
 * JSON Schema of one response body value: a cast string, a resource class, `[Resource]`
 * (array of it), `nullable(Resource)` (the resource or null) or a nested plain object of those. Anything else (a resolver function, a
 * builder) is `{}` plus a warning.
 */
function bodyValueSchema(
  value: unknown,
  path: string,
  registry: SchemaRegistry,
  warn: WarningSink,
): OpenApiSchema {
  if (typeof value === "string") {
    return registry.cast(value, path, warn);
  }

  if (isNullableResource(value)) {
    return { oneOf: [bodyValueSchema(value.resource, path, registry, warn), { type: "null" }] };
  }

  if (typeof value === "function") {
    if (registry.isResourceClass(value)) {
      return registry.resourceRef(value);
    }

    warn(
      `${path}: a function that is not a resource class has no static shape and is documented as {}.`,
    );

    return {};
  }

  if (Array.isArray(value)) {
    return { type: "array", items: bodyValueSchema(value[0], `${path}[]`, registry, warn) };
  }

  if (isRecord(value)) {
    return objectSchema(value, path, registry, warn);
  }

  warn(`${path}: unsupported response value is documented as {}.`);

  return {};
}

function objectSchema(
  body: Record<string, unknown>,
  path: string,
  registry: SchemaRegistry,
  warn: WarningSink,
): OpenApiSchema {
  const properties: Record<string, OpenApiSchema> = {};

  for (const [key, member] of Object.entries(body)) {
    properties[key] = bodyValueSchema(member, `${path}.${key}`, registry, warn);
  }

  return { type: "object", properties, required: Object.keys(properties) };
}

/**
 * Map a handler's `responseSchema` to OpenAPI responses, one per declared status code.
 *
 * `routeLabel` prefixes warnings (for example `POST /login`). A status without a usable
 * `body` becomes a description-only response.
 */
export function buildDeclaredResponses(
  responseSchema: unknown,
  registry: SchemaRegistry,
  warn: WarningSink,
): Record<string, OpenApiResponse> {
  const responses: Record<string, OpenApiResponse> = {};

  if (!isRecord(responseSchema)) {
    return responses;
  }

  for (const [status, entry] of Object.entries(responseSchema)) {
    const body = isRecord(entry) ? entry.body : undefined;

    if (!isRecord(body)) {
      responses[status] = { description: describeStatus(status) };

      continue;
    }

    responses[status] = {
      description: describeStatus(status),
      content: {
        "application/json": { schema: objectSchema(body, `response ${status}`, registry, warn) },
      },
    };
  }

  return responses;
}
