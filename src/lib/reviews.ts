/**
 * Avis clients vérifiés : seul un client dont la commande est livrée peut noter un produit de cette commande,
 * et l'avis n'est montré qu'après accord de l'équipe. Sur le site : note, texte, prénom et initiale, date.
 */
export type ReviewStatus = "pending" | "published" | "hidden";

export type Review = { rating: number; body: string; author: string; createdAt: string };

export type ReviewSummary = { count: number; average: number | null };

export type ProductReviews = ReviewSummary & { reviews: Review[] };

export type ReviewableProduct = { productId: string; name: string };

export type ReviewInput = { reference: string; phone: string; productId: string; rating: number; body: string };

export type AdminReview = Review & {
  id: string;
  productId: string;
  productName: string;
  reference: string;
  status: ReviewStatus;
};

export const MAX_REVIEW_LENGTH = 1000;

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: "En attente",
  published: "Publié",
  hidden: "Masqué",
};

export function isReviewStatus(value: unknown): value is ReviewStatus {
  return value === "pending" || value === "published" || value === "hidden";
}

export function validateReview(input: Pick<ReviewInput, "rating" | "body">): string | null {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) return "Choisissez une note de 1 à 5 étoiles.";
  if (input.body.trim().length > MAX_REVIEW_LENGTH) return `${MAX_REVIEW_LENGTH} caractères au plus.`;
  return null;
}

/** « Marie Kabila » devient « Marie K. » (même règle que la base). */
export function reviewAuthor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Client";
  if (parts.length === 1) return parts[0].slice(0, 40);
  return `${parts[0].slice(0, 40)} ${parts[1][0].toUpperCase()}.`;
}

/** Texte lu par les lecteurs d'écran et affiché à côté des étoiles. */
export function ratingLabel(average: number | null, count: number): string {
  if (!count || average === null) return "Pas encore d’avis";
  const value = average.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  return `${value} sur 5, ${count} avis`;
}

/** Nombre d'étoiles pleines (arrondi à la demi-étoile près, vers le bas). */
export function filledStars(average: number | null): number {
  if (average === null || !Number.isFinite(average)) return 0;
  return Math.max(0, Math.min(5, Math.round(average)));
}

export function summarize(ratings: number[]): ReviewSummary {
  if (ratings.length === 0) return { count: 0, average: null };
  const total = ratings.reduce((sum, rating) => sum + rating, 0);
  return { count: ratings.length, average: Math.round((total / ratings.length) * 10) / 10 };
}
