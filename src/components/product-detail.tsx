"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { ProductVisual } from "@/components/product-visual";
import { QrCode } from "@/components/qr-code";
import { StockBadge } from "@/components/stock-badge";
import { formatDualPrice } from "@/lib/money";
import { productLink } from "@/lib/qr";
import { categories } from "@/lib/site";
import { whatsappLink } from "@/lib/store/defaults";
import { useStore } from "@/lib/store-context";
import { useSiteBase } from "@/lib/use-site-base";

export function ProductDetail() {
  const slug = useSearchParams().get("slug") ?? "";
  const { products, status, settings } = useStore();
  const base = useSiteBase();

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

      <div className="mt-5 grid gap-8 md:grid-cols-2">
        <div className="card overflow-hidden">
          <ProductVisual product={product} className="aspect-[4/3] w-full" priority />
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {product.demo ? (
              <span className="badge bg-warning/10 text-warning">Prix de démonstration</span>
            ) : null}
            {category ? (
              <span className="badge border border-line bg-surface-solid">{category.label}</span>
            ) : null}
            <StockBadge stock={product.stock} />
          </div>

          <h1 className="text-3xl font-semibold tracking-tight">{product.name}</h1>
          <p className="whitespace-pre-line text-base leading-relaxed text-muted">
            {product.description}
          </p>

          <div className="card p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Prix</p>
            <p className="mt-1 text-2xl font-semibold">{formatDualPrice(product.price)}</p>
            <p className="mt-1 text-xs text-muted">
              Frais de livraison selon votre commune, affichés avant de commander.
            </p>
          </div>

          <AddToCartButton
            productId={product.id}
            stock={product.stock}
            className="btn btn-primary w-full md:w-auto"
          />

          {question ? (
            <a href={question} className="btn btn-ghost w-full md:w-auto" rel="noopener noreferrer">
              Poser une question sur WhatsApp
            </a>
          ) : null}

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
