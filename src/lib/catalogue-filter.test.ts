import { describe, expect, it } from "vitest";
import { demoProducts, type Product } from "./catalogue";
import { applyFilters, filtersFromParams, filtersToQuery, isFiltered, matchScore, NO_FILTERS, normalize } from "./catalogue-filter";

const noms = (list: Product[]) => list.map((p) => p.name);

describe("recherche dans le catalogue", () => {
  it("ignore les accents, la casse et les apostrophes", () => {
    expect(normalize("Robe d'été LÉGÈRE")).toBe("robe d ete legere");
    expect(noms(applyFilters(demoProducts, { ...NO_FILTERS, query: "ecouteurs" }))).toEqual(["Écouteurs sans fil"]);
    expect(noms(applyFilters(demoProducts, { ...NO_FILTERS, query: "ÉTÉ" }))).toEqual(["Robe d'été légère"]);
  });

  it("trouve le singulier et le pluriel simples", () => {
    expect(noms(applyFilters(demoProducts, { ...NO_FILTERS, query: "sacs" }))).toEqual(["Sac à dos urbain"]);
    expect(noms(applyFilters(demoProducts, { ...NO_FILTERS, query: "chargeurs usb" }))).toEqual(["Chargeur USB-C rapide"]);
  });

  it("exige tous les mots, et met d'abord les produits dont le nom correspond", () => {
    expect(applyFilters(demoProducts, { ...NO_FILTERS, query: "sac montre" })).toEqual([]);
    const usb = noms(applyFilters(demoProducts, { ...NO_FILTERS, query: "usb" }));
    expect(usb[0]).toBe("Chargeur USB-C rapide");
    expect(usb).toContain("Batterie externe 10 000 mAh");
    expect(matchScore(demoProducts[0], "")).toBe(1);
  });
});

describe("filtres et tri", () => {
  it("garde seulement les articles en stock", () => {
    const list = demoProducts.map((p, i) => (i === 0 ? { ...p, stock: 0 } : p));
    expect(applyFilters(list, { ...NO_FILTERS, inStock: true })).toHaveLength(demoProducts.length - 1);
  });

  it("filtre par prix en dollars, bornes comprises", () => {
    const list = applyFilters(demoProducts, { ...NO_FILTERS, minUsd: 9, maxUsd: 15 });
    expect(list.every((p) => p.price.usd >= 9 && p.price.usd <= 15)).toBe(true);
    expect(noms(list)).toContain("Chargeur USB-C rapide");
    expect(noms(list)).toContain("Batterie externe 10 000 mAh");
  });

  it("trie par prix et par nom", () => {
    const croissant = applyFilters(demoProducts, { ...NO_FILTERS, sort: "prix-croissant" }).map((p) => p.price.usd);
    expect(croissant).toEqual([...croissant].sort((a, b) => a - b));
    const decroissant = applyFilters(demoProducts, { ...NO_FILTERS, sort: "prix-decroissant" }).map((p) => p.price.usd);
    expect(decroissant).toEqual([...decroissant].sort((a, b) => b - a));
    expect(applyFilters(demoProducts, { ...NO_FILTERS, sort: "nom" })[0].name).toBe("Batterie externe 10 000 mAh");
  });

  it("sans filtre, garde l'ordre choisi par la boutique", () => {
    expect(applyFilters(demoProducts, NO_FILTERS)).toEqual(demoProducts);
  });
});

describe("recherche partagée par lien", () => {
  it("lit et écrit l'adresse dans les deux sens", () => {
    const filters = { query: "sac", inStock: true, minUsd: 5, maxUsd: 20, sort: "prix-croissant" as const };
    const query = filtersToQuery(filters);
    expect(query).toBe("?q=sac&stock=1&min=5&max=20&tri=prix-croissant");
    expect(filtersFromParams(new URLSearchParams(query))).toEqual(filters);
  });

  it("ignore les valeurs fausses et remet les bornes dans l'ordre", () => {
    const filters = filtersFromParams(new URLSearchParams("?min=30&max=abc&tri=n-importe&stock=oui"));
    expect(filters).toEqual({ ...NO_FILTERS, minUsd: 30 });
    expect(filtersFromParams(new URLSearchParams("?min=20&max=5"))).toMatchObject({ minUsd: 5, maxUsd: 20 });
    expect(filtersToQuery(NO_FILTERS)).toBe("");
    expect(isFiltered({ ...NO_FILTERS, sort: "nom" })).toBe(false);
    expect(isFiltered({ ...NO_FILTERS, inStock: true })).toBe(true);
  });
});
