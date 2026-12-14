import { describe, expect, it } from "vitest";
import {
  amountMatches,
  buildFlexpayPayment,
  buildPawapayDeposit,
  formatGatewayAmount,
  gatewaySupports,
  parseFlexpayCheck,
  parseFlexpayInitiation,
  parsePawapayCheck,
  parsePawapayInitiation,
  toCongoMsisdn,
} from "../../../supabase/functions/_shared/mobile-money";

describe("numéros RDC", () => {
  it("met les formats courants au format 243XXXXXXXXX", () => {
    expect(toCongoMsisdn("0812345678")).toBe("243812345678");
    expect(toCongoMsisdn("+243 99 123 4567")).toBe("243991234567");
    expect(toCongoMsisdn("851234567")).toBe("243851234567");
  });

  it("refuse les numéros qui ne sont pas congolais ou incomplets", () => {
    expect(toCongoMsisdn("+225 07 00 00 00 00")).toBeNull();
    expect(toCongoMsisdn("08123")).toBeNull();
    expect(toCongoMsisdn("0212345678")).toBeNull();
  });
});

describe("opérateurs couverts", () => {
  it("pawaPay couvre M-Pesa, Airtel et Orange, pas Afrimoney", () => {
    expect(gatewaySupports("pawapay", "mpesa")).toBe(true);
    expect(gatewaySupports("pawapay", "orange")).toBe(true);
    expect(gatewaySupports("pawapay", "afrimoney")).toBe(false);
    expect(gatewaySupports("flexpay", "afrimoney")).toBe(true);
  });
});

describe("montants", () => {
  it("envoie les francs sans décimales et les dollars avec deux décimales", () => {
    expect(formatGatewayAmount(105600, "CDF")).toBe("105600");
    expect(formatGatewayAmount(38, "USD")).toBe("38.00");
    expect(formatGatewayAmount(12.5, "USD")).toBe("12.50");
    expect(() => formatGatewayAmount(0, "USD")).toThrow("INVALID_AMOUNT");
    expect(() => formatGatewayAmount(10.5, "CDF")).toThrow("INVALID_AMOUNT");
  });

  it("compare le montant confirmé au centime près et la devise", () => {
    expect(amountMatches("38.00", "USD", "38", "USD")).toBe(true);
    expect(amountMatches("38.00", "USD", "37.99", "USD")).toBe(false);
    expect(amountMatches("105600", "CDF", "105600", "USD")).toBe(false);
    expect(amountMatches("38.00", "USD", undefined, "USD")).toBe(false);
  });
});

describe("pawaPay", () => {
  it("construit la demande de dépôt documentée", () => {
    const body = buildPawapayDeposit({
      paymentId: "afb57b93-7849-49aa-babb-4c3ccbfe3d79",
      amount: "38.00",
      currency: "USD",
      msisdn: "243812345678",
      operator: "mpesa",
    });
    expect(body).toEqual({
      depositId: "afb57b93-7849-49aa-babb-4c3ccbfe3d79",
      amount: "38.00",
      currency: "USD",
      payer: { type: "MMO", accountDetails: { phoneNumber: "243812345678", provider: "VODACOM_MPESA_COD" } },
    });
    expect(() => buildPawapayDeposit({ ...{ paymentId: "x", amount: "1", currency: "USD", msisdn: "243812345678" }, operator: "afrimoney" })).toThrow(
      "OPERATOR_UNSUPPORTED",
    );
  });

  it("lit la réponse de lancement", () => {
    expect(parsePawapayInitiation({ status: "ACCEPTED" }).status).toBe("accepted");
    expect(parsePawapayInitiation({ status: "DUPLICATE_IGNORED" }).status).toBe("accepted");
    expect(
      parsePawapayInitiation({ status: "REJECTED", failureReason: { failureCode: "INVALID_AMOUNT" } }),
    ).toEqual({ status: "rejected", failure: "INVALID_AMOUNT" });
    // Erreur inconnue : on ne conclut rien, on vérifiera le statut.
    expect(parsePawapayInitiation({ failureReason: { failureCode: "UNKNOWN_ERROR" } }).status).toBe("processing");
  });

  it("lit la vérification de statut", () => {
    expect(parsePawapayCheck({ status: "NOT_FOUND" })).toBeNull();
    expect(
      parsePawapayCheck({
        status: "FOUND",
        data: { status: "COMPLETED", amount: "38.00", currency: "USD", providerTransactionId: "MP123" },
      }),
    ).toEqual({ status: "completed", amount: "38.00", currency: "USD", providerTransactionId: "MP123", failure: undefined });
    expect(
      parsePawapayCheck({ status: "FOUND", data: { status: "FAILED", failureReason: { failureCode: "INSUFFICIENT_BALANCE" } } })
        ?.failure,
    ).toBe("INSUFFICIENT_BALANCE");
    expect(parsePawapayCheck({ status: "FOUND", data: { status: "IN_RECONCILIATION" } })?.status).toBe(
      "in_reconciliation",
    );
  });
});

describe("FlexPay", () => {
  it("construit la demande et lit le numéro de commande FlexPay", () => {
    const body = buildFlexpayPayment({
      merchant: "MARCHAND",
      reference: "IE-1",
      amount: "38.00",
      currency: "USD",
      msisdn: "243812345678",
      callbackUrl: "https://exemple.invalid/rappel",
    });
    expect(body.phone).toBe("243812345678");
    expect(parseFlexpayInitiation({ code: "0", orderNumber: "FP-9" })).toEqual({
      status: "accepted",
      providerReference: "FP-9",
    });
    expect(parseFlexpayInitiation({ code: "1", message: "Solde" }).status).toBe("rejected");
  });

  it("ne déclare un paiement terminé que sur code 0 et statut 0", () => {
    expect(parseFlexpayCheck({ code: "0", transaction: { status: "0", amount: 38, currency: "USD" } })).toMatchObject({
      status: "completed",
      amount: "38",
      currency: "USD",
    });
    expect(parseFlexpayCheck({ code: "0", transaction: { status: "1" } }).status).toBe("processing");
    expect(parseFlexpayCheck({ code: "1" }).status).toBe("processing");
  });
});
