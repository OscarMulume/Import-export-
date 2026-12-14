import { describe, expect, it } from "vitest";
import { isExpiredUnpaid, isValidReleaseHours, RELEASE_DEFAULT_HOURS } from "./stock-release";
import { createLocalBackend, type KeyValueStorage } from "./store/local-backend";
import type { Order } from "./order";

function memoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) };
}

const customer = {
  name: "Client Test",
  phone: "+243 810 000 001",
  commune: "Gombe",
  address: "Avenue de test 12, Gombe",
};

describe("libération du stock des commandes non payées", () => {
  it("ne vise que les commandes mobile money encore en attente de paiement", () => {
    const base = { createdAt: "2026-12-13T08:00:00Z", status: "pending_payment", paymentMethod: "mpesa" } as Order;
    const at = new Date("2026-12-14T08:00:00Z");
    expect(isExpiredUnpaid(base, 24, at)).toBe(true);
    expect(isExpiredUnpaid(base, 25, at)).toBe(false);
    expect(isExpiredUnpaid({ ...base, paymentMethod: "cash" }, 24, at)).toBe(false);
    expect(isExpiredUnpaid({ ...base, status: "awaiting_confirmation" }, 24, at)).toBe(false);
    expect(isValidReleaseHours(RELEASE_DEFAULT_HOURS)).toBe(true);
    expect(isValidReleaseHours(0)).toBe(false);
    expect(isValidReleaseHours(169)).toBe(false);
  });

  it("en démonstration, remet le stock en rayon après 24 h, une seule fois", async () => {
    let clock = new Date("2026-12-14T08:00:00Z");
    const backend = createLocalBackend(memoryStorage(), { now: () => clock });
    const snapshot = await backend.loadSnapshot();
    const product = snapshot.products.find((p) => p.stock >= 2)!;
    const before = product.stock;

    const order = await backend.placeOrder({
      customer,
      lines: [{ productId: product.id, quantity: 2 }],
      paymentMethod: "mpesa",
    });
    const stockOf = async () => (await backend.loadSnapshot()).products.find((p) => p.id === product.id)!.stock;
    expect(await stockOf()).toBe(before - 2);

    clock = new Date("2026-12-15T07:59:00Z");
    expect(await stockOf()).toBe(before - 2);

    clock = new Date("2026-12-15T08:01:00Z");
    expect(await stockOf()).toBe(before);
    const [cancelled] = (await backend.listOrders()).filter((o) => o.reference === order.reference);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.adminNote).toMatch(/non payée après 24 h/);
    expect(await stockOf()).toBe(before);
  });
});
