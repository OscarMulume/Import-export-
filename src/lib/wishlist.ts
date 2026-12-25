/**
 * Liste d'envies : gardée dans ce navigateur seulement (aucun compte, rien n'est envoyé).
 * 50 produits au plus, les plus récents d'abord.
 */
export const WISHLIST_KEY = "ie.envies.v1";
export const MAX_WISHLIST = 50;
export const WISHLIST_EVENT = "ie:envies";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

export function readWishlist(storage: Storage | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(WISHLIST_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string").slice(0, MAX_WISHLIST) : [];
  } catch {
    return [];
  }
}

export function toggleWishlist(list: string[], productId: string): string[] {
  return list.includes(productId) ? list.filter((id) => id !== productId) : [productId, ...list].slice(0, MAX_WISHLIST);
}

export function writeWishlist(storage: Storage | undefined, list: string[]): void {
  try {
    storage?.setItem(WISHLIST_KEY, JSON.stringify(list.slice(0, MAX_WISHLIST)));
  } catch {
    // Stockage plein ou refusé : la liste dure le temps de la page.
  }
}
