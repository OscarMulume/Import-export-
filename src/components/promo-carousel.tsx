"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { formatCdf, formatUsd } from "@/lib/money";
import { visibleSlides } from "@/lib/promo";
import { useStore } from "@/lib/store-context";
import { productHref } from "./product-card";
import { ProductVisual } from "./product-visual";

const AUTO_ADVANCE_MS = 6000;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** Carrousel « meilleurs produits » : affiches choisies et ordonnées dans l'administration. */
export function PromoCarousel() {
  const { snapshot, products } = useStore();
  const slides = useMemo(() => visibleSlides(snapshot?.slides, products), [snapshot?.slides, products]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const current = slides.length > 0 ? Math.min(index, slides.length - 1) : 0;

  useEffect(() => {
    if (slides.length < 2 || paused || prefersReducedMotion()) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % slides.length), AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [slides.length, paused]);

  if (slides.length === 0) return null;

  const go = (next: number) => setIndex((next + slides.length) % slides.length);

  return (
    <section
      aria-roledescription="carrousel"
      aria-labelledby="meilleurs-titre"
      className="container-page pt-6"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 id="meilleurs-titre" className="text-2xl font-semibold tracking-tight md:text-3xl">
          Meilleurs produits
        </h2>
        {slides.length > 1 ? (
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-ghost btn-compact min-h-11 min-w-11"
              aria-label="Affiche précédente"
              onClick={() => go(current - 1)}
            >
              ‹
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-compact min-h-11 min-w-11"
              aria-label="Affiche suivante"
              onClick={() => go(current + 1)}
            >
              ›
            </button>
          </div>
        ) : null}
      </div>

      <div className="card overflow-hidden">
        {slides.map((slide, i) => {
          const product = slide.productId ? products.find((p) => p.id === slide.productId) : undefined;
          const visual = {
            name: slide.title,
            imageUrl: slide.imageUrl ?? product?.imageUrl,
            tone: product?.tone ?? { from: "#1f6feb", to: "#0b3d91" },
          };
          return (
            <div
              key={slide.id}
              role="group"
              aria-roledescription="affiche"
              aria-label={`${i + 1} sur ${slides.length} : ${slide.title}`}
              hidden={i !== current}
              className="grid md:grid-cols-[1.2fr_1fr]"
            >
              <ProductVisual product={visual} className="aspect-[16/10] md:aspect-auto md:min-h-72" priority={i === 0} />
              <div className="flex flex-col justify-center gap-3 p-6">
                <h3 className="text-xl font-semibold md:text-2xl">{slide.title}</h3>
                {slide.subtitle ? <p className="text-sm leading-relaxed text-muted">{slide.subtitle}</p> : null}
                {product ? (
                  <>
                    <p className="text-lg font-semibold">
                      {formatUsd(product.price.usd)}
                      <span className="ml-2 text-sm font-normal text-muted">{formatCdf(product.price.cdf)}</span>
                    </p>
                    <Link href={productHref(product)} className="btn btn-primary self-start">
                      Voir le produit
                    </Link>
                  </>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {slides.length > 1 ? (
        <div className="mt-3 flex justify-center gap-1" role="tablist" aria-label="Choisir une affiche">
          {slides.map((slide, i) => (
            <button
              key={slide.id}
              type="button"
              role="tab"
              aria-selected={i === current}
              aria-label={`Afficher ${slide.title}`}
              className="grid h-11 w-11 place-items-center"
              onClick={() => go(i)}
            >
              <span
                aria-hidden="true"
                className={`block h-2.5 rounded-full transition-all ${i === current ? "w-6 bg-accent" : "w-2.5 bg-line"}`}
              />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
