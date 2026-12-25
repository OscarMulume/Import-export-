"use client";

import { ProductCard } from "@/components/product-card";
import { applyFilters, isFiltered, type CatalogueFilters } from "@/lib/catalogue-filter";
import type { CategorySlug } from "@/lib/site";
import { useStore } from "@/lib/store-context";

function Skeleton() {
  return (
    <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="card h-[27rem] animate-pulse bg-surface-alt" />
      ))}
    </div>
  );
}

export function ProductGrid({
  category,
  limit,
  filters,
  onReset,
}: {
  category?: CategorySlug;
  limit?: number;
  filters?: CatalogueFilters;
  onReset?: () => void;
}) {
  const { products, status, stale, error, refresh } = useStore();

  if (status === "loading") {
    return (
      <>
        <p className="sr-only" role="status">
          Chargement du catalogue…
        </p>
        <Skeleton />
      </>
    );
  }

  if (status === "error") {
    return (
      <div className="card mt-6 max-w-xl space-y-2 p-5 text-sm">
        <p className="font-semibold">Le catalogue n’a pas pu être chargé.</p>
        <p className="text-muted">{error ?? "Vérifiez votre connexion internet."}</p>
        <button type="button" className="btn btn-primary" onClick={() => void refresh()}>
          Réessayer
        </button>
      </div>
    );
  }

  const inCategory = category ? products.filter((p) => p.category === category) : products;
  const filtered = filters ? applyFilters(inCategory, filters) : inCategory;
  const list = filtered.slice(0, limit ?? filtered.length);
  const searching = filters ? isFiltered(filters) : false;
  const hasDemo = list.some((product) => product.demo);

  return (
    <>
      {stale ? (
        <p className="mt-4 text-xs text-muted" role="status">
          Hors connexion : affichage du catalogue de votre dernière visite.
        </p>
      ) : null}
      {hasDemo ? (
        <p className="mt-4 text-xs text-muted">
          Les articles marqués « Prix démo » sont des exemples, à remplacer par les vrais produits.
        </p>
      ) : null}
      {filters ? (
        <p className="mt-4 text-sm text-muted" role="status" aria-live="polite">
          {list.length === 0 ? "Aucun article" : list.length === 1 ? "1 article" : `${list.length} articles`}
          {searching ? " pour cette recherche" : ""}
        </p>
      ) : null}
      {list.length === 0 ? (
        searching ? (
          <div className="card mt-4 max-w-xl space-y-2 p-5 text-sm">
            <p className="font-semibold">Aucun article ne correspond.</p>
            <p className="text-muted">Essayez un autre mot, ou élargissez les prix.</p>
            {onReset ? (
              <button type="button" className="btn btn-ghost" onClick={onReset}>
                Effacer la recherche
              </button>
            ) : null}
          </div>
        ) : (
          <p className="mt-6 text-sm text-muted">Aucun article dans cette catégorie pour le moment.</p>
        )
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </>
  );
}
