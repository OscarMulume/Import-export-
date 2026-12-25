"use client";

import { useEffect, useState } from "react";
import { Stars } from "@/components/stars";
import type { ProductReviews as Reviews } from "@/lib/reviews";
import { useStore } from "@/lib/store-context";

const dateFormat = new Intl.DateTimeFormat("fr-CD", { dateStyle: "long", timeZone: "Africa/Kinshasa" });

/** Avis vérifiés d'un produit : seulement ceux de clients livrés, publiés par l'équipe. */
export function ProductReviews({ productId }: { productId: string }) {
  const { backend } = useStore();
  const [data, setData] = useState<Reviews | null>(null);

  useEffect(() => {
    let alive = true;
    void backend()
      .productReviews(productId)
      .then((result) => {
        if (alive) setData(result);
      })
      .catch(() => {
        if (alive) setData({ count: 0, average: null, reviews: [] });
      });
    return () => {
      alive = false;
    };
  }, [backend, productId]);

  if (!data) return null;

  return (
    <section aria-labelledby={`avis-${productId}`} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`avis-${productId}`} className="text-title">
          Avis des clients
        </h2>
        <Stars average={data.average} count={data.count} showLabel />
      </div>
      {data.count === 0 ? (
        <p className="text-sm text-muted">
          Pas encore d’avis. Seuls les clients qui ont reçu ce produit peuvent en laisser un, depuis le suivi de leur commande.
        </p>
      ) : (
        <ul className="space-y-2">
          {data.reviews.map((review, index) => (
            <li key={`${review.createdAt}-${index}`} className="rounded-2xl border border-line p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Stars average={review.rating} count={1} />
                <span className="text-xs text-muted">
                  {review.author} · {dateFormat.format(new Date(review.createdAt))} · Achat vérifié
                </span>
              </div>
              {review.body ? <p className="mt-2 whitespace-pre-line">{review.body}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
