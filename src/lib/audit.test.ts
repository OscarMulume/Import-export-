import { describe, expect, it } from "vitest";
import { describeChanges, describeEntry, filterEntries } from "./audit";
import type { AuditEntry } from "./store/types";

const entry = (over: Partial<AuditEntry>): AuditEntry => ({
  id: 1,
  at: "2026-12-25T10:00:00Z",
  actor: "aide@example.com",
  action: "update",
  entity: "ie_products",
  entityId: "p-1",
  changes: {},
  ...over,
});

describe("lecture du journal", () => {
  it("dit qui a fait quoi en français", () => {
    expect(describeEntry(entry({}))).toBe("aide@example.com a modifié Produit p-1");
    expect(describeEntry(entry({ action: "sign_in", entity: "administration", entityId: null }))).toBe(
      "aide@example.com s’est connecté(e) à Administration",
    );
  });

  it("montre l'avant et l'après, sans dévoiler un numéro de réception d'argent", () => {
    const lines = describeChanges(
      entry({
        entity: "ie_settings",
        changes: {
          price_usd: { avant: "16.00", apres: "17.00" },
          mpesa_number: { avant: '"+243810000001"', apres: '"+243899999999"' },
        },
      }),
    );
    expect(lines).toEqual(["price_usd : 16.00 → 17.00", "mpesa_number : …001 → …999"]);
  });

  it("filtre par personne, produit ou commande", () => {
    const list = [entry({ id: 1 }), entry({ id: 2, actor: "patron@example.com", entity: "ie_orders", entityId: "IE-20261225-AB12" })];
    expect(filterEntries(list, "ie-20261225").map((e) => e.id)).toEqual([2]);
    expect(filterEntries(list, "aide").map((e) => e.id)).toEqual([1]);
    expect(filterEntries(list, "")).toHaveLength(2);
  });
});
