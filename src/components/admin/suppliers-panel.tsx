"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { formatUsd } from "@/lib/money";
import {
  emptySupplier,
  supplierStats,
  supplierWhatsappLink,
  validateSupplier,
  type Purchase,
  type Supplier,
  type SupplierDraft,
} from "@/lib/purchases";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback, Field, Toggle } from "./fields";
import { SupplierThread } from "./supplier-thread";

const TEXT_FIELDS: { key: keyof SupplierDraft; label: string; hint?: string; type?: string; max: number }[] = [
  { key: "name", label: "Nom du fournisseur", hint: "Société, boutique Alibaba ou 1688, vendeur WeChat…", max: 120 },
  { key: "country", label: "Pays", max: 60 },
  { key: "city", label: "Ville", hint: "Guangzhou, Yiwu, Shenzhen…", max: 60 },
  { key: "contactName", label: "Personne de contact", max: 120 },
  { key: "phone", label: "Téléphone ou WhatsApp", hint: "Avec l’indicatif du pays, ex. +86 pour la Chine.", type: "tel", max: 40 },
  { key: "wechat", label: "Identifiant WeChat", max: 60 },
  { key: "email", label: "E-mail", type: "email", max: 120 },
  { key: "website", label: "Site ou page boutique", hint: "Adresse complète, commençant par https://", type: "url", max: 300 },
];

function SupplierForm({
  initial,
  onSaved,
  onCancel,
}: {
  initial: SupplierDraft;
  onSaved: (supplier: Supplier) => void;
  onCancel: () => void;
}) {
  const { backend } = useStore();
  const [draft, setDraft] = useState<SupplierDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const prefix = draft.id ?? "nouveau-fournisseur";

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const problems = validateSupplier(draft);
    setErrors(problems);
    if (problems.length > 0) return;
    setBusy(true);
    try {
      onSaved(await backend().saveSupplier(draft));
    } catch (cause) {
      setErrors([errorMessage(cause)]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card space-y-4 p-5" aria-label="Fiche fournisseur">
      <h3 className="font-semibold">{draft.id ? `Modifier ${initial.name}` : "Nouveau fournisseur"}</h3>
      <div className="grid gap-4 md:grid-cols-2">
        {TEXT_FIELDS.map((field) => (
          <Field key={field.key} id={`${prefix}-${field.key}`} label={field.label} hint={field.hint}>
            <input
              id={`${prefix}-${field.key}`}
              type={field.type ?? "text"}
              value={String(draft[field.key] ?? "")}
              onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}
              className={adminInput}
              maxLength={field.max}
              required={field.key === "name"}
            />
          </Field>
        ))}
      </div>
      <Field id={`${prefix}-products`} label="Ce qu’il vend" hint="Quelques mots : sacs, chaussures, écouteurs…">
        <input
          id={`${prefix}-products`}
          value={draft.products}
          onChange={(event) => setDraft({ ...draft, products: event.target.value })}
          className={adminInput}
          maxLength={300}
        />
      </Field>
      <Field
        id={`${prefix}-terms`}
        label="Conditions"
        hint="Quantité minimum, acompte, délai de fabrication, Incoterm (EXW, FOB…)."
      >
        <textarea
          id={`${prefix}-terms`}
          value={draft.paymentTerms}
          onChange={(event) => setDraft({ ...draft, paymentTerms: event.target.value })}
          className={`${adminInput} min-h-16`}
          maxLength={300}
        />
      </Field>
      <Field id={`${prefix}-notes`} label="Notes" hint="Qualité des échantillons, retards, remarques…">
        <textarea
          id={`${prefix}-notes`}
          value={draft.notes}
          onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
          className={`${adminInput} min-h-16`}
          maxLength={1000}
        />
      </Field>
      <Toggle
        id={`${prefix}-active`}
        label="Fournisseur actif"
        checked={draft.active}
        onChange={(value) => setDraft({ ...draft, active: value })}
        hint="Un fournisseur inactif n’est plus proposé pour un nouvel achat. Son historique reste."
      />
      {errors.length > 0 ? (
        <ul className="space-y-1 text-sm text-danger" role="alert">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Enregistrement…" : "Enregistrer le fournisseur"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Fermer
        </button>
      </div>
    </form>
  );
}

function contactLine(supplier: Supplier): string {
  return [
    supplier.contactName,
    supplier.phone,
    supplier.wechat ? `WeChat ${supplier.wechat}` : "",
    supplier.email,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function SuppliersPanel() {
  const { backend } = useStore();
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [editing, setEditing] = useState<SupplierDraft | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [talking, setTalking] = useState<Supplier | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, bought] = await Promise.all([backend().listSuppliers(), backend().listPurchases()]);
      setSuppliers(list);
      setPurchases(bought);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [backend]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  function open(draft: SupplierDraft) {
    setEditing(draft);
    setFormKey((key) => key + 1);
  }

  return (
    <section className="space-y-5" aria-labelledby="fournisseurs-titre">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="fournisseurs-titre" className="text-xl font-semibold">
            Fournisseurs
          </h2>
          <p className="text-sm text-muted">
            Une fiche par fournisseur : contacts, conditions et tout ce que vous lui avez acheté. Utile quand vous
            travaillez à distance, sans voir le fournisseur.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => open(emptySupplier())}>
          Nouveau fournisseur
        </button>
      </div>

      {editing ? (
        <SupplierForm
          key={formKey}
          initial={editing}
          onSaved={(supplier) => {
            setSuppliers((list) => {
              const current = list ?? [];
              const exists = current.some((s) => s.id === supplier.id);
              const next = exists ? current.map((s) => (s.id === supplier.id ? supplier : s)) : [...current, supplier];
              return next.sort((a, b) => a.name.localeCompare(b.name, "fr"));
            });
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
        />
      ) : null}

      {talking ? <SupplierThread key={talking.id} supplier={talking} onClose={() => setTalking(null)} /> : null}

      <Feedback message={error} tone="error" />
      {suppliers === null && !error ? <p className="text-sm text-muted">Chargement…</p> : null}
      {suppliers && suppliers.length === 0 ? (
        <p className="card p-5 text-sm text-muted">Aucun fournisseur enregistré pour le moment.</p>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {(suppliers ?? []).map((supplier) => {
          const stats = supplierStats(supplier, purchases);
          return (
            <article key={supplier.id} className="card space-y-2 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{supplier.name}</h3>
                  <p className="text-xs text-muted">
                    {[supplier.city, supplier.country].filter(Boolean).join(", ")}
                    {supplier.products ? ` · ${supplier.products}` : ""}
                  </p>
                </div>
                {supplier.active ? null : <span className="badge bg-surface-alt text-muted">Inactif</span>}
              </div>
              {contactLine(supplier) ? <p className="text-sm">{contactLine(supplier)}</p> : null}
              {supplier.paymentTerms ? <p className="text-xs text-muted">Conditions : {supplier.paymentTerms}</p> : null}
              <p className="text-sm">
                {stats.purchases === 0
                  ? "Aucun achat pour le moment."
                  : `${stats.purchases} achat${stats.purchases > 1 ? "s" : ""} · ${formatUsd(stats.totalUsd)} au total${
                      stats.openPurchases > 0 ? ` · ${stats.openPurchases} en cours` : ""
                    }${stats.lastOrderedOn ? ` · dernier le ${stats.lastOrderedOn}` : ""}`}
              </p>
              <div className="flex flex-wrap gap-2">
                {supplierWhatsappLink(supplier.phone) ? (
                  <a
                    href={supplierWhatsappLink(supplier.phone) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-ghost btn-compact min-h-11"
                  >
                    WhatsApp
                  </a>
                ) : null}
                <button
                  type="button"
                  className="btn btn-ghost btn-compact min-h-11"
                  onClick={() => setTalking(supplier)}
                >
                  Échanges
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-compact min-h-11"
                  onClick={() => open({ ...supplier })}
                >
                  Modifier
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
