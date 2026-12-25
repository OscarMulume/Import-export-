// =============================================================================
// Textes des messages de suivi de commande envoyés au client (SMS ou e-mail).
// -----------------------------------------------------------------------------
// Copie exacte de customerMessage (src/lib/notify.ts), sur une commande réduite à ce
// qui sert au texte. Un test (src/lib/order-messages.test.ts) vérifie que les deux
// donnent le même texte pour chaque étape.
// =============================================================================

export type OrderForMessage = {
  reference: string;
  status: string;
  paymentMethod: string;
  customerName: string;
};

export function trackingLink(base: string, reference: string): string {
  return `${base}/suivi/?ref=${encodeURIComponent(reference)}`;
}

function firstName(name: string): string {
  return /^\s*(\S+)/.exec(name)?.[1] ?? name.trim();
}

export function orderMessage(order: OrderForMessage, shopName: string, base: string): string | null {
  const hello = `Bonjour ${firstName(order.customerName)}, ici ${shopName}.`;
  const ref = `Commande ${order.reference}`;
  const follow = `Suivi : ${trackingLink(base, order.reference)}`;
  const byStatus: Record<string, string> = {
    pending_payment:
      order.paymentMethod === "cash"
        ? `${hello} ${ref} bien reçue : vous paierez à la livraison. Nous vous prévenons au départ du colis. ${follow}`
        : `${hello} ${ref} bien reçue. Elle sera préparée dès réception de votre paiement. ${follow}`,
    awaiting_confirmation: `${hello} ${ref} : nous vérifions votre paiement et revenons vers vous. ${follow}`,
    paid: `${hello} ${ref} : paiement bien reçu, merci. Nous préparons votre colis. ${follow}`,
    preparing: `${hello} ${ref} : votre colis est en préparation. ${follow}`,
    shipped: `${hello} ${ref} : votre colis est en route. Vous pouvez suivre le livreur sur la carte : ${trackingLink(base, order.reference)}`,
    delivered: `${hello} ${ref} : livraison effectuée. Merci pour votre confiance !`,
    cancelled: `${hello} ${ref} a été annulée. Répondez à ce message pour toute question.`,
  };
  return byStatus[order.status] ?? null;
}

const SUBJECTS: Record<string, string> = {
  pending_payment: "Commande bien reçue",
  awaiting_confirmation: "Paiement en cours de vérification",
  paid: "Paiement reçu",
  preparing: "Votre colis est en préparation",
  shipped: "Votre colis est en route",
  delivered: "Commande livrée",
  cancelled: "Commande annulée",
};

/** Objet de l'e-mail : l'étape et la référence. */
export function orderSubject(order: Pick<OrderForMessage, "reference" | "status">, shopName: string): string {
  return `${shopName} : ${SUBJECTS[order.status] ?? "Votre commande"} (${order.reference})`;
}
