// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoProducts } from "@/lib/catalogue";
import { StoreProvider } from "@/lib/store-context";
import { FeaturedExploded } from "./featured-exploded";

function fakeMatchMedia(reduce: boolean) {
  return vi.fn((query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function zone() {
  return screen.getByRole("heading", { level: 2, name: demoProducts[0].name }).closest("[data-mode]");
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.defineProperty(window.navigator, "deviceMemory", { value: undefined, configurable: true });
});

describe("vue éclatée du produit vedette", () => {
  it("montre le produit vedette avec ses deux prix et un lien vers sa fiche", async () => {
    window.matchMedia = fakeMatchMedia(false);
    render(
      <StoreProvider>
        <FeaturedExploded />
      </StoreProvider>,
    );
    expect(await screen.findByRole("heading", { level: 2, name: demoProducts[0].name })).toBeTruthy();
    expect(screen.getAllByText("8,50 $").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Voir le produit" }).getAttribute("href")).toContain(demoProducts[0].slug);
    expect(screen.getAllByText("Prix démo").length).toBeGreaterThan(0);
  });

  it("s'anime sur un appareil sans restriction", async () => {
    window.matchMedia = fakeMatchMedia(false);
    render(
      <StoreProvider>
        <FeaturedExploded />
      </StoreProvider>,
    );
    await screen.findByRole("heading", { level: 2, name: demoProducts[0].name });
    await waitFor(() => expect(zone()?.getAttribute("data-mode")).toBe("anime"));
  });

  it("reste une image fixe si la personne demande moins d'animations", async () => {
    window.matchMedia = fakeMatchMedia(true);
    render(
      <StoreProvider>
        <FeaturedExploded />
      </StoreProvider>,
    );
    await screen.findByRole("heading", { level: 2, name: demoProducts[0].name });
    await new Promise((r) => setTimeout(r, 50));
    expect(zone()?.getAttribute("data-mode")).toBe("fixe");
  });

  it("reste une image fixe sur un téléphone avec peu de mémoire", async () => {
    window.matchMedia = fakeMatchMedia(false);
    Object.defineProperty(window.navigator, "deviceMemory", { value: 1, configurable: true });
    render(
      <StoreProvider>
        <FeaturedExploded />
      </StoreProvider>,
    );
    await screen.findByRole("heading", { level: 2, name: demoProducts[0].name });
    await new Promise((r) => setTimeout(r, 50));
    expect(zone()?.getAttribute("data-mode")).toBe("fixe");
  });

  it("n'ajoute aucune bibliothèque 3D : seulement du CSS et le script du composant", () => {
    const source = readFileSync(join(__dirname, "featured-exploded.tsx"), "utf8");
    expect(source).not.toMatch(/from ["'](three|@react-three|babylonjs)/);
    const css = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toMatch(/\.vedette-stage \{\s*--p: 0 !important;/);
  });
});
