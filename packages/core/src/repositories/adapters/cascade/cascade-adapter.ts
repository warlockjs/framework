import {
  afterCommit,
  type ChildModel,
  databaseTransactionContext,
  Model,
} from "@warlock.js/cascade";
import type {
  BulkFilter,
  ChunkCallback,
  CursorPaginationOptions,
  CursorPaginationResult,
  PaginationResult,
  QueryBuilderContract,
  RepositoryAdapterContract,
} from "../../contracts";
import { CascadeQueryBuilder } from "./cascade-query-builder";

/** Records loaded and written per `updateMany` batch, unless the call passes `batchSize`. */
export const DEFAULT_UPDATE_MANY_BATCH_SIZE = 500;

/**
 * An object whose entries can filter a query. A class instance with fields of its
 * own passes; an array, or a `Map`, `Set` or `Date` (no fields, so it would match
 * every record), does not.
 */
function isFilterObject(filter: unknown): filter is Record<string, any> {
  if (filter === null || typeof filter !== "object" || Array.isArray(filter)) return false;

  const prototype = Object.getPrototypeOf(filter);

  return (
    prototype === null ||
    Object.getPrototypeOf(prototype) === null ||
    Object.keys(filter).length > 0
  );
}

/** The type of a refused filter; never its value, which may be user data. */
function describeFilter(filter: unknown): string {
  if (filter === null) return "null";
  if (Array.isArray(filter)) return "an array";
  if (typeof filter === "object") return `a ${filter.constructor?.name ?? "object"} instance`;

  return typeof filter;
}

/**
 * Cascade adapter for Cascade-Next ORM
 * Implements RepositoryAdapterContract for @warlock.js/cascade
 *
 * @template T - The model instance type
 */
export class CascadeAdapter<T extends Model<any>> implements RepositoryAdapterContract<T> {
  /**
   * Constructor
   * @param model - Cascade-Next Model class
   */
  public constructor(private model: ChildModel<T>) {}

  // ============================================================================
  // QUERY BUILDING
  // ============================================================================

  /**
   * {@inheritDoc RepositoryAdapterContract.query}
   */
  public query(): QueryBuilderContract<T> {
    return new CascadeQueryBuilder<T>(this.model.query());
  }

  /**
   * Register all events
   */
  public registerEvents(eventsCallback: any): any[] {
    const events: any[] = [];

    const modelEvents = this.model.events();

    // Model events fire INSIDE the transaction, before COMMIT. Clear now (existing
    // behaviour) and again after COMMIT, so a concurrent read that re-cached the
    // old committed row in between does not leave a stale entry behind. Outside a
    // transaction the write is already committed: one clear is enough.
    const handle = (model: any) => {
      eventsCallback(model);

      if (databaseTransactionContext.hasActiveTransaction()) {
        afterCommit(() => eventsCallback(model));
      }
    };

    events.push(
      modelEvents.onCreated(handle),
      modelEvents.onUpdated(handle),
      modelEvents.onDeleted(handle),
      modelEvents.onRestored(handle),
    );

    return events;
  }

  // ============================================================================
  // CRUD OPERATIONS
  // ============================================================================

  /**
   * {@inheritDoc RepositoryAdapterContract.find}
   */
  public async find(id: any): Promise<T | null> {
    return await this.model.find(id);
  }

  /**
   * {@inheritDoc RepositoryAdapterContract.findBy}
   */
  public async findBy(column: string, value: any): Promise<T | null> {
    return (await this.query().where(column, value).first()) as T | null;
  }

  /**
   * {@inheritDoc RepositoryAdapterContract.serializeModel}
   */
  public serializeModel(model: T): any {
    return model.toSnapshot();
  }

  /**
   * {@inheritDoc RepositoryAdapterContract.deserializeModel}
   */
  public deserializeModel(data: any): T {
    return this.model.fromSnapshot(data);
  }

  /**
   * {@inheritDoc RepositoryAdapterContract.resolveRepositoryName}
   */
  public resolveRepositoryName(): string {
    return this.model.table;
  }

  /**
   * {@inheritDoc RepositoryAdapterContract.create}
   */
  public async create(data: any): Promise<T> {
    return this.model.create(data);
  }

  /**
   * {@inheritDoc RepositoryAdapterContract.update}
   */
  public async update(id: any, data: any): Promise<T> {
    const model = id instanceof Model ? id : await this.model.find(id);
    if (!model) {
      throw new Error(`Model not found with id ${id}`);
    }

    await model.save({ merge: data });
    return model as T;
  }

  /**
   * {@inheritDoc RepositoryAdapterContract.delete}
   */
  public async delete(id: any): Promise<void> {
    // Load + destroy so events, delete strategy and repository-cache clearing apply.
    const record = id instanceof Model ? id : await this.model.find(id);

    if (!record) return;

    await record.destroy();
  }

  // ============================================================================
  // BULK OPERATIONS
  // ============================================================================

  /**
   * A query narrowed by a bulk filter. Throws on anything that cannot narrow it,
   * since a filter left out would write to every record.
   */
  private filteredQuery(
    filter: BulkFilter<QueryBuilderContract<T>>,
    method: string,
  ): CascadeQueryBuilder<T> {
    const query = new CascadeQueryBuilder<T>(this.model.query());
    const everyRecord =
      method === "deleteMany"
        ? "Call the repository's deleteAll() to delete every record."
        : "Pass {} to match every record.";

    if (typeof filter === "function") {
      if (!query.whereGroup(filter as (query: QueryBuilderContract<T>) => void)) {
        throw new TypeError(
          `Invalid ${method} filter: the callback added no condition, so it would match every ` +
            `record. Call where() on the query it receives. ${everyRecord}`,
        );
      }

      return query;
    }

    if (!isFilterObject(filter)) {
      throw new TypeError(
        `Invalid ${method} filter: expected an object of column values or a callback that adds ` +
          `conditions. Received ${describeFilter(filter)}. ${everyRecord}`,
      );
    }

    query.where(filter);

    return query;
  }

  /**
   * {@inheritDoc RepositoryAdapterContract.updateMany}
   */
  public async updateMany(
    filter: BulkFilter<QueryBuilderContract<T>>,
    data: any,
    options?: { batchSize?: number },
  ): Promise<number> {
    const batchSize = options?.batchSize ?? DEFAULT_UPDATE_MANY_BATCH_SIZE;

    if (!Number.isInteger(batchSize) || batchSize < 1) {
      throw new TypeError(
        `Invalid updateMany option batchSize: expected a positive integer number of records. ` +
          `Received ${JSON.stringify(batchSize)}.`,
      );
    }

    const query = this.filteredQuery(filter, "updateMany");

    let updated = 0;

    // Process in batches instead of loading the whole result set; each batch
    // is written inside a transaction when the model's driver offers one.
    await query.chunk(batchSize, async (records) => {
      const writeBatch = async () => {
        for (const record of records) {
          await record.save({ merge: data });
        }
      };

      const runInTransaction = (this.model as any).transaction;

      if (typeof runInTransaction === "function") {
        await runInTransaction.call(this.model, writeBatch);
      } else {
        await writeBatch();
      }

      updated += records.length;
    });

    return updated;
  }

  /**
   * {@inheritDoc RepositoryAdapterContract.deleteMany}
   */
  public async deleteMany(filter: BulkFilter<QueryBuilderContract<T>>): Promise<number> {
    // Get matching records
    const records = await this.filteredQuery(filter, "deleteMany").get();

    // Delete each record
    for (const record of records) {
      await record.destroy();
    }

    return records.length;
  }

  // ============================================================================
  // COUNTING
  // ============================================================================

  /**
   * {@inheritDoc RepositoryAdapterContract.count}
   */
  public async count(filter?: BulkFilter<QueryBuilderContract<T>>): Promise<number> {
    return (filter ? this.filteredQuery(filter, "count") : this.query()).count();
  }

  // ============================================================================
  // PAGINATION
  // ============================================================================

  /**
   * {@inheritDoc RepositoryAdapterContract.paginate}
   */
  public async paginate(page: number, limit: number): Promise<PaginationResult<T>> {
    return this.query().paginate(page, limit);
  }

  /**
   * {@inheritDoc RepositoryAdapterContract.cursorPaginate}
   */
  public async cursorPaginate(
    options: CursorPaginationOptions,
  ): Promise<CursorPaginationResult<T>> {
    return this.query().cursorPaginate(options);
  }

  // ============================================================================
  // CHUNKING
  // ============================================================================

  /**
   * {@inheritDoc RepositoryAdapterContract.chunk}
   */
  public async chunk(size: number, callback: ChunkCallback<T>): Promise<void> {
    return this.query().chunk(size, callback);
  }

  // ============================================================================
  // MODEL CREATION
  // ============================================================================

  /**
   * {@inheritDoc RepositoryAdapterContract.createModel}
   */
  public createModel(data: any): T {
    return new (this.model as any)(data) as T;
  }
}
