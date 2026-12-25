"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import {
  CODE_PATTERN,
  MAX_ADDRESSES,
  isValidEmail,
  maskedPhone,
  validateAddress,
  type CodeChannel,
  type CodeChannels,
  type CustomerAccount,
  type SavedAddressDraft,
} from "@/lib/customer-account";
import { formatDualPrice } from "@/lib/money";
import { formatOrderDate, orderStatusLabel, orderStatusTone } from "@/lib/order";
import { StoreError } from "@/lib/store/types";
import { useStore } from "@/lib/store-context";
import { useCustomerSession } from "@/lib/use-customer-session";

const field = "w-full min-h-11 rounded-xl border border-line bg-surface-solid px-3 text-sm outline-none focus:border-accent";

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Une erreur est survenue. Réessayez.";
}

/** Connexion par code : numéro, puis code à 6 chiffres. */
function SignIn() {
  const { backend } = useStore();
  const [, setSession] = useCustomerSession();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [channels, setChannels] = useState<CodeChannels>({ sms: true, email: false });
  const [channel, setChannel] = useState<CodeChannel>("sms");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  useEffect(() => {
    let alive = true;
    void backend()
      .customerCodeChannels()
      .then((open) => {
        if (!alive) return;
        setChannels(open);
        if (!open.sms && open.email) setChannel("email");
      });
    return () => {
      alive = false;
    };
  }, [backend]);

  async function ask(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await backend().requestCustomerCode(phone, channel);
      setDemoCode(result.demoCode ?? null);
      setSentTo(result.to ?? null);
      setStep("code");
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (!CODE_PATTERN.test(code.trim())) {
      setError("Tapez les 6 chiffres du code reçu.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setSession(await backend().verifyCustomerCode(phone, code));
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        Connectez-vous avec votre numéro pour retrouver toutes vos commandes, sur n’importe quel téléphone, et vos
        adresses de livraison. Pas de mot de passe : vous recevez un code. Commander sans compte reste possible.
      </p>
      {step === "phone" ? (
        <form onSubmit={ask} className="space-y-2">
          {channels.sms && channels.email ? (
            <fieldset className="flex flex-wrap gap-2">
              <legend className="mb-1 text-sm font-medium">Recevoir le code</legend>
              {(["sms", "email"] as const).map((option) => (
                <label
                  key={option}
                  className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm ${channel === option ? "border-accent bg-accent/10" : "border-line"}`}
                >
                  <input type="radio" name={`${id}-canal`} value={option} checked={channel === option} onChange={() => setChannel(option)} />
                  {option === "sms" ? "Par SMS" : "Par e-mail"}
                </label>
              ))}
            </fieldset>
          ) : null}
          {channel === "email" ? (
            <p className="text-xs text-muted">
              Le code part vers l’adresse e-mail que vous avez déjà confirmée dans votre compte. La première fois, demandez-le par SMS.
            </p>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1">
            <label htmlFor={`${id}-tel`} className="text-sm font-medium">
              Votre numéro de téléphone
            </label>
            <input
              id={`${id}-tel`}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+243 …"
              className={field}
              required
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Envoi…" : "Recevoir un code"}
          </button>
          </div>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-2">
          {demoCode ? (
            <p className="rounded-xl bg-warning/10 p-3 text-sm" role="status">
              <strong>Démonstration :</strong> aucun {channel === "email" ? "e-mail" : "SMS"} n’est envoyé. Votre code est{" "}
              <span className="font-mono text-base font-semibold">{demoCode}</span>.
            </p>
          ) : (
            <p className="text-sm text-muted" role="status">
              {channel === "email" ? `Code envoyé par e-mail à ${sentTo ?? "votre adresse"}` : `Code envoyé par SMS au ${phone}`}. Il est
              valable 10 minutes.
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1">
              <label htmlFor={`${id}-code`} className="text-sm font-medium">
                Code à 6 chiffres
              </label>
              <input
                id={`${id}-code`}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                className={`${field} font-mono tracking-[0.3em]`}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Vérification…" : "Se connecter"}
            </button>
          </div>
          <button
            type="button"
            className="min-h-11 text-sm text-accent hover:underline"
            onClick={() => {
              setStep("phone");
              setCode("");
              setDemoCode(null);
              setSentTo(null);
              setError(null);
            }}
          >
            Changer de numéro ou redemander un code
          </button>
        </form>
      )}
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Adresse e-mail du compte : la confirmer avec un code permet ensuite de se connecter par e-mail. */
function EmailSection({ account, token, onChange }: { account: CustomerAccount; token: string; onChange: () => void }) {
  const { backend } = useStore();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<{ to: string; demoCode?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!isValidEmail(email)) {
      setError("Indiquez une adresse e-mail valide.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await backend().requestEmailLink(token, email);
      setPending({ to: result.to ?? email.trim(), demoCode: result.demoCode });
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!CODE_PATTERN.test(code.trim())) {
      setError("Tapez les 6 chiffres du code reçu.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await backend().confirmCustomerEmail(token, code);
      setPending(null);
      setEmail("");
      setCode("");
      onChange();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await backend().removeCustomerEmail(token);
      onChange();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <h3 className="text-title">Mon adresse e-mail</h3>
      {account.email && !pending ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3 text-sm">
          <p>
            <span className="font-medium">{account.email}</span>
            <span className="ml-2 badge">Confirmée</span>
          </p>
          <button type="button" className="min-h-11 px-2 text-xs text-danger hover:underline" disabled={busy} onClick={() => void remove()}>
            Retirer
          </button>
        </div>
      ) : null}
      {!account.email && !pending ? (
        <p className="text-sm text-muted">
          Ajoutez une adresse e-mail pour recevoir vos codes de connexion par e-mail plutôt que par SMS.
        </p>
      ) : null}
      {pending ? (
        <form onSubmit={confirm} className="space-y-2 rounded-xl bg-surface-alt p-3">
          {pending.demoCode ? (
            <p className="rounded-xl bg-warning/10 p-3 text-sm" role="status">
              <strong>Démonstration :</strong> aucun e-mail n’est envoyé. Votre code est{" "}
              <span className="font-mono text-base font-semibold">{pending.demoCode}</span>.
            </p>
          ) : (
            <p className="text-sm text-muted" role="status">
              Code envoyé à {pending.to}. Il est valable 10 minutes.
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1">
              <label htmlFor={`${id}-code`} className="text-xs font-medium text-muted">
                Code reçu par e-mail
              </label>
              <input
                id={`${id}-code`}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                className={`${field} font-mono tracking-[0.3em]`}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Confirmer l’adresse
            </button>
          </div>
          <button type="button" className="min-h-11 text-sm text-accent hover:underline" onClick={() => setPending(null)}>
            Annuler
          </button>
        </form>
      ) : (
        <form onSubmit={send} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1">
            <label htmlFor={`${id}-email`} className="text-xs font-medium text-muted">
              {account.email ? "Changer d’adresse e-mail" : "Adresse e-mail"}
            </label>
            <input
              id={`${id}-email`}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              maxLength={254}
              onChange={(event) => setEmail(event.target.value)}
              className={field}
            />
          </div>
          <button type="submit" className="btn btn-ghost" disabled={busy}>
            {busy ? "Envoi…" : "Recevoir un code"}
          </button>
        </form>
      )}
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Addresses({ account, token, onChange }: { account: CustomerAccount; token: string; onChange: () => void }) {
  const { backend, zones } = useStore();
  const communes = zones.filter((z) => z.active).flatMap((z) => z.communes).sort((a, b) => a.localeCompare(b, "fr"));
  const empty: SavedAddressDraft = { label: "", commune: "", address: "" };
  const [draft, setDraft] = useState<SavedAddressDraft>(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  async function save(event: FormEvent) {
    event.preventDefault();
    const problem = validateAddress(draft, communes);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await backend().saveCustomerAddress(token, draft);
      setDraft(empty);
      onChange();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function remove(addressId: string) {
    setBusy(true);
    try {
      await backend().deleteCustomerAddress(token, addressId);
      onChange();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <h3 className="text-title">Mes adresses</h3>
      {account.addresses.length === 0 ? <p className="text-sm text-muted">Aucune adresse enregistrée.</p> : null}
      <ul className="space-y-2">
        {account.addresses.map((address) => (
          <li key={address.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-line p-3 text-sm">
            <div>
              <p className="font-medium">{address.label}</p>
              <p className="text-muted">
                {address.address}, {address.commune}
              </p>
            </div>
            <button type="button" className="min-h-11 px-2 text-xs text-danger hover:underline" disabled={busy} onClick={() => void remove(address.id)}>
              Supprimer
            </button>
          </li>
        ))}
      </ul>
      {account.addresses.length < MAX_ADDRESSES ? (
        <form onSubmit={save} className="grid gap-2 rounded-xl bg-surface-alt p-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor={`${id}-nom`} className="text-xs font-medium text-muted">
              Nom de l’adresse
            </label>
            <input id={`${id}-nom`} value={draft.label} maxLength={40} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Maison, Bureau…" className={field} />
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-commune`} className="text-xs font-medium text-muted">
              Commune
            </label>
            <select id={`${id}-commune`} value={draft.commune} onChange={(e) => setDraft({ ...draft, commune: e.target.value })} className={field}>
              <option value="">Choisir…</option>
              {communes.map((commune) => (
                <option key={commune} value={commune}>
                  {commune}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <label htmlFor={`${id}-adresse`} className="text-xs font-medium text-muted">
              Adresse (avenue, numéro, repère)
            </label>
            <input id={`${id}-adresse`} value={draft.address} maxLength={300} onChange={(e) => setDraft({ ...draft, address: e.target.value })} className={field} />
          </div>
          <button type="submit" className="btn btn-ghost sm:col-span-2 sm:justify-self-start" disabled={busy}>
            Enregistrer l’adresse
          </button>
        </form>
      ) : null}
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** « Mon compte » : connexion par code, toutes les commandes du numéro et les adresses enregistrées. */
export function CustomerAccountPanel() {
  const { backend } = useStore();
  const [session, setSession] = useCustomerSession();
  const [account, setAccount] = useState<CustomerAccount | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      setAccount(await backend().loadCustomerAccount(session.token));
      setError(null);
    } catch (cause) {
      if (cause instanceof StoreError && cause.code === "SESSION_EXPIRED") {
        setSession(null);
        setAccount(null);
      }
      setError(message(cause));
    }
  }, [backend, session, setSession]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  async function signOut() {
    if (session) await backend().signOutCustomer(session.token).catch(() => undefined);
    setSession(null);
    setAccount(null);
  }

  return (
    <section aria-labelledby="mon-compte" className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="mon-compte" className="text-lg font-semibold">
          Mon compte
        </h2>
        {session ? (
          <button type="button" className="btn btn-ghost btn-compact" onClick={() => void signOut()}>
            Se déconnecter
          </button>
        ) : null}
      </div>

      {!session ? <SignIn /> : null}
      {error && !session ? null : error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {session && account ? (
        <>
          <p className="text-sm text-muted">Connecté avec le numéro {maskedPhone(account.phoneKey)}.</p>
          <div className="space-y-2">
            <h3 className="text-title">Toutes mes commandes</h3>
            {account.orders.length === 0 ? (
              <p className="text-sm text-muted">Aucune commande passée avec ce numéro.</p>
            ) : (
              <ul className="space-y-2">
                {account.orders.map((order) => (
                  <li key={order.reference} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3 text-sm">
                    <div>
                      <p className="font-mono font-semibold">{order.reference}</p>
                      <p className="text-xs text-muted">
                        {formatOrderDate(order.createdAt)} · {formatDualPrice(order.totals)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`badge ${orderStatusTone(order.status)}`}>{orderStatusLabel(order.status)}</span>
                      <Link href={`/suivi?ref=${encodeURIComponent(order.reference)}`} className="min-h-11 content-center text-sm font-medium text-accent hover:underline">
                        Suivre
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <EmailSection account={account} token={session.token} onChange={() => void load()} />
          <Addresses account={account} token={session.token} onChange={() => void load()} />
        </>
      ) : null}
    </section>
  );
}
