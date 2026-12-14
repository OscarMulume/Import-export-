"use client";

import { useEffect, useState } from "react";
import { qrFileName, qrPngDataUrl, qrSvgDataUrl } from "@/lib/qr";

/**
 * Affiche un code QR et propose de le télécharger (PNG) ou de le partager quand le téléphone le permet.
 * Le code est fabriqué dans le navigateur : rien n'est envoyé à un service extérieur.
 */
export function QrCode({
  value,
  label,
  caption,
  size = 176,
  fileLabel,
  shareText,
}: {
  value: string;
  /** Texte de remplacement de l'image (accessibilité). */
  label: string;
  caption?: string;
  size?: number;
  /** Nom du fichier téléchargé, sans extension. */
  fileLabel?: string;
  /** Texte accompagnant le partage (WhatsApp, SMS…). */
  shareText?: string;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    qrSvgDataUrl(value)
      .then((url) => {
        if (live) setSrc(url);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    queueMicrotask(() => setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function"));
    return () => {
      live = false;
    };
  }, [value]);

  async function download() {
    setStatus(null);
    try {
      const png = await qrPngDataUrl(value);
      const link = document.createElement("a");
      link.href = png;
      link.download = qrFileName(fileLabel ?? label);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      setStatus("Téléchargement impossible. Réessayez.");
    }
  }

  async function share() {
    setStatus(null);
    try {
      const png = await qrPngDataUrl(value);
      const blob = await (await fetch(png)).blob();
      const file = new File([blob], qrFileName(fileLabel ?? label), { type: "image/png" });
      const data: ShareData = { title: label, text: shareText ?? value, url: value };
      if (navigator.canShare?.({ files: [file] })) data.files = [file];
      await navigator.share(data);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setStatus("Partage impossible depuis ce téléphone. Utilisez « Télécharger ».");
    }
  }

  return (
    <figure className="space-y-2">
      <div
        className="inline-flex items-center justify-center rounded-2xl border border-line bg-white p-2"
        style={{ width: size + 18, height: size + 18 }}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- image générée localement (data:), pas d'optimisation possible
          <img src={src} alt={label} width={size} height={size} data-testid="qr-image" />
        ) : (
          <span className="text-xs text-muted" role="status">
            {failed ? "Code QR indisponible" : "Préparation du code…"}
          </span>
        )}
      </div>
      {caption ? <figcaption className="max-w-xs text-xs text-muted">{caption}</figcaption> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-ghost btn-compact" onClick={() => void download()} disabled={!src}>
          Télécharger le code QR
        </button>
        {canShare ? (
          <button type="button" className="btn btn-ghost btn-compact" onClick={() => void share()} disabled={!src}>
            Partager
          </button>
        ) : null}
      </div>
      {status ? (
        <p className="text-xs text-danger" role="alert">
          {status}
        </p>
      ) : null}
    </figure>
  );
}
