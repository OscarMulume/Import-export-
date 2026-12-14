"use client";

import { useCallback, useEffect, useState } from "react";
import { Feedback } from "./fields";

/** Contenu de public/etat-deploiement.json, créé au déploiement par scripts/etat-deploiement.mjs. */
export type EtatDeploiement = {
  genere_le: string;
  version: string;
  branche: string | null;
  commit: { sha: string; date: string; message: string } | null;
  derniers_changements: { sha: string; date: string; message: string }[];
  migrations_du_depot: string[];
  reglages: { nom: string; role: string; obligatoire: boolean; present: boolean }[];
  tests: { statut: "reussis" | "echecs" | "inconnu"; total: number | null; reussis: number | null; echoues: number | null };
  liens: {
    depot: string | null;
    actions: string | null;
    execution: string | null;
    supabase: string | null;
  };
};

/** Dernière exécution du déploiement, lue sur l'API publique de GitHub (dépôt public, sans clé). */
export type DernierDeploiement = { statut: string; conclusion: string | null; date: string; lien: string; sha: string };

export const DEPOT_GITHUB = "OscarMulume/Import-export-";

const dateFr = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kinshasa" }).format(new Date(iso));

function etatDeploiementTexte(d: DernierDeploiement): { texte: string; ton: "ok" | "attente" | "erreur" } {
  if (d.statut !== "completed") return { texte: "Déploiement en cours", ton: "attente" };
  if (d.conclusion === "success") return { texte: "Dernier déploiement réussi", ton: "ok" };
  return { texte: `Dernier déploiement en échec (${d.conclusion ?? "inconnu"})`, ton: "erreur" };
}

const TON = {
  ok: "border-emerald-600/40 bg-emerald-600/10",
  attente: "border-amber-600/40 bg-amber-600/10",
  erreur: "border-red-600/40 bg-red-600/10",
} as const;

export function CodePanel({
  chargerEtat = async () => {
    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    const reponse = await fetch(`${base}/etat-deploiement.json`, { cache: "no-store" });
    if (!reponse.ok) return null;
    return (await reponse.json()) as EtatDeploiement;
  },
  chargerDeploiement = async () => {
    const reponse = await fetch(
      `https://api.github.com/repos/${DEPOT_GITHUB}/actions/workflows/pages.yml/runs?branch=main&per_page=1`,
      { headers: { Accept: "application/vnd.github+json" } },
    );
    if (!reponse.ok) return null;
    const donnees = (await reponse.json()) as {
      workflow_runs?: { status: string; conclusion: string | null; updated_at: string; html_url: string; head_sha: string }[];
    };
    const run = donnees.workflow_runs?.[0];
    return run
      ? { statut: run.status, conclusion: run.conclusion, date: run.updated_at, lien: run.html_url, sha: run.head_sha.slice(0, 7) }
      : null;
  },
}: {
  chargerEtat?: () => Promise<EtatDeploiement | null>;
  chargerDeploiement?: () => Promise<DernierDeploiement | null>;
}) {
  const [etat, setEtat] = useState<EtatDeploiement | null | undefined>(undefined);
  const [deploiement, setDeploiement] = useState<DernierDeploiement | null | undefined>(undefined);

  const charger = useCallback(async () => {
    const [e, d] = await Promise.all([chargerEtat().catch(() => null), chargerDeploiement().catch(() => null)]);
    setEtat(e);
    setDeploiement(d);
  }, [chargerEtat, chargerDeploiement]);

  useEffect(() => {
    queueMicrotask(() => void charger());
  }, [charger]);

  if (etat === undefined) return <p className="text-sm text-muted">Chargement…</p>;

  const manquants = etat?.reglages.filter((r) => r.obligatoire && !r.present) ?? [];
  const enRetard = Boolean(etat?.commit && deploiement && deploiement.sha !== etat.commit.sha);

  return (
    <section aria-labelledby="code-titre" className="space-y-5">
      <div>
        <h2 id="code-titre" className="text-xl font-semibold">
          Gestion du code
        </h2>
        <p className="text-sm text-muted">
          Écran réservé au propriétaire. Ces informations sont publiques : elles viennent du fichier créé au
          déploiement et de l’API publique de GitHub. Aucune clé n’est utilisée ni affichée ici.
        </p>
      </div>

      {!etat ? (
        <Feedback
          tone="error"
          message="Le fichier d’état est absent : il est créé au déploiement sur GitHub Pages. En local, lancez « node scripts/etat-deploiement.mjs »."
        />
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <div className="card p-4">
              <p className="text-xs text-muted">Version en ligne</p>
              <p className="mt-1 text-2xl font-semibold">{etat.version}</p>
              <p className="mt-1 text-xs text-muted">
                Commit {etat.commit?.sha ?? "inconnu"} · publiée le {dateFr(etat.genere_le)}
              </p>
            </div>
            <div className={`card border p-4 ${deploiement ? TON[etatDeploiementTexte(deploiement).ton] : ""}`}>
              <p className="text-xs text-muted">Déploiement GitHub Pages</p>
              {deploiement ? (
                <>
                  <p className="mt-1 font-semibold">{etatDeploiementTexte(deploiement).texte}</p>
                  <p className="mt-1 text-xs text-muted">
                    {dateFr(deploiement.date)} · commit {deploiement.sha} ·{" "}
                    <a className="underline" href={deploiement.lien} target="_blank" rel="noreferrer">
                      voir sur GitHub
                    </a>
                  </p>
                  {enRetard ? (
                    <p className="mt-1 text-xs">Un déploiement plus récent existe : rechargez la page après sa fin.</p>
                  ) : null}
                </>
              ) : (
                <p className="mt-1 text-sm">État non disponible (GitHub injoignable ou limite de requêtes atteinte).</p>
              )}
            </div>
            <div className={`card border p-4 ${TON[etat.tests.statut === "reussis" ? "ok" : etat.tests.statut === "echecs" ? "erreur" : "attente"]}`}>
              <p className="text-xs text-muted">Tests avant publication</p>
              <p className="mt-1 font-semibold">
                {etat.tests.statut === "reussis"
                  ? `${etat.tests.reussis} sur ${etat.tests.total} réussis`
                  : etat.tests.statut === "echecs"
                    ? `${etat.tests.echoues} en échec sur ${etat.tests.total}`
                    : "Résultat non enregistré"}
              </p>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="card space-y-2 p-4">
              <h3 className="font-semibold">Réglages du site</h3>
              {manquants.length ? (
                <p className="text-sm">
                  {manquants.length} réglage{manquants.length > 1 ? "s" : ""} obligatoire{manquants.length > 1 ? "s" : ""}{" "}
                  manquant{manquants.length > 1 ? "s" : ""}.
                </p>
              ) : (
                <p className="text-sm text-muted">Tous les réglages obligatoires sont présents.</p>
              )}
              <ul className="space-y-1 text-sm" aria-label="Réglages présents ou manquants">
                {etat.reglages.map((r) => (
                  <li key={r.nom} className="flex justify-between gap-3">
                    <span>
                      {r.role} <span className="text-xs text-muted">({r.nom})</span>
                    </span>
                    <span className="shrink-0 font-medium">{r.present ? "présent" : r.obligatoire ? "manquant" : "non renseigné"}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="card space-y-2 p-4">
              <h3 className="font-semibold">Derniers changements du code</h3>
              {etat.derniers_changements.length ? (
                <ol className="space-y-1 text-sm">
                  {etat.derniers_changements.map((c) => (
                    <li key={c.sha}>
                      <span className="font-mono text-xs">{c.sha}</span> · {c.message}{" "}
                      <span className="text-xs text-muted">({dateFr(c.date)})</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-muted">Aucune donnée.</p>
              )}
            </div>
          </div>

          <div className="card space-y-2 p-4">
            <h3 className="font-semibold">Migrations Supabase</h3>
            <p className="text-sm text-muted">
              Migrations présentes dans le code. Leur état dans la base (appliquée ou en attente) se lit dans Supabase,
              projet pos-pro-msec, rubrique « Database › Migrations » : le site public n’a pas le droit de le consulter.
            </p>
            <ul className="space-y-1 font-mono text-xs">
              {etat.migrations_du_depot.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>

          <div className="card space-y-2 p-4">
            <h3 className="font-semibold">Agir</h3>
            <ul className="flex flex-wrap gap-2">
              {[
                ["Dépôt GitHub", etat.liens.depot],
                ["Déploiements (Actions)", etat.liens.actions],
                ["Supabase (migrations, conseils de sécurité)", etat.liens.supabase],
              ]
                .filter((l): l is [string, string] => Boolean(l[1]))
                .map(([libelle, lien]) => (
                  <li key={libelle}>
                    <a className="btn btn-ghost btn-compact" href={lien} target="_blank" rel="noreferrer">
                      {libelle}
                    </a>
                  </li>
                ))}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}
