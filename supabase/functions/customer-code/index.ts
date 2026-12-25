// Fonction Edge Supabase : envoie les codes des comptes clients (connexion sans mot de passe).
//
// INTERRUPTEUR ÉTEINT PAR DÉFAUT : sans SMS_PROVIDER ni EMAIL_PROVIDER, la fonction répond
// « LOGIN_UNAVAILABLE » et rien n'est envoyé. La connexion par code reste fermée sur le site.
// Les fournisseurs et leurs secrets sont décrits dans ../_shared/messaging.ts et dans README.md.
//
// Trois demandes (POST, JSON) :
//   { "action": "channels" }                                   : canaux ouverts { sms, email }
//   { "phone": "…", "channel": "sms" | "email" }               : code de connexion
//   { "action": "link-email", "token": "…", "email": "…" }     : code pour confirmer un e-mail
// Les codes sont créés par les fonctions SQL ie_customer_* (rôle service seulement) : le navigateur
// ne les voit jamais. Un code par e-mail ne part que vers l'adresse déjà confirmée sur ce numéro.

import { createClient } from "npm:@supabase/supabase-js@2";
import { codeEmail, codeSms, maskEmail, maskPhone, readMessagingConfig, sendEmail, sendSms, toE164Congo } from "../_shared/messaging.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

const KNOWN_ERRORS = ["TOO_MANY_CODES", "INVALID_PHONE", "INVALID_EMAIL", "NO_EMAIL", "SESSION_EXPIRED"];

function sqlError(message: string): Response {
  const code = KNOWN_ERRORS.find((name) => message.includes(name)) ?? "UNKNOWN";
  return json({ error: code }, code === "UNKNOWN" ? 500 : code === "SESSION_EXPIRED" ? 401 : 400);
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const config = readMessagingConfig(Deno.env.toObject());
  for (const problem of config.problems) console.warn(`[config] ${problem}`);

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "INVALID_REQUEST" }, 400);
  }

  if (body.action === "channels") return json({ sms: config.sms !== null, email: config.email !== null });
  if (!config.sms && !config.email) return json({ error: "LOGIN_UNAVAILABLE" }, 503);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !serviceKey) return json({ error: "LOGIN_UNAVAILABLE" }, 503);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const log = (line: string) => console.log(line);

  // Confirmation d'une adresse e-mail par un client déjà connecté.
  if (body.action === "link-email") {
    if (!config.email) return json({ error: "CHANNEL_UNAVAILABLE" }, 503);
    const email = text(body.email, 254).toLowerCase();
    const { data, error } = await admin.rpc("ie_customer_issue_link_code", { p_token: text(body.token, 128), p_email: email });
    if (error) return sqlError(error.message);
    const sent = await sendEmail(config.email, email, codeEmail(String(data), "email_link"), fetch, log);
    if (!sent.ok) {
      console.error(`[envoi] ${sent.error}`);
      return json({ error: "SEND_FAILED" }, 502);
    }
    return json({ sent: true, channel: "email", to: maskEmail(email) });
  }

  // Code de connexion.
  const phone = text(body.phone, 32);
  const channel = body.channel === "email" ? "email" : "sms";

  if (channel === "email") {
    if (!config.email) return json({ error: "CHANNEL_UNAVAILABLE" }, 503);
    const { data, error } = await admin.rpc("ie_customer_issue_email_code", { p_phone: phone });
    if (error) return sqlError(error.message);
    const issued = data as { code: string; email: string };
    const sent = await sendEmail(config.email, issued.email, codeEmail(issued.code, "login"), fetch, log);
    if (!sent.ok) {
      console.error(`[envoi] ${sent.error}`);
      return json({ error: "SEND_FAILED" }, 502);
    }
    return json({ sent: true, channel: "email", to: maskEmail(issued.email) });
  }

  if (!config.sms) return json({ error: "CHANNEL_UNAVAILABLE" }, 503);
  if (!toE164Congo(phone)) return json({ error: "INVALID_PHONE" }, 400);
  const { data, error } = await admin.rpc("ie_customer_issue_code", { p_phone: phone });
  if (error) return sqlError(error.message);
  const sent = await sendSms(config.sms, phone, codeSms(String(data)), fetch, log);
  if (!sent.ok) {
    console.error(`[envoi] ${sent.error}`);
    const invalid = sent.error === "INVALID_PHONE";
    return json({ error: invalid ? "INVALID_PHONE" : "SEND_FAILED" }, invalid ? 400 : 502);
  }
  return json({ sent: true, channel: "sms", to: maskPhone(phone) });
});
