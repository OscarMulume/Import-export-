"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { formatDualPrice } from "@/lib/money";
import {
  formatOrderDate,
  nextStatuses,
  orderStatusLabel,
  orderStatusTone,
  ORDER_STATUSES,
  type Order,
  type OrderStatus,
} from "@/lib/order";
import { getPaymentMethod } from "@/lib/payment";
import { whatsappLink } from "@/lib/store/defaults";
import { useStore } from "@/lib/store-context";
import type { DeliveryTracking } from "@/lib/delivery";
import { adminInput, errorMessage, Feedback } from "./fields";
import { CustomerNotify, DeliveryControls } from "./order-delivery";
import { ParcelQr } from "./parcel-qr";

type Filter = "todo" | "all" | OrderStatus;

const TODO: OrderStatus[] = ["pending_payment", "awaiting_confirmation", "paid", "preparing", "shipped"];

function OrderCard({
  order,
  onChanged,
  tracking,
  onTracking,
}: {
  order: Order;
  onChanged: (order: Order) => void;
  tracking: DeliveryTracking | undefined;
  onTracking: (tracking: DeliveryTracking | null) => void;
}) {
  const { backend, refresh } = useStore();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(status: OrderStatus) {
    if (status === "cancelled" && !window.confirm(`Annuler la commande ${order.reference} ? Le stock sera remis en rayon.`)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await backend().setOrderStatus(order.reference, status, note);
      onChanged({ ...order, ...updated, adminNote: updated.adminNote ?? order.adminNote });
      setNote("");
      if (status === "cancelled") void refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const method = getPaymentMethod(order.paymentMethod);
  const chat = whatsappLink(
    order.customer.phone,
    `Bonjour ${order.customer.name}, au sujet de votre commande ${order.reference} :`,
  );

  return (
    <details className="card p-4">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-mono text-sm font-semibold">{order.reference}</span>
          <span className="block text-xs text-muted">
            {formatOrderDate(order.createdAt)} · {order.customer.name} · {order.customer.commune}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{formatDualPrice(order.totals)}</span>
          <span className={`badge ${orderStatusTone(order.status)}`}>{orderStatusLabel(order.status)}</span>
        </span>
      </summary>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="space-y-1 text-sm">
          <p className="font-semibold">Client</p>
          <p>{order.customer.name}</p>
          <p>
            <a href={`tel:${order.customer.phone.replace(/[^\d+]/g, "")}`} className="text-accent hover:underline">
              {order.customer.phone}
            </a>
            {chat ? (
              <>
                {" · "}
                <a href={chat} className="text-accent hover:underline" rel="noopener noreferrer">
                  WhatsApp
                </a>
              </>
            ) : null}
          </p>
          {order.customer.email ? <p>{order.customer.email}</p> : null}
          <p>
            {order.customer.address}, {order.customer.commune} ({order.zone.name})
          </p>
          {order.customer.notes ? <p className="text-muted">Note : {order.customer.notes}</p> : null}
          {order.adminNote ? <p className="text-muted">Note interne : {order.adminNote}</p> : null}
        </div>

        <div className="space-y-1 text-sm">
          <p className="font-semibold">Articles</p>
          <ul className="space-y-1">
            {order.items.map((item, index) => (
              <li key={`${item.productId}-${index}`} className="flex justify-between gap-2">
                <span className="text-muted">
                  {item.name} × {item.quantity}
                </span>
                <span>{formatDualPrice(item.lineTotal)}</span>
              </li>
            ))}
            {order.promoCode && order.discount ? (
              <li className="flex justify-between gap-2 text-success">
                <span>Code promo {order.promoCode}</span>
                <span>− {formatDualPrice(order.discount)}</span>
              </li>
            ) : null}
            <li className="flex justify-between gap-2">
              <span className="text-muted">Livraison</span>
              <span>{formatDualPrice(order.delivery)}</span>
            </li>
            <li className="flex justify-between gap-2 border-t border-line pt-1 font-semibold">
              <span>Total</span>
              <span>{formatDualPrice(order.totals)}</span>
            </li>
          </ul>
          <p className="text-xs text-muted">
            Paiement : {method?.label ?? order.paymentMethod}
            {order.demo ? " · commande de démonstration" : ""}
          </p>
        </div>
      </div>

      {nextStatuses(order.status).length > 0 ? (
        <div className="mt-4 space-y-2 border-t border-line pt-4">
          <label htmlFor={`note-${order.reference}`} className="text-xs font-medium">
            Note interne (optionnelle, jamais montrée au client)
          </label>
          <input
            id={`note-${order.reference}`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className={adminInput}
            maxLength={300}
            placeholder="Ex. : paiement M-Pesa reçu, transaction n° …"
          />
          <div className="flex flex-wrap gap-2">
            {nextStatuses(order.status).map((status) => (
              <button
                key={status}
                type="button"
                className={status === "cancelled" ? "btn btn-ghost text-danger" : "btn btn-primary"}
                disabled={busy}
                onClick={() => void change(status)}
              >
                {status === "paid"
                  ? "Paiement reçu"
                  : status === "cancelled"
                    ? "Annuler"
                    : `Passer à « ${orderStatusLabel(status)} »`}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted">
            Ne marquez « Paiement reçu » qu’après avoir vu l’argent sur votre compte mobile money.
          </p>
          <Feedback message={error} tone="error" />
        </div>
      ) : null}

      <ParcelQr reference={order.reference} name={order.customer.name} commune={order.customer.commune} />
      <CustomerNotify order={order} />
      <DeliveryControls
        order={order}
        tracking={tracking}
        onTracking={onTracking}
        onShipped={() => {
          if (order.status !== "shipped") onChanged({ ...order, status: "shipped" });
        }}
      />
    </details>
  );
}

export function OrdersPanel() {
  const { backend } = useStore();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [deliveries, setDeliveries] = useState<Record<string, DeliveryTracking>>({});
  const [filter, setFilter] = useState<Filter>("todo");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const store = backend();
      setOrders(await store.listOrders());
      setDeliveries(await store.listDeliveries().catch(() => ({})));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [backend]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  const counts = useMemo(() => {
    const result: Partial<Record<OrderStatus, number>> = {};
    for (const order of orders ?? []) result[order.status] = (result[order.status] ?? 0) + 1;
    return result;
  }, [orders]);

  const visible = (orders ?? []).filter((order) =>
    filter === "all" ? true : filter === "todo" ? TODO.includes(order.status) : order.status === filter,
  );

  return (
    <section aria-labelledby="commandes-titre" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="commandes-titre" className="text-xl font-semibold">
            Commandes
          </h2>
          <p className="text-sm text-muted">
            {counts.awaiting_confirmation ?? 0} paiement(s) à vérifier · {counts.pending_payment ?? 0} en attente
            de paiement · {(counts.paid ?? 0) + (counts.preparing ?? 0)} à préparer · {counts.shipped ?? 0} en
            livraison
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label htmlFor="filtre-commandes" className="sr-only">
            Filtrer les commandes
          </label>
          <select
            id="filtre-commandes"
            value={filter}
            onChange={(event) => setFilter(event.target.value as Filter)}
            className={`${adminInput} w-auto`}
          >
            <option value="todo">À traiter</option>
            <option value="all">Toutes</option>
            {ORDER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {orderStatusLabel(status)}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={loading}>
            {loading ? "Chargement…" : "Actualiser"}
          </button>
        </div>
      </div>

      <Feedback message={error} tone="error" />

      {orders && visible.length === 0 ? <p className="text-sm text-muted">Aucune commande ici.</p> : null}

      <div className="space-y-3">
        {visible.map((order) => (
          <OrderCard
            key={order.reference}
            order={order}
            tracking={deliveries[order.reference]}
            onTracking={(tracking) =>
              setDeliveries((current) => {
                const next = { ...current };
                if (tracking) next[order.reference] = tracking;
                else delete next[order.reference];
                return next;
              })
            }
            onChanged={(updated) =>
              setOrders((current) =>
                (current ?? []).map((item) => (item.reference === updated.reference ? updated : item)),
              )
            }
          />
        ))}
      </div>
    </section>
  );
}
