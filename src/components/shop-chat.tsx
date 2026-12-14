"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  CHAT_POLL_MS,
  formatChatTime,
  readChatToken,
  validateChatBody,
  validateChatStart,
  writeChatToken,
  type ChatStartErrors,
  type CustomerChat,
} from "@/lib/chat";
import { useStore } from "@/lib/store-context";
import { StoreError } from "@/lib/store";

const inputClass =
  "w-full rounded-2xl border border-line bg-surface-solid px-3 py-2 text-sm outline-none focus:border-accent";

function storage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function errorText(cause: unknown): string {
  return cause instanceof StoreError || cause instanceof Error
    ? cause.message
    : "Le message n’est pas parti. Vérifiez votre connexion et réessayez.";
}

/**
 * Discussion du client avec une personne de la boutique. Le jeton de la
 * discussion reste dans ce navigateur : c'est lui qui permet de la retrouver.
 */
export function ShopChat({ active }: { active: boolean }) {
  const { backend, mode } = useStore();
  const [token, setToken] = useState<string | null>(null);
  const [chat, setChat] = useState<CustomerChat | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [body, setBody] = useState("");
  const [errors, setErrors] = useState<ChatStartErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);

  const load = useCallback(
    async (current: string) => {
      try {
        const found = await backend().customerChat(current);
        if (found) {
          setChat(found);
        } else {
          // Discussion inconnue (jeton périmé) : on en propose une nouvelle.
          writeChatToken(storage(), null);
          setToken(null);
          setChat(null);
        }
      } catch {
        // Hors-ligne : on garde l'affichage actuel et on réessaiera.
      }
    },
    [backend],
  );

  useEffect(() => {
    queueMicrotask(() => {
      const saved = readChatToken(storage());
      setToken(saved);
      if (saved) {
        void load(saved).finally(() => setLoading(false));
      } else {
        setLoading(false);
      }
    });
  }, [load]);

  // Rafraîchit la discussion tant que le panneau est ouvert et la page visible.
  useEffect(() => {
    if (!active || !token) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(token);
    }, CHAT_POLL_MS);
    return () => window.clearInterval(timer);
  }, [active, token, load]);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [chat?.messages.length]);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = validateChatStart({ name, phone, body });
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      const opened = await backend().openChat({ name, phone, body });
      writeChatToken(storage(), opened.token);
      setToken(opened.token);
      setChat({ thread: opened.thread, messages: opened.messages });
      setBody("");
    } catch (cause) {
      setFailure(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const problem = validateChatBody(body);
    setFailure(problem);
    if (problem) return;
    setBusy(true);
    try {
      const message = await backend().customerSendChat(token, body);
      setChat((current) => (current ? { ...current, messages: [...current.messages, message] } : current));
      setBody("");
    } catch (cause) {
      setFailure(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  function forget() {
    writeChatToken(storage(), null);
    setToken(null);
    setChat(null);
    setFailure(null);
  }

  const demoNote =
    mode === "local" ? (
      <p className="rounded-xl bg-accent-soft px-3 py-2 text-xs text-accent">
        Démonstration : les messages restent dans ce navigateur et la réponse se fait depuis l’administration.
      </p>
    ) : null;

  if (loading) {
    return <p className="px-4 py-3 text-sm text-muted">Chargement de la discussion…</p>;
  }

  if (!token || !chat) {
    return (
      <form onSubmit={start} className="flex flex-col gap-3 overflow-y-auto px-4 py-3" noValidate>
        <p className="text-sm">
          Écrivez à la boutique : une personne de l’équipe vous répond ici, aux heures d’ouverture.
        </p>
        {demoNote}
        <div className="space-y-1">
          <label htmlFor="chat-nom" className="text-xs font-medium">
            Votre nom
          </label>
          <input
            id="chat-nom"
            className={inputClass}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? "chat-nom-erreur" : undefined}
          />
          {errors.name ? (
            <p id="chat-nom-erreur" className="text-xs text-danger">
              {errors.name}
            </p>
          ) : null}
        </div>
        <div className="space-y-1">
          <label htmlFor="chat-telephone" className="text-xs font-medium">
            Votre téléphone
          </label>
          <input
            id="chat-telephone"
            type="tel"
            className={inputClass}
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            autoComplete="tel"
            placeholder="+243 …"
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? "chat-telephone-erreur" : undefined}
          />
          {errors.phone ? (
            <p id="chat-telephone-erreur" className="text-xs text-danger">
              {errors.phone}
            </p>
          ) : null}
        </div>
        <div className="space-y-1">
          <label htmlFor="chat-premier-message" className="text-xs font-medium">
            Votre message
          </label>
          <textarea
            id="chat-premier-message"
            className={inputClass}
            rows={3}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            aria-invalid={Boolean(errors.body)}
            aria-describedby={errors.body ? "chat-message-erreur" : undefined}
          />
          {errors.body ? (
            <p id="chat-message-erreur" className="text-xs text-danger">
              {errors.body}
            </p>
          ) : null}
        </div>
        {failure ? (
          <p role="alert" className="text-xs text-danger">
            {failure}
          </p>
        ) : null}
        <button type="submit" className="btn btn-primary min-h-11" disabled={busy}>
          {busy ? "Envoi…" : "Écrire à la boutique"}
        </button>
      </form>
    );
  }

  return (
    <div className="flex min-h-0 flex-col">
      <div className="px-4 pt-3">{demoNote}</div>
      <ol
        ref={listRef}
        aria-label="Discussion avec la boutique"
        aria-live="polite"
        className="flex max-h-72 min-h-0 flex-col gap-2 overflow-y-auto px-4 py-3 sm:max-h-80"
      >
        {chat.messages.map((message) => (
          <li
            key={message.id}
            className={
              message.sender === "customer"
                ? "ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-accent px-3 py-2 text-sm text-white"
                : "max-w-[90%] rounded-2xl rounded-bl-sm bg-surface-alt px-3 py-2 text-sm"
            }
          >
            <span className="sr-only">{message.sender === "customer" ? "Vous : " : "La boutique : "}</span>
            <span className="whitespace-pre-wrap">{message.body}</span>
            <span className="mt-1 block text-[0.7rem] opacity-75">{formatChatTime(message.createdAt)}</span>
          </li>
        ))}
      </ol>
      {chat.messages.every((message) => message.sender === "customer") ? (
        <p className="px-4 text-xs text-muted">La boutique n’a pas encore répondu. Sa réponse s’affichera ici.</p>
      ) : null}
      <form onSubmit={send} className="flex flex-col gap-2 border-t border-line p-3">
        {failure ? (
          <p role="alert" className="text-xs text-danger">
            {failure}
          </p>
        ) : null}
        <div className="flex gap-2">
          <label htmlFor="chat-message" className="sr-only">
            Votre message à la boutique
          </label>
          <input
            id="chat-message"
            className={`${inputClass} min-w-0 flex-1`}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Écrire à la boutique…"
            autoComplete="off"
          />
          <button type="submit" className="btn btn-primary min-h-11 px-4" disabled={busy || !body.trim()}>
            {busy ? "Envoi…" : "Envoyer"}
          </button>
        </div>
        <button type="button" className="self-start text-xs text-muted underline" onClick={forget}>
          Commencer une nouvelle discussion
        </button>
      </form>
    </div>
  );
}
