import { describe, expect, it, vi } from "vitest";
import { createLazyBackend } from "./index";
import type { StoreBackend } from "./types";

describe("chargement différé du client Supabase", () => {
  it("ne télécharge pas le client tant qu'aucune donnée n'est demandée", () => {
    const load = vi.fn();
    const backend = createLazyBackend(load, "supabase");
    expect(backend.kind).toBe("supabase");
    expect(load).not.toHaveBeenCalled();
  });

  it("charge une seule fois puis transmet les appels et leurs arguments", async () => {
    const trackOrder = vi.fn(async (reference: string, phone: string) => ({ reference, phone }));
    const load = vi.fn(async () => ({ kind: "supabase", trackOrder }) as unknown as StoreBackend);
    const backend = createLazyBackend(load, "supabase");

    await backend.trackOrder("IE-20261214-ABC", "+243810000000");
    await backend.trackOrder("IE-20261214-DEF", "+243820000000");

    expect(load).toHaveBeenCalledTimes(1);
    expect(trackOrder).toHaveBeenLastCalledWith("IE-20261214-DEF", "+243820000000");
  });

  it("transmet les erreurs de la base à l'écran", async () => {
    const load = vi.fn(
      async () => ({ kind: "supabase", loadSnapshot: async () => { throw new Error("Réseau coupé"); } }) as unknown as StoreBackend,
    );
    await expect(createLazyBackend(load, "supabase").loadSnapshot()).rejects.toThrow("Réseau coupé");
  });

  it("réessaie le téléchargement après une coupure réseau", async () => {
    const loadSnapshot = vi.fn(async () => ({ products: [] }));
    const load = vi
      .fn<() => Promise<StoreBackend>>()
      .mockRejectedValueOnce(new Error("Réseau coupé"))
      .mockResolvedValue({ kind: "supabase", loadSnapshot } as unknown as StoreBackend);
    const backend = createLazyBackend(load, "supabase");
    await expect(backend.loadSnapshot()).rejects.toThrow("Réseau coupé");
    await expect(backend.loadSnapshot()).resolves.toEqual({ products: [] });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("n'est pas prise pour une promesse", () => {
    const backend = createLazyBackend(vi.fn(), "supabase") as unknown as { then?: unknown };
    expect(backend.then).toBeUndefined();
    const brut = createLazyBackend(vi.fn(), "supabase") as unknown as Record<symbol, unknown>;
    expect(brut[Symbol.toPrimitive]).toBeUndefined();
  });
});
