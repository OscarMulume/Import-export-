import { describe, expect, it } from "vitest";
import { isFinal, statusChangeMessage, titleWithBadge } from "./order-watch";

const cmd = (status: Parameters<typeof isFinal>[0], reference = "IE-20261224-AB12") => ({ status, reference });

describe("suivi en direct d'une commande", () => {
  it("prévient quand la commande passe à une nouvelle étape", () => {
    expect(statusChangeMessage(cmd("paid"), cmd("preparing"))).toBe("Commande IE-20261224-AB12 : nouvelle étape, « En préparation ».");
  });

  it("annonce le départ du colis et la livraison avec des mots simples", () => {
    expect(statusChangeMessage(cmd("preparing"), cmd("shipped"))).toContain("votre colis est en route");
    expect(statusChangeMessage(cmd("shipped"), cmd("delivered"))).toContain("livraison effectuée");
  });

  it("ne dit rien si l'étape ne change pas, ou si c'est une autre commande", () => {
    expect(statusChangeMessage(cmd("paid"), cmd("paid"))).toBeNull();
    expect(statusChangeMessage(cmd("paid"), cmd("shipped", "IE-20261224-ZZ99"))).toBeNull();
    expect(statusChangeMessage(null, cmd("paid"))).toBeNull();
  });

  it("ne relit plus une commande livrée ou annulée", () => {
    expect(isFinal("delivered")).toBe(true);
    expect(isFinal("cancelled")).toBe(true);
    expect(isFinal("shipped")).toBe(false);
  });

  it("ajoute un repère au titre de l'onglet, une seule fois", () => {
    expect(titleWithBadge("Suivi de commande", true)).toBe("(1) Suivi de commande");
    expect(titleWithBadge("(1) Suivi de commande", true)).toBe("(1) Suivi de commande");
    expect(titleWithBadge("(1) Suivi de commande", false)).toBe("Suivi de commande");
  });
});
