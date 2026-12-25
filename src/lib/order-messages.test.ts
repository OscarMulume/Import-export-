import { describe, expect, it } from "vitest";
import { orderMessage, orderSubject } from "../../supabase/functions/_shared/order-messages";
import { describeResult } from "@/components/admin/order-delivery";
import { customerMessage } from "./notify";
import { ORDER_STATUSES, type Order } from "./order";

const order: Order = {
  reference: "IE-20261225-AB12",
  createdAt: "2026-12-25T10:00:00Z",
  customer: { name: "Marie Kabila", phone: "0810000001", commune: "Gombe", address: "Avenue 1" },
  zone: { id: "z1", name: "Centre" },
  items: [],
  subtotal: { usd: 10, cdf: 28000 },
  delivery: { usd: 2, cdf: 5600 },
  totals: { usd: 12, cdf: 33600 },
  paymentMethod: "cash",
  status: "pending_payment",
  demo: false,
};

describe("messages de suivi envoyés automatiquement", () => {
  it("donnent exactement le même texte que les boutons WhatsApp et SMS, à chaque étape", () => {
    for (const status of ORDER_STATUSES) {
      for (const paymentMethod of ["cash", "mpesa"] as const) {
        const current = { ...order, status, paymentMethod };
        expect(
          orderMessage({ reference: current.reference, status, paymentMethod, customerName: current.customer.name }, "Import-Export", "https://x.test/b"),
        ).toBe(customerMessage(current, "Import-Export", "https://x.test/b"));
      }
    }
  });

  it("met l'étape et la référence dans l'objet de l'e-mail", () => {
    expect(orderSubject({ reference: order.reference, status: "shipped" }, "Import-Export")).toBe(
      "Import-Export : Votre colis est en route (IE-20261225-AB12)",
    );
  });

  it("résume l'envoi pour l'équipe", () => {
    expect(describeResult({ sms: { sent: true, to: "…001" } })).toBe("SMS envoyé (…001).");
    expect(describeResult({ sms: { sent: false, reason: "ALREADY_SENT" }, email: { sent: false, reason: "SEND_FAILED" } })).toBe(
      "SMS déjà envoyé pour cette étape. E-mail non parti, réessayez.",
    );
    expect(describeResult({})).toMatch(/Rien n’a été envoyé/);
  });
});
