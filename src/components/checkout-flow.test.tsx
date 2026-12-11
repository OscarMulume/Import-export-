// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEMO_STOCK, demoProducts } from "@/lib/catalogue";
import { CART_STORAGE_KEY } from "@/lib/cart";
import { CartProvider } from "@/lib/cart-context";
import { LOCAL_ORDERS_KEY, LOCAL_STORE_KEY } from "@/lib/store/local-backend";
import { StoreProvider } from "@/lib/store-context";
import { CheckoutFlow } from "./checkout-flow";

const ecouteurs = demoProducts.find((p) => p.slug === "ecouteurs-sans-fil")!;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify([{ productId: ecouteurs.id, quantity: 2 }]));
});

afterEach(() => {
  cleanup();
});

describe("parcours client (démonstration locale)", () => {
  it("commande avec livraison à Gombe et paiement à la livraison, puis décrémente le stock", async () => {
    render(
      <StoreProvider>
        <CartProvider>
          <CheckoutFlow availableLogos={[]} />
        </CartProvider>
      </StoreProvider>,
    );

    fireEvent.change(await screen.findByLabelText(/Nom complet/), { target: { value: "Client Test" } });
    fireEvent.change(screen.getByLabelText(/Téléphone/), { target: { value: "+243 810 000 000" } });
    fireEvent.change(screen.getByLabelText(/Commune de livraison/), { target: { value: "Gombe" } });
    fireEvent.change(screen.getByLabelText(/Adresse/), { target: { value: "Avenue du test 12, Gombe" } });
    fireEvent.click(screen.getByLabelText(/Paiement à la livraison/));
    fireEvent.click(screen.getByRole("button", { name: "Valider la commande" }));

    expect(await screen.findByText("Commande enregistrée")).toBeTruthy();

    const orders = JSON.parse(window.localStorage.getItem(LOCAL_ORDERS_KEY) ?? "[]") as {
      totals: { usd: number; cdf: number };
      delivery: { usd: number };
      paymentMethod: string;
    }[];
    expect(orders).toHaveLength(1);
    expect(orders[0].paymentMethod).toBe("cash");
    expect(orders[0].delivery.usd).toBe(2);
    expect(orders[0].totals.usd).toBe(ecouteurs.price.usd * 2 + 2);

    const snapshot = JSON.parse(window.localStorage.getItem(LOCAL_STORE_KEY) ?? "{}") as {
      products: { id: string; stock: number }[];
    };
    expect(snapshot.products.find((p) => p.id === ecouteurs.id)?.stock).toBe(DEMO_STOCK - 2);
    await waitFor(() => expect(window.localStorage.getItem(CART_STORAGE_KEY)).toBe("[]"));
  });

  it("n’affiche pas de moyen mobile money tant qu’aucun numéro n’est configuré", async () => {
    render(
      <StoreProvider>
        <CartProvider>
          <CheckoutFlow availableLogos={[]} />
        </CartProvider>
      </StoreProvider>,
    );
    await screen.findByLabelText(/Nom complet/);
    expect(screen.queryByLabelText(/M-Pesa/)).toBeNull();
    expect(screen.getByLabelText(/Paiement à la livraison/)).toBeTruthy();
  });
});
