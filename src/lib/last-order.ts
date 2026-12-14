/**
 * Commandes passées sur cet appareil (sans compte client) : pour pré-remplir le suivi et lister les commandes
 * dans « Mon espace ». Seules la référence, le téléphone et la date sont gardés, dans ce navigateur uniquement.
 */
export const LAST_ORDER_KEY = "ie.last-order.v1";
export const MY_ORDERS_KEY = "ie.my-orders.v1";
export const MY_ORDERS_MAX = 20;

export type LastOrder = { reference: string; phone: string };
export type MyOrder = LastOrder & { placedAt: string };

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readMyOrders(): MyOrder[] {
  try {
    const raw = storage()?.getItem(MY_ORDERS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return list
      .filter(
        (item): item is MyOrder =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as MyOrder).reference === "string" &&
          typeof (item as MyOrder).phone === "string" &&
          typeof (item as MyOrder).placedAt === "string",
      )
      .slice(0, MY_ORDERS_MAX);
  } catch {
    return [];
  }
}

export function rememberLastOrder(reference: string, phone: string, placedAt = new Date()): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(LAST_ORDER_KEY, JSON.stringify({ reference, phone }));
    const others = readMyOrders().filter((item) => item.reference !== reference);
    const next = [{ reference, phone, placedAt: placedAt.toISOString() }, ...others].slice(0, MY_ORDERS_MAX);
    store.setItem(MY_ORDERS_KEY, JSON.stringify(next));
  } catch {
    // Stockage indisponible : le client saisira la référence lui-même.
  }
}

export function readLastOrder(): LastOrder | null {
  try {
    const raw = storage()?.getItem(LAST_ORDER_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<LastOrder>;
    return typeof value.reference === "string" && typeof value.phone === "string"
      ? { reference: value.reference, phone: value.phone }
      : null;
  } catch {
    return null;
  }
}

/** Téléphone mémorisé pour une référence donnée (lien « Suivre » de Mon espace). */
export function phoneForOrder(reference: string): string | null {
  const wanted = reference.trim().toUpperCase();
  return readMyOrders().find((item) => item.reference.toUpperCase() === wanted)?.phone ?? null;
}

/** Efface de cet appareil la liste des commandes (les commandes restent enregistrées par la boutique). */
export function forgetMyOrders(): void {
  const store = storage();
  try {
    store?.removeItem(MY_ORDERS_KEY);
    store?.removeItem(LAST_ORDER_KEY);
  } catch {
    // Rien à faire.
  }
}

/** Demande à la bulle d'aide d'ouvrir la discussion avec la boutique. */
export const OPEN_SHOP_CHAT_EVENT = "ie:ouvrir-discussion";
