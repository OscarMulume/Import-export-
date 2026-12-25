import { describe, expect, it } from "vitest";
import { computeDiscount, normalizeCode, promoErrorMessage, promoRefusal, validatePromoDraft, type PromoCode } from "./promo-codes";

const base: PromoCode = {
  code: "NOEL10",
  kind: "percent",
  percent: 10,
  amount: null,
  minSubtotalUsd: 0,
  startsAt: null,
  endsAt: null,
  maxUses: null,
  uses: 0,
  active: true,
  note: "",
};

describe("codes promo", () => {
  it("calcule comme la base : pourcentage arrondi, montant plafonné au sous-total", () => {
    expect(computeDiscount(base, { usd: 33.33, cdf: 93333 })).toEqual({ usd: 3.33, cdf: 9333 });
    expect(computeDiscount({ kind: "amount", percent: null, amount: { usd: 50, cdf: 140000 } }, { usd: 20, cdf: 56000 })).toEqual({
      usd: 20,
      cdf: 56000,
    });
  });

  it("donne la raison d'un refus", () => {
    const now = new Date("2026-12-25T12:00:00Z");
    expect(promoRefusal("X", now, undefined)).toBe("PROMO_INVALID");
    expect(promoRefusal("X", now, { ...base, active: false })).toBe("PROMO_INVALID");
    expect(promoRefusal("X", now, { ...base, startsAt: "2026-12-26T00:00:00Z" })).toBe("PROMO_INVALID");
    expect(promoRefusal("X", now, { ...base, endsAt: "2026-12-25T00:00:00Z" })).toBe("PROMO_EXPIRED");
    expect(promoRefusal("X", now, { ...base, maxUses: 2, uses: 2 })).toBe("PROMO_USED_UP");
    expect(promoRefusal("X", now, { ...base, minSubtotalUsd: 30 }, 29.99)).toBe("PROMO_MIN_NOT_MET:30");
    expect(promoRefusal("X", now, base, 1)).toBeNull();
    expect(promoErrorMessage("PROMO_MIN_NOT_MET:30")).toBe("Ce code demande au moins 30 $ d’articles.");
    expect(promoErrorMessage("PROMO_EXPIRED")).toBe("Ce code a expiré.");
  });

  it("vérifie le formulaire de l'équipe", () => {
    const { uses: _uses, ...draft } = base;
    void _uses;
    expect(validatePromoDraft(draft)).toBeNull();
    expect(validatePromoDraft({ ...draft, code: "AB" })).toMatch(/3 à 20/);
    expect(validatePromoDraft({ ...draft, percent: 95 })).toMatch(/1 à 90/);
    expect(validatePromoDraft({ ...draft, kind: "amount", percent: null, amount: { usd: 5, cdf: 0 } })).toMatch(/USD et en FC/);
    expect(validatePromoDraft({ ...draft, startsAt: "2026-12-30T00:00:00Z", endsAt: "2026-12-29T00:00:00Z" })).toMatch(/après le début/);
    expect(normalizeCode(" noel 10 ")).toBe("NOEL10");
  });
});
