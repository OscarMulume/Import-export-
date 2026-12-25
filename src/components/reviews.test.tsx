// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { filledStars, ratingLabel, reviewAuthor, summarize, validateReview } from "@/lib/reviews";
import { createLocalBackend } from "@/lib/store/local-backend";
import { StoreProvider } from "@/lib/store-context";
import { ProductReviews } from "./product-reviews";
import { ReviewForm } from "./review-form";

beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

const customer = { name: "Marie Kabila", phone: "0820000002", commune: "Limete", address: "Avenue 5, Limete" };

async function deliveredOrder() {
  const store = createLocalBackend(window.localStorage);
  const order = await store.placeOrder({ customer, lines: [{ productId: "acc-001", quantity: 1 }], paymentMethod: "cash" });
  return { store, reference: order.reference };
}

describe("avis clients (démonstration)", () => {
  it("le client livré note le produit ; l'avis n'apparaît qu'une fois publié par l'équipe", async () => {
    const { store, reference } = await deliveredOrder();
    expect(await store.reviewableProducts(reference, customer.phone)).toEqual([]);
    await store.setOrderStatus(reference, "delivered");

    render(
      <StoreProvider>
        <ReviewForm reference={reference} phone={customer.phone} />
      </StoreProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Envoyer mon avis" }));
    expect(await screen.findByText("Choisissez une note de 1 à 5 étoiles.")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("4 étoiles sur 5"));
    fireEvent.change(screen.getByLabelText("Votre avis (facultatif)"), { target: { value: "Bonne qualité." } });
    fireEvent.click(screen.getByRole("button", { name: "Envoyer mon avis" }));
    expect(await screen.findByText(/visible sur le site après vérification/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Envoyer mon avis" })).toBeNull();
    cleanup();

    await expect(store.submitReview({ reference, phone: customer.phone, productId: "acc-001", rating: 5, body: "" })).rejects.toThrow(/déjà/);
    const [pending] = await store.adminReviews("pending");
    expect(pending).toMatchObject({ author: "Marie K.", rating: 4, reference });
    expect(JSON.stringify(pending)).not.toContain("820000002");

    render(
      <StoreProvider>
        <ProductReviews productId="acc-001" />
      </StoreProvider>,
    );
    expect(await screen.findByText(/Pas encore d’avis\. Seuls les clients/)).toBeTruthy();
    cleanup();

    await store.moderateReview(pending.id, "published");
    render(
      <StoreProvider>
        <ProductReviews productId="acc-001" />
      </StoreProvider>,
    );
    expect(await screen.findByText("Bonne qualité.")).toBeTruthy();
    expect(screen.getAllByText("4 sur 5, 1 avis").length).toBeGreaterThan(0);
    expect(screen.getByText(/Marie K\. · .* · Achat vérifié/)).toBeTruthy();
    expect((await store.reviewSummaries())["acc-001"]).toEqual({ count: 1, average: 4 });
  });

  it("refuse un mauvais numéro et un produit absent de la commande", async () => {
    const { store, reference } = await deliveredOrder();
    await store.setOrderStatus(reference, "delivered");
    await expect(store.submitReview({ reference, phone: "0899999999", productId: "acc-001", rating: 5, body: "" })).rejects.toThrow(/introuvable/);
    await expect(store.submitReview({ reference, phone: customer.phone, productId: "autre", rating: 5, body: "" })).rejects.toThrow(/ne fait pas partie/);
  });
});

describe("outils des avis", () => {
  it("prénom et initiale, note moyenne et texte lisible", () => {
    expect(reviewAuthor("Marie  kabila Ngoy")).toBe("Marie K.");
    expect(reviewAuthor("")).toBe("Client");
    expect(summarize([5, 4, 4])).toEqual({ count: 3, average: 4.3 });
    expect(summarize([])).toEqual({ count: 0, average: null });
    expect(ratingLabel(4.5, 12)).toBe("4,5 sur 5, 12 avis");
    expect(ratingLabel(null, 0)).toBe("Pas encore d’avis");
    expect(filledStars(4.6)).toBe(5);
    expect(validateReview({ rating: 0, body: "" })).toMatch(/note/);
    expect(validateReview({ rating: 3, body: "x".repeat(1001) })).toMatch(/1000/);
  });
});
