"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { formatDualPrice } from "@/lib/money";
import { describePromo, normalizeCode, type PromoCode, type PromoDraft } from "@/lib/promo-codes";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback, Field, Toggle } from "./fields";

const empty: PromoDraft = {
  code: "",
  kind: "percent",
  percent: 10,
  amount: null,
  minSubtotalUsd: 0,
  startsAt: null,
  endsAt: null,
  maxUses: null,
  active: true,
  note: "",
};

const dateFormat = new Intl.DateTimeFormat("fr-CD", { dateStyle: "short", timeZone: "Africa/Kinshasa" });

/** « 2026-12-31 » (champ date) vers une date ISO à minuit, heure de Kinshasa. */
function fromDateInput(value: string): string | null {
  return value ? new Date(`${value}T00:00:00+01:00`).toISOString() : null;
}

function toDateInput(value: string | null): string {
  if (!value) return "";
  return new Date(new Date(value).getTime() + 3600_000).toISOString().slice(0, 10);
}

function status(promo: PromoCode, now = new Date()): string {
  if (!promo.active) return "Éteint";
  if (promo.startsAt && new Date(promo.startsAt) > now) return "Pas encore commencé";
  if (promo.endsAt && new Date(promo.endsAt) <= now) return "Expiré";
  if (promo.maxUses !== null && promo.uses >= promo.maxUses) return "Épuisé";
  return "Actif";
}

/** Codes promo : créés par l'équipe, vérifiés et comptés par la base à chaque commande. */
export function PromoCodesPanel() {
  const { backend } = useStore();
  const [codes, setCodes] = useState<PromoCode[] | null>(null);
  const [draft, setDraft] = useState<PromoDraft>(empty);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; tone: "ok" | "error" } | null>(null);

  const load = useCallback(async () => {
    try {
      setCodes(await backend().listPromoCodes());
    } catch (cause) {
      setFeedback({ message: errorMessage(cause), tone: "error" });
    }
  }, [backend]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const saved = await backend().savePromoCode({ ...draft, code: normalizeCode(draft.code) });
      setFeedback({ message: `Code ${saved.code} enregistré.`, tone: "ok" });
      setDraft(empty);
      setEditing(false);
      await load();
    } catch (cause) {
      setFeedback({ message: errorMessage(cause), tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function remove(code: string) {
    if (!window.confirm(`Supprimer le code ${code} ? Les commandes déjà passées gardent leur réduction.`)) return;
    try {
      await backend().deletePromoCode(code);
      await load();
    } catch (cause) {
      setFeedback({ message: errorMessage(cause), tone: "error" });
    }
  }

  return (
    <section aria-labelledby="promo-titre" className="space-y-4">
      <div>
        <h2 id="promo-titre" className="text-xl font-semibold">
          Codes promo
        </h2>
        <p className="text-sm text-muted">
          La réduction porte sur les articles, jamais sur la livraison. La base la recalcule à chaque commande et compte
          les utilisations ; une commande annulée rend la sienne.
        </p>
      </div>

      <form onSubmit={save} className="card grid gap-3 p-4 sm:grid-cols-2">
        <Field id="promo-code" label="Code" hint="3 à 20 caractères : lettres, chiffres ou tiret.">
          <input
            id="promo-code"
            value={draft.code}
            disabled={editing}
            maxLength={20}
            onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })}
            className={`${adminInput} uppercase`}
          />
        </Field>
        <Field id="promo-type" label="Type de réduction">
          <select
            id="promo-type"
            value={draft.kind}
            onChange={(e) =>
              setDraft(
                e.target.value === "amount"
                  ? { ...draft, kind: "amount", percent: null, amount: draft.amount ?? { usd: 0, cdf: 0 } }
                  : { ...draft, kind: "percent", amount: null, percent: draft.percent ?? 10 },
              )
            }
            className={adminInput}
          >
            <option value="percent">Pourcentage</option>
            <option value="amount">Montant fixe</option>
          </select>
        </Field>
        {draft.kind === "percent" ? (
          <Field id="promo-pourcent" label="Pourcentage (1 à 90)">
            <input
              id="promo-pourcent"
              type="number"
              min={1}
              max={90}
              value={draft.percent ?? ""}
              onChange={(e) => setDraft({ ...draft, percent: Math.floor(Number(e.target.value)) })}
              className={adminInput}
            />
          </Field>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Field id="promo-usd" label="Réduction en USD">
              <input
                id="promo-usd"
                type="number"
                min={0}
                step="0.01"
                value={draft.amount?.usd ?? ""}
                onChange={(e) => setDraft({ ...draft, amount: { usd: Number(e.target.value), cdf: draft.amount?.cdf ?? 0 } })}
                className={adminInput}
              />
            </Field>
            <Field id="promo-cdf" label="Réduction en FC">
              <input
                id="promo-cdf"
                type="number"
                min={0}
                step="1"
                value={draft.amount?.cdf ?? ""}
                onChange={(e) => setDraft({ ...draft, amount: { usd: draft.amount?.usd ?? 0, cdf: Math.floor(Number(e.target.value)) } })}
                className={adminInput}
              />
            </Field>
          </div>
        )}
        <Field id="promo-min" label="Minimum d’articles (USD)" hint="0 pour aucun minimum.">
          <input
            id="promo-min"
            type="number"
            min={0}
            step="0.01"
            value={draft.minSubtotalUsd}
            onChange={(e) => setDraft({ ...draft, minSubtotalUsd: Number(e.target.value) })}
            className={adminInput}
          />
        </Field>
        <Field id="promo-debut" label="Début (facultatif)">
          <input
            id="promo-debut"
            type="date"
            value={toDateInput(draft.startsAt)}
            onChange={(e) => setDraft({ ...draft, startsAt: fromDateInput(e.target.value) })}
            className={adminInput}
          />
        </Field>
        <Field id="promo-fin" label="Fin (facultatif)" hint="Le code s’arrête à minuit ce jour-là, heure de Kinshasa.">
          <input
            id="promo-fin"
            type="date"
            value={toDateInput(draft.endsAt)}
            onChange={(e) => setDraft({ ...draft, endsAt: fromDateInput(e.target.value) })}
            className={adminInput}
          />
        </Field>
        <Field id="promo-max" label="Nombre d’utilisations (facultatif)" hint="Vide pour sans limite.">
          <input
            id="promo-max"
            type="number"
            min={1}
            value={draft.maxUses ?? ""}
            onChange={(e) => setDraft({ ...draft, maxUses: e.target.value ? Math.floor(Number(e.target.value)) : null })}
            className={adminInput}
          />
        </Field>
        <Field id="promo-note" label="Note pour l’équipe (facultatif)">
          <input id="promo-note" value={draft.note} maxLength={200} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={adminInput} />
        </Field>
        <div className="sm:col-span-2">
          <Toggle id="promo-actif" label="Code actif" checked={draft.active} onChange={(active) => setDraft({ ...draft, active })} />
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {editing ? "Enregistrer les changements" : "Créer le code"}
          </button>
          {editing ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setDraft(empty);
                setEditing(false);
              }}
            >
              Annuler
            </button>
          ) : null}
        </div>
        <div className="sm:col-span-2">
          <Feedback message={feedback?.message ?? null} tone={feedback?.tone ?? "ok"} />
        </div>
      </form>

      {codes && codes.length === 0 ? <p className="text-sm text-muted">Aucun code pour l’instant.</p> : null}
      <ul className="space-y-2">
        {(codes ?? []).map((promo) => (
          <li key={promo.code} className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <div>
              <p className="font-mono text-base font-semibold">{promo.code}</p>
              <p className="text-muted">
                {describePromo(promo, formatDualPrice)}
                {promo.minSubtotalUsd > 0 ? `, dès ${promo.minSubtotalUsd} $ d’articles` : ""}
                {promo.endsAt ? `, jusqu’au ${dateFormat.format(new Date(new Date(promo.endsAt).getTime() - 1))}` : ""}
              </p>
              <p className="text-xs text-muted">
                {status(promo)} · utilisé {promo.uses} fois{promo.maxUses !== null ? ` sur ${promo.maxUses}` : ""}
                {promo.note ? ` · ${promo.note}` : ""}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-ghost btn-compact"
                onClick={() => {
                  const { uses: _uses, ...rest } = promo;
                  void _uses;
                  setDraft(rest);
                  setEditing(true);
                }}
              >
                Modifier
              </button>
              <button type="button" className="btn btn-ghost btn-compact text-danger" onClick={() => void remove(promo.code)}>
                Supprimer
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
