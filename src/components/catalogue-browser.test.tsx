// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CartProvider } from "@/lib/cart-context";
import { StoreProvider } from "@/lib/store-context";
import { CatalogueBrowser } from "./catalogue-browser";

const replace = vi.fn();
let params = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/catalogue/",
  useSearchParams: () => params,
}));

beforeEach(() => {
  window.localStorage.clear();
  replace.mockClear();
  params = new URLSearchParams();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderCatalogue() {
  return render(
    <StoreProvider>
      <CartProvider>
        <CatalogueBrowser />
      </CartProvider>
    </StoreProvider>,
  );
}

describe("recherche dans le catalogue", () => {
  it("filtre en tapant, annonce le nombre d'articles et garde la recherche dans l'adresse", async () => {
    renderCatalogue();
    expect(await screen.findByText("9 articles")).toBeTruthy();
    vi.useFakeTimers();
    fireEvent.change(screen.getByLabelText("Rechercher un article"), { target: { value: "écouteurs" } });
    expect(screen.getByText("1 article pour cette recherche")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Écouteurs sans fil" })).toBeTruthy();
    act(() => void vi.advanceTimersByTime(350));
    expect(replace).toHaveBeenLastCalledWith("/catalogue/?q=%C3%A9couteurs", { scroll: false });
  });

  it("reprend une recherche partagée par lien et propose de l'effacer quand rien ne correspond", async () => {
    params = new URLSearchParams("q=introuvable");
    renderCatalogue();
    expect(await screen.findByText("Aucun article ne correspond.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Effacer la recherche" }));
    expect(await screen.findByText("9 articles")).toBeTruthy();
  });

  it("ouvre les filtres de prix et de stock", async () => {
    renderCatalogue();
    await screen.findByText("9 articles");
    fireEvent.click(screen.getByRole("button", { name: "Filtres" }));
    fireEvent.change(screen.getByLabelText("Prix maximum (USD)"), { target: { value: "9" } });
    expect(screen.getByText("3 articles pour cette recherche")).toBeTruthy();
    expect(screen.getByLabelText("En stock seulement")).toBeTruthy();
  });
});
