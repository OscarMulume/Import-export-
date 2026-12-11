import type { Product } from "../catalogue";
import type { CartLine } from "../cart";
import type { Money } from "../money";
import type { Order, OrderCustomer, OrderStatus } from "../order";
import type { PaymentMethodId } from "../payment";
import type { Purchase, PurchaseDraft, PurchaseStatus } from "../purchases";

export type DeliveryZone = {
  id: string;
  name: string;
  communes: string[];
  fee: Money;
  eta: string;
  active: boolean;
  demo: boolean;
};

export type MobileMoneyId = "mpesa" | "airtel" | "orange" | "afrimoney";

export type StoreSettings = {
  shopName: string;
  demoMode: boolean;
  cashOnDelivery: boolean;
  contactPhone: string;
  whatsappNumber: string;
  mobileMoney: Record<MobileMoneyId, string>;
  /** Taux indicatif utilisé par l'administration pour proposer un prix en FC. */
  exchangeRateCdf: number;
};

export type StoreSnapshot = {
  products: Product[];
  zones: DeliveryZone[];
  settings: StoreSettings;
};

export type PlaceOrderInput = {
  customer: OrderCustomer;
  lines: CartLine[];
  paymentMethod: PaymentMethodId;
};

export type AdminSession = {
  email: string;
  isAdmin: boolean;
};

export type ProductDraft = {
  id?: string;
  slug: string;
  name: string;
  category: Product["category"];
  description: string;
  price: Money;
  active: boolean;
  imageUrl?: string;
  tone: { from: string; to: string };
  demo: boolean;
  /** Stock initial, seulement à la création. */
  initialStock?: number;
};

export type StockReason = "restock" | "correction";

export type StoreErrorCode =
  | "INVALID_CUSTOMER"
  | "UNKNOWN_COMMUNE"
  | "EMPTY_CART"
  | "OUT_OF_STOCK"
  | "PRODUCT_UNAVAILABLE"
  | "CASH_DISABLED"
  | "TOO_MANY_ORDERS"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "NETWORK"
  | "UNKNOWN";

export class StoreError extends Error {
  constructor(
    public readonly code: StoreErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "StoreError";
  }
}

/**
 * Une seule interface pour deux modes :
 *  - « local » : démonstration dans le navigateur (aucune donnée envoyée) ;
 *  - « supabase » : vraie base partagée (commandes, stock, administration).
 */
export interface StoreBackend {
  readonly kind: "local" | "supabase";
  loadSnapshot(): Promise<StoreSnapshot>;
  placeOrder(input: PlaceOrderInput): Promise<Order>;
  trackOrder(reference: string, phone: string): Promise<Order | null>;
  declarePayment(reference: string, phone: string): Promise<Order>;

  getSession(): Promise<AdminSession | null>;
  signIn(email: string, password: string): Promise<AdminSession>;
  signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }>;
  signOut(): Promise<void>;

  listOrders(): Promise<Order[]>;
  setOrderStatus(reference: string, status: OrderStatus, note?: string): Promise<Order>;
  saveProduct(draft: ProductDraft): Promise<Product>;
  adjustStock(productId: string, delta: number, reason: StockReason, note?: string): Promise<number>;
  uploadImage(file: Blob, slug: string): Promise<string>;
  saveZone(zone: DeliveryZone): Promise<DeliveryZone>;
  saveSettings(settings: StoreSettings): Promise<StoreSettings>;

  listPurchases(): Promise<Purchase[]>;
  savePurchase(draft: PurchaseDraft): Promise<Purchase>;
  setPurchaseStatus(reference: string, status: PurchaseStatus): Promise<Purchase>;
}
