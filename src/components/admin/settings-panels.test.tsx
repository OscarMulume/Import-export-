// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StoreProvider } from "@/lib/store-context";
import { SettingsPanel } from "./settings-panels";

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("numéros de réception mobile money", () => {
  it("ne sont modifiables que par le propriétaire", async () => {
    render(<StoreProvider><SettingsPanel isOwner={false} /></StoreProvider>);
    const mpesa = (await screen.findByLabelText("M-Pesa (Vodacom)")) as HTMLInputElement;
    expect(mpesa.disabled).toBe(true);
    expect(screen.getByText(/Seul le propriétaire peut changer ces numéros/)).toBeTruthy();
  });

  it("restent modifiables par le propriétaire", async () => {
    render(<StoreProvider><SettingsPanel isOwner /></StoreProvider>);
    const mpesa = (await screen.findByLabelText("M-Pesa (Vodacom)")) as HTMLInputElement;
    expect(mpesa.disabled).toBe(false);
  });
});
