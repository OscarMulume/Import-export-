import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Product, ProductVariant } from "../catalogue";
import type { CodeChannel, SavedAddress, SavedAddressDraft } from "../customer-account";
import { isOrderStatus, type Order, type OrderStatus } from "../order";
import { isPaymentMethodId } from "../payment";
import type { Money } from "../money";
import {
  isPreorderStatus,
  PREORDER_CLOSED,
  preorderErrorMessage,
  type Preorder,
  type PreorderInfo,
  type PreorderInput,
} from "../preorder";
import { normalizeCode, promoErrorMessage, validatePromoDraft, type PromoCode, type PromoDraft } from "../promo-codes";
import { isReviewStatus, type ReviewInput, type ReviewStatus, type ReviewSummary } from "../reviews";
import { validateSlide, type PromoSlide, type PromoSlideDraft } from "../promo";
import { isValidReleaseHours } from "../stock-release";
import {
  isValidPosition,
  type CourierView,
  type DeliveryStatus,
  type DeliveryTracking,
  type StartedDelivery,
} from "../delivery";
import {
  validateChatBody,
  validateChatStart,
  type ChatMessage,
  type ChatStartInput,
  type ChatStatus,
  type ChatThread,
  type CustomerChat,
} from "../chat";
import {
  isPurchaseStatus,
  isSupplierChannel,
  isTransportMode,
  validatePurchase,
  validateSupplier,
  validateSupplierMessage,
  type Purchase,
  type PurchaseDraft,
  type PurchaseStatus,
  type Supplier,
  type SupplierDraft,
  type SupplierMessage,
  type SupplierMessageDraft,
} from "../purchases";
import { isCategorySlug } from "../site";
import { defaultSettings } from "./defaults";
import {
  StoreError,
  type AdminRole,
  type AdminSession,
  type DeliveryZone,
  type PaymentGatewayId,
  type PlaceOrderInput,
  type ProductDraft,
  type StockReason,
  type VariantDraft,
  type AuditEntry,
  type StoreBackend,
  type StoreSettings,
  type StoreSnapshot,
  type TeamMember,
  type NotifyChannelResult,
} from "./types";

export const PRODUCT_IMAGES_BUCKET = "ie-produits";

type Row = Record<string, unknown>;

function num(value: unknown): number {
  const n = typeof value === "string" ? Number(value) : (value as number);
  return Number.isFinite(n) ? n : 0;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function mapSlideRow(row: Row): PromoSlide {
  return {
    id: str(row.id),
    title: str(row.title),
    subtitle: str(row.subtitle),
    imageUrl: str(row.image_url) || null,
    productId: str(row.product_id) || null,
    position: num(row.position),
    active: row.active === true,
  };
}

function isRecord(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mapChatMessageRow(row: Row): ChatMessage {
  return {
    id: String(row.id ?? ""),
    threadId: str(row.thread_id),
    sender: row.sender === "shop" ? "shop" : "customer",
    body: str(row.body),
    createdAt: str(row.created_at),
  };
}

/** Réponse JSON des fonctions de chat (clés en camelCase). */
function mapChatMessage(value: unknown): ChatMessage {
  const row = isRecord(value) ? value : {};
  return {
    id: String(row.id ?? ""),
    threadId: str(row.threadId),
    sender: row.sender === "shop" ? "shop" : "customer",
    body: str(row.body),
    createdAt: str(row.createdAt),
  };
}

function mapChatThreadRow(row: Row): ChatThread {
  return {
    id: str(row.id),
    customerName: str(row.customer_name),
    customerPhone: str(row.customer_phone),
    status: row.status === "closed" ? "closed" : "open",
    shopUnread: num(row.shop_unread),
    customerUnread: num(row.customer_unread),
    lastMessageAt: str(row.last_message_at),
    lastPreview: str(row.last_preview),
    createdAt: str(row.created_at),
  };
}

function mapPreorderInfo(row: Row): PreorderInfo {
  const products: PreorderInfo["products"] = {};
  for (const [id, value] of Object.entries((row.products ?? {}) as Record<string, Row>)) {
    products[id] = { available: Math.floor(num(value.available)), expectedOn: str(value.expectedOn) || null };
  }
  return { enabled: row.enabled === true, depositPercent: Math.floor(num(row.depositPercent)) || 30, products };
}

function mapPreorder(row: Row): Preorder {
  const customer = (row.customer ?? {}) as Row;
  const method = str(row.paymentMethod);
  return {
    reference: str(row.reference),
    createdAt: str(row.createdAt),
    status: isPreorderStatus(row.status) ? row.status : "awaiting_deposit",
    productId: str(row.productId),
    productName: str(row.productName),
    quantity: Math.floor(num(row.quantity)),
    total: money(row.total),
    deposit: money(row.deposit),
    depositPercent: Math.floor(num(row.depositPercent)),
    paymentMethod: (["mpesa", "airtel", "orange", "afrimoney"].includes(method) ? method : "mpesa") as Preorder["paymentMethod"],
    expectedOn: str(row.expectedOn) || null,
    orderReference: str(row.orderReference) || null,
    customer: { name: str(customer.name), phone: str(customer.phone), commune: str(customer.commune), address: str(customer.address) },
    adminNote: str(row.adminNote) || undefined,
  };
}

function mapPromoRow(row: Row): PromoCode {
  return {
    code: str(row.code),
    kind: row.kind === "amount" ? "amount" : "percent",
    percent: row.percent === null || row.percent === undefined ? null : num(row.percent),
    amount: row.amount_usd === null || row.amount_usd === undefined ? null : { usd: num(row.amount_usd), cdf: num(row.amount_cdf) },
    minSubtotalUsd: num(row.min_subtotal_usd),
    startsAt: str(row.starts_at) || null,
    endsAt: str(row.ends_at) || null,
    maxUses: row.max_uses === null || row.max_uses === undefined ? null : num(row.max_uses),
    uses: num(row.uses),
    active: row.active !== false,
    note: str(row.note),
  };
}

/** Appel de la fonction Edge customer-code (envoi des codes par SMS ou e-mail). */
async function callCustomerCode(payload: Record<string, unknown>): Promise<{ response: Response; body: Record<string, unknown> }> {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/$/, "");
  const key = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
  if (!base || !key) throw codeRequestError("LOGIN_UNAVAILABLE");
  let response: Response;
  try {
    response = await fetch(`${base}/functions/v1/customer-code`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new StoreError("NETWORK", "Connexion impossible. Vérifiez internet puis réessayez.");
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { response, body };
}

/** Message clair pour chaque refus de la fonction customer-code. */
export function codeRequestError(error: unknown): StoreError {
  switch (error) {
    case "TOO_MANY_CODES":
      return new StoreError("UNKNOWN", "Trois codes ont déjà été demandés cette heure-ci. Réessayez plus tard.");
    case "INVALID_PHONE":
      return new StoreError("UNKNOWN", "Indiquez un numéro congolais valide, par exemple 081 234 5678.");
    case "INVALID_EMAIL":
      return new StoreError("UNKNOWN", "Indiquez une adresse e-mail valide.");
    case "NO_EMAIL":
      return new StoreError("UNKNOWN", "Aucune adresse e-mail n’est confirmée sur ce numéro. Demandez le code par SMS.");
    case "SESSION_EXPIRED":
      return new StoreError("SESSION_EXPIRED", "Votre session a expiré. Reconnectez-vous avec un nouveau code.");
    case "CHANNEL_UNAVAILABLE":
      return new StoreError("LOGIN_UNAVAILABLE", "Ce moyen d’envoi n’est pas encore ouvert. Essayez l’autre.");
    case "SEND_FAILED":
      return new StoreError("UNKNOWN", "Le code n’a pas pu partir. Réessayez dans un instant.");
    default:
      return new StoreError(
        "LOGIN_UNAVAILABLE",
        "La connexion par code n’est pas encore ouverte. Vous pouvez commander sans compte et suivre votre commande avec sa référence.",
      );
  }
}

export function mapCustomerChat(value: unknown): CustomerChat | null {
  if (!isRecord(value) || !isRecord(value.thread)) return null;
  const t = value.thread;
  return {
    thread: {
      id: str(t.id),
      customerName: str(t.customerName),
      customerPhone: str(t.customerPhone),
      status: t.status === "closed" ? "closed" : "open",
      shopUnread: num(t.shopUnread),
      customerUnread: num(t.customerUnread),
      lastMessageAt: str(t.lastMessageAt),
      lastPreview: str(t.lastPreview),
      createdAt: str(t.createdAt),
    },
    messages: Array.isArray(value.messages) ? value.messages.map(mapChatMessage) : [],
  };
}

function mapMessageRow(row: Row): SupplierMessage {
  return {
    id: str(row.id),
    supplierId: str(row.supplier_id),
    direction: row.direction === "in" ? "in" : "out",
    channel: isSupplierChannel(row.channel) ? row.channel : "other",
    body: str(row.body),
    createdBy: str(row.created_by) || null,
    createdAt: str(row.created_at),
  };
}

export function mapProductRow(row: Row): Product {
  const category = str(row.category);
  return {
    id: str(row.id),
    slug: str(row.slug),
    name: str(row.name),
    category: isCategorySlug(category) ? category : "autres",
    description: str(row.description),
    price: { usd: num(row.price_usd), cdf: num(row.price_cdf) },
    stock: Math.max(0, Math.floor(num(row.stock))),
    active: row.active === true,
    imageUrl: str(row.image_url) || undefined,
    demo: row.demo === true,
    tone: { from: str(row.tone_from) || "#334155", to: str(row.tone_to) || "#0ea5e9" },
  };
}

export function mapVariantRow(row: Row): ProductVariant {
  return {
    id: str(row.id),
    label: str(row.label),
    size: str(row.size) || undefined,
    color: str(row.color) || undefined,
    stock: Math.max(0, Math.floor(num(row.stock))),
    active: row.active === true,
    sort: Math.floor(num(row.sort)),
  };
}

/** Rattache les variantes à leur produit (sans la table, migration pas encore appliquée : aucune variante). */
export function withVariants(products: Product[], rows: Row[]): Product[] {
  if (rows.length === 0) return products;
  const byProduct = new Map<string, ProductVariant[]>();
  for (const row of rows) {
    const list = byProduct.get(str(row.product_id)) ?? [];
    list.push(mapVariantRow(row));
    byProduct.set(str(row.product_id), list);
  }
  return products.map((product) => (byProduct.has(product.id) ? { ...product, variants: byProduct.get(product.id) } : product));
}

export function mapAddressRow(row: Row): SavedAddress {
  return { id: str(row.id), label: str(row.label), commune: str(row.commune), address: str(row.address) };
}

export function mapZoneRow(row: Row): DeliveryZone {
  return {
    id: str(row.id),
    name: str(row.name),
    communes: Array.isArray(row.communes) ? row.communes.filter((c): c is string => typeof c === "string") : [],
    fee: { usd: num(row.fee_usd), cdf: num(row.fee_cdf) },
    eta: str(row.eta),
    active: row.active === true,
    demo: row.demo === true,
  };
}

export function mapSettingsRow(row: Row | null): StoreSettings {
  const defaults = defaultSettings();
  if (!row) return defaults;
  return {
    shopName: str(row.shop_name) || defaults.shopName,
    demoMode: row.demo_mode !== false,
    cashOnDelivery: row.cash_on_delivery !== false,
    contactPhone: str(row.contact_phone),
    whatsappNumber: str(row.whatsapp_number) || defaults.whatsappNumber,
    mobileMoney: {
      mpesa: str(row.mpesa_number) || defaults.mobileMoney.mpesa,
      airtel: str(row.airtel_number) || defaults.mobileMoney.airtel,
      orange: str(row.orange_number) || defaults.mobileMoney.orange,
      afrimoney: str(row.afrimoney_number) || defaults.mobileMoney.afrimoney,
    },
    exchangeRateCdf: num(row.exchange_rate_cdf),
    onlinePayment: row.online_payment === true,
    paymentGateway: isGatewayId(row.payment_gateway) ? row.payment_gateway : "none",
    unpaidReleaseHours:
      typeof row.unpaid_release_hours === "number" && isValidReleaseHours(row.unpaid_release_hours)
        ? row.unpaid_release_hours
        : null,
  };
}

function isGatewayId(value: unknown): value is PaymentGatewayId {
  return value === "none" || value === "pawapay" || value === "flexpay";
}

export function mapSupplierRow(value: unknown): Supplier {
  const r = (value && typeof value === "object" ? value : {}) as Row;
  return {
    id: str(r.id),
    name: str(r.name),
    country: str(r.country) || "Chine",
    city: str(r.city),
    contactName: str(r.contact_name),
    phone: str(r.phone),
    wechat: str(r.wechat),
    email: str(r.email),
    website: str(r.website),
    products: str(r.products),
    paymentTerms: str(r.payment_terms),
    notes: str(r.notes),
    active: r.active !== false,
  };
}

export function mapTeam(value: unknown): TeamMember[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((m): m is Row => Boolean(m) && typeof m === "object")
    .map((m) => ({
      email: str(m.email),
      role: (m.role === "owner" ? "owner" : "admin") as AdminRole,
      confirmed: m.confirmed === true,
    }));
}

function money(value: unknown): { usd: number; cdf: number } {
  const v = (value ?? {}) as Row;
  return { usd: num(v.usd), cdf: num(v.cdf) };
}

/** Commande au format JSON renvoyé par les fonctions SQL (ie_order_json). */
export function mapOrderJson(value: unknown): Order {
  const o = (value ?? {}) as Row;
  const customer = (o.customer ?? {}) as Row;
  const zone = (o.zone ?? {}) as Row;
  const status = str(o.status);
  const method = str(o.paymentMethod);
  return {
    reference: str(o.reference),
    createdAt: str(o.createdAt),
    customer: {
      name: str(customer.name),
      phone: str(customer.phone),
      commune: str(customer.commune),
      address: str(customer.address),
      email: str(customer.email) || undefined,
      notes: str(customer.notes) || undefined,
    },
    zone: { id: str(zone.id), name: str(zone.name) },
    items: (Array.isArray(o.items) ? o.items : []).map((item: Row) => ({
      productId: str(item.productId),
      name: str(item.name),
      quantity: num(item.quantity),
      unit: money(item.unit),
      lineTotal: money(item.lineTotal),
    })),
    subtotal: money(o.subtotal),
    ...(o.promoCode ? { promoCode: str(o.promoCode), discount: money(o.discount) } : {}),
    delivery: money(o.delivery),
    totals: money(o.totals),
    paymentMethod: isPaymentMethodId(method) ? method : "cash",
    status: isOrderStatus(status) ? status : "pending_payment",
    demo: o.demo === true,
    adminNote: str(o.adminNote) || undefined,
  };
}

/** Commande lue directement dans les tables (vue administrateur). */
export function mapOrderRow(row: Row): Order {
  const items = Array.isArray(row.ie_order_items) ? (row.ie_order_items as Row[]) : [];
  const status = str(row.status);
  const method = str(row.payment_method);
  return {
    reference: str(row.reference),
    createdAt: str(row.created_at),
    customer: {
      name: str(row.customer_name),
      phone: str(row.customer_phone),
      commune: str(row.commune),
      address: str(row.address),
      email: str(row.customer_email) || undefined,
      notes: str(row.notes) || undefined,
    },
    zone: { id: str(row.zone_id), name: str(row.zone_name) },
    items: items
      .slice()
      .sort((a, b) => num(a.id) - num(b.id))
      .map((item) => ({
        productId: str(item.product_id),
        name: str(item.name),
        quantity: num(item.quantity),
        unit: { usd: num(item.unit_usd), cdf: num(item.unit_cdf) },
        lineTotal: { usd: num(item.line_usd), cdf: num(item.line_cdf) },
      })),
    subtotal: { usd: num(row.subtotal_usd), cdf: num(row.subtotal_cdf) },
    ...(row.promo_code
      ? { promoCode: str(row.promo_code), discount: { usd: num(row.discount_usd), cdf: num(row.discount_cdf) } }
      : {}),
    delivery: { usd: num(row.delivery_usd), cdf: num(row.delivery_cdf) },
    totals: { usd: num(row.total_usd), cdf: num(row.total_cdf) },
    paymentMethod: isPaymentMethodId(method) ? method : "cash",
    status: isOrderStatus(status) ? status : "pending_payment",
    demo: row.demo === true,
    adminNote: str(row.admin_note) || undefined,
  };
}

export function mapPurchaseJson(value: unknown): Purchase {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const lines = Array.isArray(v.lines) ? v.lines : [];
  const status = str(v.status);
  return {
    reference: str(v.reference),
    supplier: str(v.supplier),
    orderedOn: str(v.orderedOn).slice(0, 10),
    status: isPurchaseStatus(status) ? status : "draft",
    shippingUsd: num(v.shippingUsd),
    customsUsd: num(v.customsUsd),
    otherUsd: num(v.otherUsd),
    notes: str(v.notes),
    createdAt: str(v.createdAt),
    receivedAt: v.receivedAt ? str(v.receivedAt) : null,
    supplierId: v.supplierId ? str(v.supplierId) : null,
    shipping: {
      mode: isTransportMode(v.transportMode) ? v.transportMode : null,
      forwarder: str(v.forwarder),
      trackingNumber: str(v.trackingNumber),
      shippedOn: str(v.shippedOn).slice(0, 10),
      expectedOn: str(v.expectedOn).slice(0, 10),
      customsDeclaration: str(v.customsDeclaration),
      customsAgent: str(v.customsAgent),
    },
    lines: lines.map((raw) => {
      const l = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      return {
        productId: l.productId ? str(l.productId) : null,
        label: str(l.label),
        quantity: num(l.quantity),
        unitCostUsd: num(l.unitCostUsd),
      };
    }),
  };
}

export function mapPurchaseRow(row: Record<string, unknown>): Purchase {
  const items = Array.isArray(row.ie_purchase_items) ? (row.ie_purchase_items as Record<string, unknown>[]) : [];
  return mapPurchaseJson({
    reference: row.reference,
    supplier: row.supplier,
    orderedOn: row.ordered_on,
    status: row.status,
    shippingUsd: row.shipping_usd,
    customsUsd: row.customs_usd,
    otherUsd: row.other_usd,
    notes: row.notes,
    createdAt: row.created_at,
    receivedAt: row.received_at,
    supplierId: row.supplier_id,
    transportMode: row.transport_mode,
    forwarder: row.forwarder,
    trackingNumber: row.tracking_number,
    shippedOn: row.shipped_on,
    expectedOn: row.expected_on,
    customsDeclaration: row.customs_declaration,
    customsAgent: row.customs_agent,
    lines: [...items]
      .sort((a, b) => num(a.id) - num(b.id))
      .map((i) => ({
        productId: i.product_id,
        label: i.label,
        quantity: i.quantity,
        unitCostUsd: i.unit_cost_usd,
      })),
  });
}

/** Traduit les erreurs de la base en messages clairs pour le client. */
export function toStoreError(error: unknown): StoreError {
  if (error instanceof StoreError) return error;
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : "";

  if (/OUT_OF_STOCK:?(.*)/.test(message)) {
    const name = message.split("OUT_OF_STOCK:")[1]?.trim();
    return new StoreError(
      "OUT_OF_STOCK",
      name ? `Stock insuffisant pour « ${name} ». Réduisez la quantité.` : "Stock insuffisant.",
    );
  }
  if (/VARIANT_REQUIRED:?(.*)/.test(message)) {
    const name = message.split("VARIANT_REQUIRED:")[1]?.trim();
    return new StoreError(
      "VARIANT_REQUIRED",
      name ? `Choisissez une taille ou une couleur pour « ${name} ».` : "Choisissez une taille ou une couleur.",
    );
  }
  if (message.includes("SESSION_EXPIRED"))
    return new StoreError("SESSION_EXPIRED", "Votre session a expiré. Reconnectez-vous avec un nouveau code.");
  const preorder = preorderErrorMessage(message);
  if (preorder) return new StoreError("UNKNOWN", preorder);
  if (/PROMO_[A-Z_]+/.test(message)) {
    return new StoreError("UNKNOWN", promoErrorMessage(message.match(/PROMO_[A-Z_]+(:[\d.]+)?/)?.[0] ?? "PROMO_INVALID"));
  }
  if (message.includes("NOT_DELIVERED")) return new StoreError("UNKNOWN", "Vous pourrez donner votre avis une fois la commande livrée.");
  if (message.includes("ALREADY_REVIEWED")) return new StoreError("UNKNOWN", "Vous avez déjà donné votre avis sur ce produit. Merci !");
  if (message.includes("NOT_IN_ORDER")) return new StoreError("UNKNOWN", "Ce produit ne fait pas partie de la commande.");
  if (message.includes("INVALID_RATING")) return new StoreError("UNKNOWN", "Choisissez une note de 1 à 5 étoiles.");
  if (message.includes("REVIEW_TOO_LONG")) return new StoreError("UNKNOWN", "1000 caractères au plus.");
  if (message.includes("CODE_EXPIRED")) return new StoreError("INVALID_CODE", "Ce code a expiré. Demandez-en un nouveau.");
  if (message.includes("CODE_LOCKED")) return new StoreError("INVALID_CODE", "Trop d’essais. Demandez un nouveau code.");
  if (message.includes("INVALID_CODE")) return new StoreError("INVALID_CODE", "Tapez les 6 chiffres du code reçu.");
  if (message.includes("TOO_MANY_ADDRESSES")) return new StoreError("UNKNOWN", "5 adresses au plus. Supprimez-en une d’abord.");
  if (message.includes("INVALID_LABEL")) return new StoreError("UNKNOWN", "Donnez un nom à l’adresse (Maison, Bureau…).");
  if (message.includes("USE_VARIANT_STOCK"))
    return new StoreError("UNKNOWN", "Ce produit a des tailles ou des couleurs : réglez le stock de chacune.");
  if (message.includes("DUPLICATE_VARIANT")) return new StoreError("UNKNOWN", "Ce produit a déjà une variante avec ce libellé.");
  if (message.includes("NEGATIVE_STOCK")) return new StoreError("UNKNOWN", "Le stock ne peut pas devenir négatif.");
  if (message.includes("PRODUCT_UNAVAILABLE"))
    return new StoreError("PRODUCT_UNAVAILABLE", "Un article n’est plus disponible. Mettez à jour votre panier.");
  if (message.includes("UNKNOWN_COMMUNE"))
    return new StoreError("UNKNOWN_COMMUNE", "Cette commune n’est pas encore desservie.");
  if (message.includes("CASH_DISABLED"))
    return new StoreError("CASH_DISABLED", "Le paiement à la livraison est désactivé pour le moment.");
  if (message.includes("TOO_MANY_MESSAGES"))
    return new StoreError("TOO_MANY_MESSAGES", "Trop de messages d’un coup. Patientez quelques minutes puis réessayez.");
  if (message.includes("INVALID_MESSAGE")) return new StoreError("UNKNOWN", "Écrivez votre message (1000 caractères au plus).");
  if (message.includes("INVALID_NAME")) return new StoreError("UNKNOWN", "Indiquez votre nom (2 caractères minimum).");
  if (message.includes("TOO_MANY_ORDERS"))
    return new StoreError("TOO_MANY_ORDERS", "Trop de commandes avec ce numéro. Réessayez dans une heure.");
  if (message.includes("EMPTY_CART")) return new StoreError("EMPTY_CART", "Le panier est vide.");
  if (message.includes("INVALID_EMAIL") && !message.includes("INVALID_EMAIL_ADDRESS"))
    return new StoreError("INVALID_CUSTOMER", "Cette adresse e-mail n’est pas valide.");
  if (/INVALID_(NAME|PHONE|EMAIL|ADDRESS|NOTES)/.test(message))
    return new StoreError("INVALID_CUSTOMER", "Vérifiez vos coordonnées.");
  if (message.includes("ORDER_NOT_PAID"))
    return new StoreError("UNKNOWN", "Cette commande mobile money n’est pas encore payée : confirmez le paiement d’abord.");
  if (message.includes("INVALID_POSITION")) return new StoreError("UNKNOWN", "Position du téléphone invalide.");
  if (message.includes("ORDER_NOT_UPDATABLE") || message.includes("ORDER_NOT_FOUND"))
    return new StoreError("NOT_FOUND", "Cette commande est introuvable ou ne peut plus être modifiée.");
  if (message.includes("PURCHASE_LOCKED"))
    return new StoreError("UNKNOWN", "Cet achat est arrivé ou annulé : il ne peut plus être modifié.");
  if (message.includes("INVALID_TRANSITION"))
    return new StoreError("UNKNOWN", "Un achat ne peut pas revenir à une étape précédente.");
  if (message.includes("EMPTY_PURCHASE")) return new StoreError("UNKNOWN", "Ajoutez au moins un article.");
  if (message.includes("PURCHASE_NOT_FOUND")) return new StoreError("NOT_FOUND", "Achat introuvable.");
  if (message.includes("OWNER_ONLY"))
    return new StoreError(
      "FORBIDDEN",
      "Seul le propriétaire de la boutique peut changer les numéros de réception et le paiement en ligne.",
    );
  if (message.includes("GATEWAY_REQUIRED"))
    return new StoreError("UNKNOWN", "Choisissez d’abord l’agrégateur de paiement.");
  if (message.includes("CANNOT_REMOVE_OWNER"))
    return new StoreError("UNKNOWN", "Le propriétaire ne peut pas être retiré de l’équipe.");
  if (message.includes("SUPPLIER_NOT_FOUND")) return new StoreError("NOT_FOUND", "Fournisseur introuvable.");
  if (/\bNOT_FOUND\b/.test(message))
    return new StoreError("NOT_FOUND", "Introuvable : la livraison est peut-être terminée ou le lien a changé.");
  if (message.includes("FORBIDDEN") || /permission denied|row-level security/i.test(message))
    return new StoreError("FORBIDDEN", "Accès réservé à l’administrateur de la boutique.");
  if (/Failed to fetch|NetworkError|network/i.test(message))
    return new StoreError("NETWORK", "Connexion impossible. Vérifiez internet puis réessayez.");
  if (message.includes("Invalid login credentials"))
    return new StoreError("FORBIDDEN", "E-mail ou mot de passe incorrect.");
  if (message.includes("Email not confirmed"))
    return new StoreError("FORBIDDEN", "Confirmez d’abord votre adresse e-mail (lien reçu par e-mail).");
  return new StoreError("UNKNOWN", message || "Une erreur est survenue. Réessayez.");
}

function isDeliveryStatus(value: unknown): value is DeliveryStatus {
  return value === "active" || value === "done" || value === "stopped";
}

export function mapDeliveryTracking(value: unknown): DeliveryTracking | null {
  if (!isRecord(value) || !isDeliveryStatus(value.status)) return null;
  const p = isRecord(value.position) ? value.position : null;
  const lat = p ? Number(p.lat) : Number.NaN;
  const lng = p ? Number(p.lng) : Number.NaN;
  return {
    status: value.status,
    courierName: str(value.courierName),
    startedAt: str(value.startedAt),
    endedAt: value.endedAt ? str(value.endedAt) : null,
    position:
      p && isValidPosition(lat, lng)
        ? { lat, lng, accuracy: Math.max(0, Number(p.accuracy) || 0), at: str(p.at) }
        : null,
  };
}

export function createSupabaseBackend(url: string, anonKey: string): StoreBackend {
  const client: SupabaseClient = createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await client.rpc(name, args);
    if (error) throw toStoreError(error);
    return data as T;
  }

  /**
   * Annule les commandes mobile money restées non payées au-delà du délai réglé et remet leur stock en rayon.
   * Sans effet (et sans erreur) tant que la migration 20261214000700 n'est pas appliquée.
   */
  async function releaseExpiredOrders(): Promise<void> {
    try {
      await client.rpc("ie_release_expired_orders", {});
    } catch {
      // Réseau coupé : la prochaine visite s'en chargera.
    }
  }

  /** Appel de la fonction Edge order-notify avec le jeton de connexion du membre de l'équipe. */
  async function callOrderNotify(payload: Record<string, unknown>): Promise<{ response: Response; body: Row }> {
    const { data } = await client.auth.getSession();
    const token = data.session?.access_token ?? anonKey;
    let response: Response;
    try {
      response = await fetch(`${url.replace(/\/$/, "")}/functions/v1/order-notify`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: anonKey, Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
    } catch {
      throw new StoreError("NETWORK", "Connexion impossible. Vérifiez internet puis réessayez.");
    }
    return { response, body: (await response.json().catch(() => ({}))) as Row };
  }

  function returnUrl(): string | undefined {
    if (typeof window === "undefined") return undefined;
    return `${window.location.origin}${window.location.pathname}`;
  }

  /** Session de l'équipe : rôle lu en base, qui exige une adresse confirmée. */
  async function sessionFor(
    user: { email?: string | null; email_confirmed_at?: string | null } | null,
  ): Promise<AdminSession | null> {
    const email = user?.email;
    if (!email) return null;
    const emailConfirmed = Boolean(user?.email_confirmed_at);
    const role = emailConfirmed ? await rpc<string | null>("ie_admin_role", {}) : null;
    const known: AdminRole | null = role === "owner" || role === "admin" ? role : null;
    return { email, isAdmin: known !== null, role: known, emailConfirmed, secondFactor: await secondFactorState() };
  }

  /** Niveau de la session : « pending » si un code est activé mais pas encore saisi pour cette connexion. */
  async function secondFactorState(): Promise<"off" | "on" | "pending"> {
    try {
      const { data } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
      if (!data) return "off";
      if (data.currentLevel === "aal2") return "on";
      return data.nextLevel === "aal2" ? "pending" : "off";
    } catch {
      return "off";
    }
  }

  const backend: StoreBackend = {
    kind: "supabase",

    async loadSnapshot(): Promise<StoreSnapshot> {
      await releaseExpiredOrders();
      const [products, zones, settings, slides, variants] = await Promise.all([
        client.from("ie_products").select("*").order("sort").order("name"),
        client.from("ie_delivery_zones").select("*").order("sort"),
        client.from("ie_settings").select("*").eq("id", 1).maybeSingle(),
        client.from("ie_promo_slides").select("*").order("position").limit(50),
        client.from("ie_product_variants").select("*").order("sort").limit(2000),
      ]);
      const error = products.error ?? zones.error ?? settings.error;
      if (error) throw toStoreError(error);
      return {
        products: withVariants((products.data ?? []).map(mapProductRow), variants.error ? [] : ((variants.data ?? []) as Row[])),
        // Sans la table (migration pas encore appliquée), la boutique marche sans carrousel.
        slides: slides.error ? [] : (slides.data ?? []).map(mapSlideRow),
        zones: (zones.data ?? []).map(mapZoneRow),
        settings: mapSettingsRow(settings.data),
      };
    },

    async placeOrder(input: PlaceOrderInput) {
      await releaseExpiredOrders();
      const data = await rpc<unknown>("ie_place_order", {
        p_customer: {
          name: input.customer.name.trim(),
          phone: input.customer.phone.trim(),
          email: input.customer.email?.trim() || null,
          commune: input.customer.commune.trim(),
          address: input.customer.address.trim(),
          notes: input.customer.notes?.trim() || null,
          promoCode: input.promoCode ? normalizeCode(input.promoCode) : null,
        },
        p_items: input.lines.map((line) =>
          line.variantId
            ? { productId: line.productId, quantity: line.quantity, variantId: line.variantId }
            : { productId: line.productId, quantity: line.quantity },
        ),
        p_payment_method: input.paymentMethod,
      });
      return mapOrderJson(data);
    },

    async customerCodeChannels() {
      try {
        const { response, body } = await callCustomerCode({ action: "channels" });
        if (!response.ok) return { sms: false, email: false };
        return { sms: body.sms === true, email: body.email === true };
      } catch {
        return { sms: false, email: false };
      }
    },

    async requestCustomerCode(phone: string, channel: CodeChannel = "sms") {
      const { response, body } = await callCustomerCode({ phone: phone.trim(), channel });
      if (response.ok && body.sent) return { channel, to: typeof body.to === "string" ? body.to : undefined };
      throw codeRequestError(body.error);
    },

    async requestEmailLink(token: string, email: string) {
      const { response, body } = await callCustomerCode({ action: "link-email", token, email: email.trim() });
      if (response.ok && body.sent) return { channel: "email" as const, to: typeof body.to === "string" ? body.to : undefined };
      throw codeRequestError(body.error);
    },

    async confirmCustomerEmail(token: string, code: string) {
      const data = await rpc<Row>("ie_customer_confirm_email", { p_token: token, p_code: code.trim() });
      if (data.error === "INVALID_CODE") {
        const left = Math.max(0, Math.floor(num(data.attemptsLeft)));
        throw new StoreError("INVALID_CODE", left > 0 ? `Code incorrect. Encore ${left} essai${left > 1 ? "s" : ""}.` : "Trop d’essais. Demandez un nouveau code.");
      }
      return { email: str(data.email) };
    },

    async removeCustomerEmail(token: string) {
      await rpc<unknown>("ie_customer_remove_email", { p_token: token });
    },

    async verifyCustomerCode(phone: string, code: string) {
      const data = await rpc<Row>("ie_customer_verify_code", { p_phone: phone.trim(), p_code: code.trim() });
      if (data.error === "INVALID_CODE") {
        const left = Math.max(0, Math.floor(num(data.attemptsLeft)));
        throw new StoreError("INVALID_CODE", left > 0 ? `Code incorrect. Encore ${left} essai${left > 1 ? "s" : ""}.` : "Trop d’essais. Demandez un nouveau code.");
      }
      return { token: str(data.token), phoneKey: str(data.phoneKey), expiresAt: str(data.expiresAt) };
    },

    async loadCustomerAccount(token: string) {
      const data = await rpc<Row>("ie_customer_account", { p_token: token });
      return {
        phoneKey: str(data.phoneKey),
        email: typeof data.email === "string" && data.email ? data.email : null,
        orders: (Array.isArray(data.orders) ? data.orders : []).map(mapOrderJson),
        addresses: (Array.isArray(data.addresses) ? (data.addresses as Row[]) : []).map(mapAddressRow),
      };
    },

    async saveCustomerAddress(token: string, draft: SavedAddressDraft) {
      return mapAddressRow(
        await rpc<Row>("ie_customer_save_address", {
          p_token: token,
          p_id: draft.id ?? null,
          p_label: draft.label.trim(),
          p_commune: draft.commune.trim(),
          p_address: draft.address.trim(),
        }),
      );
    },

    async deleteCustomerAddress(token: string, id: string) {
      await rpc<unknown>("ie_customer_delete_address", { p_token: token, p_id: id });
    },

    async signOutCustomer(token: string) {
      await rpc<unknown>("ie_customer_sign_out", { p_token: token });
    },

    async trackOrder(reference, phone) {
      const data = await rpc<unknown>("ie_track_order", { p_reference: reference, p_phone: phone });
      return data ? mapOrderJson(data) : null;
    },

    async declarePayment(reference, phone) {
      return mapOrderJson(await rpc<unknown>("ie_declare_payment", { p_reference: reference, p_phone: phone }));
    },

    async getSession() {
      const { data } = await client.auth.getSession();
      return sessionFor(data.session?.user ?? null);
    },

    async signIn(email, password) {
      const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw toStoreError(error);
      return (await sessionFor(data.user)) ?? { email, isAdmin: false, role: null, emailConfirmed: false };
    },

    async signUp(email, password) {
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: returnUrl() },
      });
      if (error) throw toStoreError(error);
      return { needsConfirmation: !data.session };
    },

    async signInWithGoogle() {
      const { error } = await client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: returnUrl(), queryParams: { prompt: "select_account" } },
      });
      if (error) throw toStoreError(error);
    },

    async sendSignInLink(email) {
      const { error } = await client.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: returnUrl() },
      });
      if (error) throw toStoreError(error);
    },

    async signOut() {
      await client.auth.signOut();
    },

    async startSecondFactor() {
      // Un essai abandonné laisse un facteur non vérifié : on le retire avant d'en créer un nouveau.
      const listed = await client.auth.mfa.listFactors();
      if (listed.error) throw toStoreError(listed.error);
      for (const factor of listed.data?.all ?? []) {
        if (factor.factor_type === "totp" && factor.status !== "verified") {
          await client.auth.mfa.unenroll({ factorId: factor.id });
        }
      }
      const { data, error } = await client.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `Import-Export ${new Date().toISOString().slice(0, 10)}`,
      });
      if (error || !data) throw toStoreError(error ?? new Error("Activation impossible."));
      return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
    },

    async verifySecondFactor(code, factorId) {
      const clean = code.replace(/\s/g, "");
      if (!/^\d{6}$/.test(clean)) throw new StoreError("UNKNOWN", "Saisissez les 6 chiffres affichés par l’application.");
      let id = factorId;
      if (!id) {
        const listed = await client.auth.mfa.listFactors();
        if (listed.error) throw toStoreError(listed.error);
        id = listed.data?.totp[0]?.id;
        if (!id) throw new StoreError("UNKNOWN", "Aucune double authentification n’est activée sur ce compte.");
      }
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId: id, code: clean });
      if (error) throw new StoreError("UNKNOWN", "Code refusé : vérifiez l’heure du téléphone et saisissez le code affiché maintenant.");
      const { data } = await client.auth.getUser();
      return sessionFor(data.user ?? null);
    },

    async listOrders() {
      await releaseExpiredOrders();
      const { data, error } = await client
        .from("ie_orders")
        .select("*, ie_order_items(*)")
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw toStoreError(error);
      return (data ?? []).map(mapOrderRow);
    },

    async setOrderStatus(reference: string, status: OrderStatus, note?: string) {
      return mapOrderJson(
        await rpc<unknown>("ie_set_order_status", {
          p_reference: reference,
          p_status: status,
          p_note: note?.trim() || null,
        }),
      );
    },

    async saveProduct(draft: ProductDraft) {
      const fields = {
        slug: draft.slug,
        name: draft.name.trim(),
        category: draft.category,
        description: draft.description.trim(),
        price_usd: draft.price.usd,
        price_cdf: draft.price.cdf,
        active: draft.active,
        image_url: draft.imageUrl || null,
        tone_from: draft.tone.from,
        tone_to: draft.tone.to,
        demo: draft.demo,
      };
      if (draft.id) {
        const { data, error } = await client.from("ie_products").update(fields).eq("id", draft.id).select().single();
        if (error) throw toStoreError(error);
        return mapProductRow(data);
      }
      const { data, error } = await client.from("ie_products").insert(fields).select().single();
      if (error) throw toStoreError(error);
      const created = mapProductRow(data);
      const initial = Math.floor(draft.initialStock ?? 0);
      if (initial > 0) {
        created.stock = await backend.adjustStock(created.id, initial, "restock", "Stock initial");
      }
      return created;
    },

    async adjustStock(productId: string, delta: number, reason: StockReason, note?: string) {
      return rpc<number>("ie_adjust_stock", {
        p_product_id: productId,
        p_delta: delta,
        p_reason: reason,
        p_note: note?.trim() || null,
      });
    },

    async listAuditLog() {
      const { data, error } = await client.from("ie_audit_log").select("*").order("at", { ascending: false }).limit(300);
      // Sans la table (migration pas encore appliquée), le journal est simplement vide.
      if (error) return [];
      return ((data ?? []) as Row[]).map((row) => ({
        id: Math.floor(num(row.id)),
        at: str(row.at),
        actor: str(row.actor),
        action: (["insert", "update", "delete", "sign_in"].includes(str(row.action)) ? str(row.action) : "update") as AuditEntry["action"],
        entity: str(row.entity),
        entityId: str(row.entity_id) || null,
        changes: (row.changes && typeof row.changes === "object" ? row.changes : {}) as AuditEntry["changes"],
      }));
    },

    async previewPromo(code: string, subtotal: Money) {
      const data = await rpc<Row>("ie_promo_preview", { p_code: normalizeCode(code), p_subtotal_usd: subtotal.usd, p_subtotal_cdf: subtotal.cdf });
      return {
        code: str(data.code),
        kind: data.kind === "amount" ? ("amount" as const) : ("percent" as const),
        percent: data.percent === null || data.percent === undefined ? null : num(data.percent),
        discount: money(data.discount),
      };
    },

    async listPromoCodes() {
      const { data, error } = await client.from("ie_promo_codes").select("*").order("created_at", { ascending: false });
      // Sans la migration des codes promo, la liste est vide.
      if (error) return [];
      return ((data ?? []) as Row[]).map(mapPromoRow);
    },

    async savePromoCode(draft: PromoDraft) {
      const problem = validatePromoDraft(draft);
      if (problem) throw new StoreError("UNKNOWN", problem);
      const fields = {
        kind: draft.kind,
        percent: draft.kind === "percent" ? draft.percent : null,
        amount_usd: draft.kind === "amount" ? draft.amount?.usd ?? null : null,
        amount_cdf: draft.kind === "amount" ? draft.amount?.cdf ?? null : null,
        min_subtotal_usd: draft.minSubtotalUsd,
        starts_at: draft.startsAt,
        ends_at: draft.endsAt,
        max_uses: draft.maxUses,
        active: draft.active,
        note: draft.note.trim(),
      };
      const existing = await client.from("ie_promo_codes").select("code").eq("code", draft.code).maybeSingle();
      const query = existing.data
        ? client.from("ie_promo_codes").update(fields).eq("code", draft.code).select("*").single()
        : client.from("ie_promo_codes").insert({ code: draft.code, ...fields }).select("*").single();
      const { data, error } = await query;
      if (error) throw toStoreError(error);
      return mapPromoRow(data as Row);
    },

    async deletePromoCode(code: string) {
      const { error } = await client.from("ie_promo_codes").delete().eq("code", code);
      if (error) throw toStoreError(error);
    },

    async notifyChannels() {
      const off = { enabled: false, sms: false, email: false };
      try {
        const { response, body } = await callOrderNotify({ action: "channels" });
        if (!response.ok) return off;
        return { enabled: body.enabled === true, sms: body.sms === true, email: body.email === true };
      } catch {
        return off;
      }
    },

    async notifyCustomer(reference: string) {
      const { response, body } = await callOrderNotify({ reference });
      if (!response.ok) {
        const messages: Record<string, string> = {
          NOTIFY_OFF: "L’envoi automatique n’est pas encore ouvert. Utilisez WhatsApp ou SMS depuis votre téléphone.",
          FORBIDDEN: "Seule l’équipe peut envoyer ce message.",
          ORDER_NOT_FOUND: "Commande introuvable.",
          NOTHING_TO_SAY: "Rien à envoyer pour cette étape.",
        };
        throw new StoreError("UNKNOWN", messages[str(body.error)] ?? "L’envoi n’a pas pu se faire. Réessayez.");
      }
      const results = (body.results ?? {}) as Record<string, Row>;
      const map = (value?: Row): NotifyChannelResult | undefined =>
        value
          ? {
              sent: value.sent === true,
              to: str(value.to) || undefined,
              reason: value.reason === "ALREADY_SENT" || value.reason === "SEND_FAILED" ? value.reason : undefined,
            }
          : undefined;
      return { sms: map(results.sms), email: map(results.email) };
    },

    async preorderInfo() {
      const { data, error } = await client.rpc("ie_preorder_info");
      // Sans la migration, la précommande reste fermée.
      if (error || !data) return PREORDER_CLOSED;
      return mapPreorderInfo(data as Row);
    },

    async placePreorder(input: PreorderInput) {
      return mapPreorder(
        await rpc<Row>("ie_place_preorder", {
          p_customer: {
            name: input.customer.name.trim(),
            phone: input.customer.phone.trim(),
            commune: input.customer.commune.trim(),
            address: input.customer.address.trim(),
          },
          p_product_id: input.productId,
          p_quantity: input.quantity,
          p_payment_method: input.paymentMethod,
        }),
      );
    },

    async trackPreorder(reference: string, phone: string) {
      const data = await rpc<Row | null>("ie_track_preorder", { p_reference: reference.trim(), p_phone: phone.trim() });
      return data ? mapPreorder(data) : null;
    },

    async declareDeposit(reference: string, phone: string) {
      return mapPreorder(await rpc<Row>("ie_declare_deposit", { p_reference: reference.trim(), p_phone: phone.trim() }));
    },

    async adminPreorders() {
      const data = await rpc<unknown>("ie_admin_preorders", {});
      return (Array.isArray(data) ? (data as Row[]) : []).map(mapPreorder);
    },

    async setPreorderStatus(reference: string, status: "confirmed" | "cancelled", note?: string) {
      return mapPreorder(await rpc<Row>("ie_set_preorder_status", { p_reference: reference, p_status: status, p_note: note?.trim() || null }));
    },

    async convertPreorder(reference: string) {
      return mapOrderJson(await rpc<unknown>("ie_convert_preorder", { p_reference: reference }));
    },

    async savePreorderSettings(enabled: boolean, depositPercent: number) {
      return mapPreorderInfo(await rpc<Row>("ie_save_preorder_settings", { p_enabled: enabled, p_deposit_percent: depositPercent }));
    },

    async reviewSummaries() {
      const { data, error } = await client.rpc("ie_review_summaries");
      // Sans la migration des avis, aucun résumé : les fiches s'affichent sans note.
      if (error || !data || typeof data !== "object") return {};
      const result: Record<string, ReviewSummary> = {};
      for (const [id, value] of Object.entries(data as Record<string, Row>)) {
        result[id] = { count: Math.floor(num(value.count)), average: value.average === null ? null : num(value.average) };
      }
      return result;
    },

    async productReviews(productId: string) {
      const { data, error } = await client.rpc("ie_product_reviews", { p_product_id: productId });
      if (error || !data) return { count: 0, average: null, reviews: [] };
      const row = data as Row;
      return {
        count: Math.floor(num(row.count)),
        average: row.average === null || row.average === undefined ? null : num(row.average),
        reviews: (Array.isArray(row.reviews) ? (row.reviews as Row[]) : []).map((r) => ({
          rating: Math.floor(num(r.rating)),
          body: str(r.body),
          author: str(r.author),
          createdAt: str(r.createdAt),
        })),
      };
    },

    async reviewableProducts(reference: string, phone: string) {
      const { data, error } = await client.rpc("ie_reviewable_products", { p_reference: reference, p_phone: phone });
      if (error || !Array.isArray(data)) return [];
      return (data as Row[]).map((r) => ({ productId: str(r.productId), name: str(r.name) }));
    },

    async submitReview(input: ReviewInput) {
      await rpc<unknown>("ie_submit_review", {
        p_reference: input.reference.trim(),
        p_phone: input.phone.trim(),
        p_product_id: input.productId,
        p_rating: input.rating,
        p_body: input.body.trim(),
      });
    },

    async adminReviews(status?: ReviewStatus) {
      const data = await rpc<unknown>("ie_admin_reviews", { p_status: status ?? null });
      return (Array.isArray(data) ? (data as Row[]) : []).map((r) => ({
        id: str(r.id),
        productId: str(r.productId),
        productName: str(r.productName),
        reference: str(r.reference),
        rating: Math.floor(num(r.rating)),
        body: str(r.body),
        author: str(r.author),
        status: isReviewStatus(r.status) ? r.status : "pending",
        createdAt: str(r.createdAt),
      }));
    },

    async moderateReview(id: string, status: ReviewStatus) {
      await rpc<unknown>("ie_moderate_review", { p_id: id, p_status: status });
    },

    async logAdminSignIn() {
      await client.rpc("ie_log_admin_sign_in").then(
        () => undefined,
        () => undefined,
      );
    },

    async saveVariant(productId: string, draft: VariantDraft) {
      const data = await rpc<Row>("ie_save_variant", {
        p_product_id: productId,
        p_id: draft.id ?? null,
        p_label: draft.label.trim(),
        p_size: draft.size?.trim() || null,
        p_color: draft.color?.trim() || null,
        p_sort: draft.sort,
        p_active: draft.active,
      });
      return mapVariantRow(data);
    },

    async adjustVariantStock(variantId: string, delta: number, reason: StockReason, note?: string) {
      return rpc<number>("ie_adjust_variant_stock", {
        p_variant_id: variantId,
        p_delta: delta,
        p_reason: reason,
        p_note: note?.trim() || null,
      });
    },

    async uploadImage(file: Blob, slug: string) {
      const extension = file.type === "image/webp" ? "webp" : file.type === "image/png" ? "png" : "jpg";
      const path = `${slug || "produit"}-${Date.now()}.${extension}`;
      const { error } = await client.storage
        .from(PRODUCT_IMAGES_BUCKET)
        .upload(path, file, { contentType: file.type || "image/jpeg", cacheControl: "31536000", upsert: false });
      if (error) throw toStoreError(error);
      return client.storage.from(PRODUCT_IMAGES_BUCKET).getPublicUrl(path).data.publicUrl;
    },

    async saveZone(zone: DeliveryZone) {
      const { data, error } = await client
        .from("ie_delivery_zones")
        .update({
          name: zone.name.trim(),
          fee_usd: zone.fee.usd,
          fee_cdf: zone.fee.cdf,
          eta: zone.eta.trim(),
          active: zone.active,
          demo: zone.demo,
        })
        .eq("id", zone.id)
        .select()
        .single();
      if (error) throw toStoreError(error);
      return mapZoneRow(data);
    },

    async saveSettings(settings: StoreSettings) {
      const { data, error } = await client
        .from("ie_settings")
        .update({
          shop_name: settings.shopName.trim(),
          demo_mode: settings.demoMode,
          cash_on_delivery: settings.cashOnDelivery,
          contact_phone: settings.contactPhone.trim(),
          whatsapp_number: settings.whatsappNumber.trim(),
          mpesa_number: settings.mobileMoney.mpesa.trim(),
          airtel_number: settings.mobileMoney.airtel.trim(),
          orange_number: settings.mobileMoney.orange.trim(),
          afrimoney_number: settings.mobileMoney.afrimoney.trim(),
          exchange_rate_cdf: settings.exchangeRateCdf,
          online_payment: settings.onlinePayment,
          payment_gateway: settings.paymentGateway,
          // La colonne n'existe qu'une fois la migration 20261214000700 appliquée.
          ...(settings.unpaidReleaseHours === null ? {} : { unpaid_release_hours: settings.unpaidReleaseHours }),
        })
        .eq("id", 1)
        .select()
        .single();
      if (error) throw toStoreError(error);
      return mapSettingsRow(data);
    },

    async listPurchases() {
      const { data, error } = await client
        .from("ie_purchases")
        .select("*, ie_purchase_items(*)")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw toStoreError(error);
      return (data ?? []).map((row) => mapPurchaseRow(row as Record<string, unknown>));
    },

    async savePurchase(draft: PurchaseDraft) {
      const errors = validatePurchase(draft);
      if (errors.length > 0) throw new StoreError("UNKNOWN", errors[0]);
      return mapPurchaseJson(
        await rpc<unknown>("ie_save_purchase", {
          p: {
            reference: draft.reference,
            supplier: draft.supplier.trim(),
            orderedOn: draft.orderedOn,
            shippingUsd: draft.shippingUsd,
            customsUsd: draft.customsUsd,
            otherUsd: draft.otherUsd,
            notes: draft.notes.trim(),
            supplierId: draft.supplierId || null,
            transportMode: draft.shipping?.mode ?? null,
            forwarder: draft.shipping?.forwarder.trim() ?? "",
            trackingNumber: draft.shipping?.trackingNumber.trim() ?? "",
            shippedOn: draft.shipping?.shippedOn || null,
            expectedOn: draft.shipping?.expectedOn || null,
            customsDeclaration: draft.shipping?.customsDeclaration.trim() ?? "",
            customsAgent: draft.shipping?.customsAgent.trim() ?? "",
            lines: draft.lines.map((l) => ({ ...l, label: l.label.trim() })),
          },
        }),
      );
    },

    async setPurchaseStatus(reference: string, status: PurchaseStatus) {
      return mapPurchaseJson(await rpc<unknown>("ie_set_purchase_status", { p_reference: reference, p_status: status }));
    },

    async listSuppliers() {
      const { data, error } = await client.from("ie_suppliers").select("*").order("name").limit(500);
      if (error) throw toStoreError(error);
      return (data ?? []).map(mapSupplierRow);
    },

    async saveSupplier(draft: SupplierDraft) {
      const errors = validateSupplier(draft);
      if (errors.length > 0) throw new StoreError("UNKNOWN", errors[0]);
      return mapSupplierRow(await rpc<unknown>("ie_save_supplier", { p: draft }));
    },

    async listTeam() {
      return mapTeam(await rpc<unknown>("ie_list_admins", {}));
    },

    async addTeamMember(email: string) {
      return mapTeam(await rpc<unknown>("ie_add_admin", { p_email: email.trim() }));
    },

    async removeTeamMember(email: string) {
      return mapTeam(await rpc<unknown>("ie_remove_admin", { p_email: email }));
    },

    async listSupplierMessages(supplierId: string) {
      const { data, error } = await client
        .from("ie_supplier_messages")
        .select("*")
        .eq("supplier_id", supplierId)
        .order("created_at")
        .limit(500);
      if (error) throw toStoreError(error);
      return (data ?? []).map(mapMessageRow);
    },

    async addSupplierMessage(draft: SupplierMessageDraft) {
      const errors = validateSupplierMessage(draft);
      if (errors.length > 0) throw new StoreError("UNKNOWN", errors[0]);
      const { data, error } = await client
        .from("ie_supplier_messages")
        .insert({
          supplier_id: draft.supplierId,
          direction: draft.direction,
          channel: draft.channel,
          body: draft.body.trim(),
        })
        .select()
        .single();
      if (error) throw toStoreError(error);
      return mapMessageRow(data);
    },

    async savePromoSlide(draft: PromoSlideDraft) {
      const errors = validateSlide(draft);
      if (errors.length > 0) throw new StoreError("UNKNOWN", errors[0]);
      const fields = {
        title: draft.title.trim(),
        subtitle: draft.subtitle.trim(),
        image_url: draft.imageUrl || null,
        product_id: draft.productId || null,
        position: Math.max(0, Math.floor(draft.position)),
        active: draft.active,
      };
      const query = draft.id
        ? client.from("ie_promo_slides").update(fields).eq("id", draft.id)
        : client.from("ie_promo_slides").insert(fields);
      const { data, error } = await query.select().single();
      if (error) throw toStoreError(error);
      return mapSlideRow(data);
    },

    async deletePromoSlide(id: string) {
      const { error } = await client.from("ie_promo_slides").delete().eq("id", id);
      if (error) throw toStoreError(error);
    },

    async openChat(input: ChatStartInput) {
      const errors = validateChatStart(input);
      const first = Object.values(errors)[0];
      if (first) throw new StoreError("UNKNOWN", first);
      const data = await rpc<unknown>("ie_chat_open", {
        p_name: input.name.trim(),
        p_phone: input.phone.trim(),
        p_body: input.body.trim(),
      });
      const opened = mapCustomerChat(data);
      const token = isRecord(data) && typeof data.token === "string" ? data.token : "";
      if (!opened || !token) throw new StoreError("UNKNOWN", "La discussion n’a pas pu être ouverte. Réessayez.");
      return { token, ...opened };
    },

    async customerChat(token: string) {
      return mapCustomerChat(await rpc<unknown>("ie_chat_customer", { p_token: token }));
    },

    async customerSendChat(token: string, body: string) {
      const error = validateChatBody(body);
      if (error) throw new StoreError("UNKNOWN", error);
      return mapChatMessage(await rpc<unknown>("ie_chat_customer_send", { p_token: token, p_body: body.trim() }));
    },

    async listChatThreads() {
      const { data, error } = await client
        .from("ie_chat_threads")
        .select(
          "id, customer_name, customer_phone, status, shop_unread, customer_unread, last_message_at, last_preview, created_at",
        )
        .order("last_message_at", { ascending: false })
        .limit(200);
      if (error) throw toStoreError(error);
      return (data ?? []).map(mapChatThreadRow);
    },

    async listChatMessages(threadId: string) {
      await rpc<unknown>("ie_chat_mark_read", { p_thread_id: threadId });
      const { data, error } = await client
        .from("ie_chat_messages")
        .select("id, thread_id, sender, body, created_at")
        .eq("thread_id", threadId)
        .order("id", { ascending: false })
        .limit(500);
      if (error) throw toStoreError(error);
      return (data ?? []).map(mapChatMessageRow).reverse();
    },

    async replyChat(threadId: string, body: string) {
      const error = validateChatBody(body);
      if (error) throw new StoreError("UNKNOWN", error);
      return mapChatMessage(await rpc<unknown>("ie_chat_reply", { p_thread_id: threadId, p_body: body.trim() }));
    },

    async setChatStatus(threadId: string, status: ChatStatus) {
      await rpc<unknown>("ie_chat_set_status", { p_thread_id: threadId, p_status: status });
    },

    async startDelivery(reference: string, courierName: string): Promise<StartedDelivery> {
      const data = await rpc<unknown>("ie_delivery_start", { p_reference: reference, p_courier_name: courierName });
      const delivery = isRecord(data) ? mapDeliveryTracking(data.delivery) : null;
      const token = isRecord(data) ? str(data.token) : "";
      if (!delivery || !token) throw new StoreError("UNKNOWN", "Réponse inattendue du serveur.");
      return { token, delivery };
    },

    async stopDelivery(reference: string) {
      await rpc<unknown>("ie_delivery_stop", { p_reference: reference });
    },

    async listDeliveries() {
      const { data, error } = await client
        .from("ie_deliveries")
        .select("status, courier_name, started_at, ended_at, last_lat, last_lng, last_accuracy, last_at, ie_orders(reference)")
        .limit(500);
      // Table absente tant que la migration du suivi n'est pas appliquée : aucune livraison suivie.
      if (error) return {};
      const result: Record<string, DeliveryTracking> = {};
      for (const row of (data ?? []) as Row[]) {
        const order = isRecord(row.ie_orders) ? row.ie_orders : null;
        const tracked = mapDeliveryTracking({
          status: row.status,
          courierName: row.courier_name,
          startedAt: row.started_at,
          endedAt: row.ended_at,
          position:
            row.last_lat === null || row.last_lat === undefined
              ? null
              : { lat: row.last_lat, lng: row.last_lng, accuracy: row.last_accuracy, at: row.last_at },
        });
        if (order && tracked) result[str(order.reference)] = tracked;
      }
      return result;
    },

    async courierView(token: string): Promise<CourierView | null> {
      const data = await rpc<unknown>("ie_courier_view", { p_token: token });
      if (!isRecord(data)) return null;
      const delivery = mapDeliveryTracking(data.delivery);
      if (!delivery) return null;
      return {
        reference: str(data.reference),
        customerName: str(data.customerName),
        customerPhone: str(data.customerPhone),
        commune: str(data.commune),
        address: str(data.address),
        notes: data.notes ? str(data.notes) : null,
        paymentMethod: str(data.paymentMethod),
        orderStatus: str(data.orderStatus),
        totals: { usd: num(data.totalUsd), cdf: num(data.totalCdf) },
        delivery,
      };
    },

    async courierPing(token: string, position) {
      const data = await rpc<unknown>("ie_courier_ping", {
        p_token: token,
        p_lat: position.lat,
        p_lng: position.lng,
        p_accuracy: position.accuracy,
      });
      const tracked = mapDeliveryTracking(data);
      if (!tracked) throw new StoreError("UNKNOWN", "Réponse inattendue du serveur.");
      return tracked;
    },

    async courierFinish(token: string) {
      const tracked = mapDeliveryTracking(await rpc<unknown>("ie_courier_finish", { p_token: token }));
      if (!tracked) throw new StoreError("UNKNOWN", "Réponse inattendue du serveur.");
      return tracked;
    },

    async trackDelivery(reference: string, phone: string) {
      try {
        return mapDeliveryTracking(await rpc<unknown>("ie_track_delivery", { p_reference: reference, p_phone: phone }));
      } catch {
        // Fonction absente tant que la migration du suivi n'est pas appliquée.
        return null;
      }
    },
  };

  return backend;
}
