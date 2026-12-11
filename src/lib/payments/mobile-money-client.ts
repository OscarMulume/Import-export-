import type { StoreSettings } from "@/lib/store/types";

/**
 * Paiement mobile money en ligne, côté navigateur. Le navigateur ne connaît ni la
 * clé de l'agrégateur ni le montant à débiter : il appelle la fonction Edge
 * `mobile-money`, qui lit le montant dans la commande et parle à l'agrégateur.
 */

export type OnlineOperator = "mpesa" | "airtel" | "orange" | "afrimoney";

export type OnlinePaymentState = {
  paymentId: string;
  reference: string;
  status: string;
  orderStatus: string;
  amount: string;
  currency: "USD" | "CDF";
};

export type OnlinePaymentResult =
  | { ok: true; payment: OnlinePaymentState }
  | { ok: false; error: string; message: string };

const MESSAGES: Record<string, string> = {
  ONLINE_PAYMENT_DISABLED: "Le paiement en ligne n’est pas activé. Utilisez le paiement manuel ci-dessous.",
  GATEWAY_NOT_CONFIGURED: "Le paiement en ligne n’est pas encore configuré. Utilisez le paiement manuel ci-dessous.",
  OPERATOR_UNSUPPORTED: "Cet opérateur n’est pas disponible en paiement en ligne. Utilisez le paiement manuel.",
  INVALID_PHONE: "Vérifiez le numéro mobile money (exemple : 0812345678).",
  NOT_FOUND: "Commande introuvable.",
  DEMO_ORDER: "Cette commande est une démonstration : aucun paiement réel n’est demandé.",
  ORDER_NOT_PAYABLE: "Cette commande n’attend plus de paiement.",
  PAYMENT_IN_PROGRESS: "Un paiement est déjà en cours. Confirmez-le sur votre téléphone ou réessayez dans 15 minutes.",
  TOO_MANY_ATTEMPTS: "Trop d’essais pour cette commande. Contactez la boutique.",
  NETWORK: "Connexion impossible. Vérifiez internet puis réessayez.",
};

export function onlinePaymentMessage(code: string): string {
  return MESSAGES[code] ?? "Le paiement n’a pas pu être lancé. Réessayez ou utilisez le paiement manuel.";
}

function endpoint(): { url: string; key: string } | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!base || !key) return null;
  return { url: `${base.replace(/\/$/, "")}/functions/v1/mobile-money`, key };
}

/** Opérateurs payables en ligne selon l'agrégateur choisi par le propriétaire. */
export function onlineOperators(settings: Pick<StoreSettings, "onlinePayment" | "paymentGateway">): OnlineOperator[] {
  if (!settings.onlinePayment || settings.paymentGateway === "none" || !endpoint()) return [];
  if (settings.paymentGateway === "pawapay") return ["mpesa", "airtel", "orange"];
  return ["mpesa", "airtel", "orange", "afrimoney"];
}

async function call(body: Record<string, unknown>, fetcher: typeof fetch): Promise<OnlinePaymentResult> {
  const target = endpoint();
  if (!target) return { ok: false, error: "GATEWAY_NOT_CONFIGURED", message: onlinePaymentMessage("GATEWAY_NOT_CONFIGURED") };
  try {
    const response = await fetcher(target.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: target.key,
        Authorization: `Bearer ${target.key}`,
      },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!data || typeof data.error === "string" || typeof data.paymentId !== "string") {
      const code = typeof data?.error === "string" ? data.error : "UNKNOWN";
      return { ok: false, error: code, message: onlinePaymentMessage(code) };
    }
    return { ok: true, payment: data as unknown as OnlinePaymentState };
  } catch {
    return { ok: false, error: "NETWORK", message: onlinePaymentMessage("NETWORK") };
  }
}

export function startOnlinePayment(
  input: {
    reference: string;
    phone: string;
    payerPhone: string;
    operator: OnlineOperator;
    currency: "USD" | "CDF";
  },
  fetcher: typeof fetch = fetch,
): Promise<OnlinePaymentResult> {
  return call({ action: "start", ...input }, fetcher);
}

export function checkOnlinePayment(
  paymentId: string,
  reference: string,
  fetcher: typeof fetch = fetch,
): Promise<OnlinePaymentResult> {
  return call({ action: "check", paymentId, reference }, fetcher);
}

/** Le statut est-il définitif ? (on arrête alors de vérifier) */
export function isFinalPaymentStatus(status: string): boolean {
  return status === "completed" || status === "failed" || status === "rejected" || status === "review";
}

/** Texte affiché au client pour un statut. « Payé » seulement si l'agrégateur l'a confirmé. */
export function paymentStatusText(status: string): string {
  switch (status) {
    case "completed":
      return "Paiement confirmé par l’opérateur. Merci !";
    case "failed":
    case "rejected":
      return "Le paiement n’a pas abouti. Aucun montant n’a été confirmé. Vous pouvez réessayer ou payer manuellement.";
    case "review":
      return "Le paiement est reçu mais doit être vérifié par la boutique. Elle vous contacte rapidement.";
    default:
      return "Demande envoyée. Confirmez le paiement sur votre téléphone avec votre code PIN.";
  }
}
