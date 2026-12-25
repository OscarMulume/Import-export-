import type { Product } from "./catalogue";

/**
 * Recherche, filtres et tri du catalogue, entièrement dans le navigateur : le catalogue est déjà
 * chargé (et gardé hors ligne), donc rien ne part sur le réseau à chaque lettre tapée.
 */
export const SORTS = [
  { value: "pertinence", label: "Pertinence" },
  { value: "prix-croissant", label: "Prix croissant" },
  { value: "prix-decroissant", label: "Prix décroissant" },
  { value: "nom", label: "Nom (A à Z)" },
] as const;

export type SortValue = (typeof SORTS)[number]["value"];

export type CatalogueFilters = {
  query: string;
  inStock: boolean;
  /** Bornes de prix en USD (le prix CDF suit le même produit). */
  minUsd: number | null;
  maxUsd: number | null;
  sort: SortValue;
};

export const NO_FILTERS: CatalogueFilters = { query: "", inStock: false, minUsd: null, maxUsd: null, sort: "pertinence" };

/** Minuscules, sans accents ni apostrophes : « Écouteurs » et « ecouteur » se retrouvent. */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’'`]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Un mot cherché trouve aussi son pluriel ou singulier simple (« sac » ↔ « sacs », « chargeurs » ↔ « chargeur »). */
function wordMatches(haystack: string, word: string): boolean {
  if (haystack.includes(word)) return true;
  if (word.length > 3 && /[sx]$/.test(word)) return haystack.includes(word.slice(0, -1));
  return false;
}

/** Score de pertinence : 0 = ne correspond pas. Le nom pèse plus que la description. */
export function matchScore(product: Pick<Product, "name" | "description">, query: string): number {
  const words = normalize(query).split(" ").filter(Boolean);
  if (words.length === 0) return 1;
  const name = normalize(product.name);
  const description = normalize(product.description);
  let score = 0;
  for (const word of words) {
    if (wordMatches(name, word)) score += name.startsWith(word) ? 4 : 3;
    else if (wordMatches(description, word)) score += 1;
    else return 0;
  }
  return score;
}

export function applyFilters(list: Product[], filters: CatalogueFilters): Product[] {
  const scored = list
    .map((product, index) => ({ product, index, score: matchScore(product, filters.query) }))
    .filter(({ score }) => score > 0)
    .filter(({ product }) => !filters.inStock || product.stock > 0)
    .filter(({ product }) => filters.minUsd === null || product.price.usd >= filters.minUsd)
    .filter(({ product }) => filters.maxUsd === null || product.price.usd <= filters.maxUsd);

  const byName = (a: Product, b: Product) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" });
  scored.sort((a, b) => {
    switch (filters.sort) {
      case "prix-croissant":
        return a.product.price.usd - b.product.price.usd || a.index - b.index;
      case "prix-decroissant":
        return b.product.price.usd - a.product.price.usd || a.index - b.index;
      case "nom":
        return byName(a.product, b.product);
      default:
        // Pertinence : meilleur score d'abord, puis l'ordre du catalogue choisi par la boutique.
        return b.score - a.score || a.index - b.index;
    }
  });
  return scored.map(({ product }) => product);
}

function readNumber(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const n = Number(value.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Filtres lus dans l'adresse (?q=…&stock=1&min=…&max=…&tri=…), pour partager une recherche par lien. */
export function filtersFromParams(params: Pick<URLSearchParams, "get">): CatalogueFilters {
  const sort = params.get("tri");
  let minUsd = readNumber(params.get("min"));
  let maxUsd = readNumber(params.get("max"));
  if (minUsd !== null && maxUsd !== null && minUsd > maxUsd) [minUsd, maxUsd] = [maxUsd, minUsd];
  return {
    query: (params.get("q") ?? "").slice(0, 80),
    inStock: params.get("stock") === "1",
    minUsd,
    maxUsd,
    sort: SORTS.some((s) => s.value === sort) ? (sort as SortValue) : "pertinence",
  };
}

export function filtersToQuery(filters: CatalogueFilters): string {
  const params = new URLSearchParams();
  if (filters.query.trim()) params.set("q", filters.query.trim());
  if (filters.inStock) params.set("stock", "1");
  if (filters.minUsd !== null) params.set("min", String(filters.minUsd));
  if (filters.maxUsd !== null) params.set("max", String(filters.maxUsd));
  if (filters.sort !== "pertinence") params.set("tri", filters.sort);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function isFiltered(filters: CatalogueFilters): boolean {
  return filtersToQuery({ ...filters, sort: "pertinence" }) !== "";
}
