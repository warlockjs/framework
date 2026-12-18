// Bench-only data access for the /bench/db page: five reads against a seeded SQLite file (node:sqlite, built into
// Node 22.5+, so the bench app needs no extra dependency and no service). Plain .mjs so that
// tools/bench/request-cost/db-loader.mjs can run the very same queries without the framework.
// The queries are synchronous underneath; each sits behind an async function and an await, as a database
// driver's would. There is no network wait, so this is the CPU of query + row mapping, not of a remote database.
import path from "node:path";

// node:sqlite prints an ExperimentalWarning when first loaded; keep it out of the bench's server log.
const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...rest) =>
  String(warning).includes("SQLite") ? undefined : emitWarning.call(process, warning, ...rest);
let sqlite;
try {
  sqlite = process.getBuiltinModule("node:sqlite");
} finally {
  process.emitWarning = emitWarning;
}

let statements;

function open() {
  const file = process.env.BENCH_DB ?? path.join(process.cwd(), "bench-data", "bench.sqlite");
  let db;
  try {
    db = new sqlite.DatabaseSync(file, { readOnly: true });
  } catch (error) {
    throw new Error(
      `bench database not found at ${file}; run setup-app.mjs (or set BENCH_DB): ${error.message}`,
    );
  }
  statements = {
    count: db.prepare("SELECT COUNT(*) AS total FROM products WHERE category_id = ?"),
    list: db.prepare(
      "SELECT id, title, slug, price, stock FROM products WHERE category_id = ? ORDER BY created_at DESC LIMIT 20 OFFSET ?",
    ),
    categories: db.prepare("SELECT id, name, slug FROM categories ORDER BY id"),
    featured: db.prepare(
      "SELECT id, title, slug, price FROM products WHERE featured = 1 ORDER BY created_at DESC LIMIT 4",
    ),
    ratings: db.prepare(
      "SELECT product_id, COUNT(*) AS reviews, AVG(rating) AS rating FROM reviews WHERE product_id IN (SELECT value FROM json_each(?)) GROUP BY product_id",
    ),
  };
  return statements;
}

// Rows from node:sqlite have a null prototype; map them to plain objects the way an ORM would.
const plain = (rows) => rows.map((row) => ({ ...row }));

/** The page's data: 5 reads (count, a list of 20, categories, featured, rating aggregates for the 20). */
export async function loadDbPage(categoryId = 3, offset = 0) {
  const s = statements ?? open();
  const total = await (async () => s.count.get(categoryId).total)();
  const products = await (async () => plain(s.list.all(categoryId, offset)))();
  const categories = await (async () => plain(s.categories.all()))();
  const featured = await (async () => plain(s.featured.all()))();
  const ratings = await (async () =>
    plain(s.ratings.all(JSON.stringify(products.map((product) => product.id)))))();
  const byProduct = new Map(ratings.map((row) => [row.product_id, row]));
  return {
    categoryId,
    total,
    categories,
    featured,
    products: products.map((product) => ({
      ...product,
      reviews: byProduct.get(product.id)?.reviews ?? 0,
      rating: byProduct.get(product.id)?.rating ?? null,
    })),
  };
}
