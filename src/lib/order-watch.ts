import { orderStatusLabel, type Order, type OrderStatus } from "./order";

/**
 * Suivi « en direct » d'une commande côté client, sans compte et sans service payant :
 * tant que la page est ouverte et visible, elle relit l'état de la commande à intervalle régulier
 * et prévient le client dans la page quand la commande change d'étape.
 */
export const WATCH_INTERVAL_MS = 60_000;

const FINAL: OrderStatus[] = ["delivered", "cancelled"];

/** On arrête de relire une commande livrée ou annulée : elle ne bougera plus. */
export function isFinal(status: OrderStatus): boolean {
  return FINAL.includes(status);
}

/** Phrase à montrer au client quand sa commande change d'étape, ou null si rien n'a changé. */
export function statusChangeMessage(previous: Pick<Order, "status" | "reference"> | null, next: Pick<Order, "status" | "reference"> | null): string | null {
  if (!previous || !next || previous.reference !== next.reference) return null;
  if (previous.status === next.status) return null;
  const label = orderStatusLabel(next.status);
  if (next.status === "shipped") return `Commande ${next.reference} : votre colis est en route. Vous pouvez suivre le livreur sur la carte.`;
  if (next.status === "delivered") return `Commande ${next.reference} : livraison effectuée.`;
  return `Commande ${next.reference} : nouvelle étape, « ${label} ».`;
}

/** Titre de l'onglet avec un repère quand une nouvelle étape n'a pas encore été vue. */
export function titleWithBadge(title: string, unseen: boolean): string {
  const clean = title.replace(/^\(\d+\)\s*/, "");
  return unseen ? `(1) ${clean}` : clean;
}
