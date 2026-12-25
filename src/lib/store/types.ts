import type { Product, ProductVariant } from "../catalogue";
import type { ChatMessage, ChatStartInput, ChatStatus, ChatThread, CustomerChat, OpenedChat } from "../chat";
import type { CartLine } from "../cart";
import type {
  CodeChannel,
  CodeChannels,
  CodeRequest,
  CustomerAccount,
  CustomerSession,
  SavedAddress,
  SavedAddressDraft,
} from "../customer-account";
import type { Preorder, PreorderInfo, PreorderInput } from "../preorder";
import type { PromoCode, PromoDraft, PromoPreview } from "../promo-codes";
import type { AdminReview, ProductReviews, ReviewableProduct, ReviewInput, ReviewStatus, ReviewSummary } from "../reviews";
import type { CourierView, DeliveryPosition, DeliveryTracking, StartedDelivery } from "../delivery";
import type { Money } from "../money";
import type { Order, OrderCustomer, OrderStatus } from "../order";
import type { PaymentMethodId } from "../payment";
import type { PromoSlide, PromoSlideDraft } from "../promo";
import type {
  Purchase,
  PurchaseDraft,
  PurchaseStatus,
  Supplier,
  SupplierDraft,
  SupplierMessage,
  SupplierMessageDraft,
} from "../purchases";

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

/** Agrégateur de paiement mobile money en ligne ; "none" = paiement manuel seulement. */
export type PaymentGatewayId = "none" | "pawapay" | "flexpay";

export type StoreSettings = {
  shopName: string;
  demoMode: boolean;
  cashOnDelivery: boolean;
  contactPhone: string;
  whatsappNumber: string;
  mobileMoney: Record<MobileMoneyId, string>;
  /** Taux indicatif utilisé par l'administration pour proposer un prix en FC. */
  exchangeRateCdf: number;
  /** Paiement mobile money en ligne (réservé au propriétaire ; coupé par défaut). */
  onlinePayment: boolean;
  paymentGateway: PaymentGatewayId;
  /**
   * Délai (heures) après lequel une commande mobile money non payée libère son stock.
   * `null` : la base en ligne n'a pas encore la colonne (migration non appliquée).
   */
  unpaidReleaseHours: number | null;
};

export type StoreSnapshot = {
  products: Product[];
  zones: DeliveryZone[];
  settings: StoreSettings;
  /** Carrousel de la page d'accueil (absent des anciennes sauvegardes du navigateur). */
  slides?: PromoSlide[];
};

export type NotifyChannels = { enabled: boolean; sms: boolean; email: boolean };

export type NotifyChannelResult = { sent: boolean; to?: string; reason?: "ALREADY_SENT" | "SEND_FAILED" };

export type NotifyResult = { sms?: NotifyChannelResult; email?: NotifyChannelResult };

export type PlaceOrderInput = {
  customer: OrderCustomer;
  lines: CartLine[];
  paymentMethod: PaymentMethodId;
  /** Code promo tapé par le client ; la base recalcule la réduction. */
  promoCode?: string;
};

export type AdminRole = "owner" | "admin";

export type AdminSession = {
  email: string;
  isAdmin: boolean;
  /** null = pas dans l'équipe, ou adresse pas encore confirmée. */
  role: AdminRole | null;
  emailConfirmed: boolean;
  /**
   * Double authentification (code d'une application) : « off » pas activée, « on » activée et validée pour
   * cette session, « pending » activée mais le code reste à saisir. Absent = inconnu (démonstration).
   */
  secondFactor?: "off" | "on" | "pending";
};

export type SecondFactorEnrollment = {
  factorId: string;
  /** Image du QR code (data URL SVG) à scanner avec l'application d'authentification. */
  qrCode: string;
  /** Clé à saisir à la main si le scan est impossible. */
  secret: string;
};

export type TeamMember = {
  email: string;
  role: AdminRole;
  /** L'adresse a été confirmée (lien reçu par e-mail ou connexion Google). */
  confirmed: boolean;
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

/** Taille / couleur à créer ou modifier (le stock se règle à part, avec adjustVariantStock). */
export type VariantDraft = {
  id?: string;
  label: string;
  size?: string;
  color?: string;
  sort: number;
  active: boolean;
};

/** Une ligne du journal des actions (traçabilité), lue par le propriétaire. */
export type AuditEntry = {
  id: number;
  at: string;
  actor: string;
  action: "insert" | "update" | "delete" | "sign_in";
  entity: string;
  entityId: string | null;
  changes: Record<string, { avant: string | null; apres: string | null }>;
};

export type StoreErrorCode =
  | "INVALID_CUSTOMER"
  | "UNKNOWN_COMMUNE"
  | "EMPTY_CART"
  | "OUT_OF_STOCK"
  | "PRODUCT_UNAVAILABLE"
  | "VARIANT_REQUIRED"
  | "LOGIN_UNAVAILABLE"
  | "INVALID_CODE"
  | "SESSION_EXPIRED"
  | "CASH_DISABLED"
  | "TOO_MANY_ORDERS"
  | "TOO_MANY_MESSAGES"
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

  /** Comptes clients sans mot de passe (code par SMS / WhatsApp). */
  /** Canaux ouverts pour recevoir un code (SMS, e-mail). */
  customerCodeChannels(): Promise<CodeChannels>;
  requestCustomerCode(phone: string, channel?: CodeChannel): Promise<CodeRequest>;
  verifyCustomerCode(phone: string, code: string): Promise<CustomerSession>;
  loadCustomerAccount(token: string): Promise<CustomerAccount>;
  saveCustomerAddress(token: string, draft: SavedAddressDraft): Promise<SavedAddress>;
  deleteCustomerAddress(token: string, id: string): Promise<void>;
  signOutCustomer(token: string): Promise<void>;
  /** Envoie un code à une nouvelle adresse e-mail du client connecté. */
  requestEmailLink(token: string, email: string): Promise<CodeRequest>;
  confirmCustomerEmail(token: string, code: string): Promise<{ email: string }>;
  removeCustomerEmail(token: string): Promise<void>;

  /** Vérifie un code promo pour ce sous-total (aperçu) ; lève une erreur claire s'il n'est pas valable. */
  previewPromo(code: string, subtotal: Money): Promise<PromoPreview>;
  listPromoCodes(): Promise<PromoCode[]>;
  savePromoCode(draft: PromoDraft): Promise<PromoCode>;
  deletePromoCode(code: string): Promise<void>;

  /** Envoi automatique du suivi au client (SMS, e-mail) : canaux ouverts, éteints par défaut. */
  notifyChannels(): Promise<NotifyChannels>;
  /** Envoie au client le message de l'étape de sa commande (jamais deux fois le même). */
  notifyCustomer(reference: string): Promise<NotifyResult>;

  /** Précommande : ouverte ou non, acompte, produits en arrivage (fermée par défaut). */
  preorderInfo(): Promise<PreorderInfo>;
  placePreorder(input: PreorderInput): Promise<Preorder>;
  trackPreorder(reference: string, phone: string): Promise<Preorder | null>;
  declareDeposit(reference: string, phone: string): Promise<Preorder>;
  adminPreorders(): Promise<Preorder[]>;
  setPreorderStatus(reference: string, status: "confirmed" | "cancelled", note?: string): Promise<Preorder>;
  /** L'arrivage est reçu : la précommande devient une commande normale (stock pris à ce moment). */
  convertPreorder(reference: string): Promise<Order>;
  savePreorderSettings(enabled: boolean, depositPercent: number): Promise<PreorderInfo>;

  /** Avis publiés : résumé de chaque produit (note moyenne et nombre). */
  reviewSummaries(): Promise<Record<string, ReviewSummary>>;
  productReviews(productId: string): Promise<ProductReviews>;
  /** Produits d'une commande livrée que le client peut encore noter. */
  reviewableProducts(reference: string, phone: string): Promise<ReviewableProduct[]>;
  submitReview(input: ReviewInput): Promise<void>;
  /** Équipe : avis à modérer. */
  adminReviews(status?: ReviewStatus): Promise<AdminReview[]>;
  moderateReview(id: string, status: ReviewStatus): Promise<void>;
  trackOrder(reference: string, phone: string): Promise<Order | null>;
  declarePayment(reference: string, phone: string): Promise<Order>;

  getSession(): Promise<AdminSession | null>;
  signIn(email: string, password: string): Promise<AdminSession>;
  signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }>;
  /** Connexion avec le compte Google (Gmail) ; la page est redirigée vers Google. */
  signInWithGoogle(): Promise<void>;
  /** Envoie un lien de connexion à usage unique à cette adresse. */
  sendSignInLink(email: string): Promise<void>;
  signOut(): Promise<void>;
  /** Commence l'activation de la double authentification (application type Google Authenticator). */
  startSecondFactor(): Promise<SecondFactorEnrollment>;
  /**
   * Vérifie un code à 6 chiffres. Avec factorId : termine l'activation ; sans : valide la connexion en cours.
   * Renvoie la session mise à jour.
   */
  verifySecondFactor(code: string, factorId?: string): Promise<AdminSession | null>;

  listTeam(): Promise<TeamMember[]>;
  addTeamMember(email: string): Promise<TeamMember[]>;
  removeTeamMember(email: string): Promise<TeamMember[]>;

  listOrders(): Promise<Order[]>;
  /** Journal des actions de l'équipe (propriétaire seulement ; vide en démonstration locale). */
  listAuditLog(): Promise<AuditEntry[]>;
  /** Note la connexion d'un membre de l'équipe dans le journal (sans effet en démonstration). */
  logAdminSignIn(): Promise<void>;
  setOrderStatus(reference: string, status: OrderStatus, note?: string): Promise<Order>;
  saveProduct(draft: ProductDraft): Promise<Product>;
  adjustStock(productId: string, delta: number, reason: StockReason, note?: string): Promise<number>;
  saveVariant(productId: string, draft: VariantDraft): Promise<ProductVariant>;
  adjustVariantStock(variantId: string, delta: number, reason: StockReason, note?: string): Promise<number>;
  uploadImage(file: Blob, slug: string): Promise<string>;
  saveZone(zone: DeliveryZone): Promise<DeliveryZone>;
  saveSettings(settings: StoreSettings): Promise<StoreSettings>;

  listPurchases(): Promise<Purchase[]>;
  savePurchase(draft: PurchaseDraft): Promise<Purchase>;
  setPurchaseStatus(reference: string, status: PurchaseStatus): Promise<Purchase>;

  listSuppliers(): Promise<Supplier[]>;
  saveSupplier(draft: SupplierDraft): Promise<Supplier>;
  listSupplierMessages(supplierId: string): Promise<SupplierMessage[]>;
  addSupplierMessage(draft: SupplierMessageDraft): Promise<SupplierMessage>;

  savePromoSlide(draft: PromoSlideDraft): Promise<PromoSlide>;
  deletePromoSlide(id: string): Promise<void>;

  /** Chat client ↔ boutique. Côté client : jeton secret gardé dans le navigateur. */
  openChat(input: ChatStartInput): Promise<OpenedChat>;
  customerChat(token: string): Promise<CustomerChat | null>;
  customerSendChat(token: string, body: string): Promise<ChatMessage>;
  /** Côté équipe. Lire les messages d'une discussion remet ses non-lus à zéro. */
  listChatThreads(): Promise<ChatThread[]>;
  listChatMessages(threadId: string): Promise<ChatMessage[]>;
  replyChat(threadId: string, body: string): Promise<ChatMessage>;
  setChatStatus(threadId: string, status: ChatStatus): Promise<void>;

  /** Suivi du colis. Équipe : confier à un livreur (renvoie le lien secret une seule fois), arrêter. */
  startDelivery(reference: string, courierName: string): Promise<StartedDelivery>;
  stopDelivery(reference: string): Promise<void>;
  /** Équipe : état du suivi de chaque commande confiée, par référence. */
  listDeliveries(): Promise<Record<string, DeliveryTracking>>;
  /** Livreur (lien secret). */
  courierView(token: string): Promise<CourierView | null>;
  courierPing(token: string, position: Omit<DeliveryPosition, "at">): Promise<DeliveryTracking>;
  courierFinish(token: string): Promise<DeliveryTracking>;
  /** Client : référence + téléphone de la commande. */
  trackDelivery(reference: string, phone: string): Promise<DeliveryTracking | null>;
}
