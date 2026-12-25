// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { maskedPhone, readSession, SESSION_KEY, validateAddress } from "@/lib/customer-account";
import { createLocalBackend } from "@/lib/store/local-backend";
import { StoreProvider } from "@/lib/store-context";
import { CustomerAccountPanel } from "./customer-account-panel";

beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

function renderPanel() {
  return render(
    <StoreProvider>
      <CustomerAccountPanel />
    </StoreProvider>,
  );
}

describe("compte client par code (démonstration)", () => {
  it("se connecte avec le code montré, retrouve les commandes du numéro et gère une adresse", async () => {
    const store = createLocalBackend(window.localStorage);
    await store.placeOrder({
      customer: { name: "Client Démo", phone: "0820000002", commune: "Limete", address: "Avenue 5, Limete" },
      lines: [{ productId: "acc-001", quantity: 1 }],
      paymentMethod: "cash",
    });

    renderPanel();
    fireEvent.change(await screen.findByLabelText("Votre numéro de téléphone"), { target: { value: "+243 820 000 002" } });
    fireEvent.click(screen.getByRole("button", { name: "Recevoir un code" }));
    const notice = await screen.findByText(/aucun SMS n’est envoyé/);
    const code = within(notice.closest("p") as HTMLElement).getByText(/^\d{6}$/).textContent ?? "";

    fireEvent.change(screen.getByLabelText("Code à 6 chiffres"), { target: { value: "000000" === code ? "111111" : "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    expect(await screen.findByText(/Code incorrect\. Encore 4 essais\./)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Code à 6 chiffres"), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    expect(await screen.findByText("Connecté avec le numéro … 000 002.")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Suivre" })).toHaveLength(1);
    expect(readSession(window.localStorage)?.phoneKey).toBe("820000002");

    fireEvent.change(screen.getByLabelText("Nom de l’adresse"), { target: { value: "Maison" } });
    fireEvent.change(screen.getByLabelText("Commune"), { target: { value: "Gombe" } });
    fireEvent.change(screen.getByLabelText("Adresse (avenue, numéro, repère)"), { target: { value: "Boulevard du 30 juin 12" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer l’adresse" }));
    expect(await screen.findByText("Boulevard du 30 juin 12, Gombe")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
    expect(await screen.findByLabelText("Votre numéro de téléphone")).toBeTruthy();
    expect(window.localStorage.getItem(SESSION_KEY)).toBeNull();
  });
});

describe("outils du compte client", () => {
  it("masque le numéro et vérifie une adresse", () => {
    expect(maskedPhone("820000002")).toBe("… 000 002");
    expect(validateAddress({ label: "", commune: "Gombe", address: "Avenue 1" }, ["Gombe"])).toMatch(/nom/);
    expect(validateAddress({ label: "Maison", commune: "Paris", address: "Avenue 1" }, ["Gombe"])).toMatch(/commune/);
    expect(validateAddress({ label: "Maison", commune: "Gombe", address: "Avenue 1" }, ["Gombe"])).toBeNull();
  });

  it("ignore une session expirée ou abîmée", () => {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify({ token: "x".repeat(64), phoneKey: "820000002", expiresAt: "2000-01-01T00:00:00Z" }));
    expect(readSession(window.localStorage)).toBeNull();
    window.localStorage.setItem(SESSION_KEY, "{pas du json");
    expect(readSession(window.localStorage)).toBeNull();
  });
});
