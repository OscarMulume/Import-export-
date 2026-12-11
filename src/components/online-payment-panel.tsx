"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatCdf, formatUsd } from "@/lib/money";
import type { Order, OrderStatus } from "@/lib/order";
import {
  checkOnlinePayment,
  isFinalPaymentStatus,
  paymentStatusText,
  startOnlinePayment,
  type OnlineOperator,
  type OnlinePaymentState,
} from "@/lib/payments/mobile-money-client";

const POLL_MS = 5000;
const MAX_CHECKS = 36; // environ 3 minutes

/**
 * Paiement mobile money en ligne : le client reçoit une demande sur son téléphone
 * et la valide avec son code PIN. L'écran affiche « confirmé » seulement quand
 * l'opérateur l'a confirmé au serveur de la boutique.
 */
export function OnlinePaymentPanel({
  order,
  operator,
  operatorLabel,
  onOrderStatus,
}: {
  order: Order;
  operator: OnlineOperator;
  operatorLabel: string;
  onOrderStatus: (status: OrderStatus) => void;
}) {
  const [payerPhone, setPayerPhone] = useState(order.customer.phone);
  const [currency, setCurrency] = useState<"USD" | "CDF">("USD");
  const [busy, setBusy] = useState(false);
  const [payment, setPayment] = useState<OnlinePaymentState | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [stalled, setStalled] = useState(false);
  const checks = useRef(0);

  const waiting = payment !== null && !isFinalPaymentStatus(payment.status);

  useEffect(() => {
    if (!payment || isFinalPaymentStatus(payment.status) || stalled) return;
    const timer = window.setTimeout(async () => {
      checks.current += 1;
      const result = await checkOnlinePayment(payment.paymentId, order.reference);
      if (result.ok) {
        setPayment(result.payment);
        setMessage(paymentStatusText(result.payment.status));
        if (result.payment.orderStatus === "paid") onOrderStatus("paid");
      }
      if (checks.current >= MAX_CHECKS) setStalled(true);
    }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [payment, stalled, order.reference, onOrderStatus]);

  async function handleStart(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    setStalled(false);
    checks.current = 0;
    const result = await startOnlinePayment({
      reference: order.reference,
      phone: order.customer.phone,
      payerPhone,
      operator,
      currency,
    });
    setBusy(false);
    if (!result.ok) {
      setPayment(null);
      setMessage(result.message);
      return;
    }
    setPayment(result.payment);
    setMessage(paymentStatusText(result.payment.status));
  }

  if (payment?.status === "completed" || order.status === "paid") {
    return (
      <div className="rounded-2xl bg-success/10 p-4 text-sm text-success" role="status">
        Paiement confirmé par l’opérateur. Merci !
      </div>
    );
  }

  return (
    <form onSubmit={handleStart} className="space-y-3 rounded-2xl bg-surface-alt p-4 text-sm" aria-label="Payer en ligne">
      <p className="font-semibold">Payer maintenant avec {operatorLabel}</p>
      <p className="text-muted">
        Vous recevez une demande de paiement sur votre téléphone. Validez-la avec votre code PIN : la
        commande passe « payée » dès que l’opérateur confirme.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1" htmlFor="paiement-numero">
          <span className="block font-medium">Numéro {operatorLabel}</span>
          <input
            id="paiement-numero"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={payerPhone}
            onChange={(event) => setPayerPhone(event.target.value)}
            className="min-h-11 w-full rounded-xl border border-line bg-surface-solid px-3"
            disabled={busy || waiting}
            required
          />
        </label>
        <fieldset className="space-y-1">
          <legend className="font-medium">Payer en</legend>
          <div className="flex gap-2">
            {(["USD", "CDF"] as const).map((item) => (
              <label key={item} className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-3">
                <input
                  type="radio"
                  name="paiement-devise"
                  value={item}
                  checked={currency === item}
                  onChange={() => setCurrency(item)}
                  disabled={busy || waiting}
                />
                {item === "USD" ? formatUsd(order.totals.usd) : formatCdf(order.totals.cdf)}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      {waiting && !stalled ? (
        <p className="text-muted" aria-live="polite">
          En attente de votre confirmation sur le téléphone…
        </p>
      ) : (
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Envoi…" : payment ? "Renvoyer la demande" : "Recevoir la demande de paiement"}
        </button>
      )}
      {stalled && waiting ? (
        <button type="button" className="btn btn-ghost" onClick={() => {
          checks.current = 0;
          setStalled(false);
        }}>
          Vérifier à nouveau
        </button>
      ) : null}
      {message ? (
        <p className="text-sm" role="status">
          {message}
        </p>
      ) : null}
    </form>
  );
}
