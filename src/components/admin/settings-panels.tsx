"use client";

import { useState, type FormEvent } from "react";
import type { DeliveryZone, MobileMoneyId, StoreSettings } from "@/lib/store/types";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback, Field, Toggle } from "./fields";

function ZoneForm({ zone }: { zone: DeliveryZone }) {
  const { backend, refresh } = useStore();
  const [draft, setDraft] = useState(zone);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await backend().saveZone(draft);
      await refresh();
      setMessage({ text: "Zone enregistrée.", tone: "ok" });
    } catch (cause) {
      setMessage({ text: errorMessage(cause), tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Zone {zone.name}</h3>
        {draft.demo ? <span className="badge bg-warning/10 text-warning">Tarif à confirmer</span> : null}
      </div>
      <p className="text-xs text-muted">{zone.communes.join(", ")}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id={`zone-${zone.id}-usd`} label="Frais USD">
          <input
            id={`zone-${zone.id}-usd`}
            type="number"
            inputMode="decimal"
            min={0}
            step="0.5"
            value={draft.fee.usd}
            onChange={(event) => setDraft({ ...draft, fee: { ...draft.fee, usd: Number(event.target.value) } })}
            className={adminInput}
          />
        </Field>
        <Field id={`zone-${zone.id}-cdf`} label="Frais CDF">
          <input
            id={`zone-${zone.id}-cdf`}
            type="number"
            inputMode="numeric"
            min={0}
            step="100"
            value={draft.fee.cdf}
            onChange={(event) =>
              setDraft({ ...draft, fee: { ...draft.fee, cdf: Math.round(Number(event.target.value)) } })
            }
            className={adminInput}
          />
        </Field>
        <Field id={`zone-${zone.id}-delai`} label="Délai indicatif">
          <input
            id={`zone-${zone.id}-delai`}
            value={draft.eta}
            onChange={(event) => setDraft({ ...draft, eta: event.target.value })}
            className={adminInput}
            maxLength={40}
          />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Toggle
          id={`zone-${zone.id}-actif`}
          label="Zone desservie"
          checked={draft.active}
          onChange={(value) => setDraft({ ...draft, active: value })}
        />
        <Toggle
          id={`zone-${zone.id}-demo`}
          label="Tarif encore à confirmer"
          checked={draft.demo}
          onChange={(value) => setDraft({ ...draft, demo: value })}
          hint="Décochez quand le tarif est définitif."
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-primary btn-compact" disabled={busy}>
          Enregistrer
        </button>
        {message ? <Feedback message={message.text} tone={message.tone} /> : null}
      </div>
    </form>
  );
}

export function ZonesPanel() {
  const { zones } = useStore();
  return (
    <section aria-labelledby="zones-titre" className="space-y-4">
      <div>
        <h2 id="zones-titre" className="text-xl font-semibold">
          Livraison à Kinshasa
        </h2>
        <p className="text-sm text-muted">
          Les 24 communes sont réparties en 4 zones. Les frais s’ajoutent automatiquement à la commande.
        </p>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {zones.map((zone) => (
          <ZoneForm key={zone.id} zone={zone} />
        ))}
      </div>
    </section>
  );
}

const MOBILE_MONEY: { id: MobileMoneyId; label: string }[] = [
  { id: "mpesa", label: "M-Pesa (Vodacom)" },
  { id: "airtel", label: "Airtel Money" },
  { id: "orange", label: "Orange Money" },
  { id: "afrimoney", label: "Afrimoney (Africell)" },
];

export function SettingsPanel() {
  const { settings, backend, refresh } = useStore();
  const [draft, setDraft] = useState<StoreSettings>(settings);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await backend().saveSettings(draft);
      await refresh();
      setMessage({ text: "Réglages enregistrés.", tone: "ok" });
    } catch (cause) {
      setMessage({ text: errorMessage(cause), tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" aria-labelledby="reglages-titre">
      <div>
        <h2 id="reglages-titre" className="text-xl font-semibold">
          Réglages de la boutique
        </h2>
        <p className="text-sm text-muted">
          Un numéro vide = moyen de paiement caché aux clients. Rien n’est débité automatiquement : vous
          confirmez chaque paiement reçu dans « Commandes ».
        </p>
      </div>

      <div className="card grid gap-4 p-5 md:grid-cols-2">
        <Field id="reglage-nom" label="Nom de la boutique">
          <input
            id="reglage-nom"
            value={draft.shopName}
            onChange={(event) => setDraft({ ...draft, shopName: event.target.value })}
            className={adminInput}
            maxLength={60}
          />
        </Field>
        <Field id="reglage-taux" label="Taux indicatif (FC pour 1 USD)" hint="Sert seulement à proposer le prix en FC quand vous créez un produit.">
          <input
            id="reglage-taux"
            type="number"
            inputMode="decimal"
            min={0}
            value={draft.exchangeRateCdf}
            onChange={(event) => setDraft({ ...draft, exchangeRateCdf: Number(event.target.value) })}
            className={adminInput}
          />
        </Field>
        <Field id="reglage-telephone" label="Téléphone de la boutique">
          <input
            id="reglage-telephone"
            type="tel"
            value={draft.contactPhone}
            onChange={(event) => setDraft({ ...draft, contactPhone: event.target.value })}
            className={adminInput}
            placeholder="+243 …"
          />
        </Field>
        <Field id="reglage-whatsapp" label="Numéro WhatsApp de la boutique" hint="Ajoute un bouton WhatsApp sur les produits et la confirmation.">
          <input
            id="reglage-whatsapp"
            type="tel"
            value={draft.whatsappNumber}
            onChange={(event) => setDraft({ ...draft, whatsappNumber: event.target.value })}
            className={adminInput}
            placeholder="+243 …"
          />
        </Field>
      </div>

      <div className="card space-y-4 p-5">
        <h3 className="font-semibold">Numéros de réception mobile money</h3>
        <div className="grid gap-4 md:grid-cols-2">
          {MOBILE_MONEY.map((item) => (
            <Field key={item.id} id={`reglage-${item.id}`} label={item.label}>
              <input
                id={`reglage-${item.id}`}
                type="tel"
                value={draft.mobileMoney[item.id]}
                onChange={(event) =>
                  setDraft({ ...draft, mobileMoney: { ...draft.mobileMoney, [item.id]: event.target.value } })
                }
                className={adminInput}
                placeholder="Non configuré"
              />
            </Field>
          ))}
        </div>
      </div>

      <div className="card space-y-3 p-5">
        <Toggle
          id="reglage-livraison"
          label="Paiement à la livraison"
          checked={draft.cashOnDelivery}
          onChange={(value) => setDraft({ ...draft, cashOnDelivery: value })}
        />
        <Toggle
          id="reglage-demo"
          label="Mode démonstration"
          checked={draft.demoMode}
          onChange={(value) => setDraft({ ...draft, demoMode: value })}
          hint="Affiche un bandeau « Démonstration » et marque les commandes comme démo. Décochez le jour de l’ouverture."
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Enregistrement…" : "Enregistrer les réglages"}
        </button>
        {message ? <Feedback message={message.text} tone={message.tone} /> : null}
      </div>
    </form>
  );
}
