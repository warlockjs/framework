// Seeds the SQLite file that the bench's /bench/db page reads (see app-files/web/bench/bench-db.server.mjs).
// Deterministic: the same rows on every machine. Used by setup-app.mjs; `node seed-db.mjs <file>` runs it alone.
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CATEGORY_COUNT = 12;
export const PRODUCT_COUNT = 2000;
export const REVIEW_COUNT = 6000;

/** Creates `file` (replacing it) with categories, products and reviews. Needs `node:sqlite` (Node 22.5+). */
export function seedDatabase(file) {
  const sqlite = process.getBuiltinModule?.("node:sqlite");
  if (!sqlite)
    throw new Error("node:sqlite is not available; the db page bench needs Node 22.5 or newer.");
  mkdirSync(path.dirname(file), { recursive: true });
  rmSync(file, { force: true });
  const db = new sqlite.DatabaseSync(file);
  let seed = 11;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648);
  db.exec(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL);
    CREATE TABLE products (
      id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL, title TEXT NOT NULL, slug TEXT NOT NULL,
      price REAL NOT NULL, stock INTEGER NOT NULL, featured INTEGER NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE reviews (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL, rating INTEGER NOT NULL, body TEXT NOT NULL);
    CREATE INDEX products_category_created ON products (category_id, created_at DESC);
    CREATE INDEX products_featured ON products (featured, created_at DESC);
    CREATE INDEX reviews_product ON reviews (product_id);
  `);
  db.exec("BEGIN");
  const category = db.prepare("INSERT INTO categories VALUES (?, ?, ?)");
  for (let id = 1; id <= CATEGORY_COUNT; id++) category.run(id, `Category ${id}`, `category-${id}`);
  const product = db.prepare("INSERT INTO products VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  for (let id = 1; id <= PRODUCT_COUNT; id++) {
    product.run(
      id,
      (id % CATEGORY_COUNT) + 1,
      `Product ${id} ${["linen shirt", "leather bag", "wool scarf", "silk dress", "cotton tee"][id % 5]}`,
      `item-${id}-${next() % 100000}`,
      (next() % 90000) / 100 + 9.9,
      next() % 200,
      id % 50 === 0 ? 1 : 0,
      1_700_000_000 + id * 3600,
    );
  }
  const review = db.prepare("INSERT INTO reviews VALUES (?, ?, ?, ?)");
  for (let id = 1; id <= REVIEW_COUNT; id++)
    review.run(
      id,
      (next() % PRODUCT_COUNT) + 1,
      (next() % 5) + 1,
      `Review ${id}: a sentence a customer would write about the product.`,
    );
  db.exec("COMMIT");
  db.close();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = path.resolve(process.argv[2] ?? "bench.sqlite");
  seedDatabase(file);
  console.error(`seeded ${file}`);
}
