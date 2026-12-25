"use client";

import { useEffect, useState } from "react";
import type { ReviewSummary } from "./reviews";
import type { StoreBackend } from "./store/types";
import { useStore } from "./store-context";

// Un seul appel par source de données pour toutes les cartes de la page, relu après 5 minutes.
const MAX_AGE_MS = 5 * 60_000;
let cache = new WeakMap<StoreBackend, { at: number; pending: Promise<Record<string, ReviewSummary>> }>();

export function loadReviewSummaries(backend: StoreBackend, now = Date.now()): Promise<Record<string, ReviewSummary>> {
  const entry = cache.get(backend);
  if (entry && now - entry.at < MAX_AGE_MS) return entry.pending;
  const pending = backend.reviewSummaries().catch(() => ({}));
  cache.set(backend, { at: now, pending });
  return pending;
}

/** Oublie les notes gardées (après une publication d'avis, ou dans les tests). */
export function clearReviewSummaries(): void {
  cache = new WeakMap();
}

/** Note moyenne publiée d'un produit, ou null sans avis. */
export function useReviewSummary(productId: string): ReviewSummary | null {
  const { backend } = useStore();
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  useEffect(() => {
    let alive = true;
    void loadReviewSummaries(backend()).then((all) => {
      if (alive) setSummary(all[productId] ?? null);
    });
    return () => {
      alive = false;
    };
  }, [backend, productId]);
  return summary;
}
