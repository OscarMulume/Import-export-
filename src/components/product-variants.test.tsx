// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CART_STORAGE_KEY } from "@/lib/cart";
import { CartProvider } from "@/lib/cart-context";
import { demoProducts } from "@/lib/catalogue";
import { createLocalBackend } from "@/lib/store/local-backend";
import { withVariants } from "@/lib/store/supabase-backend";
import { StoreProvider } from "@/lib/store-context";
import { ProductDetail } from "./product-detail";

const tshirt = demoProducts[0];

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(`slug=${tshirt.slug}`),
}));

beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

describe("fiche produit avec tailles et couleurs", () => {
  it("demande de choisir une variante, grise celle qui est épuisée, puis ajoute la bonne au panier", async () => {
    const store = createLocalBackend(window.localStorage);
    const m = await store.saveVariant(tshirt.id, { label: "M · Noir", sort: 0, active: true });
    await store.saveVariant(tshirt.id, { label: "L · Blanc", sort: 1, active: true });
    await store.adjustVariantStock(m.id, 4, "restock");

    render(
      <StoreProvider>
        <CartProvider>
          <ProductDetail />
        </CartProvider>
      </StoreProvider>,
    );

    expect(await screen.findByRole("group", { name: "Taille ou couleur" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Choisissez une taille ou une couleur" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("radio", { name: /L · Blanc/ }) as HTMLInputElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("radio", { name: "M · Noir" }));
    expect(screen.getByText("En stock pour M · Noir.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ajouter au panier" }));
    expect(JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY) ?? "[]")).toEqual([
      { productId: tshirt.id, quantity: 1, variantId: m.id },
    ]);
  });
});

describe("variantes lues dans la base", () => {
  it("rattache chaque variante à son produit, et laisse les autres produits tels quels", () => {
    const products = withVariants(demoProducts.slice(0, 2), [
      { id: "v1", product_id: tshirt.id, label: "M", size: "M", color: null, stock: 3, active: true, sort: 0 },
    ]);
    expect(products[0].variants).toEqual([{ id: "v1", label: "M", size: "M", color: undefined, stock: 3, active: true, sort: 0 }]);
    expect(products[1].variants).toBeUndefined();
    expect(withVariants(demoProducts, [])).toBe(demoProducts);
  });
});
