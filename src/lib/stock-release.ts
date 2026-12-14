import type { Order } from "./order";

/**
 * Libération du stock des commandes non payées (audit du 14/12, défaut I1).
 *
 * Une commande réserve son stock dès qu'elle est passée. Si elle reste « en attente de paiement » trop
 * longtemps, elle est annulée et son stock revient en rayon. Ne sont jamais touchées :
 *   - les commandes payées à la livraison (le client paie en recevant le colis) ;
 *   - les commandes dont le client a déclaré le paiement (« à confirmer ») : l'équipe vérifie d'abord.
 * Le délai se règle dans l'administration (24 h par défaut, de 1 h à 7 jours).
 */
export const RELEASE_DEFAULT_HOURS = 24;
export const RELEASE_MIN_HOURS = 1;
export const RELEASE_MAX_HOURS = 168;

export function isValidReleaseHours(hours: number): boolean {
  return Number.isInteger(hours) && hours >= RELEASE_MIN_HOURS && hours <= RELEASE_MAX_HOURS;
}

export function isExpiredUnpaid(order: Order, hours: number, now: Date = new Date()): boolean {
  if (order.status !== "pending_payment" || order.paymentMethod === "cash") return false;
  const created = Date.parse(order.createdAt);
  if (Number.isNaN(created)) return false;
  return now.getTime() - created >= hours * 3_600_000;
}

export function releaseNote(hours: number): string {
  return `Annulée automatiquement : non payée après ${hours} h, stock remis en rayon.`;
}
