"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { referenceFromScan } from "@/lib/qr";

type BarcodeDetectorLike = { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> };
type BarcodeDetectorClass = new (options: { formats: string[] }) => BarcodeDetectorLike;

function detectorClass(): BarcodeDetectorClass | null {
  if (typeof window === "undefined") return null;
  const candidate = (window as unknown as { BarcodeDetector?: BarcodeDetectorClass }).BarcodeDetector;
  return typeof candidate === "function" && Boolean(navigator.mediaDevices?.getUserMedia) ? candidate : null;
}

/** Résultat d'une vérification : bon colis, autre commande, ou code étranger à la boutique. */
export function checkScan(raw: string, expected: string): { ok: boolean; message: string } {
  const found = referenceFromScan(raw);
  if (!found) return { ok: false, message: "Ce code n’est pas celui d’une commande de la boutique." };
  if (found !== expected.toUpperCase()) {
    return { ok: false, message: `Ce code est celui de la commande ${found}, pas de ${expected}.` };
  }
  return { ok: true, message: `Code vérifié : c’est bien la commande ${expected}.` };
}

/**
 * Vérification à la remise : le livreur scanne le code QR que le client montre (page de confirmation ou
 * « Mon espace »), ou tape la référence. Facultatif : la remise reste possible sans, si le client n'a pas son
 * téléphone. La caméra ne s'allume que pendant le scan, et rien n'est enregistré ni envoyé.
 */
export function CourierScan({ expected, onVerified }: { expected: string; onVerified: () => void }) {
  const [supported, setSupported] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [typed, setTyped] = useState("");
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    queueMicrotask(() => setSupported(detectorClass() !== null));
  }, []);

  const stop = useCallback(() => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setScanning(false);
  }, []);

  useEffect(() => stop, [stop]);

  useEffect(() => {
    const element = video.current;
    if (!scanning || !element || !stream.current) return;
    element.srcObject = stream.current;
    void element.play().catch(() => undefined);
  }, [scanning]);

  const conclude = useCallback(
    (raw: string) => {
      const check = checkScan(raw, expected);
      setResult(check);
      if (check.ok) onVerified();
    },
    [expected, onVerified],
  );

  async function start() {
    const Detector = detectorClass();
    if (!Detector) return;
    setResult(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      stream.current = media;
      setScanning(true);
      const detector = new Detector({ formats: ["qr_code"] });
      timer.current = window.setInterval(() => {
        const element = video.current;
        if (!element || element.readyState < 2) return;
        void detector
          .detect(element)
          .then((codes) => {
            const first = codes[0]?.rawValue;
            if (!first) return;
            stop();
            conclude(first);
          })
          .catch(() => undefined);
      }, 350);
    } catch {
      stop();
      setResult({ ok: false, message: "Caméra refusée ou indisponible. Tapez la référence ci-dessous." });
    }
  }

  function submitTyped(event: FormEvent) {
    event.preventDefault();
    if (!typed.trim()) return;
    conclude(typed);
  }

  return (
    <div className="space-y-3 rounded-2xl border border-line p-4">
      <h3 className="text-sm font-semibold">Vérifier le colis avec le code du client (facultatif)</h3>
      <p className="text-xs text-muted">
        Le client montre le code QR de sa commande sur son téléphone. La caméra ne s’allume que pendant le scan.
      </p>
      {supported ? (
        scanning ? (
          <div className="space-y-2">
            <video ref={video} className="w-full max-w-xs rounded-xl bg-black" muted playsInline aria-label="Caméra" />
            <button type="button" className="btn btn-ghost btn-compact" onClick={stop}>
              Arrêter la caméra
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => void start()}>
            Scanner le code QR du client
          </button>
        )
      ) : (
        <p className="text-xs text-muted">Ce navigateur ne lit pas les codes QR : tapez la référence montrée.</p>
      )}
      <form className="flex flex-wrap items-end gap-2" onSubmit={submitTyped}>
        <label className="text-xs font-medium">
          Référence montrée par le client
          <input
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            className="mt-1 block w-48 rounded-xl border border-line bg-surface-solid px-3 py-2 font-mono text-sm uppercase"
            placeholder="IE-AAAAMMJJ-XXXX"
            autoCapitalize="characters"
          />
        </label>
        <button type="submit" className="btn btn-ghost btn-compact min-h-11">
          Vérifier
        </button>
      </form>
      {result ? (
        <p className={`text-sm ${result.ok ? "text-success" : "text-danger"}`} role="status">
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
