"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Product } from "./catalogue";
import { visibleProducts } from "./catalogue";
import { defaultSettings } from "./store/defaults";
import { getBackend, isSupabaseConfigured, type StoreBackend, type StoreSnapshot } from "./store";

const CACHE_KEY = "ie.cache.v1";

type Status = "loading" | "ready" | "error";

type StoreContextValue = {
  status: Status;
  /** true = données de la dernière visite, en attente de mise à jour (hors-ligne). */
  stale: boolean;
  error: string | null;
  snapshot: StoreSnapshot | null;
  /** Produits en vente. */
  products: Product[];
  settings: StoreSnapshot["settings"];
  zones: StoreSnapshot["zones"];
  mode: "local" | "supabase";
  refresh: () => Promise<void>;
  backend: () => StoreBackend;
};

const StoreContext = createContext<StoreContextValue | null>(null);

function readCache(): StoreSnapshot | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as StoreSnapshot) : null;
  } catch {
    return null;
  }
}

function writeCache(snapshot: StoreSnapshot): void {
  try {
    // Les photos envoyées en données intégrées (démo locale) ne sont pas mises en cache.
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Cache indisponible : la boutique fonctionne quand même en ligne.
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<StoreSnapshot | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mode = isSupabaseConfigured() ? "supabase" : "local";

  const refresh = useCallback(async () => {
    try {
      const fresh = await getBackend().loadSnapshot();
      setSnapshot(fresh);
      setStatus("ready");
      setStale(false);
      setError(null);
      if (mode === "supabase") writeCache(fresh);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chargement impossible.");
      setStatus((previous) => (previous === "ready" ? "ready" : "error"));
    }
  }, [mode]);

  useEffect(() => {
    let cancelled = false;
    if (mode === "supabase") {
      const cached = readCache();
      if (cached) {
        queueMicrotask(() => {
          if (cancelled) return;
          setSnapshot((current) => current ?? cached);
          setStale(true);
          setStatus((current) => (current === "loading" ? "ready" : current));
        });
      }
    }
    queueMicrotask(() => {
      if (!cancelled) void refresh();
    });

    function handleOnline() {
      void refresh();
    }
    window.addEventListener("online", handleOnline);
    return () => {
      cancelled = true;
      window.removeEventListener("online", handleOnline);
    };
  }, [mode, refresh]);

  const value = useMemo<StoreContextValue>(
    () => ({
      status,
      stale,
      error,
      snapshot,
      products: snapshot ? visibleProducts(snapshot.products) : [],
      settings: snapshot?.settings ?? defaultSettings(),
      zones: snapshot?.zones ?? [],
      mode,
      refresh,
      backend: getBackend,
    }),
    [status, stale, error, snapshot, mode, refresh],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreContextValue {
  const context = useContext(StoreContext);
  if (!context) throw new Error("useStore doit être utilisé à l'intérieur de StoreProvider.");
  return context;
}
