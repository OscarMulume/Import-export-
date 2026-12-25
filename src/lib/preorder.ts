import type { Money } from "./money";
import type { MobileMoneyId, OrderCustomerInput } from "./preorder-types";

export type { MobileMoneyId, OrderCustomerInput };

/**
 * Précommande avec acompte, sur les arrivages en cours. Éteinte tant que le propriétaire ne l'a pas ouverte.
 * La date montrée est celle saisie sur l'achat fournisseur ; sans date, elle est « à confirmer ».
 */
export type PreorderAvailability = { available: number; expectedOn: string | null };

export type PreorderInfo = {
  enabled: boolean;
  depositPercent: number;
  products: Record<string, PreorderAvailability>;
};

export type PreorderStatus = "awaiting_deposit" | "deposit_declared" | "confirmed" | "converted" | "cancelled";

export type Preorder = {
  reference: string;
  createdAt: string;
  status: PreorderStatus;
  productId: string;
  productName: string;
  quantity: number;
  total: Money;
  deposit: Money;
  depositPercent: number;
  paymentMethod: MobileMoneyId;
  expectedOn: string | null;
  orderReference: string | null;
  customer: OrderCustomerInput;
  adminNote?: string;
};

export type PreorderInput = {
  customer: OrderCustomerInput;
  productId: string;
  quantity: number;
  paymentMethod: MobileMoneyId;
};

export const PREORDER_CLOSED: PreorderInfo = { enabled: false, depositPercent: 30, products: {} };

export const PREORDER_STATUS_LABELS: Record<PreorderStatus, string> = {
  awaiting_deposit: "Acompte à envoyer",
  deposit_declared: "Acompte déclaré, à vérifier",
  confirmed: "Acompte reçu",
  converted: "Transformée en commande",
  cancelled: "Annulée",
};

const PREORDER_STATUSES = Object.keys(PREORDER_STATUS_LABELS) as PreorderStatus[];

export function isPreorderStatus(value: unknown): value is PreorderStatus {
  return typeof value === "string" && (PREORDER_STATUSES as string[]).includes(value);
}

const dayFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** « Arrivée prévue vers le 15 janvier 2027 », ou « date d'arrivée à confirmer » sans date saisie. */
export function expectedLabel(expectedOn: string | null): string {
  if (!expectedOn || !/^\d{4}-\d{2}-\d{2}/.test(expectedOn)) return "Date d’arrivée à confirmer";
  return `Arrivée prévue vers le ${dayFormat.format(new Date(`${expectedOn.slice(0, 10)}T00:00:00Z`))}`;
}

/** Acompte arrondi comme la base : centimes en USD, franc entier en FC. */
export function depositFor(total: Money, percent: number): Money {
  return { usd: Math.round(total.usd * percent) / 100, cdf: Math.round((total.cdf * percent) / 100) };
}

export function preorderErrorMessage(message: string): string | null {
  if (message.includes("PREORDER_CLOSED")) return "La précommande n’est pas ouverte pour le moment.";
  if (message.includes("PREORDER_UNAVAILABLE")) return "Ce produit ne peut pas être précommandé.";
  const limit = message.match(/PREORDER_LIMIT:(\d+)/);
  if (limit) return Number(limit[1]) > 0 ? `${limit[1]} au plus peuvent encore être précommandés.` : "L’arrivage est déjà entièrement précommandé.";
  if (message.includes("PREORDER_NOT_CONFIRMED")) return "Confirmez d’abord la réception de l’acompte.";
  if (message.includes("PREORDER_LOCKED")) return "Cette précommande est déjà transformée ou annulée.";
  if (message.includes("NOT_OWNER")) return "Seul le propriétaire peut changer ce réglage.";
  return null;
}
