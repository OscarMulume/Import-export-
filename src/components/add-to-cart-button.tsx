"use client";

import { useEffect, useRef, useState } from "react";
import { useCart } from "@/lib/cart-context";

export function AddToCartButton({
  productId,
  variantId,
  stock,
  className = "btn btn-primary w-full",
}: {
  productId: string;
  /** Taille / couleur choisie (produit à variantes). */
  variantId?: string;
  stock: number;
  className?: string;
}) {
  const { add, lines } = useCart();
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const inCart = lines.find((line) => line.productId === productId && line.variantId === variantId)?.quantity ?? 0;
  const soldOut = stock <= 0;
  const limitReached = !soldOut && inCart >= stock;

  function flash(text: string) {
    setMessage(text);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(null), 1800);
  }

  function handleClick() {
    if (soldOut) return;
    if (limitReached) {
      flash(`Stock maximum atteint (${stock})`);
      return;
    }
    add(productId, 1, variantId);
    flash("Ajouté au panier");
  }

  return (
    <button
      type="button"
      className={message ? `${className} animate-pop` : className}
      onClick={handleClick}
      disabled={soldOut}
    >
      <span aria-live="polite">
        {soldOut ? "Rupture de stock" : (message ?? "Ajouter au panier")}
      </span>
    </button>
  );
}
