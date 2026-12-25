"use client";

import { Stars } from "@/components/stars";
import { useReviewSummary } from "@/lib/use-review-summaries";

/** Étoiles sur la carte du catalogue, seulement s'il y a des avis publiés. */
export function CardRating({ productId }: { productId: string }) {
  const summary = useReviewSummary(productId);
  if (!summary || summary.count === 0) return null;
  return (
    <p className="flex items-center gap-1 text-xs text-muted">
      <Stars average={summary.average} count={summary.count} />
      <span aria-hidden="true">({summary.count})</span>
    </p>
  );
}
