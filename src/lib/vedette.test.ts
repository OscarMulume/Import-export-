import { describe, expect, it } from "vitest";
import { demoProducts } from "./catalogue";
import { featuredProduct, type PromoSlide } from "./promo";

const affiche = (over: Partial<PromoSlide>): PromoSlide => ({
  id: "a",
  title: "Affiche",
  subtitle: "",
  imageUrl: null,
  productId: null,
  position: 0,
  active: true,
  ...over,
});

describe("produit vedette de la vue éclatée", () => {
  it("prend le produit de la première affiche visible", () => {
    const produit = demoProducts[4];
    expect(featuredProduct([affiche({ productId: produit.id })], demoProducts)?.id).toBe(produit.id);
  });

  it("préfère un produit avec une vraie photo quand aucune affiche ne nomme de produit", () => {
    const avecPhoto = demoProducts.map((p, i) => (i === 2 ? { ...p, imageUrl: "https://exemple.test/p.webp" } : p));
    expect(featuredProduct([], avecPhoto)?.id).toBe(demoProducts[2].id);
  });

  it("ne montre jamais un produit retiré de la vente", () => {
    const retire = demoProducts.map((p, i) => (i === 0 ? { ...p, active: false } : p));
    expect(featuredProduct([affiche({ productId: demoProducts[0].id })], retire)?.id).toBe(demoProducts[1].id);
  });

  it("ne renvoie rien sans produit en vente", () => {
    expect(featuredProduct([], [])).toBeUndefined();
  });
});
