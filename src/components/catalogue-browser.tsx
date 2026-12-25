"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ProductGrid } from "@/components/product-grid";
import {
  filtersFromParams,
  filtersToQuery,
  isFiltered,
  NO_FILTERS,
  SORTS,
  type CatalogueFilters,
  type SortValue,
} from "@/lib/catalogue-filter";
import type { CategorySlug } from "@/lib/site";

const field =
  "w-full min-h-11 rounded-xl border border-line bg-surface-solid px-3 text-sm outline-none focus:border-accent";

function priceValue(text: string): number | null {
  if (text.trim() === "") return null;
  const n = Number(text.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Catalogue avec recherche, filtres et tri. Les choix restent dans l'adresse : un lien partagé garde la recherche. */
export function CatalogueBrowser({ category }: { category?: CategorySlug }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [filters, setFilters] = useState<CatalogueFilters>(() => filtersFromParams(searchParams));
  const [minText, setMinText] = useState(filters.minUsd === null ? "" : String(filters.minUsd));
  const [maxText, setMaxText] = useState(filters.maxUsd === null ? "" : String(filters.maxUsd));
  const [open, setOpen] = useState(filters.inStock || filters.minUsd !== null || filters.maxUsd !== null);
  const id = useId();
  const first = useRef(true);

  // L'adresse suit les filtres (sans recharger la page), un court instant après la dernière lettre tapée.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      router.replace(`${pathname}${filtersToQuery(filters)}`, { scroll: false });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [filters, pathname, router]);

  const update = (patch: Partial<CatalogueFilters>) => setFilters((current) => ({ ...current, ...patch }));
  const reset = () => {
    setFilters(NO_FILTERS);
    setMinText("");
    setMaxText("");
  };

  return (
    <>
      <form role="search" className="card mt-5 space-y-3 p-3 sm:p-4" onSubmit={(event) => event.preventDefault()}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor={`${id}-q`} className="sr-only">
            Rechercher un article
          </label>
          <input
            id={`${id}-q`}
            type="search"
            enterKeyHint="search"
            value={filters.query}
            maxLength={80}
            onChange={(event) => update({ query: event.target.value })}
            placeholder="Rechercher : sac, écouteurs, robe…"
            className={field}
            autoComplete="off"
          />
          <div className="flex gap-2">
            <label htmlFor={`${id}-tri`} className="sr-only">
              Trier par
            </label>
            <select
              id={`${id}-tri`}
              value={filters.sort}
              onChange={(event) => update({ sort: event.target.value as SortValue })}
              className={`${field} sm:w-48`}
            >
              {SORTS.map((sort) => (
                <option key={sort.value} value={sort.value}>
                  {sort.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-ghost shrink-0"
              aria-expanded={open}
              aria-controls={`${id}-filtres`}
              onClick={() => setOpen((value) => !value)}
            >
              Filtres
            </button>
          </div>
        </div>

        {open ? (
          <div id={`${id}-filtres`} className="grid gap-3 border-t border-line pt-3 sm:grid-cols-[auto_1fr_1fr] sm:items-end">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-5 w-5 accent-[var(--accent)]"
                checked={filters.inStock}
                onChange={(event) => update({ inStock: event.target.checked })}
              />
              En stock seulement
            </label>
            <div className="space-y-1">
              <label htmlFor={`${id}-min`} className="text-xs font-medium text-muted">
                Prix minimum (USD)
              </label>
              <input
                id={`${id}-min`}
                inputMode="decimal"
                value={minText}
                onChange={(event) => {
                  setMinText(event.target.value);
                  update({ minUsd: priceValue(event.target.value) });
                }}
                placeholder="0"
                className={field}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${id}-max`} className="text-xs font-medium text-muted">
                Prix maximum (USD)
              </label>
              <input
                id={`${id}-max`}
                inputMode="decimal"
                value={maxText}
                onChange={(event) => {
                  setMaxText(event.target.value);
                  update({ maxUsd: priceValue(event.target.value) });
                }}
                placeholder="Sans limite"
                className={field}
              />
            </div>
          </div>
        ) : null}

        {isFiltered(filters) ? (
          <button type="button" className="min-h-11 text-sm font-medium text-accent hover:underline" onClick={reset}>
            Effacer la recherche et les filtres
          </button>
        ) : null}
      </form>

      <ProductGrid category={category} filters={filters} onReset={reset} />
    </>
  );
}
