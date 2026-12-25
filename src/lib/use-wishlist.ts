"use client";

import { useCallback, useEffect, useState } from "react";
import { readWishlist, toggleWishlist, WISHLIST_EVENT, WISHLIST_KEY, writeWishlist } from "./wishlist";

const storage = () => (typeof window === "undefined" ? undefined : window.localStorage);

/** Liste d'envies partagée par tous les cœurs de la page (et les autres onglets). */
export function useWishlist(): { ids: string[]; has: (id: string) => boolean; toggle: (id: string) => void } {
  const [ids, setIds] = useState<string[]>([]);

  useEffect(() => {
    const sync = () => setIds(readWishlist(storage()));
    queueMicrotask(sync);
    const onStorage = (event: StorageEvent) => {
      if (event.key === WISHLIST_KEY) sync();
    };
    window.addEventListener(WISHLIST_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(WISHLIST_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const toggle = useCallback((id: string) => {
    const next = toggleWishlist(readWishlist(storage()), id);
    writeWishlist(storage(), next);
    setIds(next);
    window.dispatchEvent(new Event(WISHLIST_EVENT));
  }, []);

  return { ids, has: (id) => ids.includes(id), toggle };
}
