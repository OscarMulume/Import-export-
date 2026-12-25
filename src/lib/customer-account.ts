import type { Order } from "./order";

/**
 * Compte client sans mot de passe : le numéro de téléphone, confirmé par un code reçu par SMS ou WhatsApp.
 * La commande sans compte reste possible. Le jeton de session est gardé dans ce navigateur seulement.
 */
export type CustomerSession = { token: string; phoneKey: string; expiresAt: string };

export type SavedAddress = { id: string; label: string; commune: string; address: string };

export type SavedAddressDraft = Omit<SavedAddress, "id"> & { id?: string };

export type CustomerAccount = { phoneKey: string; orders: Order[]; addresses: SavedAddress[] };

/** Réponse à une demande de code : en démonstration locale, le code est montré au lieu d'être envoyé. */
export type CodeRequest = { channel: "demonstration" | "sms"; demoCode?: string };

export const SESSION_KEY = "ie.compte.v1";
export const MAX_ADDRESSES = 5;
export const CODE_PATTERN = /^\d{6}$/;

/** Texte du SMS (le même que dans la fonction Edge customer-code). */
export function codeMessage(code: string): string {
  return `Import-Export : votre code de connexion est ${code}. Il expire dans 10 minutes. Ne le donnez à personne.`;
}

/** Numéro affiché sans tout montrer : « … 000 001 ». */
export function maskedPhone(phoneKey: string): string {
  const digits = phoneKey.replace(/\D/g, "");
  return digits.length < 6 ? "…" : `… ${digits.slice(-6, -3)} ${digits.slice(-3)}`;
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export function readSession(storage: Storage | undefined, now = new Date()): CustomerSession | null {
  try {
    const raw = storage?.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomerSession>;
    if (typeof parsed.token !== "string" || parsed.token.length < 32) return null;
    if (typeof parsed.phoneKey !== "string" || typeof parsed.expiresAt !== "string") return null;
    if (!(new Date(parsed.expiresAt).getTime() > now.getTime())) return null;
    return { token: parsed.token, phoneKey: parsed.phoneKey, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

export function writeSession(storage: Storage | undefined, session: CustomerSession | null): void {
  try {
    if (session) storage?.setItem(SESSION_KEY, JSON.stringify(session));
    else storage?.removeItem(SESSION_KEY);
  } catch {
    // Stockage indisponible : la session dure le temps de la page.
  }
}

export function validateAddress(draft: SavedAddressDraft, communes: string[]): string | null {
  if (draft.label.trim().length < 1 || draft.label.trim().length > 40) return "Donnez un nom à l’adresse (Maison, Bureau…).";
  if (!communes.includes(draft.commune.trim())) return "Choisissez une commune desservie.";
  const address = draft.address.trim();
  if (address.length < 5 || address.length > 300) return "Indiquez l’adresse (avenue, numéro, repère).";
  return null;
}
