// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CartProvider } from "@/lib/cart-context";
import { demoProducts } from "@/lib/catalogue";
import { createLocalBackend } from "@/lib/store/local-backend";
import { StoreProvider } from "@/lib/store-context";
import { clearReviewSummaries } from "@/lib/use-review-summaries";
import { MAX_WISHLIST, readWishlist, toggleWishlist, WISHLIST_KEY } from "@/lib/wishlist";
import { CardRating } from "./card-rating";
import { WishlistButton } from "./wishlist-button";
import { WishlistView } from "./wishlist-view";

beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

const [first] = demoProducts;

describe("liste d'envies", () => {
  it("le cœur ajoute et retire le produit, et la page Mes envies le montre", async () => {
    render(
      <StoreProvider>
        <CartProvider>
          <WishlistButton productId={first.id} productName={first.name} />
          <WishlistView />
        </CartProvider>
      </StoreProvider>,
    );
    expect(await screen.findByText("Votre liste d’envies est vide.")).toBeTruthy();
    const heart = screen.getByRole("button", { name: `Ajouter ${first.name} à mes envies` });
    expect(heart.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(heart);
    expect(screen.getByRole("button", { name: `Retirer ${first.name} de mes envies` }).getAttribute("aria-pressed")).toBe("true");
    expect(JSON.parse(window.localStorage.getItem(WISHLIST_KEY) ?? "[]")).toEqual([first.id]);
    expect(await screen.findByText("1 produit. La liste reste sur ce téléphone ou cet ordinateur.")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: `Retirer ${first.name} de mes envies` })[0]);
    expect(await screen.findByText("Votre liste d’envies est vide.")).toBeTruthy();
  });

  it("garde 50 produits au plus, le plus récent d'abord, et ignore une valeur abîmée", () => {
    let list: string[] = [];
    for (let i = 0; i < MAX_WISHLIST + 5; i += 1) list = toggleWishlist(list, `p${i}`);
    expect(list).toHaveLength(MAX_WISHLIST);
    expect(list[0]).toBe(`p${MAX_WISHLIST + 4}`);
    window.localStorage.setItem(WISHLIST_KEY, "pas du json");
    expect(readWishlist(window.localStorage)).toEqual([]);
  });
});

describe("étoiles sur les cartes", () => {
  it("n'affiche rien sans avis publié, puis la note moyenne", async () => {
    const store = createLocalBackend(window.localStorage);
    const order = await store.placeOrder({
      customer: { name: "Marie Kabila", phone: "0820000002", commune: "Limete", address: "Avenue 5, Limete" },
      lines: [{ productId: "acc-001", quantity: 1 }],
      paymentMethod: "cash",
    });
    await store.setOrderStatus(order.reference, "delivered");
    await store.submitReview({ reference: order.reference, phone: "0820000002", productId: "acc-001", rating: 5, body: "" });
    const [review] = await store.adminReviews();
    await store.moderateReview(review.id, "published");
    clearReviewSummaries();

    render(
      <StoreProvider>
        <CardRating productId="acc-001" />
        <CardRating productId="autre" />
      </StoreProvider>,
    );
    expect(await screen.findByRole("img", { name: "5 sur 5, 1 avis" })).toBeTruthy();
    expect(screen.getAllByRole("img")).toHaveLength(1);
  });
});
