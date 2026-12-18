"use client";

import { QrCode } from "@/components/qr-code";
import { shopLink } from "@/lib/qr";
import { site } from "@/lib/site";
import { useSiteBase } from "@/lib/use-site-base";

/** Code QR public de la boutique, dans le pied de chaque page : scanné, il ouvre l'accueil du site. */
export function ShareSiteQr() {
  const base = useSiteBase();
  if (!base) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium text-foreground">Partager la boutique (code QR)</summary>
      <div className="mt-3">
        <QrCode
          value={shopLink(base)}
          label={`Code QR de la boutique ${site.name}`}
          fileLabel={site.name}
          size={150}
          caption="Scanné avec l’appareil photo d’un téléphone, il ouvre la boutique."
          shareText={`${site.name} : ${site.tagline}`}
        />
      </div>
    </details>
  );
}
