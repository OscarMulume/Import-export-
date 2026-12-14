// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_STOCK } from "@/lib/catalogue";
import { createLocalBackend, LOCAL_STORE_KEY } from "@/lib/store/local-backend";
import { StoreProvider } from "@/lib/store-context";
import { AdminApp } from "./admin-app";
import { SecondFactorChallenge } from "./second-factor";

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
  it("ouvre sur le tableau de bord, avec les deux espaces et le menu de la gestion du site", async () => {
    renderAdmin();
    expect(await screen.findByRole("heading", { name: "Tableau de bord" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Gestion du site", pressed: true })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Gestion du code", pressed: false })).toBeTruthy();
    for (const label of [
      "Tableau de bord",
      "Commandes",
      "Produits et stock",
      "Vitrine",
      "Discussions",
      "Fournisseurs",
      "Achats en Chine",
      "Livraison",
      "Paiements et réglages",
      "Équipe et rôles",
    ]) {
      expect(screen.getByRole("tab", { name: label })).toBeTruthy();
    }
    expect(screen.getByText("Paiements à confirmer")).toBeTruthy();
    expect(screen.getByText("Commandes du jour")).toBeTruthy();
  });

  it("passe à l’espace « Gestion du code » et cache alors le menu du site", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("absent", { status: 404 }));
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: "Gestion du code" }));
    expect(await screen.findByRole("heading", { name: "Gestion du code" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Commandes" })).toBeNull();
    expect(await screen.findByText(/fichier d’état est absent/)).toBeTruthy();
  });

  it("ouvre les discussions avec les clients", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("tab", { name: "Discussions" }));
    expect(await screen.findByRole("heading", { name: "Discussions avec les clients" })).toBeTruthy();
    expect(await screen.findByText("Aucun message non lu")).toBeTruthy();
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

  it("ouvre WhatsApp avec le texte et note l’échange, sans prétendre l’avoir envoyé", async () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    renderAdmin();
    fireEvent.click(await screen.findByRole("tab", { name: "Fournisseurs" }));
    fireEvent.click(await screen.findByRole("button", { name: "Nouveau fournisseur" }));
    const form = screen.getByRole("form", { name: "Fiche fournisseur" });
    fireEvent.change(within(form).getByLabelText("Nom du fournisseur"), { target: { value: "Usine Shenzhen" } });
    fireEvent.change(within(form).getByLabelText("Téléphone ou WhatsApp"), { target: { value: "+86 138 0000 0000" } });
    fireEvent.click(within(form).getByRole("button", { name: "Enregistrer le fournisseur" }));

    expect((await screen.findByRole("link", { name: "WhatsApp" })).getAttribute("href")).toBe(
      "https://wa.me/8613800000000",
    );
    fireEvent.click(screen.getByRole("button", { name: "Échanges" }));
    const thread = await screen.findByRole("region", { name: "Échanges avec Usine Shenzhen" });
    expect(within(thread).getByText("Aucun échange noté.")).toBeTruthy();
    fireEvent.change(within(thread).getByLabelText("Message"), { target: { value: "Prix pour 200 sacs ?" } });
    fireEvent.click(within(thread).getByRole("button", { name: "Ouvrir dans WhatsApp et noter" }));

    expect(await within(thread).findByText("Prix pour 200 sacs ?")).toBeTruthy();
    expect(opened).toHaveBeenCalledWith(
      "https://wa.me/8613800000000?text=Prix%20pour%20200%20sacs%20%3F",
      "_blank",
      "noopener,noreferrer",
    );
    expect(within(thread).queryByText(/envoyé avec succès/i)).toBeNull();

    fireEvent.change(within(thread).getByLabelText("Sens"), { target: { value: "in" } });
    fireEvent.change(within(thread).getByLabelText("Message"), { target: { value: "150 $ le lot" } });
    fireEvent.click(within(thread).getByRole("button", { name: "Noter dans le journal" }));
    expect(await within(thread).findByText("150 $ le lot")).toBeTruthy();
    expect(within(thread).getByText(/Reçu du fournisseur · WhatsApp/)).toBeTruthy();
  });

  it("gère les affiches du carrousel : ajouter, réordonner, masquer, retirer", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("tab", { name: "Vitrine" }));
    const list = await screen.findByRole("list");
    // Démonstration : les trois premiers produits du catalogue.
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    const firstTitle = within(list).getAllByRole("listitem")[0].querySelector("p")?.textContent ?? "";
    const secondTitle = within(list).getAllByRole("listitem")[1].querySelector("p")?.textContent ?? "";

    fireEvent.click(within(list).getAllByRole("button", { name: /^Descendre/ })[0]);
    await waitFor(() =>
      expect(within(list).getAllByRole("listitem")[0].querySelector("p")?.textContent?.slice(3)).toBe(
        secondTitle.slice(3),
      ),
    );
    expect(firstTitle).not.toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Nouvelle affiche" }));
    const form = screen.getByRole("form", { name: "Affiche du carrousel" });
    fireEvent.change(within(form).getByLabelText("Produit mis en avant"), {
      target: { value: within(form).getByRole("option", { name: "Écouteurs sans fil" }).getAttribute("value") },
    });
    expect((within(form).getByLabelText("Titre") as HTMLInputElement).value).toBe("Écouteurs sans fil");
    fireEvent.change(within(form).getByLabelText("Texte sous le titre"), { target: { value: "Arrivage de décembre" } });
    fireEvent.click(within(form).getByRole("button", { name: "Enregistrer l’affiche" }));
    await waitFor(() => expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(4));

    fireEvent.click(within(screen.getByRole("list")).getAllByRole("button", { name: "Retirer" })[3]);
    await waitFor(() => expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(3));
  });

  it("montre l’équipe au propriétaire", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("tab", { name: "Équipe et rôles" }));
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

describe("livraison suivie et messages au client (démonstration locale)", () => {
  it("confie la commande au livreur, donne son lien et prépare le message au client", async () => {
    const order = await createLocalBackend(window.localStorage).placeOrder({
      customer: { name: "Marie Client", phone: "0820000002", commune: "Limete", address: "Avenue 5, Limete" },
      lines: [{ productId: "acc-001", quantity: 1 }],
      paymentMethod: "cash",
    });
    renderAdmin();
    fireEvent.click(await screen.findByRole("tab", { name: "Commandes" }));
    fireEvent.click(await screen.findByText(order.reference));

    const message = await screen.findByTestId("message-client");
    expect(message.textContent).toContain("Bonjour Marie");
    expect(screen.getByRole("link", { name: "Prévenir par WhatsApp" }).getAttribute("href")).toMatch(
      /^https:\/\/wa\.me\/243820000002\?text=/,
    );

    fireEvent.change(screen.getByLabelText("Nom du livreur"), { target: { value: "Patrick" } });
    fireEvent.click(screen.getByRole("button", { name: "Confier au livreur" }));
    expect((await screen.findByTestId("lien-livreur")).textContent).toMatch(/\/livreur\/#[a-f0-9]{64}$/);
    expect(screen.getByText(/Livreur : Patrick · en cours/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Arrêter le suivi" })).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("message-client").textContent).toContain("en route"));
  });
});

describe("double authentification", () => {
  it("n'ouvre rien tant que le code n'est pas accepté", async () => {
    const verified = vi.fn();
    render(
      <StoreProvider>
        <SecondFactorChallenge email="patron@example.com" onVerified={verified} onSignOut={() => {}} />
      </StoreProvider>,
    );
    fireEvent.change(screen.getByLabelText("Code à 6 chiffres"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    expect(await screen.findByText(/reliée à sa base en ligne/)).toBeTruthy();
    expect(verified).not.toHaveBeenCalled();
  });
});
