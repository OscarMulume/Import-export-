"use client";

import { useEffect } from "react";
import { useOnline } from "@/lib/use-online";

/** Adresse et portée du service worker, sous le sous-dossier GitHub Pages s'il y en a un. */
export function serviceWorkerPaths(basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? ""): { url: string; scope: string } {
  const base = basePath.replace(/\/+$/, "");
  return { url: `${base}/sw.js`, scope: `${base}/` };
}

/**
 * Mode hors ligne : installe le service worker (site publié seulement) et affiche un bandeau quand
 * le téléphone perd le réseau. Les pages et photos déjà vues restent consultables.
 */
export function OfflineSupport() {
  const online = useOnline();

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const { url, scope } = serviceWorkerPaths();
    const install = () => {
      navigator.serviceWorker.register(url, { scope }).catch(() => {
        // Sans service worker, la boutique fonctionne comme avant (en ligne seulement).
      });
    };
    // Après le premier chargement, pour ne pas ralentir l'affichage de la page.
    if (document.readyState === "complete") install();
    else window.addEventListener("load", install, { once: true });
    return () => window.removeEventListener("load", install);
  }, []);

  if (online) return null;
  return (
    <div className="border-b border-line bg-surface-alt" role="status">
      <p className="container-page py-2 text-xs">
        <strong>Pas de connexion.</strong> Vous voyez les pages et les produits de votre dernière visite. La commande
        reprend dès le retour du réseau.
      </p>
    </div>
  );
}
