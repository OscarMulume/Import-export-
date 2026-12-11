import type { Product } from "./catalogue";
import { roundUsd } from "./money";
import type { Order } from "./order";

/**
 * Achats auprès du fournisseur (Chine) : du bon de commande à l'arrivée en stock.
 * Le coût de revient d'un article = prix d'achat + sa part des frais
 * (transport, douane, autres), répartie selon la valeur de chaque ligne.
 */
export const PURCHASE_STATUSES = ["draft", "ordered", "paid", "shipped", "received", "cancelled"] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];

export type PurchaseLine = {
  /** Produit du catalogue à réapprovisionner ; null = article pas encore au catalogue. */
  productId: string | null;
  label: string;
  quantity: number;
  unitCostUsd: number;
};

export type Purchase = {
  reference: string;
  supplier: string;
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
  received: "Arrivé en stock",
  cancelled: "Annulé",
};

const FLOW: PurchaseStatus[] = ["draft", "ordered", "paid", "shipped", "received"];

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
};

const SOLD: Order["status"][] = ["paid", "preparing", "shipped", "delivered"];

export function dashboardSummary(orders: Order[], products: Product[], purchases: Purchase[]): DashboardSummary {
  const sold = orders.filter((o) => SOLD.includes(o.status) && !o.demo);
  const open = purchases.filter((p) => p.status === "ordered" || p.status === "paid" || p.status === "shipped");
  const active = products.filter((p) => p.active);
  return {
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
  };
}
