// Fichier d'état lu par l'espace « Gestion du code » de l'administration.
// Créé au déploiement (GitHub Actions), puis publié avec le site : il ne contient AUCUNE valeur secrète,
// seulement des faits publics (version, commits, noms de migrations) et la présence oui/non des réglages.
// Usage : node scripts/etat-deploiement.mjs [fichier-de-sortie] [resultat-vitest.json]
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

/** Réglages attendus au build. Seule leur présence est publiée, jamais leur valeur. */
export const REGLAGES_ATTENDUS = [
  { nom: "NEXT_PUBLIC_SUPABASE_URL", role: "Adresse de la base Supabase", obligatoire: true },
  { nom: "NEXT_PUBLIC_SUPABASE_ANON_KEY", role: "Clé publique Supabase", obligatoire: true },
  { nom: "NEXT_PUBLIC_SITE_URL", role: "Adresse publique du site (référencement)", obligatoire: true },
  { nom: "NEXT_PUBLIC_WHATSAPP_NUMBER", role: "Numéro WhatsApp de la boutique", obligatoire: false },
  { nom: "NEXT_PUBLIC_CONTACT_EMAIL", role: "E-mail de contact affiché", obligatoire: false },
  { nom: "NEXT_PUBLIC_DEMO_MODE", role: "Mode démonstration (true ou false)", obligatoire: false },
];

function git(args, cwd) {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

export function lireTests(fichier) {
  if (!fichier || !existsSync(fichier)) return { statut: "inconnu", total: null, reussis: null, echoues: null };
  try {
    const r = JSON.parse(readFileSync(fichier, "utf8"));
    const echoues = Number(r.numFailedTests ?? 0);
    return {
      statut: echoues === 0 && r.success !== false ? "reussis" : "echecs",
      total: Number(r.numTotalTests ?? 0),
      reussis: Number(r.numPassedTests ?? 0),
      echoues,
    };
  } catch {
    return { statut: "inconnu", total: null, reussis: null, echoues: null };
  }
}

/**
 * @param {{ racine: string, env: Record<string, string | undefined>, maintenant?: Date, fichierTests?: string }} options
 */
export function construireEtat({ racine, env, maintenant = new Date(), fichierTests = undefined }) {
  const pkg = JSON.parse(readFileSync(join(racine, "package.json"), "utf8"));
  const sep = "\u001f";
  const journal = git(["log", "-10", `--format=%H${sep}%cI${sep}%s`], racine)
    .split("\n")
    .filter(Boolean)
    .map((ligne) => {
      const [sha, date, message] = ligne.split(sep);
      return { sha: sha.slice(0, 7), date, message };
    });
  const dossierMigrations = join(racine, "supabase", "migrations");
  const migrations = existsSync(dossierMigrations)
    ? readdirSync(dossierMigrations).filter((f) => f.endsWith(".sql")).sort()
    : [];
  const depot = env.GITHUB_REPOSITORY ? `https://github.com/${env.GITHUB_REPOSITORY}` : null;
  return {
    genere_le: maintenant.toISOString(),
    version: pkg.version,
    branche: env.GITHUB_REF_NAME || git(["rev-parse", "--abbrev-ref", "HEAD"], racine) || null,
    commit: journal[0] ?? null,
    derniers_changements: journal,
    migrations_du_depot: migrations,
    reglages: REGLAGES_ATTENDUS.map((r) => ({ ...r, present: Boolean(env[r.nom]?.trim()) })),
    tests: lireTests(fichierTests),
    liens: {
      depot,
      actions: depot ? `${depot}/actions` : null,
      execution: depot && env.GITHUB_RUN_ID ? `${depot}/actions/runs/${env.GITHUB_RUN_ID}` : null,
      // Liens génériques : le fichier est public, il ne nomme pas le projet Supabase.
      supabase: "https://supabase.com/dashboard/projects",
    },
  };
}

const lanceDirectement = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop());
if (lanceDirectement) {
  const sortie = process.argv[2] ?? "public/etat-deploiement.json";
  const etat = construireEtat({ racine: process.cwd(), env: process.env, fichierTests: process.argv[3] });
  mkdirSync(dirname(sortie), { recursive: true });
  writeFileSync(sortie, `${JSON.stringify(etat, null, 2)}\n`);
  console.log(`État écrit dans ${sortie} (${etat.derniers_changements.length} commits, ${etat.migrations_du_depot.length} migrations).`);
}
