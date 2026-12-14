"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CourierScan } from "@/components/courier-scan";
import { customerWhatsappLink } from "@/lib/chat";
import { COURIER_PING_MS, readCourierToken, type CourierView } from "@/lib/delivery";
import { formatDualPrice } from "@/lib/money";
import { getPaymentMethod, isPaymentMethodId } from "@/lib/payment";
import { useStore } from "@/lib/store-context";

type Sharing = "off" | "asking" | "on" | "denied" | "unsupported";

/**
 * Page du livreur, ouverte depuis le lien secret envoyé par la boutique.
 * La position n'est partagée que si le livreur appuie sur le bouton, et seulement tant que la page est ouverte.
 */
export function CourierApp() {
  const { backend } = useStore();
  const [token, setToken] = useState<string | null>(null);
  const [view, setView] = useState<CourierView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [sharing, setSharing] = useState<Sharing>("off");
  const [lastSent, setLastSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  const markVerified = useCallback(() => setVerified(true), []);
  const watchId = useRef<number | null>(null);
  const lastPing = useRef(0);

  const load = useCallback(
    async (value: string) => {
      try {
        setView(await backend().courierView(value));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Lien impossible à ouvrir. Réessayez.");
      } finally {
        setLoaded(true);
      }
    },
    [backend],
  );

  useEffect(() => {
    const value = readCourierToken(window.location.hash);
    queueMicrotask(() => {
      setToken(value);
      if (value) void load(value);
      else setLoaded(true);
    });
  }, [load]);

  const stopSharing = useCallback(() => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    setSharing((current) => (current === "on" || current === "asking" ? "off" : current));
  }, []);

  useEffect(() => stopSharing, [stopSharing]);

  function startSharing() {
    if (!token) return;
    if (!("geolocation" in navigator)) {
      setSharing("unsupported");
      return;
    }
    setSharing("asking");
    setError(null);
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        setSharing("on");
        const nowMs = Date.now();
        if (nowMs - lastPing.current < COURIER_PING_MS) return;
        lastPing.current = nowMs;
        void backend()
          .courierPing(token, { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy })
          .then(() => setLastSent(new Date().toLocaleTimeString("fr-FR", { timeZone: "Africa/Kinshasa" })))
          .catch((cause: unknown) => {
            setError(cause instanceof Error ? cause.message : "Envoi de la position impossible.");
            stopSharing();
          });
      },
      (failure) => {
        if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
        watchId.current = null;
        setSharing(failure.code === failure.PERMISSION_DENIED ? "denied" : "off");
        if (failure.code !== failure.PERMISSION_DENIED) setError("Position introuvable. Vérifiez le GPS puis réessayez.");
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
  }

  async function finish() {
    if (!token || !view) return;
    const check = verified ? " (code du client vérifié)" : "";
    if (!window.confirm(`Confirmer la remise du colis ${view.reference} au client${check} ?`)) return;
    setBusy(true);
    setError(null);
    try {
      stopSharing();
      await backend().courierFinish(token);
      await load(token);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer la remise. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return <p className="text-sm text-muted">Chargement…</p>;

  if (!token || !view) {
    return (
      <div className="card space-y-2 p-5" role="status">
        <p className="font-semibold">Lien de livraison introuvable.</p>
        <p className="text-sm text-muted">
          Demandez à la boutique de vous renvoyer le lien. Un nouveau lien remplace l’ancien.
        </p>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
      </div>
    );
  }

  const active = view.delivery.status === "active";
  const method = isPaymentMethodId(view.paymentMethod) ? getPaymentMethod(view.paymentMethod) : undefined;
  const whatsapp = customerWhatsappLink(view.customerPhone);

  return (
    <div className="max-w-xl space-y-4">
      <div className="card space-y-2 p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Commande</p>
        <p className="font-mono text-lg font-semibold">{view.reference}</p>
        <p className="text-sm">
          {view.customerName} ·{" "}
          <a href={`tel:${view.customerPhone.replace(/[^\d+]/g, "")}`} className="text-accent hover:underline">
            {view.customerPhone}
          </a>
          {whatsapp ? (
            <>
              {" · "}
              <a href={whatsapp} className="text-accent hover:underline" rel="noopener noreferrer">
                WhatsApp
              </a>
            </>
          ) : null}
        </p>
        <p className="text-sm">
          {view.address}, {view.commune}
        </p>
        {view.notes ? <p className="text-sm text-muted">Note du client : {view.notes}</p> : null}
        <p className="text-sm">
          {view.paymentMethod === "cash" ? (
            <>
              À encaisser à la livraison : <strong>{formatDualPrice(view.totals)}</strong>
            </>
          ) : (
            <>Déjà payé ({method?.label ?? view.paymentMethod}) : rien à encaisser.</>
          )}
        </p>
      </div>

      {active ? (
        <div className="card space-y-3 p-5">
          <h2 className="text-base font-semibold">Partager ma position avec le client</h2>
          <p className="text-sm text-muted">
            Le client voit votre dernière position sur une carte, seulement pendant cette livraison. Rien n’est
            envoyé tant que vous n’appuyez pas sur le bouton, et l’envoi s’arrête quand vous fermez cette page ou
            appuyez sur « Arrêter ».
          </p>
          {sharing === "on" || sharing === "asking" ? (
            <button type="button" className="btn btn-ghost" onClick={stopSharing}>
              Arrêter le partage
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={startSharing}>
              Partager ma position
            </button>
          )}
          <p className="text-sm" role="status">
            {sharing === "asking"
              ? "Autorisez la position sur votre téléphone…"
              : sharing === "on"
                ? lastSent
                  ? `Position envoyée à ${lastSent}. Gardez cette page ouverte.`
                  : "Partage actif, envoi en cours…"
                : sharing === "denied"
                  ? "Position refusée : autorisez-la dans les réglages du navigateur pour ce site."
                  : sharing === "unsupported"
                    ? "Ce téléphone ne permet pas de partager la position depuis le navigateur."
                    : "Partage arrêté."}
          </p>
          <CourierScan expected={view.reference} onVerified={markVerified} />
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void finish()}>
            {busy ? "Enregistrement…" : "Colis remis au client"}
          </button>
        </div>
      ) : (
        <div className="card p-5 text-sm" role="status">
          {view.delivery.status === "done"
            ? "Livraison enregistrée. Merci ! Votre position n’est plus partagée."
            : "La boutique a arrêté le suivi de cette livraison."}
        </div>
      )}

      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
