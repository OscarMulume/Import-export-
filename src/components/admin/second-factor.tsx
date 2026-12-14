"use client";

import { useState, type FormEvent } from "react";
import type { AdminSession, SecondFactorEnrollment } from "@/lib/store";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback, Field } from "./fields";

function CodeInput({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  return (
    <input
      id={id}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9 ]*"
      maxLength={7}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={`${adminInput} font-mono tracking-widest`}
      required
    />
  );
}

/** Écran demandé après la connexion quand la double authentification est activée. */
export function SecondFactorChallenge({
  email,
  onVerified,
  onSignOut,
}: {
  email: string;
  onVerified: (session: AdminSession | null) => void;
  onSignOut: () => void;
}) {
  const { backend } = useStore();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onVerified(await backend().verifySecondFactor(code));
    } catch (cause) {
      setError(errorMessage(cause));
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card mx-auto max-w-md space-y-4 p-6" aria-label="Code de connexion">
      <h2 className="text-xl font-semibold">Code de connexion</h2>
      <p className="text-sm text-muted">
        Connecté avec {email}. Ouvrez votre application d’authentification et saisissez le code à 6 chiffres
        d’Import-Export.
      </p>
      <Field id="code-2fa" label="Code à 6 chiffres">
        <CodeInput id="code-2fa" value={code} onChange={setCode} />
      </Field>
      <Feedback message={error} tone="error" />
      <button type="submit" className="btn btn-primary w-full" disabled={busy}>
        {busy ? "Vérification…" : "Valider"}
      </button>
      <button type="button" className="w-full text-sm text-accent hover:underline" onClick={onSignOut}>
        Se déconnecter
      </button>
    </form>
  );
}

/** Activation de la double authentification, depuis l'administration. */
export function SecondFactorSetup({
  session,
  onChanged,
}: {
  session: AdminSession;
  onChanged: (session: AdminSession | null) => void;
}) {
  const { backend } = useStore();
  const [enrollment, setEnrollment] = useState<SecondFactorEnrollment | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      setEnrollment(await backend().startSecondFactor());
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!enrollment) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await backend().verifySecondFactor(code, enrollment.factorId);
      setEnrollment(null);
      setCode("");
      onChanged(updated);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="card p-4 text-sm">
      <summary className="cursor-pointer font-semibold">
        Sécurité de la connexion :{" "}
        {session.secondFactor === "on" ? "double authentification activée" : "double authentification non activée"}
      </summary>
      <div className="mt-3 space-y-3">
        {session.secondFactor === "on" ? (
          <p className="text-muted">
            Un code de votre application vous est demandé à chaque connexion : un mot de passe ou un lien e-mail
            volé ne suffit plus pour ouvrir l’administration. Téléphone perdu : le propriétaire retire le code depuis
            le tableau de bord Supabase, sur la fiche de votre compte.
          </p>
        ) : (
          <>
            <p className="text-muted">
              Ajoutez un code à 6 chiffres qui change toutes les 30 secondes, fourni par une application gratuite
              (Google Authenticator, Microsoft Authenticator…). Il sera demandé à chaque connexion.
            </p>
            {!enrollment ? (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void start()}>
                {busy ? "Préparation…" : "Activer la double authentification"}
              </button>
            ) : (
              <form onSubmit={confirm} className="space-y-3" aria-label="Activer la double authentification">
                <p>1. Dans l’application, ajoutez un compte en scannant ce QR code :</p>
                {/* Image générée par Supabase (data URL SVG), pas une ressource externe. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={enrollment.qrCode}
                  alt="QR code à scanner avec l’application d’authentification"
                  width={180}
                  height={180}
                  className="rounded-xl bg-white p-2"
                />
                <p className="text-xs text-muted">
                  Scan impossible ? Saisissez cette clé à la main : <span className="break-all font-mono">{enrollment.secret}</span>
                </p>
                <Field id="code-activation" label="2. Saisissez le code affiché par l’application">
                  <CodeInput id="code-activation" value={code} onChange={setCode} />
                </Field>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? "Vérification…" : "Confirmer l’activation"}
                </button>
              </form>
            )}
          </>
        )}
        <Feedback message={error} tone="error" />
      </div>
    </details>
  );
}
