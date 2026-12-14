// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CodePanel, type EtatDeploiement } from "./code-panel";

afterEach(cleanup);

const etat: EtatDeploiement = {
  genere_le: "2026-12-14T11:00:00Z",
  version: "0.1.0",
  branche: "main",
  commit: { sha: "abc1234", date: "2026-12-14T10:55:00Z", message: "Fusion : boutique complète" },
  derniers_changements: [{ sha: "abc1234", date: "2026-12-14T10:55:00Z", message: "Fusion : boutique complète" }],
  migrations_du_depot: ["20261211000000_boutique.sql"],
  reglages: [
    { nom: "NEXT_PUBLIC_SUPABASE_URL", role: "Adresse de la base Supabase", obligatoire: true, present: true },
    { nom: "NEXT_PUBLIC_SITE_URL", role: "Adresse publique du site (référencement)", obligatoire: true, present: false },
  ],
  tests: { statut: "reussis", total: 160, reussis: 160, echoues: 0 },
  liens: {
    depot: "https://github.com/OscarMulume/Import-export-",
    actions: "https://github.com/OscarMulume/Import-export-/actions",
    execution: null,
    supabase: null,
  },
};

describe("espace Gestion du code", () => {
  it("montre la version, les tests, les réglages manquants et les migrations", async () => {
    render(<CodePanel chargerEtat={async () => etat} chargerDeploiement={async () => null} />);
    expect(await screen.findByText("0.1.0")).toBeTruthy();
    expect(screen.getByText("160 sur 160 réussis")).toBeTruthy();
    expect(screen.getByText("1 réglage obligatoire manquant.")).toBeTruthy();
    expect(screen.getByText("manquant")).toBeTruthy();
    expect(screen.getByText("20261211000000_boutique.sql")).toBeTruthy();
    expect(screen.getByText(/État non disponible/)).toBeTruthy();
    expect(screen.getByText("Dépôt GitHub")).toBeTruthy();
    expect(screen.queryByText("Supabase (migrations, conseils de sécurité)")).toBeNull(); // lien absent = bouton absent
  });

  it("signale un déploiement en échec et un déploiement plus récent que la version affichée", async () => {
    render(
      <CodePanel
        chargerEtat={async () => etat}
        chargerDeploiement={async () => ({ statut: "completed", conclusion: "failure", date: "2026-12-14T11:30:00Z", lien: "https://github.com/x", sha: "def5678" })}
      />,
    );
    expect(await screen.findByText("Dernier déploiement en échec (failure)")).toBeTruthy();
    expect(screen.getByText(/Un déploiement plus récent existe/)).toBeTruthy();
  });
});
