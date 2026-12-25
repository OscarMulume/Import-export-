// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { demoProducts } from "@/lib/catalogue";
import { depositFor, expectedLabel, preorderErrorMessage } from "@/lib/preorder";
import { emptyShipping } from "@/lib/purchases";
import { createLocalBackend } from "@/lib/store/local-backend";
import { StoreProvider } from "@/lib/store-context";
import { PreorderPanel } from "./preorder-panel";

beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

const product = demoProducts.find((p) => p.slug === "ecouteurs-sans-fil")!;

async function prepare(quantity = 4) {
  const store = createLocalBackend(window.localStorage);
  const snapshot = await store.loadSnapshot();
  await store.saveSettings({ ...snapshot.settings, mobileMoney: { ...snapshot.settings.mobileMoney, mpesa: "+243 810 000 999" } });
  await store.adjustStock(product.id, -(snapshot.products.find((p) => p.id === product.id)?.stock ?? 0), "correction");
  const purchase = await store.savePurchase({
    supplier: "Fournisseur Guangzhou",
    orderedOn: "2026-12-20",
    shippingUsd: 0,
    customsUsd: 0,
    otherUsd: 0,
    notes: "",
    shipping: { ...emptyShipping(), expectedOn: "2027-01-15" },
    lines: [{ productId: product.id, label: "Écouteurs", quantity, unitCostUsd: 5 }],
  });
  await store.setPurchaseStatus(purchase.reference, "ordered");
  return { store, purchase: purchase.reference };
}

function renderPanel() {
  const current = { ...product, stock: 0 };
  return render(
    <StoreProvider>
      <PreorderPanel product={current} />
    </StoreProvider>,
  );
}

describe("précommande (démonstration)", () => {
  it("reste invisible tant que le propriétaire ne l'a pas ouverte", async () => {
    await prepare();
    renderPanel();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("Précommander ce produit")).toBeNull();
  });

  it("précommande avec acompte, puis la boutique la transforme en commande à l'arrivée", async () => {
    const { store, purchase } = await prepare(4);
    await store.savePreorderSettings(true, 30);
    renderPanel();

    expect(await screen.findByText("Précommander ce produit")).toBeTruthy();
    expect(screen.getByText(/Arrivée prévue vers le 15 janvier 2027/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Quantité"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Nom complet"), { target: { value: "Client Test" } });
    fireEvent.change(screen.getByLabelText("Téléphone"), { target: { value: "0810000001" } });
    fireEvent.change(screen.getByLabelText("Commune de livraison"), { target: { value: "Gombe" } });
    fireEvent.change(screen.getByLabelText("Adresse (avenue, numéro, repère)"), { target: { value: "Avenue du test 12" } });
    fireEvent.click(screen.getByLabelText("M-Pesa"));
    fireEvent.click(screen.getByRole("button", { name: "Précommander" }));

    expect(await screen.findByText("Précommande enregistrée")).toBeTruthy();
    expect(screen.getByText("+243 810 000 999")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "J’ai envoyé l’acompte" }));
    expect(await screen.findByText(/La boutique vérifie votre acompte/)).toBeTruthy();

    const [placed] = await store.adminPreorders();
    expect(placed.status).toBe("deposit_declared");
    expect(placed.deposit).toEqual(depositFor({ usd: product.price.usd * 2, cdf: product.price.cdf * 2 }, 30));
    expect((await store.preorderInfo()).products[product.id].available).toBe(2);

    await store.setPreorderStatus(placed.reference, "confirmed");
    await expect(store.convertPreorder(placed.reference)).rejects.toThrow();
    await store.setPurchaseStatus(purchase, "received");
    const order = await store.convertPreorder(placed.reference);
    expect(order.status).toBe("preparing");
    expect(order.adminNote).toContain(placed.reference);
    expect((await store.trackPreorder(placed.reference, "0810000001"))?.orderReference).toBe(order.reference);
  });
});

describe("outils de la précommande", () => {
  it("dit la date sans l'inventer et explique les refus", () => {
    expect(expectedLabel(null)).toBe("Date d’arrivée à confirmer");
    expect(expectedLabel("2027-01-15")).toBe("Arrivée prévue vers le 15 janvier 2027");
    expect(depositFor({ usd: 25, cdf: 70000 }, 30)).toEqual({ usd: 7.5, cdf: 21000 });
    expect(preorderErrorMessage("PREORDER_LIMIT:2")).toBe("2 au plus peuvent encore être précommandés.");
    expect(preorderErrorMessage("PREORDER_LIMIT:0")).toMatch(/entièrement/);
    expect(preorderErrorMessage("autre")).toBeNull();
  });
});
