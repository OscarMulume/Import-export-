"use client";

import { useStore } from "@/lib/store-context";

export function DemoBanner() {
  const { settings, mode, stale } = useStore();

  if (!settings.demoMode && mode === "supabase" && !stale) return null;

  return (
    <div className="border-b border-line bg-warning/10">
      <div className="container-page flex flex-wrap items-center gap-2 py-2 text-xs">
        {settings.demoMode || mode === "local" ? (
          <>
            <span className="badge bg-warning/15 text-warning">Démonstration</span>
            <p className="text-muted">
              {mode === "local"
                ? "Boutique de démonstration : les commandes restent dans ce navigateur, rien n’est envoyé."
                : "Boutique en préparation : produits et prix d’exemple, à confirmer avant l’ouverture."}
            </p>
          </>
        ) : (
          <p className="text-muted">Hors connexion : catalogue de votre dernière visite.</p>
        )}
      </div>
    </div>
  );
}
