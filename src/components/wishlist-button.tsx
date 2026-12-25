"use client";

import { useWishlist } from "@/lib/use-wishlist";

/** Cœur « Ajouter à mes envies » : bouton de 44 px, état lu par les lecteurs d'écran. */
export function WishlistButton({ productId, productName, className = "" }: { productId: string; productName: string; className?: string }) {
  const { has, toggle } = useWishlist();
  const saved = has(productId);
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? `Retirer ${productName} de mes envies` : `Ajouter ${productName} à mes envies`}
      title={saved ? "Retirer de mes envies" : "Ajouter à mes envies"}
      onClick={() => toggle(productId)}
      className={`grid h-11 w-11 place-items-center rounded-full bg-surface-solid/90 text-xl shadow-sm transition-colors hover:text-danger ${
        saved ? "text-danger" : "text-muted"
      } ${className}`}
    >
      <span aria-hidden="true">{saved ? "♥" : "♡"}</span>
    </button>
  );
}
