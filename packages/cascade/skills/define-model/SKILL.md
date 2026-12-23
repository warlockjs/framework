---
name: define-model
description: 'Define a Cascade model — `@RegisterModel()`, class extends `Model<TSchema>`, `static table`, `static schema`, three update idioms (`.set` / `.merge` / `.save`), `.unset`, `.destroy`, `static toJsonColumns` / `resource` / `static hidden` for output shaping. Covers write safety: `static hidden` fields are ALWAYS stripped from `toJSON()` regardless of `resource`/`toJsonColumns`, cascade warns once per model on an unhidden credential-shaped field, and `merge()` on a persisted model drops identity columns so request data can never retarget an `update()`/`destroy()` at another row. Triggers: `Model`, `RegisterModel`, `static schema`, `.set`, `.merge`, `.save`, `.unset`, `.destroy`, `toJsonColumns`, `resource`, `hidden`, `trustedPrimaryKey`; "how do I define a model", "shape the JSON output", "remove a field", "hide password from response", "prevent id in request body overwriting another row"; typical import `import { Model, RegisterModel } from "@warlock.js/cascade"`. Skip: querying — the `query-data` topic; relations — the `define-relations` topic; competing libs `mongoose`, `prisma`, `typeorm` `@Entity`.'
---

# Define a model

Four moves: schema → class → write → read. Every Cascade model uses the same shape.

## Step 1 — Define the schema

The schema is your single declaration of what a record looks like. Same `v.object` does triple duty later: validates incoming data, infers the TypeScript type, and is the shape your table writes against.

```ts title="src/app/users/models/user/user.model.ts"
import { v, type Infer } from "@warlock.js/seal";

export const userSchema = v.object({
  name: v.string(),
  email: v.string().email(),
  status: v.literal("active", "inactive").default("active"),
});

export type UserSchema = Infer<typeof userSchema>;
```

- Fields are **required by default** — chain `.optional()` on any field that may be missing.
- `Infer<typeof userSchema>` derives the TS type. No second declaration, no drift.
- The schema is standalone — reuse it for HTTP body validation, service-input validation, anywhere else.
- See the `seal-basics` topic of the `warlock-js-seal` skill for the validator vocabulary.

## Step 2 — Define the model class

Add the class to the same file, which then reads:

```ts
import { Model, RegisterModel } from "@warlock.js/cascade";
import { v, type Infer } from "@warlock.js/seal";

export const userSchema = v.object({
  name: v.string(),
  email: v.string().email(),
  status: v.literal("active", "inactive").default("active"),
});

export type UserSchema = Infer<typeof userSchema>;

@RegisterModel()
export class User extends Model<UserSchema> {
  public static table = "users";
  public static schema = userSchema;
}
```

- `@RegisterModel()` puts `User` in the global registry. That registry is what lets relations look each other up by name.
- `extends Model<UserSchema>` gives the class the entire CRUD/query API typed against your schema.
- `static table` matches the migration. Plural, lowercase, snake_case is the convention on both drivers.
- `static schema` attaches the validator. On every `save()`, the data goes through `userSchema` before it hits the database.

## Read state — `.id`, `.uuid`, and `.get(field)`

```ts
user.id; // direct property — ID is so common cascade exposes it directly
user.uuid; // the same id, narrowed to `string` (see below)
user.get("status"); // canonical reader for every other column
user.get<number>("age"); // TypeScript generic for typed reads
```

Use the direct `.id` property; use `.get("field")` for everything else. Add a typed getter on the model class when the same field is read in many places — turns N typed-cast call sites into one named accessor.

**Null contract.** A column never set reads back as `null` on PostgreSQL (the key exists, value SQL `NULL`) and is absent (`undefined`) on MongoDB; Cascade returns what the database stored. Never test "was this set" with `=== undefined`: on PostgreSQL it passes for an unset column. Use `model.isFilled("field")` (false for `null` and missing; `""`, `0`, `false` count as filled) or `model.get("field") == null`. `model.has("field")` is true for a `null` column. The default in `get(field, fallback)` applies only to a missing key, not to `null`; use `get(field) ?? fallback`. A schema `.optional()` types the key as `T | undefined`, though a PostgreSQL row holds `null`.

### One id type for the whole app

When every id in the app has one type, declare it once. `model.id`, `generateNextId()` and the ids taken by `find`, `update` and `restore` then use it (`ModelId` is exported for your own signatures). Types only; with no declaration nothing changes.

```ts title="src/types/model-id.ts"
declare module "@warlock.js/cascade" {
  interface ModelIdRegistry {
    id: string; // or number
  }
}

export {};
```

The declaration is app-wide: it covers every model, so use it only when they all agree.

### `.id` vs `.uuid` — a TypeScript convenience, same value

Both getters return the model's primary id (`this.get("id")`); the only difference is the **static type**:

| Accessor     | Return type | Use when                                                                                                                          |
| ------------ | ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `model.id`   | `ModelId`   | You want the real id type. `ModelId` is `string \| number` until the app declares one (above).                                    |
| `model.uuid` | `string`    | You want to pass the id to code typed for a single `string` id, without leaking the engine's `string \| number` union everywhere. |

`uuid` does **not** validate or coerce the value to a UUID — the name is historical. It simply returns the same id, typed as `string`, so a helper typed for a string id accepts it on either engine:

```ts
function shareLink(modelId: string) {
  /* ... */
}

shareLink(user.uuid); // ✓ typechecks on both Postgres and MongoDB
shareLink(user.id); // ✗ TS error on SQL: `number` is not assignable to `string`
```

## Write — three update idioms

Cascade gives you three ways to update an instance. Knowing when each fits saves you from reaching for the wrong one.

### `.set(field, value).save()` — one field change

```ts
await user.set("status", "inactive").save();
```

Direct, reads top to bottom. `.set()` stages; `.save()` persists and fires events.

### `.merge(data).save()` — bulk update from an object

```ts
await user.merge({ name: "Augusta Ada King", status: "active" }).save();
```

The everyday case. Service takes `Partial<UserSchema>` from a request body, merges it into the instance, saves. Existing fields not in the object are untouched.

**Safe against id-retargeting by design.** `model.merge(req.body); await model.save();` is the canonical update-my-profile shape — and `req.body` is attacker-controlled. On an already-persisted model, `merge()` drops identity columns (`id`, `_id`, the configured primary key) instead of applying them, so a body carrying `{ id: "<victim-id>", role: "admin" }` cannot redirect the write onto someone else's row: `update()`/`replace()`/`destroy()` build their filter from `model.trustedPrimaryKey` — the id captured when the instance became persisted (hydration, or right after an insert), never the current in-memory value. Identity columns are also excluded from the `$set`/`$unset` payload, so an explicit `.set("id", …)` on a loaded record doesn't rewrite the key of the row it's pinned to either. This only applies to an _existing_ record — `User.create({ id, ... })` with an explicit id is unchanged, since there's no row to retarget yet. If you deliberately need to change a primary key, do it through the atomic/raw APIs (see the `perform-atomic-ops` topic), not `merge()`.

**Guarded columns.** `static guarded = ["role", "isAdmin"]` makes `merge()`, the object form of `set()`, `create()`, `createMany()`, `save({ merge })` and the data of `findOrCreate()` / `upsert()` skip those columns (and dot paths inside them); write them on purpose with `forceMerge(values)` / `Model.forceCreate(data)`. Single-column `set("role", v)` and `new User({...})` are not guarded. Outside production a skipped column logs a one-time warning, and merging an object marked with `markRawInput()` (`isRawInput(value)` tells) logs a reminder to use `request.validated()`.

**Unknown and nested fields follow `static strictMode`.** On insert and update alike, a field the schema doesn't declare is dropped (`"strip"`, default), rejected (`"fail"`), or written (`"allow"`); this covers nested objects too (`merge({ permissions: { all: true } })` writes nothing under `"strip"`). A nested change is validated through its top-level field and only the changed leaves are written. A path segment `__proto__` / `constructor` / `prototype` in `set()` / `unset()`, or a `__proto__` key inside a `set()` / `merge()` value, throws before anything is written.

### `.save()` after manual mutation — when changes are spread

```ts
user.set("status", "inactive");

if (someCondition) {
  user.set("online_state", "offline");
}

await user.save();
```

Quick reference:

| Situation              | Pattern                   |
| ---------------------- | ------------------------- |
| 1–2 specific fields    | `user.set(k, v).save()`   |
| Bulk from an object    | `user.merge(data).save()` |
| Replace object columns | `user.set(data).save()`   |
| After spread mutations | `user.save()`             |

**Unique violations.** When two writes race past a `unique` rule and the database's unique index rejects one, `save()`/`create()` throw `DatabaseWriterValidationError` (never the raw driver error) with `errors: [{ type: "unique", input: "tenantId, receiptFileId", … }]`, `columns` (every column of the index, unquoted), `constraint` (index name when the driver reports it) and `cause` (the driver error).

**Lost races.** `isUniqueViolation(error)` is `true` for a duplicate refused by a unique index or primary key (PostgreSQL `23505`, MongoDB `11000`), on the error `save()`/`create()` throw, on a raw driver error (`insertMany`, `createMany`), and through any `cause` chain. Never match message text.

```ts
import { isUniqueViolation, type ChildModel, type Model } from "@warlock.js/cascade";

export async function subscribe(Subscriber: ChildModel<Model>, email: string) {
  try {
    return await Subscriber.create({ email });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;

    return await Subscriber.first({ email }); // another request created it first
  }
}
```

On PostgreSQL a failed statement aborts its transaction, so read the existing row outside the transaction that tried the insert.

**Write-heavy MongoDB model?** `public static idReservationBlockSize = 100;` reserves 100 generated ids per counter round-trip instead of one per insert (default `1`). Ids stay unique but are not strictly increasing across processes, and unused ids in a block are lost on restart.

## Remove a field — `.unset(field)`

```ts
await user.unset("image").save();
```

`.unset()` marks the field for removal — Postgres sets it to `NULL`, MongoDB drops the field entirely. Different from `.set("image", null)` which stores an explicit null (and may fail validation if the field isn't `.optional()`).

## Delete — `.destroy()`

```ts
await user.destroy();
```

Runs the model's lifecycle (events, configured delete strategy), then removes the record. See the `configure-delete-strategy` topic for soft / hard / trash semantics.

## Public output shaping

`JSON.stringify(user)` calls `model.toJSON()` under the hood. With no configuration, it returns the entire row. **Always configure shaping when the model is returned from an HTTP handler.**

### Fast escape — `static toJsonColumns`

```ts
@RegisterModel()
export class User extends Model<UserSchema> {
  public static table = "users";
  public static schema = userSchema;
  public static toJsonColumns = ["id", "name", "email"];
}
```

Anything outside the allow-list is dropped from serialization. Use when the public shape is a strict subset of the columns.

### Richer path — `static resource`

```ts
class UserResource {
  public constructor(private data: Record<string, unknown>) {}

  public toJSON() {
    return {
      id: this.data.id,
      displayName: this.data.name,
      contactEmail: this.data.email,
      avatar: this.data.image ?? null,
    };
  }
}

@RegisterModel()
export class User extends Model<UserSchema> {
  public static table = "users";
  public static schema = userSchema;
  public static resource = UserResource;
}
```

Plain TypeScript class. No framework dependencies. `static resourceColumns` narrows which columns reach the resource; pair the two for strongly-typed public output.

### Fields that must never serialize — `static hidden`

```ts
@RegisterModel()
export class User extends Model<UserSchema> {
  public static table = "users";
  public static schema = userSchema;
  public static hidden = ["password", "resetToken"];
}
```

`static hidden: string[]` names top-level fields `toJSON()` (and therefore `JSON.stringify(user)` / `res.json(user)`) can **never** emit — stripped whether the model falls back to the raw-document default, uses `toJsonColumns`, or goes through `resource` (hidden wins over all three). Defaults to `[]`, so declaring it is opt-in and nothing changes on an existing model until you add fields — but because that default fails open, cascade logs a one-time `console.warn` per model whose schema declares a credential-shaped column (`password`, `passwordHash`, `secret`, `token`, `apiKey`/`api_key`, case-insensitive) that isn't covered by `hidden`, `resource`, or `toJsonColumns`. Treat that warning as "add this field to `hidden`," not noise to suppress. Prefer `hidden` over remembering to exclude the field from every `toJsonColumns` list by hand — it's enforced regardless of which shaping strategy a given model (or a future refactor) picks.

## Typed reads, snapshots and server-set fields

Type the model with `ModelData<typeof schema>` (the schema's output type) and `get()` / `set()` are checked against it: `get("publishedAt")` is `Date | null`, `get("views")` is `number` when the column has a `.default()`, `get("tilte")` and `set("views", "10")` are type errors. Cascade's system columns need no declaration: `get("id")` is `number`, `get("_id")` is `unknown`, `created_at` / `updated_at` are `Date`, `deleted_at` is `Date | null` (camelCase spellings too); a column the schema declares wins, so a renamed timestamp or a string `id` goes in the schema. A wrong `set()` value reports on the value; to set a column named at runtime, type the key `K extends ModelKey<Schema>` and call `set(key, value)` (a plain `string` key is rejected; `merge({ [key]: value })` is unchecked). A model without a schema type stays loose. Dot paths (`"profile.city"`) are accepted for any column and return `any`; pass a type argument for a precise type.

```ts
export type PostSchema = ModelData<typeof postSchema>;
post.toDataSnapshot(); // ModelDataSnapshot<PostSchema>: typed, read-only, `hidden` columns removed
```

`post.title` is `undefined`: read columns with `get()`. `warlock check` flags it as `WL9021` (`--fix` rewrites it) and, outside production, Cascade warns once per model and column.

Mark a column the server alone sets with `.internal()` (`authorId: v.int().required().internal()`). `Model.create()` and `get()` / `set()` treat it as any column; `Post.requestSchema()` returns the schema without internal fields, and `.pick()`, `.without()` and `.partial()` on it keep their types. The controller passes the value itself: `Post.create({ ...request.validated(), authorId: request.locals.user.id })`.

## Things NOT to do

- Don't `new User()` to create a record — `User.create({...})` validates, persists, fires events.
- Don't `.set("relation_name", instance)` for a relation slot. Use `setRelation("name", instance)`.
- Don't return the raw model from an HTTP route without shaping output. Add `toJsonColumns` or `resource`.
- Don't rely on `toJsonColumns`/`resource` alone to keep a password or token out of responses — declare it in `static hidden` too; that's the one path enforced no matter which shaping strategy is used, and the only one that survives someone adding a second `resource` later.
- Don't read a column as a property (`post.title`); use `post.get("title")`.
- Don't redeclare server-set fields on a request schema; mark them `.internal()` on the model schema and use `Model.requestSchema()`.
- Don't `await user.save()` and forget the `await` — your changes live only on the instance and never reach the DB.
- Don't `.merge()` an object column when the value is the complete new one: nested plain objects are deep-merged, so omitted keys stay stored. Use `.set({ column })` or `.set("column", value)` (`warlock check` warns with `WL9025`).
- Don't `merge(request.all())` on a model with privileged columns (`role`, `isAdmin`) unless they are listed in `static guarded`; merge `request.validated()`.
- Don't expect schema defaults to apply on `.merge()` — defaults fire on `.create()` only.

## See also

- The `query-data` topic — finding and filtering records
- The `define-relations` topic — relations and eager loading
- The `track-changes` topic — dirty tracking
- The `subscribe-to-model-events` topic — lifecycle hooks

## Resource derivations from hidden columns

A model resource receives data before `hidden` filtering. `resourceColumns`, when
configured, still limits that input. This allows a resource to derive a public
flag from a hidden column:

```ts
class AccountResource {
  constructor(private readonly data: Record<string, unknown>) {}
  toJSON() {
    return { ...this.data, has_secret: Boolean(this.data.secret) };
  }
}
```

With `static hidden = ["secret"]` and `static resource = AccountResource`,
`model.toJSON()` returns `has_secret` but removes the top-level `secret` even
when the resource returns it. The model's stored data is unchanged. The same
boundary applies when models are serialized in page payloads. Resources are
trusted shaping code: never copy a secret into another key or a nested object.
Directly constructing a resource bypasses the model's final filter; return an
explicit public projection in that case.
