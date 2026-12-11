"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { TeamMember } from "@/lib/store/types";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback, Field } from "./fields";

/** Équipe : réservé au propriétaire. Chaque membre doit confirmer son adresse e-mail. */
export function TeamPanel() {
  const { backend } = useStore();
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  const load = useCallback(async () => {
    try {
      setTeam(await backend().listTeam());
    } catch (cause) {
      setMessage({ text: errorMessage(cause), tone: "error" });
    }
  }, [backend]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  async function handleAdd(event: FormEvent) {
    event.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setMessage({ text: "Cette adresse e-mail n’est pas valide.", tone: "error" });
      return;
    }
    setBusy(true);
    try {
      setTeam(await backend().addTeamMember(email));
      setMessage({
        text: `${email.trim().toLowerCase()} peut maintenant se connecter, après avoir confirmé son adresse.`,
        tone: "ok",
      });
      setEmail("");
    } catch (cause) {
      setMessage({ text: errorMessage(cause), tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(member: TeamMember) {
    if (!window.confirm(`Retirer l’accès de ${member.email} à l’administration ?`)) return;
    setBusy(true);
    try {
      setTeam(await backend().removeTeamMember(member.email));
      setMessage({ text: `${member.email} n’a plus accès à l’administration.`, tone: "ok" });
    } catch (cause) {
      setMessage({ text: errorMessage(cause), tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4" aria-labelledby="equipe-titre">
      <div>
        <h2 id="equipe-titre" className="text-xl font-semibold">
          Équipe
        </h2>
        <p className="text-sm text-muted">
          Vous êtes le propriétaire. Les personnes ajoutées ici gèrent les commandes, le stock et les achats ;
          seul le propriétaire gère l’équipe et le paiement en ligne. Chacune se connecte avec son compte
          Google ou un lien reçu par e-mail.
        </p>
      </div>

      <ul className="card divide-y divide-line">
        {team.map((member) => (
          <li key={member.email} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="space-y-1">
              <p className="font-medium">{member.email}</p>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="badge border border-line bg-surface-solid">
                  {member.role === "owner" ? "Propriétaire" : "Administrateur"}
                </span>
                <span className={`badge ${member.confirmed ? "bg-success/15 text-success" : "bg-warning/10 text-warning"}`}>
                  {member.confirmed ? "Adresse confirmée" : "Adresse pas encore confirmée"}
                </span>
              </div>
            </div>
            {member.role === "admin" ? (
              <button
                type="button"
                className="btn btn-ghost btn-compact"
                onClick={() => void handleRemove(member)}
                disabled={busy}
              >
                Retirer l’accès
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      <form onSubmit={handleAdd} className="card flex flex-wrap items-end gap-3 p-5" aria-label="Ajouter un administrateur">
        <div className="min-w-64 flex-1">
          <Field id="equipe-email" label="Adresse e-mail à autoriser">
            <input
              id="equipe-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={adminInput}
              required
            />
          </Field>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Ajouter
        </button>
      </form>
      {message ? <Feedback message={message.text} tone={message.tone} /> : null}
    </section>
  );
}
