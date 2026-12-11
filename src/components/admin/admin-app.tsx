"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { AdminSession } from "@/lib/store/types";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback, Field } from "./fields";
import { DashboardPanel } from "./dashboard-panel";
import { OrdersPanel } from "./orders-panel";
import { ProductsPanel } from "./products-panel";
import { PurchasesPanel } from "./purchases-panel";
import { SettingsPanel, ZonesPanel } from "./settings-panels";

type Tab = "resume" | "commandes" | "produits" | "achats" | "livraison" | "reglages";

const TABS: { id: Tab; label: string }[] = [
  { id: "resume", label: "Résumé" },
  { id: "commandes", label: "Commandes" },
  { id: "produits", label: "Produits et stock" },
  { id: "achats", label: "Achats en Chine" },
  { id: "livraison", label: "Livraison" },
  { id: "reglages", label: "Réglages" },
];

function LoginForm({ onSignedIn }: { onSignedIn: (session: AdminSession) => void }) {
  const { backend } = useStore();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (creating) {
        if (password.length < 10) {
          setError("Choisissez un mot de passe d’au moins 10 caractères.");
          return;
        }
        const { needsConfirmation } = await backend().signUp(email, password);
        if (needsConfirmation) {
          setNotice("Compte créé. Ouvrez le lien reçu par e-mail pour confirmer l’adresse, puis connectez-vous.");
          setCreating(false);
          return;
        }
      }
      onSignedIn(await backend().signIn(email, password));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card mx-auto max-w-md space-y-4 p-6">
      <h2 className="text-xl font-semibold">{creating ? "Créer le compte administrateur" : "Connexion"}</h2>
      <p className="text-sm text-muted">
        Réservé au gérant de la boutique. Seules les adresses autorisées dans la base ont accès aux
        commandes.
      </p>
      <Field id="admin-email" label="E-mail">
        <input
          id="admin-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={adminInput}
          required
        />
      </Field>
      <Field id="admin-mdp" label="Mot de passe" hint={creating ? "10 caractères minimum." : undefined}>
        <input
          id="admin-mdp"
          type="password"
          autoComplete={creating ? "new-password" : "current-password"}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={adminInput}
          required
        />
      </Field>
      <Feedback message={error} tone="error" />
      <Feedback message={notice} tone="ok" />
      <button type="submit" className="btn btn-primary w-full" disabled={busy}>
        {busy ? "Patientez…" : creating ? "Créer le compte" : "Se connecter"}
      </button>
      <button
        type="button"
        className="w-full text-sm text-accent hover:underline"
        onClick={() => {
          setCreating(!creating);
          setError(null);
        }}
      >
        {creating ? "J’ai déjà un compte" : "Première fois ? Créer le compte"}
      </button>
    </form>
  );
}

export function AdminApp() {
  const { backend, mode } = useStore();
  const [session, setSession] = useState<AdminSession | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("resume");
  const [error, setError] = useState<string | null>(null);

  const loadSession = useCallback(async () => {
    try {
      setSession(await backend().getSession());
    } catch (cause) {
      setError(errorMessage(cause));
      setSession(null);
    }
  }, [backend]);

  useEffect(() => {
    queueMicrotask(() => void loadSession());
  }, [loadSession]);

  async function handleSignOut() {
    await backend().signOut();
    setSession(null);
  }

  if (session === undefined) {
    return <p className="text-sm text-muted">Chargement…</p>;
  }

  if (!session) {
    return (
      <>
        <Feedback message={error} tone="error" />
        <LoginForm onSignedIn={setSession} />
      </>
    );
  }

  if (!session.isAdmin) {
    return (
      <div className="card mx-auto max-w-md space-y-3 p-6">
        <h2 className="text-xl font-semibold">Accès non autorisé</h2>
        <p className="text-sm text-muted">
          Vous êtes connecté avec {session.email}, mais cette adresse n’est pas encore autorisée à gérer la
          boutique. L’autorisation s’ajoute dans la base (table des administrateurs).
        </p>
        <button type="button" className="btn btn-ghost" onClick={() => void handleSignOut()}>
          Se déconnecter
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {mode === "local"
            ? "Démonstration locale : vos changements restent dans ce navigateur."
            : `Connecté : ${session.email}`}
        </p>
        {mode === "supabase" ? (
          <button type="button" className="btn btn-ghost btn-compact" onClick={() => void handleSignOut()}>
            Se déconnecter
          </button>
        ) : null}
      </div>

      <div role="tablist" aria-label="Sections de l’administration" className="flex flex-wrap gap-2">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`onglet-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`panneau-${item.id}`}
            className={
              tab === item.id
                ? "badge border border-accent bg-accent-soft px-4 py-2 text-accent"
                : "badge border border-line bg-surface-solid px-4 py-2 hover:border-accent"
            }
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panneau-${tab}`} aria-labelledby={`onglet-${tab}`}>
        {tab === "resume" ? <DashboardPanel onOpen={setTab} /> : null}
        {tab === "commandes" ? <OrdersPanel /> : null}
        {tab === "produits" ? <ProductsPanel /> : null}
        {tab === "achats" ? <PurchasesPanel /> : null}
        {tab === "livraison" ? <ZonesPanel /> : null}
        {tab === "reglages" ? <SettingsPanel /> : null}
      </div>
    </div>
  );
}
