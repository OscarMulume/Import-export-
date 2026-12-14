"use client";

import { useEffect, useRef } from "react";
import type { DeliveryPosition } from "@/lib/delivery";
import "leaflet/dist/leaflet.css";

/**
 * Carte OpenStreetMap (gratuite) avec la dernière position du livreur.
 * Leaflet n'est téléchargé que sur cette carte, pas sur les autres pages.
 */
export function DeliveryMap({ position, label }: { position: DeliveryPosition; label: string }) {
  const container = useRef<HTMLDivElement | null>(null);
  const map = useRef<import("leaflet").Map | null>(null);
  const marker = useRef<import("leaflet").CircleMarker | null>(null);
  const circle = useRef<import("leaflet").Circle | null>(null);

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !container.current) return;
      if (!map.current) {
        map.current = L.map(container.current, { zoomControl: true, attributionControl: true }).setView(
          [position.lat, position.lng],
          15,
        );
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: "© contributeurs OpenStreetMap",
        }).addTo(map.current);
        marker.current = L.circleMarker([position.lat, position.lng], {
          radius: 10,
          color: "#ffffff",
          weight: 3,
          fillColor: "#2563eb",
          fillOpacity: 1,
        })
          .addTo(map.current)
          .bindTooltip(label);
        circle.current = L.circle([position.lat, position.lng], {
          radius: Math.max(position.accuracy, 10),
          color: "#2563eb",
          weight: 1,
          fillOpacity: 0.12,
        }).addTo(map.current);
      } else {
        marker.current?.setLatLng([position.lat, position.lng]);
        circle.current?.setLatLng([position.lat, position.lng]).setRadius(Math.max(position.accuracy, 10));
        map.current.panTo([position.lat, position.lng]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [position.lat, position.lng, position.accuracy, label]);

  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );

  return (
    <div
      ref={container}
      className="h-72 w-full overflow-hidden rounded-2xl border border-line"
      role="img"
      aria-label={`Carte : ${label}`}
    />
  );
}
