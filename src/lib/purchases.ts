import type { Product } from "./catalogue";
import { roundUsd } from "./money";
import type { Order } from "./order";

/**
 * Achats auprès du fournisseur (Chine) : du bon de commande à l'arrivée en stock.
 * Le coût de revient d'un article = prix d'achat + sa part des frais
 * (transport, douane, autres), répartie selon la valeur de chaque ligne.
 */
export const PURCHASE_STATUSES = ["draft", "ordered", "paid", "shipped", "customs", "received", "cancelled"] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];

export type PurchaseLine = {
  /** Produit du catalogue à réapprovisionner ; null = article pas encore au catalogue. */
  productId: string | null;
  label: string;
  quantity: number;
  unitCostUsd: number;
};

export const TRANSPORT_MODES = ["sea", "air", "express", "road"] as const;
export type TransportMode = (typeof TRANSPORT_MODES)[number];

const TRANSPORT_LABELS: Record<TransportMode, string> = {
  sea: "Bateau (conteneur ou groupage)",
  air: "Avion (fret aérien)",
  express: "Express (colis)",
  road: "Route",
};

export function transportModeLabel(mode: TransportMode): string {
  return TRANSPORT_LABELS[mode];
}

export function isTransportMode(value: unknown): value is TransportMode {
  return typeof value === "string" && (TRANSPORT_MODES as readonly string[]).includes(value);
}

/** Suivi du transport et de la douane d'un achat. Dates au format AAAA-MM-JJ, "" = non renseignée. */
export type PurchaseShipping = {
  mode: TransportMode | null;
  forwarder: string;
  trackingNumber: string;
  shippedOn: string;
  expectedOn: string;
  customsDeclaration: string;
  customsAgent: string;
};

export function emptyShipping(): PurchaseShipping {
  return {
    mode: null,
    forwarder: "",
    trackingNumber: "",
    shippedOn: "",
    expectedOn: "",
    customsDeclaration: "",
    customsAgent: "",
  };
}

export type Supplier = {
  id: string;
  name: string;
  country: string;
  city: string;
  contactName: string;
  phone: string;
  wechat: string;
  email: string;
  website: string;
  /** Ce que vend ce fournisseur, en quelques mots. */
  products: string;
  /** Conditions : acompte, délai, quantité minimum… */
  paymentTerms: string;
  notes: string;
  active: boolean;
};

export type SupplierDraft = Omit<Supplier, "id"> & { id?: string };

export function emptySupplier(): SupplierDraft {
  return {
    name: "",
    country: "Chine",
    city: "",
    contactName: "",
    phone: "",
    wechat: "",
    email: "",
    website: "",
    products: "",
    paymentTerms: "",
    notes: "",
    active: true,
  };
}

export function validateSupplier(draft: SupplierDraft): string[] {
  const errors: string[] = [];
  const name = draft.name.trim();
  if (name.length < 2 || name.length > 120) errors.push("Indiquez le nom du fournisseur.");
  const country = draft.country.trim();
  if (country.length < 2 || country.length > 60) errors.push("Indiquez le pays du fournisseur.");
  const email = draft.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push("L’adresse e-mail du fournisseur n’est pas valide.");
  const website = draft.website.trim();
  if (website && !/^https?:\/\//.test(website)) errors.push("Le site du fournisseur doit commencer par https://.");
  if (draft.notes.length > 1000) errors.push("La note est trop longue (1 000 caractères au plus).");
  if (draft.products.length > 300 || draft.paymentTerms.length > 300) errors.push("Un champ est trop long (300 caractères au plus).");
  return errors;
}

export type SupplierStats = { purchases: number; openPurchases: number; totalUsd: number; lastOrderedOn: string | null };

/** Ce que la boutique a acheté chez ce fournisseur (achats non annulés). */
export function supplierStats(supplier: Pick<Supplier, "id">, purchases: Purchase[]): SupplierStats {
  const mine = purchases.filter((p) => p.supplierId === supplier.id && p.status !== "cancelled");
  const last = mine.map((p) => p.orderedOn).sort().at(-1) ?? null;
  return {
    purchases: mine.length,
    openPurchases: mine.filter((p) => isPurchaseEditable(p.status) && p.status !== "draft").length,
    totalUsd: roundUsd(mine.reduce((sum, p) => sum + purchaseTotals(p).totalUsd, 0)),
    lastOrderedOn: last,
  };
}

export type Purchase = {
  reference: string;
  supplier: string;
  /** Fiche fournisseur liée, si l'achat a été fait avec une fiche. */
  supplierId?: string | null;
  shipping?: PurchaseShipping;
  /** Date de commande, AAAA-MM-JJ. */
  orderedOn: string;
  status: PurchaseStatus;
  shippingUsd: number;
  customsUsd: number;
  otherUsd: number;
  notes: string;
  lines: PurchaseLine[];
  createdAt: string;
  receivedAt: string | null;
};

export type PurchaseDraft = Omit<Purchase, "reference" | "status" | "createdAt" | "receivedAt"> & {
  reference?: string;
};

export const MAX_PURCHASE_LINES = 100;
export const MAX_PURCHASE_QUANTITY = 100000;

const STATUS_LABELS: Record<PurchaseStatus, string> = {
  draft: "Brouillon",
  ordered: "Commandé",
  paid: "Payé au fournisseur",
  shipped: "En transit",
  customs: "À la douane",
  received: "Arrivé en stock",
  cancelled: "Annulé",
};

const FLOW: PurchaseStatus[] = ["draft", "ordered", "paid", "shipped", "customs", "received"];

export function isPurchaseStatus(value: unknown): value is PurchaseStatus {
  return typeof value === "string" && (PURCHASE_STATUSES as readonly string[]).includes(value);
}

export function purchaseStatusLabel(status: PurchaseStatus): string {
  return STATUS_LABELS[status];
}

/** Un achat arrivé ou annulé est figé : le stock a déjà été mis à jour ou ne le sera jamais. */
export function isPurchaseEditable(status: PurchaseStatus): boolean {
  return status !== "received" && status !== "cancelled";
}

/** Étapes suivantes possibles (on peut sauter une étape, jamais revenir en arrière). */
export function nextPurchaseStatuses(status: PurchaseStatus): PurchaseStatus[] {
  if (!isPurchaseEditable(status)) return [];
  const index = FLOW.indexOf(status);
  return [...FLOW.slice(index + 1), "cancelled"];
}

export function canMoveTo(from: PurchaseStatus, to: PurchaseStatus): boolean {
  return nextPurchaseStatuses(from).includes(to);
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validatePurchase(draft: PurchaseDraft): string[] {
  const errors: string[] = [];
  const supplier = draft.supplier.trim();
  if (supplier.length < 2 || supplier.length > 120) errors.push("Indiquez le nom du fournisseur.");
  if (!isIsoDate(draft.orderedOn)) errors.push("Indiquez la date de commande.");
  for (const [label, value] of [
    ["transport", draft.shippingUsd],
    ["douane", draft.customsUsd],
    ["autres frais", draft.otherUsd],
  ] as const) {
    if (!Number.isFinite(value) || value < 0) errors.push(`Le montant « ${label} » doit être positif ou nul.`);
  }
  if (draft.notes.length > 1000) errors.push("La note est trop longue (1 000 caractères au plus).");
  const shipping = draft.shipping;
  if (shipping) {
    if (shipping.shippedOn && !isIsoDate(shipping.shippedOn)) errors.push("La date d’expédition n’est pas valide.");
    if (shipping.expectedOn && !isIsoDate(shipping.expectedOn)) errors.push("La date d’arrivée prévue n’est pas valide.");
    if (shipping.shippedOn && shipping.expectedOn && shipping.expectedOn < shipping.shippedOn) {
      errors.push("L’arrivée prévue doit venir après l’expédition.");
    }
    for (const value of [shipping.forwarder, shipping.trackingNumber, shipping.customsDeclaration, shipping.customsAgent]) {
      if (value.length > 120) {
        errors.push("Un champ du transport ou de la douane est trop long (120 caractères au plus).");
        break;
      }
    }
  }
  if (draft.lines.length === 0) errors.push("Ajoutez au moins un article.");
  if (draft.lines.length > MAX_PURCHASE_LINES) errors.push(`${MAX_PURCHASE_LINES} articles au plus par achat.`);
  draft.lines.forEach((line, index) => {
    const n = index + 1;
    const label = line.label.trim();
    if (label.length < 1 || label.length > 120) errors.push(`Ligne ${n} : indiquez l’article.`);
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_PURCHASE_QUANTITY) {
      errors.push(`Ligne ${n} : quantité invalide.`);
    }
    if (!Number.isFinite(line.unitCostUsd) || line.unitCostUsd < 0) {
      errors.push(`Ligne ${n} : prix d’achat invalide.`);
    }
  });
  return errors;
}

export type LandedLine = PurchaseLine & {
  goodsUsd: number;
  extrasUsd: number;
  landedTotalUsd: number;
  landedUnitUsd: number;
};

export type PurchaseTotals = {
  goodsUsd: number;
  extrasUsd: number;
  totalUsd: number;
  units: number;
};

export function purchaseTotals(purchase: Pick<Purchase, "lines" | "shippingUsd" | "customsUsd" | "otherUsd">): PurchaseTotals {
  const goodsUsd = roundUsd(purchase.lines.reduce((sum, l) => sum + l.quantity * l.unitCostUsd, 0));
  const extrasUsd = roundUsd(purchase.shippingUsd + purchase.customsUsd + purchase.otherUsd);
  return {
    goodsUsd,
    extrasUsd,
    totalUsd: roundUsd(goodsUsd + extrasUsd),
    units: purchase.lines.reduce((sum, l) => sum + l.quantity, 0),
  };
}

/**
 * Répartit les frais au prorata de la valeur de chaque ligne (par quantité si
 * toutes les lignes valent 0). Le total réparti est exactement égal aux frais.
 */
export function landedCosts(
  purchase: Pick<Purchase, "lines" | "shippingUsd" | "customsUsd" | "otherUsd">,
): LandedLine[] {
  const { goodsUsd, extrasUsd, units } = purchaseTotals(purchase);
  const extrasCents = Math.round(extrasUsd * 100);
  const weights = purchase.lines.map((l) => (goodsUsd > 0 ? l.quantity * l.unitCostUsd : l.quantity));
  const weightTotal = goodsUsd > 0 ? goodsUsd : units;

  let allocated = 0;
  return purchase.lines.map((line, index) => {
    const isLast = index === purchase.lines.length - 1;
    const share =
      weightTotal > 0
        ? isLast
          ? extrasCents - allocated
          : Math.round((extrasCents * weights[index]) / weightTotal)
        : 0;
    allocated += share;
    const goods = roundUsd(line.quantity * line.unitCostUsd);
    const extras = share / 100;
    const landedTotal = roundUsd(goods + extras);
    return {
      ...line,
      goodsUsd: goods,
      extrasUsd: extras,
      landedTotalUsd: landedTotal,
      landedUnitUsd: line.quantity > 0 ? roundUsd(landedTotal / line.quantity) : 0,
    };
  });
}

export type Margin = { usd: number; percent: number | null };

/** Marge sur le prix de vente : (vente − coût de revient) / vente. */
export function marginFor(sellingUsd: number, landedUnitUsd: number): Margin {
  const usd = roundUsd(sellingUsd - landedUnitUsd);
  const percent = sellingUsd > 0 ? Math.round((usd / sellingUsd) * 1000) / 10 : null;
  return { usd, percent };
}

/** Prix de vente minimum pour obtenir la marge voulue (en %). */
export function priceForMargin(landedUnitUsd: number, marginPercent: number): number | null {
  if (!Number.isFinite(marginPercent) || marginPercent < 0 || marginPercent >= 100) return null;
  return Math.ceil((landedUnitUsd / (1 - marginPercent / 100)) * 100) / 100;
}

/** Dernier coût de revient connu de chaque produit (achats arrivés, le plus récent gagne). */
export function latestLandedUnitCosts(purchases: Purchase[]): Map<string, number> {
  const result = new Map<string, number>();
  const received = purchases
    .filter((p) => p.status === "received")
    .sort((a, b) => (a.receivedAt ?? a.createdAt).localeCompare(b.receivedAt ?? b.createdAt));
  for (const purchase of received) {
    for (const line of landedCosts(purchase)) {
      if (line.productId) result.set(line.productId, line.landedUnitUsd);
    }
  }
  return result;
}

export function generatePurchaseReference(now = new Date(), random = Math.random): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const suffix = Math.floor(random() * 36 ** 4)
    .toString(36)
    .toUpperCase()
    .padStart(4, "0");
  return `ACH-${year}${month}${day}-${suffix}`;
}

export const LOW_STOCK_THRESHOLD = 3;

export type DashboardSummary = {
  /** Commandes passées aujourd'hui (jour de Kinshasa), hors annulées. */
  todayOrders: number;
  toConfirm: number;
  toPrepare: number;
  inDelivery: number;
  /** Ventes des commandes payées ou plus loin, hors démonstration et hors annulées. */
  salesUsd: number;
  salesCdf: number;
  salesCount: number;
  lowStock: Product[];
  outOfStock: Product[];
  /** Argent engagé chez le fournisseur dans des achats pas encore arrivés. */
  inTransitUsd: number;
  openPurchases: number;
  /** Achats en route dont l'arrivée est prévue dans les 14 jours (ou déjà dépassée). */
  arrivingSoon: Purchase[];
};

const SOLD: Order["status"][] = ["paid", "preparing", "shipped", "delivered"];

/** Jour civil à Kinshasa (UTC+1, sans heure d'été), au format AAAA-MM-JJ. */
export function kinshasaDay(date: Date = new Date()): string {
  return new Date(date.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10);
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function dashboardSummary(
  orders: Order[],
  products: Product[],
  purchases: Purchase[],
  today = kinshasaDay(),
): DashboardSummary {
  const sold = orders.filter((o) => SOLD.includes(o.status) && !o.demo);
  const open = purchases.filter((p) => ["ordered", "paid", "shipped", "customs"].includes(p.status));
  const horizon = addDays(today, 14);
  const active = products.filter((p) => p.active);
  return {
    todayOrders: orders.filter(
      (o) => o.status !== "cancelled" && !Number.isNaN(Date.parse(o.createdAt)) && kinshasaDay(new Date(o.createdAt)) === today,
    ).length,
    toConfirm: orders.filter((o) => o.status === "pending_payment" || o.status === "awaiting_confirmation").length,
    toPrepare: orders.filter((o) => o.status === "paid" || o.status === "preparing").length,
    inDelivery: orders.filter((o) => o.status === "shipped").length,
    salesUsd: roundUsd(sold.reduce((sum, o) => sum + o.totals.usd, 0)),
    salesCdf: sold.reduce((sum, o) => sum + o.totals.cdf, 0),
    salesCount: sold.length,
    lowStock: active.filter((p) => p.stock > 0 && p.stock <= LOW_STOCK_THRESHOLD),
    outOfStock: active.filter((p) => p.stock === 0),
    inTransitUsd: roundUsd(open.reduce((sum, p) => sum + purchaseTotals(p).totalUsd, 0)),
    openPurchases: open.length,
    arrivingSoon: open
      .filter((p) => (p.status === "shipped" || p.status === "customs") && p.shipping?.expectedOn)
      .filter((p) => (p.shipping?.expectedOn ?? "") <= horizon)
      .sort((a, b) => (a.shipping?.expectedOn ?? "").localeCompare(b.shipping?.expectedOn ?? "")),
  };
}

/** Journal des échanges avec un fournisseur. Rien n'est envoyé d'ici : on note ce qui a été dit. */
export const SUPPLIER_CHANNELS = ["whatsapp", "wechat", "email", "phone", "other"] as const;
export type SupplierChannel = (typeof SUPPLIER_CHANNELS)[number];

const CHANNEL_LABELS: Record<SupplierChannel, string> = {
  whatsapp: "WhatsApp",
  wechat: "WeChat",
  email: "E-mail",
  phone: "Appel",
  other: "Autre",
};

export function supplierChannelLabel(channel: SupplierChannel): string {
  return CHANNEL_LABELS[channel];
}

export function isSupplierChannel(value: unknown): value is SupplierChannel {
  return typeof value === "string" && (SUPPLIER_CHANNELS as readonly string[]).includes(value);
}

export type SupplierMessage = {
  id: string;
  supplierId: string;
  /** out = écrit par la boutique, in = reçu du fournisseur. */
  direction: "out" | "in";
  channel: SupplierChannel;
  body: string;
  createdBy: string | null;
  createdAt: string;
};

export type SupplierMessageDraft = Pick<SupplierMessage, "supplierId" | "direction" | "channel" | "body">;

export function validateSupplierMessage(draft: SupplierMessageDraft): string[] {
  const body = draft.body.trim();
  if (body.length === 0) return ["Écrivez le message."];
  if (body.length > 4000) return ["Le message est trop long (4 000 caractères au plus)."];
  return [];
}

/** Lien WhatsApp vers le fournisseur (message prérempli), ou null sans numéro utilisable. */
export function supplierWhatsappLink(phone: string, text = ""): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return text ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : `https://wa.me/${digits}`;
}
