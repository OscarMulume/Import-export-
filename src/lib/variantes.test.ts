import { beforeEach, describe, expect, it } from "vitest";
import { activeVariants, demoProducts, hasVariants, sellableStock, type Product } from "./catalogue";
import { addLine, lineKey, parseCart, removeLine, resolveCart, setLineQuantity, stockIssues } from "./cart";
import { createLocalBackend, type KeyValueStorage } from "./store/local-backend";
import type { StoreBackend } from "./store/types";

const tshirt: Product = {
  ...demoProducts[0],
  stock: 5,
  variants: [
    { id: "m", label: "M · Noir", size: "M", color: "Noir", stock: 3, active: true, sort: 1 },
    { id: "l", label: "L · Blanc", stock: 2, active: true, sort: 0 },
    { id: "xl", label: "XL", stock: 9, active: false, sort: 2 },
  ],
};

describe("variantes dans le catalogue", () => {
  it("ne propose que les variantes actives, dans l'ordre de la boutique", () => {
    expect(activeVariants(tshirt).map((v) => v.id)).toEqual(["l", "m"]);
    expect(hasVariants(tshirt)).toBe(true);
    expect(sellableStock(tshirt)).toBe(5);
    expect(hasVariants(demoProducts[1])).toBe(false);
  });
});

describe("panier avec tailles et couleurs", () => {
  it("garde une ligne par variante du même produit", () => {
    let lines = addLine([], tshirt.id, 1, "m");
    lines = addLine(lines, tshirt.id, 2, "l");
    lines = addLine(lines, tshirt.id, 1, "m");
    expect(lines).toEqual([
      { productId: tshirt.id, quantity: 2, variantId: "m" },
      { productId: tshirt.id, quantity: 2, variantId: "l" },
    ]);
    lines = setLineQuantity(lines, lineKey(tshirt.id, "l"), 1);
    expect(lines[1].quantity).toBe(1);
    expect(removeLine(lines, lineKey(tshirt.id, "m"))).toEqual([{ productId: tshirt.id, quantity: 1, variantId: "l" }]);
  });

  it("vérifie le stock de la variante, pas celui du produit", () => {
    const resolved = resolveCart([{ productId: tshirt.id, quantity: 3, variantId: "l" }], [tshirt]);
    expect(resolved[0].available).toBe(2);
    expect(resolved[0].variant?.label).toBe("L · Blanc");
    expect(stockIssues(resolved)).toEqual([
      { key: lineKey(tshirt.id, "l"), productId: tshirt.id, name: `${tshirt.name} — L · Blanc`, available: 2 },
    ]);
  });

  it("écarte une ligne sans variante, ou avec une variante cachée, d'un produit à variantes", () => {
    expect(resolveCart([{ productId: tshirt.id, quantity: 1 }], [tshirt])).toEqual([]);
    expect(resolveCart([{ productId: tshirt.id, quantity: 1, variantId: "xl" }], [tshirt])).toEqual([]);
  });

  it("relit le panier gardé avec ses variantes, sans doublon", () => {
    expect(
      parseCart([
        { productId: "p", quantity: 1, variantId: "m" },
        { productId: "p", quantity: 4, variantId: "m" },
        { productId: "p", quantity: 2, variantId: "l" },
        { productId: "p", quantity: 1, variantId: 42 },
        { productId: "q", quantity: 1 },
      ]),
    ).toEqual([
      { productId: "p", quantity: 1, variantId: "m" },
      { productId: "p", quantity: 2, variantId: "l" },
      { productId: "q", quantity: 1 },
    ]);
  });
});

function memoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) };
}

const customer = { name: "Client Démo", phone: "+243 820 000 002", commune: "Limete", address: "Avenue des Poids lourds 5, Limete" };

describe("variantes en démonstration locale", () => {
  let store: StoreBackend;
  beforeEach(() => {
    store = createLocalBackend(memoryStorage(), { now: () => new Date(2026, 11, 25), random: () => 0.42 });
  });

  async function product(id: string) {
    return (await store.loadSnapshot()).products.find((p) => p.id === id)!;
  }

  it("le stock du produit suit ses variantes ; commande et annulation passent par la variante", async () => {
    const id = demoProducts[0].id;
    const m = await store.saveVariant(id, { label: "M", sort: 0, active: true });
    const l = await store.saveVariant(id, { label: "L", sort: 1, active: true });
    expect(m.id).not.toBe(l.id);
    expect((await product(id)).stock).toBe(0);
    await store.adjustVariantStock(m.id, 3, "restock");
    await store.adjustVariantStock(l.id, 2, "restock");
    expect((await product(id)).stock).toBe(5);

    await expect(store.placeOrder({ customer, lines: [{ productId: id, quantity: 1 }], paymentMethod: "cash" })).rejects.toMatchObject({
      code: "VARIANT_REQUIRED",
    });
    await expect(
      store.placeOrder({ customer, lines: [{ productId: id, quantity: 3, variantId: l.id }], paymentMethod: "cash" }),
    ).rejects.toMatchObject({ code: "OUT_OF_STOCK" });

    const order = await store.placeOrder({
      customer,
      lines: [
        { productId: id, quantity: 2, variantId: m.id },
        { productId: id, quantity: 1, variantId: l.id },
      ],
      paymentMethod: "cash",
    });
    expect(order.items.map((i) => i.name)).toEqual([`${demoProducts[0].name} — M`, `${demoProducts[0].name} — L`]);
    expect((await product(id)).stock).toBe(2);

    await store.setOrderStatus(order.reference, "cancelled");
    const after = await product(id);
    expect(after.stock).toBe(5);
    expect(after.variants?.map((v) => v.stock)).toEqual([3, 2]);
  });

  it("refuse de régler le stock du produit entier quand il a des variantes", async () => {
    const id = demoProducts[0].id;
    await store.saveVariant(id, { label: "M", sort: 0, active: true });
    await expect(store.adjustStock(id, 5, "restock")).rejects.toThrow(/tailles ou des couleurs/);
    await expect(store.saveVariant(id, { label: "m", sort: 1, active: true })).rejects.toThrow(/déjà une variante/);
  });
});
