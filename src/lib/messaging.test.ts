import { describe, expect, it, vi } from "vitest";
import {
  buildEmailRequest,
  buildSmsRequest,
  codeEmail,
  codeSms,
  maskEmail,
  parseProviderResponse,
  readMessagingConfig,
  sendEmail,
  sendSms,
  toE164Congo,
} from "../../supabase/functions/_shared/messaging";
import { codeMessage } from "./customer-account";

const ok = (status: number, body: unknown) => vi.fn(async () => ({ status, json: async () => body }));

describe("interrupteur et secrets", () => {
  it("sans aucun secret, rien n'est branché", () => {
    expect(readMessagingConfig({})).toEqual({ sms: null, email: null, problems: [] });
  });

  it("un fournisseur incomplet reste éteint et le secret manquant est nommé, jamais sa valeur", () => {
    const config = readMessagingConfig({ SMS_PROVIDER: "plivo", PLIVO_AUTH_ID: "MAXXX", EMAIL_PROVIDER: "brevo", BREVO_API_KEY: "cle-secrete" });
    expect(config.sms).toBeNull();
    expect(config.email).toBeNull();
    expect(config.problems.join(" ")).toMatch(/PLIVO_AUTH_TOKEN, SMS_FROM/);
    expect(config.problems.join(" ")).toMatch(/EMAIL_FROM/);
    expect(config.problems.join(" ")).not.toMatch(/cle-secrete|MAXXX/);
  });

  it("lit Twilio et Resend complets, et signale un fournisseur inconnu", () => {
    const config = readMessagingConfig({
      SMS_PROVIDER: "Twilio",
      TWILIO_ACCOUNT_SID: "AC1",
      TWILIO_AUTH_TOKEN: "t",
      SMS_FROM: "ImportExp",
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "re_1",
      EMAIL_FROM: "codes@exemple.cd",
    });
    expect(config.sms?.provider).toBe("twilio");
    expect(config.email).toMatchObject({ provider: "resend", fromName: "Import-Export" });
    expect(readMessagingConfig({ SMS_PROVIDER: "mtn" }).problems).toEqual(["SMS_PROVIDER inconnu : mtn"]);
  });
});

describe("numéros et adresses", () => {
  it("met les numéros RDC au format +243 et refuse les autres", () => {
    expect(toE164Congo("0812345678")).toBe("+243812345678");
    expect(toE164Congo("+243 99 123 4567")).toBe("+243991234567");
    expect(toE164Congo("+225 07 00 00 00 00")).toBeNull();
    expect(toE164Congo("0212345678")).toBeNull();
  });

  it("masque l'adresse e-mail", () => {
    expect(maskEmail("client.test@exemple.cd")).toBe("cl…@exemple.cd");
  });
});

describe("textes", () => {
  it("le SMS est le même que celui affiché sur le site", () => {
    expect(codeSms("123456")).toBe(codeMessage("123456"));
  });

  it("l'e-mail donne le code sans aucun lien", () => {
    const login = codeEmail("123456", "login");
    expect(login.subject).toContain("123456");
    expect(login.text).toContain("123456");
    expect(login.text).not.toMatch(/https?:|www\./);
    expect(codeEmail("654321", "email_link").text).toContain("confirmer votre adresse");
  });
});

describe("requêtes vers les fournisseurs", () => {
  it("Plivo : numéro sans « + », authentification Basic", () => {
    const request = buildSmsRequest({ provider: "plivo", authId: "MA1", authToken: "tok", from: "ImportExp" }, "+243812345678", "Bonjour");
    expect(request.url).toBe("https://api.plivo.com/v1/Account/MA1/Message/");
    expect(JSON.parse(request.init.body)).toEqual({ src: "ImportExp", dst: "243812345678", text: "Bonjour" });
    expect(request.init.headers.Authorization).toBe(`Basic ${btoa("MA1:tok")}`);
  });

  it("Twilio : formulaire To, From, Body", () => {
    const request = buildSmsRequest({ provider: "twilio", accountSid: "AC1", authToken: "tok", from: "ImportExp" }, "+243812345678", "Bonjour");
    expect(request.url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json");
    expect(new URLSearchParams(request.init.body).get("To")).toBe("+243812345678");
  });

  it("Brevo et Resend : texte simple, expéditeur nommé", () => {
    const content = codeEmail("123456", "login");
    const brevo = buildEmailRequest({ provider: "brevo", apiKey: "k", from: "codes@exemple.cd", fromName: "Import-Export" }, "a@b.cd", content);
    expect(brevo.init.headers["api-key"]).toBe("k");
    expect(JSON.parse(brevo.init.body)).toMatchObject({ sender: { email: "codes@exemple.cd" }, to: [{ email: "a@b.cd" }] });
    const resend = buildEmailRequest({ provider: "resend", apiKey: "re_1", from: "codes@exemple.cd", fromName: "Import-Export" }, "a@b.cd", content);
    expect(JSON.parse(resend.init.body).from).toBe("Import-Export <codes@exemple.cd>");
  });

  it("lit l'identifiant du message ou l'erreur du fournisseur", () => {
    expect(parseProviderResponse("plivo", 202, { message_uuid: ["u1"] })).toEqual({ ok: true, id: "u1" });
    expect(parseProviderResponse("twilio", 201, { sid: "SM1" })).toEqual({ ok: true, id: "SM1" });
    expect(parseProviderResponse("brevo", 201, { messageId: "<m@b>" })).toEqual({ ok: true, id: "<m@b>" });
    expect(parseProviderResponse("resend", 403, { message: "domaine non vérifié" })).toEqual({
      ok: false,
      error: "resend 403 : domaine non vérifié",
    });
  });
});

describe("envoi", () => {
  it("en mode simulé, rien ne part sur le réseau et le journal ne montre que la fin du numéro", async () => {
    const fetchFn = ok(200, {});
    const log = vi.fn();
    expect(await sendSms({ provider: "simule" }, "0812345678", "code 123456", fetchFn, log)).toEqual({ ok: true, id: "simule" });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(log.mock.calls[0][0]).toContain("…678");
    expect(log.mock.calls[0][0]).not.toContain("812345678");
  });

  it("refuse un numéro hors RDC sans appeler le fournisseur", async () => {
    const fetchFn = ok(200, {});
    const result = await sendSms({ provider: "plivo", authId: "a", authToken: "b", from: "c" }, "+33 6 12 34 56 78", "x", fetchFn, vi.fn());
    expect(result).toEqual({ ok: false, error: "INVALID_PHONE" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("transmet la réponse du fournisseur et survit à une panne réseau", async () => {
    const config = { provider: "brevo" as const, apiKey: "k", from: "codes@exemple.cd", fromName: "Import-Export" };
    expect(await sendEmail(config, "a@b.cd", codeEmail("1", "login"), ok(201, { messageId: "m1" }), vi.fn())).toEqual({ ok: true, id: "m1" });
    const down = vi.fn(async () => {
      throw new Error("hors ligne");
    });
    expect(await sendEmail(config, "a@b.cd", codeEmail("1", "login"), down, vi.fn())).toEqual({ ok: false, error: "brevo : réseau injoignable" });
    expect(await sendEmail(config, "pas-un-email", codeEmail("1", "login"), down, vi.fn())).toEqual({ ok: false, error: "INVALID_EMAIL" });
  });
});
