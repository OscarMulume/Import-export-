import { describe, expect, it } from "vitest";
import {
  customerWhatsappLink,
  readChatToken,
  sortThreads,
  unreadTotal,
  validateChatBody,
  validateChatStart,
  writeChatToken,
  type ChatThread,
} from "./chat";
import { createLocalBackend, type KeyValueStorage } from "./store/local-backend";

function memoryStorage(): KeyValueStorage & { removeItem: (key: string) => void } {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function thread(fields: Partial<ChatThread>): ChatThread {
  return {
    id: "t",
    customerName: "Client",
    customerPhone: "+243 810 000 001",
    status: "open",
    shopUnread: 0,
    customerUnread: 0,
    lastMessageAt: "2026-12-14T10:00:00Z",
    lastPreview: "",
    createdAt: "2026-12-14T10:00:00Z",
    ...fields,
  };
}

describe("chat client ↔ boutique", () => {
  it("vérifie le nom, le téléphone et le message", () => {
    expect(validateChatStart({ name: "A", phone: "12", body: " " })).toEqual({
      name: "Indiquez votre nom (2 caractères minimum).",
      phone: "Indiquez un numéro de téléphone valide.",
      body: "Écrivez votre message.",
    });
    expect(validateChatStart({ name: "Mado", phone: "+243 810 000 001", body: "Bonjour" })).toEqual({});
    expect(validateChatBody("x".repeat(1001))).toMatch(/1000/);
  });

  it("classe les discussions ouvertes d’abord et compte les non-lus", () => {
    const sorted = sortThreads([
      thread({ id: "ancienne", lastMessageAt: "2026-12-13T10:00:00Z", shopUnread: 2 }),
      thread({ id: "fermee", status: "closed", lastMessageAt: "2026-12-14T12:00:00Z" }),
      thread({ id: "recente", lastMessageAt: "2026-12-14T11:00:00Z", shopUnread: 1 }),
    ]);
    expect(sorted.map((t) => t.id)).toEqual(["recente", "ancienne", "fermee"]);
    expect(unreadTotal(sorted)).toBe(3);
  });

  it("ajoute +243 aux numéros locaux pour WhatsApp", () => {
    expect(customerWhatsappLink("081 000 0001")).toBe("https://wa.me/243810000001");
    expect(customerWhatsappLink("+243 810 000 001")).toBe("https://wa.me/243810000001");
    expect(customerWhatsappLink("12")).toBeNull();
  });

  it("garde le jeton de discussion dans le navigateur et refuse un jeton mal formé", () => {
    const storage = memoryStorage();
    expect(readChatToken(storage)).toBeNull();
    writeChatToken(storage, "a".repeat(48));
    expect(readChatToken(storage)).toBe("a".repeat(48));
    storage.setItem("ie.chat-token.v1", "<script>");
    expect(readChatToken(storage)).toBeNull();
    writeChatToken(storage, null);
    expect(readChatToken(storage)).toBeNull();
  });

  it("démonstration locale : le client écrit, la boutique lit et répond, le client voit la réponse", async () => {
    let tick = 0;
    const store = createLocalBackend(memoryStorage(), {
      now: () => new Date(Date.UTC(2026, 11, 14, 10, 0, tick++)),
      random: Math.random,
    });
    await expect(store.openChat({ name: "M", phone: "1", body: "" })).rejects.toThrow();

    const opened = await store.openChat({ name: "Mado", phone: "081 000 0001", body: "Avez-vous des sacs ?" });
    expect(opened.token).toMatch(/^[a-f0-9]{48}$/);
    expect(opened.messages).toHaveLength(1);
    expect(opened.thread).not.toHaveProperty("token");

    await store.customerSendChat(opened.token, "En noir de préférence.");
    const [listed] = await store.listChatThreads();
    expect(listed.shopUnread).toBe(2);
    expect(listed).not.toHaveProperty("token");

    const seen = await store.listChatMessages(listed.id);
    expect(seen.map((m) => m.sender)).toEqual(["customer", "customer"]);
    expect((await store.listChatThreads())[0].shopUnread).toBe(0);

    await store.replyChat(listed.id, "Oui, 12 sacs noirs en stock.");
    const view = await store.customerChat(opened.token);
    expect(view?.messages.at(-1)).toMatchObject({ sender: "shop", body: "Oui, 12 sacs noirs en stock." });
    expect(view?.thread.customerUnread).toBe(0);

    await store.setChatStatus(listed.id, "closed");
    expect((await store.listChatThreads())[0].status).toBe("closed");
    await store.customerSendChat(opened.token, "Merci !");
    expect((await store.listChatThreads())[0].status).toBe("open");

    expect(await store.customerChat("f".repeat(48))).toBeNull();
    await expect(store.customerSendChat("f".repeat(48), "Bonjour")).rejects.toThrow(/introuvable/);
  });
});
