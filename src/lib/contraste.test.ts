import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Contraste AA (4,5:1) des pastilles « 01, 02… » de l'accueil : texte d'accent sur fond d'accent pâle.
const css = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8");
const racine = css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {")));
const jeton = (nom: string) => new RegExp(`--${nom}:\\s*([^;]+);`).exec(racine)?.[1].trim() ?? "";

function rgb(couleur: string): [number, number, number, number] {
  if (couleur.startsWith("#")) {
    const n = parseInt(couleur.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const [r, g, b, a] = couleur.replace(/rgba?\(|\)/g, "").split(",").map((x) => Number(x.trim()));
  return [r, g, b, a ?? 1];
}
const composer = (dessus: number[], dessous: number[]) => dessus.slice(0, 3).map((c, i) => c * dessus[3] + dessous[i] * (1 - dessus[3]));
const lum = (c: number[]) =>
  c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe("contraste des pastilles de l'accueil", () => {
  it("utilise le texte d'accent foncé, lisible sur le fond pâle (AA)", () => {
    const fond = composer(rgb(jeton("accent-soft")), rgb(jeton("surface-solid")));
    expect(ratio(rgb(jeton("accent-strong")), fond)).toBeGreaterThanOrEqual(4.5);
    const page = readFileSync(join(__dirname, "..", "app", "page.tsx"), "utf8");
    expect(page).toContain("bg-accent-soft text-sm font-semibold text-accent-strong");
  });
});
