// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_STOCK } from "@/lib/catalogue";
import { LOCAL_STORE_KEY } from "@/lib/store/local-backend";
import { StoreProvider } from "@/lib/store-context";
import { AdminApp } from "./admin-app";

function renderAdmin() {
  return render(
    <StoreProvider>
      <AdminApp />
    </StoreProvider>,
  );
}

function storedStock(name: string): number {
  const raw = window.localStorage.getItem(LOCAL_STORE_KEY);
  if (!raw) return DEMO_STOCK;
  const snapshot = JSON.parse(raw) as { products: { name: string; stock: number }[] };
  return snapshot.products.find((p) => p.name === name)?.stock ?? -1;
}

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("administration (démonstration locale)", () => {
  it("ouvre sur le résumé avec les huit onglets du propriétaire", async () => {
    renderAdmin();
    expect(await screen.findByRole("heading", { name: "Résumé" })).toBeTruthy();
    for (const label of [
      "Résumé",
      "Commandes",
      "Produits et stock",
      "Achats en Chine",
      "Fournisseurs",
      "Livraison",
      "Réglages",
      "Équipe",
    ]) {
      expect(screen.getByRole("tab", { name: label })).toBeTruthy();
    }
    expect(screen.getByText("Paiements à confirmer")).toBeTruthy();
  });

  it("crée une fiche fournisseur et la propose dans un nouvel achat", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("tab", { name: "Fournisseurs" }));
    fireEvent.click(await screen.findByRole("button", { name: "Nouveau fournisseur" }));
    const form = screen.getByRole("form", { name: "Fiche fournisseur" });
    fireEvent.change(within(form).getByLabelText("Nom du fournisseur"), { target: { value: "Atelier Yiwu" } });
    fireEvent.change(within(form).getByLabelText("Ville"), { target: { value: "Yiwu" } });
    fireEvent.click(within(form).getByRole("button", { name: "Enregistrer le fournisseur" }));
    expect(await screen.findByRole("heading", { name: "Atelier Yiwu" })).toBeTruthy();
    expect(screen.getByText("Aucun achat pour le moment.")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Achats en Chine" }));
    fireEvent.click(await screen.findByRole("button", { name: "Nouvel achat" }));
    const purchase = screen.getByRole("form", { name: "Achat fournisseur" });
    expect(await within(purchase).findByRole("option", { name: "Atelier Yiwu (Yiwu)" })).toBeTruthy();
    expect(within(purchase).getByLabelText("Mode de transport")).toBeTruthy();
  });

  it("montre l’équipe au propriétaire", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("tab", { name: "Équipe" }));
    expect(await screen.findByRole("heading", { name: "Équipe" })).toBeTruthy();
  });

  it("enregistre un achat en Chine, calcule le coût de revient et le fait entrer en stock", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("tab", { name: "Achats en Chine" }));
    fireEvent.click(await screen.findByRole("button", { name: "Nouvel achat" }));

    const form = screen.getByRole("form", { name: "Achat fournisseur" });
    fireEvent.change(within(form).getByLabelText("Fournisseur"), { target: { value: "Fournisseur Guangzhou" } });
    fireEvent.change(within(form).getByLabelText("Produit du catalogue"), {
      target: { value: within(form).getByRole("option", { name: "Écouteurs sans fil" }).getAttribute("value") },
    });
    fireEvent.change(within(form).getByLabelText("Quantité"), { target: { value: "10" } });
    fireEvent.change(within(form).getByLabelText("Prix unitaire USD"), { target: { value: "5" } });
    fireEvent.change(within(form).getByLabelText("Transport (fret) USD"), { target: { value: "20" } });

    // 10 × 5 $ + 20 $ de transport = 70 $, soit 7 $ par écouteur.
    expect(within(form).getByText(/70,00/)).toBeTruthy();
    const row = within(form).getAllByRole("row")[1];
    expect(within(row).getByText(/^7,00/)).toBeTruthy();

    fireEvent.click(within(form).getByRole("button", { name: "Enregistrer l’achat" }));
    const reference = await screen.findByText(/^ACH-\d{8}-[0-9A-Z]{4}$/);
    expect(reference).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Achat fournisseur" })).toBeNull();

    const before = storedStock("Écouteurs sans fil");
    fireEvent.click(screen.getByRole("button", { name: "Passer à « Arrivé en stock »" }));
    await waitFor(() => expect(storedStock("Écouteurs sans fil")).toBe(before + 10));
    expect(await screen.findByText("Arrivé en stock")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Modifier" })).toBeNull();
  });

  it("refuse un achat sans fournisseur et l’explique", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("tab", { name: "Achats en Chine" }));
    fireEvent.click(await screen.findByRole("button", { name: "Nouvel achat" }));
    const form = screen.getByRole("form", { name: "Achat fournisseur" });
    fireEvent.submit(form);
    expect(await within(form).findByText("Indiquez le nom du fournisseur.")).toBeTruthy();
  });
});
