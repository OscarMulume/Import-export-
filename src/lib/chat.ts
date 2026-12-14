/**
 * Chat entre les clients et la boutique.
 *
 * Le client ouvre une discussion depuis le site ; il reçoit un jeton secret gardé
 * dans son navigateur, qui seul permet de relire la discussion et d'y écrire.
 * L'équipe lit et répond depuis l'administration (onglet Discussions).
 */

export const CHAT_MAX_BODY = 1000;
/** Rafraîchissement de la discussion ouverte, en millisecondes (léger pour les petits forfaits). */
export const CHAT_POLL_MS = 15_000;
export const LOCAL_CHAT_TOKEN_KEY = "ie.chat-token.v1";

export type ChatSender = "customer" | "shop";
export type ChatStatus = "open" | "closed";

export type ChatMessage = {
  id: string;
  threadId: string;
  sender: ChatSender;
  body: string;
  createdAt: string;
};

export type ChatThread = {
  id: string;
  customerName: string;
  customerPhone: string;
  status: ChatStatus;
  /** Messages du client pas encore lus par la boutique. */
  shopUnread: number;
  /** Réponses de la boutique pas encore lues par le client. */
  customerUnread: number;
  lastMessageAt: string;
  lastPreview: string;
  createdAt: string;
};

export type CustomerChat = { thread: ChatThread; messages: ChatMessage[] };
export type OpenedChat = CustomerChat & { token: string };

export type ChatStartInput = { name: string; phone: string; body: string };
export type ChatStartErrors = Partial<Record<keyof ChatStartInput, string>>;

const PHONE_PATTERN = /^[+]?[\d\s().-]+$/;

export function validateChatBody(body: string): string | null {
  const trimmed = body.trim();
  if (!trimmed) return "Écrivez votre message.";
  if (trimmed.length > CHAT_MAX_BODY) return `Le message est limité à ${CHAT_MAX_BODY} caractères.`;
  return null;
}

export function validateChatStart(input: ChatStartInput): ChatStartErrors {
  const errors: ChatStartErrors = {};
  const name = input.name.trim();
  const phone = input.phone.trim();
  const digits = phone.replace(/\D/g, "");
  if (name.length < 2 || name.length > 120) errors.name = "Indiquez votre nom (2 caractères minimum).";
  if (!PHONE_PATTERN.test(phone) || digits.length < 8 || digits.length > 15) {
    errors.phone = "Indiquez un numéro de téléphone valide.";
  }
  const body = validateChatBody(input.body);
  if (body) errors.body = body;
  return errors;
}

export function chatPreview(body: string): string {
  return body.trim().replace(/\s+/g, " ").slice(0, 140);
}

/** Total des messages clients non lus, pour le badge de l'onglet Discussions. */
export function unreadTotal(threads: ChatThread[]): number {
  return threads.reduce((sum, thread) => sum + thread.shopUnread, 0);
}

/** Les plus récentes d'abord ; les discussions fermées après les ouvertes. */
export function sortThreads(threads: ChatThread[]): ChatThread[] {
  return [...threads].sort((a, b) => {
    if (a.status !== b.status) return a.status === "open" ? -1 : 1;
    return b.lastMessageAt.localeCompare(a.lastMessageAt);
  });
}

export function formatChatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("fr-FR", {
    timeZone: "Africa/Kinshasa",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function readChatToken(storage: Pick<Storage, "getItem"> | undefined): string | null {
  try {
    const value = storage?.getItem(LOCAL_CHAT_TOKEN_KEY) ?? null;
    return value && /^[a-f0-9]{32,128}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeChatToken(storage: Pick<Storage, "setItem" | "removeItem"> | undefined, token: string | null) {
  try {
    if (token) storage?.setItem(LOCAL_CHAT_TOKEN_KEY, token);
    else storage?.removeItem(LOCAL_CHAT_TOKEN_KEY);
  } catch {
    // Navigateur sans stockage : la discussion reste lisible tant que la page est ouverte.
  }
}

/**
 * Lien WhatsApp vers le client. Un numéro local de RDC (« 081… ») reçoit l'indicatif +243.
 */
export function customerWhatsappLink(phone: string): string | null {
  let digits = phone.replace(/\D/g, "");
  if (/^0\d{9}$/.test(digits)) digits = `243${digits.slice(1)}`;
  if (digits.length < 8 || digits.length > 15) return null;
  return `https://wa.me/${digits}`;
}
