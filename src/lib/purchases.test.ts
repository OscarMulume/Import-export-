import { describe, expect, it } from "vitest";
import { demoProducts } from "./catalogue";
import type { Order } from "./order";
import {
  dashboardSummary,
  kinshasaDay,
  generatePurchaseReference,
  isIsoDate,
  landedCosts,
  latestLandedUnitCosts,
  marginFor,
  nextPurchaseStatuses,
  priceForMargin,
  purchaseTotals,
  emptyShipping,
  emptySupplier,
  supplierStats,
  validatePurchase,
  validateSupplier,
  type Purchase,
  type PurchaseDraft,
} from "./purchases";

const base: Purchase = {
  reference: "ACH-20261211-AAAA",
  supplier: "Fournisseur Guangzhou",
  orderedOn: "2026-12-11",
  status: "ordered",
  shippingUsd: 30,
  customsUsd: 20,
  otherUsd: 0,
  notes: "",
  lines: [
    { productId: "p1", label: "Écouteurs", quantity: 10, unitCostUsd: 5 },
    { productId: "p2", label: "Chargeurs", quantity: 50, unitCostUsd: 1 },
  ],
  createdAt: "2026-12-11T10:00:00Z",
  receivedAt: null,
};

describe("achats fournisseur", () => {
  it("calcule le total investi et le nombre d'articles", () => {
    expect(purchaseTotals(base)).toEqual({ goodsUsd: 100, extrasUsd: 50, totalUsd: 150, units: 60 });
  });

  it("répartit les frais selon la valeur de chaque ligne, sans perdre un centime", () => {
    const lines = landedCosts(base);
    expect(lines[0].extrasUsd).toBe(25);
    expect(lines[1].extrasUsd).toBe(25);
    expect(lines[0].landedUnitUsd).toBe(7.5);
    expect(lines[1].landedUnitUsd).toBe(1.5);
    const awkward = landedCosts({ ...base, shippingUsd: 10, customsUsd: 0, lines: [
      { productId: "a", label: "A", quantity: 1, unitCostUsd: 1 },
      { productId: "b", label: "B", quantity: 1, unitCostUsd: 1 },
      { productId: "c", label: "C", quantity: 1, unitCostUsd: 1 },
    ] });
    expect(awkward.reduce((s, l) => s + Math.round(l.extrasUsd * 100), 0)).toBe(1000);
  });

  it("répartit par quantité quand les articles sont gratuits (échantillons)", () => {
    const lines = landedCosts({ ...base, lines: [
      { productId: null, label: "Échantillon A", quantity: 1, unitCostUsd: 0 },
      { productId: null, label: "Échantillon B", quantity: 4, unitCostUsd: 0 },
    ] });
    expect(lines.map((l) => l.extrasUsd)).toEqual([10, 40]);
  });

  it("calcule la marge et le prix minimum pour une marge voulue", () => {
    expect(marginFor(18, 7.5)).toEqual({ usd: 10.5, percent: 58.3 });
    expect(marginFor(0, 2).percent).toBeNull();
    expect(priceForMargin(7.5, 50)).toBe(15);
    expect(priceForMargin(7.5, 100)).toBeNull();
  });

  it("ne revient jamais en arrière et fige un achat arrivé ou annulé", () => {
    expect(nextPurchaseStatuses("draft")).toEqual(["ordered", "paid", "shipped", "customs", "received", "cancelled"]);
    expect(nextPurchaseStatuses("shipped")).toEqual(["customs", "received", "cancelled"]);
    expect(nextPurchaseStatuses("customs")).toEqual(["received", "cancelled"]);
    expect(nextPurchaseStatuses("received")).toEqual([]);
    expect(nextPurchaseStatuses("cancelled")).toEqual([]);
  });

  it("refuse un achat incomplet", () => {
    const draft: PurchaseDraft = { ...base, supplier: " ", orderedOn: "2026-13-40", lines: [
      { productId: null, label: "", quantity: 0, unitCostUsd: -1 },
    ], shippingUsd: -5 };
    const errors = validatePurchase(draft);
    expect(errors.length).toBeGreaterThanOrEqual(5);
    expect(validatePurchase(base)).toEqual([]);
    expect(isIsoDate("2026-02-30")).toBe(false);
  });

  it("garde le coût de revient du dernier achat arrivé", () => {
    const older: Purchase = { ...base, status: "received", receivedAt: "2026-11-01T00:00:00Z" };
    const newer: Purchase = { ...base, reference: "ACH-2", status: "received", receivedAt: "2026-12-01T00:00:00Z",
      shippingUsd: 0, customsUsd: 0 };
    const pending: Purchase = { ...base, reference: "ACH-3", lines: [{ productId: "p1", label: "x", quantity: 1, unitCostUsd: 99 }] };
    const costs = latestLandedUnitCosts([newer, pending, older]);
    expect(costs.get("p1")).toBe(5);
    expect(costs.get("p2")).toBe(1);
  });

  it("produit une référence ACH-AAAAMMJJ-XXXX", () => {
    expect(generatePurchaseReference(new Date(2026, 11, 11), () => 0)).toBe("ACH-20261211-0000");
  });
});

describe("résumé de l'administration", () => {
  const order = (status: Order["status"], demo = false): Order =>
    ({ status, demo, totals: { usd: 10, cdf: 28000 } }) as Order;

  it("compte les commandes à traiter, les ventes réelles et le stock bas", () => {
    const products = demoProducts.map((p, i) => ({ ...p, stock: i === 0 ? 0 : i === 1 ? 2 : 10 }));
    const summary = dashboardSummary(
      [order("pending_payment"), order("awaiting_confirmation"), order("paid"), order("delivered"),
        order("delivered", true), order("cancelled"), order("shipped")],
      products,
      [base, { ...base, status: "received" }],
    );
    expect(summary.toConfirm).toBe(2);
    expect(summary.toPrepare).toBe(1);
    expect(summary.inDelivery).toBe(1);
    expect(summary.salesCount).toBe(3);
    expect(summary.salesUsd).toBe(30);
    expect(summary.outOfStock).toHaveLength(1);
    expect(summary.lowStock).toHaveLength(1);
    expect(summary.inTransitUsd).toBe(150);
    expect(summary.openPurchases).toBe(1);
  });
});

describe("fournisseurs, transport et douane", () => {
  it("valide une fiche fournisseur", () => {
    expect(validateSupplier({ ...emptySupplier(), name: "Atelier Guangzhou" })).toEqual([]);
    const errors = validateSupplier({
      ...emptySupplier(),
      name: "x",
      country: "",
      email: "pas-une-adresse",
      website: "atelier.example",
    });
    expect(errors).toHaveLength(4);
  });

  it("compte les achats d’un fournisseur sans les achats annulés", () => {
    const purchases: Purchase[] = [
      { ...base, reference: "A", supplierId: "f1", status: "received", orderedOn: "2026-10-01" },
      { ...base, reference: "B", supplierId: "f1", status: "customs", orderedOn: "2026-11-20" },
      { ...base, reference: "C", supplierId: "f1", status: "cancelled", orderedOn: "2026-12-01" },
      { ...base, reference: "D", supplierId: "f2", status: "ordered", orderedOn: "2026-12-02" },
    ];
    const stats = supplierStats({ id: "f1" }, purchases);
    expect(stats.purchases).toBe(2);
    expect(stats.openPurchases).toBe(1);
    expect(stats.lastOrderedOn).toBe("2026-11-20");
    expect(stats.totalUsd).toBe(2 * purchaseTotals(base).totalUsd);
  });

  it("refuse une arrivée prévue avant le départ", () => {
    const draft: PurchaseDraft = {
      ...base,
      shipping: { ...emptyShipping(), mode: "sea", shippedOn: "2026-12-10", expectedOn: "2026-12-01" },
    };
    expect(validatePurchase(draft).length).toBeGreaterThan(0);
    expect(
      validatePurchase({ ...draft, shipping: { ...draft.shipping!, expectedOn: "2027-01-20" } }),
    ).toEqual([]);
  });

  it("annonce les marchandises attendues sous 14 jours, douane comprise", () => {
    const purchases: Purchase[] = [
      { ...base, reference: "A", status: "customs", shipping: { ...emptyShipping(), expectedOn: "2026-12-15" } },
      { ...base, reference: "B", status: "shipped", shipping: { ...emptyShipping(), expectedOn: "2026-12-12" } },
      { ...base, reference: "C", status: "shipped", shipping: { ...emptyShipping(), expectedOn: "2027-02-01" } },
      { ...base, reference: "D", status: "received", shipping: { ...emptyShipping(), expectedOn: "2026-12-12" } },
    ];
    const summary = dashboardSummary([], [], purchases, "2026-12-11");
    expect(summary.arrivingSoon.map((p) => p.reference)).toEqual(["B", "A"]);
    expect(summary.openPurchases).toBe(3);
  });

  it("compte les commandes du jour à l'heure de Kinshasa, pas à l'heure UTC", () => {
    const at = (createdAt: string, status: Order["status"] = "pending_payment"): Order =>
      ({ status, demo: false, createdAt, totals: { usd: 1, cdf: 2800 } }) as Order;
    // 23 h 30 UTC le 13/12 = 0 h 30 le 14/12 à Kinshasa : c'est une commande du 14.
    const orders = [at("2026-12-13T23:30:00Z"), at("2026-12-13T22:59:00Z"), at("2026-12-14T10:00:00Z", "cancelled")];
    expect(dashboardSummary(orders, [], [], "2026-12-14").todayOrders).toBe(1);
    expect(kinshasaDay(new Date("2026-12-13T23:30:00Z"))).toBe("2026-12-14");
  });
});
