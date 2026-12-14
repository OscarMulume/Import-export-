"use client";

import { useCallback, useEffect, useState } from "react";
import { formatCdf, formatUsd } from "@/lib/money";
import type { Order } from "@/lib/order";
import { dashboardSummary, LOW_STOCK_THRESHOLD, type Purchase } from "@/lib/purchases";
import { useStore } from "@/lib/store-context";
import { errorMessage, Feedback } from "./fields";

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function DashboardPanel({ onOpen }: { onOpen: (tab: "commandes" | "produits" | "achats") => void }) {
  const { backend, snapshot } = useStore();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, p] = await Promise.all([backend().listOrders(), backend().listPurchases()]);
      setOrders(o);
      setPurchases(p);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [backend]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  if (error) return <Feedback message={error} tone="error" />;
  if (!orders || !snapshot) return <p className="text-sm text-muted">Chargement…</p>;

  const summary = dashboardSummary(orders, snapshot.products, purchases);

  return (
    <section aria-labelledby="resume-titre" className="space-y-5">
      <h2 id="resume-titre" className="text-xl font-semibold">
        Tableau de bord
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Tile label="Commandes du jour" value={String(summary.todayOrders)} hint="Jour de Kinshasa, hors annulées" />
        <Tile label="Paiements à confirmer" value={String(summary.toConfirm)} />
        <Tile label="Commandes à préparer" value={String(summary.toPrepare)} />
        <Tile label="En livraison" value={String(summary.inDelivery)} />
        <Tile
          label="Ventes encaissées"
          value={formatUsd(summary.salesUsd)}
          hint={`${formatCdf(summary.salesCdf)} · ${summary.salesCount} commande${summary.salesCount > 1 ? "s" : ""}, hors démonstration`}
        />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="card space-y-2 p-4">
          <h3 className="font-semibold">Stock à surveiller</h3>
          {summary.outOfStock.length === 0 && summary.lowStock.length === 0 ? (
            <p className="text-sm text-muted">Aucun produit en rupture ni sous {LOW_STOCK_THRESHOLD + 1} pièces.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {summary.outOfStock.map((p) => (
                <li key={p.id}>
                  <span className="font-medium text-danger">Rupture</span> · {p.name}
                </li>
              ))}
              {summary.lowStock.map((p) => (
                <li key={p.id}>
                  <span className="font-medium text-warning">Plus que {p.stock}</span> · {p.name}
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="btn btn-ghost btn-compact" onClick={() => onOpen("produits")}>
            Gérer le stock
          </button>
        </div>
        <div className="card space-y-2 p-4">
          <h3 className="font-semibold">Achats en cours</h3>
          <p className="text-sm">
            {summary.openPurchases === 0
              ? "Aucun achat en cours chez le fournisseur."
              : `${summary.openPurchases} achat${summary.openPurchases > 1 ? "s" : ""} en cours, ${formatUsd(summary.inTransitUsd)} engagés.`}
          </p>
          {summary.arrivingSoon.length > 0 ? (
            <ul className="space-y-1 text-sm" aria-label="Arrivées prévues sous 14 jours">
              {summary.arrivingSoon.map((p) => (
                <li key={p.reference}>
                  <span className="font-medium">{p.status === "customs" ? "À la douane" : "En route"}</span> ·{" "}
                  {p.supplier}, arrivée prévue le {p.shipping?.expectedOn}
                </li>
              ))}
            </ul>
          ) : null}
          <button type="button" className="btn btn-ghost btn-compact" onClick={() => onOpen("achats")}>
            Voir les achats
          </button>
        </div>
      </div>

      {summary.toConfirm > 0 ? (
        <button type="button" className="btn btn-primary" onClick={() => onOpen("commandes")}>
          Confirmer les paiements
        </button>
      ) : null}
    </section>
  );
}
