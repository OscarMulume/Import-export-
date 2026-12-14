import type { Metadata } from "next";
import { CustomerSpace } from "@/components/customer-space";

export const metadata: Metadata = {
  title: "Mon espace",
  description: "Vos commandes passées depuis cet appareil, leur suivi et la discussion avec la boutique.",
  robots: { index: false, follow: false },
};

export default function ComptePage() {
  return (
    <section className="container-page py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Mon espace</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        Retrouvez vos commandes, suivez leur livraison et écrivez à la boutique.
      </p>
      <CustomerSpace />
    </section>
  );
}
