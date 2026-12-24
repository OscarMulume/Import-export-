"use client";

import { useEffect, useRef } from "react";

/**
 * Appelle `tick` toutes les `intervalMs` tant que l'onglet est visible et que l'appareil est en ligne,
 * et tout de suite au retour sur l'onglet ou au retour du réseau. Rien ne tourne en arrière-plan :
 * pas de consommation de données quand le client ne regarde pas la page.
 */
export function usePollWhileVisible(tick: () => void | Promise<void>, intervalMs: number, enabled: boolean) {
  const latest = useRef(tick);

  useEffect(() => {
    latest.current = tick;
  }, [tick]);

  useEffect(() => {
    if (!enabled) return;
    let timer: number | null = null;
    const visible = () => document.visibilityState !== "hidden";
    const online = () => typeof navigator === "undefined" || navigator.onLine !== false;
    const run = () => {
      if (visible() && online()) void latest.current();
    };
    const schedule = () => {
      if (timer !== null) window.clearInterval(timer);
      timer = window.setInterval(run, intervalMs);
    };
    const wake = () => {
      if (!visible()) return;
      run();
      schedule();
    };
    schedule();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [enabled, intervalMs]);
}
