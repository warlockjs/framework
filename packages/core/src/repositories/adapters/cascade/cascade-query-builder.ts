import type {
  QueryBuilderContract as CascadeQueryBuilderContract,
  Model,
} from "@warlock.js/cascade";
import type {
  AggregateExpressions,
  ChunkCallback,
  CursorPaginationOptions,
  CursorPaginationResult,
  FilterOptions,
  FilterRules,
  GroupByFields,
  PaginationResult,
  QueryBuilderContract,
  WhereOperator,
} from "../../contracts";
import { FilterApplicator } from "./filter-applicator";

/** One recorded call on the wrapped query: method name and arguments. */
type RecordedCall = [method: string, args: any[]];

/** Methods that add a condition (`where*`, `orWhere*`, `has`, `doesntHave`, …). */
const conditionMethod = /where|ha(s|ve)/i;

/**
 * Run a condition callback once and record what it calls on the wrapped query,
 * so the calls can be replayed inside the group the driver builds (now, or each
 * time the query is compiled).
 */
function recordCalls(callback: (query: any) => void): RecordedCall[] {
  const calls: RecordedCall[] = [];
  const recorder: any = new Proxy(
    {},
    {
      get: (_target, method) => {
        // Not a thenable: awaiting the recorder must not record a call.
        if (typeof method !== "string" || method === "then") return undefined;

        return (...args: any[]) => {
          calls.push([method, args]);
          return recorder;
        };
      },
    },
  );

  callback(new CascadeQueryBuilder<any>(recorder));

  return calls;
}

function replayCalls(query: any, calls: RecordedCall[]): void {
  for (const [method, args] of calls) {
    query[method](...args);
  }
}

/**
 * Cascade query builder wrapper
 * Wraps Cascade-Next's ModelAggregate to implement QueryBuilderContract
 *
 * @template T - The model instance type
 */
export class CascadeQueryBuilder<T extends Model> implements QueryBuilderContract<T> {
  /** Orders added through this builder, see `groupBy`. */
  private orders: Array<[field: string, direction: "asc" | "desc"]> = [];

  /**
   * Constructor
   * @param query - Cascade-Next QueryBuilder instance
   */
  public constructor(private query: CascadeQueryBuilderContract<T>) {}

  // ============================================================================
  // WHERE CLAUSES
  // ============================================================================

  /**
   * {@inheritDoc QueryBuilderContract.where}
   */
  public where(field: string, value: any): this;
  public where(field: string, operator: WhereOperator, value: any): this;
  public where(callback: (query: this) => void): this;
  public where(conditions: Record<string, any>): this;
  public where(
    fieldOrConditionsOrCallback: string | Record<string, any> | ((query: this) => void),
    operatorOrValue?: WhereOperator | any,
    value?: any,
  ): this {
    if (typeof fieldOrConditionsOrCallback === "function") {
      // Callback
      this.whereGroup(fieldOrConditionsOrCallback as (query: this) => void);
    } else if (typeof fieldOrConditionsOrCallback === "object") {
      // Object conditions
      this.query.where(fieldOrConditionsOrCallback);
    } else if (value !== undefined) {
      // Field, operator, value
      this.query.where(fieldOrConditionsOrCallback, operatorOrValue, value);
    } else {
      // Field, value
      this.query.where(fieldOrConditionsOrCallback, operatorOrValue);
    }

    return this;
  }

  /**
   * Add the callback's conditions as one group, `AND (<group>)`, so an `orWhere`
   * inside it cannot escape the conditions added before it.
   *
   * Anything else the callback calls (`orderBy`, `limit`, `with`, …) applies to
   * the query itself: a group holds conditions only.
   *
   * @returns Whether the callback added a condition
   */
  public whereGroup(callback: (query: this) => void): boolean {
    const calls = recordCalls(callback);
    const conditions = calls.filter(([method]) => conditionMethod.test(method));

    if (conditions.length > 0) {
      this.query.where((group: any) => replayCalls(group, conditions));
    }

    replayCalls(
      this.query,
      calls.filter(([method]) => !conditionMethod.test(method)),
    );

    return conditions.length > 0;
  }

  /**
   * Pretty display the query in terminal
   */
  public pretty() {
    return this.query.pretty();
  }

  /**
   * {@inheritDoc QueryBuilderContract.orWhere}
   */
  public orWhere(field: string, value: any): this;
  public orWhere(field: string, operator: WhereOperator, value: any): this;
  public orWhere(conditions: Record<string, any>): this;
  public orWhere(
    fieldOrConditions: string | Record<string, any>,
    operatorOrValue?: WhereOperator | any,
    value?: any,
  ): this {
    if (typeof fieldOrConditions === "object") {
      this.query.orWhere(fieldOrConditions);
    } else if (value !== undefined) {
      this.query.orWhere(fieldOrConditions, operatorOrValue, value);
    } else {
      this.query.orWhere(fieldOrConditions, operatorOrValue);
    }

    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.whereIn}
   */
  public whereIn(field: string, values: any[]): this {
    this.query.whereIn(field, values);
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.whereNotIn}
   */
  public whereNotIn(field: string, values: any[]): this {
    this.query.whereNotIn(field, values);
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.whereNull}
   */
  public whereNull(field: string): this {
    this.query.whereNull(field);
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.whereNotNull}
   */
  public whereNotNull(field: string): this {
    this.query.whereNotNull(field);
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.whereBetween}
   */
  public whereBetween(field: string, range: [any, any]): this {
    this.query.whereBetween(field, range);
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.whereLike}
   */
  public whereLike(field: string, pattern: string): this {
    this.query.whereLike(field, pattern);
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.similarTo}
   */
  public similarTo(column: string, embedding: number[], alias?: string): this {
    this.query.similarTo(column, embedding, alias);
    return this;
  }

  // ============================================================================
  // SELECT / PROJECTION
  // ============================================================================

  /**
   * {@inheritDoc QueryBuilderContract.select}
   */
  public select(fields: string[]): this;
  public select(...fields: string[]): this;
  public select(...fields: any[]): this {
    if (Array.isArray(fields[0])) {
      this.query.select(fields[0]);
    } else {
      this.query.select(fields);
    }
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.deselect}
   */
  public deselect(fields: string[]): this;
  public deselect(...fields: string[]): this;
  public deselect(...fields: any[]): this {
    if (Array.isArray(fields[0])) {
      this.query.deselect(fields[0]);
    } else {
      this.query.deselect(fields);
    }
    return this;
  }

  // ============================================================================
  // ORDERING
  // ============================================================================

  /**
   * {@inheritDoc QueryBuilderContract.orderBy}
   */
  public orderBy(field: string, direction: "asc" | "desc" = "asc"): this {
    this.orders.push([field, direction]);
    this.query.orderBy(field, direction);
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.sortBy}
   */
  public sortBy(orderBy: Record<string, "asc" | "desc">): this {
    // Apply each order clause individually
    for (const [field, direction] of Object.entries(orderBy)) {
      this.orderBy(field, direction);
    }
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.random}
   */
  public random(limit: number): this {
    this.query.orderByRandom(limit);
    return this;
  }

  // ============================================================================
  // LIMITING
  // ============================================================================

  /**
   * {@inheritDoc QueryBuilderContract.limit}
   */
  public limit(limit: number): this {
    this.query.limit(limit);
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.offset}
   */
  public offset(offset: number): this {
    this.query.offset(offset);
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.skip}
   */
  public skip(count: number): this {
    return this.offset(count);
  }

  // ============================================================================
  // FILTERING (Repository-specific)
  // ============================================================================

  /**
   * {@inheritDoc QueryBuilderContract.applyFilters}
   */
  public applyFilters(filters: FilterRules<this>, data: any, options: FilterOptions): this {
    const applicator = new FilterApplicator();
    applicator.apply(this.query as any, filters, data, options);
    return this;
  }

  // ============================================================================
  // EXECUTION
  // ============================================================================

  /**
   * {@inheritDoc QueryBuilderContract.get}
   */
  public async get(): Promise<T[]> {
    return this.query.get();
  }

  /**
   * {@inheritDoc QueryBuilderContract.first}
   */
  public async first(): Promise<T | null> {
    return this.query.first();
  }

  /**
   * {@inheritDoc QueryBuilderContract.count}
   */
  public async count(): Promise<number> {
    return this.query.count();
  }

  /**
   * {@inheritDoc QueryBuilderContract.sum}
   */
  public async sum(field: string): Promise<number> {
    return this.query.sum(field);
  }

  /**
   * {@inheritDoc QueryBuilderContract.avg}
   */
  public async avg(field: string): Promise<number | null> {
    return this.query.avg(field);
  }

  /**
   * {@inheritDoc QueryBuilderContract.min}
   */
  public async min(field: string): Promise<number | null> {
    return this.query.min(field);
  }

  /**
   * {@inheritDoc QueryBuilderContract.max}
   */
  public async max(field: string): Promise<number | null> {
    return this.query.max(field);
  }

  /**
   * {@inheritDoc QueryBuilderContract.groupBy}
   *
   * An order added before the grouping sorts the records, which MongoDB forgets
   * once it groups them. One that names a grouped field or an aggregate alias is
   * added again after the grouping, so it sorts the resulting rows on every driver.
   */
  public async groupBy<R = Record<string, unknown>>(
    fields: GroupByFields,
    aggregates: AggregateExpressions,
  ): Promise<R[]> {
    const query = this.query.groupBy(fields, aggregates);
    const columns = new Set<string>(Object.keys(aggregates));

    for (const field of Array.isArray(fields) ? fields : [fields]) {
      for (const column of typeof field === "string" ? [field] : Object.keys(field)) {
        columns.add(column);
      }
    }

    for (const [field, direction] of this.orders) {
      if (columns.has(field)) {
        query.orderBy(field, direction);
      }
    }

    return query.get<R>();
  }

  /**
   * {@inheritDoc QueryBuilderContract.aggregate}
   *
   * Whole-set aggregation: groups with no group key so every matching record
   * falls into a single group, then returns that one summary row.
   */
  public async aggregate<R = Record<string, unknown>>(
    aggregates: AggregateExpressions,
  ): Promise<R | null> {
    const rows = await this.query.groupBy([], aggregates).get<R>();
    return rows[0] ?? null;
  }

  /**
   * {@inheritDoc QueryBuilderContract.paginate}
   */
  public async paginate(page: number, limit: number): Promise<PaginationResult<T>> {
    const result = await this.query.paginate({ limit, page });

    // Convert Cascade-Next pagination to repository format
    return {
      data: result.data,
      pagination: {
        ...result.pagination,
        result: result.data.length,
      },
    };
  }

  /**
   * {@inheritDoc QueryBuilderContract.cursorPaginate}
   *
   * NOTE: This method is a pure executor.
   * The caller (e.g. RepositoryManager._listImpl) is responsible for applying
   * the cursor WHERE condition and ORDER BY BEFORE calling this method,
   * so that the cursor column is always the primary sort key.
   *
   * For a forward page (`direction: "next"`) the caller sorts ASC and filters
   * `> cursor`, so the rows already arrive in ascending cursor order.
   *
   * For a backward page (`direction: "prev"`) the caller sorts DESC and filters
   * `< cursor`, so rows arrive in DESCENDING order. We re-reverse the trimmed
   * page back to ascending so callers always receive a page in the same
   * (ascending) order regardless of direction, and we derive the next/prev
   * cursors from the page boundaries accordingly.
   */
  public async cursorPaginate(
    options: CursorPaginationOptions,
  ): Promise<CursorPaginationResult<T>> {
    const { limit, cursorColumn = "id", direction = "next" } = options;

    // Fetch limit + 1 to detect whether more pages exist in the scan direction.
    this.limit(limit + 1);

    const results = await this.get();
    const hasMore = results.length > limit;

    // Drop the extra record used for the hasMore check. It always sits at the
    // tail because the caller ordered the scan so the next-to-fetch row is last.
    const trimmed = hasMore ? results.slice(0, limit) : results;

    const cursorOf = (record: T | undefined): string | number | undefined =>
      record === undefined ? undefined : ((record as any)[cursorColumn] as string | number);

    if (direction === "prev") {
      // Scan came back DESC; present it ascending.
      const documents = [...trimmed].reverse();
      const first = documents[0];
      const last = documents[documents.length - 1];

      return {
        data: documents,
        pagination: {
          limit,
          result: documents.length,
          hasMore,
          // Going further back is only possible when the backward scan saw more
          // rows than this page; the boundary is this page's first (smallest) row.
          prevCursor: hasMore ? cursorOf(first) : undefined,
          // Going forward always resumes after this page's last (largest) row.
          nextCursor: cursorOf(last),
        },
      };
    }

    // Forward page — rows already ascending.
    const documents = trimmed;
    const first = documents[0];
    const last = documents[documents.length - 1];

    return {
      data: documents,
      pagination: {
        limit,
        result: documents.length,
        hasMore,
        // Going forward is only possible when the forward scan saw more rows
        // than this page; the boundary is this page's last (largest) row.
        nextCursor: hasMore ? cursorOf(last) : undefined,
        // Going back resumes before this page's first (smallest) row.
        prevCursor: cursorOf(first),
      },
    };
  }

  /**
   * {@inheritDoc QueryBuilderContract.chunk}
   */
  public async chunk(size: number, callback: ChunkCallback<T>): Promise<void> {
    return this.query.chunk(size, callback);
  }

  // ============================================================================
  // UTILITIES
  // ============================================================================

  /**
   * {@inheritDoc QueryBuilderContract.with}
   */
  public with(relation: string): this {
    this.query.with(relation);
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.joinWith}
   */
  public joinWith(...relations: string[]): this {
    if (this.query.joinWith) {
      this.query.joinWith(...relations);
    } else {
      console.warn(
        "[Repository] joinWith is not supported by the underlying query builder. Falling back to with.",
      );
      for (const relation of relations) {
        this.query.with(relation);
      }
    }
    return this;
  }

  /**
   * {@inheritDoc QueryBuilderContract.clone}
   */
  public clone(): this {
    const cloned = new CascadeQueryBuilder(this.query.clone());

    cloned.orders = [...this.orders];

    return cloned as this;
  }
}
