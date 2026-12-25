// Fonction Edge Supabase : envoie au client le message de suivi de sa commande, par SMS et par e-mail.
//
// DOUBLE INTERRUPTEUR, ÉTEINT PAR DÉFAUT :
//   1. ORDER_NOTIFY_ENABLED doit valoir « oui » ;
//   2. un fournisseur SMS ou e-mail doit être branché (mêmes secrets que customer-code,
//      voir ../_shared/messaging.ts et ../customer-code/README.md).
// Sans les deux, la fonction répond « NOTIFY_OFF » et rien n'est envoyé.
//
// Rien ne part tout seul : un membre de l'équipe appuie sur « Envoyer au client » dans l'administration.
// La fonction vérifie qu'il est bien membre de l'équipe, lit la commande côté serveur et envoie le texte de
// l'étape où elle en est, au numéro (et à l'e-mail s'il a été donné) saisis par le client à la commande.
// Un même message n'est jamais envoyé deux fois (table ie_order_notifications).
//
// Demandes (POST, JSON, avec le jeton de connexion de l'équipe) :
//   { "action": "channels" }        : { enabled, sms, email }
//   { "reference": "IE-…" }          : envoie et renvoie le résultat par canal
// Secrets facultatifs : SHOP_NAME (par défaut « Import-Export »), SITE_URL (adresse publique pour le lien
// de suivi ; sans elle, le lien est omis).

import { createClient } from "npm:@supabase/supabase-js@2";
import { maskEmail, maskPhone, readMessagingConfig, sendEmail, sendSms } from "../_shared/messaging.ts";
import { orderMessage, orderSubject } from "../_shared/order-messages.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

type Channel = "sms" | "email";

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const env = Deno.env.toObject();
  const config = readMessagingConfig(env);
  const enabled = (env.ORDER_NOTIFY_ENABLED ?? "").trim().toLowerCase() === "oui";
  for (const problem of config.problems) console.warn(`[config] ${problem}`);

  const url = env.SUPABASE_URL ?? "";
  const anonKey = env.SUPABASE_ANON_KEY ?? "";
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const authorization = request.headers.get("Authorization") ?? "";
  if (!url || !anonKey || !serviceKey) return json({ error: "NOTIFY_OFF" }, 503);

  // Seule l'équipe peut demander un envoi.
  const asUser = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: isAdmin } = await asUser.rpc("ie_is_admin");
  if (isAdmin !== true) return json({ error: "FORBIDDEN" }, 403);
  const { data: who } = await asUser.auth.getUser();
  const sentBy = who?.user?.email ?? "équipe";

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "INVALID_REQUEST" }, 400);
  }

  if (body.action === "channels") {
    return json({ enabled: enabled && (config.sms !== null || config.email !== null), sms: enabled && config.sms !== null, email: enabled && config.email !== null });
  }
  if (!enabled || (!config.sms && !config.email)) return json({ error: "NOTIFY_OFF" }, 503);

  const reference = typeof body.reference === "string" ? body.reference.trim().toUpperCase().slice(0, 40) : "";
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: order } = await admin
    .from("ie_orders")
    .select("id, reference, status, payment_method, customer_name, customer_phone, customer_email")
    .eq("reference", reference)
    .maybeSingle();
  if (!order) return json({ error: "ORDER_NOT_FOUND" }, 404);

  const shopName = (env.SHOP_NAME ?? "").trim() || "Import-Export";
  const base = (env.SITE_URL ?? "").trim().replace(/\/+$/, "");
  const text = orderMessage(
    { reference: order.reference, status: order.status, paymentMethod: order.payment_method, customerName: order.customer_name },
    shopName,
    base,
  );
  if (!text) return json({ error: "NOTHING_TO_SAY" }, 400);
  // Sans adresse publique, on retire le lien de suivi plutôt que d'envoyer un lien cassé.
  const message = base ? text : text.replace(/\s*Suivi : \S+/, "").replace(/ Vous pouvez suivre le livreur sur la carte : \S+/, "");

  const log = (line: string) => console.log(line);
  const results: Record<string, unknown> = {};

  async function once(channel: Channel, send: () => Promise<{ ok: boolean; id?: string; error?: string }>, to: string) {
    const { data: previous } = await admin
      .from("ie_order_notifications")
      .select("ok")
      .eq("order_id", order!.id)
      .eq("status", order!.status)
      .eq("channel", channel)
      .maybeSingle();
    if (previous?.ok) {
      results[channel] = { sent: false, reason: "ALREADY_SENT" };
      return;
    }
    const outcome = await send();
    await admin.from("ie_order_notifications").upsert(
      {
        order_id: order!.id,
        status: order!.status,
        channel,
        sent_by: sentBy,
        ok: outcome.ok,
        provider_id: outcome.ok ? outcome.id ?? null : null,
        error: outcome.ok ? null : (outcome.error ?? "").slice(0, 200),
      },
      { onConflict: "order_id,status,channel" },
    );
    if (!outcome.ok) console.error(`[envoi ${channel}] ${outcome.error}`);
    results[channel] = outcome.ok ? { sent: true, to } : { sent: false, reason: "SEND_FAILED" };
  }

  if (config.sms) {
    const sms = config.sms;
    await once("sms", () => sendSms(sms, order.customer_phone, message, fetch, log), maskPhone(order.customer_phone));
  }
  if (config.email && order.customer_email) {
    const email = config.email;
    await once(
      "email",
      () => sendEmail(email, order.customer_email, { subject: orderSubject(order, shopName), text: message }, fetch, log),
      maskEmail(order.customer_email),
    );
  }
  return json({ reference: order.reference, status: order.status, results });
});
