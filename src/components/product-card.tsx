import Link from "next/link";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { CardRating } from "@/components/card-rating";
import { ProductVisual } from "@/components/product-visual";
import { StockBadge } from "@/components/stock-badge";
import { WishlistButton } from "@/components/wishlist-button";
import { hasVariants, type Product } from "@/lib/catalogue";
import { formatCdf, formatUsd } from "@/lib/money";
import { categories } from "@/lib/site";

export function productHref(product: Pick<Product, "slug">): string {
  return `/produit?slug=${encodeURIComponent(product.slug)}`;
}

export function ProductCard({ product }: { product: Product }) {
  const category = categories.find((item) => item.slug === product.category);
  return (
    <article className="card card-hover group flex flex-col overflow-hidden">
      <div className="relative">
        <Link href={productHref(product)} tabIndex={-1} aria-hidden="true" className="block">
          <ProductVisual product={product} className="aspect-[4/3] w-full" />
          {product.demo ? (
            <span className="badge absolute left-3 top-3 bg-surface-solid/90 text-warning shadow-sm">Prix démo</span>
          ) : null}
        </Link>
        <WishlistButton productId={product.id} productName={product.name} className="absolute right-2 top-2" />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        {category ? <p className="text-eyebrow">{category.label}</p> : null}
        <h3 className="text-title line-clamp-2">
          <Link href={productHref(product)} className="hover:underline">
            {product.name}
          </Link>
        </h3>
        <CardRating productId={product.id} />
        <p className="line-clamp-2 text-sm leading-relaxed text-muted">{product.description}</p>
        <div className="mt-auto flex items-end justify-between gap-2 pt-3">
          <div>
            <p className="text-price text-xl leading-tight">{formatUsd(product.price.usd)}</p>
            <p className="text-price text-sm font-medium text-muted">{formatCdf(product.price.cdf)}</p>
          </div>
          <StockBadge stock={product.stock} />
        </div>
        <div className="pt-2">
          {hasVariants(product) ? (
            <Link href={productHref(product)} className="btn btn-primary w-full">
              {product.stock > 0 ? "Choisir taille ou couleur" : "Voir les tailles et couleurs"}
            </Link>
          ) : (
            <AddToCartButton productId={product.id} stock={product.stock} />
          )}
        </div>
      </div>
    </article>
  );
}
