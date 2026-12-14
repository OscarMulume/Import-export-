import { describe, expect, it } from "vitest";
import { courierMessage, customerMessage, siteBase, smsLink, trackingLink, whatsappMessageLink } from "./notify";
import type { Order } from "./order";

const order = {
  reference: "IE-ABC123",
  status: "shipped",
  paymentMethod: "cash",
  customer: { name: "Marie Kabila", phone: "0820000002", commune: "Limete", address: "Av. 5" },
} as unknown as Order;

describe("messages au client sur sa commande", () => {
  it("construit l'adresse de suivi sous le sous-dossier de la boutique", () => {
    expect(siteBase("https://exemple.github.io/", "/Import-export-")).toBe("https://exemple.github.io/Import-export-");
    expect(trackingLink("https://x.test/b", "IE-ABC123")).toBe("https://x.test/b/suivi/?ref=IE-ABC123");
  });

  it("annonce le départ du colis avec le lien de suivi, au prénom du client", () => {
    const text = customerMessage(order, "Import-Export", "https://x.test/b");
    expect(text).toContain("Bonjour Marie");
    expect(text).toContain("en route");
    expect(text).toContain("https://x.test/b/suivi/?ref=IE-ABC123");
  });

  it("distingue paiement à la livraison et mobile money à la réception", () => {
    const cash = customerMessage({ ...order, status: "pending_payment" }, "Boutique", "");
    const momo = customerMessage({ ...order, status: "pending_payment", paymentMethod: "mpesa" }, "Boutique", "");
    expect(cash).toContain("à la livraison");
    expect(momo).toContain("dès réception de votre paiement");
  });

  it("vise seulement le numéro du client, au format international RDC", () => {
    expect(whatsappMessageLink("0820000002", "Salut")).toBe("https://wa.me/243820000002?text=Salut");
    expect(smsLink("+243 820 000 002", "Salut")).toBe("sms:+243820000002?body=Salut");
    expect(smsLink("12", "Salut")).toBeNull();
  });

  it("donne au livreur son lien", () => {
    expect(courierMessage("IE-1", "https://x.test/livreur/#abc")).toContain("https://x.test/livreur/#abc");
  });
});
