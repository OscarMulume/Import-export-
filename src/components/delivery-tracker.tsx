"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import {
  describeAge,
  openStreetMapLink,
  positionAge,
  STALE_POSITION_MS,
  TRACK_REFRESH_MS,
  type DeliveryTracking,
} from "@/lib/delivery";
import { useStore } from "@/lib/store-context";

const DeliveryMap = dynamic(() => import("./delivery-map").then((m) => m.DeliveryMap), {
  ssr: false,
  loading: () => <p className="text-sm text-muted">Chargement de la carte…</p>,
});

/** Suivi du colis pour le client : position du livreur pendant la livraison, rafraîchie toutes les 20 s. */
export function DeliveryTracker({ reference, phone }: { reference: string; phone: string }) {
  const { backend } = useStore();
  const [tracking, setTracking] = useState<DeliveryTracking | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [clock, setClock] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setTracking(await backend().trackDelivery(reference, phone));
    } catch {
      // Réseau coupé : on garde la dernière position connue.
    } finally {
      setLoaded(true);
      setClock(Date.now());
    }
  }, [backend, reference, phone]);

  useEffect(() => {
    queueMicrotask(() => void load());
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, TRACK_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  if (!loaded) return null;
  if (!tracking) {
    return (
      <p className="text-sm text-muted">
        Le suivi sur la carte apparaîtra ici dès que la boutique aura confié votre colis à un livreur.
      </p>
    );
  }
  if (tracking.status !== "active") {
    return (
      <p className="text-sm text-muted">
        {tracking.status === "done" ? "Livraison terminée." : "Le suivi en direct est arrêté pour cette livraison."}
      </p>
    );
  }

  const age = tracking.position ? positionAge(tracking.position, new Date(clock)) : Number.POSITIVE_INFINITY;

  return (
    <section aria-labelledby="suivi-carte" className="space-y-3">
      <h2 id="suivi-carte" className="text-base font-semibold">
        Votre colis est en route avec {tracking.courierName}
      </h2>
      {tracking.position ? (
        <>
          <DeliveryMap position={tracking.position} label={`Position de ${tracking.courierName}`} />
          <p className="text-xs text-muted">
            Position {describeAge(age)}, précision d’environ {Math.round(tracking.position.accuracy)} m.
            {age > STALE_POSITION_MS ? " Le livreur n’a pas partagé sa position récemment." : ""}{" "}
            <a
              href={openStreetMapLink(tracking.position)}
              className="text-accent hover:underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              Ouvrir dans une application de cartes
            </a>
          </p>
        </>
      ) : (
        <p className="text-sm text-muted">Le livreur n’a pas encore partagé sa position.</p>
      )}
    </section>
  );
}
