"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PreorderCard } from "@/components/preorder-card";
import { ReviewForm } from "@/components/review-form";
import type { Preorder } from "@/lib/preorder";
import { phoneForOrder, readLastOrder } from "@/lib/last-order";
import { formatCdf, formatDualPrice, formatUsd } from "@/lib/money";
import {
  formatOrderDate,
  orderStatusLabel,
  orderStatusTone,
  type Order,
  type OrderStatus,
} from "@/lib/order";
import { isFinal, statusChangeMessage, titleWithBadge, WATCH_INTERVAL_MS } from "@/lib/order-watch";
import { getMobileMoneyNumber, getPaymentMethod } from "@/lib/payment";
import { usePollWhileVisible } from "@/lib/use-poll-while-visible";
import { useStore } from "@/lib/store-context";
import { DeliveryTracker } from "./delivery-tracker";

const STEPS: OrderStatus[] = ["pending_payment", "paid", "preparing", "shipped", "delivered"];

function stepIndex(status: OrderStatus): number {
  if (status === "awaiting_confirmation") return 0;
  return STEPS.indexOf(status);
}

const inputClassName =
  "w-full rounded-xl border border-line bg-surface-solid px-3 py-2.5 text-sm outline-none focus:border-accent";

export function OrderLookup() {
  const searchParams = useSearchParams();
  const { backend, settings, mode } = useStore();
  const [reference, setReference] = useState(() => (searchParams.get("ref") ?? "").toUpperCase());
  const [phone, setPhone] = useState("");
  const [result, setResult] = useState<Order | null>(null);
  const [preorder, setPreorder] = useState<Preorder | null>(null);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [change, setChange] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);

  useEffect(() => {
    const fromLink = searchParams.get("ref");
    const linkedPhone = fromLink ? phoneForOrder(fromLink) : null;
    const last = readLastOrder();
    if (!linkedPhone && !last) return;
    queueMicrotask(() => {
      if (linkedPhone) {
        setPhone((current) => current || linkedPhone);
        return;
      }
      if (!last) return;
      setReference((current) => current || last.reference);
      setPhone((current) => current || last.phone);
    });
  }, [searchParams]);

  // Tant que la page est ouverte, l'état de la commande se relit tout seul (toutes les minutes).
  const watchPhone = phone || result?.customer.phone || "";
  const refreshResult = useCallback(async () => {
    if (!result) return;
    try {
      const next = await backend().trackOrder(result.reference, watchPhone);
      if (!next) return;
      setCheckedAt(new Date());
      const message = statusChangeMessage(result, next);
      if (message) setChange(message);
      setResult(next);
    } catch {
      // Réseau coupé : on garde l'état affiché et on réessaie à la prochaine minute.
    }
  }, [backend, result, watchPhone]);
  usePollWhileVisible(refreshResult, WATCH_INTERVAL_MS, Boolean(result) && !isFinal(result?.status ?? "delivered"));

  useEffect(() => {
    document.title = titleWithBadge(document.title, Boolean(change));
  }, [change]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      // Une référence PR-… est une précommande : elle a son propre suivi.
      if (reference.trim().toUpperCase().startsWith("PR-")) {
        setResult(null);
        setPreorder(await backend().trackPreorder(reference, phone));
      } else {
        setPreorder(null);
        setResult(await backend().trackOrder(reference, phone));
      }
      setSearched(true);
      setChange(null);
      setCheckedAt(new Date());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Recherche impossible. Réessayez.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDeclare() {
    if (!result) return;
    try {
      setResult(await backend().declarePayment(result.reference, phone || result.customer.phone));
      setNotice("Merci. La boutique vérifie votre paiement puis confirme la commande.");
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Signalement impossible.");
    }
  }

  const method = result ? getPaymentMethod(result.paymentMethod) : undefined;
  const number = method ? getMobileMoneyNumber(method.id, settings.mobileMoney) : "";
  const current = result ? stepIndex(result.status) : -1;

  return (
    <div className="mt-6 max-w-2xl space-y-4">
      <form onSubmit={handleSubmit} className="card grid gap-3 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="space-y-1">
          <label htmlFor="reference" className="text-sm font-medium">
            Référence
          </label>
          <input
            id="reference"
            value={reference}
            onChange={(event) => setReference(event.target.value.toUpperCase())}
            placeholder="IE-20261211-XXXX"
            className={`${inputClassName} font-mono`}
            autoComplete="off"
            required
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="telephone" className="text-sm font-medium">
            Téléphone de la commande
          </label>
          <input
            id="telephone"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+243 …"
            className={inputClassName}
            autoComplete="tel"
            required
          />
        </div>
        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? "Recherche…" : "Rechercher"}
        </button>
      </form>

      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {preorder ? <PreorderCard preorder={preorder} phone={phone} onChange={setPreorder} /> : null}

      {searched && !result && !preorder && !error ? (
        <div className="card p-5 text-sm" role="status">
          <p className="font-semibold">Aucune commande trouvée.</p>
          <p className="mt-1 text-muted">
            Vérifiez la référence et le numéro de téléphone utilisé pour commander.
            {mode === "local"
              ? " En démonstration, seules les commandes passées dans ce navigateur sont visibles."
              : ""}
          </p>
        </div>
      ) : null}

      {change ? (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-accent bg-accent-soft p-4 text-sm" role="alert">
          <p className="font-medium">{change}</p>
          <button type="button" className="btn btn-ghost btn-compact shrink-0" onClick={() => setChange(null)}>
            Vu
          </button>
        </div>
      ) : null}

      {result ? (
        <div className="card space-y-4 p-5" role="status">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Commande</p>
              <p className="font-mono text-lg font-semibold">{result.reference}</p>
            </div>
            <span className={`badge ${orderStatusTone(result.status)}`}>{orderStatusLabel(result.status)}</span>
          </div>

          <p className="text-xs text-muted">Passée le {formatOrderDate(result.createdAt)}</p>
          {!isFinal(result.status) ? (
            <p className="text-xs text-muted">
              Gardez cette page ouverte : elle se met à jour toute seule et vous prévient ici quand la commande change
              d’étape.
              {checkedAt ? ` Dernière vérification à ${checkedAt.toLocaleTimeString("fr-CD", { hour: "2-digit", minute: "2-digit" })}.` : ""}
            </p>
          ) : null}

          {result.status !== "cancelled" ? (
            <ol className="grid grid-cols-5 gap-1 text-[11px]" aria-label="Étapes de la commande">
              {STEPS.map((step, index) => (
                <li key={step} className="space-y-1">
                  <span
                    className={`block h-1.5 rounded-full ${index <= current ? "bg-accent" : "bg-surface-alt"}`}
                    aria-hidden="true"
                  />
                  <span className={index <= current ? "font-medium" : "text-muted"}>
                    {orderStatusLabel(step)}
                  </span>
                </li>
              ))}
            </ol>
          ) : null}

          <ul className="space-y-2 text-sm">
            {result.items.map((item, index) => (
              <li key={`${item.productId}-${index}`} className="flex items-start justify-between gap-2">
                <span className="text-muted">
                  {item.name} × {item.quantity}
                </span>
                <span className="font-medium">{formatDualPrice(item.lineTotal)}</span>
              </li>
            ))}
            {result.promoCode && result.discount ? (
              <li className="flex items-start justify-between gap-2 text-success">
                <span>Code promo {result.promoCode}</span>
                <span className="font-medium">− {formatDualPrice(result.discount)}</span>
              </li>
            ) : null}
            <li className="flex items-start justify-between gap-2">
              <span className="text-muted">
                Livraison · {result.customer.commune} ({result.zone.name})
              </span>
              <span className="font-medium">{formatDualPrice(result.delivery)}</span>
            </li>
          </ul>

          <div className="flex items-center justify-between border-t border-line pt-3 text-sm">
            <span className="font-semibold">Total</span>
            <span className="font-semibold">{formatDualPrice(result.totals)}</span>
          </div>

          <p className="text-xs text-muted">Paiement : {method?.label ?? result.paymentMethod}.</p>

          {result.status === "pending_payment" && method?.kind === "mobile_money" && number ? (
            <div className="space-y-2 rounded-2xl bg-surface-alt p-4 text-sm">
              <p>
                Envoyez <strong>{formatCdf(result.totals.cdf)}</strong> (ou{" "}
                <strong>{formatUsd(result.totals.usd)}</strong>) au <strong>{number}</strong>.
              </p>
              <button type="button" className="btn btn-primary" onClick={() => void handleDeclare()}>
                J’ai effectué le paiement
              </button>
            </div>
          ) : null}

          {notice ? <p className="text-sm text-muted">{notice}</p> : null}

          {result.status === "shipped" ? (
            <DeliveryTracker reference={result.reference} phone={phone || result.customer.phone} />
          ) : null}

          {result.status === "delivered" ? (
            <ReviewForm reference={result.reference} phone={phone || result.customer.phone} />
          ) : null}

          <Link href="/catalogue" className="btn btn-ghost">
            Retour au catalogue
          </Link>
        </div>
      ) : null}
    </div>
  );
}
