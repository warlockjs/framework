const products = Array.from({ length: 260 }, (_, i) => ({
  id: 1000 + i,
  slug: `item-${i}-${(i * 7919) % 104729}`,
  title: `Product ${i} ${["linen shirt", "leather bag", "wool scarf", "silk dress", "cotton tee"][i % 5]}`,
  price: ((i * 137) % 9000) / 10 + 49.9,
}));

export default function StorePage() {
  return (
    <main>
      <h1>Store</h1>
      <ul className="grid">
        {products.map((p) => (
          <li key={p.id} className="product-card" data-id={p.id}>
            <a href={`/products/${p.slug}`}>
              <img
                src={`/assets/p/${p.id}.webp`}
                alt={p.title}
                loading="lazy"
                width={320}
                height={400}
              />
              <span className="title">{p.title}</span>
              <span className="price">{p.price.toFixed(2)} EGP</span>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
