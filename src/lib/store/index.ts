import { createLocalBackend } from "./local-backend";
import { createSupabaseBackend } from "./supabase-backend";
import type { StoreBackend } from "./types";

export * from "./types";

let backend: StoreBackend | null = null;

/** Supabase si l'adresse et la clé publique sont fournies au build, sinon démo locale. */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim(),
  );
}

export function getBackend(): StoreBackend {
  if (backend) return backend;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  backend =
    url && key ? createSupabaseBackend(url, key) : createLocalBackend(window.localStorage);
  return backend;
}
