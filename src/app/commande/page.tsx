import type { Metadata } from "next";
import { CheckoutFlow } from "@/components/checkout-flow";
import { getAvailablePaymentLogos } from "@/lib/payment-logos";

export const metadata: Metadata = {
  title: "Commande",
  description: "Commande invité, choix du moyen de paiement et confirmation.",
  robots: { index: false, follow: true },
};

export default function CommandePage() {
  const availableLogos = getAvailablePaymentLogos();

  return (
    <section className="container-page py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Commande</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        Sans compte : indiquez vos coordonnées et votre commune à Kinshasa, choisissez un moyen de
        paiement, puis validez. Les frais de livraison sont affichés avant validation.
      </p>
      <CheckoutFlow availableLogos={availableLogos} />
    </section>
  );
}
