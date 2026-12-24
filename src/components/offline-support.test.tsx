// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OfflineSupport } from "./offline-support";

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => value });
  window.dispatchEvent(new Event(value ? "online" : "offline"));
}

afterEach(() => {
  cleanup();
  setOnline(true);
});

describe("bandeau hors connexion", () => {
  it("n'apparaît pas en ligne, apparaît quand le réseau coupe, disparaît à son retour", () => {
    setOnline(true);
    render(<OfflineSupport />);
    expect(screen.queryByText("Pas de connexion.")).toBeNull();
    act(() => setOnline(false));
    expect(screen.getByText("Pas de connexion.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("dernière visite");
    act(() => setOnline(true));
    expect(screen.queryByText("Pas de connexion.")).toBeNull();
  });
});
