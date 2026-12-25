import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CatalogueBrowser } from "@/components/catalogue-browser";
import { ProductGrid } from "@/components/product-grid";
import { categories } from "@/lib/site";

export const metadata: Metadata = {
  title: "Catalogue",
  description: "Vêtements, accessoires, électronique et arrivages importés de Chine, livrés à Kinshasa.",
};

export default function CataloguePage() {
  return (
    <section className="container-page py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-section">Catalogue</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Vêtements, accessoires et électronique. Chaque prix est affiché en dollars américains (USD)
            et en francs congolais (CDF / FC).
          </p>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <span className="badge border border-accent bg-accent-soft text-accent">Tout</span>
        {categories.map((category) => (
          <Link
            key={category.slug}
            href={`/catalogue/${category.slug}`}
            className="badge border border-line bg-surface-solid hover:border-accent hover:text-accent"
          >
            {category.label}
          </Link>
        ))}
      </div>

      <Suspense fallback={<ProductGrid />}>
        <CatalogueBrowser />
      </Suspense>
    </section>
  );
}
