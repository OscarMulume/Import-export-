// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { checkScan, CourierScan } from "./courier-scan";

describe("vérification du colis par le livreur", () => {
  it("accepte le bon code et refuse les autres", () => {
    const url = "https://oscarmulume.github.io/Import-export-/suivi/?ref=IE-20261214-AB12";
    expect(checkScan(url, "IE-20261214-AB12").ok).toBe(true);
    expect(checkScan(url, "IE-20261214-ZZ99")).toEqual({
      ok: false,
      message: "Ce code est celui de la commande IE-20261214-AB12, pas de IE-20261214-ZZ99.",
    });
    expect(checkScan("https://ailleurs.test/", "IE-20261214-AB12").ok).toBe(false);
  });

  it("sans lecteur de QR, laisse taper la référence", async () => {
    const onVerified = vi.fn();
    render(<CourierScan expected="IE-20261214-AB12" onVerified={onVerified} />);
    expect(await screen.findByText(/ne lit pas les codes QR/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Scanner le code QR du client" })).toBeNull();

    fireEvent.change(screen.getByLabelText("Référence montrée par le client"), { target: { value: "ie-20261214-ab12" } });
    fireEvent.click(screen.getByRole("button", { name: "Vérifier" }));
    expect(screen.getByRole("status").textContent).toContain("Code vérifié");
    expect(onVerified).toHaveBeenCalledTimes(1);
  });
});
