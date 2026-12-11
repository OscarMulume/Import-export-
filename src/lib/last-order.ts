/** Dernière commande passée sur cet appareil, pour pré-remplir le suivi. */
export const LAST_ORDER_KEY = "ie.last-order.v1";

export type LastOrder = { reference: string; phone: string };

export function rememberLastOrder(reference: string, phone: string): void {
  try {
    window.localStorage.setItem(LAST_ORDER_KEY, JSON.stringify({ reference, phone }));
  } catch {
    // Stockage indisponible : le client saisira la référence lui-même.
  }
}

export function readLastOrder(): LastOrder | null {
  try {
    const raw = window.localStorage.getItem(LAST_ORDER_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<LastOrder>;
    return typeof value.reference === "string" && typeof value.phone === "string"
      ? { reference: value.reference, phone: value.phone }
      : null;
  } catch {
    return null;
  }
}
