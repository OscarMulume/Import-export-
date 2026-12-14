import type { Metadata } from "next";
import { AdminApp } from "@/components/admin/admin-app";

export const metadata: Metadata = {
  title: "Administration",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return (
    <section className="container-page py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Administration</h1>
      <p className="mt-2 mb-6 max-w-2xl text-sm text-muted">
        Commandes, produits, stock, frais de livraison et moyens de paiement.
      </p>
      <AdminApp />
    </section>
  );
}
