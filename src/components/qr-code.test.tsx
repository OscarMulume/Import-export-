// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QrCode } from "./qr-code";

describe("QrCode", () => {
  it("affiche le code avec un texte de remplacement et un bouton de téléchargement", async () => {
    render(<QrCode value="https://exemple.test/" label="Code QR de la boutique" caption="Pour vos affiches." />);
    const image = await screen.findByAltText("Code QR de la boutique");
    expect(image.getAttribute("src")?.startsWith("data:image/svg+xml")).toBe(true);
    expect(screen.getByText("Pour vos affiches.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Télécharger le code QR" })).toBeTruthy();
  });
});
