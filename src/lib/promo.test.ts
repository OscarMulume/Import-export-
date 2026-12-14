import { describe, expect, it } from "vitest";
import { demoProducts } from "./catalogue";
import { demoSlides, MAX_ACTIVE_SLIDES, moveSlide, validateSlide, visibleSlides, type PromoSlide } from "./promo";
import { supplierWhatsappLink, validateSupplierMessage } from "./purchases";

const products = demoProducts.map((p) => ({ ...p }));

function slide(id: string, position: number, extra: Partial<PromoSlide> = {}): PromoSlide {
  return {
    id,
    title: `Affiche ${id}`,
    subtitle: "",
    imageUrl: "https://example.com/a.jpg",
    productId: null,
    position,
    active: true,
    ...extra,
  };
}

describe("carrousel « meilleurs produits »", () => {
  it("demande un titre et une photo ou un produit", () => {
    expect(validateSlide({ ...slide("a", 0), title: "" })).toHaveLength(1);
    expect(validateSlide({ ...slide("a", 0), imageUrl: null })).toHaveLength(1);
    expect(validateSlide({ ...slide("a", 0), imageUrl: null, productId: products[0].id })).toEqual([]);
  });

  it("montre les affiches actives, dans l'ordre, sans produit retiré de la vente", () => {
    const retired = { ...products[1], active: false };
    const list = [
      slide("c", 2),
      slide("a", 0),
      slide("masquee", 1, { active: false }),
      slide("retire", 3, { imageUrl: null, productId: retired.id }),
    ];
    const visible = visibleSlides(list, [products[0], retired]);
    expect(visible.map((s) => s.id)).toEqual(["a", "c"]);
    const many = Array.from({ length: 12 }, (_, i) => slide(String(i), i));
    expect(visibleSlides(many, products)).toHaveLength(MAX_ACTIVE_SLIDES);
    expect(visibleSlides(undefined, products)).toEqual([]);
  });

  it("échange deux affiches voisines et renvoie seulement celles qui bougent", () => {
    const list = [slide("a", 0), slide("b", 1), slide("c", 2)];
    expect(moveSlide(list, "b", -1).map((s) => [s.id, s.position])).toEqual([
      ["b", 0],
      ["a", 1],
    ]);
    expect(moveSlide(list, "a", -1)).toEqual([]);
    expect(moveSlide(list, "c", 1)).toEqual([]);
  });

  it("crée des affiches de démonstration à partir du catalogue, sans rien inventer", () => {
    const demo = demoSlides(products);
    expect(demo).toHaveLength(3);
    expect(demo[0].productId).toBe(products[0].id);
    expect(demo[0].title).toBe(products[0].name);
  });
});

describe("échanges fournisseurs", () => {
  it("prépare un lien WhatsApp seulement avec un numéro complet", () => {
    expect(supplierWhatsappLink("+86 138 0000 0000")).toBe("https://wa.me/8613800000000");
    expect(supplierWhatsappLink("+86 138 0000 0000", "Prix pour 200 ?")).toBe(
      "https://wa.me/8613800000000?text=Prix%20pour%20200%20%3F",
    );
    expect(supplierWhatsappLink("123")).toBeNull();
    expect(supplierWhatsappLink("")).toBeNull();
  });

  it("refuse un message vide", () => {
    const draft = { supplierId: "f1", direction: "out" as const, channel: "whatsapp" as const, body: "  " };
    expect(validateSupplierMessage(draft)).toHaveLength(1);
    expect(validateSupplierMessage({ ...draft, body: "Bonjour" })).toEqual([]);
  });
});
