"use client";

import { QrCode } from "@/components/qr-code";
import { trackingLink } from "@/lib/notify";
import { useSiteBase } from "@/lib/use-site-base";

/**
 * Code QR du colis, à imprimer et coller sur le paquet : il mène à la page de suivi de la commande. Il ne contient
 * que la référence ; voir le détail demande toujours le téléphone du client.
 */
export function ParcelQr({ reference, name, commune }: { reference: string; name: string; commune: string }) {
  const base = useSiteBase();
  if (!base) return null;
  return (
    <details className="mt-4 border-t border-line pt-4 text-sm">
      <summary className="cursor-pointer font-medium">Code QR du colis</summary>
      <div className="mt-3 flex flex-wrap items-start gap-4">
        <QrCode
          value={trackingLink(base, reference)}
          label={`Code QR du colis ${reference}`}
          fileLabel={`colis-${reference}`}
          size={150}
          caption={`À coller sur le paquet avec la référence ${reference}, ${name}, ${commune}. Le livreur peut aussi scanner celui que le client montre pour confirmer la remise.`}
          shareText={`Commande ${reference}`}
        />
      </div>
    </details>
  );
}
