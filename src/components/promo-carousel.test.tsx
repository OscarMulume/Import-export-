// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { demoProducts } from "@/lib/catalogue";
import { StoreProvider } from "@/lib/store-context";
import { PromoCarousel } from "./promo-carousel";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("carrousel de la page d’accueil", () => {
  it("montre une affiche à la fois et se parcourt au clavier ou au clic", async () => {
    render(
      <StoreProvider>
        <PromoCarousel />
      </StoreProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Meilleurs produits" })).toBeTruthy();
    const first = demoProducts[0].name;
    const second = demoProducts[1].name;
    expect(screen.getByRole("heading", { name: first, level: 3 })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: second, level: 3 })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Affiche suivante" }));
    expect(screen.getByRole("heading", { name: second, level: 3 })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: `Afficher ${first}` }));
    expect(screen.getByRole("heading", { name: first, level: 3 })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Voir le produit" }).length).toBeGreaterThan(0);
  });
});
