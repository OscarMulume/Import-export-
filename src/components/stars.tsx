"use client";

import { useId } from "react";
import { filledStars, ratingLabel } from "@/lib/reviews";

/** Étoiles en lecture seule, avec le texte « 4,5 sur 5, 12 avis » pour les lecteurs d'écran. */
export function Stars({ average, count, showLabel = false }: { average: number | null; count: number; showLabel?: boolean }) {
  const filled = filledStars(average);
  const label = ratingLabel(average, count);
  return (
    <span className="inline-flex items-center gap-1.5">
      <span role="img" aria-label={label} className="text-base leading-none tracking-tight text-warning">
        {"★".repeat(filled)}
        <span className="text-line">{"★".repeat(5 - filled)}</span>
      </span>
      {showLabel ? <span className="text-sm text-muted">{label}</span> : null}
    </span>
  );
}

/** Choix d'une note : cinq boutons radio de 44 px, utilisables au clavier. */
export function StarPicker({ value, onChange, legend }: { value: number; onChange: (rating: number) => void; legend: string }) {
  const name = useId();
  return (
    <fieldset>
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="mt-1 flex gap-1">
        {[1, 2, 3, 4, 5].map((rating) => (
          <label
            key={rating}
            className={`flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl text-2xl has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
              rating <= value ? "text-warning" : "text-line"
            }`}
          >
            <input
              type="radio"
              name={name}
              value={rating}
              checked={value === rating}
              onChange={() => onChange(rating)}
              className="sr-only"
              aria-label={`${rating} étoile${rating > 1 ? "s" : ""} sur 5`}
            />
            <span aria-hidden="true">★</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
