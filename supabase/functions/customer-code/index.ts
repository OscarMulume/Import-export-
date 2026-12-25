// Fonction Edge Supabase — envoie le code de connexion d'un client (comptes sans mot de passe).
//
// INTERRUPTEUR ÉTEINT PAR DÉFAUT : sans la variable CUSTOMER_CODE_PROVIDER, la fonction répond
// « LOGIN_UNAVAILABLE » et rien n'est envoyé. La connexion par code reste fermée sur le site.
//
// Fournisseurs :
//   - (absent)   : fermé, aucun code créé.
//   - "simule"   : crée le code et l'écrit dans les journaux de la fonction (visibles seulement par le
//                  propriétaire du projet Supabase), sans rien envoyer. Pour un essai par Oscar seul :
//                  NE JAMAIS laisser ce mode avec de vrais clients.
//   - SMS / WhatsApp réels : TODO, fournisseur à choisir par Oscar (aucun compte créé, aucune clé ici).
//
// Déploiement (après accord d'Oscar) :
//   supabase functions deploy customer-code
//   supabase secrets set CUSTOMER_CODE_PROVIDER=simule
// Le code est créé par public.ie_customer_issue_code (rôle service seulement) : le navigateur ne le voit jamais.

import { createClient } from "npm:@supabase/supabase-js@2";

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

/** Même texte que src/lib/customer-account.ts (codeMessage). */
function codeMessage(code: string): string {
  return `Import-Export : votre code de connexion est ${code}. Il expire dans 10 minutes. Ne le donnez à personne.`;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const provider = (Deno.env.get("CUSTOMER_CODE_PROVIDER") ?? "").trim();
  if (!provider) return json({ error: "LOGIN_UNAVAILABLE" }, 503);
  if (provider !== "simule") {
    // TODO(Oscar) : brancher le fournisseur SMS / WhatsApp choisi.
    return json({ error: "LOGIN_UNAVAILABLE" }, 503);
  }

  let phone = "";
  try {
    const body = (await request.json()) as { phone?: unknown };
    phone = typeof body.phone === "string" ? body.phone.slice(0, 32) : "";
  } catch {
    return json({ error: "INVALID_PHONE" }, 400);
  }

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !serviceKey) return json({ error: "LOGIN_UNAVAILABLE" }, 503);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data, error } = await admin.rpc("ie_customer_issue_code", { p_phone: phone });
  if (error) {
    const code = /TOO_MANY_CODES/.test(error.message) ? "TOO_MANY_CODES" : /INVALID_PHONE/.test(error.message) ? "INVALID_PHONE" : "UNKNOWN";
    return json({ error: code }, code === "UNKNOWN" ? 500 : 400);
  }

  // Mode simulé : rien n'est envoyé. Le message est écrit dans les journaux de la fonction, pour l'essai d'Oscar.
  console.log(`[simule] SMS non envoyé vers …${phone.replace(/\D/g, "").slice(-3)} : ${codeMessage(String(data))}`);
  return json({ sent: true, channel: "simule" });
});
