// Fonction Edge Supabase — paiement mobile money en ligne (pawaPay ou FlexPay).
//
// Actions (POST, JSON) :
//   { action: "start", reference, phone, operator, currency, payerPhone }
//       → crée la tentative (montant lu dans la commande) puis demande le paiement
//         à l'agrégateur : le client confirme avec son code PIN sur son téléphone.
//   { action: "check", paymentId, reference }
//       → interroge l'agrégateur et enregistre le résultat.
// Rappels des agrégateurs : POST ?callback=pawapay | ?callback=flexpay.
//   Le contenu d'un rappel n'est jamais cru : il sert seulement à savoir quelle
//   tentative revérifier auprès de l'API de l'agrégateur.
//
// Déploiement (quand Oscar le décide) :
//   supabase functions deploy mobile-money --no-verify-jwt
//   supabase secrets set PAWAPAY_API_TOKEN=...            (ou les secrets FlexPay)
// Voir README.md à côté. Aucun secret dans le dépôt.

import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  buildFlexpayPayment,
  buildPawapayDeposit,
  isOperator,
  parseFlexpayCheck,
  parseFlexpayInitiation,
  parsePawapayCheck,
  parsePawapayInitiation,
  PAWAPAY_SANDBOX_URL,
  toCongoMsisdn,
  type Currency,
  type Gateway,
  type GatewayResult,
  type Operator,
} from "../_shared/mobile-money.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type PaymentJson = {
  paymentId: string;
  reference: string;
  gateway: Gateway;
  operator: Operator;
  payerPhone: string;
  amount: string;
  currency: Currency;
  status: string;
  providerReference: string | null;
  orderStatus: string;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function env(name: string): string {
  return (Deno.env.get(name) ?? "").trim();
}

const supabase = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});

function sqlCode(message: string | undefined): string {
  const match = (message ?? "").match(/[A-Z][A-Z_]{3,}/);
  return match ? match[0] : "UNKNOWN";
}

async function record(paymentId: string, result: GatewayResult): Promise<PaymentJson> {
  const { data, error } = await supabase.rpc("ie_record_gateway_payment", {
    p_payment_id: paymentId,
    p_status: result.status,
    p_amount: result.amount ?? null,
    p_currency: result.currency ?? null,
    p_provider_transaction_id: result.providerTransactionId ?? null,
    p_provider_reference: result.providerReference ?? null,
    p_failure: result.failure ?? null,
  });
  if (error) throw new Error(sqlCode(error.message));
  return data as PaymentJson;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadPayment(paymentId: string): Promise<PaymentJson | null> {
  if (!UUID.test(paymentId)) return null;
  const { data, error } = await supabase.rpc("ie_payment_json", { p_payment_id: paymentId });
  if (error) throw new Error(sqlCode(error.message));
  return (data as PaymentJson | null) ?? null;
}

// --- Appels aux agrégateurs ---------------------------------------------------

async function callJson(url: string, init: RequestInit): Promise<{ ok: boolean; body: unknown }> {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => null);
  return { ok: response.ok, body };
}

async function initiate(payment: PaymentJson): Promise<GatewayResult> {
  const msisdn = toCongoMsisdn(payment.payerPhone);
  if (!msisdn) return { status: "rejected", failure: "INVALID_PHONE" };

  if (payment.gateway === "pawapay") {
    const token = env("PAWAPAY_API_TOKEN");
    if (!token) throw new Error("GATEWAY_NOT_CONFIGURED");
    const base = env("PAWAPAY_BASE_URL") || PAWAPAY_SANDBOX_URL;
    const { body } = await callJson(`${base}/v2/deposits`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(
        buildPawapayDeposit({
          paymentId: payment.paymentId,
          amount: payment.amount,
          currency: payment.currency,
          msisdn,
          operator: payment.operator,
        }),
      ),
    });
    return parsePawapayInitiation(body);
  }

  const token = env("FLEXPAY_TOKEN");
  const merchant = env("FLEXPAY_MERCHANT");
  const paymentUrl = env("FLEXPAY_PAYMENT_URL");
  if (!token || !merchant || !paymentUrl) throw new Error("GATEWAY_NOT_CONFIGURED");
  const { body } = await callJson(paymentUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(
      buildFlexpayPayment({
        merchant,
        // Référence unique par tentative : la commande peut avoir plusieurs essais.
        reference: payment.paymentId,
        amount: payment.amount,
        currency: payment.currency,
        msisdn,
        callbackUrl: `${env("SUPABASE_URL")}/functions/v1/mobile-money?callback=flexpay`,
      }),
    ),
  });
  return parseFlexpayInitiation(body);
}

async function check(payment: PaymentJson): Promise<GatewayResult | null> {
  if (payment.gateway === "pawapay") {
    const token = env("PAWAPAY_API_TOKEN");
    if (!token) throw new Error("GATEWAY_NOT_CONFIGURED");
    const base = env("PAWAPAY_BASE_URL") || PAWAPAY_SANDBOX_URL;
    const { body } = await callJson(`${base}/v2/deposits/${encodeURIComponent(payment.paymentId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return parsePawapayCheck(body);
  }
  const token = env("FLEXPAY_TOKEN");
  const checkUrl = env("FLEXPAY_CHECK_URL");
  if (!token || !checkUrl) throw new Error("GATEWAY_NOT_CONFIGURED");
  if (!payment.providerReference) return null;
  const { body } = await callJson(`${checkUrl.replace(/\/$/, "")}/${encodeURIComponent(payment.providerReference)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseFlexpayCheck(body);
}

function publicView(payment: PaymentJson) {
  return {
    paymentId: payment.paymentId,
    reference: payment.reference,
    status: payment.status,
    orderStatus: payment.orderStatus,
    amount: payment.amount,
    currency: payment.currency,
  };
}

async function refresh(payment: PaymentJson): Promise<PaymentJson> {
  if (["completed", "failed", "rejected", "review"].includes(payment.status)) return payment;
  const result = await check(payment);
  if (!result) return payment;
  return record(payment.paymentId, result);
}

// --- Point d'entrée ------------------------------------------------------------

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const url = new URL(request.url);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return json({ error: "INVALID_JSON" }, 400);

  try {
    // Rappels : on ne lit que l'identifiant, puis on revérifie auprès de l'API.
    const callback = url.searchParams.get("callback");
    if (callback === "pawapay") {
      const id = typeof body.depositId === "string" ? body.depositId : "";
      const payment = id ? await loadPayment(id) : null;
      if (payment) await refresh(payment);
      return json({ received: true });
    }
    if (callback === "flexpay") {
      const ref = typeof body.reference === "string" ? body.reference : "";
      const payment = ref ? await loadPayment(ref) : null;
      if (payment) await refresh(payment);
      return json({ received: true });
    }

    if (body.action === "start") {
      const operator = body.operator;
      const currency = body.currency;
      if (!isOperator(operator) || (currency !== "USD" && currency !== "CDF")) {
        return json({ error: "INVALID_INPUT" }, 400);
      }
      const { data, error } = await supabase.rpc("ie_start_gateway_payment", {
        p_reference: String(body.reference ?? ""),
        p_phone: String(body.phone ?? ""),
        p_operator: operator,
        p_currency: currency,
        p_payer_phone: String(body.payerPhone ?? ""),
      });
      if (error) return json({ error: sqlCode(error.message) }, 422);
      const payment = data as PaymentJson;
      let result: GatewayResult;
      try {
        result = await initiate(payment);
      } catch (cause) {
        const code = cause instanceof Error ? cause.message : "NETWORK";
        if (code === "GATEWAY_NOT_CONFIGURED") {
          await record(payment.paymentId, { status: "rejected", failure: code });
          return json({ error: code }, 503);
        }
        // Résultat inconnu : la tentative reste ouverte, on revérifiera.
        return json(publicView(payment), 202);
      }
      return json(publicView(await record(payment.paymentId, result)));
    }

    if (body.action === "check") {
      const id = typeof body.paymentId === "string" ? body.paymentId : "";
      const payment = id ? await loadPayment(id) : null;
      if (!payment || payment.reference !== String(body.reference ?? "").trim().toUpperCase()) {
        return json({ error: "NOT_FOUND" }, 404);
      }
      return json(publicView(await refresh(payment)));
    }

    return json({ error: "UNKNOWN_ACTION" }, 400);
  } catch (cause) {
    return json({ error: cause instanceof Error ? cause.message : "UNKNOWN" }, 500);
  }
});
