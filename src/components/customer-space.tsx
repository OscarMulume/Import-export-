"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { forgetMyOrders, OPEN_SHOP_CHAT_EVENT, readMyOrders, type MyOrder } from "@/lib/last-order";
import { CustomerAccountPanel } from "@/components/customer-account-panel";
import { QrCode } from "@/components/qr-code";
import { formatDualPrice } from "@/lib/money";
import { trackingLink } from "@/lib/notify";
import { isFinal, statusChangeMessage, WATCH_INTERVAL_MS } from "@/lib/order-watch";
import { usePollWhileVisible } from "@/lib/use-poll-while-visible";
import { useSiteBase } from "@/lib/use-site-base";
import { formatOrderDate, orderStatusLabel, orderStatusTone, type Order } from "@/lib/order";
import { useStore } from "@/lib/store-context";

type Row = { saved: MyOrder; order: Order | null; failed: boolean };

/**
 * « Mon espace » sans compte : les commandes passées depuis ce navigateur, leur état à jour, le suivi et la
 * discussion avec la boutique. Rien n'est demandé au client en plus de ce qu'il a donné à la commande.
 */
export function CustomerSpace() {
  const { backend } = useStore();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [changes, setChanges] = useState<string[]>([]);
  const previous = useRef<Row[] | null>(null);
  const base = useSiteBase();

  const load = useCallback(async () => {
    const saved = readMyOrders();
    const result: Row[] = [];
    for (const item of saved) {
      try {
        result.push({ saved: item, order: await backend().trackOrder(item.reference, item.phone), failed: false });
      } catch {
        result.push({ saved: item, order: null, failed: true });
      }
    }
    const before = previous.current;
    if (before) {
      const news = result
        .map((row) => statusChangeMessage(before.find((old) => old.saved.reference === row.saved.reference)?.order ?? null, row.order))
        .filter((message): message is string => Boolean(message));
      if (news.length > 0) setChanges((current) => [...news, ...current].slice(0, 5));
    }
    previous.current = result;
    setRows(result);
  }, [backend]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  // Les commandes en cours se relisent toutes seules tant que la page est ouverte.
  const ongoing = (rows ?? []).some((row) => row.order && !isFinal(row.order.status));
  usePollWhileVisible(load, WATCH_INTERVAL_MS, ongoing);

  function forget() {
    if (!window.confirm("Effacer la liste de vos commandes de cet appareil ? La boutique garde vos commandes.")) return;
    forgetMyOrders();
    setRows([]);
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
      <div className="lg:col-span-2">
        <CustomerAccountPanel />
      </div>
      <section aria-labelledby="mes-commandes" className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="mes-commandes" className="text-lg font-semibold">
            Commandes de cet appareil
          </h2>
          <button type="button" className="btn btn-ghost btn-compact" onClick={() => void load()}>
            Actualiser
          </button>
        </div>

        {changes.length > 0 ? (
          <div className="space-y-1 rounded-2xl border border-accent bg-accent-soft p-4 text-sm" role="alert">
            {changes.map((message) => (
              <p key={message} className="font-medium">
                {message}
              </p>
            ))}
            <button type="button" className="btn btn-ghost btn-compact mt-1" onClick={() => setChanges([])}>
              Vu
            </button>
          </div>
        ) : null}

        {ongoing ? (
          <p className="text-xs text-muted">
            Les commandes en cours se mettent à jour toutes seules tant que cette page est ouverte.
          </p>
        ) : null}

        {rows === null ? <p className="text-sm text-muted">Chargement…</p> : null}
        {rows && rows.length === 0 ? (
          <p className="text-sm text-muted">
            Aucune commande passée depuis cet appareil. Une commande passée ailleurs se retrouve dans{" "}
            <Link href="/suivi" className="text-accent hover:underline">
              Suivi de commande
            </Link>{" "}
            avec sa référence et votre téléphone.
          </p>
        ) : null}

        <ul className="space-y-3">
          {(rows ?? []).map(({ saved, order, failed }) => (
            <li key={saved.reference} className="rounded-2xl border border-line p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-sm font-semibold">{saved.reference}</span>
                {order ? (
                  <span className={`badge ${orderStatusTone(order.status)}`}>{orderStatusLabel(order.status)}</span>
                ) : (
                  <span className="text-xs text-muted">{failed ? "État indisponible pour le moment" : "Introuvable"}</span>
                )}
              </div>
              <p className="mt-1 text-xs text-muted">
                {formatOrderDate(order?.createdAt ?? saved.placedAt)}
                {order ? ` · ${order.items.length} article(s) · ${formatDualPrice(order.totals)}` : ""}
              </p>
              <Link
                href={`/suivi?ref=${encodeURIComponent(saved.reference)}`}
                className="mt-2 inline-block text-sm font-medium text-accent hover:underline"
              >
                {order?.status === "shipped" ? "Voir le colis sur la carte" : "Suivre la commande"}
              </Link>
              {base ? (
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer text-muted">Code QR de la commande</summary>
                  <div className="mt-2">
                    <QrCode
                      value={trackingLink(base, saved.reference)}
                      label={`Code QR de la commande ${saved.reference}`}
                      fileLabel={saved.reference}
                      size={144}
                      caption="À montrer au livreur à la remise du colis, ou à scanner pour ouvrir le suivi."
                      shareText={`Ma commande ${saved.reference}`}
                    />
                  </div>
                </details>
              ) : null}
            </li>
          ))}
        </ul>

        {rows && rows.length > 0 ? (
          <button type="button" className="btn btn-ghost btn-compact text-danger" onClick={forget}>
            Effacer cette liste de l’appareil
          </button>
        ) : null}
      </section>

      <aside aria-labelledby="mes-echanges" className="card space-y-3 p-5">
        <h2 id="mes-echanges" className="text-lg font-semibold">
          Discuter avec la boutique
        </h2>
        <p className="text-sm text-muted">
          Une question sur une commande, un produit ou une livraison ? Écrivez-nous : une personne de l’équipe répond
          aux heures d’ouverture.
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => window.dispatchEvent(new Event(OPEN_SHOP_CHAT_EVENT))}
        >
          Écrire à la boutique
        </button>
        <p className="text-xs text-muted">
          Pas de compte ni de mot de passe : vos commandes et votre discussion sont retrouvées grâce à ce navigateur.
          Sur un autre téléphone, utilisez Suivi de commande avec votre référence.
        </p>
      </aside>
    </div>
  );
}
