import type { Money } from "./money";

/**
 * Codes promo : pourcentage (1 à 90 %) ou montant fixe en USD et en FC, sur les articles seulement.
 * La vraie réduction est toujours recalculée par la base au moment de la commande.
 */
export type PromoKind = "percent" | "amount";

export type PromoCode = {
  code: string;
  kind: PromoKind;
  percent: number | null;
  amount: Money | null;
  minSubtotalUsd: number;
  startsAt: string | null;
  endsAt: string | null;
  maxUses: number | null;
  uses: number;
  active: boolean;
  note: string;
};

export type PromoDraft = Omit<PromoCode, "uses">;

export type PromoPreview = { code: string; kind: PromoKind; percent: number | null; discount: Money };

export const PROMO_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,19}$/;

export function normalizeCode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

export function validatePromoDraft(draft: PromoDraft): string | null {
  if (!PROMO_CODE_PATTERN.test(draft.code)) return "Le code fait 3 à 20 caractères : lettres, chiffres ou tiret.";
  if (draft.kind === "percent") {
    if (!Number.isInteger(draft.percent) || (draft.percent ?? 0) < 1 || (draft.percent ?? 0) > 90) return "Le pourcentage va de 1 à 90.";
  } else if (!draft.amount || !(draft.amount.usd > 0) || !(draft.amount.cdf > 0)) {
    return "Indiquez la réduction en USD et en FC.";
  }
  if (!(draft.minSubtotalUsd >= 0)) return "Le minimum d’achat ne peut pas être négatif.";
  if (draft.maxUses !== null && (!Number.isInteger(draft.maxUses) || draft.maxUses < 1)) return "Le nombre d’utilisations est un entier positif.";
  if (draft.startsAt && draft.endsAt && new Date(draft.endsAt) <= new Date(draft.startsAt)) return "La fin doit venir après le début.";
  if (draft.note.length > 200) return "La note fait 200 caractères au plus.";
  return null;
}

/** Même calcul que la base (ie_promo_discount), pour la démonstration et l'aperçu. */
export function computeDiscount(promo: Pick<PromoCode, "kind" | "percent" | "amount">, subtotal: Money): Money {
  if (promo.kind === "percent") {
    const rate = (promo.percent ?? 0) / 100;
    return { usd: Math.round(subtotal.usd * rate * 100) / 100, cdf: Math.round(subtotal.cdf * rate) };
  }
  return { usd: Math.min(promo.amount?.usd ?? 0, subtotal.usd), cdf: Math.min(promo.amount?.cdf ?? 0, subtotal.cdf) };
}

/** Raison du refus, comme la base la donne (PROMO_*), en clair. */
export function promoRefusal(code: string, now = new Date(), promo?: PromoCode, subtotalUsd = 0): string | null {
  if (!promo || !promo.active || (promo.startsAt && new Date(promo.startsAt) > now)) return "PROMO_INVALID";
  if (promo.endsAt && new Date(promo.endsAt) <= now) return "PROMO_EXPIRED";
  if (promo.maxUses !== null && promo.uses >= promo.maxUses) return "PROMO_USED_UP";
  if (subtotalUsd < promo.minSubtotalUsd) return `PROMO_MIN_NOT_MET:${promo.minSubtotalUsd}`;
  void code;
  return null;
}

export function promoErrorMessage(error: string): string {
  if (error.startsWith("PROMO_MIN_NOT_MET")) {
    const min = Number(error.split(":")[1]);
    return Number.isFinite(min) ? `Ce code demande au moins ${min.toLocaleString("fr-FR")} $ d’articles.` : "Le minimum d’achat n’est pas atteint.";
  }
  if (error.includes("PROMO_EXPIRED")) return "Ce code a expiré.";
  if (error.includes("PROMO_USED_UP")) return "Ce code a déjà été utilisé le nombre de fois prévu.";
  return "Ce code n’est pas valable.";
}

export function describePromo(promo: Pick<PromoCode, "kind" | "percent" | "amount">, format: (money: Money) => string): string {
  return promo.kind === "percent" ? `${promo.percent} % sur les articles` : `${format(promo.amount ?? { usd: 0, cdf: 0 })} sur les articles`;
}
