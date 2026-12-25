import { describe, expect, it } from "vitest";
import { answerBot, botWelcome } from "./bot";
import { demoProducts } from "./catalogue";

describe("botWelcome", () => {
  it("propose des suggestions et précise l'absence d'IA externe", () => {
    expect(botWelcome.suggestions?.length).toBeGreaterThan(0);
    expect(botWelcome.text).toContain("sans IA externe");
  });
});

describe("answerBot", () => {
  it("reconnaît les moyens de paiement RDC et exclut MTN Moov", () => {
    const reply = answerBot("Comment payer ?");
    expect(reply.text).toContain("M-Pesa");
    expect(reply.text).toContain("Airtel Money");
    expect(reply.text).toContain("Orange Money");
    expect(reply.text).toContain("Afrimoney");
    expect(reply.text).not.toMatch(/MTN|Moov/i);
    expect(reply.text).toContain("confirmation de la boutique");
  });

  it("renvoie vers le suivi de commande", () => {
    const reply = answerBot("suivi de commande");
    expect(reply.links?.some((link) => link.href === "/suivi")).toBe(true);
  });

  it("trouve un produit par mot-clé", () => {
    const reply = answerBot("je cherche un t-shirt");
    expect(
      reply.links?.some((link) => link.href === "/produit?slug=t-shirt-coton-unisexe"),
    ).toBe(true);
    expect(reply.text).toContain("démonstration");
  });

  it("parle des frais par commune sans promettre de délai", () => {
    const reply = answerBot("livraison");
    expect(reply.text).toContain("communes de Kinshasa");
    expect(reply.text).not.toMatch(/\d+\s*(jours|heures|h)\b/i);
  });

  it("signale les prix de démonstration", () => {
    const reply = answerBot("combien coûte un sac ?");
    expect(reply.text).toContain("démonstration");
  });

  it("ne donne pas de contact inventé", () => {
    const reply = answerBot("parler à un humain");
    // Renvoie vers la discussion intégrée ; aucun e-mail ni numéro inventé quand la boutique n'en a pas réglé.
    expect(reply.links?.some((link) => link.action === "open-shop-chat")).toBe(true);
    expect(reply.links?.some((link) => link.href.startsWith("mailto:") || link.href.startsWith("tel:"))).toBe(false);
    expect(reply.text).not.toMatch(/\+?\d{9,}|@/);
  });

  it("propose une réponse générique et sûre pour l'inconnu", () => {
    const reply = answerBot("blabla xyz");
    expect(reply.text).toContain("Je n’ai pas de réponse fiable");
    expect(reply.suggestions?.length).toBeGreaterThan(0);
  });
});

describe("bot amélioré", () => {
  const zones = [
    { id: "sud", name: "Centre-Sud", communes: ["Limete", "Kalamu"], fee: { usd: 3, cdf: 8400 }, eta: "24 à 48 h", active: true, demo: true, sort: 20 },
    { id: "est", name: "Est", communes: ["N'djili"], fee: { usd: 5, cdf: 14000 }, eta: "", active: true, demo: false, sort: 40 },
  ];

  it("donne les frais de livraison de la commune nommée, avec la mention démo", () => {
    const reply = answerBot("combien pour livrer à limete ?", undefined, { zones });
    expect(reply.text).toContain("Livraison à Limete (zone Centre-Sud) : 3,00 $");
    expect(reply.text).toContain("à confirmer");
    expect(answerBot("je suis à N'djili", undefined, { zones }).text).toContain("zone Est");
  });

  it("ouvre le suivi d'une référence collée", () => {
    const reply = answerBot("ma commande ie-20261225-ab12 est où ?");
    expect(reply.links?.[0].href).toBe("/suivi?ref=IE-20261225-AB12");
  });

  it("trouve un article avec son prix en dollars et en francs, et son stock", () => {
    const reply = answerBot("vous avez des écouteurs ?");
    expect(reply.text).toContain("Écouteurs sans fil : 18,00 $");
    expect(reply.text).toContain("en stock");
    expect(reply.links?.[0].label).toMatch(/18,00 \$ · 50.000 FC/);
  });

  it("propose les articles en stock sous un budget, du moins cher au plus cher", () => {
    const reply = answerBot("quelque chose à moins de 10 dollars");
    const prices = (reply.links ?? []).map((link) => Number(link.label.split("—")[1].split("$")[0].replace(",", ".").trim()));
    expect(prices.length).toBeGreaterThan(0);
    expect(prices.every((p) => p <= 10)).toBe(true);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(answerBot("un sac sous 5 $").text).toContain("Je n’ai pas d’article en stock");
  });

  it("annonce les tailles disponibles d'un produit à variantes", () => {
    const products = [
      {
        ...demoProducts[0],
        variants: [
          { id: "m", label: "M", stock: 2, active: true, sort: 0 },
          { id: "l", label: "L", stock: 0, active: true, sort: 1 },
        ],
      },
    ];
    expect(answerBot("t-shirt", products).text).toContain("Disponible en M.");
  });

  it("parle du compte sans mot de passe", () => {
    expect(answerBot("comment me connecter à mon compte").links?.[0].href).toBe("/compte");
  });
});

