"use client";

import { useStore } from "@/lib/store-context";

/**
 * Discussions avec les clients. Aujourd'hui, elles passent par WhatsApp : la boutique n'enregistre pas les
 * messages (aucune table prévue). Cet écran le dit clairement plutôt que d'afficher une fausse messagerie.
 */
export function DiscussionsPanel() {
  const { settings } = useStore();
  const numero = (settings.whatsappNumber ?? "").replace(/\D/g, "");
  return (
    <section aria-labelledby="discussions-titre" className="space-y-4">
      <h2 id="discussions-titre" className="text-xl font-semibold">
        Discussions avec les clients
      </h2>
      <div className="card space-y-3 p-5">
        <p className="text-sm">
          Les clients écrivent à la boutique sur WhatsApp, depuis les fiches produits et la page de confirmation de
          commande. Les messages ne sont pas enregistrés dans l’administration.
        </p>
        {numero ? (
          <a className="btn btn-primary btn-compact" href={`https://wa.me/${numero}`} target="_blank" rel="noreferrer">
            Ouvrir WhatsApp ({settings.whatsappNumber})
          </a>
        ) : (
          <p className="text-sm text-muted">
            Aucun numéro WhatsApp n’est réglé : ajoutez-le dans « Paiements et réglages » pour afficher le bouton aux
            clients.
          </p>
        )}
        <p className="text-sm text-muted">Aucune discussion enregistrée dans la boutique pour l’instant.</p>
      </div>
    </section>
  );
}
