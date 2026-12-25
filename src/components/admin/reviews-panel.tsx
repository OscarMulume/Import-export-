"use client";

import { useCallback, useEffect, useState } from "react";
import { Stars } from "@/components/stars";
import { REVIEW_STATUS_LABELS, type AdminReview, type ReviewStatus } from "@/lib/reviews";
import { useStore } from "@/lib/store-context";
import { clearReviewSummaries } from "@/lib/use-review-summaries";
import { errorMessage, Feedback } from "./fields";

const dateFormat = new Intl.DateTimeFormat("fr-CD", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Kinshasa" });

const FILTERS: { id: ReviewStatus | "all"; label: string }[] = [
  { id: "pending", label: "À vérifier" },
  { id: "published", label: "Publiés" },
  { id: "hidden", label: "Masqués" },
  { id: "all", label: "Tous" },
];

/** Avis clients à vérifier : rien n'apparaît sur le site sans « Publier ». */
export function ReviewsPanel() {
  const { backend } = useStore();
  const [filter, setFilter] = useState<ReviewStatus | "all">("pending");
  const [reviews, setReviews] = useState<AdminReview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setReviews(await backend().adminReviews(filter === "all" ? undefined : filter));
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [backend, filter]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  async function moderate(id: string, status: ReviewStatus) {
    setBusy(id);
    try {
      await backend().moderateReview(id, status);
      clearReviewSummaries();
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="avis-titre" className="space-y-4">
      <div>
        <h2 id="avis-titre" className="text-xl font-semibold">
          Avis clients
        </h2>
        <p className="text-sm text-muted">
          Seuls les clients dont la commande est livrée peuvent laisser un avis. Un avis n’est visible sur le site
          qu’après « Publier ». Le journal note qui publie ou masque.
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer les avis">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={filter === item.id}
            className={`badge min-h-11 border px-4 ${filter === item.id ? "border-accent bg-accent text-white" : "border-line bg-surface-solid"}`}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <Feedback message={error} tone="error" />
      {reviews === null ? <p className="text-sm text-muted">Chargement…</p> : null}
      {reviews && reviews.length === 0 ? <p className="text-sm text-muted">Aucun avis ici.</p> : null}
      <ul className="space-y-3">
        {(reviews ?? []).map((review) => (
          <li key={review.id} className="card space-y-2 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{review.productName}</p>
              <span className="badge">{REVIEW_STATUS_LABELS[review.status]}</span>
            </div>
            <Stars average={review.rating} count={1} />
            {review.body ? <p className="whitespace-pre-line">{review.body}</p> : <p className="text-muted">Sans texte.</p>}
            <p className="text-xs text-muted">
              {review.author} · commande <span className="font-mono">{review.reference}</span> ·{" "}
              {dateFormat.format(new Date(review.createdAt))}
            </p>
            <div className="flex flex-wrap gap-2">
              {review.status !== "published" ? (
                <button type="button" className="btn btn-primary btn-compact" disabled={busy === review.id} onClick={() => void moderate(review.id, "published")}>
                  Publier
                </button>
              ) : null}
              {review.status !== "hidden" ? (
                <button type="button" className="btn btn-ghost btn-compact" disabled={busy === review.id} onClick={() => void moderate(review.id, "hidden")}>
                  Masquer
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
