import type { Metadata } from "next";
import { WishlistView } from "@/components/wishlist-view";

export const metadata: Metadata = {
  title: "Mes envies",
  description: "Les produits que vous avez gardés pour plus tard.",
  robots: { index: false },
};

export default function EnviesPage() {
  return (
    <section className="container-page py-10">
      <h1 className="text-section">Mes envies</h1>
      <WishlistView />
    </section>
  );
}
