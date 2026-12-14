import type { Metadata } from "next";
import { CourierApp } from "@/components/courier-app";

export const metadata: Metadata = {
  title: "Livraison",
  description: "Page du livreur : adresse du client et partage de la position pendant la livraison.",
  robots: { index: false, follow: false },
};

export default function LivreurPage() {
  return (
    <section className="container-page py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Livraison</h1>
      <p className="mt-2 mb-6 max-w-2xl text-sm text-muted">
        Page réservée au livreur, ouverte depuis le lien envoyé par la boutique.
      </p>
      <CourierApp />
    </section>
  );
}
