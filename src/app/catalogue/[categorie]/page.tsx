import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CatalogueBrowser } from "@/components/catalogue-browser";
import { ProductGrid } from "@/components/product-grid";
import { categories } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return categories.map((category) => ({ categorie: category.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ categorie: string }>;
}): Promise<Metadata> {
  const { categorie } = await params;
  const category = categories.find((item) => item.slug === categorie);
  return { title: category ? category.label : "Catalogue" };
}

export default async function CategoryPage({
  params,
}: {
  params: Promise<{ categorie: string }>;
}) {
  const { categorie } = await params;
  const category = categories.find((item) => item.slug === categorie);

  if (!category) notFound();

  return (
    <section className="container-page py-10">
      <nav aria-label="Fil d’Ariane" className="text-xs text-muted">
        <Link href="/catalogue" className="hover:text-foreground">
          Catalogue
        </Link>
        <span aria-hidden="true"> / </span>
        <span>{category.label}</span>
      </nav>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-section">{category.label}</h1>
          <p className="mt-1 text-sm text-muted">{category.description}</p>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <Link
          href="/catalogue"
          className="badge border border-line bg-surface-solid hover:border-accent hover:text-accent"
        >
          Tout
        </Link>
        {categories.map((item) => (
          <Link
            key={item.slug}
            href={`/catalogue/${item.slug}`}
            className={
              item.slug === category.slug
                ? "badge border border-accent bg-accent-soft text-accent"
                : "badge border border-line bg-surface-solid hover:border-accent hover:text-accent"
            }
          >
            {item.label}
          </Link>
        ))}
      </div>

      <Suspense fallback={<ProductGrid category={category.slug} />}>
        <CatalogueBrowser category={category.slug} />
      </Suspense>
    </section>
  );
}
