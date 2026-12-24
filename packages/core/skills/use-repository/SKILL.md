---
name: use-repository
description: 'Subclass `RepositoryManager` for data access — declare `source`, `filterBy`, `defaultOptions`, then call `list()`/`listCached()`/`find()`/`create()`/`update()`/`delete()`, the active/cached/cursor variants, and the `filterBy`-aware aggregates `sum()`/`avg()`/`min()`/`max()`/`groupBy()`/`aggregate()`. Triggers: `RepositoryManager`, `FilterRules`, `RepositoryOptions`, `.list`, `.listCached`, `.find`, `.findCached`, `.create`, `.update`, `.delete`, `.sum`, `.avg`, `.min`, `.max`, `.groupBy`, `.aggregate`, `simpleSelectColumns`; "create a repository", "filter rules for a list endpoint", "cursor vs page pagination", "cached vs uncached read", "sum/avg/group-by with filters"; typical import `import { RepositoryManager } from "@warlock.js/core"`. Skip: cache singleton — the `cache-basics` topic of the `warlock-js-cache` skill; use-case pipelines — the `write-use-case` topic; wire mapping — the `define-resource` topic; competing libs `typeorm` Repository, `prisma.client.<model>`, `@nestjs/typeorm`.'
---

# Warlock — use a repository

A repository is a thin wrapper around a Cascade model that centralizes filtering, pagination, and caching. You subclass `RepositoryManager<TModel, TFilter>`, declare `source`/`filterBy`/`defaultOptions`, export a singleton, and call its methods from services. A controller may call a repository for one plain read or write; anything with more than one step (a transaction, an event, a mail, a second model) lives in a service.

## The shape

```ts title="src/app/faqs/repositories/faqs.repository.ts"
import type { FilterRules, RepositoryOptions } from "@warlock.js/core";
import { RepositoryManager } from "@warlock.js/core";
import { Faq } from "../models/faq";

type FaqListFilter = {
  ids?: string[];
  id?: string;
  organization_id?: string;
  project_id?: string;
  status?: string;
};

export type FaqListOptions = RepositoryOptions & FaqListFilter;

class FaqsRepository extends RepositoryManager<Faq, FaqListOptions> {
  public source = Faq;

  public simpleSelectColumns: string[] = ["id"];

  public filterBy: FilterRules = {
    id: "=",
    ids: ["in", "id"],
    organization_id: "=",
    project_id: "=",
    status: "=",
  };

  public defaultOptions: RepositoryOptions = {
    orderBy: { id: "desc" },
  };
}

export const faqsRepository = new FaqsRepository();
```

Five lines do the heavy lifting:

1. **`source = Faq`** — Cascade model the repo wraps; auto-instantiates a `CascadeAdapter`.
2. **`simpleSelectColumns`** — projection used when callers pass `simpleSelect: true`.
3. **`filterBy`** — filter-key → operator map; powers the auto-applied WHERE clauses.
4. **`defaultOptions`** — applied to every call (`orderBy`, default `limit`, etc.). Defaults are trusted: a default `orderBy` always applies, even on columns missing from `sortable` (which only restricts caller-supplied `orderBy`/`sortBy`/`cursorColumn`). A caller `orderBy` naming a non-sortable column is dropped whole and the default `orderBy` applies instead; the warning is logged once per repository and column set.
5. **`new FaqsRepository()`** singleton — import this everywhere; never instantiate again.

The class is intentionally private — only the singleton escapes the module. Scaffold with `npx warlock generate.repository <module>/<entity>`.

## The `filterBy` rules

A `FilterRules` map. Keys are filter input names; values are operators or `[operator, column]` tuples (when the input name differs from the column):

```ts
public filterBy: FilterRules = {
  // input "id" → WHERE id = ?
  id: "=",

  // input "ids" → WHERE id IN (?)
  ids: ["in", "id"],

  // input "name" → WHERE name LIKE %?%
  name: "like",

  // input "price_min" → WHERE price >= ?
  price_min: ["int>=", "price"],

  // input "createdBetween" → WHERE created_at BETWEEN ? AND ?
  createdBetween: ["dateBetween", "created_at"],

  // custom — full control
  search: (value, query, ctx) => {
    query.where((qb) => {
      qb.where("name", "like", value).orWhere("description", "like", value);
    });
  },
};
```

Operators (from `@warlock.js/core/src/repositories/contracts/types.ts`, `FilterOperator`):

- SQL-style: `=`, `!=`, `<>`, `>`, `>=`, `<`, `<=`, `like`, `not like`, `in`, `not in`, `between`, `not between`
- Typed coercion: `int`, `int>`, `int>=`, `int<`, `int<=`, `inInt`, `!int`, `integer`, `float`, `double`, `inFloat`, `number`, `inNumber`, `bool`, `boolean`, `null`, `notNull`, `!null`
- Dates: `date`, `date>`, `date>=`, `date<`, `date<=`, `dateBetween`, `inDate`, `dateTime`, `dateTime>`, `dateTime>=`, `dateTime<`, `dateTime<=`, `dateTimeBetween`, `inDateTime`
- Special: `location`, `scope`, `with`, `joinWith`, `similarTo`

For custom logic, pass a function: `(value, query, context) => void` — mutate `query` directly with the query-builder API.

## Method surface

From `@warlock.js/core/src/repositories/repository.manager.ts`. Every method has an `…Active` counterpart that adds the active-record filter (`isActive = true`), and most have a `…Cached` counterpart that reads/writes through the cache layer.

### Finding

```ts
await repo.find(id);                       // by primary key (or model instance)
await repo.findBy(column, value);
await repo.first(options?);                // first matching `options`
await repo.firstId(options?);              // → id only
await repo.exists(options?);               // → boolean
await repo.idExists(id);                   // → boolean
await repo.last(options?);                 // orderBy id desc

await repo.findCached(id);                 // alias of getCached
await repo.getCached(id);
await repo.getCachedBy(column, value);
await repo.firstCached(options?);

await repo.findActive(id);
await repo.firstActive(options?);
await repo.firstActiveCached(options?);
```

### Listing

```ts
// Page-based (default)
const { data, pagination } = await repo.list({ page: 2, limit: 10, status: "active" });

// Cursor-based
const { data, pagination } = await repo.list({
  paginationMode: "cursor",
  limit: 20,
  cursor: lastSeenId,
  direction: "next",
});

await repo.all(options?);                  // unpaginated array
await repo.listActive(options?);
await repo.listCached(options?);           // page-based + cache
await repo.allCached(options?);
await repo.latest(options?);               // orderBy id desc + paginate
await repo.oldest(options?);
```

### Pagination shape

```ts
// page-based — repo.list({ page, limit })
type PaginationResult<T> = {
  data: T[];
  pagination: {
    limit: number;
    result: number; // count in this page
    page: number; // 1-indexed
    total: number; // total rows
    pages: number; // total pages
  };
};

// cursor-based — repo.list({ paginationMode: "cursor", cursor, limit })
type CursorPaginationResult<T> = {
  data: T[];
  pagination: {
    limit: number;
    result: number;
    hasMore: boolean;
    nextCursor?: string | number;
    prevCursor?: string | number;
  };
};
```

### CRUD

```ts
await repo.create(data); // → created model
await repo.update(id, data); // → updated model
await repo.delete(id); // → void

await repo.updateMany(filter, data); // → number affected, in batches of 500
await repo.updateMany(filter, data, { batchSize: 100 }); // positive integer, else TypeError (default DEFAULT_UPDATE_MANY_BATCH_SIZE, 500)
await repo.deleteMany(filter); // → number affected
await repo.deleteMany((query) => query.where("expires_at", "<", new Date())); // filter: object or callback
await repo.deleteAll(); // every record → number deleted; deleteMany({}) throws

await repo.findOrCreate(where, data);
await repo.updateOrCreate(where, data);
```

A bulk filter is `{ column: value }` equalities or a callback that adds conditions. `updateMany({}, data)` updates every record; `deleteMany({})` throws, so call `deleteAll()` to delete every one. `undefined`, `null`, an array or a callback that adds no condition throws a `TypeError`. All three methods load and write each record, so model events fire and the cache is cleared.

### Counting

```ts
await repo.count(options?);                // → number
await repo.countActive(options?);
await repo.countCached(options?);
```

### Aggregation

```ts
await repo.sum(field, options?);           // → number
await repo.avg(field, options?);           // → number
await repo.min(field, options?);           // → number
await repo.max(field, options?);           // → number

await repo.groupBy<R>(fields, aggregates, options?);  // → R[]
await repo.aggregate<R>(aggregates, options?);        // → R | null
```

Every aggregate applies the repository options **first** — exactly like `count()` — so `filterBy` (and its operator-injection guard), `where`, scopes, and the rest of the repository options scope the aggregate before it executes. Pass the same filter inputs you'd pass to `list()`:

```ts
// filtered scalar aggregates — the filterBy rules apply
const paidTotal = await ordersRepository.sum("total", { status: "paid" });
const avgTicket = await ordersRepository.avg("total", { status: "paid" });

// group-by + aggregate expressions (use the cascade $agg helpers)
import { $agg } from "@warlock.js/cascade";

const byStatus = await ordersRepository.groupBy(
  "status",
  { count: $agg.count(), total: $agg.sum("total") },
  { paidAfter: "2026-01-01" }, // a filterBy key
);

// one summary row over the whole filtered set (null when empty)
const summary = await ordersRepository.aggregate(
  { total: $agg.sum("total"), avg: $agg.avg("total") },
  { status: "paid" },
);
```

`fields` accepts a string, a `string[]`, or a column map; `aggregates` is a map of result alias → aggregate expression. Because filters are applied first, you never have to re-implement `filterBy` logic for a stats endpoint — the same inputs scope the count _and_ the sums.

The default `orderBy`, `select` and cursor position never apply to an aggregate. `groupBy` keeps an `orderBy` the caller passes, on a grouped field or an aggregate alias (`{ orderBy: { total: "desc" } }`).

### Chunking

```ts
await repo.chunk(500, async (rows, index) => {
  // process 500 at a time; return false to stop early
});

await repo.chunkActive(500, async (rows, index) => {});
```

### Cache control

```ts
await repo.clearCache(); // wipe all repo cache
await repo.clearCache({ id: 5 });
await repo.clearModelCache(model);
await repo.cacheModel(model); // manual cache write
```

## Cached vs uncached

`listCached` / `firstCached` / `getCached` etc. hit the cache layer (`@warlock.js/cache`) first; on miss, they execute and cache. Cache invalidation is automatic on `create`/`update`/`delete` events that the adapter listens to.

A cache hit returns models equal to the uncached ones: entries are plain snapshots (`toSnapshot()` / `Model.fromSnapshot()`), so object and array columns stay objects and arrays on PostgreSQL and MongoDB, and dates come back as `Date`s. `isCacheable` is the master switch: a repository property, or app-wide through `repository.isCacheable` in the repository config (typed on `RepositoryConfigurations`).

Use cached methods by default. Drop to uncached when:

- The data changes too fast for the cache TTL to be useful.
- You need transactional consistency with a write you just made (cache invalidation runs after the event fires; a read in the same tick may still hit stale).
- Diagnosing a cache-related bug.

```ts
// Default — go through cache
await faqsRepository.listCached({ organization_id, status: "published" });

// Diagnostic / write-then-read flow — bypass cache
await faqsRepository.list({ organization_id, status: "published" });
```

## Calling from a service

```ts title="src/app/faqs/services/list-faqs.service.ts"
import { faqsRepository, type FaqListOptions } from "../repositories/faqs.repository";

export async function listFaqsService(filters: FaqListOptions) {
  return faqsRepository.listCached(filters);
}
```

```ts title="src/app/faqs/controllers/list-faqs.controller.ts"
import { type GuardedRequestHandler } from "app/auth/requests/guarded.request";
import { listFaqsService } from "../services/list-faqs.service";

export const listFaqsController: GuardedRequestHandler = async ({ request, response }) => {
  const { data, pagination } = await listFaqsService({
    ...request.all(),
    organization_id: request.locals.user.organizationId,
  });

  return response.success({ data, pagination });
};
```

Request input is safe to forward: besides capping `limit` at `maxPerPage` and whitelisting sort/select columns, `list()` / `listCached()` ignore `paginate=false`, `purgeCache` and `cacheKey` when the current request sent them (server code that sets them itself is unaffected). To let clients turn pagination off for one repository, opt in:

```ts
class CategoriesRepository extends RepositoryManager<Category> {
  protected allowClientUnpaginated = true; // default false; app-wide: repository.allowClientUnpaginated
}
```

## Data access goes through the repository

Services and controllers never call a model (`Order.find()`, `Order.create()`, `Order.query()`). Use what `RepositoryManager` already has:

| To get           | Call                                                                            |
| ---------------- | ------------------------------------------------------------------------------- |
| One record by id | `find(id)`                                                                      |
| One by a field   | `findBy(column, value)`, or `first({ ...filters })`                             |
| A list           | `list(filters)`, with the accepted filters declared in `filterBy`               |
| Totals           | `count(filters)`, `sum(field, filters)`, `groupBy(fields, aggregates, filters)` |
| A write          | `create(data)`, `update(id, data)`, `delete(id)`                                |

Do not write a method that only repeats one of these: `findById(id)` returning `find(id)` adds nothing.

## A method of your own

Only for what the built-ins cannot express: joins, raw expressions, complex `OR` trees, several conditions they cannot combine. The query stays inside the repository:

```ts title="src/app/orders/repositories/orders.repository.ts"
class OrdersRepository extends RepositoryManager<Order> {
  public source = Order;

  public paidSince(organizationId: string, since: Date): Promise<Order[]> {
    return this.newQuery()
      .where({ organization_id: organizationId, status: "paid" })
      .where("created_at", ">", since)
      .get();
  }
}
```

`this.newQuery()` returns a fresh `QueryBuilderContract` for the underlying source, with no cache and no filter rules.

`warlock check` warns about a model called from a service or controller (`WL9028`), a repository that does not extend `RepositoryManager` (`WL9029`) and a method that only repeats a built-in (`WL9030`).

## Repository lifecycle hooks

Override in the subclass for cross-cutting behavior:

```ts
class ProductsRepository extends RepositoryManager<Product> {
  public source = Product;

  protected async onCreate(product: Product, data: any) {
    await searchIndex.add(product);
  }

  protected async onUpdate(product: Product, data: any) {
    await searchIndex.update(product);
  }

  protected async onDelete(id: string | number) {
    await searchIndex.remove(id);
  }
}
```

Available hooks: `onCreating`, `onCreate`, `onUpdating`, `onUpdate`, `onSaving`, `onSave`, `onDeleting`, `onDelete`. They run on the repository's `create()`, `update()` and `delete()`, not on `record.save()` or bulk writes. `beforeListing` and `onList` are never called; override `list()` instead.

## Common patterns

### Typed list filter

The second generic on `RepositoryManager` makes `options.<filter>` autocomplete from the caller side:

```ts
type ProductListFilter = {
  category_id?: string;
  price_min?: number;
  price_max?: number;
  in_stock?: boolean;
};

export type ProductListOptions = RepositoryOptions & ProductListFilter;

class ProductsRepository extends RepositoryManager<Product, ProductListOptions> {
  public source = Product;

  public filterBy: FilterRules = {
    category_id: "=",
    price_min: ["int>=", "price"],
    price_max: ["int<=", "price"],
    in_stock: ["bool", "is_in_stock"],
  };
}

// Caller side — typed
await productsRepository.list({ category_id, price_min: 10, in_stock: true });
```

### `simpleSelect` for lightweight payloads

```ts
class UsersRepository extends RepositoryManager<User> {
  public source = User;
  public simpleSelectColumns = ["id", "name", "email"];
}

await usersRepository.list({ simpleSelect: true });
// only id, name, email selected
```

### Custom filter function

```ts
public filterBy: FilterRules = {
  search: (value, query) => {
    query.where((qb) => {
      qb.where("name", "like", `%${value}%`)
        .orWhere("description", "like", `%${value}%`)
        .orWhere("sku", "=", value);
    });
  },
};
```

The third arg is a context object — `{ allValues, dateFormat, ... }` — for filters that compose with other inputs.

## Gotchas

- **One singleton per repository.** Module-export `new FaqsRepository()` at the bottom; everyone imports that. Event listeners are wired on construction — instantiating twice double-registers them.
- **Don't access protected members from outside.** `defaultOptions`, `filterBy`, `cacheDriver`, `name` are `protected` for a reason. Configure via subclass; never reach in.
- **`cursor` pagination owns its sort key.** If you pass `paginationMode: "cursor"` _and_ an `orderBy: { id: "asc" }` that conflicts with the cursor column, the framework warns and ignores your `orderBy`. Use cursor pagination's `direction` and `cursorColumn` options instead.
- **`listCached` only supports page-based pagination.** Cursor mode bypasses the cache.
- **`findCached` is an alias of `getCached`.** Both look up by `id` through the cache. There is no `findCachedBy` — use `getCachedBy(column, value)`.
- **`create`/`update`/`delete`, and `Model.restore()`, clear cache on every write.** That's why `listCached` is usually safe. If you write outside the repository (raw query, bulk insert), the cache won't invalidate — call `repo.clearCache()` manually.
- **The repository owns `clearCache` per repo + per model.** It doesn't reach into other repositories. If a write in one module affects another's cache, invalidate explicitly from a service.
- **Adapter init is `setTimeout(0)` delayed.** Don't call repository methods synchronously inside the constructor — they'll fire before the adapter is ready.
- Cache invalidation cost: by default a write removes the repository namespace (a keyspace scan on Redis). Set `repository.cacheInvalidation: "generation"` (or the protected `cacheInvalidation` property) so a write replaces a generation id instead (constant cost, one extra read per cache lookup); entries then expire after `repository.cacheGenerationTtl` (default `"1d"`).

## See also

- The `create-module` topic — `warlock generate.repository` and where the file lives.
- The `cache-basics` topic of the `warlock-js-cache` skill — the cache singleton behind `listCached` / `getCached`. See sibling skills (`pick-cache-driver`, `use-swr`) for related tasks.
- The `write-use-case` topic — calling repositories from a use-case handler.
- The `define-resource` topic — mapping repository output to the wire format.
- The `create-controller` topic — services that consume repositories from the controller edge.
- The `warlock-conventions` topic — controller → service → repository → model layering.
