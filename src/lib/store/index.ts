import { createLocalBackend } from "./local-backend";
import type { StoreBackend } from "./types";

export * from "./types";

let backend: StoreBackend | null = null;

/** Supabase si l'adresse et la clé publique sont fournies au build, sinon démo locale. */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim(),
  );
}

/**
 * Le client Supabase (environ 77 Ko compressés) n'est téléchargé qu'au premier appel à la base,
 * et non avec chaque page : la boutique s'affiche plus vite sur une connexion lente.
 * Chaque méthode de StoreBackend renvoie une promesse : on attend le module, puis on délègue.
 */
export function createLazyBackend(load: () => Promise<StoreBackend>, kind: StoreBackend["kind"]): StoreBackend {
  let pending: Promise<StoreBackend> | null = null;
  // Un échec de téléchargement (réseau coupé) n'est pas gardé : le prochain appel réessaie.
  const real = () =>
    (pending ??= load().catch((cause: unknown) => {
      pending = null;
      throw cause;
    }));
  return new Proxy({ kind } as StoreBackend, {
    get(target, property) {
      if (property === "kind") return target.kind;
      if (property === "then" || typeof property === "symbol") return undefined; // ni promesse ni valeur spéciale
      return async (...args: unknown[]) => {
        const instance = await real();
        const method = (instance as unknown as Record<PropertyKey, unknown>)[property];
        if (typeof method !== "function") throw new TypeError(`Méthode inconnue : ${String(property)}`);
        return (method as (...a: unknown[]) => unknown).apply(instance, args);
      };
    },
  });
}

export function getBackend(): StoreBackend {
  if (backend) return backend;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  backend =
    url && key
      ? createLazyBackend(
          () => import("./supabase-backend").then((module) => module.createSupabaseBackend(url, key)),
          "supabase",
        )
      : createLocalBackend(window.localStorage);
  return backend;
}
