"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { PreorderCard } from "@/components/preorder-card";
import { rememberLastOrder } from "@/lib/last-order";
import { formatDualPrice } from "@/lib/money";
import { getMobileMoneyNumber, getPaymentMethod } from "@/lib/payment";
import { depositFor, expectedLabel, type MobileMoneyId, type Preorder, type PreorderAvailability } from "@/lib/preorder";
import type { Product } from "@/lib/catalogue";
import { useStore } from "@/lib/store-context";

const field = "w-full min-h-11 rounded-xl border border-line bg-surface-solid px-3 text-sm outline-none focus:border-accent";
const MOBILE_MONEY: MobileMoneyId[] = ["mpesa", "airtel", "orange", "afrimoney"];

/** Produit épuisé mais en arrivage : précommande avec acompte (seulement si le propriétaire l'a ouverte). */
export function PreorderPanel({ product }: { product: Product }) {
  const { backend, settings, zones } = useStore();
  const [availability, setAvailability] = useState<PreorderAvailability | null>(null);
  const [percent, setPercent] = useState(30);
  const [quantity, setQuantity] = useState(1);
  const [customer, setCustomer] = useState({ name: "", phone: "", commune: "", address: "" });
  const [method, setMethod] = useState<MobileMoneyId | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<Preorder | null>(null);
  const id = useId();

  useEffect(() => {
    let alive = true;
    void backend()
      .preorderInfo()
      .then((info) => {
        if (!alive || !info.enabled) return;
        setPercent(info.depositPercent);
        setAvailability(info.products[product.id] ?? null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [backend, product.id]);

  const methods = MOBILE_MONEY.filter((item) => getMobileMoneyNumber(item, settings.mobileMoney));
  const communes = zones.filter((z) => z.active).flatMap((z) => z.communes).sort((a, b) => a.localeCompare(b, "fr"));

  if (placed) {
    return (
      <section aria-labelledby={`${id}-titre`} className="space-y-2">
        <h2 id={`${id}-titre`} className="text-title">
          Précommande enregistrée
        </h2>
        <p className="text-sm text-muted">Gardez la référence : elle sert à suivre la précommande dans « Suivi de commande ».</p>
        <PreorderCard preorder={placed} phone={customer.phone} onChange={setPlaced} />
      </section>
    );
  }
  if (!availability || availability.available < 1 || methods.length === 0) return null;

  const total = { usd: Math.round(product.price.usd * quantity * 100) / 100, cdf: product.price.cdf * quantity };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!method) {
      setError("Choisissez comment envoyer l’acompte.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await backend().placePreorder({ customer, productId: product.id, quantity, paymentMethod: method });
      rememberLastOrder(result.reference, result.customer.phone);
      setPlaced(result);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : "La précommande n’a pas pu être enregistrée.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-titre`} className="space-y-3 rounded-2xl border border-accent/40 p-4">
      <div>
        <h2 id={`${id}-titre`} className="text-title">
          Précommander ce produit
        </h2>
        <p className="text-sm text-muted">
          {expectedLabel(availability.expectedOn)}. Vous réservez votre article avec un acompte de {percent} %, le reste se paie à
          l’arrivée. Encore {availability.available} disponible{availability.available > 1 ? "s" : ""} dans cet arrivage.
        </p>
      </div>
      <form onSubmit={submit} className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={`${id}-qte`} className="text-sm font-medium">
            Quantité
          </label>
          <input
            id={`${id}-qte`}
            type="number"
            min={1}
            max={Math.min(20, availability.available)}
            value={quantity}
            onChange={(e) => setQuantity(Math.max(1, Math.min(20, availability.available, Math.floor(Number(e.target.value)) || 1)))}
            className={field}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-nom`} className="text-sm font-medium">
            Nom complet
          </label>
          <input id={`${id}-nom`} autoComplete="name" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} className={field} required />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-tel`} className="text-sm font-medium">
            Téléphone
          </label>
          <input id={`${id}-tel`} type="tel" autoComplete="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} className={field} required />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-commune`} className="text-sm font-medium">
            Commune de livraison
          </label>
          <select id={`${id}-commune`} value={customer.commune} onChange={(e) => setCustomer({ ...customer, commune: e.target.value })} className={field} required>
            <option value="">Choisir…</option>
            {communes.map((commune) => (
              <option key={commune} value={commune}>
                {commune}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label htmlFor={`${id}-adresse`} className="text-sm font-medium">
            Adresse (avenue, numéro, repère)
          </label>
          <input id={`${id}-adresse`} value={customer.address} onChange={(e) => setCustomer({ ...customer, address: e.target.value })} className={field} required />
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="text-sm font-medium">Envoyer l’acompte par</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {methods.map((item) => (
              <label key={item} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm ${method === item ? "border-accent bg-accent/10" : "border-line"}`}>
                <input type="radio" name={`${id}-moyen`} value={item} checked={method === item} onChange={() => setMethod(item)} />
                {getPaymentMethod(item)?.label}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-sm sm:col-span-2">
          Acompte : <strong>{formatDualPrice(depositFor(total, percent))}</strong> sur {formatDualPrice(total)}.
        </p>
        <button type="submit" className="btn btn-primary sm:col-span-2 sm:justify-self-start" disabled={busy}>
          {busy ? "Envoi…" : "Précommander"}
        </button>
        {error ? (
          <p className="text-sm text-danger sm:col-span-2" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </section>
  );
}
