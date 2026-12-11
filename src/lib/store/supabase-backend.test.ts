import { describe, expect, it } from "vitest";
import { mapOrderJson, mapProductRow, mapSettingsRow, toStoreError } from "./supabase-backend";

describe("conversion des données Supabase", () => {
  it("convertit un produit (numeric renvoyé en texte inclus)", () => {
    const product = mapProductRow({
      id: "8f1c",
      slug: "sac",
      name: "Sac",
      category: "inconnue",
      description: "",
      price_usd: "16.50",
      price_cdf: 45000,
      stock: 3,
      active: true,
      image_url: null,
      tone_from: "#111111",
      tone_to: "#222222",
      demo: false,
    });
    expect(product.price).toEqual({ usd: 16.5, cdf: 45000 });
    expect(product.category).toBe("autres");
    expect(product.imageUrl).toBeUndefined();
  });

  it("garde les numéros d'environnement quand la base n'en a pas", () => {
    const settings = mapSettingsRow({ demo_mode: false, cash_on_delivery: true, mpesa_number: "" });
    expect(settings.demoMode).toBe(false);
    expect(settings.mobileMoney.mpesa).toBe("");
  });

  it("convertit une commande renvoyée par ie_place_order", () => {
    const order = mapOrderJson({
      reference: "IE-20261211-AB12",
      createdAt: "2026-12-11T10:00:00Z",
      status: "pending_payment",
      paymentMethod: "cash",
      customer: { name: "A", phone: "081", commune: "Gombe", address: "x" },
      zone: { id: "centre", name: "Centre" },
      subtotal: { usd: 17, cdf: 48000 },
      delivery: { usd: 2, cdf: 5600 },
      totals: { usd: 19, cdf: 53600 },
      demo: true,
      items: [{ productId: "p", name: "T-shirt", quantity: 2, unit: { usd: 8.5, cdf: 24000 }, lineTotal: { usd: 17, cdf: 48000 } }],
    });
    expect(order.totals).toEqual({ usd: 19, cdf: 53600 });
    expect(order.items[0].quantity).toBe(2);
  });

  it("traduit les erreurs de la base en messages clairs", () => {
    expect(toStoreError({ message: "OUT_OF_STOCK:Sac à dos" }).code).toBe("OUT_OF_STOCK");
    expect(toStoreError({ message: "OUT_OF_STOCK:Sac à dos" }).message).toContain("Sac à dos");
    expect(toStoreError({ message: "FORBIDDEN" }).code).toBe("FORBIDDEN");
    expect(toStoreError({ message: "TypeError: Failed to fetch" }).code).toBe("NETWORK");
  });
});
