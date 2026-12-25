// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isValidEmail, maskedEmail, maskedPhone, readSession, SESSION_KEY, validateAddress } from "@/lib/customer-account";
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

describe("vérification par e-mail (démonstration)", () => {
  async function codeFrom(pattern: RegExp): Promise<string> {
    const notice = await screen.findByText(pattern);
    return within(notice.closest("p") as HTMLElement).getByText(/^\d{6}$/).textContent ?? "";
  }

  it("confirme une adresse e-mail puis se connecte avec un code reçu par e-mail", async () => {
    renderPanel();
    fireEvent.change(await screen.findByLabelText("Votre numéro de téléphone"), { target: { value: "0820000002" } });
    fireEvent.click(screen.getByRole("button", { name: "Recevoir un code" }));
    const smsCode = await codeFrom(/aucun SMS n’est envoyé/);
    fireEvent.change(screen.getByLabelText("Code à 6 chiffres"), { target: { value: smsCode } });
    fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));

    fireEvent.change(await screen.findByLabelText("Adresse e-mail"), { target: { value: "Client@Exemple.cd" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Recevoir un code" })[0]);
    const linkCode = await codeFrom(/aucun e-mail n’est envoyé/);
    fireEvent.change(screen.getByLabelText("Code reçu par e-mail"), { target: { value: linkCode } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmer l’adresse" }));
    expect(await screen.findByText("client@exemple.cd")).toBeTruthy();
    expect(screen.getByText("Confirmée")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
    fireEvent.change(await screen.findByLabelText("Votre numéro de téléphone"), { target: { value: "0820000002" } });
    fireEvent.click(screen.getByLabelText("Par e-mail"));
    fireEvent.click(screen.getByRole("button", { name: "Recevoir un code" }));
    const emailCode = await codeFrom(/aucun e-mail n’est envoyé/);
    fireEvent.change(screen.getByLabelText("Code à 6 chiffres"), { target: { value: emailCode } });
    fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    expect(await screen.findByText("Connecté avec le numéro … 000 002.")).toBeTruthy();
  });

  it("refuse l'envoi par e-mail quand aucune adresse n'est confirmée sur le numéro", async () => {
    renderPanel();
    fireEvent.change(await screen.findByLabelText("Votre numéro de téléphone"), { target: { value: "0820000003" } });
    fireEvent.click(await screen.findByLabelText("Par e-mail"));
    fireEvent.click(screen.getByRole("button", { name: "Recevoir un code" }));
    expect(await screen.findByText(/Aucune adresse e-mail n’est confirmée sur ce numéro/)).toBeTruthy();
  });
});

describe("outils du compte client", () => {
  it("vérifie et masque une adresse e-mail", () => {
    expect(isValidEmail("client@exemple.cd")).toBe(true);
    expect(isValidEmail("pas-un-email")).toBe(false);
    expect(isValidEmail("a b@exemple.cd")).toBe(false);
    expect(maskedEmail("client@exemple.cd")).toBe("cl…@exemple.cd");
  });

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
