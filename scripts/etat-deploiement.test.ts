import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { construireEtat, lireTests } from "./etat-deploiement.mjs";

const racine = join(__dirname, "..");

describe("fichier d'état du déploiement", () => {
  it("dit si chaque réglage est présent sans jamais publier sa valeur", () => {
    const cle = "cle-publique-de-test-qui-ne-doit-pas-sortir";
    const etat = construireEtat({
      racine,
      env: { NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: cle },
    });
    const texte = JSON.stringify(etat);
    expect(texte).not.toContain(cle);
    expect(texte).not.toContain("abcdefghijklmnopqrst.supabase.co");
    const parNom = Object.fromEntries(etat.reglages.map((r: { nom: string; present: boolean }) => [r.nom, r.present]));
    expect(parNom.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe(true);
    expect(parNom.NEXT_PUBLIC_WHATSAPP_NUMBER).toBe(false);
  });

  it("liste les migrations du dépôt, sans nommer le projet Supabase dans ce fichier public", () => {
    const etat = construireEtat({ racine, env: { NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co" } });
    expect(etat.migrations_du_depot).toContain("20261211000000_boutique.sql");
    expect(JSON.stringify(etat)).not.toContain("abcdefghijklmnopqrst");
    expect(etat.liens.supabase).toBe("https://supabase.com/dashboard/projects");
  });

  it("lit le résultat des tests, ou dit « inconnu » s'il manque", () => {
    expect(lireTests(undefined).statut).toBe("inconnu");
    const dossier = mkdtempSync(join(tmpdir(), "etat-"));
    const fichier = join(dossier, "vitest.json");
    writeFileSync(fichier, JSON.stringify({ success: true, numTotalTests: 150, numPassedTests: 150, numFailedTests: 0 }));
    expect(lireTests(fichier)).toEqual({ statut: "reussis", total: 150, reussis: 150, echoues: 0 });
  });
});
