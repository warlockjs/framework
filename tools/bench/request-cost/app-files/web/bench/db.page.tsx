import type { PageProps } from "@warlock.js/web";
import type { loader } from "./db.setup";

export default function BenchDbPage({ data }: PageProps<typeof loader>) {
  return (
    <main>
      <h1>Bench database page</h1>
      <nav>
        {data.categories.map((category) => (
          <a key={category.id} href="/bench/db">
            {category.name}
          </a>
        ))}
      </nav>
      <p>{data.total} products in this category.</p>
      <ul>
        {data.products.map((product) => (
          <li key={product.id} data-id={product.id}>
            {product.title}: {product.price.toFixed(2)} EGP, {product.stock} in stock,{" "}
            {product.reviews} reviews
          </li>
        ))}
      </ul>
      <h2>Featured</h2>
      <ul>
        {data.featured.map((product) => (
          <li key={product.id}>{product.title}</li>
        ))}
      </ul>
    </main>
  );
}
