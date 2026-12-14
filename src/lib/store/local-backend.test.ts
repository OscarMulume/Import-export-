import { beforeEach, describe, expect, it } from "vitest";
import { createLocalBackend, type KeyValueStorage } from "./local-backend";
import type { StoreBackend } from "./types";

function memoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const customer = {
  name: "Client Démo",
  phone: "+243 820 000 002",
  commune: "Limete",
  address: "Avenue des Poids lourds 5, Limete",
};

let store: StoreBackend;

beforeEach(() => {
  store = createLocalBackend(memoryStorage(), { now: () => new Date(2026, 11, 11), random: () => 0.42 });
});

async function stock(id: string): Promise<number> {
  const snapshot = await store.loadSnapshot();
  return snapshot.products.find((p) => p.id === id)?.stock ?? -1;
}

describe("boutique locale (démonstration)", () => {
  it("part du catalogue et des 4 zones de démonstration", async () => {
    const snapshot = await store.loadSnapshot();
    expect(snapshot.products).toHaveLength(9);
    expect(snapshot.zones.map((z) => z.id)).toEqual(["centre", "sud", "ouest", "est"]);
    expect(snapshot.settings.cashOnDelivery).toBe(true);
  });

  it("enregistre une commande, ajoute la livraison et décrémente le stock", async () => {
    const order = await store.placeOrder({
      customer,
      lines: [{ productId: "acc-001", quantity: 2 }],
      paymentMethod: "cash",
    });
    expect(order.zone.id).toBe("sud");
    expect(order.subtotal).toEqual({ usd: 32, cdf: 90000 });
    expect(order.totals).toEqual({ usd: 35, cdf: 98400 });
    expect(await stock("acc-001")).toBe(8);
  });

  it("refuse plus que le stock disponible", async () => {
    await expect(
      store.placeOrder({ customer, lines: [{ productId: "acc-001", quantity: 11 }], paymentMethod: "cash" }),
    ).rejects.toMatchObject({ code: "OUT_OF_STOCK" });
    expect(await stock("acc-001")).toBe(10);
  });

  it("suit une commande avec la référence et le téléphone seulement", async () => {
    const order = await store.placeOrder({
      customer,
      lines: [{ productId: "ele-001", quantity: 1 }],
      paymentMethod: "mpesa",
    });
    expect(await store.trackOrder(order.reference, "0999999999")).toBeNull();
    expect((await store.trackOrder(order.reference.toLowerCase(), "0820000002"))?.reference).toBe(
      order.reference,
    );
    const declared = await store.declarePayment(order.reference, customer.phone);
    expect(declared.status).toBe("awaiting_confirmation");
  });

  it("remet le stock en rayon une seule fois à l'annulation", async () => {
    const order = await store.placeOrder({
      customer,
      lines: [{ productId: "vet-002", quantity: 4 }],
      paymentMethod: "cash",
    });
    expect(await stock("vet-002")).toBe(6);
    await store.setOrderStatus(order.reference, "cancelled");
    await store.setOrderStatus(order.reference, "cancelled");
    expect(await stock("vet-002")).toBe(10);
    await expect(store.setOrderStatus(order.reference, "paid")).rejects.toThrow();
  });

  it("crée un produit, ajuste son stock et le retire de la vente", async () => {
    const created = await store.saveProduct({
      slug: "",
      name: "Pagne wax 6 yards",
      category: "vetements",
      description: "Arrivage de test.",
      price: { usd: 20, cdf: 56000 },
      active: true,
      tone: { from: "#7c3aed", to: "#db2777" },
      demo: false,
      initialStock: 5,
    });
    expect(created.slug).toBe("pagne-wax-6-yards");
    expect(created.stock).toBe(5);
    expect(await store.adjustStock(created.id, 10, "restock")).toBe(15);
    await expect(store.adjustStock(created.id, -100, "correction")).rejects.toThrow();
    await store.saveProduct({ ...created, active: false });
    await expect(
      store.placeOrder({ customer, lines: [{ productId: created.id, quantity: 1 }], paymentMethod: "cash" }),
    ).rejects.toMatchObject({ code: "PRODUCT_UNAVAILABLE" });
  });

  it("refuse le paiement à la livraison quand il est désactivé", async () => {
    const { settings } = await store.loadSnapshot();
    await store.saveSettings({ ...settings, cashOnDelivery: false });
    await expect(
      store.placeOrder({ customer, lines: [{ productId: "acc-001", quantity: 1 }], paymentMethod: "cash" }),
    ).rejects.toMatchObject({ code: "CASH_DISABLED" });
  });

  it("refuse une commune non desservie", async () => {
    const { zones } = await store.loadSnapshot();
    await store.saveZone({ ...zones[3], active: false });
    await expect(
      store.placeOrder({
        customer: { ...customer, commune: "Maluku" },
        lines: [{ productId: "acc-001", quantity: 1 }],
        paymentMethod: "cash",
      }),
    ).rejects.toMatchObject({ code: "UNKNOWN_COMMUNE" });
  });
});

describe("achats fournisseur en démonstration locale", () => {
  it("crée un achat, le fait arriver et ajoute le stock une seule fois", async () => {
    const snapshot = await store.loadSnapshot();
    const product = snapshot.products[0];
    const before = product.stock;
    const purchase = await store.savePurchase({
      supplier: "Fournisseur Guangzhou",
      orderedOn: "2026-12-11",
      shippingUsd: 20,
      customsUsd: 10,
      otherUsd: 0,
      notes: "",
      lines: [
        { productId: product.id, label: product.name, quantity: 24, unitCostUsd: 3 },
        { productId: null, label: "Nouvel article à tester", quantity: 5, unitCostUsd: 2 },
      ],
    });
    expect(purchase.status).toBe("draft");
    expect(await store.listPurchases()).toHaveLength(1);

    await store.setPurchaseStatus(purchase.reference, "shipped");
    await expect(store.setPurchaseStatus(purchase.reference, "ordered")).rejects.toThrow(/étape précédente/);
    const received = await store.setPurchaseStatus(purchase.reference, "received");
    expect(received.receivedAt).not.toBeNull();
    expect(await stock(product.id)).toBe(before + 24);

    await expect(store.setPurchaseStatus(purchase.reference, "received")).rejects.toThrow(/ne peut plus/);
    await expect(store.savePurchase({ ...purchase })).rejects.toThrow(/ne peut plus/);
    expect(await stock(product.id)).toBe(before + 24);
  });

  it("refuse un achat sans fournisseur ni article", async () => {
    await expect(
      store.savePurchase({ supplier: "", orderedOn: "2026-12-11", shippingUsd: 0, customsUsd: 0, otherUsd: 0, notes: "", lines: [] }),
    ).rejects.toThrow(/fournisseur/);
  });
});

describe("suivi du colis en démonstration locale", () => {
  it("confie au livreur, suit sa position puis efface tout à la remise", async () => {
    const order = await store.placeOrder({
      customer,
      lines: [{ productId: "acc-001", quantity: 1 }],
      paymentMethod: "cash",
    });
    const started = await store.startDelivery(order.reference, "Patrick");
    expect(started.token).toMatch(/^[a-f0-9]{64}$/);
    expect((await store.listOrders()).find((o) => o.reference === order.reference)?.status).toBe("shipped");

    expect(await store.trackDelivery(order.reference, "0999999999")).toBeNull();
    expect((await store.trackDelivery(order.reference, "0820000002"))?.position).toBeNull();

    expect((await store.courierView(started.token))?.reference).toBe(order.reference);
    await store.courierPing(started.token, { lat: -4.33, lng: 15.31, accuracy: 25 });
    const seen = await store.trackDelivery(order.reference, "0820000002");
    expect(seen?.position).toMatchObject({ lat: -4.33, lng: 15.31 });

    const done = await store.courierFinish(started.token);
    expect(done.status).toBe("done");
    expect(done.position).toBeNull();
    expect((await store.listOrders()).find((o) => o.reference === order.reference)?.status).toBe("delivered");
    await expect(store.courierPing(started.token, { lat: -4.3, lng: 15.3, accuracy: 10 })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("refuse de livrer une commande mobile money pas encore payée", async () => {
    const order = await store.placeOrder({
      customer,
      lines: [{ productId: "acc-001", quantity: 1 }],
      paymentMethod: "mpesa",
    });
    await expect(store.startDelivery(order.reference, "Patrick")).rejects.toThrow(/pas encore payée/);
  });
});
