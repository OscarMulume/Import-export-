import { describe, expect, it } from "vitest";
import { canAnimate3d, explodeProgress } from "./motion";

describe("effet 3D : repli sur une image fixe", () => {
  it("tourne sur un appareil normal avec une bonne connexion", () => {
    expect(canAnimate3d({ reducedMotion: false, deviceMemory: 4, effectiveType: "4g" })).toBe(true);
    expect(canAnimate3d({ reducedMotion: false })).toBe(true);
  });

  it("reste fixe si la personne demande moins d'animations", () => {
    expect(canAnimate3d({ reducedMotion: true, deviceMemory: 8, effectiveType: "4g" })).toBe(false);
  });

  it("reste fixe sur un téléphone avec 2 Go de mémoire ou moins", () => {
    expect(canAnimate3d({ reducedMotion: false, deviceMemory: 2 })).toBe(false);
    expect(canAnimate3d({ reducedMotion: false, deviceMemory: 1 })).toBe(false);
  });

  it("reste fixe sur une connexion lente ou en économie de données", () => {
    for (const effectiveType of ["slow-2g", "2g", "3g"]) {
      expect(canAnimate3d({ reducedMotion: false, effectiveType })).toBe(false);
    }
    expect(canAnimate3d({ reducedMotion: false, effectiveType: "4g", saveData: true })).toBe(false);
  });
});

describe("avancement de la vue éclatée", () => {
  it("est posé avant la section, ouvert au milieu, refermé à la fin", () => {
    expect(explodeProgress(100, 1600, 800)).toBe(0);
    expect(explodeProgress(-400, 1600, 800)).toBe(1);
    expect(explodeProgress(-800, 1600, 800)).toBe(0);
  });

  it("monte progressivement entre 0 et 1", () => {
    const debut = explodeProgress(-100, 1600, 800);
    expect(debut).toBeGreaterThan(0);
    expect(debut).toBeLessThan(1);
  });

  it("reste posé si la section n'est pas plus haute que l'écran", () => {
    expect(explodeProgress(-50, 600, 800)).toBe(0);
  });
});
