// =============================================================================
// Envoi de SMS et d'e-mails : logique pure, sans secret dans le code.
// -----------------------------------------------------------------------------
// Partagée par la fonction Edge `customer-code` (Deno) et testée côté application
// (Vitest, src/lib/messaging.test.ts). Les clés sont lues dans les secrets Supabase.
//
// INTERRUPTEUR ÉTEINT PAR DÉFAUT : sans SMS_PROVIDER ni EMAIL_PROVIDER, rien n'est
// envoyé et la connexion par code reste fermée sur le site.
//
//   SMS_PROVIDER   = simule | plivo | twilio
//   EMAIL_PROVIDER = simule | brevo | resend
//
// « simule » écrit le message dans les journaux de la fonction (visibles seulement
// par le propriétaire du projet Supabase) sans rien envoyer : pour un essai d'Oscar.
//
// Tarifs relevés le 25/12/2026 (à revérifier avant d'ouvrir un compte) :
//   * Plivo  : SMS vers la RDC dès 0,0842 $ (Vodacom) et jusqu'à 0,4411 $ selon le réseau
//              https://www.plivo.com/sms/pricing/cd/
//   * Twilio : 0,2994 $ par SMS vers la RDC, nom d'expéditeur alphanumérique gratuit
//              https://www.twilio.com/en-us/sms/pricing/cd
//   * Brevo  : e-mail transactionnel gratuit jusqu'à 300 par jour, sans carte bancaire
//              https://www.brevo.com/features/email-api/
//   * Resend : gratuit jusqu'à 3 000 e-mails par mois (100 par jour)
//              https://resend.com/pricing
// =============================================================================

export type SmsProvider = "simule" | "plivo" | "twilio";
export type EmailProvider = "simule" | "brevo" | "resend";

export type SmsConfig =
  | { provider: "simule" }
  | { provider: "plivo"; authId: string; authToken: string; from: string }
  | { provider: "twilio"; accountSid: string; authToken: string; from: string };

export type EmailConfig =
  | { provider: "simule"; from: string; fromName: string }
  | { provider: "brevo"; apiKey: string; from: string; fromName: string }
  | { provider: "resend"; apiKey: string; from: string; fromName: string };

export type MessagingConfig = {
  sms: SmsConfig | null;
  email: EmailConfig | null;
  /** Ce qui manque, en clair, pour les journaux (jamais la valeur d'une clé). */
  problems: string[];
};

export type Env = Record<string, string | undefined>;

export type HttpRequest = { url: string; init: { method: "POST"; headers: Record<string, string>; body: string } };

export type SendResult = { ok: true; id: string } | { ok: false; error: string };

const DEFAULT_FROM_NAME = "Import-Export";

function read(env: Env, name: string): string {
  return (env[name] ?? "").trim();
}

/** Lit les secrets. Un fournisseur incomplet est ignoré (et signalé), jamais à moitié branché. */
export function readMessagingConfig(env: Env): MessagingConfig {
  const problems: string[] = [];
  const missing = (provider: string, names: string[]) => {
    const absent = names.filter((name) => !read(env, name));
    if (absent.length) problems.push(`${provider} : secret manquant ${absent.join(", ")}`);
    return absent.length > 0;
  };

  let sms: SmsConfig | null = null;
  const smsProvider = read(env, "SMS_PROVIDER").toLowerCase();
  if (smsProvider === "simule") sms = { provider: "simule" };
  else if (smsProvider === "plivo") {
    if (!missing("plivo", ["PLIVO_AUTH_ID", "PLIVO_AUTH_TOKEN", "SMS_FROM"])) {
      sms = { provider: "plivo", authId: read(env, "PLIVO_AUTH_ID"), authToken: read(env, "PLIVO_AUTH_TOKEN"), from: read(env, "SMS_FROM") };
    }
  } else if (smsProvider === "twilio") {
    if (!missing("twilio", ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SMS_FROM"])) {
      sms = {
        provider: "twilio",
        accountSid: read(env, "TWILIO_ACCOUNT_SID"),
        authToken: read(env, "TWILIO_AUTH_TOKEN"),
        from: read(env, "SMS_FROM"),
      };
    }
  } else if (smsProvider) problems.push(`SMS_PROVIDER inconnu : ${smsProvider}`);

  let email: EmailConfig | null = null;
  const emailProvider = read(env, "EMAIL_PROVIDER").toLowerCase();
  const fromName = read(env, "EMAIL_FROM_NAME") || DEFAULT_FROM_NAME;
  if (emailProvider === "simule") email = { provider: "simule", from: read(env, "EMAIL_FROM") || "essai@exemple.invalid", fromName };
  else if (emailProvider === "brevo") {
    if (!missing("brevo", ["BREVO_API_KEY", "EMAIL_FROM"])) {
      email = { provider: "brevo", apiKey: read(env, "BREVO_API_KEY"), from: read(env, "EMAIL_FROM"), fromName };
    }
  } else if (emailProvider === "resend") {
    if (!missing("resend", ["RESEND_API_KEY", "EMAIL_FROM"])) {
      email = { provider: "resend", apiKey: read(env, "RESEND_API_KEY"), from: read(env, "EMAIL_FROM"), fromName };
    }
  } else if (emailProvider) problems.push(`EMAIL_PROVIDER inconnu : ${emailProvider}`);

  return { sms, email, problems };
}

/** Numéro RDC au format international « +243XXXXXXXXX », ou null. */
/** Même règle que toCongoMsisdn (mobile-money.ts), recopiée pour garder ce module sans import. */
export function toE164Congo(phone: string): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  let national: string | null = null;
  if (digits.length === 12 && digits.startsWith("243")) national = digits.slice(3);
  else if (digits.length === 10 && digits.startsWith("0")) national = digits.slice(1);
  else if (digits.length === 9) national = digits;
  if (!national || !/^[89]\d{8}$/.test(national)) return null;
  return `+243${national}`;
}

export function isEmail(value: string): boolean {
  return /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(value.trim()) && value.trim().length <= 254;
}

/** « cl…@exemple.cd » : assez pour que le client reconnaisse son adresse, pas plus. */
export function maskEmail(email: string): string {
  const [user, domain] = email.trim().split("@");
  if (!user || !domain) return "…";
  return `${user.slice(0, 2)}…@${domain}`;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length < 3 ? "…" : `…${digits.slice(-3)}`;
}

/** Même texte que src/lib/customer-account.ts (codeMessage). */
export function codeSms(code: string): string {
  return `Import-Export : votre code de connexion est ${code}. Il expire dans 10 minutes. Ne le donnez à personne.`;
}

export type EmailContent = { subject: string; text: string };

/** E-mail du code. Texte simple, sans lien, pour ne ressembler à aucun hameçonnage. */
export function codeEmail(code: string, purpose: "login" | "email_link"): EmailContent {
  if (purpose === "email_link") {
    return {
      subject: `Confirmez votre adresse e-mail : ${code}`,
      text: [
        "Bonjour,",
        "",
        `Voici le code pour confirmer votre adresse e-mail sur la boutique Import-Export : ${code}`,
        "",
        "Tapez ce code sur le site. Il expire dans 10 minutes.",
        "Si vous n'avez rien demandé, ignorez ce message : votre adresse ne sera pas enregistrée.",
        "",
        "Import-Export",
      ].join("\n"),
    };
  }
  return {
    subject: `Votre code de connexion : ${code}`,
    text: [
      "Bonjour,",
      "",
      `Voici votre code de connexion à la boutique Import-Export : ${code}`,
      "",
      "Tapez ce code sur le site. Il expire dans 10 minutes. Ne le donnez à personne, même à quelqu'un qui dit travailler pour la boutique.",
      "Si vous n'avez pas demandé ce code, ignorez ce message : personne ne peut entrer dans votre compte sans lui.",
      "",
      "Import-Export",
    ].join("\n"),
  };
}

function basicAuth(user: string, password: string): string {
  return `Basic ${btoa(`${user}:${password}`)}`;
}

/** Requête HTTP vers le fournisseur SMS. `to` est au format +243… */
export function buildSmsRequest(config: Exclude<SmsConfig, { provider: "simule" }>, to: string, text: string): HttpRequest {
  if (config.provider === "plivo") {
    return {
      url: `https://api.plivo.com/v1/Account/${encodeURIComponent(config.authId)}/Message/`,
      init: {
        method: "POST",
        headers: { Authorization: basicAuth(config.authId, config.authToken), "Content-Type": "application/json" },
        body: JSON.stringify({ src: config.from, dst: to.replace(/^\+/, ""), text }),
      },
    };
  }
  const form = new URLSearchParams({ To: to, From: config.from, Body: text });
  return {
    url: `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.accountSid)}/Messages.json`,
    init: {
      method: "POST",
      headers: { Authorization: basicAuth(config.accountSid, config.authToken), "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    },
  };
}

/** Requête HTTP vers le fournisseur d'e-mail. */
export function buildEmailRequest(
  config: Exclude<EmailConfig, { provider: "simule" }>,
  to: string,
  content: EmailContent,
): HttpRequest {
  if (config.provider === "brevo") {
    return {
      url: "https://api.brevo.com/v3/smtp/email",
      init: {
        method: "POST",
        headers: { "api-key": config.apiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          sender: { name: config.fromName, email: config.from },
          to: [{ email: to }],
          subject: content.subject,
          textContent: content.text,
        }),
      },
    };
  }
  return {
    url: "https://api.resend.com/emails",
    init: {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `${config.fromName} <${config.from}>`, to: [to], subject: content.subject, text: content.text }),
    },
  };
}

/** Lit la réponse du fournisseur : identifiant du message, ou l'erreur (sans recopier de clé). */
export function parseProviderResponse(provider: SmsProvider | EmailProvider, status: number, body: unknown): SendResult {
  const data = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (status >= 200 && status < 300) {
    const id =
      provider === "plivo"
        ? Array.isArray(data.message_uuid) ? String(data.message_uuid[0] ?? "") : ""
        : provider === "twilio"
          ? String(data.sid ?? "")
          : provider === "brevo"
            ? String(data.messageId ?? "")
            : String(data.id ?? "");
    return { ok: true, id };
  }
  const message = String(data.message ?? data.error ?? data.code ?? `HTTP ${status}`).slice(0, 200);
  return { ok: false, error: `${provider} ${status} : ${message}` };
}

type Fetch = (url: string, init: HttpRequest["init"]) => Promise<{ status: number; json(): Promise<unknown> }>;
type Log = (line: string) => void;

export async function sendSms(config: SmsConfig, phone: string, text: string, fetchFn: Fetch, log: Log): Promise<SendResult> {
  const to = toE164Congo(phone);
  if (!to) return { ok: false, error: "INVALID_PHONE" };
  if (config.provider === "simule") {
    log(`[simule] SMS non envoyé vers ${maskPhone(to)} : ${text}`);
    return { ok: true, id: "simule" };
  }
  const request = buildSmsRequest(config, to, text);
  try {
    const response = await fetchFn(request.url, request.init);
    return parseProviderResponse(config.provider, response.status, await response.json().catch(() => ({})));
  } catch {
    return { ok: false, error: `${config.provider} : réseau injoignable` };
  }
}

export async function sendEmail(config: EmailConfig, to: string, content: EmailContent, fetchFn: Fetch, log: Log): Promise<SendResult> {
  if (!isEmail(to)) return { ok: false, error: "INVALID_EMAIL" };
  if (config.provider === "simule") {
    log(`[simule] e-mail non envoyé vers ${maskEmail(to)} : ${content.subject}`);
    return { ok: true, id: "simule" };
  }
  const request = buildEmailRequest(config, to, content);
  try {
    const response = await fetchFn(request.url, request.init);
    return parseProviderResponse(config.provider, response.status, await response.json().catch(() => ({})));
  } catch {
    return { ok: false, error: `${config.provider} : réseau injoignable` };
  }
}
