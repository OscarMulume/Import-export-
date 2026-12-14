import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkOnlinePayment,
  isFinalPaymentStatus,
  onlineOperators,
  paymentStatusText,
  startOnlinePayment,
} from "./mobile-money-client";

afterEach(() => {
  vi.unstubAllEnvs();
});

function withSupabase() {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://exemple.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "cle-publique-de-test");
}

function fakeFetch(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

describe("paiement mobile money en ligne (navigateur)", () => {
  it("n'offre aucun opérateur tant que le paiement en ligne est coupé ou la base absente", () => {
    expect(onlineOperators({ onlinePayment: true, paymentGateway: "pawapay" })).toEqual([]);
    withSupabase();
    expect(onlineOperators({ onlinePayment: false, paymentGateway: "pawapay" })).toEqual([]);
    expect(onlineOperators({ onlinePayment: true, paymentGateway: "none" })).toEqual([]);
    expect(onlineOperators({ onlinePayment: true, paymentGateway: "pawapay" })).toEqual(["mpesa", "airtel", "orange"]);
    expect(onlineOperators({ onlinePayment: true, paymentGateway: "flexpay" })).toContain("afrimoney");
  });

  it("appelle la fonction serveur sans jamais envoyer de montant", async () => {
    withSupabase();
    const fetcher = fakeFetch({
      paymentId: "p-1",
      reference: "IE-1",
      status: "accepted",
      orderStatus: "pending_payment",
      amount: "38.00",
      currency: "USD",
    });
    const result = await startOnlinePayment(
      { reference: "IE-1", phone: "0810000001", payerPhone: "0812345678", operator: "mpesa", currency: "USD" },
      fetcher,
    );
    expect(result.ok).toBe(true);
    const [url, init] = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://exemple.supabase.co/functions/v1/mobile-money");
    const sent = JSON.parse(String(init.body));
    expect(sent.action).toBe("start");
    expect(sent).not.toHaveProperty("amount");
  });

  it("traduit les refus en messages clairs", async () => {
    withSupabase();
    const result = await checkOnlinePayment("p-1", "IE-1", fakeFetch({ error: "PAYMENT_IN_PROGRESS" }, 422));
    expect(result).toMatchObject({ ok: false, error: "PAYMENT_IN_PROGRESS" });
    const offline = await checkOnlinePayment("p-1", "IE-1", (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch);
    expect(offline).toMatchObject({ ok: false, error: "NETWORK" });
  });

  it("n'annonce un paiement réussi que sur confirmation de l'opérateur", () => {
    expect(paymentStatusText("accepted")).not.toMatch(/confirmé par/);
    expect(paymentStatusText("processing")).toMatch(/code PIN/);
    expect(paymentStatusText("completed")).toMatch(/confirmé par l’opérateur/);
    expect(isFinalPaymentStatus("processing")).toBe(false);
    expect(isFinalPaymentStatus("review")).toBe(true);
  });
});
