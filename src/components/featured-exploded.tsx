"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { productHref } from "@/components/product-card";
import { ProductVisual } from "@/components/product-visual";
import { StockBadge } from "@/components/stock-badge";
import { formatCdf, formatUsd } from "@/lib/money";
import { canAnimate3d, explodeProgress, readMotionEnvironment } from "@/lib/motion";
import { featuredProduct } from "@/lib/promo";
import { categories } from "@/lib/site";
import { useStore } from "@/lib/store-context";

/** Bandes de la photo qui se séparent : haut, milieu, bas. */
const BANDS = [
  { clip: "inset(0 0 66.6% 0)", depth: 70 },
  { clip: "inset(33.3% 0 33.3% 0)", depth: 120 },
  { clip: "inset(66.6% 0 0 0)", depth: 170 },
];

/**
 * Vue éclatée du produit vedette : au défilement, la fiche se penche et ses couches
 * (socle, photo en trois bandes, cadre, étiquette de prix) se séparent en profondeur.
 * Uniquement du CSS 3D et quelques lignes de script : rien à télécharger en plus.
 * Image fixe si l'appareil demande moins d'animations, a peu de mémoire ou une connexion lente.
 */
export function FeaturedExploded() {
  const { snapshot, products, status } = useStore();
  const product = useMemo(() => featuredProduct(snapshot?.slides, products), [snapshot?.slides, products]);
  const [animated, setAnimated] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Décidé côté client seulement : le HTML statique montre toujours l'image fixe.
    const allowed = canAnimate3d(readMotionEnvironment(window));
    const frame = window.requestAnimationFrame(() => setAnimated(allowed));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const trackEl = track.current;
    const stageEl = stage.current;
    if (!animated || !trackEl || !stageEl) return;

    let frame = 0;
    const update = () => {
      frame = 0;
      const box = trackEl.getBoundingClientRect();
      stageEl.style.setProperty("--p", explodeProgress(box.top, box.height, window.innerHeight).toFixed(3));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    const start = () => {
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", onScroll, { passive: true });
      onScroll();
    };
    const stop = () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };

    // On n'écoute le défilement que lorsque la section est proche de l'écran.
    const observer =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver((entries) => (entries[0]?.isIntersecting ? start() : stop()), { rootMargin: "200px 0px" })
        : null;
    if (observer) observer.observe(trackEl);
    else start();

    return () => {
      observer?.disconnect();
      stop();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [animated]);

  if (status === "loading" || !product) return null;

  const category = categories.find((item) => item.slug === product.category);

  return (
    <section aria-labelledby="vedette-titre" className="container-page py-6">
      <div ref={track} data-mode={animated ? "anime" : "fixe"} className={animated ? "vedette-track" : undefined}>
        <div className={animated ? "vedette-sticky" : undefined}>
          <div className="grid w-full items-center gap-8 md:grid-cols-[0.9fr_1.1fr]">
            <div className="space-y-3 md:space-y-4">
              <p className="text-eyebrow">Produit vedette{category ? ` · ${category.label}` : ""}</p>
              <h2 id="vedette-titre" className="text-section">
                {product.name}
              </h2>
              <p className="line-clamp-2 max-w-md text-base leading-relaxed text-muted md:line-clamp-none">{product.description}</p>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="text-price text-3xl">{formatUsd(product.price.usd)}</p>
                <p className="text-price text-base font-medium text-muted">{formatCdf(product.price.cdf)}</p>
                {product.demo ? <span className="badge bg-warning/10 text-warning">Prix démo</span> : null}
              </div>
              <div className="flex flex-wrap gap-3">
                <Link href={productHref(product)} className="btn btn-primary">
                  Voir le produit
                </Link>
                <Link href="/catalogue" className="btn btn-ghost">
                  Tout le catalogue
                </Link>
              </div>
              {animated ? (
                <p className="text-xs text-muted">Faites défiler : la fiche du produit se décompose couche par couche.</p>
              ) : null}
            </div>

            <div className="vedette-scene" aria-hidden="true">
              <div ref={stage} className="vedette-stage">
                <div className="vedette-layer vedette-socle" style={{ "--z": "0px", background: `linear-gradient(135deg, ${product.tone.from}, ${product.tone.to})` } as React.CSSProperties} />
                {BANDS.map((band) => (
                  <div
                    key={band.clip}
                    className="vedette-layer vedette-bande"
                    style={{ "--z": `${band.depth}px`, clipPath: band.clip } as React.CSSProperties}
                  >
                    <ProductVisual product={product} className="h-full w-full" />
                  </div>
                ))}
                <div className="vedette-layer vedette-cadre" style={{ "--z": "210px" } as React.CSSProperties} />
                <div className="vedette-etiquette" style={{ "--z": "260px" } as React.CSSProperties}>
                  <p className="line-clamp-1 text-sm font-semibold">{product.name}</p>
                  <p className="text-price text-lg">{formatUsd(product.price.usd)}</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="text-price text-xs text-muted">{formatCdf(product.price.cdf)}</span>
                    <StockBadge stock={product.stock} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
