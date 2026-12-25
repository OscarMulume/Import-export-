import { resolveCart, type CartLine } from "./cart";
import type { Product } from "./catalogue";
import { addPrices, type Money } from "./money";
import type { PaymentMethodId } from "./payment";
import { isKinshasaCommune } from "./store/kinshasa";

export const ORDER_STATUSES = [
  "pending_payment",
  "awaiting_confirmation",
  "paid",
  "preparing",
  "shipped",
  "delivered",
  "cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type OrderCustomer = {
  name: string;
  phone: string;
  commune: string;
  address: string;
  email?: string;
  notes?: string;
};

export type OrderItem = {
  productId: string;
  /** Taille / couleur commandée (le nom de la ligne la reprend : « Produit — Variante »). */
  variantId?: string;
  name: string;
  quantity: number;
  unit: Money;
  lineTotal: Money;
};

export type Order = {
  reference: string;
  createdAt: string;
  customer: OrderCustomer;
  zone: { id: string; name: string };
  items: OrderItem[];
  subtotal: Money;
  /** Réduction d'un code promo, sur les articles seulement (absente sans code). */
  discount?: Money;
  promoCode?: string;
  delivery: Money;
  totals: Money;
  paymentMethod: PaymentMethodId;
  status: OrderStatus;
  demo: boolean;
  adminNote?: string;
};

export type CustomerErrors = Partial<Record<keyof OrderCustomer, string>>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[+]?[\d\s().-]+$/;

export function validateCustomer(input: Partial<OrderCustomer>): CustomerErrors {
  const errors: CustomerErrors = {};

  const name = (input.name ?? "").trim();
  const phone = (input.phone ?? "").trim();
  const commune = (input.commune ?? "").trim();
  const address = (input.address ?? "").trim();
  const email = (input.email ?? "").trim();
  const notes = (input.notes ?? "").trim();

  if (name.length < 2 || name.length > 120) {
    errors.name = "Indiquez votre nom (2 caractères minimum).";
  }

  const digits = phone.replace(/\D/g, "");
  if (!PHONE_PATTERN.test(phone) || digits.length < 8 || digits.length > 15) {
    errors.phone = "Indiquez un numéro de téléphone valide.";
  }

  if (!isKinshasaCommune(commune)) {
    errors.commune = "Choisissez votre commune de livraison à Kinshasa.";
  }

  if (address.length < 5 || address.length > 300) {
    errors.address = "Indiquez une adresse de livraison (avenue, numéro, repère).";
  }

  if (email && !EMAIL_PATTERN.test(email)) {
    errors.email = "Indiquez une adresse e-mail valide.";
  }

  if (notes.length > 500) {
    errors.notes = "La note est limitée à 500 caractères.";
  }

  return errors;
}

/** Les 9 derniers chiffres : « +243 81 000 0000 » et « 0810000000 » se comparent. */
export function phoneKey(phone: string): string {
  return phone.replace(/\D/g, "").slice(-9);
}

export function generateOrderReference(now = new Date(), random = Math.random): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const suffix = Math.floor(random() * 36 ** 4)
    .toString(36)
    .toUpperCase()
    .padStart(4, "0");
  return `IE-${year}${month}${day}-${suffix}`;
}

export function buildOrder({
  customer,
  lines,
  products,
  zone,
  paymentMethod,
  demo,
  now = new Date(),
  random = Math.random,
}: {
  customer: OrderCustomer;
  lines: CartLine[];
  products: Product[];
  zone: { id: string; name: string; fee: Money };
  paymentMethod: PaymentMethodId;
  demo: boolean;
  now?: Date;
  random?: () => number;
}): Order {
  const resolved = resolveCart(lines, products);
  if (resolved.length === 0) {
    throw new Error("Le panier est vide.");
  }

  const items: OrderItem[] = resolved.map(({ product, variant, quantity, lineTotal }) => ({
    productId: product.id,
    ...(variant ? { variantId: variant.id } : {}),
    name: variant ? `${product.name} — ${variant.label}` : product.name,
    quantity,
    unit: product.price,
    lineTotal,
  }));

  const subtotal = addPrices(items.map((item) => item.lineTotal));

  return {
    reference: generateOrderReference(now, random),
    createdAt: now.toISOString(),
    customer: {
      name: customer.name.trim(),
      phone: customer.phone.trim(),
      commune: customer.commune.trim(),
      address: customer.address.trim(),
      email: customer.email?.trim() || undefined,
      notes: customer.notes?.trim() || undefined,
    },
    zone: { id: zone.id, name: zone.name },
    items,
    subtotal,
    delivery: zone.fee,
    totals: addPrices([subtotal, zone.fee]),
    paymentMethod,
    status: "pending_payment",
    demo: demo || resolved.some(({ product }) => product.demo),
  };
}

export function orderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case "pending_payment":
      return "En attente de paiement";
    case "awaiting_confirmation":
      return "Paiement à confirmer";
    case "paid":
      return "Payée";
    case "preparing":
      return "En préparation";
    case "shipped":
      return "En livraison";
    case "delivered":
      return "Livrée";
    case "cancelled":
      return "Annulée";
  }
}

export function orderStatusTone(status: OrderStatus): string {
  switch (status) {
    case "paid":
    case "delivered":
      return "bg-success/15 text-success";
    case "awaiting_confirmation":
    case "preparing":
    case "shipped":
      return "bg-accent-soft text-accent";
    case "cancelled":
      return "bg-danger/10 text-danger";
    default:
      return "bg-warning/10 text-warning";
  }
}

export function isOrderStatus(value: string): value is OrderStatus {
  return (ORDER_STATUSES as readonly string[]).includes(value);
}

/**
 * Étapes proposées à l'administrateur depuis un statut donné.
 * Une commande annulée est figée (son stock a déjà été remis en rayon).
 */
export function nextStatuses(status: OrderStatus): OrderStatus[] {
  switch (status) {
    case "pending_payment":
    case "awaiting_confirmation":
      return ["paid", "preparing", "cancelled"];
    case "paid":
      return ["preparing", "shipped", "cancelled"];
    case "preparing":
      return ["shipped", "cancelled"];
    case "shipped":
      return ["delivered", "cancelled"];
    case "delivered":
      return [];
    case "cancelled":
      return [];
  }
}

export function formatOrderDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("fr-CD", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Kinshasa",
  }).format(date);
}
