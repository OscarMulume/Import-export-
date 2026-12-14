// =============================================================================
// Paiement mobile money en ligne — logique pure, sans accès réseau ni secret.
// -----------------------------------------------------------------------------
// Partagée par la fonction Edge `mobile-money` (Deno) et testée côté application
// (Vitest, src/lib/payments/mobile-money-gateway.test.ts).
//
// Deux agrégateurs couvrent la RDC (vérifié le 11/12/2026) :
//   * pawaPay  : M-Pesa (VODACOM_MPESA_COD), Airtel (AIRTEL_COD), Orange (ORANGE_COD),
//                en CDF et en USD — https://docs.pawapay.io/v2/docs/providers
//   * FlexPay  : agrégateur congolais, M-Pesa, Airtel, Orange et Afrimoney
//                (contrat marchand requis ; adresses d'API remises à l'ouverture).
// Wave a reçu l'agrément de la Banque centrale du Congo le 17/11/2026 mais n'a pas
// encore de service ni d'API marchande publiés en RDC : il n'est pas branché.
//
// Règle d'or : un paiement n'est « réussi » que si l'API de l'agrégateur, interrogée
// par le serveur, répond « terminé » pour le bon montant et la bonne devise.
// =============================================================================

export type Gateway = "pawapay" | "flexpay";
export type Operator = "mpesa" | "airtel" | "orange" | "afrimoney";
export type Currency = "USD" | "CDF";

/** Statuts internes d'une tentative de paiement (table ie_payments). */
export type GatewayStatus =
  | "accepted"
  | "processing"
  | "in_reconciliation"
  | "completed"
  | "failed"
  | "rejected";

export const OPERATORS: readonly Operator[] = ["mpesa", "airtel", "orange", "afrimoney"];

export function isOperator(value: unknown): value is Operator {
  return typeof value === "string" && (OPERATORS as readonly string[]).includes(value);
}

export function isGateway(value: unknown): value is Gateway {
  return value === "pawapay" || value === "flexpay";
}

const PAWAPAY_PROVIDERS: Record<Operator, string | null> = {
  mpesa: "VODACOM_MPESA_COD",
  airtel: "AIRTEL_COD",
  orange: "ORANGE_COD",
  afrimoney: null,
};

export function pawapayProvider(operator: Operator): string | null {
  return PAWAPAY_PROVIDERS[operator];
}

export function gatewaySupports(gateway: Gateway, operator: Operator): boolean {
  if (gateway === "pawapay") return pawapayProvider(operator) !== null;
  return true;
}

/**
 * Numéro au format international RDC sans « + » : 243 suivi de 9 chiffres.
 * Accepte « 0812345678 », « 812345678 », « +243 81 234 5678 ». Sinon null.
 */
export function toCongoMsisdn(phone: string): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  let national: string | null = null;
  if (digits.length === 12 && digits.startsWith("243")) national = digits.slice(3);
  else if (digits.length === 10 && digits.startsWith("0")) national = digits.slice(1);
  else if (digits.length === 9) national = digits;
  if (!national || !/^[89]\d{8}$/.test(national)) return null;
  return `243${national}`;
}

/** Montant envoyé à l'agrégateur : CDF sans décimales, USD avec deux décimales. */
export function formatGatewayAmount(amount: number, currency: Currency): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("INVALID_AMOUNT");
  }
  if (currency === "CDF") {
    if (!Number.isInteger(amount)) throw new Error("INVALID_AMOUNT");
    return String(amount);
  }
  return (Math.round(amount * 100) / 100).toFixed(2);
}

// --- pawaPay (API v2) --------------------------------------------------------

export const PAWAPAY_SANDBOX_URL = "https://api.sandbox.pawapay.io";

export type PawapayDepositInput = {
  paymentId: string;
  amount: string;
  currency: Currency;
  msisdn: string;
  operator: Operator;
};

/** Corps de POST /v2/deposits (champs documentés uniquement). */
export function buildPawapayDeposit(input: PawapayDepositInput) {
  const provider = pawapayProvider(input.operator);
  if (!provider) throw new Error("OPERATOR_UNSUPPORTED");
  return {
    depositId: input.paymentId,
    amount: input.amount,
    currency: input.currency,
    payer: {
      type: "MMO",
      accountDetails: { phoneNumber: input.msisdn, provider },
    },
  };
}

export type GatewayResult = {
  status: GatewayStatus;
  amount?: string;
  currency?: string;
  providerTransactionId?: string;
  providerReference?: string;
  failure?: string;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function failureOf(value: unknown): string | undefined {
  const reason = record(value);
  return text(reason.failureCode) ?? text(reason.failureMessage);
}

/** Réponse de POST /v2/deposits. DUPLICATE_IGNORED = déjà reçu : on suit le statut. */
export function parsePawapayInitiation(body: unknown): GatewayResult {
  const data = record(body);
  const status = text(data.status);
  if (status === "ACCEPTED" || status === "DUPLICATE_IGNORED") return { status: "accepted" };
  if (status === "REJECTED") return { status: "rejected", failure: failureOf(data.failureReason) ?? "REJECTED" };
  // Erreur inconnue (HTTP 500 sans statut) : le résultat n'est pas connu, on vérifiera.
  return { status: "processing", failure: failureOf(data.failureReason) };
}

const PAWAPAY_STATUSES: Record<string, GatewayStatus> = {
  ACCEPTED: "accepted",
  PROCESSING: "processing",
  IN_RECONCILIATION: "in_reconciliation",
  COMPLETED: "completed",
  FAILED: "failed",
};

/** Réponse de GET /v2/deposits/{depositId}. */
export function parsePawapayCheck(body: unknown): GatewayResult | null {
  const root = record(body);
  if (text(root.status) !== "FOUND") return null;
  const data = record(root.data);
  const status = PAWAPAY_STATUSES[text(data.status) ?? ""];
  if (!status) return { status: "processing" };
  return {
    status,
    amount: text(data.amount),
    currency: text(data.currency),
    providerTransactionId: text(data.providerTransactionId),
    failure: status === "failed" ? failureOf(data.failureReason) ?? "FAILED" : undefined,
  };
}

// --- FlexPay -----------------------------------------------------------------
// TODO(Oscar) : confirmer les champs avec la documentation remise par FlexPay à
// l'ouverture du compte marchand. Les adresses d'API ne sont pas codées en dur.

export type FlexpayPaymentInput = {
  merchant: string;
  reference: string;
  amount: string;
  currency: Currency;
  msisdn: string;
  callbackUrl: string;
};

export function buildFlexpayPayment(input: FlexpayPaymentInput) {
  return {
    merchant: input.merchant,
    type: "1",
    phone: input.msisdn,
    reference: input.reference,
    amount: input.amount,
    currency: input.currency,
    callbackUrl: input.callbackUrl,
  };
}

export function parseFlexpayInitiation(body: unknown): GatewayResult {
  const data = record(body);
  const code = String(data.code ?? "");
  const orderNumber = text(data.orderNumber);
  if (code === "0" && orderNumber) return { status: "accepted", providerReference: orderNumber };
  return { status: "rejected", failure: text(data.message) ?? "REJECTED" };
}

/**
 * Seul « code 0 + transaction.status 0 » vaut paiement terminé. Tout autre cas reste
 * « en cours » : on ne déclare jamais un échec ni une réussite sans certitude.
 */
export function parseFlexpayCheck(body: unknown): GatewayResult {
  const data = record(body);
  const transaction = record(data.transaction);
  const ok = String(data.code ?? "") === "0" && String(transaction.status ?? "") === "0";
  if (!ok) return { status: "processing" };
  return {
    status: "completed",
    amount: transaction.amount === undefined ? undefined : String(transaction.amount),
    currency: text(transaction.currency),
    providerTransactionId: text(transaction.provider_reference) ?? text(transaction.providerReference),
  };
}

/** Le montant annoncé par l'agrégateur correspond-il exactement à celui demandé ? */
export function amountMatches(expected: string, expectedCurrency: string, reported?: string, reportedCurrency?: string) {
  if (reported === undefined || reportedCurrency === undefined) return false;
  if (reportedCurrency.toUpperCase() !== expectedCurrency.toUpperCase()) return false;
  const a = Number(expected);
  const b = Number(reported);
  return Number.isFinite(a) && Number.isFinite(b) && Math.round(a * 100) === Math.round(b * 100);
}
