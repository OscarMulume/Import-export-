// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreProvider } from "@/lib/store-context";
import { AdminApp } from "./admin/admin-app";
import { StoreBot } from "./store-bot";

function renderBot() {
  render(
    <StoreProvider>
      <StoreBot />
    </StoreProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Aide et discussion" }));
  fireEvent.click(screen.getByRole("tab", { name: "Écrire à la boutique" }));
}

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("chat entre le client et la boutique (démonstration)", () => {
  it("le client écrit, l’équipe répond dans l’admin, le client voit la réponse", async () => {
    renderBot();
    fireEvent.click(await screen.findByRole("button", { name: "Écrire à la boutique" }));
    expect(await screen.findByText("Indiquez votre nom (2 caractères minimum).")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Votre nom"), { target: { value: "Mado" } });
    fireEvent.change(screen.getByLabelText("Votre téléphone"), { target: { value: "081 000 0001" } });
    fireEvent.change(screen.getByLabelText("Votre message"), { target: { value: "Avez-vous des sacs noirs ?" } });
    fireEvent.click(screen.getByRole("button", { name: "Écrire à la boutique" }));

    const discussion = await screen.findByRole("list", { name: "Discussion avec la boutique" });
    expect(within(discussion).getByText("Avez-vous des sacs noirs ?")).toBeTruthy();
    expect(screen.getByText(/pas encore répondu/)).toBeTruthy();
    expect(screen.queryByText(/envoyé avec succès/i)).toBeNull();
    cleanup();

    render(
      <StoreProvider>
        <AdminApp />
      </StoreProvider>,
    );
    fireEvent.click(await screen.findByRole("tab", { name: "Discussions" }));
    expect(await screen.findByText("1 message(s) non lu(s)")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /Mado/ }));
    const messages = await screen.findByRole("list", { name: "Messages de Mado" });
    expect(await within(messages).findByText("Avez-vous des sacs noirs ?")).toBeTruthy();
    expect(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toBe("https://wa.me/243810000001");
    fireEvent.change(screen.getByLabelText("Votre réponse à Mado"), { target: { value: "Oui, 12 en stock." } });
    fireEvent.click(screen.getByRole("button", { name: "Répondre" }));
    expect(await within(messages).findByText("Oui, 12 en stock.")).toBeTruthy();
    cleanup();

    renderBot();
    const again = await screen.findByRole("list", { name: "Discussion avec la boutique" });
    expect(await within(again).findByText("Oui, 12 en stock.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Votre message à la boutique"), { target: { value: "Merci !" } });
    fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
    expect(await within(again).findByText("Merci !")).toBeTruthy();
  });
});
