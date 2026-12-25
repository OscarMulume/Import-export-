"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { AdminSession } from "@/lib/store/types";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback, Field } from "./fields";
import { CodePanel } from "./code-panel";
import { DashboardPanel } from "./dashboard-panel";
import { OrdersPanel } from "./orders-panel";
import { ProductsPanel } from "./products-panel";
import { PurchasesPanel } from "./purchases-panel";
import { SettingsPanel, ZonesPanel } from "./settings-panels";
import { ShowcasePanel } from "./showcase-panel";
import { ChatPanel } from "./chat-panel";
import { SuppliersPanel } from "./suppliers-panel";
import { JournalPanel } from "./journal-panel";
import { PreordersPanel } from "./preorders-panel";
import { PromoCodesPanel } from "./promo-codes-panel";
import { ReviewsPanel } from "./reviews-panel";
import { TeamPanel } from "./team-panel";
import { SecondFactorChallenge, SecondFactorSetup } from "./second-factor";

type Tab =
  | "resume"
  | "commandes"
  | "produits"
  | "vitrine"
  | "discussions"
  | "avis"
  | "promo"
  | "precommandes"
  | "fournisseurs"
  | "achats"
  | "livraison"
  | "reglages"
  | "equipe"
  | "journal";

type Espace = "site" | "code";

/** Espace « Gestion du site » : le travail quotidien du gérant. */
const TABS: { id: Tab; label: string; ownerOnly?: boolean }[] = [
  { id: "resume", label: "Tableau de bord" },
  { id: "commandes", label: "Commandes" },
  { id: "produits", label: "Produits et stock" },
  { id: "vitrine", label: "Vitrine" },
  { id: "discussions", label: "Discussions" },
  { id: "avis", label: "Avis clients" },
  { id: "promo", label: "Codes promo" },
  { id: "precommandes", label: "Précommandes" },
  { id: "fournisseurs", label: "Fournisseurs" },
  { id: "achats", label: "Achats en Chine" },
  { id: "livraison", label: "Livraison" },
  { id: "reglages", label: "Paiements et réglages" },
  { id: "equipe", label: "Équipe et rôles", ownerOnly: true },
  { id: "journal", label: "Journal", ownerOnly: true },
];

function GoogleSignIn({ onError }: { onError: (message: string) => void }) {
  const { backend } = useStore();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-primary w-full"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await backend().signInWithGoogle();
        } catch (cause) {
          onError(errorMessage(cause));
          setBusy(false);
        }
      }}
    >
      {busy ? "Ouverture de Google…" : "Continuer avec Google (Gmail)"}
    </button>
  );
}

function EmailLinkSignIn() {
  const { backend } = useStore();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await backend().sendSignInLink(email);
      setNotice("Demande prise en compte. Si l’adresse est autorisée, un lien de connexion arrive par e-mail ; ouvrez-le sur cet appareil.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3" aria-label="Connexion par lien e-mail">
      <Field id="admin-lien-email" label="Recevoir un lien de connexion par e-mail">
        <input
          id="admin-lien-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={adminInput}
          required
        />
      </Field>
      <Feedback message={error} tone="error" />
      <Feedback message={notice} tone="ok" />
      <button type="submit" className="btn btn-ghost w-full" disabled={busy}>
        {busy ? "Envoi…" : "Recevoir le lien"}
      </button>
    </form>
  );
}

function PasswordForm({ onSignedIn }: { onSignedIn: (session: AdminSession) => void }) {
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
    <form onSubmit={handleSubmit} className="space-y-4" aria-label="Connexion par mot de passe">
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

function LoginForm({ onSignedIn }: { onSignedIn: (session: AdminSession) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [withPassword, setWithPassword] = useState(false);
  return (
    <div className="card mx-auto max-w-md space-y-5 p-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold">Connexion à l’administration</h2>
        <p className="text-sm text-muted">
          Réservé au propriétaire et à son équipe. Seules les adresses autorisées et confirmées par e-mail ont
          accès aux commandes.
        </p>
      </div>
      <GoogleSignIn onError={setError} />
      <Feedback message={error} tone="error" />
      <div className="border-t border-line pt-4">
        <EmailLinkSignIn />
      </div>
      <div className="border-t border-line pt-4">
        {withPassword ? (
          <PasswordForm onSignedIn={onSignedIn} />
        ) : (
          <button
            type="button"
            className="w-full text-sm text-accent hover:underline"
            onClick={() => setWithPassword(true)}
          >
            Se connecter avec un mot de passe
          </button>
        )}
      </div>
    </div>
  );
}

export function AdminApp() {
  const { backend, mode } = useStore();
  const [session, setSession] = useState<AdminSession | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>("resume");
  const [espace, setEspace] = useState<Espace>("site");
  const [error, setError] = useState<string | null>(null);

  const loadSession = useCallback(async () => {
    try {
      setSession(await backend().getSession());
    } catch (cause) {
      setError(errorMessage(cause));
      setSession(null);
    }
  }, [backend]);

  // Traçabilité : chaque connexion d'un membre de l'équipe est notée dans le journal (une fois par 10 minutes).
  const signedInAdmin = Boolean(session?.isAdmin);
  useEffect(() => {
    if (signedInAdmin) void backend().logAdminSignIn();
  }, [backend, signedInAdmin]);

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

  if (session.secondFactor === "pending") {
    return (
      <SecondFactorChallenge
        email={session.email}
        onVerified={(updated) => setSession(updated)}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  if (!session.emailConfirmed) {
    return (
      <div className="card mx-auto max-w-md space-y-3 p-6">
        <h2 className="text-xl font-semibold">Adresse e-mail à confirmer</h2>
        <p className="text-sm text-muted">
          Vous êtes connecté avec {session.email}. Ouvrez le lien de confirmation reçu à cette adresse, puis
          reconnectez-vous. L’administration reste fermée tant que l’adresse n’est pas confirmée.
        </p>
        <button type="button" className="btn btn-ghost" onClick={() => void handleSignOut()}>
          Se déconnecter
        </button>
      </div>
    );
  }

  if (!session.isAdmin) {
    return (
      <div className="card mx-auto max-w-md space-y-3 p-6">
        <h2 className="text-xl font-semibold">Accès non autorisé</h2>
        <p className="text-sm text-muted">
          Vous êtes connecté avec {session.email}, mais cette adresse n’est pas autorisée à gérer la boutique.
          Le propriétaire peut l’ajouter dans l’onglet Équipe.
        </p>
        <button type="button" className="btn btn-ghost" onClick={() => void handleSignOut()}>
          Se déconnecter
        </button>
      </div>
    );
  }

  const isOwner = session.role === "owner";
  const tabs = TABS.filter((item) => !item.ownerOnly || isOwner);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {mode === "local"
            ? "Démonstration locale : vos changements restent dans ce navigateur."
            : `Connecté : ${session.email} (${isOwner ? "propriétaire" : "administrateur"})`}
        </p>
        {mode === "supabase" ? (
          <button type="button" className="btn btn-ghost btn-compact" onClick={() => void handleSignOut()}>
            Se déconnecter
          </button>
        ) : null}
      </div>

      {mode === "supabase" ? <SecondFactorSetup session={session} onChanged={(updated) => setSession(updated)} /> : null}

      <nav aria-label="Espaces de l’administration" className="flex flex-wrap gap-2">
        {(
          [
            { id: "site", label: "Gestion du site", visible: true },
            { id: "code", label: "Gestion du code", visible: isOwner },
          ] as const
        )
          .filter((item) => item.visible)
          .map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={espace === item.id}
              className={espace === item.id ? "btn btn-primary" : "btn btn-ghost"}
              onClick={() => setEspace(item.id)}
            >
              {item.label}
            </button>
          ))}
      </nav>

      {espace === "code" && isOwner ? (
        <CodePanel />
      ) : (
        <>
          <div role="tablist" aria-label="Menu de la gestion du site" className="flex flex-wrap gap-2">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`onglet-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls={`panneau-${item.id}`}
                className={
                  tab === item.id
                    ? "badge min-h-11 border border-accent bg-accent-soft px-4 py-2 text-accent-strong"
                    : "badge min-h-11 border border-line bg-surface-solid px-4 py-2 hover:border-accent"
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
            {tab === "vitrine" ? <ShowcasePanel /> : null}
            {tab === "discussions" ? <ChatPanel /> : null}
            {tab === "avis" ? <ReviewsPanel /> : null}
            {tab === "promo" ? <PromoCodesPanel /> : null}
            {tab === "precommandes" ? <PreordersPanel isOwner={isOwner} /> : null}
            {tab === "fournisseurs" ? <SuppliersPanel /> : null}
            {tab === "achats" ? <PurchasesPanel /> : null}
            {tab === "livraison" ? <ZonesPanel /> : null}
            {tab === "reglages" ? <SettingsPanel isOwner={isOwner} /> : null}
            {tab === "equipe" && isOwner ? <TeamPanel /> : null}
            {tab === "journal" && isOwner ? <JournalPanel /> : null}
          </div>
        </>
      )}
    </div>
  );
}
