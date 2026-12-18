import { type Lazy } from "@mongez/reinforcements";
import { type HttpStatusCode } from "../http";
import { type NullableResource } from "./nullable-resource";
import { type ResourceConstructor, type ResourceContract } from "./resource";
import { type ResourceFieldBuilder } from "./resource-field-builder";

export type ResourceOutputValueCastType =
  | "string"
  | "number"
  | "date"
  | "localized"
  | "boolean"
  | "url"
  | "float"
  | "int"
  | "object"
  | "array"
  | "uploadsUrl"
  /**
   * Storage url means the value will be generated using current storage.url method
   */
  | "storageUrl";

/**
 * Self-referencing type — resolves the field using the same resource class.
 * - `"self"` for a single nested self-reference
 * - `"self[]"` for an array of self-references
 */
export type ResourceSelfReference = "self" | "self[]";

/**
 * Cast type with modifier suffixes for use in resource schemas.
 * - `[]` suffix declares the field as an array (e.g. "string[]")
 * - `?` suffix declares the field as nullable — always present in output, value or null (e.g. "number?")
 * - Combined: `[]` must come before `?` (e.g. "string[]?")
 */
export type ResourceCastType =
  | ResourceOutputValueCastType
  | `${ResourceOutputValueCastType}[]`
  | `${ResourceOutputValueCastType}?`
  | `${ResourceOutputValueCastType}[]?`;

export type ResourceArraySchema = {
  __type: "arrayOf";
  schema: Record<string, ResourceFieldConfig>;
};

export type ResourceFieldConfig =
  | ResourceCastType
  | ResourceConstructor
  | ResourceSelfReference
  | Lazy<ResourceConstructor>
  | NullableResource
  | [ResourceConstructor]
  | [string, ResourceCastType]
  | ResourceFieldBuilder
  | ResourceArraySchema
  | ((value: any, resource: ResourceContract) => any); // Resolver function for computed/static values

export type ResourceSchema = Record<string, ResourceFieldConfig>;

export type ResourceFieldBuilderDateOutputOptions =
  | {
      /**
       * If set to true, then it will be returned as a formatted date
       */
      format?: boolean;
      /**
       * Return unix timestamp (Milliseconds)
       */
      timestamp?: boolean;
      /**
       * Return human readable date
       */
      humanTime?: boolean;
      /**
       * Return timezone
       */
      timezone?: boolean;
      /**
       * Return timezone offset
       */
      offset?: boolean;
      /**
       * Return date in current locale
       */
      locale?: boolean;
      /**
       * Return date in iso format
       */
      iso?: boolean;
    }
  | "format"
  | "timestamp"
  | "humanTime"
  | "locale"
  | "iso";

/**
 * Allowed value types in a response schema body.
 * - Cast type string for primitive fields, with the same suffixes as resource schemas
 *   (e.g. "string", "number?", "string[]", "date[]?")
 * - ResourceConstructor for a single nested resource object
 * - [ResourceConstructor] (tuple) for an array of a nested resource
 * - [{ ...shape }] (tuple) for an array of plain objects, e.g. `[{ id: "number", name: "string" }]`;
 *   the same one-element tuple also wraps a cast (`["string"]`) or any other body value.
 *   An untyped array of objects is the cast `"object[]"`.
 * - nullable(ResourceConstructor) for a nested resource that is `null` when the value is missing
 * - A nested plain object of any of the above
 */
export type ResponseBodyValue =
  | ResourceCastType
  | ResourceConstructor
  | [ResourceConstructor]
  | [ResponseBodyValue]
  | NullableResource<ResourceConstructor<any>>
  | { [key: string]: ResponseBodyValue };

/**
 * Response schema for a controller — used for documentation / OpenAPI generation.
 * Keyed by any standard HTTP status code (`HttpStatusCode`, so `410`, `502` and `504` work as
 * well as the `ResponseStatus` members), each entry declares the expected response body shape.
 */
export type ResponseSchema = {
  [statusCode in HttpStatusCode]?: {
    body: { [key: string]: ResponseBodyValue };
  };
};

/**
 * Collapse `any` to `unknown` so an untyped resolver never leaks `any` into a resource output.
 */
type AnyToUnknown<T> = 0 extends 1 & T ? unknown : T;

/**
 * Output type of a single (suffix-free) cast.
 *
 * `date` is the DEFAULT date output of `ResourceFieldBuilder` (iso, format, timestamp and
 * humanTime are on; timezone, locale and offset are off). A date field customised through a
 * builder (`dateOptions()`) is a builder field and resolves to `unknown`.
 */
export type BaseCastOutput<C extends string> = C extends
  | "string"
  | "localized"
  | "url"
  | "uploadsUrl"
  | "storageUrl"
  ? string
  : C extends "number" | "float" | "int"
    ? number
    : C extends "boolean"
      ? boolean
      : C extends "object"
        ? Record<string, unknown>
        : C extends "array"
          ? unknown[]
          : C extends "date"
            ? { iso: string; format: string; timestamp: number; humanTime: string }
            : unknown;

/**
 * Output type of a cast string, including its `[]`, `?` and `[]?` suffixes.
 * `?` means "always present, value or null" (not an optional key).
 *
 * @example
 * CastOutput<"number">    // number
 * CastOutput<"string?">   // string | null
 * CastOutput<"string[]">  // string[]
 * CastOutput<"url[]?">    // string[] | null
 */
export type CastOutput<C extends string> = C extends `${infer B}[]?`
  ? BaseCastOutput<B>[] | null
  : C extends `${infer B}[]`
    ? BaseCastOutput<B>[]
    : C extends `${infer B}?`
      ? BaseCastOutput<B> | null
      : BaseCastOutput<C>;

/**
 * Output type of one schema field.
 *
 * `Root` is the schema of the resource being defined, used to resolve `"self"` and `"self[]"`.
 * Anything that cannot be inferred statically (builders) is `unknown`, never `any`.
 */
export type FieldOutput<F, Root extends ResourceSchema = ResourceSchema> = F extends "self"
  ? ResourceOutputOf<Root, Root>
  : F extends "self[]"
    ? ResourceOutputOf<Root, Root>[]
    : F extends string
      ? CastOutput<F>
      : F extends NullableResource<infer R>
        ? FieldOutput<R, Root> | null
        : F extends readonly [new (...args: any[]) => { toJSON(): infer O }]
          ? AnyToUnknown<O>[]
          : F extends readonly [string, infer C extends string]
            ? CastOutput<C>
            : F extends ResourceFieldBuilder
              ? unknown
              : F extends Lazy<infer R>
                ? FieldOutput<R, Root>
                : F extends {
                      readonly __type: "arrayOf";
                      readonly schema: infer Item extends ResourceSchema;
                    }
                  ? ResourceOutputOf<Item, Root>[]
                  : F extends new (...args: any[]) => { toJSON(): infer O }
                    ? AnyToUnknown<O>
                    : F extends (...args: any[]) => infer R
                      ? AnyToUnknown<R>
                      : unknown;

/**
 * JSON output type inferred from a resource schema.
 *
 * @example
 * type UserJson = ResourceOutputOf<{ id: "number"; name: "string?" }>;
 * // { id: number; name: string | null }
 */
export type ResourceOutputOf<S extends ResourceSchema, Root extends ResourceSchema = S> = {
  -readonly [K in keyof S]: FieldOutput<S[K], Root>;
};

/**
 * JSON output type of a resource class or of a resource instance.
 *
 * @example
 * type UserJson = ResourceOutput<typeof UserResource>;
 * type SameJson = ResourceOutput<InstanceType<typeof UserResource>>;
 */
export type ResourceOutput<R> = R extends new (...args: any[]) => { toJSON(): infer O }
  ? O
  : R extends { toJSON(): infer O }
    ? O
    : never;

/**
 * Output type of one response schema body value, with the same rules as a resource schema:
 * a cast string resolves through `CastOutput`, a resource through `ResourceOutput`,
 * `[Resource]` to an array of it, `nullable(Resource)` to its output or `null`, and a nested
 * object recurses.
 *
 * @example
 * type Out = ResponseBodyOutput<{ user: typeof UserResource; token: "string"; tags: "string[]?" }>;
 */
export type ResponseBodyOutput<B> = B extends string
  ? CastOutput<B>
  : B extends readonly [infer R]
    ? ResponseBodyOutput<R>[]
    : B extends new (...args: any[]) => unknown
      ? ResourceOutput<B>
      : B extends NullableResource<infer R>
        ? ResourceOutput<R> | null
        : B extends object
          ? { -readonly [K in keyof B]: ResponseBodyOutput<B[K]> }
          : never;

/**
 * Output type of a whole response schema: the body output per declared status code.
 *
 * @example
 * type LoginResponses = ResponseSchemaOutput<typeof loginSchema>;
 * // { 200: { user: UserJson; token: string }; 400: { error: string } }
 */
export type ResponseSchemaOutput<S extends ResponseSchema> = {
  -readonly [K in keyof S]-?: S[K] extends { body: infer B } ? ResponseBodyOutput<B> : never;
};
