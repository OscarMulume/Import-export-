"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { PreorderPanel } from "@/components/preorder-panel";
import { ProductReviews } from "@/components/product-reviews";
import { ProductVisual } from "@/components/product-visual";
import { QrCode } from "@/components/qr-code";
import { StockBadge } from "@/components/stock-badge";
import { WishlistButton } from "@/components/wishlist-button";
import { activeVariants } from "@/lib/catalogue";
import { formatCdf, formatUsd } from "@/lib/money";
import { productLink } from "@/lib/qr";
import { categories } from "@/lib/site";
import { whatsappLink } from "@/lib/store/defaults";
import { useStore } from "@/lib/store-context";
import { useSiteBase } from "@/lib/use-site-base";

export function ProductDetail() {
  const slug = useSearchParams().get("slug") ?? "";
  const { products, status, settings } = useStore();
  const base = useSiteBase();
  const [chosen, setChosen] = useState<string | null>(null);

  if (status === "loading") {
    return <p className="mt-6 text-sm text-muted">Chargement du produit…</p>;
  }

  const product = products.find((item) => item.slug === slug);

  if (!product) {
    return (
      <div className="card mt-6 max-w-xl space-y-2 p-6">
        <p className="font-semibold">Produit introuvable.</p>
        <p className="text-sm text-muted">Il a peut-être été retiré de la vente.</p>
        <Link href="/catalogue" className="btn btn-primary">
          Voir le catalogue
        </Link>
      </div>
    );
  }

  const category = categories.find((item) => item.slug === product.category);
  const variants = activeVariants(product);
  // Une seule taille / couleur : elle est choisie d'office.
  const variant = variants.length === 1 ? variants[0] : variants.find((v) => v.id === chosen);
  const lineStock = variant ? variant.stock : product.stock;
  const question = whatsappLink(
    settings.whatsappNumber,
    `Bonjour, je souhaite des informations sur « ${product.name} ».`,
  );

  return (
    <>
      <nav aria-label="Fil d’Ariane" className="text-xs text-muted">
        <Link href="/catalogue" className="hover:text-foreground">
          Catalogue
        </Link>
        <span aria-hidden="true"> / </span>
        {category ? (
          <>
            <Link href={`/catalogue/${category.slug}`} className="hover:text-foreground">
              {category.label}
            </Link>
            <span aria-hidden="true"> / </span>
          </>
        ) : null}
        <span>{product.name}</span>
      </nav>

      <div className="mt-5 grid gap-8 md:grid-cols-[1.1fr_0.9fr] lg:gap-12">
        <div className="card overflow-hidden md:sticky md:top-24 md:self-start">
          <ProductVisual product={product} className="aspect-[4/3] w-full" priority />
        </div>

        <div className="space-y-5">
          <div className="space-y-3">
            {category ? <p className="text-eyebrow">{category.label}</p> : null}
            <h1 className="text-section">{product.name}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <StockBadge stock={product.stock} />
              {product.demo ? (
                <span className="badge bg-warning/10 text-warning">Prix de démonstration</span>
              ) : null}
            </div>
          </div>

          <div className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Prix</p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="text-price text-3xl">{formatUsd(product.price.usd)}</p>
              <p className="text-price text-lg font-medium text-muted">{formatCdf(product.price.cdf)}</p>
            </div>
            <p className="mt-2 text-sm text-muted">
              Frais de livraison selon votre commune, affichés avant de commander.
            </p>
            {variants.length > 0 ? (
              <fieldset className="mt-4 space-y-2">
                <legend className="text-sm font-semibold">Taille ou couleur</legend>
                <div className="flex flex-wrap gap-2">
                  {variants.map((item) => {
                    const selected = variant?.id === item.id;
                    const empty = item.stock <= 0;
                    return (
                      <label
                        key={item.id}
                        className={`inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm font-medium has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--accent)] ${
                          selected ? "border-accent bg-accent-soft text-accent-strong" : "border-line bg-surface-solid"
                        } ${empty ? "cursor-not-allowed text-muted line-through" : ""}`}
                      >
                        <input
                          type="radio"
                          name={`variante-${product.id}`}
                          value={item.id}
                          checked={selected}
                          disabled={empty}
                          onChange={() => setChosen(item.id)}
                          className="sr-only"
                        />
                        {item.label}
                        {empty ? <span className="sr-only"> (épuisé)</span> : null}
                      </label>
                    );
                  })}
                </div>
                {variant ? (
                  <p className="text-xs text-muted" aria-live="polite">
                    {variant.stock > 3 ? "En stock" : variant.stock > 0 ? `Plus que ${variant.stock}` : "Épuisé"} pour {variant.label}.
                  </p>
                ) : null}
              </fieldset>
            ) : null}
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              {variants.length > 0 && !variant ? (
                <button type="button" className="btn btn-primary w-full sm:w-auto" disabled>
                  Choisissez une taille ou une couleur
                </button>
              ) : (
                <AddToCartButton
                  productId={product.id}
                  variantId={variant?.id}
                  stock={lineStock}
                  className="btn btn-primary w-full sm:w-auto"
                />
              )}
              <WishlistButton productId={product.id} productName={product.name} className="border border-line" />
              {question ? (
                <a href={question} className="btn btn-ghost w-full sm:w-auto" rel="noopener noreferrer">
                  Poser une question sur WhatsApp
                </a>
              ) : null}
            </div>
          </div>

          <div>
            <h2 className="text-title">Description</h2>
            <p className="mt-2 max-w-prose whitespace-pre-line text-base leading-relaxed text-muted">
              {product.description}
            </p>
          </div>

          <dl className="grid gap-3 rounded-2xl border border-line p-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="font-semibold">Paiement</dt>
              <dd className="mt-0.5 text-muted">Mobile money ou à la livraison, selon les moyens activés.</dd>
            </div>
            <div>
              <dt className="font-semibold">Livraison</dt>
              <dd className="mt-0.5 text-muted">Dans les communes de Kinshasa, frais affichés avant de commander.</dd>
            </div>
            <div>
              <dt className="font-semibold">Suivi</dt>
              <dd className="mt-0.5 text-muted">Avec la référence de commande et votre téléphone, sans compte.</dd>
            </div>
          </dl>

          {variants.length === 0 && product.stock === 0 ? <PreorderPanel product={product} /> : null}

          <ProductReviews productId={product.id} />

          {base ? (
            <details className="rounded-2xl border border-line p-4 text-sm">
              <summary className="cursor-pointer font-medium">Partager ce produit par code QR</summary>
              <div className="mt-3">
                <QrCode
                  value={productLink(base, product.slug)}
                  label={`Code QR du produit ${product.name}`}
                  fileLabel={product.name}
                  size={160}
                  caption="Scanné avec l’appareil photo, il ouvre cette page. Pratique pour une affiche ou un message."
                  shareText={product.name}
                />
              </div>
            </details>
          ) : null}

          {!product.imageUrl ? (
            <p className="text-xs text-muted">
              La photo réelle de ce produit n’est pas encore disponible : le visuel est un
              remplacement.
            </p>
          ) : null}

          <Link href="/catalogue" className="block text-sm font-medium text-accent hover:underline">
            Retour au catalogue
          </Link>
        </div>
      </div>
    </>
  );
}
