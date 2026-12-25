"use client";

import { useCallback, useSyncExternalStore } from "react";
import { readSession, SESSION_KEY, writeSession, type CustomerSession } from "./customer-account";

const EVENT = "ie-compte-change";
let cachedRaw: string | null | undefined;
let cached: CustomerSession | null = null;

function snapshot(): CustomerSession | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(SESSION_KEY);
  } catch {
    raw = null;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = readSession(window.localStorage);
  }
  return cached;
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === SESSION_KEY) onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** Session du compte client dans ce navigateur (null = pas connecté), partagée entre les écrans. */
export function useCustomerSession(): [CustomerSession | null, (next: CustomerSession | null) => void] {
  const session = useSyncExternalStore(subscribe, snapshot, () => null);
  const set = useCallback((next: CustomerSession | null) => {
    writeSession(window.localStorage, next);
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [session, set];
}
