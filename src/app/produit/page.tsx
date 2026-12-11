import type { Metadata } from "next";
import { Suspense } from "react";
import { ProductDetail } from "@/components/product-detail";

export const metadata: Metadata = {
  title: "Produit",
};

export default function ProductPage() {
  return (
    <section className="container-page py-10">
      <Suspense fallback={<p className="text-sm text-muted">Chargement du produit…</p>}>
        <ProductDetail />
      </Suspense>
    </section>
  );
}
