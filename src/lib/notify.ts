import { customerWhatsappLink } from "./chat";
import type { Order, OrderStatus } from "./order";

/**
 * Messages au client sur SA commande, envoyés par l'équipe en un geste (WhatsApp ou SMS), gratuitement.
 * Rien ne part tout seul : le bouton ouvre WhatsApp ou l'application SMS avec le texte prêt, au seul numéro
 * donné par le client à la commande. Un envoi automatique demanderait un fournisseur payant (WhatsApp Business
 * Platform de Meta, ou un service SMS).
 */

/** Adresse publique de la boutique, vue depuis le navigateur (origine + sous-dossier GitHub Pages). */
export function siteBase(origin: string, basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? ""): string {
  return `${origin.replace(/\/+$/, "")}${basePath.replace(/\/+$/, "")}`;
}

export function trackingLink(base: string, reference: string): string {
  return `${base}/suivi/?ref=${encodeURIComponent(reference)}`;
}

const FIRST_NAME = /^\s*(\S+)/;

function firstName(name: string): string {
  return FIRST_NAME.exec(name)?.[1] ?? name.trim();
}

/** Texte prêt pour l'étape où en est la commande, ou null si rien d'utile à dire au client. */
export function customerMessage(order: Order, shopName: string, base: string): string | null {
  const hello = `Bonjour ${firstName(order.customer.name)}, ici ${shopName}.`;
  const ref = `Commande ${order.reference}`;
  const follow = `Suivi : ${trackingLink(base, order.reference)}`;
  const byStatus: Partial<Record<OrderStatus, string>> = {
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

export function whatsappMessageLink(phone: string, text: string): string | null {
  const base = customerWhatsappLink(phone);
  return base ? `${base}?text=${encodeURIComponent(text)}` : null;
}

/** Lien SMS (application du téléphone). Le « ? » convient à Android ; iOS accepte aussi « & ». */
export function smsLink(phone: string, text: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.replace(/\D/g, "").length < 8) return null;
  return `sms:${digits}?body=${encodeURIComponent(text)}`;
}

/** Message au livreur avec son lien (envoyé par l'équipe, au contact qu'elle choisit dans WhatsApp). */
export function courierMessage(reference: string, link: string): string {
  return `Livraison ${reference} : ouvrez ce lien pour voir l'adresse et partager votre position avec le client pendant la livraison. ${link}`;
}
