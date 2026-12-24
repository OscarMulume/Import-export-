// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MY_ORDERS_KEY, OPEN_SHOP_CHAT_EVENT, readMyOrders, rememberLastOrder } from "@/lib/last-order";
import { createLocalBackend } from "@/lib/store/local-backend";
import { StoreProvider } from "@/lib/store-context";
import { CustomerSpace } from "./customer-space";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Mon espace (sans compte)", () => {
  it("garde les 20 dernières commandes de l'appareil, la plus récente d'abord, sans doublon", () => {
    for (let i = 0; i < 22; i += 1) rememberLastOrder(`IE-${i}`, "0820000002", new Date(2026, 11, 1 + i));
    rememberLastOrder("IE-21", "0820000002");
    const list = readMyOrders();
    expect(list).toHaveLength(20);
    expect(list[0].reference).toBe("IE-21");
    expect(list.filter((item) => item.reference === "IE-21")).toHaveLength(1);
  });

  it("montre l'état à jour des commandes passées ici et ouvre la discussion", async () => {
    const store = createLocalBackend(window.localStorage);
    const order = await store.placeOrder({
      customer: { name: "Client Démo", phone: "+243 820 000 002", commune: "Limete", address: "Avenue 5, Limete" },
      lines: [{ productId: "acc-001", quantity: 1 }],
      paymentMethod: "cash",
    });
    rememberLastOrder(order.reference, order.customer.phone);

    render(
      <StoreProvider>
        <CustomerSpace />
      </StoreProvider>,
    );

    expect(await screen.findByText(order.reference)).toBeTruthy();
    expect(await screen.findByText("Suivre la commande")).toBeTruthy();
    expect(await screen.findByAltText(`Code QR de la commande ${order.reference}`)).toBeTruthy();

    const opened = vi.fn();
    window.addEventListener(OPEN_SHOP_CHAT_EVENT, opened);
    fireEvent.click(screen.getByRole("button", { name: "Écrire à la boutique" }));
    expect(opened).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_SHOP_CHAT_EVENT, opened);

    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: /Effacer cette liste/ }));
    expect(window.localStorage.getItem(MY_ORDERS_KEY)).toBeNull();
    expect(screen.queryByText(order.reference)).toBeNull();
  });

  it("prévient dans la page quand une commande en cours change d'étape", async () => {
    const store = createLocalBackend(window.localStorage);
    const order = await store.placeOrder({
      customer: { name: "Client Démo", phone: "+243 820 000 002", commune: "Limete", address: "Avenue 5, Limete" },
      lines: [{ productId: "acc-001", quantity: 1 }],
      paymentMethod: "cash",
    });
    rememberLastOrder(order.reference, order.customer.phone);

    render(
      <StoreProvider>
        <CustomerSpace />
      </StoreProvider>,
    );
    expect(await screen.findByText(order.reference)).toBeTruthy();
    expect(await screen.findByText(/se mettent à jour toutes seules/)).toBeTruthy();

    await store.setOrderStatus(order.reference, "preparing");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(await screen.findByText(`Commande ${order.reference} : nouvelle étape, « En préparation ».`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Vu" }));
    expect(screen.queryByText(/nouvelle étape/)).toBeNull();
  });
});
