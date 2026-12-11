"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { Product } from "@/lib/catalogue";
import { formatUsd } from "@/lib/money";
import {
  isPurchaseEditable,
  landedCosts,
  marginFor,
  nextPurchaseStatuses,
  priceForMargin,
  purchaseStatusLabel,
  purchaseTotals,
  validatePurchase,
  type Purchase,
  type PurchaseDraft,
  type PurchaseLine,
  type PurchaseStatus,
} from "@/lib/purchases";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback, Field } from "./fields";

const NEW_ITEM = "__nouveau__";

function today(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function emptyDraft(): PurchaseDraft {
  return {
    supplier: "",
    orderedOn: today(),
    shippingUsd: 0,
    customsUsd: 0,
    otherUsd: 0,
    notes: "",
    lines: [{ productId: null, label: "", quantity: 1, unitCostUsd: 0 }],
  };
}

function toDraft(purchase: Purchase): PurchaseDraft {
  return {
    reference: purchase.reference,
    supplier: purchase.supplier,
    orderedOn: purchase.orderedOn,
    shippingUsd: purchase.shippingUsd,
    customsUsd: purchase.customsUsd,
    otherUsd: purchase.otherUsd,
    notes: purchase.notes,
    lines: purchase.lines.map((line) => ({ ...line })),
  };
}

function statusClass(status: PurchaseStatus): string {
  if (status === "received") return "bg-success/10 text-success";
  if (status === "cancelled") return "bg-danger/10 text-danger";
  if (status === "draft") return "bg-surface-alt text-muted";
  return "bg-accent-soft text-accent";
}

function numberValue(value: string): number {
  const n = Number(value.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

/** Tableau coût de revient / prix de vente / marge, ligne par ligne. */
function CostTable({ purchase, products }: { purchase: PurchaseDraft; products: Product[] }) {
  const lines = landedCosts(purchase);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <th scope="col" className="py-2 pr-3 font-medium">Article</th>
            <th scope="col" className="py-2 pr-3 font-medium">Qté</th>
            <th scope="col" className="py-2 pr-3 font-medium">Coût de revient / unité</th>
            <th scope="col" className="py-2 pr-3 font-medium">Prix de vente</th>
            <th scope="col" className="py-2 font-medium">Marge</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => {
            const product = line.productId ? products.find((p) => p.id === line.productId) : undefined;
            const margin = product ? marginFor(product.price.usd, line.landedUnitUsd) : null;
            const suggested = priceForMargin(line.landedUnitUsd, 40);
            return (
              <tr key={index} className="border-t border-line">
                <td className="py-2 pr-3">{line.label || "—"}</td>
                <td className="py-2 pr-3">{line.quantity}</td>
                <td className="py-2 pr-3 font-medium">{formatUsd(line.landedUnitUsd)}</td>
                <td className="py-2 pr-3">{product ? formatUsd(product.price.usd) : "Pas encore en vente"}</td>
                <td className="py-2">
                  {margin && margin.percent !== null ? (
                    <span className={margin.usd < 0 ? "font-semibold text-danger" : "text-success"}>
                      {formatUsd(margin.usd)} ({margin.percent} %)
                    </span>
                  ) : suggested !== null && line.landedUnitUsd > 0 ? (
                    <span className="text-muted">Pour 40 % de marge : vendre {formatUsd(suggested)}</span>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PurchaseForm({
  initial,
  onSaved,
  onCancel,
}: {
  initial: PurchaseDraft;
  onSaved: (purchase: Purchase) => void;
  onCancel: () => void;
}) {
  const { backend, snapshot } = useStore();
  const products = useMemo(() => snapshot?.products ?? [], [snapshot]);
  const [draft, setDraft] = useState<PurchaseDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const totals = purchaseTotals(draft);

  function updateLine(index: number, patch: Partial<PurchaseLine>) {
    setDraft({ ...draft, lines: draft.lines.map((line, i) => (i === index ? { ...line, ...patch } : line)) });
  }

  function pickProduct(index: number, value: string) {
    if (value === NEW_ITEM) {
      updateLine(index, { productId: null });
      return;
    }
    const product = products.find((p) => p.id === value);
    updateLine(index, { productId: value, label: product?.name ?? draft.lines[index].label });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const problems = validatePurchase(draft);
    setErrors(problems);
    if (problems.length > 0) return;
    setBusy(true);
    try {
      onSaved(await backend().savePurchase(draft));
    } catch (cause) {
      setErrors([errorMessage(cause)]);
    } finally {
      setBusy(false);
    }
  }

  const prefix = draft.reference ?? "nouvel-achat";

  return (
    <form onSubmit={handleSubmit} className="card space-y-5 p-5" aria-label="Achat fournisseur">
      <h3 className="font-semibold">{draft.reference ? `Modifier ${draft.reference}` : "Nouvel achat"}</h3>

      <div className="grid gap-4 md:grid-cols-2">
        <Field id={`${prefix}-fournisseur`} label="Fournisseur" hint="Nom de la société ou du vendeur (Alibaba, 1688, WeChat…).">
          <input
            id={`${prefix}-fournisseur`}
            value={draft.supplier}
            onChange={(event) => setDraft({ ...draft, supplier: event.target.value })}
            className={adminInput}
            maxLength={120}
            required
          />
        </Field>
        <Field id={`${prefix}-date`} label="Date de commande">
          <input
            id={`${prefix}-date`}
            type="date"
            value={draft.orderedOn}
            onChange={(event) => setDraft({ ...draft, orderedOn: event.target.value })}
            className={adminInput}
            required
          />
        </Field>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Articles achetés (prix fournisseur en USD)</legend>
        {draft.lines.map((line, index) => (
          <div key={index} className="grid gap-2 rounded-2xl bg-surface-alt p-3 md:grid-cols-[1.3fr_1.3fr_0.6fr_0.8fr_auto] md:items-end">
            <Field id={`${prefix}-produit-${index}`} label="Produit du catalogue">
              <select
                id={`${prefix}-produit-${index}`}
                value={line.productId ?? NEW_ITEM}
                onChange={(event) => pickProduct(index, event.target.value)}
                className={adminInput}
              >
                <option value={NEW_ITEM}>Article pas encore au catalogue</option>
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field id={`${prefix}-libelle-${index}`} label="Désignation">
              <input
                id={`${prefix}-libelle-${index}`}
                value={line.label}
                onChange={(event) => updateLine(index, { label: event.target.value })}
                className={adminInput}
                maxLength={120}
              />
            </Field>
            <Field id={`${prefix}-qte-${index}`} label="Quantité">
              <input
                id={`${prefix}-qte-${index}`}
                type="number"
                inputMode="numeric"
                min={1}
                value={line.quantity}
                onChange={(event) => updateLine(index, { quantity: Math.round(numberValue(event.target.value)) })}
                className={adminInput}
              />
            </Field>
            <Field id={`${prefix}-cout-${index}`} label="Prix unitaire USD">
              <input
                id={`${prefix}-cout-${index}`}
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                value={line.unitCostUsd}
                onChange={(event) => updateLine(index, { unitCostUsd: numberValue(event.target.value) })}
                className={adminInput}
              />
            </Field>
            <button
              type="button"
              className="btn btn-ghost btn-compact min-h-11"
              disabled={draft.lines.length === 1}
              onClick={() => setDraft({ ...draft, lines: draft.lines.filter((_, i) => i !== index) })}
              aria-label={`Retirer la ligne ${index + 1}`}
            >
              Retirer
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-ghost btn-compact"
          onClick={() =>
            setDraft({ ...draft, lines: [...draft.lines, { productId: null, label: "", quantity: 1, unitCostUsd: 0 }] })
          }
        >
          Ajouter un article
        </button>
      </fieldset>

      <div className="grid gap-4 md:grid-cols-3">
        {(
          [
            ["shippingUsd", "Transport (fret) USD", "Aérien ou maritime, groupeur compris."],
            ["customsUsd", "Douane et dédouanement USD", "Droits, taxes et frais du déclarant."],
            ["otherUsd", "Autres frais USD", "Frais bancaires, transfert, transport local…"],
          ] as const
        ).map(([key, label, hint]) => (
          <Field key={key} id={`${prefix}-${key}`} label={label} hint={hint}>
            <input
              id={`${prefix}-${key}`}
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={draft[key]}
              onChange={(event) => setDraft({ ...draft, [key]: numberValue(event.target.value) })}
              className={adminInput}
            />
          </Field>
        ))}
      </div>

      <Field id={`${prefix}-notes`} label="Notes" hint="Numéro de proforma, transitaire, numéro de suivi…">
        <textarea
          id={`${prefix}-notes`}
          value={draft.notes}
          onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
          className={`${adminInput} min-h-20`}
          maxLength={1000}
        />
      </Field>

      <div className="rounded-2xl border border-line p-4">
        <p className="text-sm">
          Marchandise <strong>{formatUsd(totals.goodsUsd)}</strong> + frais <strong>{formatUsd(totals.extrasUsd)}</strong> ={" "}
          <strong>{formatUsd(totals.totalUsd)}</strong> investis pour {totals.units} article{totals.units > 1 ? "s" : ""}.
        </p>
        <div className="mt-3">
          <CostTable purchase={draft} products={products} />
        </div>
      </div>

      {errors.length > 0 ? (
        <ul className="space-y-1 text-sm text-danger" role="alert">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Enregistrement…" : "Enregistrer l’achat"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Fermer
        </button>
      </div>
    </form>
  );
}

function PurchaseCard({
  purchase,
  onEdit,
  onChanged,
}: {
  purchase: Purchase;
  onEdit: () => void;
  onChanged: (purchase: Purchase) => void;
}) {
  const { backend, refresh, snapshot } = useStore();
  const products = snapshot?.products ?? [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const totals = purchaseTotals(purchase);
  const linked = purchase.lines.filter((line) => line.productId).reduce((sum, line) => sum + line.quantity, 0);

  async function change(status: PurchaseStatus) {
    if (
      status === "received" &&
      !window.confirm(`Confirmer l’arrivée de ${purchase.reference} ? ${linked} article(s) entreront en stock.`)
    ) {
      return;
    }
    if (status === "cancelled" && !window.confirm(`Annuler l’achat ${purchase.reference} ?`)) return;
    setBusy(true);
    setError(null);
    try {
      onChanged(await backend().setPurchaseStatus(purchase.reference, status));
      if (status === "received") void refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="card p-4">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-mono text-sm font-semibold">{purchase.reference}</span>
          <span className="block text-xs text-muted">
            {purchase.orderedOn} · {purchase.supplier} · {totals.units} article{totals.units > 1 ? "s" : ""}
          </span>
        </span>
        <span className="flex items-center gap-2">
          <span className="text-sm font-semibold">{formatUsd(totals.totalUsd)}</span>
          <span className={`badge ${statusClass(purchase.status)}`}>{purchaseStatusLabel(purchase.status)}</span>
        </span>
      </summary>
      <div className="mt-4 space-y-4">
        <CostTable purchase={purchase} products={products} />
        <p className="text-xs text-muted">
          Marchandise {formatUsd(totals.goodsUsd)} · transport {formatUsd(purchase.shippingUsd)} · douane{" "}
          {formatUsd(purchase.customsUsd)} · autres {formatUsd(purchase.otherUsd)}
          {purchase.notes ? ` · ${purchase.notes}` : ""}
        </p>
        {purchase.status === "shipped" && linked < totals.units ? (
          <p className="text-xs text-muted">
            Les articles « pas encore au catalogue » n’entrent pas en stock : créez d’abord le produit, puis liez-le à
            l’achat.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {isPurchaseEditable(purchase.status) ? (
            <button type="button" className="btn btn-ghost btn-compact" onClick={onEdit}>
              Modifier
            </button>
          ) : null}
          {nextPurchaseStatuses(purchase.status).map((status) => (
            <button
              key={status}
              type="button"
              className={status === "cancelled" ? "btn btn-ghost btn-compact text-danger" : "btn btn-primary btn-compact"}
              disabled={busy}
              onClick={() => void change(status)}
            >
              {status === "cancelled" ? "Annuler l’achat" : `Passer à « ${purchaseStatusLabel(status)} »`}
            </button>
          ))}
        </div>
        <Feedback message={error} tone="error" />
      </div>
    </details>
  );
}

const GUIDE = [
  {
    title: "Demander une facture proforma",
    text: "Prix unitaire, quantité minimum, délai de fabrication, conditions de livraison (Incoterm) et coordonnées bancaires de la société.",
  },
  {
    title: "Tester avec un échantillon",
    text: "Avant une grosse quantité, faites venir un ou deux échantillons pour vérifier la qualité, la taille et l’emballage.",
  },
  {
    title: "Payer par étapes",
    text: "Un acompte à la commande, le solde après photos ou vidéo de la marchandise prête. Payez la société, pas un compte personnel inconnu.",
  },
  {
    title: "Choisir le transport",
    text: "Aérien pour les petits colis urgents, maritime pour le volume. Un transitaire ou un groupeur peut regrouper plusieurs fournisseurs.",
  },
  {
    title: "Préparer le dédouanement",
    text: "Facture commerciale, liste de colisage et document de transport. Renseignez ici les frais réellement payés.",
  },
  {
    title: "Compter à l’arrivée",
    text: "Vérifiez les quantités, puis passez l’achat à « Arrivé en stock » : la boutique se met à jour.",
  },
];

export function PurchasesPanel() {
  const { backend } = useStore();
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PurchaseDraft | null>(null);
  const [formKey, setFormKey] = useState(0);

  const load = useCallback(async () => {
    try {
      setPurchases(await backend().listPurchases());
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [backend]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  function upsert(purchase: Purchase) {
    setPurchases((list) => {
      const current = list ?? [];
      const exists = current.some((p) => p.reference === purchase.reference);
      return exists ? current.map((p) => (p.reference === purchase.reference ? purchase : p)) : [purchase, ...current];
    });
  }

  function open(draft: PurchaseDraft) {
    setEditing(draft);
    setFormKey((key) => key + 1);
  }

  const invested = (purchases ?? [])
    .filter((p) => p.status !== "cancelled")
    .reduce((sum, p) => sum + purchaseTotals(p).totalUsd, 0);

  return (
    <section aria-labelledby="achats-titre" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="achats-titre" className="text-xl font-semibold">
            Achats en Chine
          </h2>
          <p className="text-sm text-muted">
            Suivez chaque commande fournisseur jusqu’à l’arrivée. Les frais sont répartis pour calculer le vrai coût de
            revient et votre marge. Ces chiffres ne sont jamais visibles par les clients.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => open(emptyDraft())}>
          Nouvel achat
        </button>
      </div>

      {editing ? (
        <PurchaseForm
          key={formKey}
          initial={editing}
          onSaved={(purchase) => {
            upsert(purchase);
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
        />
      ) : null}

      <Feedback message={error} tone="error" />

      {purchases === null && !error ? <p className="text-sm text-muted">Chargement…</p> : null}
      {purchases && purchases.length === 0 ? (
        <p className="card p-5 text-sm text-muted">Aucun achat enregistré pour le moment.</p>
      ) : null}
      {purchases && purchases.length > 0 ? (
        <>
          <p className="text-sm">
            Total engagé (hors achats annulés) : <strong>{formatUsd(invested)}</strong>
          </p>
          <div className="space-y-3">
            {purchases.map((purchase) => (
              <PurchaseCard
                key={purchase.reference}
                purchase={purchase}
                onEdit={() => open(toDraft(purchase))}
                onChanged={upsert}
              />
            ))}
          </div>
        </>
      ) : null}

      <details className="card p-5">
        <summary className="min-h-11 cursor-pointer font-semibold">Aide-mémoire : acheter en Chine, étape par étape</summary>
        <ol className="mt-3 space-y-3">
          {GUIDE.map((step, index) => (
            <li key={step.title} className="text-sm">
              <span className="font-medium">
                {index + 1}. {step.title}
              </span>
              <span className="block text-muted">{step.text}</span>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
