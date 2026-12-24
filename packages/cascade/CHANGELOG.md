# Changelog — @warlock.js/cascade

All notable changes to `@warlock.js/cascade` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). `@warlock.js/*` packages are released in lockstep — every package shares the same version number, so a version below may list only the changes that affected this package.

## 5.78.0 - 2026-12-24

### Fixed

- `Model.deleteAll()` exists. The error of `Model.delete()` without a filter, and the docs, have named it since 5.21, but calling it failed with "is not a function". It deletes every record the model's global scopes allow, in one statement, without model events.

## 5.77.1 - 2026-12-24

### Upgrading

- MongoDB now reads `where()` / `orWhere()` as PostgreSQL does: AND binds tighter than OR, and a callback is one group. Most affected queries match fewer documents. One form matches more: an `orWhere()` after a `where(callback)` was treated as a further AND condition, and is now an alternative. Check it where the query ends in `update()` or `delete()`.

### Fixed

- MongoDB: `where(callback).where(callback)`, each callback holding an `orWhere()`, is `(a OR b) AND (c OR d)`. The groups were merged into one `$or`, which widened reads and also `update()` and `delete()`, and let a global scope that holds an OR group be bypassed.
- MongoDB: inside a `where(callback)`, and on any model with a filtering global scope, `where(a).where(b).orWhere(c)` is `(a AND b) OR c`. It was read as `a OR b OR c`, in reads and in `update()` and `delete()`.
- MongoDB: `where(a).orWhere(b).where(c)` is `a OR (b AND c)` instead of `a OR b OR c`, and `where(a).where(callback).orWhere(c)` is `(a AND (callback)) OR c` instead of requiring `a` and `c` together.
- MongoDB: `groupBy([], aggregates)` returns one summary row over the matching documents, as on PostgreSQL. The grouping was dropped and the documents came back, so a repository's `aggregate()` had no figures.
- PostgreSQL: `sum()`, `avg()`, `min()`, `max()` and `countDistinct()` drop the query's `orderBy()` (a scope's too) instead of failing with "must appear in the GROUP BY clause". A grouped query keeps its order.

## 5.77.0 - 2026-12-23

### Added

- `isUniqueViolation(error)`: true when a unique index or primary key refused the write (PostgreSQL `23505`, MongoDB `11000`), for raw driver errors, for the error `save()` and `create()` throw, and through any `cause` chain. It reads error codes, never the message.
- An app whose ids are all of one type can declare it through `ModelIdRegistry`; `model.id`, `generateNextId()` and the ids taken by `find`, `update` and `restore` then use it. The new `ModelId` type names it. Without a declaration the types stay `number | string`.

## 5.74.0 - 2026-12-18

### Fixed

- Docs, the `write-migration` skill and the CLI help described a global phase sort of pending migration SQL that the runner no longer does. Migrations run in file order; a foreign key needs its referenced table created by an earlier migration.

## 5.65.0 - 2026-11-26

### Changed

- A unique-index violation that slips past the `unique` rule now names every column of the index without quotes (`tenantId, receiptFileId`), and the thrown `DatabaseWriterValidationError` carries `constraint`, `columns` and `cause` (the driver error), on PostgreSQL and MongoDB.

### Fixed

- `query().limit(n).update(...)` now changes only the rows `limit()` (with `orderBy()` and `skip()`) selects instead of every match, on PostgreSQL and MongoDB; the returned count is the number of rows changed.
- The transactions skill and docs now say what really shares the transaction: an async call started while the callback runs shares it, work started after the callback returns runs outside it; use `afterCommit()` for events.

## 5.64.0 - 2026-11-23

### Added

- `whereFullText`, `orWhereFullText` and `whereSearch` take an options argument `{ language?, weights? }`. On PostgreSQL `language` picks the text-search configuration (for example `"simple"` for non-English text) and `weights` sets the per-field weight; MongoDB `$text` ignores both. The language was always `english` before, so Arabic and other non-English words never matched.
- A PostgreSQL data source option `textSearchConfig` (default `"english"`, unchanged) sets the default text-search configuration for full-text queries and for `createFullTextIndex` / `addFullText`, so the index expression keeps matching the query. A value that is not a plain identifier falls back to the default; this also applies to a `language` given to an index.
- `whereContains(field, value)` / `orWhereContains` match a case-insensitive substring where `%`, `_` and `\` are literal characters (PostgreSQL `ILIKE` with an `ESCAPE` clause, MongoDB an escaped case-insensitive regex).
- The integration test harnesses (`startPostgresHarness`, `startMongodbHarness`) connect to an existing server when `LOCAL_PG_*` / `LOCAL_MONGO_*` are set, instead of starting a container (`tests/integration/README.md`).

### Changed

- `orWhereFullText` on PostgreSQL now goes through the same builder as `whereFullText` (NULL-safe vectors, same language handling), and `textSearch` uses the data source's default configuration.

### Fixed

- Full-text index weights (`FullTextIndexOptions.weights`) are typed as what each driver takes, the new `FullTextIndexWeight`: the `setweight` letters `"A"` to `"D"` on PostgreSQL, whole numbers from 1 to 99999 on MongoDB. A weight of the other form is refused with a message naming the column; PostgreSQL inlined any value into the index SQL before, so a number gave invalid SQL.
- The MongoDB query parser no longer carries an unused regex branch for `whereSearch`; `whereSearch` is `$text` there, as documented.
- The contract's `textSearch` example no longer passes `{ language }` as if it were an option (the second argument is equality filters), and the docs and the `query-data` skill describe `whereSearch` as full-text search (stemmed whole words on PostgreSQL, `$text` on MongoDB) instead of pattern matching.

## 5.63.1 - 2026-11-22

### Fixed

- PostgreSQL `date` and `date[]` columns read back as a `Date` at UTC midnight of their calendar day, instead of midnight in the Node process time zone (a `date` of `2026-08-24` under `TZ=Africa/Cairo` used to read as `2026-08-23T21:00:00.000Z`). `infinity`, `-infinity` and BC dates stay on `pg`'s parser; `timestamp` and `timestamptz` are unchanged.
- A `types` object passed in `clientOptions` now reaches the PostgreSQL pool and replaces Cascade's built-in parsers; it used to be overwritten.

## 5.63.0 - 2026-11-22

### Fixed

- PostgreSQL migrations stop with a clear error when a column has `.default("word")`, naming the column and pointing to `defaultString()`. The bare word used to be written as raw SQL, which the database rejected as a column reference without naming the column. MongoDB migrations, which ignore column defaults, are unaffected. SQL keywords (`CURRENT_TIMESTAMP`, `NULL`, `TRUE`, ...) in any case, expressions (`NOW()`, `gen_random_uuid()`), numbers (also as strings, such as `"-1"`) and booleans are unchanged. Note that `USER` is a keyword (`CURRENT_USER` in PostgreSQL): a text default of `user` needs `.defaultString("user")`.
- `rollbackMigrations()` and `freshMigrate()` accept `pruneMissing`, and `confirmRollback()` honours it, so a rollback no longer fails on records whose migration file was removed when the option is set.

## 5.60.0 - 2026-11-19

### Added

- `transaction(fn, { savepoint: true })` on PostgreSQL runs a nested call inside a savepoint, so a failing inner block rolls back alone and the outer transaction stays usable. The default (flat join) is unchanged; MongoDB always joins flat. Savepoint blocks started at the same time on one transaction (for example under `Promise.all`) run one after another, and a failed block drops only the `afterCommit()` callbacks it queued.

### Fixed

- A model rebuilt from a cache snapshot (`Model.fromSnapshot()`, used by repository cached reads) has the same values as the one the database returned. Snapshots keep plain objects and arrays, so PostgreSQL `jsonb` and array columns no longer come back as strings on a cache hit. Snapshots stored by earlier versions still load.
- `migrate:export-sql` writes statements in migration order (the order `migrate` runs them) instead of grouping them by kind; the down file is the exact inverse.
- On MongoDB, two `atomic()` upserts of the same new key at the same time no longer fail with a duplicate-key error: the one that loses the race retries and updates the document the other inserted (outside a transaction, up to three tries).

## 5.59.0 - 2026-11-19

### Changed

- Registering a model under a name that is already registered no longer warns while a test file runs under the experimental `tests.lifetime: "worker-isolated"`: each file imports its models again by design, so the duplicates are counted instead (one debug line per file with `WARLOCK_TEST_PROFILE=1`). Every other context warns as before.

## 5.54.0 - 2026-11-16

### Upgrading

- `model.load(...)` and `Model.find(id)` calls made in the same tick are now batched by default: several `find()` calls of one model class run one `whereIn` query, and `load()` calls with the same relations run one relation load, so query listeners and query counts see one query where they saw several. Results, per-call errors and transactions behave as before. A global scope that reads its own `AsyncLocalStorage` (not a `@warlock.js/context` context) cannot be told apart between callers: set `static batchLoads = false` on that model.

### Added

- `query.stream(batchSize?)` is an async iterator on both drivers: `for await (const user of User.query().stream(500))` reads and hydrates one batch per round trip, pages like `chunk()`, and stops reading when you leave the loop.
- MongoDB now supports the relation-existence filters `has()`, `whereHas()`, `orWhereHas()`, `doesntHave()` and `whereDoesntHave()` for hasMany, hasOne, belongsTo and belongsToMany, in reads, counts and pagination. Each filter becomes a `$lookup` ahead of the `$match`, and `orWhereHas` joins the same `$or` as the other conditions. A write (`update()`, `delete()`, `unset()`, `increment()`) on a query holding such a filter, and a `whereHas` callback that filters by another relation, still throw `UnsupportedQueryOperationError`; resolve the ids with `pluck()` and write with `whereIn()`.
- MongoDB `withCount()` now adds the related count (`postsCount`, or the `as` alias) from a `$lookup` with a `$count`, with the same alias and constraint-callback forms as PostgreSQL. The counts run after your filters (and after a `limit()`), or before them when a `where()` or `orderBy()` reads the count field.
- `query.atomic(operations, options?)` on both builders applies update operators to every matching row in one statement, with the builder's filters and the model's global scopes inside it. `Model.atomic()` uses it for models with global scopes, so a scoped atomic write is one round trip instead of an id lookup followed by the write. Models with `fetching`, `hydrating` or `fetched` listeners keep the lookup.
- PostgreSQL `query.prepare(name)` runs a read as a named prepared statement, so the server plans a hot query once per connection. The statement name carries a hash of the SQL text, so reusing a name on a query of another shape never collides.
- `PostgresPoolConfig` types `statement_timeout` and `query_timeout`; the documentation recommends setting a statement timeout so one runaway query cannot hold a pool connection indefinitely.
- `static guarded` on a model lists columns that mass assignment never writes. `merge()`, the object form of `set()`, `create()`, `createMany()`, `save({ merge })` and the data of `findOrCreate()` / `upsert()` skip them (and dot paths inside them), so `user.merge(request.all())` can no longer set `role` or `isAdmin`. `forceMerge()` and `Model.forceCreate()` write guarded columns on purpose from trusted code. The default is an empty list, so existing models behave as before.
- Outside production, the first skipped write of a guarded column logs a warning naming the model and column. `markRawInput(object)` flags an object as raw request input; merging a flagged object into a model logs a one-time reminder to merge validated input.
- Global scopes take a `stamp` option (`addGlobalScope(name, callback, { stamp: { tenantId } })`, or a function evaluated at each insert). The values are written into inserts made by `create()`, `createMany()`, `save()` of a new record and `upsert()` when the caller left the column unset, so a forgotten tenant column no longer creates a row outside every tenant. An upsert writes stamped columns only when it inserts.
- `model.load(...)` calls and `Model.find(id)` calls made in the same tick are batched per model class: `Promise.all(posts.map((post) => post.load("author")))` runs one relation query, and several `find()` calls run one `whereIn` on the primary key. A lone call, a repeated id and any call inside a transaction run exactly as before. Only calls made under the same `@warlock.js/context` stores are grouped (one request, one `run()`), so a tenant global scope always sees its own caller's tenant. `static batchLoads = false` opts a model out.
- `configureSyncFanout({ concurrency })` lets sync jobs for different source documents run side by side; jobs for one document always keep their order. The default stays one job at a time. `flushSyncFanout()` waits for queued jobs.
- `Model.hydrate(row, driver?)` accepts the driver, so a caller hydrating a whole result set resolves it once.

### Changed

- A MongoDB upsert (`Model.atomic()` / `Model.findOneAndUpdate()` with `upsert: true`) generates its `id` only when it inserted a document, in a second write keyed on `_id` right after the insert. An upsert that updates an existing document no longer reserves an id (no counter round trip, no skipped numbers). Supply `id` in `$set` or `$setOnInsert` to choose it yourself, as before.
- MongoDB `joinWith()` now loads the relations (with the same batched queries as `with()`) instead of recording them and doing nothing, and accepts names, an array, the `"id,name"` column shorthand and constraint callbacks.
- `UpdateResult` carries `upsertedId` on MongoDB, and the driver atomic options accept `idOnInsert`.
- A failing sync-event listener is retried on its own (3 attempts) and reported once; the other listeners of the event are no longer run again, and a listener failing for good no longer stops the ones after it.
- A save, delete or restore of a model that has no sync listeners queues no fan-out job.
- Hydrating a row resolves the model's data source once instead of twice, computes the schema's date columns once per model class, and only keeps the strings that could have been turned into dates.
- `QueryBuilderContract.stream()` is optional in the contract. The MongoDB and PostgreSQL builders implement it; a custom builder or test double that does not stream keeps compiling.
- Query builders hydrating a result set resolve the driver once per set and pass it to the hydrate callback (a new optional third argument) and on to `Model.hydrate(row, driver)`, instead of resolving the data source for every row.
- PostgreSQL attaches the result's column types once per result when a builder hydrates it, not as one entry per row. Rows read through `driver.query()` directly behave as before.
- The MongoDB `cursor()` error now points to `cursorPaginate()` and `stream()`.
- Raised the `@mongez` dependency ranges to the 2026-11-16 releases (copper 2.1.4, dotenv 2.0.0, events 2.2.10, reinforcements 4.1.0, supportive-is 3.0.1).

### Fixed

- `cursorPaginate()` on both drivers read the cursor column as a model property, so any cursor column that was not a model member (`createdAt`, for example) produced `undefined` cursors. The cursors are now read with `model.get(column)` (lean rows as properties).
- `findAndUpdate(filter, ops, { upsert: true })` updated only the first matching row. It now updates every matching row and inserts only when none matches.
- MongoDB `withCount()` and `joinWith()` no longer succeed silently without doing anything.
- MongoDB query clones keep `withCount()` entries, so `paginate()` and `chunk()` return the counts.

### Documentation

- Querying, relationships, atomic operations, configuration and the query builder reference pages describe the MongoDB relation filters and counts, `stream()`, `atomic()`, `prepare()`, scoped atomic writes, insert-time upsert ids and the PostgreSQL statement timeout; the query-data, define-relations, paginate-results, perform-atomic-ops and manage-data-sources skills match.
- The CRUD basics page documents `guarded`, `forceMerge()` and `forceCreate()`; the scopes page documents `stamp`; the relationships page documents batched `load()` / `find()` and `batchLoads`; the sync page documents per-listener retry and `configureSyncFanout()`.
- The `define-model`, `define-relations`, `query-data` and `perform-atomic-ops` skills cover the same behaviour.
- The atomic-operations page and the `perform-atomic-ops` skill state that a MongoDB upsert writes its generated `id` in a second write right after the insert, so a crash between the two writes leaves the document without `id`, and how to avoid the window (supply `id` in `$setOnInsert`, or use a transaction).
- The dirty-tracking page now says that setting a field to a value equal to the stored one leaves it clean, matching the tracker.

## 5.53.0 - 2026-11-11

### Upgrading

- **BREAKING** `strictMode` now applies to saves. Under `"strip"` (the MongoDB default, and what a generated project's `modelOptions` sets for PostgreSQL as well) an unknown field is dropped instead of failing validation with `unknownKeys`, and under `"allow"` it is written. Set `static strictMode = "fail"` on the model (or `modelOptions.strictMode: "fail"` on the data source) to keep rejecting unknown fields.
- **BREAKING** MongoDB: nested data written by an update goes through the schema. An update touching `profile.bio` validates the whole stored `profile`, so a stored value that no longer satisfies the schema (a missing required nested field, an unknown key inside a declared `v.object()`) now fails the save with `DatabaseWriterValidationError`, as the same data fails an insert; unsetting a required nested leaf fails the same way. Fix the stored data or the nested schema (`.optional()`, `.allowUnknown()`), or set `static strictMode = "allow"` for undeclared top-level objects.
- MongoDB: under the default `strictMode: "strip"`, nested objects the schema does not declare (`merge({ permissions: {...} })`) are no longer written by an update. Declare them in the schema (or use `v.any()` / `v.record()`), or set `static strictMode = "allow"`.
- **BREAKING** MongoDB: a string `whereLike` pattern with more than two `%` wildcards or longer than 256 characters throws `UnsafeFilterError`. Raise the caps with `driverOptions: { like: { maxWildcards: 10, maxLength: 1000 } }` on the data source.
- **BREAKING** MongoDB: `has`, `whereHas`, `orWhereHas`, `doesntHave` and `whereDoesntHave` throw `UnsupportedQueryOperationError` (they used to ignore the condition). Filter by related ids instead: `whereIn("id", await Post.query().where(...).pluck("authorId"))`.
- MongoDB: `whereDateBetween`, `whereDateNotBetween`, `whereArrayNotContains`, `whereArrayHasOrEmpty`, `whereArrayNotHaveOrEmpty` and `having` now filter (they used to be ignored), so such queries return fewer rows: the rows they always asked for.
- **BREAKING** MongoDB: `update()`, `delete()` and `increment()` on a query with `groupBy` / `having`, an inner join, `unwind` or a vector search throw instead of writing to every document the plain filter matches. Read the ids first and write with `whereIn("id", ids)`.
- MongoDB: the array, JSON and date helpers listed under Security throw `UnsafeFilterError` for an object value or a non-number day, month, year or length, `where("$…", …)` throws, and `whereArrayContains(field, undefined)` throws `UndefinedWhereValueError`. Pass primitives (convert request input with `Number()`), or use `whereRaw({ ... })` for an intentional operator.
- MongoDB: in production (`NODE_ENV=production`) the `query` event no longer fires unless the data source sets `queryEvents: true` (or `logging: true`, or `clientOptions.monitorCommands: true`), so an app whose queries nothing listens to stops paying for command monitoring. The request log of `@warlock.js/core` keeps its query capture (core turns `queryEvents` on when the app left it unset). When something subscribes to `query` events while a data source has them off, one warning per data source names `queryEvents: true`.
- MongoDB: `logging: true` no longer writes document or filter values, and the log entry no longer carries `context.command`.
- `paginate()` / `cursorPaginate()` lower a page size above 1000 to 1000, and throw `UnsafeFilterError` for a non-numeric `limit` or `page` (as do `limit()` and `skip()` on MongoDB). Way back: `paginate({ limit, maxLimit: Infinity })`, also accepted by `Model.paginate()`. Core repositories clamp to their own `maxPerPage` first, so they are unaffected unless it is above 1000.
- PostgreSQL: `has()` with a non-numeric count or an operator outside `=`, `!=`, `<>`, `>`, `>=`, `<`, `<=` throws; the same operators apply to `having()` on an aggregate alias, `whereJsonLength()` and `whereArrayLength()`. A `field::type` cast whose type has several words outside the type-name vocabulary throws.
- PostgreSQL: `whereJsonContainsKey("a.b")`, `whereJsonIsArray`, `whereJsonIsObject` and `whereJsonLength` read the JSON path `a -> 'b'` as documented when `a` is not a table or alias of the query; `posts.meta` on a query over or joining `posts` still means the `posts.meta` column. `selectJson(path, alias)` selects the JSON value under the alias (it used to quote the whole path as one column name), and an arrow path `meta->a->b` reads the nested key `b` (it used to read a key literally named `a->b`).
- `chunk()` on an unordered query reads rows in primary-key (`_id`) order; add an explicit `orderBy()` on another column to keep offset paging. `chunk(0, …)` throws instead of stopping at once.
- `set()`, `merge()` and `unset()` throw for a `__proto__`, `constructor` or `prototype` path segment, or a `__proto__` key in the data. Remove such keys from the input.
- `Model.upsert()` on a model with global scopes runs one extra lookup and throws when its filter matches a row a scope hides. `Model.restore()` / `restoreAll()` on such a model restore only records its scopes let the caller see. For a deliberate cross-tenant upsert or restore, run it where the tenant scope applies no filter.
- Sync fan-out jobs finish one after another; under a burst of saves, embedded copies are brought up to date in order rather than all at once. A sync listener that rejects fails the job, which is retried (3 attempts, re-running every listener of that event) and then logged.
- A `Set` holding objects or a `Map` keyed by objects, in a field that was not written, is no longer reported dirty after another write (it is compared by reference). Values read from the database are not affected.
- The writer caches each model class's validation schema and rebuilds it when `schema` is reassigned, `strictMode` or a timestamp / soft-delete column name changes. Code that mutates `Model.schema` in place after the first save must reassign it instead.

### Security

- `set()`, `merge()` and `unset()` refuse, before anything is written, a path segment `__proto__`, `constructor` or `prototype`, and a `__proto__` key anywhere inside a `set()` / `merge()` value. The dirty tracker used to walk a dot path through `__proto__`, so `model.set({ "__proto__.isAdmin": true })` (a request body passed to `set()`), `model.merge(JSON.parse(...))` or `model.unset("__proto__.toString")` wrote into or deleted from `Object.prototype` for the whole process. A nested key merely named `constructor` stays ordinary data.
- MongoDB: an update wrote nested changes without validating them, so `merge({ permissions: { all: true } })` followed by `save()` reached the database unvalidated, uncast and unstripped, even under `strictMode: "strip"`. A nested change is now validated through its top-level field, with that field's whole current value, exactly as an insert validates it; only the changed leaves are written back, so the update stays partial. An undeclared nested object is stripped (`"strip"`), rejected (`"fail"`) or kept (`"allow"`), like an undeclared column.
- `strictMode` had no effect on saves: the writer configured a copy of the schema and discarded it, so every mode behaved like `"fail"` for an unknown top-level field. `"strip"` now drops unknown fields on insert and update, and `"allow"` writes them. Saves that succeeded before behave the same; only saves that failed with an `unknownKeys` error change.
- `Model.upsert()` ignored global scopes, so with a `tenant` scope an upsert matching another tenant's row by email updated it and returned it. A visible match is now updated by its primary key, a match hidden by a scope throws, and when nothing matches the row is inserted like `create()`.
- `Model.restore()` and `Model.restoreAll()` ignored global scopes, so a "restore from trash" endpoint could restore and return another tenant's record, and `restoreAll()` restored every tenant's trash. Both apply the model's global scopes now, leaving out only the filters whose column is exactly the soft-delete column (`deletedAtColumn`); a scope that also filters other columns keeps them. A record a scope hides throws the same "record not found" error as a missing one.
- MongoDB `whereLike` / `whereNotLike` (and the `like` / `notLike` operators of `where()`) turned every `%` into `.*`, so a search value such as `%a%a%a%a%b` made the database backtrack for seconds on each document. A string pattern may hold at most two `%` wildcards and 256 characters, which keeps `%term%`, `prefix%` and `%suffix` working; a longer pattern throws `UnsafeFilterError`. The new `like` driver option raises the caps (`driverOptions: { like: { maxWildcards, maxLength } }`, defaults `2` and `256`). A leading or trailing `%` is no longer compiled, a number passed as the pattern matches its text instead of crashing, and `likePatternToRegexSource()` applies the same caps.
- The MongoDB driver silently dropped several filters from the pipeline, so reads, updates and deletes built from them reached every document. `whereDateBetween`, `whereDateNotBetween`, `whereArrayNotContains`, `whereArrayHasOrEmpty`, `whereArrayNotHaveOrEmpty`, `having`, `having(condition)` and `havingRaw` now reach the pipeline. `has`, `whereHas`, `orWhereHas`, `doesntHave` and `whereDoesntHave` throw `UnsupportedQueryOperationError` on MongoDB, any other operation the parser cannot translate throws instead of disappearing, and an `update()` / `delete()` / `increment()` on a query holding a stage its filter cannot carry (a `groupBy` / `having`, an inner join, `unwind`, a vector search) throws.
- PostgreSQL `has(relation, operator, count)` wrote the operator and the count into the SQL text, so a count taken from a request (`?min=0 OR true`) was SQL injection. The count is a bound parameter (a whole number; a digit string is accepted), the operator must be one of `=`, `!=`, `<>`, `>`, `>=`, `<`, `<=`, and the comparison is parenthesised. `having()` on a `groupBy` aggregate alias checks its operator the same way.
- PostgreSQL relation filters (`has`, `whereHas`, `orWhereHas`, …) sat outside the global-scope group, so an `orWhereHas` was ORed with the scopes and could return another tenant's or soft-deleted rows. They now sit inside the user conditions, under the scopes.
- MongoDB helpers that put a value in an operator or expression position refuse request-shaped objects: the values of `whereArrayContains` / `whereArrayNotContains` / `whereArrayHasOrEmpty` / `whereArrayNotHaveOrEmpty` / `whereJsonContains` / `whereJsonDoesntContain` and the `filters` of `textSearch()` get the same `$`-key check as `where()`; `whereDay` / `whereMonth` / `whereYear` / `whereJsonLength` / `whereArrayLength` / `whereSize` accept only a finite number and `whereTime` only an `"HH:MM"` / `"HH:MM:SS"` string (an object there could run `$function` JavaScript in the database). Each throws `UnsafeFilterError`.
- MongoDB `where(field, value)` and every other `where*` helper refuse a field name that starts with `$` or holds a `$` segment (`"$where"`, `"$or"`, `"a.$b"`), which on update or delete ran JavaScript or rewrote the filter. Use `whereRaw({ ... })` for an intentional operator.
- PostgreSQL `whereJsonContainsKey`, `whereJsonLength`, `whereJsonIsArray`, `whereJsonIsObject`, `whereArrayLength` and `selectJson` concatenated their path, key and operator into raw SQL, at the top level and inside `where()` callbacks. They now quote the column, escape every JSON key, accept dot (`profile.avatar`) and arrow (`settings->theme`) paths, and check the operator against the comparison set; a first segment that names a table or alias of the query (base table, joined table, join alias) still means `table.column`. `selectExists` quotes its column and `selectAggregate` accepts only `sum`, `avg`, `min`, `max`, `count`, `first`, `last`. A `field::type` cast suffix must be a type name (one word, or a multi-word type such as `double precision` / `timestamp with time zone`), so `email::text is not null or true` is refused.
- The MongoDB query log (`logging: true`) wrote whole command documents, including password hashes, tokens and API keys. It now logs the command, the collection and the shape of the command (field names and value types) only, and a failed command logs its error name and code with the duplicate-key value removed.
- `paginate()` and `cursorPaginate()` accepted any page size, so `paginate({ limit: request.input("limit") })` could load a whole table. `limit` and `page` must be whole numbers (digit strings are accepted), and the page size is capped at the new `maxLimit` option, default `1000`. `limit()` and `skip()` on a MongoDB query also require whole numbers (no ceiling). Refusals throw `UnsafeFilterError`.

### Added

- `queryEvents` connection option (MongoDB): turns command monitoring and the `query` event on or off. When unset it is on outside production; `logging: true` and `clientOptions.monitorCommands` also turn it on.
- Model static `idReservationBlockSize` (number, default `1`): above 1, MongoDB `id` generation reserves that many ids in one counter round trip and hands them out from memory, instead of one round trip per insert. Ids stay unique but are no longer strictly increasing across processes, and ids left in a block when the process stops are never used.

### Changed

- Hydrating a model copies its data once instead of twice and computes no diff. A write copies only the top-level field it reaches into and records the change; the flat map and the diff are rebuilt once, on the next read, so `k` `set()` calls followed by `save()` cost one diff instead of `k + 1`, and untouched fields compare by reference. An insert makes about three full copies of the document instead of eight; `reset()` after a save copies only the fields that changed. Dirty columns, their order, old and new values, removed columns and paths are unchanged.
- The writer builds a model's validation schema once per model class and reuses it instead of cloning the whole schema twice on every save.
- `unique()` and `exists()` validation rules ask the database `exists()` instead of fetching and hydrating a whole model. When the looked-up model has a `fetching`, `hydrating` or `fetched` listener they still use `first()`, so those listeners keep seeing the lookup.
- Atomic writes (`atomic()`, `increase()`, `atomicIncrement()`, `findOneAndUpdate()`, `findAndReplace()`, `findOneAndDelete()`) on a model with no global scope, no own `query()` / builder and no fetch listener go straight to the database instead of first reading every matching id. `findAndUpdate()` reads the matching ids once instead of twice. `atomicIncrement()` / `atomicDecrement()` on a model with no other pending change no longer deep-copies the document.
- Sibling eager-loaded relations (`with("author", "tags", "category")`) run their queries concurrently; they attach in the order named, the first named failure is the one reported, and inside a `transaction()` they still load one at a time.
- Sync fan-out awaits its listeners, so the fan-out queue runs one sync job at a time in commit order instead of starting every target write of a burst at once against the connection pool. A listener that rejects fails the job instead of becoming an unhandled rejection.
- MongoDB command monitoring decoded every reply twice. It is on only when something reads it (`queryEvents`, `logging: true`, or outside production when `queryEvents` is unset). The data-source registry also subscribes to a driver's `query` event only while it has a `query` listener of its own, so PostgreSQL skips its query instrumentation when nobody observes.
- MongoDB `count()` (and every `paginate()` total and `exists()`) no longer runs the query's sort, select projection, `addFields` or unread left joins, which cannot change the count.
- `chunk()` pages by key when the query has no order or is ordered only by the primary key (`_id` on MongoDB): `where id > last order by id limit size`, so late chunks cost the same as early ones, and rows the callback updates or deletes no longer make chunks skip or repeat rows. Other queries page by offset as before.
- PostgreSQL `insertMany()` serializes each document once (it stringified JSON columns twice) and splits a batch that would pass PostgreSQL's 65,535 bind-parameter limit into several statements inside one transaction.
- PostgreSQL `snake_case` naming caches column-name conversions instead of running a regex per column per row, and `joinWith()` computes its relation layout once per query instead of once per row.
- PostgreSQL TTL indexes are purged in batches of at most 5,000 rows (up to 100 batches per run) instead of one unbounded `DELETE`, and a run is skipped while the previous one is still deleting.

## 5.49.0 - 2026-11-08

### Documentation

- The migrations page says `.default("text")` emits the value as raw SQL and a text default needs `.defaultString("text")`.
- The transactions page and the `transaction()` JSDoc no longer say a nested `transaction()` throws: it joins the outer transaction (flat, no savepoints), so code after it runs before the outer commit; use `afterCommit()` for work that must follow the commit.

## 5.47.1 - 2026-11-07

### Documentation

- `get()`, `has()`, `string()`, `number()` and `boolean()` say in their JSDoc that an unset PostgreSQL column reads back as `null`, that `has()` is `true` for it, and that a default applies only to a missing key. The accessors page shows `get(field) ?? fallback` for a fallback that also covers `null`, and the multi-tenant recipe checks `tenantId` with `isFilled()`.

## 5.47.0 - 2026-11-06

### Added

- PostgreSQL pool config accepts `options` (the `options` startup parameter) and `timezone`. MongoDB date helpers were checked: they run in UTC by default and are unaffected.
- `model.isFilled(field)`: `true` when the field exists and is neither `null` nor `undefined`. A column that was never set reads back as `null` on PostgreSQL (and is absent on MongoDB), so `=== undefined` checks pass for it; `has()` is also `true` for a `null` column. `isFilled()` treats both the same way.
- `saved`, `created` and `updated` listeners now receive the change diff in their context (`changes`: each changed column with its `oldValue` / `newValue`, `changedColumns`, plus `isInsert`, `options` and `mode`). Before, the dirty tracker had already reset when these events fired, so a listener could not tell which fields changed. The tracker still resets before the events, so a listener that saves again sees fresh state.
- `model.getLastSaveChanges()` returns the diff of the last successful `save()`, during the post-save events and afterwards. It is empty for an insert.

### Changed

- Behaviour change, PostgreSQL: every connection now starts with its session time zone pinned to `UTC` (sent as the `options` startup parameter, so pooled connections need no extra round trip). Before, the session followed the database server's zone, which shifted `groupByDate` buckets and `whereDate` / `whereDateBetween` results for rows near a day or month boundary whenever that zone was not UTC. Raw SQL such as `now()::date` also runs in UTC now. To choose another zone set `timezone` (e.g. `clientOptions: { timezone: "Africa/Cairo" }`); to keep the server's zone set `timezone: false`. An explicit `-c TimeZone=…` in `options` or in the connection string still wins.

### Fixed

- PostgreSQL pool config forwards every `clientOptions` key `pg` accepts (`statement_timeout`, `query_timeout`, `lock_timeout`, `idle_in_transaction_session_timeout`, `keepAliveInitialDelayMillis`, `allowExitOnIdle`, `client_encoding`, `types`, …) instead of dropping the ones it did not list. Only Cascade's own keys (`naming`, `timezone`, `nativeArrayColumns`, `logging`) are kept out; Cascade's pool defaults still apply.

### Documentation

- The accessors page and the `define-model` / `query-data` skills now state the null contract: an unset column is `null` on PostgreSQL and missing on MongoDB, with the recommended checks.

## 5.46.0 - 2026-11-06

### Added

- `Model.exists(filter?)` returns whether any record matches the filter (or whether the table has any record when no filter is given). It is the static shorthand for `where(filter).exists()`.
- `whereNot` and `orWhereNot` accept every shape `where` does, on both drivers: `whereNot("status", "archived")`, `whereNot("age", "<", 18)`, `whereNot({ status: "banned" })`, besides the existing callback form.

### Fixed

- PostgreSQL: a number array written to an `INTEGER[]` (or any native array) column is now bound as an array. Before, any all-number array was turned into a vector literal first, so Postgres rejected the insert with a malformed array literal.
- PostgreSQL: a string, number or boolean written to a `json` / `jsonb` column is now JSON-encoded, so saving the string `"hello"` no longer fails with "invalid input syntax for type json". The driver learns which columns are `json` / `jsonb` from the same schema lookup it already runs on connect.
- PostgreSQL: `orderBy` on a select alias, such as the `total` of `count(*) AS total`, now orders by that output name instead of failing with "column does not exist".

## 5.40.0 - 2026-10-29

### Fixed

- A manual `const tx = await driver.beginTransaction()` now puts the queries you run afterwards inside the transaction. Before, the transaction was bound only to the driver's own internal step, so on MongoDB your next queries silently ran outside the transaction (no atomicity, and `rollback()` did not undo them), and on PostgreSQL they ran on other pool connections the same way. Now every query the calling flow runs after `await beginTransaction()` uses the transaction's session until `commit()` or `rollback()`, and runs with no session afterwards. Other requests, timers and jobs running at the same time never see it. `transaction(fn)` is unchanged.
- The standalone `cascade migrate` loader skips `*.spec.*` and `*.test.*` files that sit in the migrations folder, so a test beside a migration is no longer imported and registered as one.

## 5.39.2 - 2026-10-27

### Added

- `model.set({ ... })` accepts an object and sets several fields in one call. Each entry behaves exactly like `set(key, value)`: a top-level key replaces the whole field (objects and arrays are never merged), and a dot-path key such as `"settings.theme"` writes only that leaf. Casting, dirty tracking and whole-field updates are the same as the single form. Persisted models drop identity columns from the object, as `merge()` does, and keys that overlap (`settings` with `settings.theme`) throw before anything is written. In a typed model each key is a column, a system column or a dot path, and each value is checked against its column type. So `set` replaces, a dot path targets a leaf, and `merge` deep-merges. The `merge()` JSDoc now says that nested objects are deep-merged and that removed keys are kept.

### Fixed

- Work armed inside `transaction()` (a `setTimeout`, a queue, a fire-and-forget promise) no longer reuses the transaction's session after it ended. Before, a Cascade query in that work ran on the finished MongoDB session and threw `MongoExpiredSessionError: Use of expired sessions is not permitted`, and on PostgreSQL it ran on a pool client that had already been released. Now, once a transaction commits, rolls back or fails, that work runs with no session, outside any transaction: `hasActiveTransaction()` is false, `afterCommit()` runs on the next microtask, and `transaction()` opens a fresh transaction. This covers `transaction()` on both drivers and MongoDB's `beginTransaction()`, including retried MongoDB attempts. Use `afterCommit()` for work that must run after the COMMIT.

## 5.39.1 - 2026-10-26

### Added

- `MigrationRunner` warns while a migration runs long (`still running "<name>", step N of M, <n>s elapsed`, at 30 s and then every 60 s) and never aborts one by default. A hard limit is opt-in: `stepTimeoutMs` option, `setStepTimeout(ms)` / `getStepTimeout()` or the `WARLOCK_MIGRATION_TIMEOUT_MS` environment variable. A migration or transactional batch that exceeds it fails with a message naming it. `MigrationRunner.releaseActiveLocks()` releases the migration lock of a run that is being interrupted. New exports `StepTimeoutError` and `withTimeout`.

### Fixed

- A MongoDB migration that failed part-way now says which step failed (`step 3 of 5: createIndex on "orders"`), how many steps were already applied, that no ledger row was written, and that re-running is safe because index creation is idempotent.
- `MongoDbDriver.connect()` is bounded (server selection plus connect timeout, 30 s each by default) and fails with a clear message instead of waiting silently. `disconnect()` falls back to a forced close when the graceful close stalls for 10 seconds.

## 5.39.0 - 2026-10-26

### Fixed

- `get()` and `set()` on a model declared with a schema type accept Cascade's system columns without declaring them: `id` (`number`), `_id`, `created_at` / `updated_at` (`Date`), `deleted_at` (`Date | null`) and their camelCase spellings. A column the schema declares keeps its own type, so a renamed timestamp or a string `id` goes in the schema. New `ModelSystemColumns` and `ModelColumns` types.
- `set(key, value)` with a wrong value type now reports the value mismatch instead of a misleading error about dot paths. A column named at runtime is set with a key typed `K extends ModelKey<Schema>`.

## 5.38.0 - 2026-10-25

### Added

- `Model.get()` and `Model.set()` are typed from the model's schema type. `get("publishedAt")` is `Date | null`, a column with a `.default()` is never `undefined`, `get(key, default)` drops `null` and `undefined`, and `set(key, value)` rejects a value of the wrong type. Dot paths (`"profile.city"`) stay loosely typed (`any`, or the type argument you pass) so large schemas do not slow the compiler. A model declared without a schema type keeps loose access.
- `ModelData<typeof schema>` (the schema's output type, casts applied), `ModelDataSnapshot<T>`, `ModelKey`, `ModelValue` and `ModelPath` types.
- `model.toDataSnapshot()`: a typed, read-only copy of the model's data without its `hidden` columns, for resources and presenters that want exact types.
- `Model.requestSchema()` returns the model schema without the fields marked `.internal()`, so a server-set field is declared once and request schemas derived from the model omit it. `Model.create()` still accepts those fields.
- In development, reading a schema column as a property (`model.title`) logs one warning per model and column that names `model.get("title")`. Nothing is installed when `NODE_ENV` is `production`.

### Changed

- **BREAKING** For a model declared with a schema type, `get()` and `set()` with a top-level column name that is not in the schema are now type errors. Add the column to the schema, use a dot path, or declare the model without a schema type to keep loose access.

### Fixed

- A model declared with a schema type is assignable to the loose `Model` and `ChildModel` again, so helpers, migrations and `this`-typed statics accept typed models unchanged.

## 5.37.0 - 2026-10-24

### Added

- `Migration.alter` with only `add` (no custom `up`/`down`) derives its `down()`: on SQL it drops the added columns, on document stores it is ledger-only because `up()` changed no documents. The "up without down" warning does not fire for it.
- `dropColumn(column, { destructive: true })` (`DropColumnOptions`), the explicit opt-in to unset a field on a document store during a rollback.
- Rollback plan: `migrationRunner.planRollback(batches)` returns, per migration, the tables/collections dropped or truncated and the fields/columns dropped or unset (`RollbackPlan`, `DestructiveOperation`), with document/row counts from the new optional `countRows` / `countWithColumns` driver methods (implemented for MongoDB, `countRows` for Postgres).
- `confirmRollback({ all, batches, yes, development })` prints that plan and asks for confirmation outside development. `cascade migrate:rollback` and `cascade migrate --fresh` use it and accept `--yes` / `-y` and `--force`.
- `Migration#isDocumentStore`, to guard a SQL-only drop in a hand-written `down()`.

### Changed

- **BREAKING** On document stores (MongoDB), a plain `dropColumn()` / `dropColumns()` inside `down()` is skipped with a warning instead of running `$unset` on every document. Forward drops (`up()`, `drop: [...]`) are unchanged.
- **BREAKING** `cascade migrate:rollback` and `cascade migrate --fresh` print a destructive-operation summary first. Outside development (`NODE_ENV` other than `development`, including unset) a rollback that removes data (table or collection drops, applied field drops) asks for confirmation, and refuses without a terminal.

### Upgrading

- Rollbacks that mirrored an additive alter with `dropColumn()` now leave the field in place on MongoDB. Delete that `down()` for add-only alters (it is derived), or pass `{ destructive: true }` where erasing the data is intended.
- Scripts and CI jobs that run `cascade migrate:rollback` or `cascade migrate --fresh` outside development must pass `--yes` (or `--force`); without a terminal and without the flag they now fail instead of running. Programmatic calls to `rollbackMigrations()` / `freshMigrate()` are unchanged and do not prompt; call `confirmRollback()` first to get the same guard.

## 5.36.0 - 2026-10-22

### Fixed

- Unsetting a stored empty object (`model.unset("field")` on a field holding `{}`) is persisted: the model reports the change and `save()` issues the `$unset`. It was silently skipped, because an empty object has no leaves to diff; a spec only passed by reading a mock call left over from an earlier test.

## 5.35.0 - 2026-10-21

### Fixed

- **BREAKING** Model resources receive hidden columns for public field derivations; `hidden` is enforced on final resource output instead of its input.

### Upgrading

- Resources may now read hidden input. Keep resource output deliberate: hidden top-level names are removed by model serialization, but renamed or nested copies must be excluded by resource code. `resourceColumns` still limits input.

## 5.34.3 - 2026-10-20

### Changed

- Condensed the package agent skill description to at most 450 characters, with API names and package routing guidance.

## 5.34.2 - 2026-10-19

### Fixed

- Remove the redundant loose skill catalog and include package orientation in generated LLM projections.

## 5.34.0 - 2026-10-19

### Removed

- Remove the remaining ESLint and Prettier development dependencies; package linting and formatting use Oxlint/Oxfmt.

## 5.33.0 - 2026-10-19

### Changed

- Use root Oxlint/Oxfmt binaries and configuration for package lint/fix and format scripts. Legacy ESLint/Prettier dependencies and configs remain until the 5.34.0 removal.

## 5.32.0 - 2026-10-18

### Security

- Upgrade esbuild to ^0.28.2, past the Windows development-server advisory [GHSA-g7r4-m6w7-qqqr](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr) (patched in 0.28.1).

### Changed

- Replace the unused classic TypeScript import-organizer development dependency with `@ianvs/prettier-plugin-sort-imports`, compatible with TypeScript 7.
- Pin the package development compiler to TypeScript 7.0.2 and use explicit Node types and source roots with supported module resolution.

## 5.31.0 - 2026-10-18

### Fixed

- The model-events skill uses `Model.globalEvents().on()` for global listeners; the abstract base model's per-model `on()` shortcut requires a concrete subclass.

## 5.29.0 - 2026-10-01

### Changed

- Skills refer to other topics by name instead of file paths, so cross-references keep working after `agent-kit` copies them into an app.

## 5.28.0 - 2026-10-01

### Fixed

- Replacing a nested object on MongoDB (`model.set("nested", obj).save()`) now writes the whole new object with one `$set`, instead of diffing per leaf. Removing keys no longer leaves their parents behind as empty `{}` objects in the stored document. Dotted-path sets (`set("nested.a", v)`) and `merge()` stay partial per-leaf updates, so concurrent writes to other keys still survive. SQL drivers already replace the whole JSON column and are unchanged.
- `unset("nested.x")` now removes the parents it empties (`unset("a.b.c")` on `{ a: { b: { c: 1 } } }` stores no `a`), and the update `$unset`s that parent rather than leaving `{}`. A parent is pruned only when that unset emptied it: an object stored or set as `{}` is left alone, and arrays are never pruned. `unset("nested")` removes the whole object.

## 5.27.0 - 2026-10-01

### Changed

- Dependency: @mongez/supportive-is 3.0 (type-predicate checkers).

## 5.26.0 - 2026-09-30

### Added

- `whereTrusted(conditions)` on the query builder contract applies a code-authored filter without the unsafe-operator check, so MongoDB operators such as `$in` and `$lt` pass through. Never pass request input to it. The PostgreSQL builder throws `UnsupportedQueryOperationError` for operator objects, because its `where()` parser would otherwise bind them as plain values. Custom query builders must implement the new method.
- Migrations can be registered with an origin (`"package"` or `"app"`). Package migrations run before every app migration while preserving the existing `order`, `createdAt`, and name sort within each partition. Direct `register()` calls default to `"app"`.

### Fixed

- Migrations now reject colliding unnamed index definitions before sending DDL to MongoDB or PostgreSQL, with guidance to provide an explicit index name. Declarative alter migrations with a custom `up()` but no `down()` now emit one rollback warning.
- `trustedFilter: true` now works on `atomic()`, `findOneAndUpdate()` and `findAndUpdate()` with an operator filter such as `{ id: { $in: ids } }`. The scoped-write lookup re-ran the filter through `where()`, which rejected the operator, so these calls threw `UnsafeFilterError` even when the filter was trusted. Global scopes (tenant, soft delete) still apply to the write. `findAndUpdate()` now accepts `trustedFilter`.

## 5.25.0 - 2026-09-28

### Added

- Drivers emit public `query` events for settled PostgreSQL SQL and MongoDB commands; `dataSourceRegistry` forwards them with the registered connection name for centralized inspection.

### Fixed

- PostgreSQL `groupByRaw()` now emits and parses its raw GROUP BY operation correctly, including bound parameters.
- MongoDB `lockForUpdate()` now throws the public `UnsupportedLockForUpdateError` with guidance to use a conditional atomic update instead of a nonexistent row lock.
- MongoDB atomic upserts now assign the model's auto-increment `id` on insert without changing an existing document's id.

## 5.24.0 - 2026-09-27

### Added

- PostgreSQL transactions accept transaction-local `settings`, applied safely with parameterized `set_config` calls after `BEGIN`; use them for RLS context, `statement_timeout`, or `search_path` without leaking values to the pool.

### Fixed

- An explicit `null` given to `merge()`/`set()` is now written as NULL on save. Before, an optional, non-nullable column cleared to `null` (for example, restoring a soft-deleted row with `merge({ deletedAt: null })`) was dropped from the update, and the row kept its old value. A required column set to `null` still fails validation.

## 5.23.0 - 2026-09-25

### Added

- Postgres `naming: "snake_case"` (opt-in, default `"preserve"`): camelCase model keys map to snake_case columns in inserts, updates, `where`, `orderBy`, `select`, `groupBy` and joins, and rows come back camelCase. Table names and raw SQL are left as written.
- Static `Model.whereRaw(expression, bindings?)`, matching the other static query entry points (`Model.query().whereRaw(...)` still works).

### Fixed

- Postgres `bigint`/`int8` columns (and int8 arrays) come back as numbers when they fit in a safe integer, so a bigint id passes `v.number()`; larger values stay strings. The parser is installed on Cascade's own pool, not on the global `pg.types`.
- `unique()` / `exists()` on `StringValidator` and `NumberValidator` now return `this`, so `Infer<>` keeps the concrete output type (was `unknown`).

## 5.22.0 - 2026-09-25

### Added

- PostgreSQL TTL indexes register purge jobs and persist retention rules in index comments so jobs restore after reconnect.

### Fixed

- Post-commit sync fan-out retries transient failures without failing committed writes.

## 5.21.0 - 2026-09-25

### Added

- Migration locks: a migration run takes a lock for its whole duration (Postgres advisory lock `warlock:migrations`; MongoDB lock document with a 10-minute TTL). A held lock is waited on for up to 60s, then the run throws naming the holder.

### Changed

- **BREAKING:** `Model.delete()` with no filter throws instead of deleting everything. Pass a filter.
- **BREAKING:** migrations run in authored order; `order` is the primary sort key, so a migration with a non-zero `order` changes run/rollback order. Multi-batch rollback sorts batch DESC, then `createdAt` DESC, and `export .down.sql` orders newest-first. `transactional: false` and `dataSource` are now honoured.
- **BREAKING:** dry runs (`--sql`, `export-sql`, `runAll({ dryRun })`) write nothing — no `up()`/`down()` side effects and no recording.
- **BREAKING:** `isDefault` applies only to the first data source.
- **BREAKING:** model events are emitted under both the class name and the table name (`model.<table>.updated`, or `model.<dataSource>:<table>.updated`). Listeners on either name work.
- **BREAKING:** a unique-constraint violation on insert/update (pg `23505`, mongo `11000`) throws `DatabaseWriterValidationError` (a field error) instead of a raw driver error. The `unique` rule excludes the model's own row on update.
- **BREAKING:** `unique`/`exists`/`databaseModels`/embed rules with an unregistered string model name throw a descriptive error ("did you forget `@RegisterModel()`?"). `exists()` defaults to the primary key, and `uuid` always returns a string.
- **BREAKING:** sync runs after commit and logs failures as `sync.failed`; multi-level sync (`.maxDepth()`) is removed.
- Mongo: `orderByRaw()`/`cursor()` throw instead of being ignored, `raw()` throws a "SQL only" error, `whereDate`/`whereBefore`/`whereAfter` use UTC day boundaries, and transaction callbacks may run more than once (retried on transient errors).
- `defineModel` no longer overrides base-class `strictMode`/`autoGenerateId` unless supplied. Validation no longer calls `console.trace`.

### Fixed

- Postgres driver: `whereLike` with a RegExp (`~*`/`!~*`), `count()`/`exists()` honour `has`/`whereHas`, joins and `groupBy`/`distinct`, and `whereJsonContains` binds a parameter.
- Migrations: `.index()`/`.unique()`/`.vectorIndex()` inside `Migration.alter` `modify` now create the index, and `randomIncrement` takes effect.
- Mongo: replica-set detection runs `hello` once per driver.

## 5.20.0 - 2026-09-24

### Added

- `afterCommit(fn)` — run a side effect only once the transaction has committed. Inside a transaction, `fn` is queued and runs after the outermost COMMIT (in order, awaited one by one); it is discarded on rollback or a failed COMMIT. Outside a transaction, it runs on the next microtask. Errors are logged and never change the transaction result. Use it in model event listeners (`saved`, `created`, ...) for cache clears, sitemap regeneration and emails.

## 5.19.0 - 2026-09-23

### Changed

- Refined package skill-discovery descriptions and regenerated the llms projections.

## 5.17.0 - 2026-09-21

### Fixed

- `where(field, undefined)` / `where(field, operator, undefined)` / `where({ field: undefined })` (and the `orWhere` equivalents, on both the Postgres and MongoDB query builders) now throw `UndefinedWhereValueError` instead of silently reaching the driver. A bound `undefined` used to bind as `= NULL` (SQL) / "field missing" (MongoDB) — a comparison that never matches but never fails either, hiding call sites that forgot to guard a value that turned out to be missing (card 62e0e781: a blog author lookup ran `User.find(post.authorId)` with an undefined id under load). Pass `null` to match NULL explicitly; guard the call site to skip the query when there's no value.
- Postgres pool leaks (card ba1193b4): `beginTransaction()` now releases its client on every path, including when `BEGIN`, `COMMIT` or `ROLLBACK` throws. A failed `COMMIT`/`ROLLBACK` discards the client (`release(error)`) instead of recycling one left in an unknown transaction state, and `transaction()` no longer issues `ROLLBACK` after a failed `COMMIT`. The pool also gets an `error` listener (an idle client dropped by the server no longer crashes the process), `keepAlive`, and a 10s connect timeout.

## 5.13.0 - 2026-09-17

### Upgrading

- On Postgres, `$push` / `$pull` / `$addToSet`, pipeline updates, `arrayFilters` and unknown update operators now throw `UnsupportedUpdateOperationError` instead of being silently ignored. If any code path relied on such an operator being a no-op on Postgres, update it to an operation Postgres supports (or branch by driver) before upgrading.

### Added

- `Model.atomic`, `Model.findOneAndUpdate` and `Model.findAndUpdate` take options: `upsert`, `arrayFilters` (MongoDB), and on `findOneAndUpdate` `returnDocument: "before" | "after"` (default stays `"after"`). A counter or quota can now be filter + `$inc`/`$setOnInsert` + upsert, returning the new document, in one call.
- Update operators `$setOnInsert` and `$addToSet`, and pipeline (array-form) updates such as `[{ $set: { score: { $add: ["$likes", "$shares"] } } }]` (MongoDB).
- `trustedFilter: true` lets a code-authored conditional filter (`{ used: { $lt: 10 } }`) through the operator-injection check on these statics. Filters are still checked by default.
- Postgres upsert runs as `INSERT … ON CONFLICT … DO UPDATE … RETURNING *`. The conflict target is the primary key or a unique index whose columns are all equality keys of the filter.
- `UnsupportedUpdateOperationError` (`operation`, `driver`): what a driver throws when it cannot run part of an update.
- `.lean()` on the query builder: `get` / `first` / `paginate` / `chunk` return plain objects typed as the model schema (`LeanDocument<T>`), with no Model hydration, no driver casting and no `fetched` event. `static hidden` fields are still removed. With `with()` / `joinWith()` it throws `UnsupportedLeanOperationError`. About 1.9x faster than a hydrated read for 10k MongoDB documents.
- `.unwind(field, { preserveNullAndEmptyArrays?, includeArrayIndex? })` and `.addFields(fields)` on the query builder (MongoDB). Both run in call order, so a `where()` after `unwind()` filters the elements. `join({ table, alias, pipeline })` now sends a pipeline `$lookup`.
- `UnsupportedQueryOperationError` (`operation`, `driver`): the Postgres builder throws it for `unwind()` and `addFields()`, so these stages are never dropped without an error.

### Changed

- **BREAKING:** The Postgres driver now throws `UnsupportedUpdateOperationError` for `$push` / `$pull` / `$addToSet`, pipeline updates, `arrayFilters` and unknown operators. It used to ignore `$push` / `$pull` without saying so.
- `Model.atomic` returns modified + upserted count.
- Postgres `findOneAndUpdate` picks its row with `SELECT … LIMIT 1 FOR UPDATE`, matches it by primary key and checks the filter again, so concurrent callers never go past a conditional filter.

### Fixed

- `$dec` on the MongoDB driver was sent to the server as-is and rejected ("Unknown modifier"). It is now converted to a negative `$inc`.
- The MongoDB pipeline parser dropped `$vectorSearch` and `$addFields` stages, so `similarTo()` ran with no vector search and no `score`. It now emits both.
- On MongoDB, a `join()` with a `pipeline` sent a `$lookup` with no pipeline and no join fields.
- On MongoDB, `joinRaw()` and `raw()` were silently dropped from the pipeline. `joinRaw(stage | stages)` now emits the stages verbatim in call order; `raw(pipeline => …)` receives the pipeline built so far and may return a replacement. A SQL string, a non-stage object or a non-array callback result throws `UnsupportedQueryOperationError`.
- On MongoDB, `select([...]).orderBy(field)` did not sort when `field` was not selected, because `$project` ran before `$sort` (hydrated, lean, `first()` and `paginate()` reads). The sort now runs before the projection; sorting by a computed `selectRaw` alias still works, also mixed with unselected fields.

## 5.11.0 - 2026-09-14

### Fixed

- A project that uses no database — or only one of PostgreSQL / MongoDB — no longer fails `npm ls` with missing `pg` / `mongodb` peers; both drivers are now optional peers, and you install the one you use.

## 5.8.0 - 2026-09-13

### Added

- `Migration.foreignId(name)` derives a foreign-key column's type from `migrationDefaults.primaryKey`, so FK columns match the app's chosen primary-key type (integer / bigInteger / uuid).

### Fixed

- Numeric-looking Postgres connection config (e.g. a numeric `DB_NAME`) is coerced to a string via `buildPostgresPoolConfig`, instead of crashing the driver with an inscrutable buffer error.

## 5.7.0 - 2026-09-11

### Fixed

- The Postgres query builder could quote a malformed or empty field path straight into generated SQL, producing a syntactically valid query against the wrong identifier; it now throws naming the offending field path instead.
- The MongoDB pipeline builder could build `$group`, `$lookup`, `$limit`/`$skip`/`$setWindowFields` stages from an empty operation group, producing malformed stages (e.g. `{ $limit: undefined }`, a `$lookup` with no `from`/`localField`/`foreignField`) that MongoDB rejected only at query execution. These now resolve to the documented safe defaults (`null`/skip) instead.
- The dirty-change tracker and the MongoDB migration driver could write or delete the literal key `"undefined"` on a document when a dirty-path segment was missing, instead of leaving the real field untouched.
- The query builder's count and JSON-projection handling could dereference an absent regex capture and throw, instead of falling back to the same empty result its other branches already return.

### Changed

- Internal type-safety hardening elsewhere; no other behaviour change.

## 5.5.0 - 2026-09-07

### Fixed

- Documentation shipped in this package's `skills/` told users to run `pnpm`-specific commands. `pnpm <binary>` has no npm equivalent, so those instructions failed outright for anyone not using pnpm. Commands are now package-manager neutral.

## 5.2.2

- `package.json` now declares `"warlock": { "environment": "server" }` — build-boundary metadata `@warlock.js/web` uses to refuse value-imports of this package from app client code (type-only imports are still allowed; server loaders/controllers/modules are unaffected).

## 4.16.0 - 2026-08-18

### Security

- **NoSQL operator injection via equality filters is now rejected.** `where({ field: value })`, `where(field, value)` and the filter-accepting model statics (`first`, `findFirst`, `findAll`, `count`, `paginate`, `deleteMany`, `deleteOne`, …) treated the value verbatim, so a request-controlled payload such as `{ password: { $ne: null } }` compiled into a MongoDB _operator_ query instead of an equality match — the textbook auth-bypass primitive (`User.first({ email, password })` matched any user). Equality-position values (and top-level object-form keys) containing `$`-prefixed keys now throw `UnsafeFilterError`. Explicit operator APIs are unaffected: `where(field, operator, value)`, `whereIn`/`whereNull`/`whereBetween`/…, and the object form of `whereRaw`. Dotted paths (`"profile.name"`) and plain sub-document equality values remain valid. A `sanitizeFilter` / `sanitizeFilterValue` helper pair is exported for callers who forward request objects to other driver-level APIs
- **String-mode `whereRaw()` / `orWhereRaw()` no longer compiles to `$where` on the MongoDB driver.** Any string expression was wrapped as `{ $where: "<js>" }` — JavaScript executed _inside_ `mongod` for every scanned document (an injection sink whenever any part of the string was request-influenced, and an unindexed full-scan DoS even when trusted), with `?`-bindings substituted by string concatenation rather than real parameterization. The MongoDB parser now throws `UnsafeRawExpressionError` for string expressions and directs callers to the object form (`whereRaw({ $expr: … })`), which keeps working. SQL drivers keep string mode with real bindings
- **`static hidden` — fields `toJSON()` can never emit.** With no `resource`/`toJsonColumns` configured (the quick-start model shape), `toJSON()` — invoked implicitly by `JSON.stringify(model)` / `res.json(model)` — returned the entire raw document, password hashes and tokens included. Models can now declare `static hidden = ["password", …]`; those top-level fields are ALWAYS stripped from `toJSON()` output — with the raw-document default, with `toJsonColumns` (hidden wins), and from the data handed to a `resource` class. Defaults to `[]`, so nothing changes until a model declares hidden fields — but because that default still fails open, cascade now logs a one-time `console.warn` per model whose schema declares a credential-shaped field (`password`/`passwordHash`/`secret`/`token`/`apiKey`/`api_key`, case-insensitive) that no `hidden`/`resource`/`toJsonColumns` covers
- **Atomic/find-and-modify statics now sanitize their filter.** `atomic()`, `findAndUpdate()`, `findOneAndUpdate()`, `findAndReplace()` and `findOneAndDelete()` forwarded their `filter` object straight to the driver — bypassing `where()` and therefore the operator-injection check above, so `{ role: { $ne: "admin" } }` from a request body was still a live operator query on these paths. The filter argument now runs through `sanitizeFilter` and throws `UnsafeFilterError` on `$`-prefixed keys. Update-operator semantics (`$set`/`$inc`/`$unset`/…) are untouched — only the FILTER is checked. Callers who legitimately need operator conditions must express them through the query API (`Model.query().where(…)`) instead of the raw filter argument
- **Residual injection paths closed.** The three-argument equality form `where(field, "=", value)` now sanitizes its value like the two-argument form (other operators are unaffected), and the object form of `whereRaw()`/`orWhereRaw()` rejects the server-side JavaScript operators `$where`, `$function` and `$accumulator` anywhere in the expression (throws `UnsafeRawExpressionError`); `$expr` and the other aggregation operators keep working
- **A `merge()`d primary key can no longer retarget a write at another document.** `performUpdate()` built its filter from `model.get(primaryKey)` _after_ `merge()` had run, so the canonical update-my-profile shape — `model.merge(req.body); await model.save()` — let a body carrying `{ id: "<victim-id>", role: "admin" }` redirect the UPDATE (and the mass-assigned fields with it) onto somebody else's row. Two independent controls now stand between a payload and the write target: (1) an instance captures its primary key at the moment it becomes persisted (`isNew` flipping to `false` — hydration, or the writer after an insert), and `update`/`replace`/`destroy` build their filter from that captured value, exposed as `model.trustedPrimaryKey`; (2) `merge()` on an already-persisted model drops the identity columns (`id`, `_id`, and the configured primary key) instead of applying them — which also covers `save({ merge })`. Identity columns are additionally excluded from the update's `$set`/`$unset`, so an explicit `set("id", …)` on a loaded record no longer rewrites the key of the row it is pinned to (`_id` was never writable in MongoDB anyway); changing a primary key is now a deliberate operation through the atomic/raw APIs. **Creating** a record with an explicit id is unchanged — a new model accepts identity columns — and the writer still merges driver-returned values (generated `_id`, `RETURNING *`) back onto the instance through a framework-internal path that request data never reaches
- **`whereLike` / `whereSearch` string arguments are matched literally instead of compiled as regexes.** `whereLike`, `whereNotLike`, `whereStartsWith`/`whereEndsWith` (and their `Not` variants) and the `$regex` form of `whereSearch` interpolated their argument straight into a MongoDB `$regex`. Wired to a search box — `User.query().whereSearch("name", req.query.q)`, the intended use — that handed the caller the regex engine running inside `mongod`: metacharacters rewrote the match semantics (`^.*$` matches everything, `^a`/`^b` probes read a value back character by character), and a nested-quantifier pattern such as `(a+)+$` backtracked catastrophically against every scanned document. String arguments are now escaped and treated as literals; the SQL `LIKE` wildcard `%` still expands (to `.*`, with runs of `%` collapsed) and matching stays unanchored/substring as this driver documents. An explicit `RegExp` argument — which cannot arrive as JSON — is still used as a pattern, so raw regex remains available to developer-authored queries; never build that `RegExp` from user input. `escapeRegex` / `likePatternToRegexSource` are exported for callers compiling their own patterns. The Postgres path was already parameterized (`ILIKE $1`) and is unchanged
- **`@mongez/*` dependencies bumped to the 2026-08-17 security release**: `@mongez/reinforcements` `^3.3.0` → `^4.0.1`, `@mongez/dotenv` `^1.3.1` → `^1.3.2`, `@mongez/events` `^2.2.6` → `^2.2.7`, `@mongez/supportive-is` `^2.1.3` → `^2.1.4`. Reinforcements 4 adds a prototype-pollution guard to `set`/`merge`/`pick`/`defaults` — the utilities behind `model.set()` / `model.merge()`, i.e. exactly where request-shaped data enters a model — and a ReDoS fix in `repeatsOf`. Its breaking change (`Random` is CSPRNG-backed and no longer honors `Random.seed()`) does not affect cascade: the package imports no `Random` API and seeds nothing. Requires Node 20+, which cascade already targets

## 4.12.0

### Added

- **`listPendingMigrations()`** — the registered migrations that have not executed, **in the order they will execute**, mirroring `listExecutedMigrations()`. The set was already computed inside the runner on every migrate run; `getPendingMigrations()` was `private` and had no read-only exit, so nothing outside could ask "what will run next?" without running it

  Returns `PendingMigration { name, createdAt? }` rather than the migration classes: `MigrationClass` is module-local, so a public API returning it would hand consumers a type they cannot name. It deliberately omits `table`, which `status()` obtains by constructing each migration — instantiating user classes to decorate a listing lets a constructor throw inside the very call meant to report on a broken tree

  `getPendingMigrations()` is now public alongside it. **Both document the trap in their own JSDoc:** only _registered_ migrations can be pending, so a caller that has not registered anything receives `[]` — indistinguishable from a database with nothing pending, and the reason `@warlock.js/core`'s CLI loads before it reports

### Changed

- Declares its own test runner and pins it to an exact version (`vitest@4.1.10`). The package is its own repository, so a runner resolved from a workspace root it may not be cloned with is a runner it cannot rely on. The pin is exact rather than a range because the version moved underneath the suite mid-development on an unrelated install — a suite whose runner can change without anyone choosing it proves less than it appears to

## 4.9.2

### Fixed

- `migrate:rollback` and `migrate:rollback --all` ran `down()` migrations in **apply order** instead of reverse. `getMigrationsToRollback` reversed the executed list and then re-sorted it ascending, which put it straight back into forward order and made the reverse dead code — so a rollback would drop a table before dropping the column added to it, failing with `relation "…" does not exist`. Any batch containing more than one migration was affected; single-migration batches hid it because one item has no order to get wrong
- migration ordering now lives in `migration-order.ts` with an explicit `sortMigrationsForRollback`. The descending sort is required, not cosmetic: the executed list is read back ordered by `batch, name`, so it is alphabetical rather than chronological and simply _not_ re-sorting after the reverse would have produced reverse-alphabetical order — a different wrong answer

## 4.9.1

### Fixed

- `save({ merge })` silently dropped a `Date` written over a column that already held a `Date` — the dirty tracker's merge treated anything `typeof "object"` as mergeable and recursed into the `Date`, which has no own enumerable properties, so nothing was copied and the old value survived. The column never went dirty and `save()` returned `{ success: true, modifiedCount: 0 }` without issuing an `UPDATE`. Only plain objects deep-merge now; `Date`, `Map`, `Set`, `RegExp` and every other class instance replace, matching what `model.data` already did. Writing into an empty column always worked, so only overwrites were affected

## 4.9.0 - 2026-08-06

### Fixed

- migrations ran in **filename order instead of chronological order** on any fresh database. `SQLGrammar.sort` — the comparator that decides execution order across every pending migration — parsed `createdAt` with `new Date()`, which cannot read the `MM-DD-YYYY_HH-MM-SS` stamp the framework's own generator produces; every timestamp became `NaN`, was floored to `0`, and the alphabetical tiebreaker silently decided the whole ordering. A January 2026 migration would run before a December 2025 one
- `parseCreatedAt` now lives in its own module and backs both migration comparators through a shared `compareCreatedAt`, so the two can no longer drift apart — one of them being wrong was the symptom, two comparators sorting the same data by different rules was the defect

## 4.7.0

### Added

- `lockForUpdate({ skipLocked?, noWait? })` — row locking on SELECT (`FOR UPDATE [SKIP LOCKED | NOWAIT]`), the concurrent job-queue claim shape; Postgres-only, the MongoDB driver throws
- `DatabaseDriverContract.supportsSqlSerialization` — capability flag (default `true`); `false` routes the MigrationRunner through direct migration-driver execution

### Fixed

- Postgres model-level `sum`/`avg`/`min`/`max`/`distinct`/`countDistinct`/`pluck`/`value` no longer return `0`/`undefined` — the hydration callback is reset before reading, matching MongoDB
- Postgres `Model.findAndUpdate` / `Model.atomic` now update every matching row instead of one arbitrary row (a hidden `LIMIT 1`; MongoDB was already multi-row)
- Postgres query-builder `update()` / `unset()` now honor the chained `where` filter — previously they updated the whole table
- Postgres query-builder `deleteOne()` deletes exactly one row — the internal `limit(1)` was silently ignored, deleting every matching row
- Postgres pivot `detach(ids)` (and `sync` / `toggle`) works — the driver translates Mongo-style filter operators (`$in`, `$nin`, `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`) instead of binding the operator object literally
- CHECK constraints are no longer silently dropped on the MigrationRunner SQL path — the Postgres serializer emits `ADD CONSTRAINT ... CHECK` for `this.check(...)` and column `.check(...)`
- MongoDB `with()` eager loading is no longer a silent no-op — `get()` runs the relation loader, same wiring as Postgres
- MongoDB pipelines order `$match` before `$project` (SQL semantics), so `select()` before `where()` no longer strips the filter column and returns `[]` — fixes pivot `attach` de-duplication and `sync` / `toggle` deltas
- The MigrationRunner works on MongoDB — migrations execute directly through the migration driver; `exportSQL` stays SQL-only with a clear unsupported error
- MongoDB `dropIndex(table, name)` honors the literal index name — the string form is no longer rewritten to `<name>_1` (the columns-array form keeps the convention name)
- `addGlobalScope` / `addLocalScope` register per-subclass — a scope added on one model (e.g. a soft-delete `notDeleted`) no longer leaks onto every other model

## 4.6.1

### Fixed

- Native Postgres array columns (`TEXT[]` / `JSONB[]`, from `arrayText()` / `arrayJson()`) are now auto-detected by introspecting the schema on connect and bound as raw arrays — no more "malformed array literal" on insert and no need to hand-list `nativeArrayColumns` (which stays as an optional per-connection override, now consulted per-table)
- `transaction()` now flat-nests: a nested `transaction()` joins the active one (same session, sees its uncommitted writes) instead of opening a second, independent transaction — fixes phantom foreign-key violations when a service that opens its own transaction is called inside an outer one (e.g. a seeder creating a row, then a service inserting a child that references it). MongoDB joins too, replacing its "nested not supported" throw

## 4.6.0

### Added

- Fast bulk `Model.createMany(data, options?: { batchSize?; bulk? })` — both paths chunk by `batchSize` (default 500); `bulk: true` routes each chunk to the driver's native multi-row `insertMany` for 10–100× throughput (skips per-row hooks/events; default path preserves them)
- `IdGeneratorContract.generateNextIds({ table, count })` — reserve a contiguous block of auto-increment ids in a SINGLE atomic op (MongoDB). `Model.createMany` (default + bulk) now reserves one id block per chunk instead of one counter round-trip per row; engages only for fixed-increment, auto-generated, id-less rows (random-increment or caller-supplied-id rows fall back to per-row generation)
- `QueryBuilder.groupByDate(column, unit, aggregates?)` — portable date-bucketed `GROUP BY` (`day`/`week`/`month`/`year`) across Postgres `date_trunc` and MongoDB `$dateTrunc`
- `$agg.sum(expr)` now also accepts a typed column expression (`$expr.mul`/`$expr.add`/`$expr.sub`/`$expr.div`/`$expr.col`/`$expr.lit`) so you can sum `price * quantity`; bare-string payload is unchanged. Added `$agg.sumRaw(expression)` raw escape hatch (Postgres `SUM(<raw>)`; throws on MongoDB)
- Column-expression DSL grouped under a single `$expr` object (mirroring `$agg`) — `$expr.col` / `$expr.lit` / `$expr.mul` / `$expr.add` / `$expr.sub` / `$expr.div` / `$expr.raw` — plus `isColumnExpression` / `toColumnExpression` and the `ColumnExpression` / `ColumnExpressionInput` types
- MongoDB id counter (`MasterMind`) now has a lazily-ensured unique index on `{ collection: 1 }` plus a bounded retry on duplicate-key (E11000), closing the cold-start race where two concurrent first inserts into a new collection could reserve overlapping ids/blocks
- `$agg.countDistinct(field)` — a cross-driver grouped distinct-count aggregate (Postgres `COUNT(DISTINCT col)`; MongoDB `$addToSet` in `$group` finalized with `$size` in the renaming `$project`)
- `Model.raw<T>(sql, params)` — typed, transaction-aware raw query that auto-joins the active `transaction()` scope and returns `RawQueryResult<T>`
- `DataSource.raw<T>(sql, params)` — thin transaction-aware passthrough to `driver.query`
- Postgres connection option `nativeArrayColumns` — opt out listed columns (`JSONB[]`/`TEXT[]`/…) from JSON-text encoding so genuine native-array columns keep their `{...}` literal form

### Changed

- `DriverContract.query<T>()` is now typed `Promise<RawQueryResult<T>>` (new `rows` + `rowCount` result type) instead of `Promise<any>`

### Fixed

- Postgres `json`/`jsonb` columns no longer corrupt: object-arrays, string-arrays, mixed arrays, empty `[]` (previously stored as `{}`), and plain objects are now JSON-encoded before binding instead of falling through to a Postgres array literal; the same encoding is applied on the UPDATE `$set` path. The pgvector all-number array form is preserved.
- Insert no longer overwrites a caller-supplied `createdAt` — a backdated value (imports/migrations) is now honored, mirroring the upsert guard, while `updatedAt` is always stamped at persist time
- Insert validation now whitelists the system columns (`id`/`_id`/timestamps/`deletedAt`) like the update path, so a backdated `createdAt` survives strict `strip`/`fail` mode instead of being dropped before reaching the writer
- Corrected the MongoDB id-generator docs that falsely claimed the counter write "participates in active transactions" — it is a standalone, immediately-durable write (no transaction session is attached), so a rolled-back insert leaves the consumed id as a gap, exactly like SQL `SERIAL`

## 4.4.0 - 2026-06-21

### Changed

- **Documented `model.uuid`** — the accessor returns the model's primary id as `string` (where `model.id` is `string | number`); the name is historical and performs no UUID validation.

## 4.2.11

### Added

- `Migration.create` auto-wires the `deletedAt` column when the model's delete strategy is `"soft"` (opt out with `{ softDeletes: false }`)

### Changed

- Require `@mongez/reinforcements` ≥ 3.3.0 — the update validator now uses its new `when` helper for conditional schema fields

### Fixed

- Soft `destroy()` now sets `deletedAt` on the in-memory model — the instance was left stale before
- Update validation no longer strips or rejects the `deletedAt` column under strict mode (now whitelisted like the timestamps)

## 4.2.1

### Fixed

- Ship the `bin` folder so the `cascade` CLI works from the published package — it was omitted from the 4.2.0 build.

## 4.2.0

### Changed

- MongoDB and PostgreSQL drivers now log a failed initial `connect()` at `log.fatal` (was `log.error`) — a boot-time database connection failure is unrecoverable, so `fatal` keeps "page on fatal only" alerting clean. Per-query and disconnect failures stay at `error`.

### Fixed

- PostgreSQL `increment` / `decrement` (and the `*Many` variants) bound the amount as `$1`, colliding with the first filter placeholder (`SET n = n + $1 WHERE id = $1`) so every filtered counter update wrote the wrong number; the amount now binds after the filter params.

## 4.1.15

- Baseline — per-package changelog tracking starts at this version.
