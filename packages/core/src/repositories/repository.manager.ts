import { randomUUID } from "node:crypto";
import { cache, type CacheKey, type CacheDriver } from "@warlock.js/cache";
import { log } from "@warlock.js/logger";
import { config } from "../config";
import { requestContext } from "../http/context/request-context";
import { CascadeAdapter } from "./adapters/cascade";
import type {
  AggregateExpressions,
  AllRepositoryOptions,
  BulkFilter,
  ChunkCallback,
  CursorPaginationResult,
  FilterRules,
  GroupByFields,
  PaginationResult,
  QueryBuilderContract,
  RepositoryAdapterContract,
  RepositoryOptions,
  SaveMode,
  TypedAllRepositoryOptions,
  TypedRepositoryOptions,
  TypedRepositoryOptionsWithCursor,
  TypedRepositoryOptionsWithPages,
} from "./contracts";

/**
 * Base repository manager class
 * Provides ORM-agnostic data access layer with support for listing, filtering,
 * caching, pagination, and CRUD operations
 *
 * @template T - The type of records managed by this repository
 *
 * @example
 * // Extend with source
 * class UserRepository extends RepositoryManager<User> {
 *   protected source = User;
 *   protected filterBy = { email: "=", role: ["in", "role"] };
 * }
 *
 * @example
 * // Direct instantiation with adapter
 * const userRepo = new RepositoryManager<User>(new PrismaAdapter(prisma.user));
 */
export class RepositoryManager<T = unknown, F = Record<string, any>> {
  /**
   * Adapter instance (lazy-loaded)
   * @private
   */
  protected _adapter?: RepositoryAdapterContract<T>;

  /**
   * Data source reference (Model, Prisma client, table name, etc.)
   * Used by createDefaultAdapter to instantiate the appropriate adapter
   * @protected
   */
  protected source?: any;

  // ============================================================================
  // CONFIGURATION PROPERTIES
  // ============================================================================

  /**
   * Filter definitions
   * Maps filter keys to filter rules
   * @protected
   */
  protected filterBy: FilterRules = {};

  /**
   * Columns a client may sort by (`orderBy` / `sortBy` / `cursorColumn`) when the
   * options come from a request. `id` and the declared `filterBy` keys are always
   * allowed; anything else is ignored. When a requested `orderBy` names a column
   * that is not listed, the whole `orderBy` is dropped (never partially applied),
   * the default `orderBy` (if any) applies instead, and a warning (once per
   * dropped column set) names the column(s): add them here to allow sorting by them.
   *
   * This only restricts what a caller may ask for. A default `orderBy` written in
   * code (`defaultOptions`) or in config (`repository.defaultOptions`) is trusted
   * and always applied, whether or not its columns are listed here.
   * @protected
   */
  protected sortable: string[] = [];

  /**
   * Columns a client may request through `select`. Empty by default: a client
   * `select` is ignored unless the repository whitelists the columns here.
   * @protected
   */
  protected selectable: string[] = [];

  /**
   * Hard cap on `limit` / `perPage` for every list, all and cursor query.
   * @default 100
   * @protected
   */
  protected maxPerPage = 100;

  /**
   * Whether the current request may switch pagination off with `paginate=false`
   * on `list()` / `listActive()` / `listCached()`. Off by default: a
   * `paginate: false` the request sent is ignored (with a one-time warning) and
   * the list stays paginated, at most `maxPerPage` rows per page.
   *
   * Only request input is restricted. `paginate: false` from server code (a
   * value the current request did not send, or any call outside a request) and
   * from `defaultOptions` / `repository.defaultOptions` works as before.
   *
   * App-wide default: `repository.allowClientUnpaginated` in config, read
   * when a list runs (so a repository created before the config loaded still
   * follows it). A value set on the repository wins.
   * @default false
   * @protected
   */
  protected allowClientUnpaginated?: boolean;

  /**
   * Get adapter instance (lazy-loaded)
   * Resolution order:
   * 1. Use injected adapter from constructor
   * 2. Use config-based resolver if available
   * 3. Use createDefaultAdapter
   *
   * @returns Adapter instance
   * @protected
   */
  protected get adapter(): RepositoryAdapterContract<T> {
    if (this._adapter) {
      return this._adapter;
    }

    // Try config-based resolver
    const resolver = config.key("repository.adapterResolver");

    if (resolver) {
      this._adapter = resolver(this);
    } else {
      this._adapter = config.get("repository.defaultAdapter") || this.createDefaultAdapter();
    }

    // Adapter is guaranteed to be set at this point
    return this._adapter!;
  }

  /**
   * Default repository options
   * @protected
   */
  protected defaultOptions: Partial<RepositoryOptions> =
    config.get("repository.defaultOptions") || {};

  /**
   * Simple select columns (used with simple filter)
   * @protected
   */
  protected simpleSelectColumns: string[] = [];

  /**
   * Active column name
   * @default "isActive"
   * @protected
   */
  protected isActiveColumn?: string;

  /**
   * Active column value
   * @default true
   * @protected
   */
  protected isActiveValue?: any;

  /**
   * Repository name (for events)
   * @protected
   */
  protected name?: string;

  /**
   * Whether caching is enabled
   * @default true
   * @protected
   */
  protected isCacheable = config.get("repository.isCacheable") ?? true;

  /**
   * How a write invalidates this repository's cache. `"namespace"` (default)
   * removes every key under the repository's prefix, which scans the key space
   * on drivers such as Redis. `"generation"` keys entries under a generation
   * id and invalidates by replacing that id: a constant number of round trips
   * per write, one extra read per cache lookup.
   * @default "namespace"
   * @protected
   */
  protected cacheInvalidation: "namespace" | "generation" =
    config.get("repository.cacheInvalidation") ?? "namespace";

  /**
   * Lifetime of entries written in `"generation"` mode, so entries of replaced
   * generations expire on their own (also on drivers without a default TTL).
   * @default "1d"
   * @protected
   */
  protected cacheGenerationTtl: number | string =
    config.get("repository.cacheGenerationTtl") ?? "1d";

  /**
   * Cache driver instance
   * @protected
   */
  protected cacheDriver: CacheDriver<any, any> = config.get("repository.cacheDriver") || cache;

  /**
   * List of all events callbacks
   */
  protected eventsCallbacks: any[] = [];

  /**
   * Constructor
   * @param adapter - Optional adapter instance for direct injection
   */
  public constructor(adapter?: RepositoryAdapterContract<T>) {
    if (adapter) {
      this._adapter = adapter;
    }

    // Wait for constructor to finish and all properties are properly registered
    // specially for adapter to get instanciated
    setTimeout(() => {
      this.registerEvents();
    }, 0);
  }

  /**
   * Register events
   */
  public registerEvents() {
    // Scheduled via setTimeout(0) in the constructor, so this runs detached:
    // the adapter getter (or its event wiring) can throw and there is no caller
    // to catch it. Guard the whole body so a registration failure is logged
    // instead of surfacing as an uncaught exception that crashes the process.
    try {
      this.eventsCallbacks.push(
        ...this.adapter.registerEvents((source: any) => {
          // this.clearCache({ id: source.id });
          this.clearCache().catch((error) => {
            console.error("[Repository] cache invalidation failed", error);
          });
        }),
      );
    } catch (error) {
      console.error(`[Repository] Failed to register events:`, error);
    }
  }

  /**
   * Unregister events
   */
  public cleanuEvents() {
    this.eventsCallbacks.forEach((callback) => {
      callback();
    });
    this.eventsCallbacks = [];
  }

  /**
   * Create default adapter instance
   * Override this method to provide custom adapter creation logic
   *
   * @returns Adapter instance
   * @throws Error if no source is configured
   * @protected
   */
  protected createDefaultAdapter(): RepositoryAdapterContract<T> {
    if (!this.source) {
      throw new Error(
        "No adapter or source configured. Either pass an adapter to the constructor, " +
          "set the 'source' property, or configure 'repository.adapterResolver' in config.",
      );
    }

    // Default: assume source is a Cascade Model
    if (typeof this.source === "function") {
      // Lazy import to avoid circular dependencies
      return new CascadeAdapter(this.source) as unknown as RepositoryAdapterContract<T>;
    }

    throw new Error(
      "Cannot create default adapter for this source type. " +
        "Please provide an adapter or configure repository.adapterResolver.",
    );
  }

  // ============================================================================
  // UTILITY METHODS
  // ============================================================================

  /**
   * Get repository name
   * @returns Repository name
   * @public
   */
  public getName(): string {
    if (this.name) {
      return this.name;
    }

    // Try to get collection name from source
    this.name = this.adapter.resolveRepositoryName() || "unknown";

    return this.name;
  }

  /**
   * Get is active column
   */
  protected getIsActiveColumn(): string {
    return this.isActiveColumn || config.key("repository.isActiveColumn") || "isActive";
  }

  /**
   * Get is active value
   */
  protected getIsActiveValue(): any {
    return this.isActiveValue ?? config.key("repository.isActiveValue") ?? true;
  }

  /**
   * Create new query builder instance
   * @returns Query builder
   * @public
   */
  public newQuery() {
    return this.adapter.query();
  }

  /**
   * Create new model instance
   * @param data - Model data
   * @returns Model instance
   * @public
   */
  public newModel(data?: any): T {
    return this.adapter.createModel(data);
  }

  /**
   * Get active filter object
   * @returns Filter object for active records
   * @protected
   */
  protected getIsActiveFilter() {
    return {
      [this.getIsActiveColumn()]: this.getIsActiveValue(),
    };
  }

  /**
   * Attach the active scope to the options. It travels under its own key (after
   * the caller's options, so it can't be overridden) and is applied as a real
   * `where` by `applyOptionsToQuery`, independent of `filterBy`.
   */
  protected withActive<O extends object>(options?: O): O & { activeScope: Record<string, any> } {
    return { ...(options as O), activeScope: this.getIsActiveFilter() };
  }

  // ============================================================================
  // FINDING METHODS
  // ============================================================================

  /**
   * Find a record by ID
   * @param id - Record ID or model instance
   * @returns Promise resolving to record or null
   * @public
   */
  public async find(id: string | number | T): Promise<T | null> {
    return this.adapter.find(id);
  }

  /**
   * Find a record by column value
   * @param column - Column name
   * @param value - Value to search for
   * @returns Promise resolving to record or null
   * @public
   */
  public async findBy(column: string, value: any): Promise<T | null> {
    return this.adapter.findBy(column, value);
  }

  /**
   * Find active record by ID
   * @param id - Record ID or model instance
   * @returns Promise resolving to active record or null
   * @public
   */
  public async findActive(id: string | number | T): Promise<T | null> {
    return this.newQuery()
      .where({
        id,
        ...this.getIsActiveFilter(),
      })
      .first();
  }

  /**
   * Find active record by column value
   * @param column - Column name
   * @param value - Value to search for
   * @returns Promise resolving to active record or null
   * @public
   */
  public async findByActive(column: string, value: any): Promise<T | null> {
    return this.newQuery()
      .where({
        [column]: value,
        ...this.getIsActiveFilter(),
      })
      .first();
  }

  /**
   * Get first record matching options
   * @param options - Repository options
   * @returns Promise resolving to first record or null
   * @public
   */
  public async first(options?: TypedRepositoryOptions<F>): Promise<T | null> {
    const query = this.newQuery();
    const opts = this.prepareOptions(options);

    this.applyOptionsToQuery(query, opts);
    this.applyLookupFilters(query, opts);

    return query.limit(1).first();
  }

  /**
   * Get id by the given filter
   */
  public async firstId(options?: TypedRepositoryOptions<F>): Promise<string | number | undefined> {
    const record = await this.first(options);
    return (record as any)?.id;
  }

  /**
   * Get first active id
   */
  public async firstActiveId(
    options?: TypedRepositoryOptions<F>,
  ): Promise<string | number | undefined> {
    const record = await this.firstActive(options);
    return (record as any)?.id;
  }

  /**
   * Get first cached id
   */
  public async firstCachedId(
    options?: TypedRepositoryOptions<F>,
  ): Promise<string | number | undefined> {
    const record = await this.firstCached(options);
    return (record as any)?.id;
  }

  /**
   * Get first active cached id
   */
  public async firstActiveCachedId(
    options?: TypedRepositoryOptions<F>,
  ): Promise<string | number | undefined> {
    const record = await this.firstActiveCached(options);
    return (record as any)?.id;
  }

  /**
   * Get first uuid
   */
  public async firstUuid(options?: TypedRepositoryOptions<F>): Promise<string | undefined> {
    const record = await this.first(options);
    return (record as any)?.uuid;
  }

  /**
   * Get first active uuid
   */
  public async firstActiveUuid(options?: TypedRepositoryOptions<F>): Promise<string | undefined> {
    const record = await this.firstActive(options);
    return (record as any)?.uuid;
  }

  /**
   * Get first cached uuid
   */
  public async firstCachedUuid(options?: TypedRepositoryOptions<F>): Promise<string | undefined> {
    const record = await this.firstCached(options);
    return (record as any)?.uuid;
  }

  /**
   * Get first active cached uuid
   */
  public async firstActiveCachedUuid(
    options?: TypedRepositoryOptions<F>,
  ): Promise<string | undefined> {
    const record = await this.firstActiveCached(options);
    return (record as any)?.uuid;
  }

  /**
   * Get first cached record
   */
  public async firstCached(options?: TypedRepositoryOptions<F>): Promise<T | null> {
    const results = await this.allCached({
      ...options,
      limit: 1,
    } as TypedAllRepositoryOptions<F>);

    return results[0] || null;
  }

  /**
   * Get first active record
   * @param options - Repository options
   * @returns Promise resolving to first active record or null
   * @public
   */
  public async firstActive(options?: TypedRepositoryOptions<F>): Promise<T | null> {
    return this.first({
      ...this.withActive(options),
    } as TypedRepositoryOptions<F>);
  }

  /**
   * Get first active cached record
   * @param options - Repository options
   * @returns Promise resolving to first active cached record or null
   * @public
   */
  public async firstActiveCached(options?: TypedRepositoryOptions<F>): Promise<T | null> {
    return this.firstCached({
      ...this.withActive(options),
    } as TypedRepositoryOptions<F>);
  }

  /**
   * Get last record matching options
   * @param options - Repository options
   * @returns Promise resolving to last record or null
   * @public
   */
  public async last(options?: TypedRepositoryOptions<F>): Promise<T | null> {
    return this.first({
      orderBy: {
        id: "desc",
      },
      ...options,
    } as TypedRepositoryOptions<F>);
  }

  /**
   * Get last cached record
   */
  public async lastCached(options?: TypedRepositoryOptions<F>): Promise<T | null> {
    const results = await this.allCached(
      this.asTypedAll({
        ...options,
        limit: 1,
        orderBy: { id: "desc" },
      }),
    );

    return results[0] || null;
  }

  /**
   * Get last active record
   * @param options - Repository options
   * @returns Promise resolving to last active record or null
   * @public
   */
  public async lastActive(options?: TypedRepositoryOptions<F>): Promise<T | null> {
    return this.last({
      ...this.withActive(options),
    } as TypedRepositoryOptions<F>);
  }

  /**
   * Get last active cached record
   * @param options - Repository options
   * @returns Promise resolving to last active cached record or null
   * @public
   */
  public async lastActiveCached(options?: TypedRepositoryOptions<F>): Promise<T | null> {
    return this.lastCached({
      ...this.withActive(options),
    } as TypedRepositoryOptions<F>);
  }

  // ============================================================================
  // LISTING METHODS
  // ============================================================================

  /**
   * List records with pagination
   * Supports both traditional page-based and cursor-based pagination
   *
   * @param options - Repository options
   * @returns Promise resolving to pagination result
   *
   * @example
   * // Traditional pagination (default)
   * const result = await repo.list({ page: 2, limit: 10 });
   *
   * @example
   * // Cursor pagination
   * const result = await repo.list({
   *   paginationMode: "cursor",
   *   limit: 20,
   *   cursor: lastId,
   *   direction: "next"
   * });
   *
   * @public
   */
  public async list(options?: TypedRepositoryOptionsWithPages<F>): Promise<PaginationResult<T>>;
  public async list(
    options: TypedRepositoryOptionsWithCursor<F>,
  ): Promise<CursorPaginationResult<T>>;
  public async list(
    options?: TypedRepositoryOptions<F>,
  ): Promise<PaginationResult<T> | CursorPaginationResult<T>> {
    return this._listImpl(options);
  }

  /**
   * Internal list implementation - no overloads, handles union type
   * @param options - Repository options
   * @returns Promise resolving to pagination result
   * @private
   */
  private async _listImpl(
    options?: RepositoryOptions,
  ): Promise<PaginationResult<T> | CursorPaginationResult<T>> {
    const query = this.newQuery();
    const opts = this.prepareClientOptions(options as TypedRepositoryOptions<F>);
    const paginationMode = opts.paginationMode || "pages";

    if (opts.paginate === false) {
      return { data: await this.all(opts as any) } as any;
    }

    // applyOptionsToQuery handles cursor phase 1 (WHERE + ORDER BY) internally
    // when paginationMode === "cursor", ensuring the cursor column is always
    // the primary sort key before any other options are applied.
    this.applyOptionsToQuery(query, opts);

    if (paginationMode === "cursor") {
      return query.cursorPaginate({
        limit: opts.limit || opts.defaultLimit || 15,
        cursor: opts.cursor,
        direction: opts.direction,
        cursorColumn: opts.cursorColumn,
      });
    }

    // Traditional page-based pagination (default)
    const page = opts.page || 1;
    const limit = opts.limit || opts.defaultLimit || 15;

    return query.paginate(page, limit);
  }

  /**
   * List all records without pagination
   * @param options - Repository options
   * @returns Promise resolving to array of records
   * @public
   */
  public async all(options?: TypedAllRepositoryOptions<F>): Promise<T[]> {
    const query = this.newQuery();

    // Apply options. all() never paginates, so flag paginate:false explicitly —
    // this lets applyOptionsToQuery honor a provided `limit` on this path (e.g.
    // firstCached/lastCached call all({ limit: 1 }) and rely on LIMIT 1 being
    // applied instead of fetching+caching the entire table).
    const opts = this.prepareOptions(options);
    opts.paginate = false;
    this.applyOptionsToQuery(query, opts);

    return query.get();
  }

  /**
   * List active records with pagination
   * Supports both page-based and cursor-based pagination
   *
   * @param options - Repository options
   * @returns Promise resolving to pagination result
   * @public
   */
  public async listActive(
    options?: TypedRepositoryOptionsWithPages<F>,
  ): Promise<PaginationResult<T>>;
  public async listActive(
    options: TypedRepositoryOptionsWithCursor<F>,
  ): Promise<CursorPaginationResult<T>>;
  public async listActive(
    options?: TypedRepositoryOptions<F>,
  ): Promise<PaginationResult<T> | CursorPaginationResult<T>> {
    return this._listImpl({
      ...this.withActive(options),
    });
  }

  /**
   * List all active records without pagination
   * @param options - Repository options
   * @returns Promise resolving to array of active records
   * @public
   */
  public async allActive(options?: TypedAllRepositoryOptions<F>): Promise<T[]> {
    return this.all(this.asTypedAll(this.withActive(options)));
  }

  // ============================================================================
  // EXISTENCE CHECKS
  // ============================================================================

  /**
   * Check if record exists matching filter
   * @param filter - Repository options
   * @returns Promise resolving to true if exists
   * @public
   */
  public async exists(filter?: TypedRepositoryOptions<F>): Promise<boolean> {
    return !!(await this.first(filter));
  }

  /**
   * Check if active record exists matching filter
   * @param filter - Repository options
   * @returns Promise resolving to true if active record exists
   * @public
   */
  public async existsActive(filter?: TypedRepositoryOptions<F>): Promise<boolean> {
    return !!(await this.firstActive(filter));
  }

  /**
   * Check if record exists by ID
   * @param id - Record ID
   * @returns Promise resolving to true if exists
   * @public
   */
  public async idExists(id: number | string): Promise<boolean> {
    return !!(await this.find(id));
  }

  /**
   * Check if active record exists by ID
   * @param id - Record ID
   * @returns Promise resolving to true if active record exists
   * @public
   */
  public async idExistsActive(id: number | string): Promise<boolean> {
    return !!(await this.findActive(id));
  }

  /**
   * Prepare options — merges defaultOptions with caller options.
   * Returning as TypedRepositoryOptions<F> ensures internal composition
   * (spread + forward) satisfies the typed public API without per-call casts.
   */
  protected prepareOptions(options?: TypedRepositoryOptions<F>): TypedRepositoryOptions<F> {
    return {
      ...((config.get("repository.defaultOptions") as object) || {}),
      ...(this.defaultOptions || {}),
      ...(options || {}),
    } as TypedRepositoryOptions<F>;
  }

  /**
   * Prepare options that come from a client (`list()`): sanitize only the
   * caller's options, then put the trusted defaults (config
   * `repository.defaultOptions`, then the repository's `defaultOptions`)
   * underneath. A default `orderBy` is therefore always applied, and it is
   * what applies when the caller's `orderBy` is dropped.
   *
   * `limit` / `perPage` / `defaultLimit` are capped by `maxPerPage` on the
   * merged result, so defaults are capped exactly as before.
   */
  protected prepareClientOptions(options?: TypedRepositoryOptions<F>): TypedRepositoryOptions<F> {
    const caller = this.sanitizeControls((options || {}) as RepositoryOptions) as Record<
      string,
      any
    >;

    this.dropRequestControls(caller);

    const defaults: Record<string, any> = {
      ...((config.get("repository.defaultOptions") as object) || {}),
      ...(this.defaultOptions || {}),
    };

    // A caller's valid `sortBy` is a sort request: it must not lose to a
    // default `orderBy` (an `orderBy` always wins over `sortBy`).
    if (caller.sortBy !== undefined && caller.orderBy === undefined) {
      delete defaults.orderBy;
    }

    // `undefined` values in the caller's options must not hide a default.
    const defined = Object.fromEntries(
      Object.entries(caller).filter(([, value]) => value !== undefined),
    );
    const merged: Record<string, any> = { ...defaults, ...defined };

    const requested = Number(merged.limit ?? merged.perPage);
    delete merged.perPage;

    if (Number.isFinite(requested) && requested > 0) {
      merged.limit = Math.min(Math.floor(requested), this.maxPerPage);
    } else {
      delete merged.limit;
    }

    if (merged.defaultLimit) {
      merged.defaultLimit = Math.min(merged.defaultLimit, this.maxPerPage);
    }

    return merged as TypedRepositoryOptions<F>;
  }

  /**
   * Cast a plain `RepositoryOptions` spread to the typed variant.
   * Used internally when composing options across method calls where the
   * spread breaks the F-generic inference chain.
   */
  protected asTyped(opts: RepositoryOptions): TypedRepositoryOptions<F> {
    return opts as TypedRepositoryOptions<F>;
  }

  protected asTypedAll(opts: AllRepositoryOptions): TypedAllRepositoryOptions<F> {
    return opts as TypedAllRepositoryOptions<F>;
  }

  // ============================================================================
  // HELPER METHODS
  // ============================================================================

  /**
   * Option keys that control the query rather than filter it.
   */
  private static readonly controlKeys = new Set([
    "paginationMode",
    "paginate",
    "page",
    "limit",
    "perPage",
    "defaultLimit",
    "select",
    "simpleSelect",
    "deselect",
    "orderBy",
    "sortBy",
    "sortDirection",
    "cursor",
    "direction",
    "cursorColumn",
    "purgeCache",
    "perform",
    "activeScope",
  ]);

  /**
   * Dropped-`orderBy` warnings already logged, per repository class, so a
   * client that keeps sending the same bad order does not flood the log.
   */
  private static readonly warnedDroppedOrder = new WeakMap<object, Set<string>>();

  /**
   * Ignored-request-option warnings already logged, per repository class and
   * option name.
   */
  private static readonly warnedRequestControls = new WeakMap<object, Set<string>>();

  /**
   * Control options that shape a `listCached()` result. With the filter keys
   * declared in `filterBy`, they are the only options that reach the list
   * cache key when nothing else can read the options (see `listCacheKeyOptions`).
   */
  private static readonly listKeyControls = new Set([
    "cacheKey",
    "paginationMode",
    "paginate",
    "page",
    "limit",
    "defaultLimit",
    "select",
    "simpleSelect",
    "deselect",
    "orderBy",
    "sortBy",
    "sortDirection",
    "cursor",
    "direction",
    "cursorColumn",
    "activeScope",
  ]);

  /**
   * The parsed input of the current HTTP request, or `undefined` outside a
   * request (CLI commands, jobs, seeds, tests without a request).
   */
  protected requestInput(): Record<string, any> | undefined {
    const request = requestContext.getRequest();

    if (!request || typeof request.all !== "function") return undefined;

    const input = request.all();

    return input && typeof input === "object" ? input : undefined;
  }

  /**
   * Drop the control options a request may not set through `list(request.all())`:
   * `paginate: false` (unless `allowClientUnpaginated`), `purgeCache` and
   * `cacheKey`. An option counts as request input when the current request
   * sent that key with the same value; a value the request did not send came
   * from server code and is kept.
   */
  private dropRequestControls(caller: Record<string, any>): void {
    const input = this.requestInput();

    if (!input) return;

    const sentSameValue = (key: string): boolean =>
      Object.prototype.hasOwnProperty.call(input, key) &&
      (input[key] === caller[key] || String(input[key]) === String(caller[key]));

    const allowUnpaginated =
      this.allowClientUnpaginated ?? config.get("repository.allowClientUnpaginated") === true;

    if (caller.paginate === false && sentSameValue("paginate") && !allowUnpaginated) {
      delete caller.paginate;

      this.warnIgnoredRequestControl(
        "paginate",
        `paginate=false from the request was ignored; the list stays paginated (at most ${this.maxPerPage} rows per page, the repository's maxPerPage). Set \`allowClientUnpaginated = true\` on the repository, or \`repository.allowClientUnpaginated\` in config, to let clients turn pagination off.`,
      );
    }

    for (const key of ["purgeCache", "cacheKey"]) {
      if (caller[key] !== undefined && sentSameValue(key)) {
        delete caller[key];

        this.warnIgnoredRequestControl(
          key,
          `${key} from the request was ignored: a client may not ${key === "purgeCache" ? "bypass the list cache" : "choose the cache key"}. Pass ${key} from server code instead of forwarding it from request input.`,
        );
      }
    }
  }

  /**
   * Log a dropped request option once per repository class and option.
   */
  private warnIgnoredRequestControl(option: string, message: string): void {
    const warned =
      RepositoryManager.warnedRequestControls.get(this.constructor) ?? new Set<string>();

    if (warned.has(option)) return;

    warned.add(option);
    RepositoryManager.warnedRequestControls.set(this.constructor, warned);

    log.warn("repository", option, `${this.constructor.name}: ${message}`);
  }

  /**
   * Options that make up the `listCached()` cache key.
   *
   * When only the framework reads the options (the Cascade adapter, no
   * function filter rules, no callback options, and the option-handling
   * methods are not overridden), the key holds just the declared `filterBy`
   * keys and the controls that shape the result, so an unknown query
   * parameter cannot create a new cache entry. Otherwise custom code may read
   * any option, and every option stays in the key.
   */
  protected listCacheKeyOptions(options: Record<string, any>): Record<string, any> {
    const { purgeCache: _purgeCache, ...keyOptions } = options;

    if (!this.appliesDeclaredOptionsOnly(options)) {
      return keyOptions;
    }

    const filterKeys = new Set(Object.keys(this.filterBy || {}));

    return Object.fromEntries(
      Object.entries(keyOptions).filter(
        ([key]) => filterKeys.has(key) || RepositoryManager.listKeyControls.has(key),
      ),
    );
  }

  /**
   * Whether nothing but the framework's own option handling reads the list
   * options, so undeclared keys cannot change the result.
   */
  private appliesDeclaredOptionsOnly(options: Record<string, any>): boolean {
    const base = RepositoryManager.prototype;

    return (
      !this.containsFunction(options) &&
      !Object.values(this.filterBy || {}).some((rule) => typeof rule === "function") &&
      this.applyOptionsToQuery === base.applyOptionsToQuery &&
      this.sanitizeControls === base.sanitizeControls &&
      this.prepareClientOptions === base.prepareClientOptions &&
      this.readActiveScope === base.readActiveScope &&
      this.adapter?.constructor === CascadeAdapter
    );
  }

  /**
   * Whether a trusted default `orderBy` (config or repository) exists.
   */
  private hasDefaultOrderBy(): boolean {
    const configured = (config.get("repository.defaultOptions") as RepositoryOptions) || {};

    return Boolean(configured.orderBy || this.defaultOptions?.orderBy);
  }

  /**
   * Columns `orderBy` / `sortBy` / `cursorColumn` may target.
   */
  protected getSortableColumns(): Set<string> {
    return new Set(["id", ...(this.sortable || []), ...Object.keys(this.filterBy || {})]);
  }

  /**
   * Split client-controllable control options from filters (call it on the
   * caller's options only, never on trusted defaults; see `prepareClientOptions`):
   * `limit` is capped by
   * `maxPerPage`, sort / cursor columns must be whitelisted (`sortable`, `filterBy`
   * keys or `id`) and `select` must be within `selectable`. Anything else is
   * dropped, so `list({ ...request.all() })` cannot steer the query.
   */
  protected sanitizeControls(options: RepositoryOptions): RepositoryOptions {
    const safe: RepositoryOptions = { ...options };
    const raw = safe as Record<string, any>;
    const allowed = this.getSortableColumns();

    const requested = Number(raw.limit ?? raw.perPage);
    delete raw.perPage;

    if (Number.isFinite(requested) && requested > 0) {
      safe.limit = Math.min(Math.floor(requested), this.maxPerPage);
    } else {
      delete raw.limit;
    }

    if (safe.defaultLimit) {
      safe.defaultLimit = Math.min(safe.defaultLimit, this.maxPerPage);
    }

    // Request input can never hold a function, so a non-function `perform`
    // came from a client (`?perform=1`) and would only crash the query.
    if (raw.perform !== undefined && typeof raw.perform !== "function") {
      delete raw.perform;
    }

    if (safe.cursorColumn !== undefined && !allowed.has(safe.cursorColumn)) {
      delete raw.cursorColumn;
    }

    if (safe.sortBy !== undefined && !allowed.has(safe.sortBy)) {
      delete raw.sortBy;
    }

    if (safe.orderBy && safe.orderBy !== "random") {
      const orderColumns = Array.isArray(safe.orderBy)
        ? [safe.orderBy[0]]
        : typeof safe.orderBy === "object"
          ? Object.keys(safe.orderBy)
          : [];

      const dropped = orderColumns.filter((column) => !allowed.has(column));

      if (dropped.length > 0) {
        delete raw.orderBy;

        const names = dropped.map((column) => `"${column}"`).join(", ");
        const pronoun = dropped.length === 1 ? "it" : "them";

        const warnedKey = [...dropped].sort().join("\u0000");
        const warned =
          RepositoryManager.warnedDroppedOrder.get(this.constructor) ?? new Set<string>();

        if (!warned.has(warnedKey)) {
          warned.add(warnedKey);
          RepositoryManager.warnedDroppedOrder.set(this.constructor, warned);

          const hasDefaultOrder = this.hasDefaultOrderBy();

          log.warn(
            "repository",
            "orderBy",
            `The caller's orderBy was ignored because ${names} ${dropped.length === 1 ? "is" : "are"} not sortable; ${hasDefaultOrder ? "the repository's default orderBy applies instead" : "no order is applied"}. Add ${pronoun} to the repository's \`sortable\` list to allow client sorting on ${pronoun}.`,
          );
        }
      }
    }

    if (safe.select) {
      const selectable = new Set(this.selectable);
      const columns = (Array.isArray(safe.select) ? safe.select : []).filter((column) =>
        selectable.has(column),
      );

      if (columns.length > 0) {
        safe.select = columns;
      } else {
        delete raw.select;
      }
    }

    return safe;
  }

  /**
   * Read the active scope only when it is exactly what `getIsActiveFilter()`
   * produces, so a client can't smuggle an arbitrary `where` through it.
   */
  protected readActiveScope(options: RepositoryOptions): Record<string, any> | undefined {
    const scope = (options as Record<string, any>).activeScope;

    if (!scope || typeof scope !== "object") return undefined;

    const expected = this.getIsActiveFilter();

    return JSON.stringify(scope) === JSON.stringify(expected) ? expected : undefined;
  }

  /**
   * Apply plain `{ column: scalar }` lookups that are not declared in `filterBy`
   * as equality wheres. Used by `first` (and so `exists`, `findOrCreate`,
   * `updateOrCreate`) so an undeclared key is never silently dropped and can't
   * match the wrong row.
   */
  protected applyLookupFilters(query: QueryBuilderContract<T>, options: RepositoryOptions) {
    for (const [key, value] of Object.entries(options)) {
      if (
        RepositoryManager.controlKeys.has(key) ||
        key in (this.filterBy || {}) ||
        value === undefined
      ) {
        continue;
      }

      if (value !== null && typeof value === "object") {
        throw new Error(`[Repository] Lookup "${key}" must be a scalar value.`);
      }

      query.where(key, value);
    }
  }

  /**
   * Apply repository options to query
   * @param query - Query builder instance
   * @param options - Repository options
   * @protected
   */
  protected applyOptionsToQuery(
    query: QueryBuilderContract<T>,
    options: RepositoryOptions,
  ): RepositoryOptions {
    // Options here come from application code and are honoured as-is. Client
    // input is sanitized only at the list-family entry (`_listImpl`).

    // ── Cursor phase 1: WHERE + ORDER BY ──────────────────────────────────────
    // Must run first so the cursor column is always the PRIMARY sort key.
    // Any orderBy appended below becomes a harmless secondary sort key.
    if (options.paginationMode === "cursor") {
      const cursorColumn = options.cursorColumn ?? "id";
      const direction = options.direction ?? "next";

      if (options.cursor) {
        query.where(
          cursorColumn,
          direction === "next" ? ">" : "<",
          // A cursor from the query string is a string; numeric ids never match it on Mongo.
          typeof options.cursor === "string" && /^-?\d+(\.\d+)?$/.test(options.cursor.trim())
            ? Number(options.cursor)
            : options.cursor,
        );
      }

      query.orderBy(cursorColumn, direction === "next" ? "asc" : "desc");

      // Warn and strip orderBy that targets the same column as the cursor —
      // it would produce a duplicate / conflicting sort clause.
      if (options.orderBy) {
        const conflictingKeys = Array.isArray(options.orderBy)
          ? [options.orderBy[0]]
          : typeof options.orderBy === "object"
            ? Object.keys(options.orderBy)
            : [];

        if (conflictingKeys.includes(cursorColumn)) {
          console.warn(
            `[Repository] orderBy on "${cursorColumn}" conflicts with cursorColumn and will be ignored. ` +
              `Cursor pagination owns the sort order for its cursor column.`,
          );
          options = { ...options, orderBy: undefined };
        }
      }
    }

    // Apply filters
    if (this.filterBy && Object.keys(this.filterBy).length > 0) {
      query.applyFilters(this.filterBy, options, {
        dateFormat: "DD-MM-YYYY",
        dateTimeFormat: "DD-MM-YYYY HH:mm:ss",
      });
    }

    // Active scope: a real where, never routed through `filterBy`.
    const activeScope = this.readActiveScope(options);

    if (activeScope) {
      for (const [column, value] of Object.entries(activeScope)) {
        query.where(column, value);
      }
    }

    // Apply select
    if (options.select) {
      query.select(options.select);
    }

    // Apply deselect
    if (options.deselect) {
      query.deselect(options.deselect);
    }

    if (options.simpleSelect && this.simpleSelectColumns.length > 0) {
      query.select(this.simpleSelectColumns);
    }

    // Apply ordering
    if (options.orderBy) {
      if (options.orderBy === "random") {
        // Pass the explicit limit through to random() when set. For the MongoDB
        // driver `$sample` REQUIRES a size — with no argument it silently
        // defaults to 1000, truncating larger result sets. Forwarding the
        // caller's limit keeps the random sample bounded to what they asked for.
        query.random(options.limit);
      } else if (Array.isArray(options.orderBy)) {
        query.orderBy(options.orderBy[0], options.orderBy[1]);
      } else if (typeof options.orderBy === "object") {
        query.sortBy(options.orderBy);
      }
    } else if (options.sortBy) {
      // Honor the standalone sortBy/sortDirection pair as a single orderBy clause
      // (only when no explicit orderBy was provided, which always wins).
      query.orderBy(options.sortBy, options.sortDirection ?? "asc");
    }

    // Apply limit (for non-paginated queries).
    // The all() path sets `paginate: false` explicitly so a provided `limit`
    // is honored there (otherwise firstCached/lastCached, which delegate to
    // all({ limit: 1 }), would drop the LIMIT and fetch the whole table).
    // Page-based pagination leaves paginate undefined and owns LIMIT itself.
    if (options.limit && options.paginate === false) {
      query.limit(options.limit);
    }

    // Apply custom perform function
    if (options?.perform) {
      options.perform(query, options);
    }

    return options;
  }

  // ============================================================================
  // CRUD OPERATIONS
  // ============================================================================

  /**
   * Create a new record
   * @param data - Record data
   * @returns Promise resolving to created record
   * @public
   */
  public async create(data: any): Promise<T> {
    await this.onSaving(data, "create");
    await this.onCreating(data);

    const result = await this.adapter.create(data);

    await this.onCreate(result, data);
    await this.onSave(result, data, "create");

    return result;
  }

  /**
   * Update a record by ID
   * @param id - Record ID
   * @param data - Updated data
   * @returns Promise resolving to updated record
   * @public
   */
  public async update(id: string | number | any, data: any): Promise<T> {
    await this.onSaving(data, "update");
    await this.onUpdating(id, data);

    const result = await this.adapter.update(id, data);

    await this.onUpdate(result, data);
    await this.onSave(result, data, "update");

    return result;
  }

  /**
   * Delete a record by ID
   * @param id - Record ID
   * @returns Promise that resolves when deletion is complete
   * @public
   */
  public async delete(id: string | number): Promise<void> {
    await this.onDeleting(id);

    await this.adapter.delete(id);

    await this.onDelete(id);
  }

  // ============================================================================
  // BULK OPERATIONS
  // ============================================================================

  /**
   * Update multiple records matching filter
   * @param filter - `{ column: value }` equalities, or a callback that adds conditions to the
   * query. `{}` matches every record; a callback that adds none, or any other value, throws a
   * `TypeError` with the Cascade adapter
   * @param data - Updated data
   * @param options - `batchSize`: records loaded and written per batch (default 500 with the Cascade adapter)
   * @returns Promise resolving to number of updated records
   * @public
   */
  public async updateMany(
    filter: BulkFilter<QueryBuilderContract<T>>,
    data: any,
    options?: { batchSize?: number },
  ): Promise<number> {
    // Without options the adapter is called exactly as before the option existed.
    return options === undefined
      ? this.adapter.updateMany(filter, data)
      : this.adapter.updateMany(filter, data, options);
  }

  /**
   * Delete multiple records matching filter
   * @param filter - `{ column: value }` equalities, or a callback that adds conditions to the
   * query. An empty object throws a `TypeError`: use `deleteAll()` to delete every record. A
   * callback that adds no condition, or any other value, throws one with the Cascade adapter
   * @returns Promise resolving to number of deleted records
   * @public
   *
   * @example
   * await sessionsRepository.deleteMany((query) => query.where("expires_at", "<", new Date()));
   */
  public async deleteMany(filter: BulkFilter<QueryBuilderContract<T>>): Promise<number> {
    if (isEmptyObject(filter)) {
      throw new TypeError(
        "Invalid deleteMany filter: {} has no condition, so it would delete every record. " +
          "Pass at least one column, or call deleteAll() to delete every record.",
      );
    }

    return this.adapter.deleteMany(filter);
  }

  /**
   * Delete every record of this repository, one by one: model events fire, the model's delete
   * strategy and global scopes apply, and the cache is cleared
   * @returns Promise resolving to number of deleted records
   * @public
   *
   * @example
   * const deleted = await importRowsRepository.deleteAll();
   */
  public async deleteAll(): Promise<number> {
    return this.adapter.deleteMany({});
  }

  // ============================================================================
  // CHUNKING
  // ============================================================================

  /**
   * Process records in chunks
   * @param size - Chunk size
   * @param callback - Function called for each chunk
   * @param options - Repository options
   * @returns Promise that resolves when chunking is complete
   * @public
   */
  public async chunk(
    size: number,
    callback: ChunkCallback<T>,
    options?: TypedRepositoryOptions<F>,
  ): Promise<void> {
    const query = this.newQuery();
    const opts = this.prepareOptions(options);

    this.applyOptionsToQuery(query, opts);

    return query.chunk(size, callback);
  }

  /**
   * Process active records in chunks
   * @param size - Chunk size
   * @param callback - Function called for each chunk
   * @param options - Repository options
   * @returns Promise that resolves when chunking is complete
   * @public
   */
  public async chunkActive(
    size: number,
    callback: ChunkCallback<T>,
    options?: TypedRepositoryOptions<F>,
  ): Promise<void> {
    return this.chunk(size, callback, this.asTyped(this.withActive(options)));
  }

  // ============================================================================
  // CONVENIENCE METHODS
  // ============================================================================

  /**
   * Get latest records (ordered by ID descending)
   * Supports both pagination modes
   *
   * @param options - Repository options
   * @returns Promise resolving to pagination result
   * @public
   */
  public async latest(options?: TypedRepositoryOptionsWithPages<F>): Promise<PaginationResult<T>>;
  public async latest(
    options: TypedRepositoryOptionsWithCursor<F>,
  ): Promise<CursorPaginationResult<T>>;
  public async latest(
    options?: TypedRepositoryOptions<F>,
  ): Promise<PaginationResult<T> | CursorPaginationResult<T>> {
    return this._listImpl({
      orderBy: ["id", "desc"],
      ...options,
    });
  }

  /**
   * Get oldest records (ordered by ID ascending)
   * Supports both pagination modes
   *
   * @param options - Repository options
   * @returns Promise resolving to pagination result
   * @public
   */
  public async oldest(options?: TypedRepositoryOptionsWithPages<F>): Promise<PaginationResult<T>>;
  public async oldest(
    options: TypedRepositoryOptionsWithCursor<F>,
  ): Promise<CursorPaginationResult<T>>;
  public async oldest(
    options?: TypedRepositoryOptions<F>,
  ): Promise<PaginationResult<T> | CursorPaginationResult<T>> {
    return this._listImpl({
      orderBy: ["id", "asc"],
      ...options,
    });
  }

  /**
   * Get latest active records
   * Supports both pagination modes
   *
   * @param options - Repository options
   * @returns Promise resolving to pagination result
   * @public
   */
  public async latestActive(
    options?: TypedRepositoryOptionsWithPages<F>,
  ): Promise<PaginationResult<T>>;
  public async latestActive(
    options: TypedRepositoryOptionsWithCursor<F>,
  ): Promise<CursorPaginationResult<T>>;
  public async latestActive(
    options?: TypedRepositoryOptions<F>,
  ): Promise<PaginationResult<T> | CursorPaginationResult<T>> {
    return this._listImpl({
      orderBy: ["id", "desc"],
      ...this.withActive(options),
    });
  }

  /**
   * Get oldest active records
   * Supports both pagination modes
   *
   * @param options - Repository options
   * @returns Promise resolving to pagination result
   * @public
   */
  public async oldestActive(
    options?: TypedRepositoryOptionsWithPages<F>,
  ): Promise<PaginationResult<T>>;
  public async oldestActive(
    options: TypedRepositoryOptionsWithCursor<F>,
  ): Promise<CursorPaginationResult<T>>;
  public async oldestActive(
    options?: TypedRepositoryOptions<F>,
  ): Promise<PaginationResult<T> | CursorPaginationResult<T>> {
    return this._listImpl({
      orderBy: ["id", "asc"],
      ...this.withActive(options),
    });
  }

  // ============================================================================
  // LIFECYCLE HOOKS (Override these in child classes)
  // ============================================================================

  /**
   * Called before listing records
   * @param options - Repository options
   * @protected
   */
  protected async beforeListing(options: any): Promise<void> {
    // Override in child class
  }

  /**
   * Called after listing records
   * @param result - Pagination result
   * @param options - Repository options
   * @protected
   */
  protected async onList(result: PaginationResult<T>, options: any): Promise<void> {
    // Override in child class
  }

  /**
   * Called before creating a record
   * @param data - Record data
   * @protected
   */
  protected async onCreating(data: any): Promise<void> {
    // Override in child class
  }

  /**
   * Called after creating a record
   * @param record - Created record
   * @param data - Original data
   * @protected
   */
  protected async onCreate(record: T, data: any): Promise<void> {
    // Override in child class
  }

  /**
   * Called before updating a record
   * @param id - Record ID
   * @param data - Updated data
   * @protected
   */
  protected async onUpdating(id: string | number, data: any): Promise<void> {
    // Override in child class
  }

  /**
   * Called after updating a record
   * @param record - Updated record
   * @param data - Original data
   * @protected
   */
  protected async onUpdate(record: T, data: any): Promise<void> {
    // Override in child class
  }

  /**
   * Called before saving a record (create or update)
   * @param data - Record data
   * @param mode - Save mode
   * @protected
   */
  protected async onSaving(data: any, mode: SaveMode): Promise<void> {
    // Override in child class
  }

  /**
   * Called after saving a record (create or update)
   * @param record - Saved record
   * @param data - Original data
   * @param mode - Save mode
   * @protected
   */
  protected async onSave(record: T, data: any, mode: SaveMode): Promise<void> {
    // Override in child class
  }

  /**
   * Called before deleting a record
   * @param id - Record ID
   * @protected
   */
  protected async onDeleting(id: string | number): Promise<void> {
    // Override in child class
  }

  /**
   * Called after deleting a record
   * @param id - Record ID
   * @protected
   */
  protected async onDelete(id: string | number): Promise<void> {
    // Override in child class
  }

  // ============================================================================
  // COUNT METHODS
  // ============================================================================

  /**
   * Count total records matching options
   * @param options - Repository options
   * @returns Promise resolving to count
   * @public
   */
  public async count(options?: TypedRepositoryOptions<F>): Promise<number> {
    const query = this.newQuery();
    const opts = this.prepareOptions(options);

    this.applyOptionsToQuery(query, opts);

    return await query.count();
  }

  /**
   * Count total active records
   * @param options - Repository options
   * @returns Promise resolving to count of active records
   * @public
   */
  public async countActive(options?: TypedRepositoryOptions<F>): Promise<number> {
    return await this.count(this.asTyped(this.withActive(options)));
  }

  /**
   * Count records with caching
   * @param options - Repository options
   * @returns Promise resolving to cached count
   * @public
   */
  public async countCached(options?: TypedRepositoryOptions<F>): Promise<number> {
    if (!this.isCacheable || !this.cacheDriver) {
      return await this.count(options);
    }

    const opts = this.prepareOptions(options);

    const cacheKey = await this.versionedKey(this.cacheKey("count", opts));

    // Bypass + refresh the cache when purgeCache is requested.
    if (!opts.purgeCache) {
      const cachedCount = await this.safeCacheGet(cacheKey);

      // Treat BOTH null and undefined as a cache miss: every shipped cache
      // driver returns `null` (not `undefined`) on a miss, so checking only
      // for `undefined` would return that null as the count and never cache.
      if (cachedCount !== null && cachedCount !== undefined) {
        return cachedCount;
      }
    }

    const count = await this.count(options);
    await this.cache(cacheKey, count);
    return count;
  }

  /**
   * Count active records with caching
   * @param options - Repository options
   * @returns Promise resolving to cached count of active records
   * @public
   */
  public async countActiveCached(options?: TypedRepositoryOptions<F>): Promise<number> {
    return await this.countCached(this.asTyped(this.withActive(options)));
  }

  // ============================================================================
  // AGGREGATION METHODS
  // ============================================================================

  /**
   * Options for an aggregate: the ones that choose the records, without the ones
   * that shape a list (order, selected columns, cursor position). A default
   * `orderBy` names a column that is neither grouped nor aggregated, which
   * PostgreSQL refuses, and a default `select` hides the aggregated column.
   *
   * @param options - Repository options
   * @param keepCallerOrder - Keep an order the caller passed (`groupBy` returns rows)
   */
  protected prepareAggregateOptions(
    options?: TypedRepositoryOptions<F>,
    keepCallerOrder = false,
  ): TypedRepositoryOptions<F> {
    const prepared = { ...this.prepareOptions(options) } as Record<string, any>;
    const caller = (options ?? {}) as Record<string, any>;

    for (const key of ["select", "deselect", "simpleSelect", "paginationMode", "cursor"]) {
      delete prepared[key];
    }

    for (const key of ["orderBy", "sortBy", "sortDirection"]) {
      if (!keepCallerOrder || caller[key] === undefined) {
        delete prepared[key];
      }
    }

    return prepared as TypedRepositoryOptions<F>;
  }

  /**
   * Sum a numeric field across records matching options.
   *
   * Applies `filterBy` (and its operator-injection guard), `where`, scopes and
   * every other repository option to the query FIRST — exactly like `count()` —
   * THEN runs the aggregate, so the sum is always scoped by the same filters
   * the rest of the repository honors.
   *
   * @param field - Numeric field to sum
   * @param options - Repository options (filter values, perform, etc.)
   * @returns Promise resolving to the filtered numeric sum
   * @public
   *
   * @example
   * await ordersRepository.sum("total", { status: "paid" });
   */
  public async sum(field: string, options?: TypedRepositoryOptions<F>): Promise<number> {
    const query = this.newQuery();
    const opts = this.prepareAggregateOptions(options);

    this.applyOptionsToQuery(query, opts);

    return await query.sum(field);
  }

  /**
   * Average a numeric field across records matching options.
   *
   * Options (including `filterBy`) are applied before the aggregate, mirroring
   * `count()`.
   *
   * @param field - Numeric field to average
   * @param options - Repository options
   * @returns Promise resolving to the filtered numeric average
   * @public
   */
  public async avg(field: string, options?: TypedRepositoryOptions<F>): Promise<number | null> {
    const query = this.newQuery();
    const opts = this.prepareAggregateOptions(options);

    this.applyOptionsToQuery(query, opts);

    return await query.avg(field);
  }

  /**
   * Minimum value of a field across records matching options.
   *
   * Options (including `filterBy`) are applied before the aggregate, mirroring
   * `count()`.
   *
   * @param field - Field name
   * @param options - Repository options
   * @returns Promise resolving to the filtered minimum value
   * @public
   */
  public async min(field: string, options?: TypedRepositoryOptions<F>): Promise<number | null> {
    const query = this.newQuery();
    const opts = this.prepareAggregateOptions(options);

    this.applyOptionsToQuery(query, opts);

    return await query.min(field);
  }

  /**
   * Maximum value of a field across records matching options.
   *
   * Options (including `filterBy`) are applied before the aggregate, mirroring
   * `count()`.
   *
   * @param field - Field name
   * @param options - Repository options
   * @returns Promise resolving to the filtered maximum value
   * @public
   */
  public async max(field: string, options?: TypedRepositoryOptions<F>): Promise<number | null> {
    const query = this.newQuery();
    const opts = this.prepareAggregateOptions(options);

    this.applyOptionsToQuery(query, opts);

    return await query.max(field);
  }

  /**
   * Group records by one or more fields and compute aggregates.
   *
   * Repository options (including `filterBy`) are applied before the grouping,
   * mirroring `count()`, so the grouped rows are always scoped by the same
   * filters the rest of the repository honors.
   *
   * The repository's default order is left out. Pass `orderBy` to sort the rows by
   * a grouped field or an aggregate alias.
   *
   * @template R - Shape of each grouped row
   * @param fields - Field(s) to group by
   * @param aggregates - Map of result aliases to aggregate expressions (e.g. `$agg.*`)
   * @param options - Repository options
   * @returns Promise resolving to the array of grouped rows
   * @public
   *
   * @example
   * import { $agg } from "@warlock.js/cascade";
   *
   * await ordersRepository.groupBy(
   *   "status",
   *   { count: $agg.count(), total: $agg.sum("total") },
   *   { paidAfter: "2026-01-01" },
   * );
   */
  public async groupBy<R = Record<string, unknown>>(
    fields: GroupByFields,
    aggregates: AggregateExpressions,
    options?: TypedRepositoryOptions<F>,
  ): Promise<R[]> {
    const query = this.newQuery();
    const opts = this.prepareAggregateOptions(options, true);

    this.applyOptionsToQuery(query, opts);

    return await query.groupBy<R>(fields, aggregates);
  }

  /**
   * Compute aggregates over the whole matching set as a single summary row.
   *
   * Repository options (including `filterBy`) are applied before the aggregate,
   * mirroring `count()`.
   *
   * @template R - Shape of the summary row
   * @param aggregates - Map of result aliases to aggregate expressions (e.g. `$agg.*`)
   * @param options - Repository options
   * @returns Promise resolving to the single summary row (or `null` when empty)
   * @public
   *
   * @example
   * import { $agg } from "@warlock.js/cascade";
   *
   * await ordersRepository.aggregate(
   *   { total: $agg.sum("total"), avg: $agg.avg("total") },
   *   { status: "paid" },
   * );
   */
  public async aggregate<R = Record<string, unknown>>(
    aggregates: AggregateExpressions,
    options?: TypedRepositoryOptions<F>,
  ): Promise<R | null> {
    const query = this.newQuery();
    const opts = this.prepareAggregateOptions(options);

    this.applyOptionsToQuery(query, opts);

    return await query.aggregate<R>(aggregates);
  }

  // ============================================================================
  // CACHING METHODS
  // ============================================================================

  /**
   * Set cache driver
   * @param driver - Cache driver instance
   * @returns This repository for chaining
   * @public
   */
  public setCacheDriver(driver: any): this {
    this.cacheDriver = driver;
    return this;
  }

  /**
   * Get cache driver
   * @returns Cache driver instance
   * @public
   */
  public getCacheDriver(): any {
    return this.cacheDriver;
  }

  /**
   * Generate cache key
   * @param key - Base key or object
   * @param moreOptions - Additional options for key
   * @returns Generated cache key
   * @protected
   */
  protected cacheKey(key: string | Record<string, any>, moreOptions?: Record<string, any>): string {
    let cacheKey = `repositories.${this.getName()}`;

    if (key) {
      cacheKey += "." + (typeof key === "string" ? key : this.stableStringify(key));
    }

    if (moreOptions) {
      // `purgeCache` is a control flag, not a query parameter — it must NOT
      // affect the key, otherwise a purge would refresh a different key than a
      // normal read consults, defeating the purpose.
      const { purgeCache: _purgeCache, ...keyOptions } = moreOptions;
      cacheKey += "." + this.stableStringify(keyOptions);
    }

    return cacheKey;
  }

  /**
   * Whether a value holds a function at any depth (cycle-safe).
   */
  protected containsFunction(value: any, seen = new WeakSet<object>()): boolean {
    if (typeof value === "function") return true;

    if (value === null || typeof value !== "object" || seen.has(value)) return false;

    seen.add(value);

    return Object.values(value).some((item) => this.containsFunction(item, seen));
  }

  /**
   * Deterministically serialize a value for use in a cache key.
   *
   * Unlike raw `JSON.stringify`, object keys are recursively sorted so that
   * `{ a: 1, b: 2 }` and `{ b: 2, a: 1 }` produce the same key. Function-valued
   * options (e.g. a `perform` callback) are represented by a stable marker
   * (`[fn:<name>]`) rather than being silently dropped, so two distinct
   * callbacks do not collide on the same cache key.
   */
  protected stableStringify(value: any): string {
    const seen = new WeakSet<object>();

    const normalize = (input: any): any => {
      if (typeof input === "function") {
        return `[fn:${input.name || "anonymous"}]`;
      }

      if (input === null || typeof input !== "object") {
        return input;
      }

      // Guard against circular references — represent them with a stable marker.
      if (seen.has(input)) {
        return "[circular]";
      }

      seen.add(input);

      if (Array.isArray(input)) {
        return input.map((item) => normalize(item));
      }

      const sorted: Record<string, any> = {};

      for (const objectKey of Object.keys(input).sort()) {
        sorted[objectKey] = normalize(input[objectKey]);
      }

      return sorted;
    };

    return JSON.stringify(normalize(value));
  }

  /**
   * Cache a value
   * @param key - Cache key
   * @param value - Value to cache
   * @protected
   */
  protected async cache(key: string, value: any): Promise<void> {
    if (!this.isCacheable || !this.cacheDriver) return;

    // Swallow cache write failures so a flaky/unreachable remote cache (e.g.
    // Redis) degrades gracefully to a cache miss instead of breaking the read.
    try {
      if (this.cacheInvalidation === "generation") {
        await this.cacheDriver.set(key, value, { ttl: this.cacheGenerationTtl });
      } else {
        await this.cacheDriver.set(key, value);
      }
    } catch (error) {
      console.error(`[Repository] Failed to write cache key "${key}":`, error);
    }
  }

  /**
   * Get cached record by ID
   * @param id - Record ID
   * @returns Promise resolving to cached record or null
   * @public
   */
  public async getCached(id: string | number): Promise<T | null> {
    return await this.getCachedBy("id", id);
  }

  /**
   * @alias getCached
   */
  public async findCached(id: string | number): Promise<T | null> {
    return await this.getCachedBy("id", id);
  }

  /**
   * Get cached record by column value
   * @param column - Column name
   * @param value - Column value
   * @param cacheKeyOptions - Additional cache key options
   * @returns Promise resolving to cached record or undefined
   * @public
   */
  public async getCachedBy(
    column: string,
    value: any,
    cacheKeyOptions?: Record<string, any>,
  ): Promise<T | null> {
    if (!this.isCacheable || !this.cacheDriver) {
      return await this.findBy(column, value);
    }

    const cacheKey = await this.versionedKey(this.cacheKey(`${column}.${value}`, cacheKeyOptions));
    const cachedData = await this.safeCacheGet(cacheKey);

    if (cachedData) {
      return this.adapter.deserializeModel(cachedData);
    }

    const model = await this.findBy(column, value);

    if (!model) return null;

    await this.cache(cacheKey, this.adapter.serializeModel(model));
    return model;
  }

  /**
   * Get all cached records
   * @param options - Repository options
   * @returns Promise resolving to array of cached records
   * @public
   */
  public async allCached(options?: TypedAllRepositoryOptions<F>): Promise<T[]> {
    if (!this.isCacheable || !this.cacheDriver) {
      return await this.all(options);
    }

    const opts = this.prepareOptions(options);

    const cacheKey = await this.versionedKey(this.cacheKey("all", opts));

    // Bypass + refresh the cache when purgeCache is requested.
    if (!opts.purgeCache) {
      const cachedData = await this.safeCacheGet<T[]>(cacheKey);

      if (cachedData) {
        return cachedData.map((record) => this.adapter.deserializeModel(record));
      }
    }

    const records = await this.all(options);
    await this.cache(
      cacheKey,
      records.map((record) => this.adapter.serializeModel(record)),
    );
    return records;
  }

  /**
   * Get all active cached records
   * @param options - Repository options
   * @returns Promise resolving to array of cached active records
   * @public
   */
  public async allActiveCached(options?: TypedAllRepositoryOptions<F>): Promise<T[]> {
    return await this.allCached(this.asTypedAll(this.withActive(options)));
  }

  /**
   * List cached records with pagination
   * @param options - Repository options
   * @returns Promise resolving to cached pagination result
   * @public
   */
  public async listCached(options?: TypedRepositoryOptions<F>): Promise<PaginationResult<T>> {
    if (!this.isCacheable || !this.cacheDriver) {
      return (await this._listImpl(options)) as PaginationResult<T>;
    }

    // The same client-safe options `_listImpl` queries with: request input
    // cannot switch pagination off, bypass the cache or pick the cache key.
    const opts = this.prepareClientOptions(options);

    // Function values (callback filters) stringify to their name, so two different
    // callbacks would share one cache entry and leak each other's rows. Function
    // bodies cannot be keyed, so skip the cache unless the caller supplied a key.
    if (!opts.cacheKey && this.containsFunction(opts)) {
      return (await this._listImpl(options)) as PaginationResult<T>;
    }

    const cacheKey = await this.versionedKey(this.cacheKey("list", this.listCacheKeyOptions(opts)));

    // Bypass + refresh the cache when purgeCache is requested.
    if (!opts.purgeCache) {
      const cachedData = await this.safeCacheGet(cacheKey);

      if (cachedData) {
        return {
          data: (cachedData?.data || []).map((record: T) => this.adapter.deserializeModel(record)),
          pagination: cachedData.pagination,
        };
      }
    }

    const result = (await this._listImpl(options)) as PaginationResult<T>;

    await this.cache(cacheKey, {
      data: result.data.map((record) => this.adapter.serializeModel(record)),
      pagination: result.pagination,
    });
    return result;
  }

  /**
   * List active cached records with pagination
   * @param options - Repository options
   * @returns Promise resolving to cached pagination result of active records
   * @public
   */
  public async listActiveCached(options?: TypedRepositoryOptions<F>): Promise<PaginationResult<T>> {
    return await this.listCached(this.asTyped(this.withActive(options)));
  }

  /**
   * Get active cached record by ID
   * @param id - Record ID
   * @returns Promise resolving to cached active record or undefined
   * @public
   */
  public async getActiveCached(id: string | number): Promise<T | undefined> {
    const model = await this.getCached(id);
    if (!model) return undefined;

    if (typeof (model as any).get === "function") {
      return (model as any).get(this.getIsActiveColumn()) === this.getIsActiveValue()
        ? model
        : undefined;
    }

    // Check if model is active
    const isActive = (model as any)[this.getIsActiveColumn()] === this.getIsActiveValue();
    return isActive ? model : undefined;
  }

  /**
   * Cache a model
   * @param model - Model to cache
   * @public
   */
  public async cacheModel(model: T): Promise<void> {
    if (!this.isCacheable || !this.cacheDriver) return;

    const id = (model as any).id;
    if (!id) return;

    const cacheKey = await this.versionedKey(this.cacheKey(`id.${id}`));
    await this.cache(cacheKey, this.adapter.serializeModel(model));
  }

  /**
   * Cleanup all events and cache as well
   * Please note this is mostly used with development server to be
   * exported as cleanup
   *
   * @example
   * ```typescript
   */
  public cleanup() {
    this.clearCache();
    this.cleanuEvents();
  }

  /**
   * Cleanup all events and cache as well
   * Please note this is mostly used with development server to be
   * exported as cleanup
   * export const cleanup = usersRepository.cleanup.bind(usersRepository);
   */
  public async $cleanup(): Promise<void> {
    await this.clearCache();
    this.cleanuEvents();

    // Namespace-only (clearCache above): never flush() the shared store, it
    // holds sessions, throttle counters and other repositories' entries.
  }

  /**
   * The key to read and write for `key`: unchanged in `"namespace"` mode,
   * placed under the current generation in `"generation"` mode.
   * @protected
   */
  protected async versionedKey(key: string): Promise<string> {
    if (this.cacheInvalidation !== "generation" || !this.cacheDriver) return key;

    const prefix = `repositories.${this.getName()}`;
    const generation = await this.currentGeneration();

    return key === prefix
      ? `${prefix}.g-${generation}`
      : key.replace(`${prefix}.`, `${prefix}.g-${generation}.`);
  }

  private generationKey(): string {
    return `repositories.${this.getName()}.__generation`;
  }

  /**
   * The generation id in use; created on first use. A failing driver counts
   * as a miss, like every other cache read here.
   */
  private async currentGeneration(): Promise<string> {
    const key = this.generationKey();

    try {
      const existing = await this.cacheDriver.get<string>(key);

      if (typeof existing === "string" && existing) return existing;

      const created = randomUUID();
      await this.cacheDriver.set(key, created, { ttl: Infinity });

      return created;
    } catch (error) {
      console.error("[Repository] cache generation read failed, treating as miss", error);

      return "unavailable";
    }
  }

  /**
   * Cache read that treats a driver failure (e.g. Redis down) as a miss.
   */
  private async safeCacheGet<V = any>(key: string): Promise<V | null | undefined> {
    try {
      return await this.cacheDriver.get<V>(key);
    } catch (error) {
      console.error("[Repository] cache read failed, treating as miss", error);
      return null;
    }
  }

  /**
   * Clear all cache for this repository
   * @public
   */
  public async clearCache(key?: CacheKey): Promise<void> {
    if (!this.isCacheable || !this.cacheDriver) return;

    if (this.cacheInvalidation === "generation" && !key) {
      // One write replaces the generation: every entry of the old one is unreachable.
      await this.cacheDriver.set(this.generationKey(), randomUUID(), { ttl: Infinity });
      return;
    }

    await this.cacheDriver.removeNamespace(await this.versionedKey(this.cacheKey(key || "")));
  }

  /**
   * Clear cache for specific model
   * @param model - Model to clear cache for
   * @public
   */
  public async clearModelCache(model: T): Promise<void> {
    if (!this.isCacheable || !this.cacheDriver) return;

    const id = (model as any).id;
    if (!id) return;

    const cacheKey = await this.versionedKey(this.cacheKey(`id.${id}`));
    await this.cacheDriver.removeNamespace(cacheKey);
  }

  /**
   * Map documents to models
   * @param documents - Array of document data
   * @returns Array of model instances
   * @protected
   */
  protected mapModels(documents: any[]): T[] {
    return documents.map((doc) => this.newModel(doc));
  }

  // ============================================================================
  // CONVENIENCE METHODS
  // ============================================================================

  /**
   * Find or create a record
   * @param where - Conditions to find by
   * @param data - Data to create if not found
   * @returns Promise resolving to found or created record
   * @public
   */
  public async findOrCreate(
    where: TypedRepositoryOptions<F>,
    data: Record<string, any>,
  ): Promise<T> {
    const model = await this.first(where);
    return model || (await this.create(data));
  }

  /**
   * Update or create a record
   * @param where - Conditions to find by
   * @param data - Data to update or create
   * @returns Promise resolving to updated or created record
   * @public
   */
  public async updateOrCreate(
    where: TypedRepositoryOptions<F>,
    data: Record<string, any>,
  ): Promise<T> {
    const model = await this.first(where);
    if (model) {
      return await this.update(model, data);
    }
    return await this.create(data);
  }
}

/** `{}`, but not an array, a `Map` or a callback: the adapter refuses those itself. */
function isEmptyObject(value: unknown): boolean {
  return (
    Object.prototype.toString.call(value) === "[object Object]" &&
    Object.keys(value as object).length === 0
  );
}
