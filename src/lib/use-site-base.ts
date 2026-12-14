"use client";

import { useEffect, useState } from "react";
import { siteBase } from "./notify";

/** Adresse publique de la boutique vue depuis ce navigateur (vide avant l'affichage côté client). */
export function useSiteBase(): string {
  const [base, setBase] = useState("");
  useEffect(() => {
    queueMicrotask(() => setBase(siteBase(window.location.origin)));
  }, []);
  return base;
}
