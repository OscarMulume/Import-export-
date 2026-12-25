"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDualPrice } from "@/lib/money";
import { getPaymentMethod } from "@/lib/payment";
import { expectedLabel, PREORDER_STATUS_LABELS, type Preorder, type PreorderInfo } from "@/lib/preorder";
import { useStore } from "@/lib/store-context";
import { errorMessage, Feedback, Toggle } from "./fields";

const dateFormat = new Intl.DateTimeFormat("fr-CD", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Kinshasa" });

/** Réglage réservé au propriétaire : ouvrir la précommande et choisir l'acompte. */
function PreorderSettings({ info, onSaved }: { info: PreorderInfo; onSaved: (next: PreorderInfo) => void }) {
  const { backend } = useStore();
  const [enabled, setEnabled] = useState(info.enabled);
  const [percent, setPercent] = useState(info.depositPercent);
  const [feedback, setFeedback] = useState<{ message: string; tone: "ok" | "error" } | null>(null);

  async function save() {
    try {
      onSaved(await backend().savePreorderSettings(enabled, percent));
      setFeedback({ message: enabled ? "Précommande ouverte sur le site." : "Précommande fermée.", tone: "ok" });
    } catch (cause) {
      setFeedback({ message: errorMessage(cause), tone: "error" });
    }
  }

  return (
    <div className="card space-y-3 p-4">
      <Toggle
        id="precommande-ouverte"
        label="Ouvrir la précommande sur le site"
        hint="Seuls les produits épuisés présents dans un achat en cours (commandé, payé, expédié ou en douane) sont proposés."
        checked={enabled}
        onChange={setEnabled}
      />
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <label htmlFor="precommande-acompte" className="text-sm font-medium">
            Acompte demandé (10 à 100 %)
          </label>
          <input
            id="precommande-acompte"
            type="number"
            min={10}
            max={100}
            value={percent}
            onChange={(e) => setPercent(Math.floor(Number(e.target.value)))}
            className="min-h-11 w-28 rounded-xl border border-line bg-surface-solid px-3 text-sm"
          />
        </div>
        <button type="button" className="btn btn-primary" onClick={() => void save()}>
          Enregistrer
        </button>
      </div>
      <Feedback message={feedback?.message ?? null} tone={feedback?.tone ?? "ok"} />
    </div>
  );
}

/** Précommandes : vérifier l'acompte, puis transformer en commande quand l'arrivage est reçu. */
export function PreordersPanel({ isOwner }: { isOwner: boolean }) {
  const { backend, refresh } = useStore();
  const [info, setInfo] = useState<PreorderInfo | null>(null);
  const [list, setList] = useState<Preorder[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; tone: "ok" | "error" } | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextInfo, nextList] = await Promise.all([backend().preorderInfo(), backend().adminPreorders()]);
      setInfo(nextInfo);
      setList(nextList);
    } catch (cause) {
      setFeedback({ message: errorMessage(cause), tone: "error" });
    }
  }, [backend]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  async function act(reference: string, action: "confirmed" | "cancelled" | "convert") {
    if (action === "cancelled" && !window.confirm(`Annuler la précommande ${reference} ? Pensez à rembourser l’acompte s’il a été reçu.`)) return;
    setBusy(reference);
    setFeedback(null);
    try {
      if (action === "convert") {
        const order = await backend().convertPreorder(reference);
        setFeedback({ message: `Commande ${order.reference} créée. Elle est dans l’onglet Commandes, en préparation.`, tone: "ok" });
        void refresh();
      } else {
        await backend().setPreorderStatus(reference, action);
      }
      await load();
    } catch (cause) {
      setFeedback({ message: errorMessage(cause), tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="precommandes-titre" className="space-y-4">
      <div>
        <h2 id="precommandes-titre" className="text-xl font-semibold">
          Précommandes
        </h2>
        <p className="text-sm text-muted">
          Le client envoie un acompte par mobile money et le déclare. Vérifiez la réception, puis transformez la précommande en
          commande quand l’arrivage est reçu dans « Achats en Chine » : le stock est pris à ce moment.
        </p>
      </div>
      {info && isOwner ? <PreorderSettings info={info} onSaved={setInfo} /> : null}
      {info && !isOwner ? (
        <p className="text-sm text-muted">{info.enabled ? `Précommande ouverte, acompte de ${info.depositPercent} %.` : "Précommande fermée (réglage du propriétaire)."}</p>
      ) : null}
      <Feedback message={feedback?.message ?? null} tone={feedback?.tone ?? "ok"} />
      {list && list.length === 0 ? <p className="text-sm text-muted">Aucune précommande.</p> : null}
      <ul className="space-y-3">
        {(list ?? []).map((item) => (
          <li key={item.reference} className="card space-y-2 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono font-semibold">{item.reference}</p>
              <span className="badge">{PREORDER_STATUS_LABELS[item.status]}</span>
            </div>
            <p>
              {item.productName} × {item.quantity} · {formatDualPrice(item.total)}
            </p>
            <p>
              Acompte {item.depositPercent} % : <strong>{formatDualPrice(item.deposit)}</strong> par {getPaymentMethod(item.paymentMethod)?.label}
            </p>
            <p className="text-xs text-muted">
              {item.customer.name} · {item.customer.phone} · {item.customer.commune} · {dateFormat.format(new Date(item.createdAt))} ·{" "}
              {expectedLabel(item.expectedOn)}
            </p>
            {item.orderReference ? <p className="text-xs">Commande : <span className="font-mono">{item.orderReference}</span></p> : null}
            {item.adminNote ? <p className="text-xs text-muted">Note : {item.adminNote}</p> : null}
            <div className="flex flex-wrap gap-2">
              {item.status === "awaiting_deposit" || item.status === "deposit_declared" ? (
                <button type="button" className="btn btn-primary btn-compact" disabled={busy === item.reference} onClick={() => void act(item.reference, "confirmed")}>
                  Acompte reçu
                </button>
              ) : null}
              {item.status === "confirmed" ? (
                <button type="button" className="btn btn-primary btn-compact" disabled={busy === item.reference} onClick={() => void act(item.reference, "convert")}>
                  Transformer en commande
                </button>
              ) : null}
              {item.status !== "converted" && item.status !== "cancelled" ? (
                <button type="button" className="btn btn-ghost btn-compact text-danger" disabled={busy === item.reference} onClick={() => void act(item.reference, "cancelled")}>
                  Annuler
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
