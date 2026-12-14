"use client";

import { useState } from "react";
import { courierLink, describeAge, positionAge, validateCourierName, type DeliveryTracking } from "@/lib/delivery";
import { courierMessage, customerMessage, siteBase, smsLink, whatsappMessageLink } from "@/lib/notify";
import type { Order } from "@/lib/order";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback } from "./fields";

function currentBase(): string {
  return typeof window === "undefined" ? "" : siteBase(window.location.origin);
}

/** Une commande peut partir en livraison si elle n'est ni annulée ni livrée, et payée (sauf paiement à la livraison). */
export function canShip(order: Order): boolean {
  if (order.status === "cancelled" || order.status === "delivered") return false;
  if (order.paymentMethod === "cash") return true;
  return order.status === "paid" || order.status === "preparing" || order.status === "shipped";
}

const STATUS_TEXT: Record<DeliveryTracking["status"], string> = {
  active: "en cours",
  done: "terminée",
  stopped: "suivi arrêté",
};

export function DeliveryControls({
  order,
  tracking,
  onTracking,
  onShipped,
}: {
  order: Order;
  tracking: DeliveryTracking | undefined;
  onTracking: (tracking: DeliveryTracking | null) => void;
  onShipped: () => void;
}) {
  const { backend } = useStore();
  const [courier, setCourier] = useState(tracking?.courierName ?? "");
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!canShip(order) && !tracking) return null;

  async function start() {
    const invalid = validateCourierName(courier);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const started = await backend().startDelivery(order.reference, courier.trim());
      setLink(courierLink(currentBase(), started.token));
      onTracking(started.delivery);
      onShipped();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!window.confirm(`Arrêter le suivi de ${order.reference} ? Le lien du livreur ne fonctionnera plus.`)) return;
    setBusy(true);
    setError(null);
    try {
      await backend().stopDelivery(order.reference);
      setLink(null);
      onTracking(tracking ? { ...tracking, status: "stopped", position: null } : null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setError("Copie impossible sur cet appareil : sélectionnez le lien à la main.");
    }
  }

  const age = tracking?.position ? positionAge(tracking.position) : null;

  return (
    <div className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
      <p className="font-semibold">Livraison suivie sur la carte</p>
      {tracking ? (
        <p className="text-muted" aria-live="polite">
          Livreur : {tracking.courierName} · {STATUS_TEXT[tracking.status]}
          {tracking.status === "active"
            ? tracking.position && age !== null
              ? ` · position reçue ${describeAge(age)}`
              : " · position pas encore partagée"
            : ""}
        </p>
      ) : (
        <p className="text-xs text-muted">
          Le livreur reçoit un lien. Il choisit lui-même de partager sa position, seulement pendant la livraison ;
          le client la voit sur la page Suivi avec sa référence et son téléphone.
        </p>
      )}

      {!tracking || tracking.status !== "active" ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <label htmlFor={`livreur-${order.reference}`} className="text-xs font-medium">
              Nom du livreur
            </label>
            <input
              id={`livreur-${order.reference}`}
              value={courier}
              onChange={(event) => setCourier(event.target.value)}
              className={adminInput}
              maxLength={60}
              autoComplete="off"
            />
          </div>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void start()}>
            Confier au livreur
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void start()}>
            Nouveau lien pour le livreur
          </button>
          <button type="button" className="btn btn-ghost text-danger" disabled={busy} onClick={() => void stop()}>
            Arrêter le suivi
          </button>
        </div>
      )}

      {link ? (
        <div className="space-y-2 rounded-xl border border-line p-3">
          <p className="text-xs text-muted">
            Lien du livreur (à n’envoyer qu’à lui, il ne s’affiche qu’une fois) :
          </p>
          <p className="break-all font-mono text-xs" data-testid="lien-livreur">
            {link}
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              className="btn btn-primary"
              href={`https://wa.me/?text=${encodeURIComponent(courierMessage(order.reference, link))}`}
              rel="noopener noreferrer"
            >
              Envoyer par WhatsApp
            </a>
            <button type="button" className="btn btn-ghost" onClick={() => void copy(link)}>
              {copied ? "Lien copié" : "Copier le lien"}
            </button>
          </div>
        </div>
      ) : null}
      <Feedback message={error} tone="error" />
    </div>
  );
}

/** Prévenir le client de l'étape en cours, en un geste, depuis le téléphone de l'équipe (gratuit). */
export function CustomerNotify({ order }: { order: Order }) {
  const { settings } = useStore();
  const text = customerMessage(order, settings.shopName, currentBase());
  if (!text) return null;
  const whatsapp = whatsappMessageLink(order.customer.phone, text);
  const sms = smsLink(order.customer.phone, text);
  if (!whatsapp && !sms) return null;

  return (
    <div className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
      <p className="font-semibold">Prévenir le client</p>
      <p className="rounded-xl bg-surface-alt p-3 text-xs text-muted" data-testid="message-client">
        {text}
      </p>
      <div className="flex flex-wrap gap-2">
        {whatsapp ? (
          <a className="btn btn-primary" href={whatsapp} rel="noopener noreferrer">
            Prévenir par WhatsApp
          </a>
        ) : null}
        {sms ? (
          <a className="btn btn-ghost" href={sms}>
            Prévenir par SMS
          </a>
        ) : null}
      </div>
      <p className="text-xs text-muted">
        Le message part de votre téléphone, au numéro donné par le client, quand vous appuyez sur Envoyer.
      </p>
    </div>
  );
}
