"use client";

import { useCallback, useEffect, useState } from "react";
import { describeChanges, describeEntry, filterEntries } from "@/lib/audit";
import type { AuditEntry } from "@/lib/store/types";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback } from "./fields";

const dateFormat = new Intl.DateTimeFormat("fr-CD", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Africa/Kinshasa",
});

/** Journal des actions de l'équipe (propriétaire seulement) : qui a changé quoi, et quand. */
export function JournalPanel() {
  const { backend, mode } = useStore();
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setEntries(await backend().listAuditLog());
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [backend]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  const visible = filterEntries(entries ?? [], query);

  return (
    <section aria-labelledby="journal-titre" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="journal-titre" className="text-xl font-semibold">
            Journal des actions
          </h2>
          <p className="text-sm text-muted">
            Qui a changé quoi, et quand (heure de Kinshasa). Le journal ne peut être ni modifié ni effacé.
          </p>
        </div>
        <div className="flex gap-2">
          <label htmlFor="recherche-journal" className="sr-only">
            Rechercher dans le journal
          </label>
          <input
            id="recherche-journal"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Personne, produit, commande…"
            className={`${adminInput} w-56`}
          />
          <button type="button" className="btn btn-ghost" onClick={() => void load()}>
            Actualiser
          </button>
        </div>
      </div>

      {error ? <Feedback message={error} tone="error" /> : null}
      {entries === null ? <p className="text-sm text-muted">Chargement…</p> : null}
      {entries && entries.length === 0 ? (
        <p className="card p-4 text-sm text-muted">
          {mode === "local"
            ? "En démonstration locale, le journal reste vide : il enregistre les actions une fois la boutique branchée sur la base."
            : "Aucune action enregistrée pour le moment."}
        </p>
      ) : null}

      <ol className="space-y-2">
        {visible.map((entry) => {
          const changes = describeChanges(entry);
          return (
            <li key={entry.id} className="card p-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">{describeEntry(entry)}</p>
                <time dateTime={entry.at} className="text-xs text-muted">
                  {entry.at ? dateFormat.format(new Date(entry.at)) : ""}
                </time>
              </div>
              {changes.length > 0 ? (
                <ul className="mt-1 space-y-0.5 font-mono text-xs text-muted">
                  {changes.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
