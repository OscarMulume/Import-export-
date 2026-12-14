import Link from "next/link";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { ProductVisual } from "@/components/product-visual";
import { StockBadge } from "@/components/stock-badge";
import type { Product } from "@/lib/catalogue";
import { formatDualPrice } from "@/lib/money";

export function productHref(product: Pick<Product, "slug">): string {
  return `/produit?slug=${encodeURIComponent(product.slug)}`;
}

export function ProductCard({ product }: { product: Product }) {
  return (
    <article className="card card-hover flex flex-col overflow-hidden">
      <Link href={productHref(product)} tabIndex={-1} aria-hidden="true">
        <ProductVisual product={product} className="h-44" />
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <Link href={productHref(product)} className="font-semibold leading-snug hover:underline">
            {product.name}
          </Link>
          {product.demo ? (
            <span className="badge shrink-0 bg-warning/10 text-warning">Prix démo</span>
          ) : null}
        </div>
        <p className="line-clamp-2 text-sm text-muted">{product.description}</p>
        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          <p className="text-base font-semibold">{formatDualPrice(product.price)}</p>
          <StockBadge stock={product.stock} />
        </div>
        <AddToCartButton productId={product.id} stock={product.stock} />
      </div>
    </article>
  );
}
