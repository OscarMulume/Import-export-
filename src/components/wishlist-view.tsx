"use client";

import Link from "next/link";
import { ProductCard } from "@/components/product-card";
import { useStore } from "@/lib/store-context";
import { useWishlist } from "@/lib/use-wishlist";

/** Page « Mes envies » : les produits gardés dans ce navigateur, dans l'ordre où ils ont été ajoutés. */
export function WishlistView() {
  const { products, status } = useStore();
  const { ids } = useWishlist();

  if (status === "loading") return <p className="mt-6 text-sm text-muted">Chargement…</p>;

  const saved = ids.map((id) => products.find((product) => product.id === id && product.active)).filter((p) => p !== undefined);

  if (saved.length === 0) {
    return (
      <div className="card mt-6 space-y-2 p-5 text-sm">
        <p className="font-semibold">Votre liste d’envies est vide.</p>
        <p className="text-muted">Touchez le cœur sur un produit pour le retrouver ici. La liste reste sur ce téléphone ou cet ordinateur.</p>
        <Link href="/catalogue" className="btn btn-primary">
          Voir le catalogue
        </Link>
      </div>
    );
  }

  return (
    <>
      <p className="mt-2 text-sm text-muted">
        {saved.length} produit{saved.length > 1 ? "s" : ""}. La liste reste sur ce téléphone ou cet ordinateur.
      </p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {saved.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </>
  );
}
