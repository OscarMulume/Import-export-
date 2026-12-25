import { activeVariants, hasVariants, sellableStock, type Product, type ProductVariant } from "../catalogue";
import { resolveCart } from "../cart";
import { isValidQuantity, type Money } from "../money";
import {
  buildOrder,
  generateOrderReference,
  isOrderStatus,
  phoneKey,
  validateCustomer,
  type Order,
  type OrderStatus,
} from "../order";
import { isPaymentMethodId } from "../payment";
import {
  canMoveTo,
  generatePurchaseReference,
  isPurchaseEditable,
  isPurchaseStatus,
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
import { demoSlides, validateSlide, type PromoSlide, type PromoSlideDraft } from "../promo";
import {
  chatPreview,
  validateChatBody,
  validateChatStart,
  type ChatMessage,
  type ChatStartInput,
  type ChatStatus,
  type ChatThread,
  type CustomerChat,
} from "../chat";
import { RELEASE_DEFAULT_HOURS, isExpiredUnpaid, releaseNote } from "../stock-release";
import {
  isValidPosition,
  validateCourierName,
  type CourierView,
  type DeliveryTracking,
  type StartedDelivery,
} from "../delivery";
import {
  MAX_ADDRESSES,
  isValidEmail,
  maskedEmail,
  validateAddress,
  type CodeChannel,
  type SavedAddress,
  type SavedAddressDraft,
} from "../customer-account";
import {
  depositFor,
  PREORDER_CLOSED,
  preorderErrorMessage,
  type Preorder,
  type PreorderAvailability,
  type PreorderInfo,
  type PreorderInput,
} from "../preorder";
import {
  computeDiscount,
  normalizeCode,
  promoErrorMessage,
  promoRefusal,
  validatePromoDraft,
  type PromoCode,
  type PromoDraft,
} from "../promo-codes";
import {
  reviewAuthor,
  summarize,
  validateReview,
  type AdminReview,
  type ReviewInput,
  type ReviewStatus,
  type ReviewSummary,
} from "../reviews";
import { demoSnapshot } from "./defaults";
import { zoneForCommune } from "./kinshasa";
import {
  StoreError,
  type AdminSession,
  type DeliveryZone,
  type PlaceOrderInput,
  type ProductDraft,
  type SecondFactorEnrollment,
  type StockReason,
  type StoreBackend,
  type StoreSettings,
  type StoreSnapshot,
  type TeamMember,
  type VariantDraft,
} from "./types";

export const LOCAL_STORE_KEY = "ie.store.v2";
export const LOCAL_ORDERS_KEY = "ie.orders.v2";
export const LOCAL_PURCHASES_KEY = "ie.purchases.v1";
export const LOCAL_SUPPLIERS_KEY = "ie.suppliers.v1";
export const LOCAL_SUPPLIER_MESSAGES_KEY = "ie.supplier-messages.v1";
export const LOCAL_CHAT_KEY = "ie.chat.v1";
export const LOCAL_DELIVERIES_KEY = "ie.deliveries.v1";
/** Comptes clients de démonstration : codes, sessions et adresses gardés dans ce navigateur seulement. */
export const LOCAL_ACCOUNTS_KEY = "ie.demo.comptes.v1";
export const LOCAL_REVIEWS_KEY = "ie.demo.avis.v1";
export const LOCAL_PROMO_KEY = "ie.demo.codes-promo.v1";
export const LOCAL_PREORDERS_KEY = "ie.demo.precommandes.v1";

type LocalReview = AdminReview & { phoneKey: string };

type LocalAccounts = {
  codes: Record<string, { code: string; expiresAt: string; attempts: number; issued: string[] }>;
  sessions: Record<string, { phoneKey: string; expiresAt: string }>;
  addresses: Record<string, SavedAddress[]>;
  /** E-mail confirmé de chaque numéro (absent dans les anciennes données). */
  emails?: Record<string, string>;
  /** Code en attente pour confirmer une nouvelle adresse e-mail. */
  links?: Record<string, { code: string; email: string; expiresAt: string; attempts: number }>;
};

type LocalChatThread = ChatThread & { token: string };
type LocalDelivery = DeliveryTracking & { reference: string; token: string };
type LocalChat = { threads: LocalChatThread[]; messages: ChatMessage[] };

/** En démonstration locale, la personne devant l'écran est le propriétaire. */
const LOCAL_SESSION: AdminSession = {
  email: "démonstration locale",
  isAdmin: true,
  role: "owner",
  emailConfirmed: true,
};

const LOCAL_ONLY = "Disponible quand la boutique est reliée à sa base en ligne (Supabase).";
const MAX_LOCAL_ORDERS = 100;

export type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSnapshot(value: unknown): value is StoreSnapshot {
  return (
    isRecord(value) &&
    Array.isArray(value.products) &&
    Array.isArray(value.zones) &&
    isRecord(value.settings) &&
    value.products.every(
      (p) =>
        isRecord(p) &&
        typeof p.id === "string" &&
        typeof p.stock === "number" &&
        isRecord(p.price) &&
        isRecord(p.tone),
    )
  );
}

function isOrder(value: unknown): value is Order {
  return (
    isRecord(value) &&
    typeof value.reference === "string" &&
    isRecord(value.customer) &&
    typeof value.customer.phone === "string" &&
    Array.isArray(value.items) &&
    isRecord(value.totals) &&
    typeof value.status === "string" &&
    isOrderStatus(value.status) &&
    typeof value.paymentMethod === "string" &&
    isPaymentMethodId(value.paymentMethod)
  );
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Boutique de démonstration entièrement dans le navigateur : rien n'est envoyé.
 * Reproduit les règles de la base Supabase (stock, totaux, statuts) pour que la
 * démo se comporte comme la vraie boutique.
 */
export function createLocalBackend(
  storage: KeyValueStorage,
  options: { now?: () => Date; random?: () => number } = {},
): StoreBackend {
  const now = options.now ?? (() => new Date());
  const random = options.random ?? Math.random;

  function readSnapshot(): StoreSnapshot {
    try {
      const raw = storage.getItem(LOCAL_STORE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isSnapshot(parsed)) {
          const defaults = demoSnapshot().settings;
          return {
            ...parsed,
            slides: Array.isArray(parsed.slides) ? parsed.slides : demoSlides(parsed.products),
            settings: {
              ...defaults,
              ...parsed.settings,
              mobileMoney: { ...defaults.mobileMoney, ...parsed.settings.mobileMoney },
            },
          };
        }
      }
    } catch {
      // Données illisibles : on repart de la démo.
    }
    return demoSnapshot();
  }

  function writeSnapshot(snapshot: StoreSnapshot): void {
    try {
      storage.setItem(LOCAL_STORE_KEY, JSON.stringify(snapshot));
    } catch {
      throw new StoreError("UNKNOWN", "Le stockage du navigateur est plein ou indisponible.");
    }
  }

  function readOrders(): Order[] {
    try {
      const raw = storage.getItem(LOCAL_ORDERS_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(isOrder) : [];
    } catch {
      return [];
    }
  }

  function writeOrders(orders: Order[]): void {
    try {
      storage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(orders.slice(0, MAX_LOCAL_ORDERS)));
    } catch {
      throw new StoreError("UNKNOWN", "Le stockage du navigateur est plein ou indisponible.");
    }
  }

  function readPurchases(): Purchase[] {
    try {
      const raw = storage.getItem(LOCAL_PURCHASES_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter(
            (p): p is Purchase =>
              isRecord(p) && typeof p.reference === "string" && isPurchaseStatus(p.status) && Array.isArray(p.lines),
          )
        : [];
    } catch {
      return [];
    }
  }

  function writePurchases(purchases: Purchase[]): void {
    try {
      storage.setItem(LOCAL_PURCHASES_KEY, JSON.stringify(purchases.slice(0, 200)));
    } catch {
      throw new StoreError("UNKNOWN", "Le stockage du navigateur est plein ou indisponible.");
    }
  }

  function readSuppliers(): Supplier[] {
    try {
      const raw = storage.getItem(LOCAL_SUPPLIERS_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter((s): s is Supplier => isRecord(s) && typeof s.id === "string" && typeof s.name === "string")
        : [];
    } catch {
      return [];
    }
  }

  function writeSuppliers(suppliers: Supplier[]): void {
    try {
      storage.setItem(LOCAL_SUPPLIERS_KEY, JSON.stringify(suppliers.slice(0, 500)));
    } catch {
      throw new StoreError("UNKNOWN", "Le stockage du navigateur est plein ou indisponible.");
    }
  }

  function readMessages(): SupplierMessage[] {
    try {
      const raw = storage.getItem(LOCAL_SUPPLIER_MESSAGES_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter(
            (m): m is SupplierMessage => isRecord(m) && typeof m.id === "string" && typeof m.supplierId === "string",
          )
        : [];
    } catch {
      return [];
    }
  }

  function writeMessages(messages: SupplierMessage[]): void {
    try {
      storage.setItem(LOCAL_SUPPLIER_MESSAGES_KEY, JSON.stringify(messages.slice(-2000)));
    } catch {
      throw new StoreError("UNKNOWN", "Le stockage du navigateur est plein ou indisponible.");
    }
  }

  function readChat(): LocalChat {
    try {
      const raw = storage.getItem(LOCAL_CHAT_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (isRecord(parsed) && Array.isArray(parsed.threads) && Array.isArray(parsed.messages)) {
        return {
          threads: parsed.threads.filter(
            (t): t is LocalChatThread => isRecord(t) && typeof t.id === "string" && typeof t.token === "string",
          ),
          messages: parsed.messages.filter(
            (m): m is ChatMessage => isRecord(m) && typeof m.id === "string" && typeof m.threadId === "string",
          ),
        };
      }
    } catch {
      // Sauvegarde illisible : on repart d'une liste vide.
    }
    return { threads: [], messages: [] };
  }

  function writeChat(chat: LocalChat): void {
    try {
      storage.setItem(
        LOCAL_CHAT_KEY,
        JSON.stringify({ threads: chat.threads.slice(-200), messages: chat.messages.slice(-3000) }),
      );
    } catch {
      throw new StoreError("UNKNOWN", "Le stockage du navigateur est plein ou indisponible.");
    }
  }

  function publicThread(thread: LocalChatThread): ChatThread {
    const { token: _token, ...rest } = thread;
    void _token;
    return rest;
  }

  function customerView(chat: LocalChat, thread: LocalChatThread): CustomerChat {
    return {
      thread: publicThread(thread),
      messages: chat.messages.filter((m) => m.threadId === thread.id).slice(-200),
    };
  }

  function readDeliveries(): LocalDelivery[] {
    try {
      const raw = storage.getItem(LOCAL_DELIVERIES_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (d): d is LocalDelivery => isRecord(d) && typeof d.reference === "string" && typeof d.token === "string",
        );
      }
    } catch {
      // Sauvegarde illisible : aucune livraison suivie.
    }
    return [];
  }

  function writeDeliveries(list: LocalDelivery[]): void {
    try {
      storage.setItem(LOCAL_DELIVERIES_KEY, JSON.stringify(list.slice(-200)));
    } catch {
      throw new StoreError("UNKNOWN", "Le stockage du navigateur est plein ou indisponible.");
    }
  }

  function tracking(delivery: LocalDelivery): DeliveryTracking {
    const { reference: _r, token: _t, ...rest } = delivery;
    void _r;
    void _t;
    return rest;
  }

  function readAccounts(): LocalAccounts {
    try {
      const parsed = JSON.parse(storage.getItem(LOCAL_ACCOUNTS_KEY) ?? "null") as LocalAccounts | null;
      if (parsed && parsed.codes && parsed.sessions && parsed.addresses) return parsed;
    } catch {
      // Données illisibles : on repart à zéro.
    }
    return { codes: {}, sessions: {}, addresses: {} };
  }

  function writeAccounts(accounts: LocalAccounts): void {
    storage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(accounts));
  }

  function sessionPhone(accounts: LocalAccounts, token: string): string {
    const session = accounts.sessions[token];
    if (!session || new Date(session.expiresAt).getTime() <= now().getTime()) {
      throw new StoreError("SESSION_EXPIRED", "Votre session a expiré. Reconnectez-vous avec un nouveau code.");
    }
    return session.phoneKey;
  }

  function newId(): string {
    const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16)).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  }

  function readReviews(): LocalReview[] {
    try {
      const parsed: unknown = JSON.parse(storage.getItem(LOCAL_REVIEWS_KEY) ?? "[]");
      return Array.isArray(parsed) ? (parsed as LocalReview[]) : [];
    } catch {
      return [];
    }
  }

  function writeReviews(reviews: LocalReview[]): void {
    storage.setItem(LOCAL_REVIEWS_KEY, JSON.stringify(reviews));
  }

  /** Commande livrée retrouvée par sa référence et son numéro (comme le suivi), sinon null. */
  function deliveredOrder(reference: string, phone: string): Order | null {
    const key = phoneKey(phone);
    if (key.length < 8) return null;
    const orders = readOrders();
    const order = orders[findOrderIndex(orders, reference)];
    return order && phoneKey(order.customer.phone) === key ? order : null;
  }

  function findOrderIndex(orders: Order[], reference: string): number {
    const normalized = reference.trim().toUpperCase();
    return orders.findIndex((order) => order.reference === normalized);
  }

  /** Stock d'un produit à variantes = somme de ses variantes actives (même règle que la base). */
  function syncStock(product: Product): void {
    if (hasVariants(product)) product.stock = sellableStock(product);
  }

  type LocalPreorders = { enabled: boolean; depositPercent: number; list: Preorder[] };

  function readPreorders(): LocalPreorders {
    try {
      const parsed = JSON.parse(storage.getItem(LOCAL_PREORDERS_KEY) ?? "null") as LocalPreorders | null;
      if (parsed && Array.isArray(parsed.list)) return parsed;
    } catch {
      // Données illisibles : on repart de la précommande fermée.
    }
    return { enabled: false, depositPercent: PREORDER_CLOSED.depositPercent, list: [] };
  }

  function writePreorders(value: LocalPreorders): void {
    storage.setItem(LOCAL_PREORDERS_KEY, JSON.stringify(value));
  }

  /** Mêmes règles que ie_preorder_capacity : produit épuisé, sans variantes, dans un achat en cours. */
  function preorderCapacity(): Record<string, PreorderAvailability> {
    const { list } = readPreorders();
    const products = readSnapshot().products;
    const result: Record<string, PreorderAvailability> = {};
    for (const purchase of readPurchases()) {
      if (!["ordered", "paid", "shipped", "customs"].includes(purchase.status)) continue;
      for (const line of purchase.lines) {
        if (!line.productId) continue;
        const product = products.find((p) => p.id === line.productId);
        if (!product || !product.active || product.stock !== 0 || hasVariants(product)) continue;
        const current = result[line.productId] ?? { available: 0, expectedOn: null };
        const expected = purchase.shipping?.expectedOn || null;
        result[line.productId] = {
          available: current.available + line.quantity,
          expectedOn: !current.expectedOn ? expected : expected && expected < current.expectedOn ? expected : current.expectedOn,
        };
      }
    }
    for (const preorder of list) {
      if (!["awaiting_deposit", "deposit_declared", "confirmed"].includes(preorder.status)) continue;
      const entry = result[preorder.productId];
      if (entry) entry.available = Math.max(0, entry.available - preorder.quantity);
    }
    return result;
  }

  function preorderInfoNow(): PreorderInfo {
    const stored = readPreorders();
    if (!stored.enabled) return { enabled: false, depositPercent: stored.depositPercent, products: {} };
    const products = Object.fromEntries(Object.entries(preorderCapacity()).filter(([, value]) => value.available > 0));
    return { enabled: true, depositPercent: stored.depositPercent, products };
  }

  function findPreorder(stored: LocalPreorders, reference: string): Preorder | undefined {
    return stored.list.find((p) => p.reference === reference.trim().toUpperCase());
  }

  function readPromos(): PromoCode[] {
    try {
      const parsed: unknown = JSON.parse(storage.getItem(LOCAL_PROMO_KEY) ?? "[]");
      return Array.isArray(parsed) ? (parsed as PromoCode[]) : [];
    } catch {
      return [];
    }
  }

  function writePromos(promos: PromoCode[]): void {
    storage.setItem(LOCAL_PROMO_KEY, JSON.stringify(promos));
  }

  /** Code utilisable pour ce sous-total, sinon une erreur claire (mêmes règles que la base). */
  function usablePromo(code: string, subtotal: Money): PromoCode {
    const normalized = normalizeCode(code);
    const promo = readPromos().find((p) => p.code === normalized);
    const refusal = promoRefusal(normalized, now(), promo, subtotal.usd);
    if (refusal || !promo) throw new StoreError("UNKNOWN", promoErrorMessage(refusal ?? "PROMO_INVALID"));
    return promo;
  }

  function restock(snapshot: StoreSnapshot, order: Order): void {
    if (order.promoCode) {
      const promos = readPromos();
      const used = promos.find((p) => p.code === order.promoCode);
      if (used) {
        used.uses = Math.max(0, used.uses - 1);
        writePromos(promos);
      }
    }
    for (const item of order.items) {
      const product = snapshot.products.find((p) => p.id === item.productId);
      if (!product) continue;
      const variant = item.variantId ? product.variants?.find((v) => v.id === item.variantId) : undefined;
      if (variant) {
        variant.stock += item.quantity;
        syncStock(product);
      } else {
        product.stock += item.quantity;
      }
    }
  }

  /** Même règle que la base : les commandes mobile money non payées libèrent leur stock après le délai. */
  function releaseExpiredOrders(): void {
    const snapshot = readSnapshot();
    const hours = snapshot.settings.unpaidReleaseHours ?? RELEASE_DEFAULT_HOURS;
    const orders = readOrders();
    let changed = false;
    const at = now();
    for (let i = 0; i < orders.length; i += 1) {
      const order = orders[i];
      if (!isExpiredUnpaid(order, hours, at)) continue;
      restock(snapshot, order);
      orders[i] = { ...order, status: "cancelled", adminNote: releaseNote(hours) };
      changed = true;
    }
    if (changed) {
      writeSnapshot(snapshot);
      writeOrders(orders);
    }
  }

  const backend: StoreBackend = {
    kind: "local",

    async loadSnapshot() {
      releaseExpiredOrders();
      return readSnapshot();
    },

    async placeOrder(input: PlaceOrderInput) {
      releaseExpiredOrders();
      const errors = validateCustomer(input.customer);
      if (Object.keys(errors).length > 0) {
        throw new StoreError("INVALID_CUSTOMER", "Vérifiez vos coordonnées.");
      }

      const snapshot = readSnapshot();
      const zone = zoneForCommune(snapshot.zones, input.customer.commune.trim());
      if (!zone) {
        throw new StoreError("UNKNOWN_COMMUNE", "Cette commune n’est pas encore desservie.");
      }
      if (input.paymentMethod === "cash" && !snapshot.settings.cashOnDelivery) {
        throw new StoreError("CASH_DISABLED", "Le paiement à la livraison est désactivé.");
      }
      if (input.lines.length === 0) {
        throw new StoreError("EMPTY_CART", "Le panier est vide.");
      }

      for (const line of input.lines) {
        const product = snapshot.products.find((p) => p.id === line.productId);
        if (!product || !product.active) {
          throw new StoreError("PRODUCT_UNAVAILABLE", "Un article n’est plus disponible.");
        }
        if (!isValidQuantity(line.quantity)) {
          throw new StoreError("UNKNOWN", "Quantité invalide.");
        }
        const variant = hasVariants(product) ? activeVariants(product).find((v) => v.id === line.variantId) : undefined;
        if (hasVariants(product) && !variant) {
          throw new StoreError("VARIANT_REQUIRED", `Choisissez une taille ou une couleur pour « ${product.name} ».`);
        }
        const available = variant ? variant.stock : product.stock;
        const label = variant ? `${product.name} — ${variant.label}` : product.name;
        if (available < line.quantity) {
          throw new StoreError(
            "OUT_OF_STOCK",
            `Stock insuffisant pour « ${label} » (${available} disponible${available > 1 ? "s" : ""}).`,
          );
        }
      }

      if (resolveCart(input.lines, snapshot.products).length !== input.lines.length) {
        throw new StoreError("PRODUCT_UNAVAILABLE", "Un article n’est plus disponible.");
      }

      const orders = readOrders();
      const order = buildOrder({
        customer: input.customer,
        lines: input.lines,
        products: snapshot.products,
        zone,
        paymentMethod: input.paymentMethod,
        demo: true,
        now: now(),
        random,
      });
      if (input.promoCode?.trim()) {
        const promo = usablePromo(input.promoCode, order.subtotal);
        const discount = computeDiscount(promo, order.subtotal);
        order.promoCode = promo.code;
        order.discount = discount;
        order.totals = {
          usd: Math.round((order.subtotal.usd - discount.usd + order.delivery.usd) * 100) / 100,
          cdf: order.subtotal.cdf - discount.cdf + order.delivery.cdf,
        };
        const promos = readPromos();
        const stored = promos.find((p) => p.code === promo.code);
        if (stored) stored.uses += 1;
        writePromos(promos);
      }
      for (let attempt = 0; attempt < 5 && findOrderIndex(orders, order.reference) !== -1; attempt += 1) {
        order.reference = generateOrderReference(now(), random);
      }

      for (const line of input.lines) {
        const product = snapshot.products.find((p) => p.id === line.productId);
        if (!product) continue;
        const variant = line.variantId ? product.variants?.find((v) => v.id === line.variantId) : undefined;
        if (variant) {
          variant.stock -= line.quantity;
          syncStock(product);
        } else {
          product.stock -= line.quantity;
        }
      }

      writeSnapshot(snapshot);
      writeOrders([order, ...orders]);
      return order;
    },

    async customerCodeChannels() {
      // Démonstration : les deux canaux sont simulés, le code est montré à l'écran.
      return { sms: true, email: true };
    },

    async requestCustomerCode(phone: string, channel: CodeChannel = "sms") {
      const key = phoneKey(phone);
      if (key.length < 8) throw new StoreError("UNKNOWN", "Indiquez un numéro de téléphone valide.");
      const accounts = readAccounts();
      const email = accounts.emails?.[key];
      if (channel === "email" && !email) {
        throw new StoreError("UNKNOWN", "Aucune adresse e-mail n’est confirmée sur ce numéro. Demandez le code par SMS.");
      }
      const at = now();
      const recent = (accounts.codes[key]?.issued ?? []).filter((t) => at.getTime() - new Date(t).getTime() < 3600_000);
      if (recent.length >= 3) {
        throw new StoreError("UNKNOWN", "Trois codes ont déjà été demandés cette heure-ci. Réessayez plus tard.");
      }
      const code = String(Math.floor(random() * 1_000_000)).padStart(6, "0");
      accounts.codes[key] = {
        code,
        expiresAt: new Date(at.getTime() + 10 * 60_000).toISOString(),
        attempts: 0,
        issued: [...recent, at.toISOString()],
      };
      writeAccounts(accounts);
      // Démonstration : aucun SMS ni e-mail n'est envoyé, le code est montré à l'écran.
      return { channel: "demonstration" as const, demoCode: code, to: channel === "email" && email ? maskedEmail(email) : undefined };
    },

    async verifyCustomerCode(phone: string, code: string) {
      const key = phoneKey(phone);
      const accounts = readAccounts();
      const entry = accounts.codes[key];
      if (!entry || !entry.code || new Date(entry.expiresAt).getTime() <= now().getTime()) {
        throw new StoreError("INVALID_CODE", "Ce code a expiré. Demandez-en un nouveau.");
      }
      if (entry.attempts >= 5) throw new StoreError("INVALID_CODE", "Trop d’essais. Demandez un nouveau code.");
      if (entry.code !== code.trim()) {
        entry.attempts += 1;
        writeAccounts(accounts);
        const left = Math.max(0, 5 - entry.attempts);
        throw new StoreError("INVALID_CODE", left > 0 ? `Code incorrect. Encore ${left} essai${left > 1 ? "s" : ""}.` : "Trop d’essais. Demandez un nouveau code.");
      }
      entry.code = "";
      const token = newId().replace(/-/g, "") + newId().replace(/-/g, "");
      const expiresAt = new Date(now().getTime() + 30 * 86_400_000).toISOString();
      accounts.sessions[token] = { phoneKey: key, expiresAt };
      writeAccounts(accounts);
      return { token, phoneKey: key, expiresAt };
    },

    async loadCustomerAccount(token: string) {
      const accounts = readAccounts();
      const key = sessionPhone(accounts, token);
      const orders = readOrders()
        .filter((order) => phoneKey(order.customer.phone) === key)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 50);
      return { phoneKey: key, email: accounts.emails?.[key] ?? null, orders, addresses: accounts.addresses[key] ?? [] };
    },

    async saveCustomerAddress(token: string, draft: SavedAddressDraft) {
      const accounts = readAccounts();
      const key = sessionPhone(accounts, token);
      const communes = readSnapshot().zones.filter((z) => z.active).flatMap((z) => z.communes);
      const problem = validateAddress(draft, communes);
      if (problem) throw new StoreError("UNKNOWN", problem);
      const list = accounts.addresses[key] ?? [];
      const fields = { label: draft.label.trim(), commune: draft.commune.trim(), address: draft.address.trim() };
      let saved: SavedAddress;
      if (draft.id) {
        const index = list.findIndex((a) => a.id === draft.id);
        if (index === -1) throw new StoreError("NOT_FOUND", "Adresse introuvable.");
        saved = { ...list[index], ...fields };
        list[index] = saved;
      } else {
        if (list.length >= MAX_ADDRESSES) throw new StoreError("UNKNOWN", `${MAX_ADDRESSES} adresses au plus.`);
        saved = { id: newId(), ...fields };
        list.push(saved);
      }
      accounts.addresses[key] = list;
      writeAccounts(accounts);
      return saved;
    },

    async deleteCustomerAddress(token: string, id: string) {
      const accounts = readAccounts();
      const key = sessionPhone(accounts, token);
      accounts.addresses[key] = (accounts.addresses[key] ?? []).filter((a) => a.id !== id);
      writeAccounts(accounts);
    },

    async signOutCustomer(token: string) {
      const accounts = readAccounts();
      delete accounts.sessions[token];
      writeAccounts(accounts);
    },

    async requestEmailLink(token: string, email: string) {
      const accounts = readAccounts();
      const key = sessionPhone(accounts, token);
      const clean = email.trim().toLowerCase();
      if (!isValidEmail(clean)) throw new StoreError("UNKNOWN", "Indiquez une adresse e-mail valide.");
      const code = String(Math.floor(random() * 1_000_000)).padStart(6, "0");
      accounts.links = { ...accounts.links, [key]: { code, email: clean, expiresAt: new Date(now().getTime() + 10 * 60_000).toISOString(), attempts: 0 } };
      writeAccounts(accounts);
      return { channel: "demonstration" as const, demoCode: code, to: maskedEmail(clean) };
    },

    async confirmCustomerEmail(token: string, code: string) {
      const accounts = readAccounts();
      const key = sessionPhone(accounts, token);
      const entry = accounts.links?.[key];
      if (!entry || !entry.code || new Date(entry.expiresAt).getTime() <= now().getTime()) {
        throw new StoreError("INVALID_CODE", "Ce code a expiré. Demandez-en un nouveau.");
      }
      if (entry.attempts >= 5) throw new StoreError("INVALID_CODE", "Trop d’essais. Demandez un nouveau code.");
      if (entry.code !== code.trim()) {
        entry.attempts += 1;
        writeAccounts(accounts);
        const left = Math.max(0, 5 - entry.attempts);
        throw new StoreError("INVALID_CODE", left > 0 ? `Code incorrect. Encore ${left} essai${left > 1 ? "s" : ""}.` : "Trop d’essais. Demandez un nouveau code.");
      }
      entry.code = "";
      accounts.emails = { ...accounts.emails, [key]: entry.email };
      writeAccounts(accounts);
      return { email: entry.email };
    },

    async previewPromo(code: string, subtotal: Money) {
      const promo = usablePromo(code, subtotal);
      return { code: promo.code, kind: promo.kind, percent: promo.percent, discount: computeDiscount(promo, subtotal) };
    },

    async listPromoCodes() {
      return readPromos();
    },

    async savePromoCode(draft: PromoDraft) {
      const problem = validatePromoDraft(draft);
      if (problem) throw new StoreError("UNKNOWN", problem);
      const promos = readPromos();
      const index = promos.findIndex((p) => p.code === draft.code);
      const saved: PromoCode = {
        ...draft,
        percent: draft.kind === "percent" ? draft.percent : null,
        amount: draft.kind === "amount" ? draft.amount : null,
        note: draft.note.trim(),
        uses: index === -1 ? 0 : promos[index].uses,
      };
      if (index === -1) promos.unshift(saved);
      else promos[index] = saved;
      writePromos(promos);
      return saved;
    },

    async deletePromoCode(code: string) {
      writePromos(readPromos().filter((p) => p.code !== code));
    },

    async notifyChannels() {
      // Démonstration : aucun envoi automatique, l'équipe garde WhatsApp ou SMS depuis son téléphone.
      return { enabled: false, sms: false, email: false };
    },

    async notifyCustomer() {
      throw new StoreError("UNKNOWN", "En démonstration, rien n’est envoyé. Utilisez WhatsApp ou SMS depuis votre téléphone.");
    },

    async preorderInfo() {
      return preorderInfoNow();
    },

    async placePreorder(input: PreorderInput) {
      const stored = readPreorders();
      if (!stored.enabled) throw new StoreError("UNKNOWN", "La précommande n’est pas ouverte pour le moment.");
      const errors = validateCustomer({ ...input.customer });
      if (Object.keys(errors).length > 0) throw new StoreError("INVALID_CUSTOMER", "Vérifiez vos coordonnées.");
      if (!zoneForCommune(readSnapshot().zones, input.customer.commune.trim())) {
        throw new StoreError("UNKNOWN_COMMUNE", "Cette commune n’est pas encore desservie.");
      }
      if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 20) throw new StoreError("UNKNOWN", "Quantité invalide.");
      const product = readSnapshot().products.find((p) => p.id === input.productId);
      const capacity = preorderCapacity()[input.productId];
      if (!product || !capacity) throw new StoreError("UNKNOWN", "Ce produit ne peut pas être précommandé.");
      if (capacity.available < input.quantity) {
        throw new StoreError("UNKNOWN", preorderErrorMessage(`PREORDER_LIMIT:${capacity.available}`) ?? "Quantité trop grande.");
      }
      const total = { usd: Math.round(product.price.usd * input.quantity * 100) / 100, cdf: product.price.cdf * input.quantity };
      const preorder: Preorder = {
        reference: generateOrderReference(now(), random).replace(/^IE-/, "PR-"),
        createdAt: now().toISOString(),
        status: "awaiting_deposit",
        productId: product.id,
        productName: product.name,
        quantity: input.quantity,
        total,
        deposit: depositFor(total, stored.depositPercent),
        depositPercent: stored.depositPercent,
        paymentMethod: input.paymentMethod,
        expectedOn: capacity.expectedOn,
        orderReference: null,
        customer: {
          name: input.customer.name.trim(),
          phone: input.customer.phone.trim(),
          commune: input.customer.commune.trim(),
          address: input.customer.address.trim(),
        },
      };
      writePreorders({ ...stored, list: [preorder, ...stored.list] });
      return preorder;
    },

    async trackPreorder(reference: string, phone: string) {
      const found = findPreorder(readPreorders(), reference);
      return found && phoneKey(found.customer.phone) === phoneKey(phone) && phoneKey(phone).length >= 8 ? found : null;
    },

    async declareDeposit(reference: string, phone: string) {
      const stored = readPreorders();
      const found = findPreorder(stored, reference);
      if (!found || phoneKey(found.customer.phone) !== phoneKey(phone) || found.status !== "awaiting_deposit") {
        throw new StoreError("UNKNOWN", "Cette précommande ne peut pas être mise à jour.");
      }
      found.status = "deposit_declared";
      writePreorders(stored);
      return found;
    },

    async adminPreorders() {
      return readPreorders().list;
    },

    async setPreorderStatus(reference: string, status: "confirmed" | "cancelled", note?: string) {
      const stored = readPreorders();
      const found = findPreorder(stored, reference);
      if (!found) throw new StoreError("NOT_FOUND", "Précommande introuvable.");
      if (found.status === "converted" || found.status === "cancelled") {
        throw new StoreError("UNKNOWN", preorderErrorMessage("PREORDER_LOCKED") ?? "");
      }
      found.status = status;
      if (note?.trim()) found.adminNote = note.trim();
      writePreorders(stored);
      return found;
    },

    async convertPreorder(reference: string) {
      const stored = readPreorders();
      const found = findPreorder(stored, reference);
      if (!found) throw new StoreError("NOT_FOUND", "Précommande introuvable.");
      if (found.status !== "confirmed") throw new StoreError("UNKNOWN", preorderErrorMessage("PREORDER_NOT_CONFIRMED") ?? "");
      const order = await this.placeOrder({
        customer: found.customer,
        lines: [{ productId: found.productId, quantity: found.quantity }],
        paymentMethod: found.paymentMethod,
      });
      const rest = { usd: Math.round((order.totals.usd - found.deposit.usd) * 100) / 100, cdf: order.totals.cdf - found.deposit.cdf };
      const updated = await this.setOrderStatus(
        order.reference,
        "preparing",
        `Précommande ${found.reference} : acompte de ${found.deposit.usd} USD (${found.deposit.cdf} FC) reçu. Reste à payer : ${rest.usd} USD (${rest.cdf} FC), livraison comprise.`,
      );
      const after = readPreorders();
      const again = findPreorder(after, reference);
      if (again) {
        again.status = "converted";
        again.orderReference = order.reference;
        writePreorders(after);
      }
      return updated;
    },

    async savePreorderSettings(enabled: boolean, depositPercent: number) {
      if (!Number.isInteger(depositPercent) || depositPercent < 10 || depositPercent > 100) {
        throw new StoreError("UNKNOWN", "L’acompte va de 10 à 100 %.");
      }
      writePreorders({ ...readPreorders(), enabled, depositPercent });
      return preorderInfoNow();
    },

    async reviewSummaries() {
      const result: Record<string, ReviewSummary> = {};
      const byProduct = new Map<string, number[]>();
      for (const review of readReviews().filter((r) => r.status === "published")) {
        byProduct.set(review.productId, [...(byProduct.get(review.productId) ?? []), review.rating]);
      }
      for (const [id, ratings] of byProduct) result[id] = summarize(ratings);
      return result;
    },

    async productReviews(productId: string) {
      const shown = readReviews()
        .filter((r) => r.productId === productId && r.status === "published")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return {
        ...summarize(shown.map((r) => r.rating)),
        reviews: shown.slice(0, 20).map(({ rating, body, author, createdAt }) => ({ rating, body, author, createdAt })),
      };
    },

    async reviewableProducts(reference: string, phone: string) {
      const order = deliveredOrder(reference, phone);
      if (!order || order.status !== "delivered") return [];
      const done = new Set(readReviews().filter((r) => r.reference === order.reference).map((r) => r.productId));
      const seen = new Map<string, string>();
      for (const item of order.items) {
        if (!done.has(item.productId) && !seen.has(item.productId)) seen.set(item.productId, item.name.split(" — ")[0]);
      }
      return [...seen].map(([productId, name]) => ({ productId, name })).sort((a, b) => a.name.localeCompare(b.name, "fr"));
    },

    async submitReview(input: ReviewInput) {
      const problem = validateReview(input);
      if (problem) throw new StoreError("UNKNOWN", problem);
      const order = deliveredOrder(input.reference, input.phone);
      if (!order) throw new StoreError("NOT_FOUND", "Commande introuvable. Vérifiez la référence et le numéro.");
      if (order.status !== "delivered") throw new StoreError("UNKNOWN", "Vous pourrez donner votre avis une fois la commande livrée.");
      const item = order.items.find((i) => i.productId === input.productId);
      if (!item) throw new StoreError("UNKNOWN", "Ce produit ne fait pas partie de la commande.");
      const reviews = readReviews();
      if (reviews.some((r) => r.reference === order.reference && r.productId === input.productId)) {
        throw new StoreError("UNKNOWN", "Vous avez déjà donné votre avis sur ce produit. Merci !");
      }
      reviews.unshift({
        id: newId(),
        productId: input.productId,
        productName: item.name.split(" — ")[0],
        reference: order.reference,
        phoneKey: phoneKey(order.customer.phone),
        rating: input.rating,
        body: input.body.trim(),
        author: reviewAuthor(order.customer.name),
        status: "pending",
        createdAt: now().toISOString(),
      });
      writeReviews(reviews);
    },

    async adminReviews(status?: ReviewStatus) {
      return readReviews()
        .filter((r) => !status || r.status === status)
        .map((review) => {
          const { phoneKey: _hidden, ...visible } = review;
          void _hidden;
          return visible;
        });
    },

    async moderateReview(id: string, status: ReviewStatus) {
      const reviews = readReviews();
      const review = reviews.find((r) => r.id === id);
      if (!review) throw new StoreError("NOT_FOUND", "Avis introuvable.");
      review.status = status;
      writeReviews(reviews);
    },

    async removeCustomerEmail(token: string) {
      const accounts = readAccounts();
      const key = sessionPhone(accounts, token);
      if (accounts.emails) delete accounts.emails[key];
      writeAccounts(accounts);
    },

    async trackOrder(reference, phone) {
      const key = phoneKey(phone);
      if (key.length < 8) return null;
      const orders = readOrders();
      const index = findOrderIndex(orders, reference);
      if (index === -1) return null;
      return phoneKey(orders[index].customer.phone) === key ? orders[index] : null;
    },

    async declarePayment(reference, phone) {
      const orders = readOrders();
      const index = findOrderIndex(orders, reference);
      const order = orders[index];
      if (
        !order ||
        phoneKey(order.customer.phone) !== phoneKey(phone) ||
        order.status !== "pending_payment" ||
        order.paymentMethod === "cash" ||
        order.paymentMethod === "card"
      ) {
        throw new StoreError("NOT_FOUND", "Cette commande ne peut pas être modifiée.");
      }
      const updated: Order = { ...order, status: "awaiting_confirmation" };
      orders[index] = updated;
      writeOrders(orders);
      return updated;
    },

    async getSession(): Promise<AdminSession> {
      return { ...LOCAL_SESSION };
    },

    async signIn() {
      return { ...LOCAL_SESSION };
    },

    async signUp() {
      return { needsConfirmation: false };
    },

    async signInWithGoogle() {
      throw new StoreError("UNKNOWN", LOCAL_ONLY);
    },

    async sendSignInLink() {
      throw new StoreError("UNKNOWN", LOCAL_ONLY);
    },

    async listTeam(): Promise<TeamMember[]> {
      return [{ email: LOCAL_SESSION.email, role: "owner", confirmed: true }];
    },

    async addTeamMember(): Promise<TeamMember[]> {
      throw new StoreError("UNKNOWN", LOCAL_ONLY);
    },

    async removeTeamMember(): Promise<TeamMember[]> {
      throw new StoreError("UNKNOWN", LOCAL_ONLY);
    },

    async signOut() {
      // Rien à faire en démonstration locale.
    },

    async startSecondFactor(): Promise<SecondFactorEnrollment> {
      throw new StoreError("UNKNOWN", LOCAL_ONLY);
    },

    async verifySecondFactor(): Promise<AdminSession | null> {
      throw new StoreError("UNKNOWN", LOCAL_ONLY);
    },

    async listOrders() {
      releaseExpiredOrders();
      return readOrders();
    },

    async setOrderStatus(reference: string, status: OrderStatus, note?: string) {
      const orders = readOrders();
      const index = findOrderIndex(orders, reference);
      const order = orders[index];
      if (!order) throw new StoreError("NOT_FOUND", "Commande introuvable.");
      if (order.status === "cancelled" && status !== "cancelled") {
        throw new StoreError("UNKNOWN", "Une commande annulée ne peut plus changer de statut.");
      }
      if (status === "cancelled" && order.status !== "cancelled") {
        const snapshot = readSnapshot();
        restock(snapshot, order);
        writeSnapshot(snapshot);
      }
      const updated: Order = {
        ...order,
        status,
        adminNote: note?.trim() ? note.trim() : order.adminNote,
      };
      orders[index] = updated;
      writeOrders(orders);
      return updated;
    },

    async saveProduct(draft: ProductDraft): Promise<Product> {
      const snapshot = readSnapshot();
      const slug = slugify(draft.slug || draft.name);
      if (!slug) throw new StoreError("UNKNOWN", "Indiquez un nom de produit.");
      const clash = snapshot.products.find((p) => p.slug === slug && p.id !== draft.id);
      if (clash) throw new StoreError("UNKNOWN", "Un autre produit utilise déjà ce lien.");

      if (draft.id) {
        const index = snapshot.products.findIndex((p) => p.id === draft.id);
        if (index === -1) throw new StoreError("NOT_FOUND", "Produit introuvable.");
        const updated: Product = {
          ...snapshot.products[index],
          slug,
          name: draft.name.trim(),
          category: draft.category,
          description: draft.description.trim(),
          price: { ...draft.price },
          active: draft.active,
          imageUrl: draft.imageUrl || undefined,
          tone: { ...draft.tone },
          demo: draft.demo,
        };
        snapshot.products[index] = updated;
        writeSnapshot(snapshot);
        return updated;
      }

      const created: Product = {
        id: `loc-${Math.floor(random() * 36 ** 6).toString(36)}`,
        slug,
        name: draft.name.trim(),
        category: draft.category,
        description: draft.description.trim(),
        price: { ...draft.price },
        stock: Math.max(0, Math.floor(draft.initialStock ?? 0)),
        active: draft.active,
        imageUrl: draft.imageUrl || undefined,
        tone: { ...draft.tone },
        demo: draft.demo,
      };
      snapshot.products.push(created);
      writeSnapshot(snapshot);
      return created;
    },

    async adjustStock(productId: string, delta: number, reason: StockReason) {
      if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000) {
        throw new StoreError("UNKNOWN", "Quantité invalide.");
      }
      if (reason !== "restock" && reason !== "correction") {
        throw new StoreError("UNKNOWN", "Motif invalide.");
      }
      const snapshot = readSnapshot();
      const product = snapshot.products.find((p) => p.id === productId);
      if (!product) throw new StoreError("NOT_FOUND", "Produit introuvable.");
      if (hasVariants(product)) {
        throw new StoreError("UNKNOWN", "Ce produit a des tailles ou des couleurs : réglez le stock de chacune.");
      }
      if (product.stock + delta < 0) {
        throw new StoreError("UNKNOWN", "Le stock ne peut pas devenir négatif.");
      }
      product.stock += delta;
      writeSnapshot(snapshot);
      return product.stock;
    },

    async listAuditLog() {
      return [];
    },

    async logAdminSignIn() {
      // Démonstration locale : pas de journal (il fonctionne avec la base en ligne).
    },

    async saveVariant(productId: string, draft: VariantDraft) {
      const label = draft.label.trim();
      if (label.length < 1 || label.length > 60) throw new StoreError("UNKNOWN", "Donnez un libellé (60 caractères au plus).");
      const snapshot = readSnapshot();
      const product = snapshot.products.find((p) => p.id === productId);
      if (!product) throw new StoreError("NOT_FOUND", "Produit introuvable.");
      const variants = product.variants ?? [];
      if (variants.some((v) => v.label.toLowerCase() === label.toLowerCase() && v.id !== draft.id)) {
        throw new StoreError("UNKNOWN", "Ce produit a déjà une variante avec ce libellé.");
      }
      const fields = {
        label,
        size: draft.size?.trim() || undefined,
        color: draft.color?.trim() || undefined,
        sort: draft.sort,
        active: draft.active,
      };
      let saved: ProductVariant;
      if (draft.id) {
        const index = variants.findIndex((v) => v.id === draft.id);
        if (index === -1) throw new StoreError("NOT_FOUND", "Variante introuvable.");
        saved = { ...variants[index], ...fields };
        variants[index] = saved;
      } else {
        let n = variants.length + 1;
        while (variants.some((v) => v.id === `${product.id}-v${n}`)) n += 1;
        saved = { id: `${product.id}-v${n}`, stock: 0, ...fields };
        variants.push(saved);
      }
      product.variants = variants;
      syncStock(product);
      writeSnapshot(snapshot);
      return saved;
    },

    async adjustVariantStock(variantId: string, delta: number, reason: StockReason) {
      if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000) {
        throw new StoreError("UNKNOWN", "Quantité invalide.");
      }
      if (reason !== "restock" && reason !== "correction") {
        throw new StoreError("UNKNOWN", "Motif invalide.");
      }
      const snapshot = readSnapshot();
      const product = snapshot.products.find((p) => p.variants?.some((v) => v.id === variantId));
      const variant = product?.variants?.find((v) => v.id === variantId);
      if (!product || !variant) throw new StoreError("NOT_FOUND", "Variante introuvable.");
      if (variant.stock + delta < 0) throw new StoreError("UNKNOWN", "Le stock ne peut pas devenir négatif.");
      variant.stock += delta;
      syncStock(product);
      writeSnapshot(snapshot);
      return variant.stock;
    },

    async uploadImage(file: Blob) {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
      return `data:${file.type || "image/jpeg"};base64,${btoa(binary)}`;
    },

    async saveZone(zone: DeliveryZone) {
      const snapshot = readSnapshot();
      const index = snapshot.zones.findIndex((z) => z.id === zone.id);
      if (index === -1) throw new StoreError("NOT_FOUND", "Zone introuvable.");
      snapshot.zones[index] = { ...zone, communes: [...zone.communes], fee: { ...zone.fee } };
      writeSnapshot(snapshot);
      return snapshot.zones[index];
    },

    async saveSettings(settings: StoreSettings) {
      const snapshot = readSnapshot();
      snapshot.settings = { ...settings, mobileMoney: { ...settings.mobileMoney } };
      writeSnapshot(snapshot);
      return snapshot.settings;
    },

    async listPurchases() {
      return readPurchases();
    },

    async savePurchase(draft: PurchaseDraft) {
      const errors = validatePurchase(draft);
      if (errors.length > 0) throw new StoreError("UNKNOWN", errors[0]);
      const snapshot = readSnapshot();
      for (const line of draft.lines) {
        if (line.productId && !snapshot.products.some((p) => p.id === line.productId)) {
          throw new StoreError("NOT_FOUND", "Produit introuvable.");
        }
      }
      const purchases = readPurchases();
      let supplierName = draft.supplier.trim();
      const supplierId = draft.supplierId || null;
      if (supplierId) {
        const supplier = readSuppliers().find((s) => s.id === supplierId);
        if (!supplier) throw new StoreError("NOT_FOUND", "Fournisseur introuvable.");
        supplierName = supplier.name;
      }
      const fields = {
        supplier: supplierName,
        supplierId,
        shipping: draft.shipping ? { ...draft.shipping } : undefined,
        orderedOn: draft.orderedOn,
        shippingUsd: draft.shippingUsd,
        customsUsd: draft.customsUsd,
        otherUsd: draft.otherUsd,
        notes: draft.notes.trim(),
        lines: draft.lines.map((l) => ({ ...l, label: l.label.trim() })),
      };
      if (draft.reference) {
        const index = purchases.findIndex((p) => p.reference === draft.reference);
        if (index === -1) throw new StoreError("NOT_FOUND", "Achat introuvable.");
        if (!isPurchaseEditable(purchases[index].status)) {
          throw new StoreError("UNKNOWN", "Cet achat est arrivé ou annulé : il ne peut plus être modifié.");
        }
        purchases[index] = { ...purchases[index], ...fields };
        writePurchases(purchases);
        return purchases[index];
      }
      let reference = generatePurchaseReference(now(), random);
      while (purchases.some((p) => p.reference === reference)) reference = generatePurchaseReference(now(), random);
      const created: Purchase = {
        ...fields,
        reference,
        status: "draft",
        createdAt: now().toISOString(),
        receivedAt: null,
      };
      writePurchases([created, ...purchases]);
      return created;
    },

    async setPurchaseStatus(reference: string, status: PurchaseStatus) {
      const purchases = readPurchases();
      const index = purchases.findIndex((p) => p.reference === reference);
      if (index === -1) throw new StoreError("NOT_FOUND", "Achat introuvable.");
      const purchase = purchases[index];
      if (!isPurchaseEditable(purchase.status)) {
        throw new StoreError("UNKNOWN", "Cet achat est arrivé ou annulé : il ne peut plus être modifié.");
      }
      if (!canMoveTo(purchase.status, status)) {
        throw new StoreError("UNKNOWN", "Un achat ne peut pas revenir à une étape précédente.");
      }
      if (status === "received") {
        const snapshot = readSnapshot();
        for (const line of purchase.lines) {
          const product = snapshot.products.find((p) => p.id === line.productId);
          if (product) product.stock += line.quantity;
        }
        writeSnapshot(snapshot);
      }
      purchases[index] = {
        ...purchase,
        status,
        receivedAt: status === "received" ? now().toISOString() : purchase.receivedAt,
      };
      writePurchases(purchases);
      return purchases[index];
    },

    async listSuppliers() {
      return readSuppliers().sort((a, b) => a.name.localeCompare(b.name, "fr"));
    },

    async saveSupplier(draft: SupplierDraft) {
      const errors = validateSupplier(draft);
      if (errors.length > 0) throw new StoreError("UNKNOWN", errors[0]);
      const suppliers = readSuppliers();
      const fields = {
        name: draft.name.trim(),
        country: draft.country.trim() || "Chine",
        city: draft.city.trim(),
        contactName: draft.contactName.trim(),
        phone: draft.phone.trim(),
        wechat: draft.wechat.trim(),
        email: draft.email.trim().toLowerCase(),
        website: draft.website.trim(),
        products: draft.products.trim(),
        paymentTerms: draft.paymentTerms.trim(),
        notes: draft.notes.trim(),
        active: draft.active,
      };
      if (draft.id) {
        const index = suppliers.findIndex((s) => s.id === draft.id);
        if (index === -1) throw new StoreError("NOT_FOUND", "Fournisseur introuvable.");
        suppliers[index] = { ...suppliers[index], ...fields };
        writeSuppliers(suppliers);
        // Le nom affiché des achats en cours suit la fiche.
        const purchases = readPurchases().map((p) =>
          p.supplierId === draft.id && isPurchaseEditable(p.status) ? { ...p, supplier: fields.name } : p,
        );
        writePurchases(purchases);
        return suppliers[index];
      }
      const created: Supplier = { id: newId(), ...fields };
      writeSuppliers([...suppliers, created]);
      return created;
    },

    async listSupplierMessages(supplierId: string) {
      return readMessages()
        .filter((m) => m.supplierId === supplierId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    async addSupplierMessage(draft: SupplierMessageDraft) {
      const errors = validateSupplierMessage(draft);
      if (errors.length > 0) throw new StoreError("UNKNOWN", errors[0]);
      if (!readSuppliers().some((s) => s.id === draft.supplierId)) {
        throw new StoreError("NOT_FOUND", "Fournisseur introuvable.");
      }
      const message: SupplierMessage = {
        id: newId(),
        supplierId: draft.supplierId,
        direction: draft.direction,
        channel: draft.channel,
        body: draft.body.trim(),
        createdBy: LOCAL_SESSION.email,
        createdAt: now().toISOString(),
      };
      writeMessages([...readMessages(), message]);
      return message;
    },

    async savePromoSlide(draft: PromoSlideDraft) {
      const errors = validateSlide(draft);
      if (errors.length > 0) throw new StoreError("UNKNOWN", errors[0]);
      const snapshot = readSnapshot();
      const slides = snapshot.slides ?? [];
      if (draft.productId && !snapshot.products.some((p) => p.id === draft.productId)) {
        throw new StoreError("NOT_FOUND", "Produit introuvable.");
      }
      const fields = {
        title: draft.title.trim(),
        subtitle: draft.subtitle.trim(),
        imageUrl: draft.imageUrl || null,
        productId: draft.productId || null,
        position: Math.max(0, Math.floor(draft.position)),
        active: draft.active,
      };
      let saved: PromoSlide;
      if (draft.id) {
        const index = slides.findIndex((s) => s.id === draft.id);
        if (index === -1) throw new StoreError("NOT_FOUND", "Affiche introuvable.");
        saved = { ...slides[index], ...fields };
        slides[index] = saved;
      } else {
        saved = { id: newId(), ...fields };
        slides.push(saved);
      }
      writeSnapshot({ ...snapshot, slides });
      return saved;
    },

    async deletePromoSlide(id: string) {
      const snapshot = readSnapshot();
      writeSnapshot({ ...snapshot, slides: (snapshot.slides ?? []).filter((s) => s.id !== id) });
    },

    async openChat(input: ChatStartInput) {
      const errors = validateChatStart(input);
      const first = Object.values(errors)[0];
      if (first) throw new StoreError("UNKNOWN", first);
      const chat = readChat();
      const at = now().toISOString();
      const token = Array.from({ length: 48 }, () => Math.floor(random() * 16).toString(16)).join("");
      const body = input.body.trim();
      const thread: LocalChatThread = {
        id: newId(),
        token,
        customerName: input.name.trim(),
        customerPhone: input.phone.trim(),
        status: "open",
        shopUnread: 1,
        customerUnread: 0,
        lastMessageAt: at,
        lastPreview: chatPreview(body),
        createdAt: at,
      };
      const message: ChatMessage = { id: newId(), threadId: thread.id, sender: "customer", body, createdAt: at };
      const next = { threads: [...chat.threads, thread], messages: [...chat.messages, message] };
      writeChat(next);
      return { token, ...customerView(next, thread) };
    },

    async customerChat(token: string) {
      const chat = readChat();
      const thread = chat.threads.find((t) => t.token === token);
      if (!thread) return null;
      thread.customerUnread = 0;
      writeChat(chat);
      return customerView(chat, thread);
    },

    async customerSendChat(token: string, body: string) {
      const error = validateChatBody(body);
      if (error) throw new StoreError("UNKNOWN", error);
      const chat = readChat();
      const thread = chat.threads.find((t) => t.token === token);
      if (!thread) throw new StoreError("NOT_FOUND", "Discussion introuvable.");
      const message: ChatMessage = {
        id: newId(),
        threadId: thread.id,
        sender: "customer",
        body: body.trim(),
        createdAt: now().toISOString(),
      };
      Object.assign(thread, {
        status: "open",
        shopUnread: thread.shopUnread + 1,
        lastMessageAt: message.createdAt,
        lastPreview: chatPreview(message.body),
      });
      writeChat({ threads: chat.threads, messages: [...chat.messages, message] });
      return message;
    },

    async listChatThreads() {
      return readChat().threads.map(publicThread);
    },

    async listChatMessages(threadId: string) {
      const chat = readChat();
      const thread = chat.threads.find((t) => t.id === threadId);
      if (!thread) throw new StoreError("NOT_FOUND", "Discussion introuvable.");
      thread.shopUnread = 0;
      writeChat(chat);
      return chat.messages.filter((m) => m.threadId === threadId).slice(-500);
    },

    async replyChat(threadId: string, body: string) {
      const error = validateChatBody(body);
      if (error) throw new StoreError("UNKNOWN", error);
      const chat = readChat();
      const thread = chat.threads.find((t) => t.id === threadId);
      if (!thread) throw new StoreError("NOT_FOUND", "Discussion introuvable.");
      const message: ChatMessage = {
        id: newId(),
        threadId,
        sender: "shop",
        body: body.trim(),
        createdAt: now().toISOString(),
      };
      Object.assign(thread, {
        shopUnread: 0,
        customerUnread: thread.customerUnread + 1,
        lastMessageAt: message.createdAt,
        lastPreview: chatPreview(message.body),
      });
      writeChat({ threads: chat.threads, messages: [...chat.messages, message] });
      return message;
    },

    async setChatStatus(threadId: string, status: ChatStatus) {
      const chat = readChat();
      const thread = chat.threads.find((t) => t.id === threadId);
      if (!thread) throw new StoreError("NOT_FOUND", "Discussion introuvable.");
      thread.status = status;
      writeChat(chat);
    },

    async startDelivery(reference: string, courierName: string): Promise<StartedDelivery> {
      const nameError = validateCourierName(courierName);
      if (nameError) throw new StoreError("UNKNOWN", nameError);
      const orders = readOrders();
      const index = findOrderIndex(orders, reference);
      const order = orders[index];
      if (!order || order.status === "cancelled" || order.status === "delivered") {
        throw new StoreError("NOT_FOUND", "Cette commande est introuvable ou ne peut plus être modifiée.");
      }
      if (
        order.paymentMethod !== "cash" &&
        (order.status === "pending_payment" || order.status === "awaiting_confirmation")
      ) {
        throw new StoreError("UNKNOWN", "Cette commande mobile money n’est pas encore payée : confirmez le paiement d’abord.");
      }
      const token = Array.from({ length: 64 }, () => Math.floor(random() * 16).toString(16)).join("");
      const delivery: LocalDelivery = {
        reference: order.reference,
        token,
        status: "active",
        courierName: courierName.trim(),
        startedAt: now().toISOString(),
        endedAt: null,
        position: null,
      };
      writeDeliveries([...readDeliveries().filter((d) => d.reference !== order.reference), delivery]);
      if (order.status !== "shipped") {
        orders[index] = { ...order, status: "shipped" };
        writeOrders(orders);
      }
      return { token, delivery: tracking(delivery) };
    },

    async stopDelivery(reference: string) {
      const list = readDeliveries();
      const delivery = list.find((d) => d.reference === reference.trim().toUpperCase() && d.status === "active");
      if (!delivery) return;
      delivery.status = "stopped";
      delivery.endedAt = now().toISOString();
      delivery.position = null;
      writeDeliveries(list);
    },

    async listDeliveries() {
      const result: Record<string, DeliveryTracking> = {};
      for (const delivery of readDeliveries()) result[delivery.reference] = tracking(delivery);
      return result;
    },

    async courierView(token: string): Promise<CourierView | null> {
      const delivery = readDeliveries().find((d) => d.token === token);
      if (!delivery) return null;
      const order = readOrders().find((o) => o.reference === delivery.reference);
      if (!order) return null;
      return {
        reference: order.reference,
        customerName: order.customer.name,
        customerPhone: order.customer.phone,
        commune: order.customer.commune,
        address: order.customer.address,
        notes: order.customer.notes ?? null,
        paymentMethod: order.paymentMethod,
        orderStatus: order.status,
        totals: { usd: order.totals.usd, cdf: order.totals.cdf },
        delivery: tracking(delivery),
      };
    },

    async courierPing(token: string, position) {
      if (!isValidPosition(position.lat, position.lng)) {
        throw new StoreError("UNKNOWN", "Position du téléphone invalide.");
      }
      const list = readDeliveries();
      const delivery = list.find((d) => d.token === token);
      if (!delivery || delivery.status !== "active") throw new StoreError("NOT_FOUND", "Cette livraison est terminée.");
      delivery.position = {
        lat: position.lat,
        lng: position.lng,
        accuracy: Math.max(0, position.accuracy || 0),
        at: now().toISOString(),
      };
      writeDeliveries(list);
      return tracking(delivery);
    },

    async courierFinish(token: string) {
      const list = readDeliveries();
      const delivery = list.find((d) => d.token === token && d.status === "active");
      if (!delivery) throw new StoreError("NOT_FOUND", "Cette livraison est terminée.");
      delivery.status = "done";
      delivery.endedAt = now().toISOString();
      delivery.position = null;
      writeDeliveries(list);
      const orders = readOrders();
      const index = findOrderIndex(orders, delivery.reference);
      if (orders[index]?.status === "shipped") {
        orders[index] = { ...orders[index], status: "delivered" };
        writeOrders(orders);
      }
      return tracking(delivery);
    },

    async trackDelivery(reference: string, phone: string) {
      const order = readOrders().find((o) => o.reference === reference.trim().toUpperCase());
      if (!order || phoneKey(order.customer.phone) !== phoneKey(phone) || phoneKey(phone).length < 8) return null;
      const delivery = readDeliveries().find((d) => d.reference === order.reference);
      return delivery ? tracking(delivery) : null;
    },
  };

  return backend;
}
