"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CHAT_POLL_MS,
  customerWhatsappLink,
  formatChatTime,
  sortThreads,
  unreadTotal,
  validateChatBody,
  type ChatMessage,
  type ChatThread,
} from "@/lib/chat";
import { useStore } from "@/lib/store-context";
import { adminInput, errorMessage } from "./fields";

/**
 * Discussions des clients avec la boutique. L'équipe lit et répond ici ; le client
 * voit la réponse dans la bulle « Aide et discussion » du site.
 */
export function ChatPanel() {
  const { backend } = useStore();
  const [threads, setThreads] = useState<ChatThread[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const loadThreads = useCallback(async () => {
    try {
      setThreads(sortThreads(await backend().listChatThreads()));
    } catch (cause) {
      setFailure(errorMessage(cause));
    }
  }, [backend]);

  const loadMessages = useCallback(
    async (threadId: string) => {
      try {
        setMessages(await backend().listChatMessages(threadId));
      } catch (cause) {
        setFailure(errorMessage(cause));
      }
    },
    [backend],
  );

  useEffect(() => {
    queueMicrotask(() => void loadThreads());
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void loadThreads();
    }, CHAT_POLL_MS);
    return () => window.clearInterval(timer);
  }, [loadThreads]);

  useEffect(() => {
    if (!selected) return;
    queueMicrotask(() => void loadMessages(selected).then(loadThreads));
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadMessages(selected);
    }, CHAT_POLL_MS);
    return () => window.clearInterval(timer);
  }, [selected, loadMessages, loadThreads]);

  async function reply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const problem = validateChatBody(body);
    setFailure(problem);
    if (problem) return;
    setBusy(true);
    try {
      const message = await backend().replyChat(selected, body);
      setMessages((current) => [...current, message]);
      setBody("");
      await loadThreads();
    } catch (cause) {
      setFailure(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(thread: ChatThread) {
    setFailure(null);
    try {
      await backend().setChatStatus(thread.id, thread.status === "open" ? "closed" : "open");
      await loadThreads();
    } catch (cause) {
      setFailure(errorMessage(cause));
    }
  }

  const current = threads?.find((thread) => thread.id === selected) ?? null;
  const whatsapp = current ? customerWhatsappLink(current.customerPhone) : null;

  return (
    <section aria-labelledby="discussions-titre" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="discussions-titre" className="text-lg font-semibold">
          Discussions avec les clients
        </h2>
        {threads ? (
          <p className="text-sm text-muted">
            {unreadTotal(threads) === 0 ? "Aucun message non lu" : `${unreadTotal(threads)} message(s) non lu(s)`}
          </p>
        ) : null}
      </div>
      <p className="text-sm text-muted">
        Les clients écrivent depuis la bulle « Aide et discussion » du site. Votre réponse s’affiche chez eux
        quand leur page est ouverte.
      </p>

      {failure ? (
        <p role="alert" className="rounded-xl bg-surface-alt px-3 py-2 text-sm text-danger">
          {failure}
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <ul aria-label="Discussions" className="space-y-2">
          {threads === null ? <li className="text-sm text-muted">Chargement…</li> : null}
          {threads?.length === 0 ? <li className="text-sm text-muted">Aucune discussion pour le moment.</li> : null}
          {threads?.map((thread) => (
            <li key={thread.id}>
              <button
                type="button"
                aria-pressed={thread.id === selected}
                onClick={() => setSelected(thread.id)}
                className={`w-full min-h-11 rounded-2xl border px-3 py-2 text-left text-sm ${
                  thread.id === selected ? "border-accent bg-accent-soft" : "border-line hover:bg-surface-alt"
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{thread.customerName}</span>
                  {thread.shopUnread > 0 ? (
                    <span className="rounded-full bg-accent px-2 text-xs text-white">
                      {thread.shopUnread}
                      <span className="sr-only"> non lu(s)</span>
                    </span>
                  ) : null}
                </span>
                <span className="block truncate text-xs text-muted">{thread.lastPreview}</span>
                <span className="block text-xs text-muted">
                  {formatChatTime(thread.lastMessageAt)}
                  {thread.status === "closed" ? " · fermée" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>

        {current ? (
          <div className="panel-opaque flex min-h-0 flex-col rounded-3xl border border-line">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
              <div>
                <p className="font-semibold">{current.customerName}</p>
                <p className="text-xs text-muted">{current.customerPhone}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {whatsapp ? (
                  <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="btn min-h-11 px-3 text-sm">
                    WhatsApp
                  </a>
                ) : null}
                <button type="button" className="btn min-h-11 px-3 text-sm" onClick={() => toggleStatus(current)}>
                  {current.status === "open" ? "Fermer la discussion" : "Rouvrir"}
                </button>
              </div>
            </header>
            <ol
              aria-label={`Messages de ${current.customerName}`}
              className="flex max-h-96 flex-col gap-2 overflow-y-auto px-4 py-3"
            >
              {messages.map((message) => (
                <li
                  key={message.id}
                  className={
                    message.sender === "shop"
                      ? "ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-accent px-3 py-2 text-sm text-white"
                      : "max-w-[85%] rounded-2xl rounded-bl-sm bg-surface-alt px-3 py-2 text-sm"
                  }
                >
                  <span className="sr-only">{message.sender === "shop" ? "La boutique : " : "Le client : "}</span>
                  <span className="whitespace-pre-wrap">{message.body}</span>
                  <span className="mt-1 block text-[0.7rem] opacity-75">{formatChatTime(message.createdAt)}</span>
                </li>
              ))}
            </ol>
            <form onSubmit={reply} className="flex gap-2 border-t border-line p-3">
              <label htmlFor="reponse-client" className="sr-only">
                Votre réponse à {current.customerName}
              </label>
              <textarea
                id="reponse-client"
                rows={2}
                className={`${adminInput} min-w-0 flex-1`}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder="Votre réponse…"
              />
              <button type="submit" className="btn btn-primary min-h-11 px-4" disabled={busy || !body.trim()}>
                {busy ? "Envoi…" : "Répondre"}
              </button>
            </form>
          </div>
        ) : (
          <p className="text-sm text-muted">Choisissez une discussion pour la lire et répondre.</p>
        )}
      </div>
    </section>
  );
}
