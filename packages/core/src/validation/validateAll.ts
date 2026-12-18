import config from "@mongez/config";
import { merge } from "@mongez/reinforcements";
import { log } from "@warlock.js/logger";
import { v, type ObjectValidator, type ValidationResult } from "@warlock.js/seal";
import type { Request } from "../http";
import { phaseLogLevel } from "../http/request-phase-log";
import { Response } from "../http/response";
import type { RequestHandlerValidation, Route } from "../router";
import { validationFailureStatus } from "./validation-failure-status";

function resolveDataToParse(
  validating: RequestHandlerValidation["validating"],
  schema: RequestHandlerValidation["schema"],
  request: Request,
) {
  if (!validating || validating.length === 0) {
    const data = request.allExceptParams();

    // Duck-typed rather than `instanceof ObjectValidator`: the app's schema can
    // come from a different copy of seal than core's, and `instanceof` would
    // then silently fall back to ignoring params.
    const shape = (schema as { schema?: unknown } | undefined)?.schema;

    if (!shape || typeof shape !== "object") return data;

    for (const [key, value] of Object.entries(request.params)) {
      if (data[key] === undefined && Object.hasOwn(shape, key)) {
        data[key] = value;
      }
    }

    return data;
  }

  let data: any = {};

  for (const validatingType of validating) {
    if (validatingType === "body") {
      data = merge(data, request.body);
    }

    if (validatingType === "query") {
      data = merge(data, request.query);
    }

    if (validatingType === "params") {
      data = merge(data, request.params);
    }

    if (validatingType === "headers") {
      data = merge(data, request.headers);
    }
  }

  return data;
}

/**
 * Route segments arrive from Fastify as strings. A params schema is an
 * explicit request to parse those segments, so enable Seal's built-in
 * coercion for validators that support it (numbers and booleans) without
 * mutating the application-owned schema.
 *
 * This is deliberately duck-typed: a route may carry a Seal schema from a
 * linked application copy rather than core's installed copy.
 */
const coercingParamsSchemas = new WeakMap<ObjectValidator, ObjectValidator>();

function coercingParamsSchema(schema: ObjectValidator): ObjectValidator {
  const cached = coercingParamsSchemas.get(schema);

  if (cached) return cached;

  const coercing = buildCoercingParamsSchema(schema);

  coercingParamsSchemas.set(schema, coercing);

  return coercing;
}

function buildCoercingParamsSchema(schema: ObjectValidator): ObjectValidator {
  const candidate = schema as ObjectValidator & {
    clone?: () => ObjectValidator;
    schema?: Record<string, { coerce?: () => unknown }>;
  };
  const cloned = candidate.clone?.() ?? schema;
  const shape = (cloned as typeof candidate).schema;

  if (!shape) return cloned;

  for (const [key, validator] of Object.entries(shape)) {
    if (typeof validator.coerce === "function") {
      shape[key] = validator.coerce() as typeof validator;
    }
  }

  return cloned;
}

/**
 * Answer a failed `schema` or `params` validation: the route's own
 * `onFailure` hook first, then `response.failedSchema(result)`, which applies
 * the global `validation.response.body` hook or the framework body.
 */
async function sendValidationFailure(
  validation: RequestHandlerValidation,
  result: ValidationResult,
  request: Request,
  response: Response,
) {
  if (validation.onFailure) {
    const custom = await validation.onFailure(result, { request, response, route: request.route });

    if (custom) {
      return response.send(custom.body, custom.status ?? validationFailureStatus());
    }
  }

  return response.failedSchema(result);
}

/**
 * A validation progress line. Failed validation is the client's mistake and
 * the request's summary line already says it answered 422, so these lines
 * (failed and passed alike) stay at `debug` unless `http.logPhases: "info"`.
 */
function validationPhaseLog(action: string, message: string): void {
  log.log({ module: "validation", action, message, type: phaseLogLevel() });
}

/**
 * Validate the request route
 */
export async function validateAll(
  validation: Route["handler"]["validation"],
  request: Request,
  response: Response,
) {
  if (!validation) return;

  validationPhaseLog("started", "Start validating the request");

  let validatedData: Record<string, unknown> | undefined;

  if (validation.schema) {
    validationPhaseLog("schema", "Validating request schema");
    try {
      const data = resolveDataToParse(validation.validating, validation.schema, request);
      const result = await v.validate(validation.schema, data);

      if (!result.isValid) {
        validationPhaseLog("schema", "Schema Validation failed");
        return sendValidationFailure(validation, result, request, response);
      }

      if (result.data) {
        validatedData = result.data;
      }

      validationPhaseLog("schema", "Schema Validation passed");
    } catch (error) {
      log.warn("app.validation", "error", error);
      throw error;
    }
  }

  if (validation.params) {
    validationPhaseLog("params", "Validating route params schema");
    try {
      const result = await v.validate(coercingParamsSchema(validation.params), request.params);

      if (!result.isValid) {
        validationPhaseLog("params", "Route params schema validation failed");
        return sendValidationFailure(validation, result, request, response);
      }

      if (result.data) {
        for (const [key, value] of Object.entries(result.data)) {
          request.setParam(key, value);
        }

        validatedData = { ...validatedData, ...result.data };
      }

      validationPhaseLog("params", "Route params schema validation passed");
    } catch (error) {
      log.warn("app.validation", "error", error);
      throw error;
    }
  }

  if (validatedData) {
    request.setValidatedData(validatedData);
  }

  if (validation.validate) {
    const result = await validation.validate({ request, response });

    // if there is a result, it means it failed
    if (result) {
      validationPhaseLog("failed", "Validation failed");

      // a returned Response already carries its own status; anything else is
      // sent with the configured failure status (400 by default)
      if (result instanceof Response) return result;

      return response.send(result, config.get("validation.responseStatus", 400));
    }

    validationPhaseLog("passed", "Validation passed");
  }
}
