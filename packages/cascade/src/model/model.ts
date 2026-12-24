import { type GenericObject } from "@mongez/reinforcements";
import type { InternalKeys, ObjectValidator, Schema } from "@warlock.js/seal";
import type {
  DriverContract,
  PaginationOptions,
  PaginationResult,
  RawQueryResult,
  AtomicUpdate,
  AtomicUpdateOptions,
  FindOneAndUpdateOptions,
  RemoverResult,
  WriterOptions,
} from "../contracts";
import {
  type QueryBuilderContract,
  type RawExpression,
  type WhereCallback,
  type WhereObject,
  type WhereOperator,
} from "../contracts";
import type { DataSource } from "../data-source/data-source";
import { DatabaseDirtyTracker } from "../database-dirty-tracker";
import type { ModelEventListener, ModelEventName } from "../events/model-events";
import { ModelEvents } from "../events/model-events";
import type { PivotOperations } from "../relations/pivot-operations";
import type { ModelSnapshot } from "../relations/relation-hydrator";
import { inferBelongsToForeignKey } from "../relations/key-conventions";
import { attachLoadedRelation } from "../relations/relation-loader";
import type {
  LoadedRelationResult,
  PivotData,
  PivotIds,
  RelationDefinition,
} from "../relations/types";
import { modelSync } from "../sync/model-sync";
import type { ModelSyncOperationContract } from "../sync/types";
import type { DeleteStrategy, StrictMode } from "../types";
import {
  decrementField,
  getBooleanField,
  getFieldValue,
  getNumberField,
  getOnlyFields,
  getStringField,
  hasField,
  incrementField,
  isFieldFilled,
  forceMergeFields,
  mergeFields,
  setFieldValue,
  setFields,
  unsetFields,
} from "./methods/accessor-methods";
import {
  deleteAllRecords,
  deleteOneRecord,
  deleteRecords,
  destroyModel,
} from "./methods/delete-methods";
import {
  checkHasChanges,
  checkIsDirty,
  getDirtyColumns,
  getDirtyColumnsWithValues,
  getRemovedColumns,
} from "./methods/dirty-methods";
import {
  cloneModel,
  deepFreezeObject,
  hydrateModel,
  takeHydrationDriver,
  modelFromSnapshot,
  modelToSnapshot,
  replaceModelData,
  serializeModel,
} from "./methods/hydration-methods";
import {
  emitModelEvent,
  offModelEvent,
  onceModelEvent,
  onModelEvent,
} from "./methods/instance-event-methods";
import {
  applyDefaultsToModel,
  generateModelNextId,
  performAtomicDecrement,
  performAtomicIncrement,
  performAtomicUpdate,
} from "./methods/meta-methods";
import { attachPivotRelation, detachPivotRelation, pivotRelation } from "./methods/pivot-methods";
import {
  buildNewQueryBuilder,
  buildQuery,
  countRecords,
  decreaseField,
  findAll,
  findAndReplaceRecord,
  findAndUpdateRecords,
  findFirst,
  findLast,
  findLatest,
  findOneAndDeleteRecord,
  findOneAndUpdateRecord,
  increaseField,
  paginateRecords,
  performAtomic,
  resolveDataSource,
  updateById,
} from "./methods/query-methods";
import { restoreAllRecords, restoreRecord } from "./methods/restore-methods";
import {
  addGlobalModelScope,
  addLocalModelScope,
  removeGlobalModelScope,
  removeLocalModelScope,
} from "./methods/scope-methods";
export { isRawInput, markRawInput } from "./methods/guarded-columns";
import { findByIdBatched, loadRelationsBatched } from "./methods/batch-loads";
import { guardColumnPropertyReads } from "./methods/column-read-guard";
import { modelToDataSnapshot, modelToJSON } from "./methods/serialization-methods";
import {
  cleanupModelEvents,
  getGlobalEvents,
  getModelEvents,
  offStaticEvent,
  onceStaticEvent,
  onStaticEvent,
} from "./methods/static-event-methods";
import {
  type CreateManyOptions,
  createManyRecords,
  createRecord,
  findOrCreateRecord,
  saveModel,
  upsertRecord,
} from "./methods/write-methods";
import type {
  ChildModel,
  GlobalScopeDefinition,
  GlobalScopeOptions,
  LocalScopeCallback,
  ModelDataSnapshot,
  ModelKey,
  ModelPath,
  ModelSetValues,
  ModelSchema,
  ModelValue,
} from "./model.types";
import type { ModelId } from "./model-id";
import { getAllModelsFromRegistry, getModelFromRegistry } from "./register-model";
export type {
  ChildModel,
  GlobalScopeDefinition,
  GlobalScopeOptions,
  IsLooseModelSchema,
  LocalScopeCallback,
  ModelData,
  ModelColumns,
  ModelDataSnapshot,
  ModelKey,
  ModelPath,
  ModelSetValues,
  ModelSchema,
  ModelSystemColumns,
  ModelValue,
  ScopeTiming,
} from "./model.types";

/**
 * Base class that powers all Cascade models.
 *
 * Provides:
 * - Type-safe value accessors with dot-notation support (get, set, has, unset, merge)
 * - Automatic dirty tracking for efficient partial updates
 * - Lifecycle event hooks (saving, created, deleting, etc.)
 * - Integration with the data-source registry for multi-database support
 * - Support for both per-model and global event listeners
 *
 * @template TSchema - The shape of the model's underlying data
 *
 * @example
 * ```typescript
 * interface UserSchema {
 *   id: number;
 *   name: string;
 *   email: string;
 * }
 *
 * class User extends Model<UserSchema> {
 *   public static table = "users";
 * }
 *
 * const user = new User({ name: "Alice" });
 * user.set("email", "alice@example.com");
 * console.log(user.hasChanges()); // true
 * ```
 */
// `out` makes a typed model assignable to the loose `Model` (the constraint every helper
// and `ChildModel` uses). The checker cannot prove it through the conditional `get()`/`set()`
// types, but the schema is only read through them, so it holds.
// @ts-expect-error TS2636: variance cannot be verified through ModelValue
export abstract class Model<out TSchema extends ModelSchema = ModelSchema> {
  /**
   * The database table or collection name associated with this model.
   *
   * Must be defined by each concrete model subclass.
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static table = "users";
   * }
   * ```
   */
  public static table: string;

  /**
   * Resource for this model.
   * It is a class that holds a toJSON function
   * Called when the model is being converted to JSON (by calling toJSON or JSON.stringify(model))
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static resource = UserResource;
   * }
   * ```
   */
  public static resource?: any;

  /**
   * Resource columns
   * Define what columns should be sent to the resource (if any) when converting to JSON
   */
  public static resourceColumns?: string[];

  /**
   * JSON keys for this model.
   * This could be used if resource is not passed
   * It will select only these keys from the model
   * @example
   * ```typescript
   * class User extends Model {
   *   public static toJsonColumns = ["id", "name"];
   * }
   * ```
   */
  public static toJsonColumns?: string[];

  /**
   * Top-level fields that are ALWAYS stripped from `toJSON()` output —
   * regardless of `resource`, `resourceColumns` or `toJsonColumns`.
   *
   * `toJSON()` is invoked implicitly by `JSON.stringify(model)` (e.g.
   * `res.json(user)`), and with no `resource`/`toJsonColumns` configured it
   * returns the entire raw document. Declare credential/PII columns here so
   * they can never leak through serialization, whatever else is configured.
   *
   * @default []
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static hidden = ["password", "resetToken"];
   * }
   * ```
   */
  public static hidden: string[] = [];

  /**
   * Columns that mass assignment never writes: `merge()`, the object form of
   * `set()`, `create()`, `createMany()`, `save({ merge })` and the data of
   * `findOrCreate()` / `upsert()` skip them (a dot path inside a guarded
   * column counts too). Trusted code writes them with `forceMerge()` and
   * `forceCreate()`; `set("role", value)` for a single column and the
   * constructor are not mass assignment and stay unguarded.
   *
   * Outside production the first skipped write of a column logs a warning.
   *
   * @default []
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static guarded = ["role", "isAdmin"];
   * }
   *
   * user.merge(request.all()); // role / isAdmin are skipped
   * user.forceMerge({ role: "admin" }); // written on purpose
   * ```
   */
  public static guarded: string[] = [];

  /**
   * Collect `model.load(...)` calls and `Model.find(id)` calls made in the same
   * tick into one query per model class: `Promise.all(posts.map((post) =>
   * post.load("author")))` runs one author query, and ten `find()` calls run
   * one `whereIn` on the primary key.
   *
   * A lone call keeps its single query, and calls inside a transaction are
   * never collected. Set it to `false` on a model to run every call as its own
   * query.
   *
   * @default true
   */
  public static batchLoads = true;

  /**
   * Data source reference for this model.
   *
   * Can be:
   * - A string name registered in the data-source registry
   * - A DataSource instance
   * - Undefined (falls back to the default data source)
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static dataSource = "primary";
   * }
   * ```
   */
  public static dataSource?: string | DataSource;

  /**
   * Query builder class
   */
  public static builder?: new (...args: any[]) => QueryBuilderContract<Model>;

  /**
   * Primary key field name used to identify records.
   *
   * @default "id"
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static primaryKey = "_id"; // MongoDB
   * }
   *
   * class Product extends Model {
   *   public static primaryKey = "id"; // SQL
   * }
   * ```
   */
  public static primaryKey: string = "id";

  /**
   * Embeded fields when document is Being embeded
   */
  public static embed?: string[];

  /**
   * Validation and casting schema using @warlock.js/seal.
   *
   * Defines validation rules and data transformations for the model.
   * Used automatically during save operations.
   *
   * @example
   * ```typescript
   * import { v } from "@warlock.js/seal";
   *
   * class User extends Model {
   *   public static schema = v.object({
   *     name: v.string().required().trim(),
   *     age: v.number().min(0).max(120),
   *     email: v.string().email().required().toLowerCase(),
   *     createdAt: v.date().default(() => new Date()),
   *   });
   * }
   * ```
   */
  public static schema?: ObjectValidator<any>;

  /**
   * Strict mode behavior for unknown fields.
   *
   * - `"strip"`: Remove unknown fields silently (default, recommended for APIs)
   * - `"fail"`: Throw validation error on unknown fields (strict validation)
   * - `"allow"`: Allow unknown fields to pass through (permissive)
   *
   * @default "strip"
   *
   * @example
   * ```typescript
   * import { Model, type StrictMode } from "@warlock.js/cascade";
   *
   * class User extends Model {
   *   public static strictMode: StrictMode = "fail"; // Throw on unknown fields
   * }
   *
   * const user = new User({ name: "Alice", unknownField: "value" });
   * await user.save(); // DatabaseWriterValidationError: unknown field
   * ```
   */
  public static strictMode: StrictMode = "strip";

  /**
   * Auto-generate incremental `id` field on insert (NoSQL only).
   *
   * When enabled, the ID generator creates a sequential integer ID
   * separate from the database's native ID (_id for MongoDB).
   *
   * **Note:** SQL databases use native AUTO_INCREMENT and don't need this.
   *
   * @default true
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static autoGenerateId = true;
   * }
   *
   * const user = new User({ name: "Alice" });
   * await user.save();
   * console.log(user.get("_id")); // ObjectId("...") - MongoDB
   * console.log(user.get("id")); // 1 - Generated
   * ```
   */
  public static autoGenerateId = true;

  /**
   * Initial ID value for the first record.
   *
   * If not set, defaults to 1 or uses `randomInitialId`.
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static initialId = 1000; // Start from 1000
   * }
   * ```
   */
  public static initialId?: number;

  /**
   * Randomly generate the initial ID.
   *
   * Can be:
   * - `true`: Generate random ID between 10000-499999
   * - Function: Custom random ID generator
   * - `false`: Use `initialId` or default to 1
   *
   * @default false
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static randomInitialId = true; // Random 10000-499999
   * }
   *
   * class Product extends Model {
   *   public static randomInitialId = () => Math.floor(Math.random() * 1000000);
   * }
   * ```
   */
  public static randomInitialId?: boolean | (() => number);

  /**
   * Amount to increment ID by for each new record.
   *
   * If not set, defaults to 1 or uses `randomIncrement`.
   *
   * @default 1
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static incrementIdBy = 5; // Increment by 5
   * }
   * ```
   */
  public static incrementIdBy?: number;

  /**
   * Randomly generate the increment amount.
   *
   * Can be:
   * - `true`: Generate random increment between 1-10
   * - Function: Custom random increment generator
   * - `false`: Use `incrementIdBy` or default to 1
   *
   * @default false
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static randomIncrement = true; // Random 1-10
   * }
   *
   * class Product extends Model {
   *   public static randomIncrement = () => Math.floor(Math.random() * 100);
   * }
   * ```
   */
  public static randomIncrement?: boolean | (() => number);

  /**
   * How many sequential ids one counter round-trip reserves (MongoDB `id`).
   *
   * With the default `1`, every insert asks the id counter for the next id.
   * A larger value reserves a block of ids at once and hands them out from
   * memory, so N inserts cost N / blockSize counter round-trips. Ids stay
   * unique, but are no longer strictly increasing across processes, and ids
   * left in a block when the process stops are never used (gaps). Ignored with
   * `randomInitialId` / `randomIncrement`, and by drivers with native ids.
   *
   * @default 1
   *
   * @example
   * ```typescript
   * class PageView extends Model {
   *   public static idReservationBlockSize = 100;
   * }
   * ```
   */
  public static idReservationBlockSize?: number;

  /**
   * Created at column name.
   */
  public static createdAtColumn?: string | false;

  /**
   * Updated at column name.
   */
  public static updatedAtColumn?: string | false;

  /**
   * Delete strategy for this model.
   *
   * Controls how models are deleted:
   * - `"trash"` - Moves to trash collection, then deletes
   * - `"permanent"` - Direct deletion (hard delete)
   * - `"soft"` - Sets deletedAt timestamp (soft delete)
   *
   * Can be overridden by destroy() options.
   * Falls back to data source default if not set.
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static deleteStrategy: DeleteStrategy = "soft";
   * }
   * ```
   */
  public static deleteStrategy?: DeleteStrategy;

  /**
   * Column name for soft delete timestamp.
   *
   * Used when delete strategy is "soft".
   *
   * @default "deletedAt"
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static deletedAtColumn = "archivedAt";
   * }
   * ```
   */
  public static deletedAtColumn: string | false = "deletedAt";

  /**
   * Trash table/collection name override.
   *
   * If not set, defaults to `{table}Trash` or data source default.
   * Used when delete strategy is "trash".
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static trashTable = "userRecycleBin";
   * }
   * ```
   */
  public static trashTable?: string;

  /**
   * Global scopes that are automatically applied to all queries.
   * These scopes are inherited by child models.
   *
   * Registration via `addGlobalScope` is per-subclass: the registering class
   * gets its own map (seeded with the entries inherited so far), so a scope
   * added on one model never leaks onto sibling models.
   */
  public static globalScopes = new Map<string, GlobalScopeDefinition>();

  /**
   * Local scopes that can be manually applied to queries.
   * These are reusable query snippets that developers opt into.
   *
   * Registration via `addLocalScope` is per-subclass, like `globalScopes`.
   */
  public static localScopes = new Map<string, LocalScopeCallback>();

  /**
   * Relation definitions for this model.
   *
   * Define relationships to other models using helper functions:
   * - `hasMany()` - One-to-many (User has many Posts)
   * - `hasOne()` - One-to-one (User has one Profile)
   * - `belongsTo()` - Inverse of hasMany/hasOne (Post belongs to User)
   * - `belongsToMany()` - Many-to-many with pivot table (User has many Roles)
   *
   * @example
   * ```typescript
   * import { hasMany, belongsTo, belongsToMany, hasOne } from "@warlock.js/cascade";
   *
   * class User extends Model {
   *   public posts?: Post[];  // Optional: for TypeScript autocomplete
   *
   *   static relations = {
   *     posts: hasMany("Post"),
   *     profile: hasOne("Profile"),
   *     organization: belongsTo("Organization"),
   *     roles: belongsToMany("Role", { pivot: "user_roles" }),
   *   };
   * }
   *
   * // Usage:
   * const users = await User.query().with("posts").get();
   * console.log(users[0].posts); // Post[]
   * ```
   */
  public static relations: Readonly<Record<string, RelationDefinition>> = {};

  /** Backing field for {@link isNew}. */
  private newRecord = true;

  /** Backing field for {@link getLastSaveChanges}. */
  private lastSaveChanges: Record<string, { oldValue: unknown; newValue: unknown }> = {};

  /**
   * The primary key value captured at the moment this instance became a
   * persisted record — the ONLY value an UPDATE/REPLACE filter may be built
   * from. See {@link trustedPrimaryKey}.
   */
  private capturedPrimaryKey: unknown = undefined;

  /** Whether {@link capturedPrimaryKey} holds a captured value. */
  private primaryKeyCaptured = false;

  /**
   * Flag indicating whether this model instance represents a new (unsaved) record.
   *
   * - `true`: The model has not been persisted to the database yet
   * - `false`: The model represents an existing database record
   *
   * This flag is used by the writer to determine whether to perform an insert or update.
   *
   * Setting it to `false` (hydration from the database, or the writer marking a
   * freshly inserted row as persisted) is also the moment the instance captures
   * its trusted primary key — see {@link trustedPrimaryKey}.
   */
  public get isNew(): boolean {
    return this.newRecord;
  }

  public set isNew(value: boolean) {
    this.newRecord = value;

    if (value) {
      // Back to "unsaved": there is no persisted row to be pinned to anymore.
      this.capturedPrimaryKey = undefined;
      this.primaryKeyCaptured = false;
      return;
    }

    this.capturedPrimaryKey = getFieldValue(this, this.self().primaryKey);
    this.primaryKeyCaptured = true;
  }

  /**
   * The primary key value an UPDATE/REPLACE filter must be built from.
   *
   * For a persisted record this is the value the row was loaded with, captured
   * when `isNew` flipped to `false` — NOT the current value in `data`. Deriving
   * the filter from post-`merge()` state let a request body carrying
   * `{ id: "<victim-id>" }` redirect the write to a different document
   * (`model.merge(req.body); await model.save()`), so the two must never be the
   * same read. For a model that was never persisted it falls back to the
   * current value, which is what an insert would use anyway.
   */
  public get trustedPrimaryKey(): any {
    return this.primaryKeyCaptured
      ? this.capturedPrimaryKey
      : getFieldValue(this, this.self().primaryKey);
  }

  /**
   * The raw mutable data backing this model instance.
   *
   * All field accessors (get, set, merge, etc.) operate on this object.
   */
  public data: TSchema;

  /**
   * Dirty tracker that monitors changes to the model's data.
   *
   * Tracks:
   * - Which fields have been modified (dirty columns)
   * - Which fields have been removed
   * - Original vs. current values for each dirty field
   *
   * Used by the writer to generate efficient partial update payloads.
   */
  public readonly dirtyTracker: DatabaseDirtyTracker;

  /**
   * Model instance events.
   * Allows registering listeners for lifecycle events on this specific instance.
   */
  public events: ModelEvents<any> = new ModelEvents();

  /**
   * Map of loaded relations for this model instance.
   *
   * Populated automatically when using `with()` for eager loading,
   * or when calling `load()` for lazy loading.
   *
   * @example
   * ```typescript
   * const user = await User.query().with("posts").first();
   * console.log(user.loadedRelations.get("posts")); // Post[]
   *
   * // Also accessible as direct properties:
   * console.log(user.posts); // Post[]\n   * ```
   */
  public loadedRelations: Map<string, any> = new Map();

  /**
   * Column name for active status.
   */
  protected isActiveColumn = "isActive";

  /**
   * Constructs a new model instance with optional initial data.
   *
   * Initializes the dirty tracker with a snapshot of the provided data.
   *
   * @param initialData - Partial data to populate the model
   *
   * @example
   * ```typescript
   * const user = new User({ name: "Alice", email: "alice@example.com" });
   * ```
   */
  public constructor(initialData: Partial<TSchema> = {}) {
    guardColumnPropertyReads(this.self());

    this.data = initialData as TSchema;
    this.dirtyTracker = (
      takeHydrationDriver(this.constructor) ?? this.self().getDriver()
    ).getDirtyTracker(this.data);
  }

  /**
   * Lazily load one or more relations for this model instance.
   *
   * This method loads relations on-demand after the model has been fetched.
   * The loaded relations are attached directly to the model instance and
   * also stored in `loadedRelations` map.
   *
   * @param relations - Relation name(s) to load
   * @returns This model instance for chaining
   *
   * @example
   * ```typescript
   * const user = await User.first();
   *
   * // Load single relation
   * await user.load("posts");
   * console.log(user.posts); // Post[]
   *
   * // Load multiple relations
   * await user.load("posts", "organization");
   *
   * // Chain with other operations
   * const posts = await user.load("posts").then(() => user.posts);
   * ```
   */
  public async load(...relations: string[]): Promise<this> {
    await loadRelationsBatched(this, relations);
    return this;
  }

  /**
   * Check if a relation has been loaded.
   *
   * @param relationName - Name of the relation to check
   * @returns True if the relation has been loaded
   *
   * @example
   * ```typescript
   * const user = await User.first();
   *
   * console.log(user.isLoaded("posts")); // false
   * await user.load("posts");
   * console.log(user.isLoaded("posts")); // true
   * ```
   */

  public isLoaded(relationName: string): boolean {
    return this.loadedRelations.has(relationName);
  }

  /**
   * Set relation manually.
   *
   * For a `belongsTo` relation this also writes the foreign-key column on
   * this model (the declared `foreignKey`, else the inferred `<relation>_id`)
   * from the related model's owner key, so `post.setRelation("author", user)`
   * followed by `save()` persists `author_id`. Passing `null` clears the FK.
   * The FK is left untouched when the related model carries no owner key yet.
   *
   * For `hasOne`, `hasMany`, `belongsToMany` and undeclared relations only the
   * in-memory relation is set; no foreign key is written (the key lives on the
   * other side or in a pivot table).
   *
   * @param relationName
   * @param relationData
   */
  public setRelation(relationName: string, relationData: LoadedRelationResult): void {
    const definition = (
      this.self() as unknown as {
        relations?: Record<string, RelationDefinition>;
      }
    ).relations?.[relationName];

    if (definition?.type === "belongsTo" && !Array.isArray(relationData)) {
      const foreignKey =
        definition.foreignKey ??
        inferBelongsToForeignKey(relationName, this.relationDefaultsOrUndefined());

      if (relationData === null) {
        setFieldValue(this, foreignKey, null);
      } else if (relationData) {
        const related = relationData as Model;
        const ownerKey = definition.localKey ?? related.self().primaryKey ?? "id";
        const ownerValue = related.get(ownerKey);

        if (ownerValue !== undefined && ownerValue !== null) {
          setFieldValue(this, foreignKey, ownerValue);
        }
      }
    }

    attachLoadedRelation(this, relationName, relationData);
  }

  /**
   * Relation conventions of this model's data source, or undefined when none
   * are configured or no data source resolves.
   */
  private relationDefaultsOrUndefined() {
    try {
      return this.self().getDataSource()?.relationDefaults;
    } catch {
      return undefined;
    }
  }

  /**
   * Get a loaded relation by name.
   *
   * Returns undefined if the relation has not been loaded.
   *
   * @param relationName - Name of the relation to get
   * @returns The loaded relation data, or undefined
   *
   * @example
   * ```typescript
   * const user = await User.query().with("posts").first();
   *
   * const posts = user.getRelation<Post[]>("posts");
   * console.log(posts?.length);
   * ```
   */
  public getRelation<TRelation = any>(relationName: string): TRelation | undefined {
    return this.loadedRelations.get(relationName) as TRelation | undefined;
  }

  /**
   * Get a model class by its name from the global registry.
   *
   * Models must be decorated with @RegisterModel() to be available in the registry.
   *
   * @param name - The model class name
   * @returns The model class or undefined if not found
   *
   * @example
   * ```typescript
   * const UserModel = Model.getModel("User");
   * if (UserModel) {
   *   const user = await UserModel.find(1);
   * }
   * ```
   */
  public static getModel(name: string) {
    return getModelFromRegistry(name);
  }

  /**
   * Get all registered models from the global registry.
   *
   * Only models decorated with @RegisterModel() will appear here.
   *
   * @returns A Map of all registered model classes by name
   *
   * @example
   * ```typescript
   * const allModels = Model.getAllModels();
   * for (const [name, ModelClass] of allModels) {
   *   console.log(`Found model: ${name} with table: ${ModelClass.table}`);
   * }
   * ```
   */
  public static getAllModels() {
    return getAllModelsFromRegistry();
  }

  // ============================================================================
  // STATIC SYNC METHODS
  // ============================================================================

  /**
   * Create a sync operation for a single embedded document.
   *
   * When this model is updated, the target model's field
   * will be updated with the embedded data.
   *
   * @param TargetModel - Target model class that receives data
   * @param targetField - Field path in target model
   * @returns Sync operation for chaining configuration
   *
   * @example
   * ```typescript
   * // When Category updates, update Product.category
   * Category.sync(Product, "category");
   * ```
   */
  public static sync<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    TargetModel: ChildModel<Model>,
    targetField: string,
  ): ModelSyncOperationContract {
    return modelSync.sync(this, TargetModel, targetField);
  }

  /**
   * Create a sync operation for an array of embedded documents.
   *
   * When this model is updated, the corresponding element
   * in the target model's array field will be updated.
   *
   * @param TargetModel - Target model class that receives data
   * @param targetField - Array field path in target model
   * @returns Sync operation for chaining configuration
   *
   * @example
   * ```typescript
   * // When Tag updates, update Post.tags[i] where tags[i].id matches
   * Tag.syncMany(Post, "tags").identifyBy("id");
   * ```
   */
  public static syncMany<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    TargetModel: ChildModel<Model>,
    targetField: string,
  ): ModelSyncOperationContract {
    return modelSync.syncMany(this, TargetModel, targetField);
  }

  /**
   * Get model id.
   *
   * Typed `number | string` unless the app declares its id type in
   * {@link ModelIdRegistry}.
   */
  public get id(): ModelId {
    return getFieldValue(this, this.self().primaryKey);
  }

  /**
   * String-typed accessor for the model's primary id.
   *
   * An app whose ids are all of one type types `id` itself through
   * {@link ModelIdRegistry}; this getter is for code that needs a `string`
   * whatever the engine.
   *
   * By default `id` is `string | number` (MongoDB's ObjectId-as-string
   * vs SQL's auto-increment integer), which forces consumers to write
   * `string | number` everywhere they pass an id around. This getter narrows
   * the contract to `string` so callers can write functions that accept a
   * single id type without leaking the engine difference.
   *
   * The name `uuid` is historical — it does NOT validate or coerce the value
   * to a UUID. It simply returns the id, typed as a string.
   *
   * @example
   * ```typescript
   * function shareLink(modelId: string) { ... }
   * shareLink(user.uuid); // works regardless of whether the underlying id is
   *                      // a Mongo ObjectId string or a SQL integer
   * ```
   */
  public get uuid(): string {
    const value = getFieldValue(this, this.self().primaryKey);

    return value === undefined || value === null ? value : String(value);
  }

  /**
   * Retrieves a field value from the model's data.
   *
   * Supports both top-level keys and dot-notation paths for nested access.
   *
   * Returns what the database stored, unconverted: an unset column is `null`
   * on PostgreSQL and `undefined` (absent) on MongoDB. To test whether a field
   * holds a value, use {@link Model.isFilled} or `get(field) == null`, never
   * `=== undefined`.
   *
   * @param field - The field name or dot-notation path (e.g., "address.city")
   * @param defaultValue - Value to return if the field is missing. It is not
   *   used for a field that holds `null`.
   * @returns The field value or the default value if not found
   *
   * @example
   * ```typescript
   * user.get("name"); // "Alice"
   * user.get("address.city", "Unknown"); // "Unknown" if address.city is missing
   * user.get("nickname", "none"); // null on PostgreSQL when the column is unset
   * ```
   */
  public get<TKey extends ModelKey<TSchema>>(field: TKey): ModelValue<TSchema, TKey>;
  public get<TKey extends ModelKey<TSchema>>(
    field: TKey,
    defaultValue: NonNullable<ModelValue<TSchema, TKey>>,
  ): NonNullable<ModelValue<TSchema, TKey>>;
  public get<Type = any>(field: ModelKey<TSchema> | ModelPath): Type;
  public get<Type = any>(field: ModelKey<TSchema> | ModelPath, defaultValue: Type): Type;
  public get(field: string, defaultValue?: unknown): any {
    return getFieldValue(this, field, defaultValue);
  }

  /**
   * Get only the values of the given fields
   */
  public only<TKey extends keyof TSchema & string>(fields: TKey[]): Record<TKey, TSchema[TKey]>;
  public only(fields: string[]): Record<string, unknown>;
  public only(fields: string[]): Record<string, unknown> {
    return getOnlyFields(this, fields);
  }

  /**
   * Get a string value. Like {@link Model.get}, it returns `null` for an unset
   * PostgreSQL column, and the default applies only when the field is missing.
   */
  public string(key: string, defaultValue?: string): string | undefined {
    return getStringField(this, key, defaultValue);
  }

  /**
   * Get a number value. Like {@link Model.get}, it returns `null` for an unset
   * PostgreSQL column, and the default applies only when the field is missing.
   */
  public number(key: string, defaultValue?: number): number | undefined {
    return getNumberField(this, key, defaultValue);
  }

  /**
   * Get a boolean value. Like {@link Model.get}, it returns `null` for an unset
   * PostgreSQL column, and the default applies only when the field is missing.
   */
  public boolean(key: string, defaultValue?: boolean): boolean | undefined {
    return getBooleanField(this, key, defaultValue);
  }

  /**
   * Sets a field value in the model's data and marks it as dirty.
   *
   * `set` always replaces: a top-level key stores the value whole (objects and
   * arrays too, never merged), and a dot path (`"address.city"`) writes only
   * that nested leaf. To deep-merge a nested object instead, use
   * {@link Model.merge}.
   *
   * Pass an object to set several fields in one call. Each entry behaves
   * exactly like `set(key, value)` for that key. Identity columns (`id`,
   * `_id`, the primary key) are ignored on a persisted model, as in `merge()`,
   * so `model.set(req.body)` cannot retarget the save. Keys that overlap
   * (`"settings"` with `"settings.theme"`) throw before anything is written.
   *
   * @param field - The field name or dot-notation path, or an object of fields
   * @param value - The value to assign. Checked against the column type; a dot path accepts anything
   * @returns The model instance for method chaining
   *
   * @example
   * ```typescript
   * user.set("name", "Bob").set("address.city", "NYC");
   *
   * // several fields at once
   * user.set({ name: "Bob", settings: { theme: "dark" }, "address.city": "NYC" });
   * ```
   */
  // The object overload comes first (its single argument can never match the
  // two-argument overloads). The dot-path overload comes before the column overload so
  // the column overload is the last one tried: TypeScript reports the last overload's
  // error, which then names the real mismatch (the value type, or an unknown column)
  // instead of the dot-path template.
  public set(values: ModelSetValues<TSchema>): this;
  public set(field: ModelPath, value: unknown): this;
  public set<TKey extends ModelKey<TSchema>>(field: TKey, value: ModelValue<TSchema, TKey>): this;
  public set(field: string | ModelSetValues<TSchema>, value?: unknown): this {
    if (typeof field === "object") {
      return setFields(this, field as Record<string, unknown>) as this;
    }

    return setFieldValue(this, field, value) as this;
  }

  /**
   * Checks whether a field exists in the model's data.
   *
   * Supports both top-level keys and dot-notation paths.
   *
   * It checks that the key exists, not that it holds a value: an unset
   * PostgreSQL column is loaded as `null`, so `has()` is `true` for it. To test
   * for a value, use {@link Model.isFilled}.
   *
   * @param field - The field name or dot-notation path
   * @returns `true` if the field exists, `false` otherwise
   *
   * @example
   * ```typescript
   * user.has("name"); // true
   * user.has("address.zipCode"); // false
   * ```
   */
  public has<TKey extends keyof TSchema & string>(field: TKey): boolean;
  public has(field: string): boolean;
  public has(field: string): boolean {
    return hasField(this, field);
  }

  /**
   * Checks whether a field holds a value: it exists and is neither `null` nor
   * `undefined`.
   *
   * A column that was never set reads back as `null` from SQL drivers (the
   * key exists, so {@link Model.has} is `true`) and is absent on MongoDB.
   * `isFilled` treats both the same, so it is the safe test for "was this set".
   * An empty string, `0` and `false` count as filled.
   *
   * @param field - The field name or dot-notation path
   *
   * @example
   * ```typescript
   * user.isFilled("avatar"); // false when avatar is null or missing
   * ```
   */
  public isFilled<TKey extends keyof TSchema & string>(field: TKey): boolean;
  public isFilled(field: string): boolean;
  public isFilled(field: string): boolean {
    return isFieldFilled(this, field);
  }

  /**
   * Increment the given field by the given amount
   */
  public increment<TKey extends keyof TSchema & string>(field: TKey, amount: number): this;
  public increment(field: string, amount?: number): this;
  public increment(field: string, amount?: number): this {
    return incrementField(this, field, amount) as this;
  }

  /**
   * Decrement the given field by the given amount
   */
  public decrement<TKey extends keyof TSchema & string>(field: TKey, amount: number): this;
  public decrement(field: string, amount?: number): this;
  public decrement(field: string, amount?: number): this {
    return decrementField(this, field, amount) as this;
  }

  /**
   * Removes one or more fields from the model's data and marks them as removed.
   *
   * Supports both top-level keys and dot-notation paths.
   * Automatically updates the dirty tracker to reflect the removal.
   *
   * @param fields - One or more field names or dot-notation paths to remove
   * @returns The model instance for method chaining
   *
   * @example
   * ```typescript
   * user.unset("tempField", "address.oldZip");
   * ```
   */
  public unset(...fields: (keyof TSchema & string)[]): this;
  public unset(...fields: string[]): this;
  public unset(...fields: string[]): this {
    return unsetFields(this, ...fields) as this;
  }

  /**
   * Merges new values into the model's data and marks changed fields as dirty.
   *
   * Nested plain objects are **deep-merged** into the stored value, so a key
   * you leave out of a nested object is kept, not removed. To replace an
   * object column whole (and drop keys the new value omits), use
   * `set({ column: value })` or `set(column, value)`; `set("a.b", value)`
   * writes one nested leaf.
   *
   * @param values - Partial data to merge into the model
   * @returns The model instance for method chaining
   *
   * @example
   * ```typescript
   * // stored: { filters: { status: "open", owner: "ann" } }
   * model.merge({ filters: { status: "closed" } });
   * model.get("filters"); // { status: "closed", owner: "ann" }  (owner kept)
   * ```
   */
  public merge(values: Partial<TSchema>): this;
  public merge(values: Record<string, unknown>): this;
  public merge(values: Record<string, unknown>): this {
    return mergeFields(this, values) as this;
  }

  /**
   * {@link Model.merge} without the `guarded` columns check: the explicit way
   * to write a guarded column such as `role` from trusted code.
   *
   * Never pass request input to it. The primary key of a persisted model is
   * still protected.
   *
   * @param values - Partial data to merge into the model
   * @returns The model instance for method chaining
   *
   * @example
   * ```typescript
   * user.merge(request.validated()).forceMerge({ role: "editor" });
   * ```
   */
  public forceMerge(values: Partial<TSchema>): this;
  public forceMerge(values: Record<string, unknown>): this;
  public forceMerge(values: Record<string, unknown>): this {
    return forceMergeFields(this, values) as this;
  }

  /**
   * Perform atomoic update from current model instance
   * Please note that it would require the id to be existing in the current
   * model instance
   * @returns number of affected records
   */
  public async atomicUpdate(operations: Record<string, unknown>): Promise<number> {
    return performAtomicUpdate(this, operations);
  }

  /**
   * Perform atomic increment
   * This would issue a query update and update the given field without
   * saving the model
   */
  public async atomicIncrement<T extends keyof TSchema & string>(
    field: T,
    amount: number = 1,
  ): Promise<number> {
    return performAtomicIncrement(this, field, amount);
  }

  /**
   * Perform atomic decrement
   * This would issue a query update and update the given field without
   * saving the model
   */
  public async atomicDecrement<T extends keyof TSchema & string>(
    field: T,
    amount: number = 1,
  ): Promise<number> {
    return performAtomicDecrement(this, field, amount);
  }

  /**
   * Determine if current model is active
   */
  public get isActive(): boolean {
    return getFieldValue(this, this.isActiveColumn) as boolean;
  }

  /**
   * Get created at date
   */
  public get createdAt(): Date | undefined {
    const createdAtColumn = this.self().createdAtColumn;

    if (!createdAtColumn) return;

    return getFieldValue(this, createdAtColumn) as Date;
  }

  /**
   * Get updated at date
   */
  public get updatedAt(): Date | undefined {
    const updatedAtColumn = this.self().updatedAtColumn;

    if (!updatedAtColumn) return;

    return getFieldValue(this, updatedAtColumn) as Date;
  }

  /**
   * Check if current model record is created by the given user model
   */
  public isCreatedBy(user: Model | GenericObject): boolean {
    return this.get(`createdBy.id`) === user.id;
  }

  /**
   * Checks whether the model's data has changed since instantiation or last reset.
   *
   * @returns `true` if any fields have been modified or removed, `false` otherwise
   *
   * @example
   * ```typescript
   * const user = new User({ name: "Alice" });
   * user.hasChanges(); // false
   * user.set("name", "Bob");
   * user.hasChanges(); // true
   * ```
   */
  public hasChanges(): boolean {
    return checkHasChanges(this);
  }

  /**
   * Check if the given column has been modified.
   *
   * @param column - The column name to check
   * @returns `true` if the column has been modified, `false` otherwise
   *
   * @example
   * ```typescript
   * user.set("name", "Bob");
   * user.isDirty("name"); // true
   * ```
   */
  public isDirty(column: string): boolean {
    return checkIsDirty(this, column);
  }

  /**
   * Retrieves all dirty columns with their old and new values.
   *
   * @returns A record mapping each dirty column to its previous and current value
   *
   * @example
   * ```typescript
   * user.set("name", "Bob");
   * user.getDirtyColumnsWithValues();
   * // { name: { oldValue: "Alice", newValue: "Bob" } }
   * ```
   */
  public getDirtyColumnsWithValues(): Record<string, { oldValue: unknown; newValue: unknown }> {
    return getDirtyColumnsWithValues(this);
  }

  /**
   * The changes the last successful `save()` wrote: each changed column with its
   * old and new value.
   *
   * The dirty tracker resets as soon as the write succeeds, so
   * {@link getDirtyColumnsWithValues} is empty by the time `saved` / `updated`
   * listeners run (and afterwards). Read this instead. It is also passed to those
   * listeners as `context.changes`.
   *
   * Empty for an insert and before the first save. Each save replaces it.
   *
   * @returns A record mapping each changed column to its previous and new value
   *
   * @example
   * ```typescript
   * user.set("name", "Bob");
   * await user.save();
   * user.getLastSaveChanges();
   * // { name: { oldValue: "Alice", newValue: "Bob" } }
   * ```
   */
  public getLastSaveChanges(): Record<string, { oldValue: unknown; newValue: unknown }> {
    return { ...this.lastSaveChanges };
  }

  /**
   * Record the changes of the save that just completed. Called by the writer.
   *
   * @internal
   */
  public setLastSaveChanges(
    changes: Record<string, { oldValue: unknown; newValue: unknown }>,
  ): void {
    this.lastSaveChanges = changes;
  }

  /**
   * Lists all columns that have been removed from the model's data.
   *
   * @returns An array of field names that were present initially but have been unset
   *
   * @example
   * ```typescript
   * user.unset("tempField");
   * user.getRemovedColumns(); // ["tempField"]
   * ```
   */
  public getRemovedColumns(): string[] {
    return getRemovedColumns(this);
  }

  /**
   * Lists all columns that have been modified since instantiation or last reset.
   *
   * @returns An array of field names that have changed
   *
   * @example
   * ```typescript
   * user.set("name", "Bob");
   * user.getDirtyColumns(); // ["name"]
   * ```
   */
  public getDirtyColumns(): string[] {
    return getDirtyColumns(this);
  }

  /**
   * Emits a lifecycle event to both per-model and global listeners.
   *
   * This method is public so that external services (like the writer) can trigger
   * lifecycle events when appropriate.
   *
   * @param event - The event name (e.g., "saving", "created", "deleting")
   * @param context - Optional context data to pass to listeners
   *
   * @example
   * ```typescript
   * await user.emitEvent("saving");
   * await user.emitEvent("validated", { errors: [] });
   * ```
   */
  public async emitEvent<TContext = unknown>(
    event: ModelEventName,
    context?: TContext,
  ): Promise<void> {
    return emitModelEvent(this, event, context);
  }

  /**
   * Register a listener for a model lifecycle event on this instance.
   *
   * @param event - Event name (e.g., "saving", "updated")
   * @param listener - Callback function
   * @returns Unsubscribe function
   */
  public on<TContext = unknown>(
    event: ModelEventName,
    listener: ModelEventListener<this, TContext>,
  ): () => void {
    return onModelEvent(this, event, listener as any);
  }

  /**
   * Register a one-time listener for a model lifecycle event on this instance.
   *
   * @param event - Event name
   * @param listener - Callback function
   * @returns Unsubscribe function
   */
  public once<TContext = unknown>(
    event: ModelEventName,
    listener: ModelEventListener<this, TContext>,
  ): () => void {
    return onceModelEvent(this, event, listener as any);
  }

  /**
   * Remove a listener from this instance.
   *
   * @param event - Event name
   * @param listener - Callback function to remove
   */
  public off<TContext = unknown>(
    event: ModelEventName,
    listener: ModelEventListener<this, TContext>,
  ): void {
    offModelEvent(this, event, listener as any);
  }

  /**
   * Resolves the data source associated with this model.
   *
   * Resolution order:
   * 1. If `dataSource` is a string, looks it up in the data-source registry
   * 2. If `dataSource` is a DataSource instance, returns it directly
   * 3. Otherwise, returns the default data source from the registry
   *
   * @returns The resolved DataSource instance
   * @throws Error if no data source is found
   *
   * @example
   * ```typescript
   * class User extends Model {
   *   public static dataSource = "primary";
   * }
   *
   * const ds = User.getDataSource();
   * ```
   */
  public static getDataSource(): DataSource {
    return resolveDataSource(this as any);
  }

  /**
   * Get driver instance
   */
  public static getDriver(): DriverContract {
    return this.getDataSource().driver;
  }

  /**
   * Execute a raw query against this model's driver.
   *
   * Delegates to `getDriver().query`, so it inherits the driver's
   * transaction awareness: when called inside an active `transaction()`
   * scope the query auto-joins that transaction's client/session, otherwise
   * it runs on the pool. The return value is the driver's raw result
   * ({@link RawQueryResult}) — `rows` typed as `T` plus `rowCount` — not
   * hydrated model instances.
   *
   * Note: MongoDB drivers throw, as they do not support raw SQL.
   *
   * @typeParam T - The expected row shape.
   * @param sql - Raw SQL string (driver dialect).
   * @param params - Optional positional query parameters.
   * @returns The driver's raw query result.
   *
   * @example
   * ```typescript
   * const { rows } = await User.raw<{ id: number; total: number }>(
   *   "SELECT id, COUNT(*) AS total FROM orders WHERE user_id = $1 GROUP BY id",
   *   [userId],
   * );
   *
   * // Auto-joins the active transaction() scope:
   * await User.transaction(async () => {
   *   await User.raw("UPDATE users SET active = true WHERE id = $1", [id]);
   * });
   * ```
   */
  public static raw<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<RawQueryResult<T>> {
    return this.getDriver().query<T>(sql, params);
  }

  /**
   * Generate next id and set it to current model's id
   */
  public async generateNextId(): Promise<ModelId> {
    return generateModelNextId(this);
  }

  /**
   * Apply model defaults from data source configuration.
   *
   * This is called automatically by getDataSource() the first time
   * a model accesses its data source. Defaults are only applied if
   * the model doesn't already have its own value set.
   *
   * The hierarchy is:
   * 1. Model static property (highest priority - skipped here)
   * 2. Database config modelDefaults (passed here)
   * 3. Driver modelDefaults (merged before passing here)
   * 4. Framework defaults (fallback values in the code)
   *
   * @param defaults - Model default configuration from data source
   */
  public static applyModelDefaults(defaults: any): void {
    applyDefaultsToModel(this, defaults);
  }

  /**
   * Add a global scope that is automatically applied to all queries.
   *
   * Global scopes are inherited by child models and applied before query execution.
   * Use for security filters, multi-tenancy, soft deletes, etc.
   *
   * @param name - Unique name for the scope
   * @param callback - Function that modifies the query
   * @param options - Scope options (timing: 'before' | 'after')
   *
   * @example
   * ```typescript
   * // Multi-tenancy scope
   * Model.addGlobalScope('tenant', (query) => {
   *   query.where('tenantId', getCurrentTenant());
   * }, { timing: 'before' });
   *
   * // Soft delete scope
   * User.addGlobalScope('notDeleted', (query) => {
   *   query.whereNull('deletedAt');
   * });
   * ```
   */
  public static addGlobalScope(
    name: string,
    callback: (query: QueryBuilderContract) => void,
    options: GlobalScopeOptions = {},
  ): void {
    addGlobalModelScope(this as any, name, callback, options);
  }

  /**
   * Remove a global scope by name.
   *
   * @param name - Name of the scope to remove
   *
   * @example
   * ```typescript
   * Model.removeGlobalScope('tenant');
   * ```
   */
  public static removeGlobalScope(name: string): void {
    removeGlobalModelScope(this as any, name);
  }

  /**
   * Add a local scope that can be manually applied to queries.
   *
   * Local scopes are reusable query snippets that developers opt into.
   * They are not automatically applied.
   *
   * @param name - Unique name for the scope
   * @param callback - Function that modifies the query
   *
   * @example
   * ```typescript
   * // Define reusable scopes
   * User.addScope('active', (query) => {
   *   query.where('isActive', true);
   * });
   *
   * User.addScope('admins', (query) => {
   *   query.where('role', 'admin');
   * });
   *
   * // Use explicitly
   * await User.query().scope('active').get();
   * await User.query().scope('admins').get();
   * ```
   */
  public static addScope(name: string, callback: LocalScopeCallback): void {
    addLocalModelScope(this as any, name, callback);
  }

  /**
   * Remove a local scope by name.
   *
   * @param name - Name of the scope to remove
   *
   * @example
   * ```typescript
   * User.removeScope('active');
   * ```
   */
  public static removeScope(name: string): void {
    removeLocalModelScope(this as any, name);
  }

  /**
   * Create a new query builder for this model
   */
  public static query<TModel extends Model = Model>(
    this: ChildModel<TModel>,
  ): QueryBuilderContract<TModel> {
    return buildQuery(this, Model);
  }

  // Short hand for the query builder method with
  /**
   * Eagerly load one or more relations with the query results.
   *
   * Relations are loaded in separate optimized queries to prevent N+1 problems.
   * The loaded relations are attached to each model instance.
   *
   * @param relation - Single relation name to load
   * @returns Query builder for chaining
   *
   * @example
   * ```typescript
   * // Load single relation
   * const user = await User.query().with("posts").find(1);
   * console.log(user.posts); // Post[]
   *
   * // Load multiple relations
   * const user = await User.query().with("posts", "organization").find(1);
   *
   * // Load nested relations
   * const user = await User.query().with("posts.comments.author").find(1);
   * ```
   */
  public static with<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    relation: string,
  ): QueryBuilderContract<TModel>;

  /**
   * Eagerly load multiple relations.
   *
   * @param relations - Relation names to load
   * @returns Query builder for chaining
   */
  public static with<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    ...relations: string[]
  ): QueryBuilderContract<TModel>;

  /**
   * Eagerly load a relation with a constraint callback.
   *
   * The callback receives the relation query builder, allowing you to
   * add conditions, ordering, or limits to the related query.
   *
   * @param relation - Relation name to load
   * @param constraint - Callback to configure the relation query
   * @returns Query builder for chaining
   *
   * @example
   * ```typescript
   * const user = await User.query()
   *   .with("posts", (query) => {
   *     query.where("isPublished", true)
   *       .orderBy("createdAt", "desc")
   *       .limit(5);
   *   })
   *   .find(1);
   * ```
   */
  public static with<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    relation: string,
    constraint: (query: QueryBuilderContract) => void,
  ): QueryBuilderContract<TModel>;

  /**
   * Eagerly load multiple relations with constraints.
   *
   * Pass an object where keys are relation names and values are either:
   * - `true` to load without constraints
   * - A callback function to configure the relation query
   *
   * @param relations - Object mapping relation names to constraints
   * @returns Query builder for chaining
   *
   * @example
   * ```typescript
   * const user = await User.query()
   *   .with({
   *     posts: (query) => query.where("isPublished", true),
   *     organization: true,
   *     roles: (query) => query.orderBy("priority"),
   *   })
   *   .find(1);
   * ```
   */
  public static with<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    relations: Record<string, boolean | ((query: QueryBuilderContract) => void)>,
  ): QueryBuilderContract<TModel>;

  public static with<TModel extends Model = Model>(this: ChildModel<TModel>, ...args: any[]) {
    return this.query().with(...args);
  }

  /**
   * Add a count of related records as a virtual field on each result row.
   *
   * Each relation produces a `${relationName}Count` column by default. Use
   * the `"name as alias"` shorthand or the object form to customise the
   * output alias or apply per-relation where-clause constraints.
   *
   * @param relation - Relation name (optionally with `as <alias>`)
   * @returns Query builder for chaining
   *
   * @example
   * ```typescript
   * const users = await User.withCount("posts").get();
   * console.log(users[0].postsCount); // number
   * ```
   */
  public static withCount<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    relation: string,
  ): QueryBuilderContract<TModel>;

  /**
   * Add counts for multiple relations at once.
   *
   * @example
   * ```typescript
   * await User.withCount("posts", "comments", "followers").get();
   * ```
   */
  public static withCount<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    ...relations: string[]
  ): QueryBuilderContract<TModel>;

  /**
   * Add counts for multiple relations supplied as an array.
   */
  public static withCount<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    relations: string[],
  ): QueryBuilderContract<TModel>;

  /**
   * Add counts with optional per-relation constraints and alias overrides.
   *
   * Values may be `true`, an alias string, or a callback that applies
   * where-clauses inside the count subquery. Use the `as <alias>` shorthand
   * in the key to count the same relation more than once.
   *
   * @example
   * ```typescript
   * await Post.withCount({
   *   comments: true,
   *   "comments as approvedCount": (q) => q.where("approved", true),
   *   tags: "tagCount",
   * }).get();
   * ```
   */
  public static withCount<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    relations: Record<string, true | string | ((query: QueryBuilderContract) => void)>,
  ): QueryBuilderContract<TModel>;

  public static withCount<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    ...args: any[]
  ): QueryBuilderContract<TModel> {
    return this.query().withCount(...args);
  }

  /**
   * Load relations using database JOINs in a single query.
   *
   * Unlike `with()` which uses separate queries, `joinWith()` uses
   * LEFT JOIN (SQL) or $lookup (MongoDB) to fetch related data
   * in a single query. The related data is hydrated into proper
   * model instances and attached to the main model.
   *
   * Best for: belongsTo and hasOne relations where you need
   * efficient single-query loading.
   *
   * @param relations - Relation names to load via JOIN
   * @returns Query builder for chaining
   *
   * @example
   * ```typescript
   * // Single relation
   * const post = await Post.joinWith("author").first();
   * console.log(post.author); // User model instance
   * console.log(post.data);   // { id, title, authorId } - no author data
   *
   * // Multiple relations
   * const post = await Post.joinWith("author", "category").first();
   * ```
   */
  public static joinWith<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    ...relations: string[]
  ): QueryBuilderContract<TModel> {
    return this.query().joinWith(...relations);
  }

  /**
   * Create new query builder.
   *
   * If the model has a static `builder` property set to a query builder class,
   * it will be instantiated instead of the default driver query builder.
   *
   * @example
   * ```typescript
   * class UserQueryBuilder<T = User> extends MongoQueryBuilder<T> {
   *   active() { return this.where("isActive", true); }
   * }
   *
   * class User extends Model {
   *   static builder = UserQueryBuilder;  // That's it! ✨
   * }
   *
   * // Now User.query() returns UserQueryBuilder<User> with autocomplete!
   * ```
   */
  public static newQueryBuilder<TModel extends Model = Model>(
    this: ChildModel<TModel>,
  ): QueryBuilderContract<TModel> {
    return buildNewQueryBuilder(this);
  }

  /**
   * Get First matched record for the given filter
   */
  public static async first<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter?: Record<string, unknown>,
  ): Promise<TModel | null> {
    return findFirst(this, filter);
  }

  /**
   * Get last matched record for the given filter
   */
  public static async last<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter?: Record<string, unknown>,
  ): Promise<TModel | null> {
    return findLast(this, filter);
  }

  /**
   * Use where clause directly
   */
  public static where<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    field: string,
    value: unknown,
  ): QueryBuilderContract<TModel>;
  public static where<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    field: string,
    operator: WhereOperator,
    value: unknown,
  ): QueryBuilderContract<TModel>;
  public static where<TModel extends Model = Model>(
    this: (new (...args: any[]) => TModel) &
      Pick<typeof Model, "query" | "getDataSource" | "table">,
    conditions: WhereObject,
  ): QueryBuilderContract<TModel>;
  public static where<TModel extends Model = Model>(
    this: (new (...args: any[]) => TModel) &
      Pick<typeof Model, "query" | "getDataSource" | "table">,
    callback: WhereCallback<TModel>,
  ): QueryBuilderContract<TModel>;
  public static where<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    ...args: any[]
  ): QueryBuilderContract<TModel> {
    return (this.query().where as any)(...args);
  }

  /**
   * Use a raw where clause directly.
   */
  public static whereRaw<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    expression: RawExpression,
    bindings?: unknown[],
  ): QueryBuilderContract<TModel> {
    return this.query().whereRaw(expression, bindings);
  }

  /**
   * Count the number of records in the table
   * @param filter - The filter to apply to the query
   */
  public static count<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter?: Record<string, unknown>,
  ): Promise<number> {
    return countRecords(this, filter);
  }

  /**
   * Check whether any record matches the filter (or any record exists when no
   * filter is given).
   * @param filter - The filter to apply to the query
   */
  public static exists<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter?: WhereObject,
  ): Promise<boolean> {
    const query = this.query();
    if (filter) {
      query.where(filter);
    }
    return query.exists();
  }

  /**
   * Find record by id
   */
  public static async find<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    id: ModelId,
  ): Promise<TModel | null> {
    return findByIdBatched(this, id);
  }

  /**
   * Get all records from the table
   *
   * @param filter - The filter to apply to the query
   * @returns All records from the table
   */
  public static async all<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter?: Record<string, unknown>,
  ): Promise<TModel[]> {
    return findAll(this, filter);
  }

  /**
   * Perform pagination
   */
  public static async paginate<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    options: PaginationOptions & {
      filter?: Record<string, unknown>;
    } = {},
  ): Promise<PaginationResult<TModel>> {
    return paginateRecords(this, options);
  }

  /**
   * Get latest records from the table
   *
   * @param filter - The filter to apply to the query
   */
  public static async latest<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter?: Record<string, unknown>,
  ): Promise<TModel[]> {
    return findLatest(this, filter);
  }

  /**
   * Increment the given field by the given amount using atomic update
   *
   * @example ```typescript
   * // Increase age by 1 for user id 1
   * User.increment({id: 1}, "age", 1);
   * // Increase age by 1 and views by 2 for user id 1
   * User.increment({id: 1}, {age: 1, views: 2});
   * ```
   */
  public static increase<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter: Record<string, unknown>,
    field: string,
    amount: number,
  ): Promise<number> {
    return increaseField(this, filter, field, amount);
  }

  /**
   * Decrement the given field by the given amount using atomic update
   * @example ```typescript
   * // Decrease age by 1 for user id 1
   * User.decrement({id: 1}, "age", 1);
   * // Decrease age by 1 and views by 2 for user id 1
   * User.decrement({id: 1}, {age: 1, views: 2});
   * ```
   */
  public static decrease<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter: Record<string, unknown>,
    field: string,
    amount: number,
  ): Promise<number> {
    return decreaseField(this, filter, field, amount);
  }

  /**
   * Perform an atomic update on every document/row matching the filter.
   *
   * @param filter - Filter conditions (operator keys rejected unless `trustedFilter`)
   * @param operations - Update operators, or an aggregation pipeline (MongoDB only)
   * @param options - `upsert`, `arrayFilters` (MongoDB only), `trustedFilter`
   * @returns Number of documents modified plus the number inserted by an upsert
   *
   * @example
   * ```typescript
   * await User.atomic({ id: 1 }, { $inc: { age: 1 } });
   * await Counter.atomic({ key: "signups" }, { $inc: { count: 1 } }, { upsert: true });
   * ```
   */
  public static async atomic<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter: Record<string, unknown>,
    operations: AtomicUpdate,
    options?: AtomicUpdateOptions,
  ): Promise<number> {
    return performAtomic(this, filter, operations, options);
  }

  /**
   * Perform an atomic update for the given id
   */
  public static async update<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    id: ModelId,
    data: Record<string, unknown>,
  ): Promise<number> {
    return updateById(this, id, data);
  }

  /**
   * Find one and update multiple records that matches the provided filter and return the updated record
   * @param filter - Filter conditions
   * @param update - Update operators, or an aggregation pipeline (MongoDB only)
   * @param options - `upsert`, `arrayFilters` (MongoDB only), `trustedFilter`
   * @returns The updated records
   */
  public static async findAndUpdate<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter: Record<string, unknown>,
    update: AtomicUpdate,
    options?: AtomicUpdateOptions,
  ): Promise<TModel[]> {
    return findAndUpdateRecords(this, filter, update, options);
  }

  /**
   * Find one and update a single record that matches the provided filter and return the updated record
   * @param filter - Filter conditions
   * @param update - Update operators, or an aggregation pipeline (MongoDB only)
   * @param options - `upsert`, `returnDocument` (default `"after"`), `arrayFilters`, `trustedFilter`
   * @returns The record after (or before) the update, or null when nothing matched
   *
   * @example
   * ```typescript
   * const counter = await Counter.findOneAndUpdate(
   *   { key: "signups" },
   *   { $inc: { count: 1 }, $setOnInsert: { startedAt: new Date() } },
   *   { upsert: true },
   * );
   * ```
   */
  public static async findOneAndUpdate<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter: Record<string, unknown>,
    update: AtomicUpdate,
    options?: FindOneAndUpdateOptions,
  ): Promise<TModel | null> {
    return findOneAndUpdateRecord(this, filter, update, options);
  }

  /**
   * Find and replace the entire document that matches the provided filter and return the replaced document
   */
  public static async findAndReplace<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter: Record<string, unknown>,
    document: Record<string, unknown>,
  ): Promise<TModel | null> {
    return findAndReplaceRecord(this, filter, document);
  }

  /**
   * Destroy (delete) the current model instance from the database.
   *
   * Emits lifecycle events:
   * - `deleting` - Before deletion
   * - `deleted` - After successful deletion
   *
   * @param options - Destroy options (strategy override, skipEvents)
   * @throws {Error} If the model is new (not saved) or if deletion fails
   *
   * @example
   * ```typescript
   * const user = await User.find(1);
   * await user.destroy(); // Uses default strategy
   * await user.destroy({ strategy: "permanent" }); // Override strategy
   * await user.destroy({ skipEvents: true }); // Silent delete
   * ```
   */
  public async destroy(options?: {
    strategy?: DeleteStrategy;
    skipEvents?: boolean;
  }): Promise<RemoverResult> {
    return destroyModel(this, options);
  }

  /**
   * Attach one or more related records to a `belongsToMany` pivot table.
   *
   * Thin wrapper over `createPivotOperations(this, relation).attach(ids, pivotData)`.
   * Throws if the named relation is not a `belongsToMany` relation.
   *
   * @example
   * ```typescript
   * await post.attach("tags", [1, 2, 3]);
   * await post.attach("tags", [4], { addedBy: currentUserId });
   * ```
   */
  public async attach(relation: string, ids: PivotIds, pivotData?: PivotData): Promise<void> {
    return attachPivotRelation(this, relation, ids, pivotData);
  }

  /**
   * Detach related records from a `belongsToMany` pivot table. Omit `ids`
   * to detach every row for this side of the relation.
   *
   * Thin wrapper over `createPivotOperations(this, relation).detach(ids)`.
   * Throws if the named relation is not a `belongsToMany` relation.
   *
   * @example
   * ```typescript
   * await post.detach("tags", [2]);
   * await post.detach("tags"); // detach all
   * ```
   */
  public async detach(relation: string, ids?: PivotIds): Promise<void> {
    return detachPivotRelation(this, relation, ids);
  }

  /**
   * Get the pivot-operations handle for a `belongsToMany` relation.
   *
   * Returns a `PivotOperations` object exposing `attach` / `detach` /
   * `sync` / `toggle` for the named relation's pivot table. Routing every
   * pivot mutation through `model.pivot(relation)` keeps the join-table
   * `sync` distinct from `Model.sync(Target, field)` (the denormalization
   * feature). Throws if the named relation is not a `belongsToMany` relation.
   *
   * @example
   * ```typescript
   * await post.pivot("tags").attach([1, 2, 3]);
   * await post.pivot("tags").sync([1, 3, 5]);   // replace the whole set
   * await post.pivot("tags").toggle([1, 7]);    // flip each
   * ```
   */
  public pivot(relation: string): PivotOperations {
    return pivotRelation(this, relation);
  }

  /**
   * Get the class constructor from an instance.
   *
   * This helper method allows instance methods to access static properties
   * and methods of the model class in a type-safe way.
   *
   * @returns The model class constructor
   *
   * @example
   * ```typescript
   * const constructor = this.self();
   * const table = constructor.table;
   * await constructor.deleteOne({ id: 1 });
   * ```
   */
  public self<TModel extends Model = this>(): ChildModel<TModel> {
    return this.constructor as any as ChildModel<TModel>;
  }

  /**
   * Creates an immutable clone of the model with its current state.
   *
   * The cloned model:
   * - Contains a deep copy of all current data
   * - Has frozen (immutable) data that cannot be modified
   * - Preserves the `isNew` flag from the original
   * - Has no dirty changes (clean state)
   * - Cannot be saved or modified
   *
   * This is useful for:
   * - Creating snapshots of model state
   * - Passing read-only model data to other parts of the application
   * - Preventing accidental mutations
   * - Maintaining historical records
   *
   * @returns A new immutable model instance with the current state
   *
   * @example
   * ```typescript
   * const user = new User({ name: "Alice", email: "alice@example.com" });
   * await user.save();
   *
   * // Create an immutable snapshot
   * const snapshot = user.clone();
   *
   * // This will throw an error because the clone is immutable
   * snapshot.set("name", "Bob"); // TypeError: Cannot assign to read only property
   *
   * // Original can still be modified
   * user.set("name", "Bob");
   * await user.save();
   * ```
   */
  public clone(): this {
    return cloneModel(this);
  }

  /**
   * Recursively freezes an object and all its nested properties.
   *
   * @param obj - The object to freeze
   * @returns The frozen object
   */
  public deepFreeze<T>(obj: T): T {
    return deepFreezeObject(obj);
  }

  /**
   * Get table name
   */
  public getTableName(): string {
    return this.self().table;
  }

  /**
   * Get primary key name
   */
  public getPrimaryKey(): string {
    return this.self().primaryKey;
  }

  /**
   * Get model schema
   */
  public getSchema() {
    return this.self().schema;
  }

  /**
   * Check if schema has the given key
   */
  public schemaHas(key: string): boolean {
    return this.self().schema?.schema[key] !== undefined;
  }

  /**
   * Get strict mode
   */
  public getStrictMode(): StrictMode {
    return this.self().strictMode;
  }

  /**
   * Get data source (Connection)
   */
  public getConnection(): DataSource {
    return this.self().getDataSource();
  }

  /**
   * Delete all matching documents from the table. Throws without a filter:
   * use `deleteAll()` to delete every one.
   */
  public static async delete<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter?: Record<string, unknown>,
  ): Promise<number> {
    return deleteRecords(this, filter);
  }

  /**
   * Delete every document the model's global scopes allow, in one statement.
   * Like `delete(filter)`, it fires no model events and ignores the delete strategy.
   *
   * @returns The number of deleted documents
   */
  public static async deleteAll<TModel extends Model = Model>(
    this: ChildModel<TModel>,
  ): Promise<number> {
    return deleteAllRecords(this);
  }

  /**
   * Delete a single matching document from the table.
   */
  public static async deleteOne<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter?: Record<string, unknown>,
  ): Promise<number> {
    return deleteOneRecord(this, filter);
  }

  /**
   * Restore a single deleted record by its ID.
   *
   * Automatically detects whether the record was deleted via "trash" or "soft" strategy.
   * Handles ID conflicts based on options.
   *
   * @param id - The primary key value of the record to restore
   * @param options - Restorer options (onIdConflict, skipEvents)
   * @returns The restored model instance
   *
   * @throws {Error} If record not found in trash or soft-deleted records
   * @throws {Error} If ID conflict and onIdConflict is "fail"
   *
   * @example
   * ```typescript
   * // Restore with default options (assign new ID if conflict)
   * const user = await User.restore(123);
   *
   * // Restore and fail if ID conflict
   * const user = await User.restore(123, { onIdConflict: "fail" });
   *
   * // Silent restore (skip events)
   * const user = await User.restore(123, { skipEvents: true });
   * ```
   */
  public static async restore<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    id: ModelId,
    options?: {
      onIdConflict?: "fail" | "assignNew";
      skipEvents?: boolean;
    },
  ): Promise<TModel> {
    return restoreRecord(this, id, options);
  }

  /**
   * Restore all deleted records for the model's table.
   *
   * Restores all records from the trash table (if using trash strategy)
   * or all soft-deleted records (if using soft strategy).
   *
   * @param options - Restorer options (onIdConflict, skipEvents)
   * @returns Array of restored model instances
   *
   * @example
   * ```typescript
   * // Restore all with default options
   * const users = await User.restoreAll();
   *
   * // Restore all and fail on any ID conflict
   * const users = await User.restoreAll({ onIdConflict: "fail" });
   * ```
   */
  public static async restoreAll<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    options?: {
      onIdConflict?: "fail" | "assignNew";
      skipEvents?: boolean;
    },
  ): Promise<TModel[]> {
    return restoreAllRecords(this, options);
  }

  /**
   * Create a new record in database and return the model instance.
   *
   * The data type is automatically inferred from the model's schema type.
   *
   * @param data - Partial data matching the model's schema type
   * @returns The created model instance
   *
   * @example
   * ```typescript
   * // TypeScript automatically infers UserSchema from User model
   * const user = await User.create({
   *   name: "Alice",
   *   email: "alice@example.com",
   *   age: 30
   * });
   * // Type: User (with UserSchema inferred)
   * ```
   */
  public static async create<
    TModel extends Model = Model,
    TSchema extends ModelSchema = TModel extends Model<infer S> ? S : ModelSchema,
  >(this: ChildModel<TModel>, data: Partial<TSchema>): Promise<TModel> {
    return createRecord(this, data);
  }

  /**
   * {@link Model.create} without the `guarded` columns check: the explicit way
   * to create a record with a guarded column (`role`, `isAdmin`) from trusted
   * code. Never pass request input to it.
   *
   * @example
   * ```typescript
   * const admin = await User.forceCreate({ name: "Ann", role: "admin" });
   * ```
   */
  public static async forceCreate<
    TModel extends Model = Model,
    TSchema extends ModelSchema = TModel extends Model<infer S> ? S : ModelSchema,
  >(this: ChildModel<TModel>, data: Partial<TSchema>): Promise<TModel> {
    return createRecord(this, data, true);
  }

  /**
   * Create many records and return an array of created models.
   *
   * The work is always chunked into batches of `options.batchSize`
   * (default 500) so a huge input array can't overwhelm the driver.
   *
   * **Default path** (no options, or `bulk` falsy): each row is persisted
   * through `save()`, preserving model hooks, lifecycle events, casts and
   * generated ids. Each chunk runs under a single `Promise.all`.
   *
   * **Bulk path** (`bulk: true`): each chunk is routed to the driver's native
   * multi-row insert (`insertMany`) for 10–100× throughput. This SKIPS the
   * per-row save lifecycle (no `saving` / `creating` / `created` / `saved`
   * events, hooks, or sync). Casts, timestamps, defaults and id-generation are
   * still applied (rows are prepped through the same writer pipeline) so the
   * persisted columns match the default path.
   *
   * An empty array is a no-op that never touches the driver.
   *
   * @param data - The rows to insert.
   * @param options - Chunking / bulk options.
   * @returns The created model instances.
   *
   * @example
   * ```typescript
   * // Default: per-row save(), chunked in batches of 500
   * const users = await User.createMany(rows);
   *
   * // Bulk: one multi-row INSERT per 1000-row chunk (skips per-row hooks)
   * const users = await User.createMany(rows, { bulk: true, batchSize: 1000 });
   * ```
   */
  public static async createMany<
    TModel extends Model = Model,
    TSchema extends ModelSchema = TModel extends Model<infer S> ? S : ModelSchema,
  >(
    this: ChildModel<TModel>,
    data: Partial<TSchema>[],
    options?: CreateManyOptions,
  ): Promise<TModel[]> {
    return createManyRecords(this, data, options);
  }

  /**
   * Find a record or create it if not found.
   *
   * Does NOT update existing records - returns them as-is.
   * Useful when you want to ensure a record exists without modifying it.
   *
   * @param filter - Conditions to find by
   * @param data - Data to create if not found (merged with filter)
   * @returns Promise resolving to found or created model
   *
   * @example
   * ```typescript
   * // Ensure default admin exists (don't modify if exists)
   * const admin = await User.findOrCreate(
   *   { email: "admin@example.com" },
   *   { email: "admin@example.com", name: "Admin", role: "admin" }
   * );
   * // If admin exists, returns existing (password unchanged)
   * // If not found, creates new admin
   * ```
   */
  public static async findOrCreate<
    TModel extends Model = Model,
    TSchema extends ModelSchema = TModel extends Model<infer S> ? S : ModelSchema,
  >(this: ChildModel<TModel>, filter: Partial<TSchema>, data: Partial<TSchema>): Promise<TModel> {
    return findOrCreateRecord(this, filter, data);
  }

  /**
   * Upsert (insert or update) a record atomically.
   *
   * Uses the driver's native upsert operation for atomic insert-or-update.
   * More efficient than updateOrCreate as it's a single database operation.
   *
   * Includes full Model features:
   * - ID generation (if creating)
   * - createdAt timestamp (if creating)
   * - updatedAt timestamp (always)
   * - Validation & casting
   * - Lifecycle events
   *
   * @param filter - Conditions to find by (used for conflict detection)
   * @param data - Data to update or create (merged with filter)
   * @param options - Upsert options (conflictColumns for PostgreSQL, etc.)
   * @returns Promise resolving to upserted model
   *
   * @example
   * ```typescript
   * // PostgreSQL: upsert on unique email
   * const user = await User.upsert(
   *   { email: "user@example.com" },
   *   {
   *     email: "user@example.com",
   *     name: "John Updated",
   *     lastSyncedAt: new Date()
   *   },
   *   { conflictColumns: ["email"] }
   * );
   *
   * // MongoDB: upsert by filter
   * const user = await User.upsert(
   *   { externalId: "ext-123" },
   *   {
   *     externalId: "ext-123",
   *     name: "John Updated",
   *     email: "john.new@example.com"
   *   }
   * );
   * ```
   */
  public static async upsert<
    TModel extends Model = Model,
    TSchema extends ModelSchema = TModel extends Model<infer S> ? S : ModelSchema,
  >(
    this: ChildModel<TModel>,
    filter: Partial<TSchema>,
    data: Partial<TSchema>,
    options?: Record<string, unknown>,
  ): Promise<TModel> {
    return upsertRecord(this, filter, data, options);
  }

  /**
   * Update a record or create it if not found (upsert).
   *
   * @deprecated Use `upsert()` instead for better performance and atomicity.
   * This method is kept for backward compatibility but uses upsert internally.
   *
   * @param filter - Conditions to find by
   * @param data - Data to update or create (merged with filter)
   * @returns Promise resolving to updated or created model
   */
  public static async updateOrCreate<
    TModel extends Model = Model,
    TSchema extends ModelSchema = TModel extends Model<infer S> ? S : ModelSchema,
  >(
    this: ChildModel<TModel>,
    filter: Partial<TSchema>,
    data: Partial<TSchema>,
    options?: Record<string, unknown>,
  ): Promise<TModel> {
    // Use upsert internally for better performance
    return await (this as any).upsert(filter, data, options);
  }

  /**
   * Find one and delete a record that matches the filter and return the deleted record.
   *
   * @param filter - Filter conditions
   * @param options - Optional delete options
   * @returns The deleted model instance or null if not found
   *
   * @example
   * ```typescript
   * const deleted = await User.findOneAndDelete({ id: 1 });
   * if (deleted) {
   *   console.log('Deleted user:', deleted.get('name'));
   * }
   * ```
   */
  public static async findOneAndDelete<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    filter: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Promise<TModel | null> {
    return findOneAndDeleteRecord(this, filter, options);
  }

  /**
   * Returns embedded data for sync operations.
   * Excludes internal MongoDB fields and ensures proper date serialization.
   *
   * @returns Embedded data object suitable for syncing
   *
   * @example
   * ```typescript
   * const user = await User.find(1);
   * const embedData = user.embedData;
   * // Returns: { id: 1, name: "Alice", email: "alice@example.com", ... }
   * // Excludes: _id
   * ```
   */
  public get embedData(): Record<string, unknown> {
    return this.self().embed ? this.only(this.self().embed as any) : this.data;
  }

  /**
   * Tear down framework-level registrations attached to this Model class.
   *
   * Called by Warlock's HMR machinery when a model file (or any file in its
   * dependency graph) is reloaded. Removes the event listeners and registry
   * entries the Model installed at module-load time so the reloaded class
   * does not double-register.
   *
   * The `$` prefix marks this as framework-internal — application code should
   * not call this. It is part of the public surface only because the HMR
   * system needs to invoke it from outside the Model class.
   *
   * @internal
   */
  public static $cleanup() {
    cleanupModelEvents(this);
  }

  /**
   * Accesses the event emitter dedicated to this model constructor.
   *
   * Each model subclass gets its own isolated event emitter, allowing you to
   * register lifecycle hooks that only apply to that specific model.
   *
   * @returns The ModelEvents instance for this model constructor
   *
   * @example
   * ```typescript
   * User.events().onSaving((user) => {
   *   console.log("User is being saved:", user);
   * });
   * ```
   */
  public static events<TModel extends Model = Model>(
    this: ChildModel<TModel>,
  ): ModelEvents<TModel> {
    return getModelEvents<TModel>(this);
  }

  /**
   * Registers an event listener for this model constructor.
   *
   * Convenience shorthand for `Model.events().on(...)`.
   *
   * @param event - The event name (e.g., "saving", "created")
   * @param listener - The callback to invoke when the event fires
   * @returns An unsubscribe function
   *
   * @example
   * ```typescript
   * const unsubscribe = User.on("saving", (user) => {
   *   console.log("Saving user:", user);
   * });
   * ```
   */
  public static on<TModel extends Model = Model, TContext = unknown>(
    this: ChildModel<TModel>,
    event: ModelEventName,
    listener: ModelEventListener<TModel, TContext>,
  ): () => void {
    return onStaticEvent<TModel, TContext>(this, event, listener);
  }

  /**
   * Registers a one-time event listener for this model constructor.
   *
   * The listener will automatically unsubscribe after its first invocation.
   * Convenience shorthand for `Model.events().once(...)`.
   *
   * @param event - The event name (e.g., "saving", "created")
   * @param listener - The callback to invoke when the event fires
   * @returns An unsubscribe function
   *
   * @example
   * ```typescript
   * User.once("created", (user) => {
   *   console.log("First user created:", user);
   * });
   * ```
   */
  public static once<TModel extends Model = Model, TContext = unknown>(
    this: ChildModel<TModel>,
    event: ModelEventName,
    listener: ModelEventListener<TModel, TContext>,
  ): () => void {
    return onceStaticEvent<TModel, TContext>(this, event, listener);
  }

  /**
   * Removes an event listener from this model constructor.
   *
   * Convenience shorthand for `Model.events().off(...)`.
   *
   * @param event - The event name
   * @param listener - The callback to remove
   *
   * @example
   * ```typescript
   * const listener = (user) => console.log(user);
   * User.on("saving", listener);
   * User.off("saving", listener);
   * ```
   */
  public static off<TModel extends Model = Model, TContext = unknown>(
    this: ChildModel<TModel>,
    event: ModelEventName,
    listener: ModelEventListener<TModel, TContext>,
  ): void {
    offStaticEvent<TModel, TContext>(this, event, listener);
  }

  /**
   * Accesses the global event emitter shared by all model instances.
   *
   * Use this for cross-cutting concerns like auditing, logging, or injecting
   * common fields (e.g., `createdBy`, `updatedBy`) across all models.
   *
   * @returns The global ModelEvents instance
   *
   * @example
   * ```typescript
   * Model.globalEvents().onSaving((model) => {
   *   model.set("updatedAt", new Date());
   * });
   * ```
   */
  public static globalEvents(): ModelEvents<Model> {
    return getGlobalEvents();
  }

  /**
   * Replace the model's data entirely.
   *
   * Used internally by the writer after validation to update the model
   * with validated/casted data.
   *
   * **Warning:** This replaces all data and updates the dirty tracker.
   * Use with caution in application code.
   *
   * @param data - New data to replace current data
   *
   * @example
   * ```typescript
   * // Internal usage by writer
   * model.replaceData(validatedData);
   * ```
   */
  public replaceData(data: Record<string, unknown>): void {
    replaceModelData(this, data);
  }

  /**
   * Save the model to the database.
   *
   * Performs insert if `isNew === true`, otherwise performs update.
   * Automatically validates, casts, generates IDs, and emits lifecycle events.
   *
   * **Features:**
   * - Validation via @warlock.js/seal schema
   * - Data casting (string → number, etc.)
   * - ID generation (NoSQL only)
   * - Partial updates (only changed fields)
   * - Lifecycle events (validating, saving, created/updated, saved)
   *
   * @param data - Optional data to merge before saving
   * @param options - Save options
   * @returns The model instance for method chaining
   *
   * @throws {ValidationError} If validation fails
   * @throws {Error} If database operation fails
   *
   * @example
   * ```typescript
   * // Simple save
   * const user = new User({ name: "Alice" });
   * await user.save();
   *
   * // Merge data before saving
   * await user.save({ age: 31, email: "alice@example.com" });
   *
   * // Silent save (no events)
   * await user.save(null, { skipEvents: true });
   *
   * // Skip validation
   * await user.save(null, { skipValidation: true });
   *
   * // Method chaining
   * await user.set("name", "Bob").save();
   * ```
   */
  public async save(options?: WriterOptions & { merge?: Partial<TSchema> }): Promise<this> {
    return saveModel(this as any, options) as Promise<this>;
  }

  /**
   * Serialize the model data for storage in the database.
   *
   * Uses the driver's `serialize` to apply driver-specific type transformations
   * (e.g. Date → ISO string, BigInt → string for Postgres).
   *
   * **Not** the same as `toSnapshot` — this is a DB write concern, not a cache concern.
   */
  public serialize() {
    return serializeModel(this);
  }

  /**
   * Produce a plain-object snapshot of this model suitable for cache storage.
   *
   * - `data`: The model's own fields as plain JS values (objects and arrays stay objects and
   *   arrays; Dates become ISO strings and are listed in `dates`; BigInt and ObjectId become strings).
   * - `relations`: Each entry in `loadedRelations` recursively snapshotted via `toSnapshot`.
   *   A relation that was loaded but resolved to `null` is stored as `null` (not omitted),
   *   so that `fromSnapshot` can distinguish "loaded + null" from "never loaded".
   *
   * Use `Model.fromSnapshot(snapshot)` to reconstruct.
   *
   * @example
   * ```typescript
   * await cache.set(key, chat.toSnapshot());
   * ```
   */
  public toSnapshot(): ModelSnapshot {
    return modelToSnapshot(this);
  }

  /**
   * Reconstruct a model instance (with relations) from a cache snapshot.
   *
   * Counterpart to `toSnapshot`. Applies driver deserialization, restores Dates, parses object and array columns that an
   * older snapshot stored as JSON text,
   * and recursively hydrates any nested relation snapshots via `RelationHydrator`.
   *
   * @example
   * ```typescript
   * const snapshot = await cache.get(key);
   * const chat = Chat.fromSnapshot(snapshot);
   * chat.unit; // Unit model instance, fully hydrated
   * ```
   */
  public static fromSnapshot<TModel extends Model>(
    this: ChildModel<TModel>,
    snapshot: ModelSnapshot,
  ): TModel {
    return modelFromSnapshot(this, snapshot);
  }

  /**
   * Create a model instance from raw data (no relations).
   *
   * This is the data-only hydration path, used by the query builder when
   * converting a raw DB row into a model instance. Relations are NOT restored
   * here — use `fromSnapshot` when restoring from a cache snapshot that
   * includes relation data.
   *
   * @example
   * ```typescript
   * // Query builder internals:
   * const user = User.hydrate(rawRow);
   * ```
   *
   * A caller hydrating a whole result set passes the model's driver as the
   * second argument, so it is resolved once for the set instead of per row.
   */
  public static hydrate<TModel extends Model = Model>(
    this: ChildModel<TModel>,
    data: Record<string, unknown>,
    driver?: DriverContract,
  ): TModel {
    return hydrateModel(this, data, driver);
  }

  /**
   * Convert the model into JSON
   */
  public toJSON() {
    return modelToJSON(this);
  }

  /**
   * A typed, read-only copy of the model's data, without the `hidden` fields.
   *
   * Unlike `toJSON()` it ignores `resource`, `resourceColumns` and
   * `toJsonColumns`, and its type is the model's schema, so it can feed a
   * resource or a presenter with exact types. Dates stay `Date`.
   *
   * @example
   * ```typescript
   * const snapshot = user.toDataSnapshot();
   * snapshot.createdAt; // Date
   * ```
   */
  public toDataSnapshot(): ModelDataSnapshot<TSchema> {
    return modelToDataSnapshot(this) as ModelDataSnapshot<TSchema>;
  }

  /**
   * The request schema of this model: its schema without the fields marked
   * `.internal()`, which only the server sets.
   *
   * Chain `pick()`, `without()` and `partial()` to shape it; they keep the
   * inferred types.
   *
   * @example
   * ```typescript
   * const createPostSchema = Post.requestSchema().pick("title", "body");
   * const updatePostSchema = Post.requestSchema().partial();
   * ```
   */
  public static requestSchema<TShape extends Schema>(this: {
    schema?: ObjectValidator<TShape>;
    name: string;
  }): ObjectValidator<Omit<TShape, InternalKeys<TShape>>> {
    if (!this.schema) {
      throw new Error(`Model "${this.name}" has no static schema to derive a request schema from.`);
    }

    return this.schema.withoutInternal();
  }
}
