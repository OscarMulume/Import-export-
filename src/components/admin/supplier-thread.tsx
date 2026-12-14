"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  SUPPLIER_CHANNELS,
  supplierChannelLabel,
  supplierWhatsappLink,
  validateSupplierMessage,
  type Supplier,
  type SupplierChannel,
  type SupplierMessage,
} from "@/lib/purchases";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage, Feedback, Field } from "./fields";

function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("fr-CD", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Kinshasa" });
}

/**
 * Échanges avec un fournisseur. Rien n'est envoyé depuis cet écran : on ouvre WhatsApp
 * avec le texte prêt, et on garde ici une trace de ce qui a été écrit ou reçu.
 */
export function SupplierThread({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const { backend } = useStore();
  const [messages, setMessages] = useState<SupplierMessage[] | null>(null);
  const [direction, setDirection] = useState<"out" | "in">("out");
  const [channel, setChannel] = useState<SupplierChannel>(supplier.phone ? "whatsapp" : "other");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const whatsapp = supplierWhatsappLink(supplier.phone, direction === "out" ? body.trim() : "");
  const prefix = `echange-${supplier.id}`;

  const load = useCallback(async () => {
    try {
      setMessages(await backend().listSupplierMessages(supplier.id));
    } catch (cause) {
      setMessage({ text: errorMessage(cause), tone: "error" });
      setMessages([]);
    }
  }, [backend, supplier.id]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  async function record(): Promise<boolean> {
    const draft = { supplierId: supplier.id, direction, channel, body };
    const problems = validateSupplierMessage(draft);
    if (problems.length > 0) {
      setMessage({ text: problems[0], tone: "error" });
      return false;
    }
    setBusy(true);
    setMessage(null);
    try {
      const saved = await backend().addSupplierMessage(draft);
      setMessages((list) => [...(list ?? []), saved]);
      setBody("");
      return true;
    } catch (cause) {
      setMessage({ text: errorMessage(cause), tone: "error" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (await record()) setMessage({ text: "Noté dans le journal.", tone: "ok" });
  }

  async function handleWhatsapp() {
    const link = whatsapp;
    if (!link) return;
    // Ouvert avant l'enregistrement pour que le navigateur n'y voie pas une fenêtre surgissante.
    window.open(link, "_blank", "noopener,noreferrer");
    if (await record()) {
      setMessage({ text: "WhatsApp ouvert avec votre texte. Envoyez-le là-bas ; il est noté ici.", tone: "ok" });
    }
  }

  return (
    <section className="card space-y-4 p-5" aria-label={`Échanges avec ${supplier.name}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">Échanges avec {supplier.name}</h3>
          <p className="text-xs text-muted">
            Journal de vos échanges. Rien n’est envoyé d’ici : le bouton WhatsApp ouvre l’application avec votre
            texte. L’envoi direct viendra avec la messagerie intégrée.
          </p>
        </div>
        <button type="button" className="btn btn-ghost btn-compact min-h-11" onClick={onClose}>
          Fermer
        </button>
      </div>

      {messages === null ? <p className="text-sm text-muted">Chargement…</p> : null}
      {messages && messages.length === 0 ? <p className="text-sm text-muted">Aucun échange noté.</p> : null}
      {messages && messages.length > 0 ? (
        <ol className="max-h-80 space-y-2 overflow-y-auto" aria-label="Messages">
          {messages.map((m) => (
            <li
              key={m.id}
              className={`max-w-[85%] rounded-2xl p-3 text-sm ${
                m.direction === "out" ? "ml-auto bg-accent-soft" : "mr-auto bg-surface-alt"
              }`}
            >
              <p className="whitespace-pre-wrap">{m.body}</p>
              <p className="mt-1 text-[11px] text-muted">
                {m.direction === "out" ? "Écrit par la boutique" : "Reçu du fournisseur"} ·{" "}
                {supplierChannelLabel(m.channel)} · {when(m.createdAt)}
              </p>
            </li>
          ))}
        </ol>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-3" aria-label="Noter un échange">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={`${prefix}-sens`} label="Sens">
            <select
              id={`${prefix}-sens`}
              value={direction}
              onChange={(event) => setDirection(event.target.value === "in" ? "in" : "out")}
              className={adminInput}
            >
              <option value="out">Écrit par la boutique</option>
              <option value="in">Reçu du fournisseur</option>
            </select>
          </Field>
          <Field id={`${prefix}-canal`} label="Par">
            <select
              id={`${prefix}-canal`}
              value={channel}
              onChange={(event) => setChannel(event.target.value as SupplierChannel)}
              className={adminInput}
            >
              {SUPPLIER_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {supplierChannelLabel(c)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field id={`${prefix}-texte`} label="Message">
          <textarea
            id={`${prefix}-texte`}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            className={`${adminInput} min-h-20`}
            maxLength={4000}
          />
        </Field>
        <Feedback message={message?.text ?? null} tone={message?.tone ?? "ok"} />
        <div className="flex flex-wrap gap-3">
          {direction === "out" && channel === "whatsapp" && whatsapp ? (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleWhatsapp()}>
              Ouvrir dans WhatsApp et noter
            </button>
          ) : null}
          <button type="submit" className="btn btn-ghost" disabled={busy}>
            Noter dans le journal
          </button>
        </div>
        {channel === "whatsapp" && !supplierWhatsappLink(supplier.phone) ? (
          <p className="text-xs text-muted">Ajoutez le numéro WhatsApp du fournisseur à sa fiche pour l’ouvrir d’ici.</p>
        ) : null}
      </form>
    </section>
  );
}
