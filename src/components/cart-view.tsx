"use client";

import Link from "next/link";
import { productHref } from "@/components/product-card";
import { PriceStack } from "@/components/price-stack";
import { ProductVisual } from "@/components/product-visual";
import { stockIssues } from "@/lib/cart";
import { useCart } from "@/lib/cart-context";
import { formatDualPrice } from "@/lib/money";

export function CartView() {
  const { resolved, totals, ready, count, setQuantity, remove, clear } = useCart();
  const issues = stockIssues(resolved);

  if (!ready) {
    return <p className="mt-6 text-sm text-muted">Chargement du panier…</p>;
  }

  if (resolved.length === 0) {
    return (
      <div className="card mt-6 max-w-xl p-6">
        <p className="font-semibold">Votre panier est vide.</p>
        <p className="mt-1 text-sm text-muted">
          Parcourez le catalogue et ajoutez des articles pour préparer une commande.
        </p>
        <Link href="/catalogue" className="btn btn-primary mt-4">
          Voir le catalogue
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
      <ul className="space-y-3">
        {resolved.map(({ key, product, variant, available, quantity, lineTotal }) => (
          <li key={key} className="card flex gap-3 p-3">
            <Link
              href={productHref(product)}
              className="w-24 shrink-0 overflow-hidden rounded-xl"
              aria-label={`Voir ${product.name}`}
            >
              <ProductVisual product={product} className="h-24 w-24" />
            </Link>

            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <Link href={productHref(product)} className="font-semibold hover:underline">
                  {product.name}
                </Link>
                {product.demo ? (
                  <span className="badge bg-warning/10 text-warning">Prix démo</span>
                ) : null}
              </div>
              {variant ? <p className="text-sm font-medium">{variant.label}</p> : null}
              <p className="text-price text-xs font-medium text-muted">{formatDualPrice(product.price)} l’unité</p>
              <PriceStack price={lineTotal} align="left" />
              {quantity > available ? (
                <p className="text-xs text-danger">
                  {available === 0
                    ? "Cet article est en rupture de stock : retirez-le pour commander."
                    : `Seulement ${available} disponible${available > 1 ? "s" : ""}.`}
                </p>
              ) : null}

              <div className="mt-1 flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 rounded-full border border-line p-1">
                  <button
                    type="button"
                    className="grid h-11 w-11 place-items-center rounded-full text-lg leading-none hover:bg-surface-alt disabled:opacity-40"
                    onClick={() => setQuantity(key, quantity - 1)}
                    disabled={quantity <= 1}
                    aria-label={`Diminuer la quantité de ${product.name}`}
                  >
                    −
                  </button>
                  <span className="w-7 text-center text-sm font-semibold" aria-live="polite">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    className="grid h-11 w-11 place-items-center rounded-full text-lg leading-none hover:bg-surface-alt disabled:opacity-40"
                    onClick={() => setQuantity(key, quantity + 1)}
                    disabled={quantity >= available}
                    aria-label={`Augmenter la quantité de ${product.name}`}
                  >
                    +
                  </button>
                </div>
                <button
                  type="button"
                  className="min-h-11 px-2 text-xs font-medium text-danger hover:underline"
                  onClick={() => remove(key)}
                >
                  Retirer
                </button>
              </div>
            </div>
          </li>
        ))}

        <li className="flex justify-end">
          <button type="button" className="min-h-11 px-2 text-xs text-muted hover:underline" onClick={clear}>
            Vider le panier
          </button>
        </li>
      </ul>

      <aside className="card h-fit space-y-3 p-5">
        <h2 className="text-title">Récapitulatif</h2>
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted">Articles</span>
          <span className="font-medium">{count}</span>
        </div>
        <div className="flex items-start justify-between gap-2 border-t border-line pt-3 text-sm">
          <span className="font-semibold">Sous-total</span>
          <PriceStack price={totals} size="lg" />
        </div>
        <p className="text-xs text-muted">
          Les frais de livraison s’ajoutent selon votre commune, à l’étape suivante.
        </p>
        {issues.length > 0 ? (
          <p className="text-xs text-danger" role="alert">
            Ajustez les quantités signalées en rouge avant de commander.
          </p>
        ) : (
          <Link href="/commande" className="btn btn-primary w-full">
            Passer commande
          </Link>
        )}
        <p className="text-center text-xs text-muted">
          Aucun paiement n’est effectué sur cette page. Le statut « payé » n’apparaît qu’après
          confirmation réelle.
        </p>
      </aside>
    </div>
  );
}
