import { describe, expect, it } from "vitest";
import {
  NluHistory,
  isHistoryMessageVisible,
  type HistoryConversation,
  type HistoryHost,
  type HistoryMessage,
  type HistoryTransaction,
} from "../src/nlu-history.js";

const scope = { actorId: "actor", ownerId: "owner" };
const start = new Date("2026-11-18T00:00:00.000Z");
const boundary = new Date("2026-12-18T00:00:00.000Z");
const row = {
  ...scope,
  conversationId: "conversation",
  createdAt: start,
  deletedAt: null,
};

it("expires each message at 30 days even if the conversation has newer activity", () => {
  const newer = { ...row, createdAt: new Date(start.getTime() + 1) };
  expect(isHistoryMessageVisible(row, scope, "conversation", boundary)).toBe(
    false,
  );
  expect(isHistoryMessageVisible(newer, scope, "conversation", boundary)).toBe(
    true,
  );
});

it("hides deleted, future and invalid records and requires the exact scope", () => {
  expect(isHistoryMessageVisible(row, scope, "conversation", start)).toBe(true);
  expect(isHistoryMessageVisible(row, scope, "other", start)).toBe(false);
  expect(
    isHistoryMessageVisible(
      row,
      { ...scope, ownerId: "other" },
      "conversation",
      start,
    ),
  ).toBe(false);
  expect(
    isHistoryMessageVisible(
      row,
      { ...scope, actorId: "other" },
      "conversation",
      start,
    ),
  ).toBe(false);
  expect(
    isHistoryMessageVisible(
      { ...row, deletedAt: start },
      scope,
      "conversation",
      start,
    ),
  ).toBe(false);
  expect(
    isHistoryMessageVisible(
      row,
      scope,
      "conversation",
      new Date(start.getTime() - 1),
    ),
  ).toBe(false);
  expect(
    isHistoryMessageVisible(
      { ...row, createdAt: new Date(NaN) },
      scope,
      "conversation",
      start,
    ),
  ).toBe(false);
});

function fixture() {
  let now = new Date("2026-01-01T00:00:00Z");
  let active = true;
  let sequence = 0;
  const conversations: HistoryConversation[] = [];
  const messages: HistoryMessage[] = [];
  const tx: HistoryTransaction = {
    async authenticate(token) {
      return active && typeof token === "string"
        ? { userId: token, sessionId: "session" }
        : null;
    },
    async conversation(id) {
      return conversations.find((item) => item.id === id) ?? null;
    },
    async conversations(userId) {
      return conversations.filter((item) => item.userId === userId);
    },
    async messages(id) {
      return messages.filter((item) => item.conversationId === id);
    },
    async createConversation(userId, title) {
      const item = { id: `c${++sequence}`, userId, title, revision: 0 };
      conversations.push(item);
      return item;
    },
    async createMessage(userId, conversationId, text, createdAt) {
      const item = {
        id: `m${++sequence}`,
        userId,
        conversationId,
        text,
        createdAt,
      };
      messages.push(item);
      return item;
    },
    async updateTitle(id, revision, title) {
      const item = conversations.find(
        (c) => c.id === id && c.revision === revision,
      );
      if (!item) return false;
      item.title = title;
      item.revision++;
      return true;
    },
    async deleteMessage(conversationId, messageId) {
      const index = messages.findIndex(
        (m) => m.conversationId === conversationId && m.id === messageId,
      );
      if (index >= 0) messages.splice(index, 1);
    },
    async deleteConversation(id) {
      const index = conversations.findIndex((c) => c.id === id);
      if (index >= 0) conversations.splice(index, 1);
      for (let i = messages.length - 1; i >= 0; i--)
        if (messages[i].conversationId === id) messages.splice(i, 1);
    },
    async deleteAll(userId) {
      for (let i = conversations.length - 1; i >= 0; i--)
        if (conversations[i].userId === userId) conversations.splice(i, 1);
      for (let i = messages.length - 1; i >= 0; i--)
        if (messages[i].userId === userId) messages.splice(i, 1);
    },
  };
  const host: HistoryHost = {
    transaction: (operation) => operation(tx),
    now: () => now,
  };
  return {
    history: new NluHistory(host),
    messages,
    setNow: (value: string) => {
      now = new Date(value);
    },
    revoke: () => {
      active = false;
    },
  };
}

describe("private NLU history", () => {
  it("isolates accounts and sessions, validates inputs, and uses generic intent titles", async () => {
    const f = fixture();
    const made = await f.history.create(
      "alice",
      { text: "cita con persona" },
      "CREATE_EVENT",
    );
    if (!made.ok) throw new Error("creation failed");
    expect(made.value.title).toBe("Crear cita");
    const conversationId = made.value.id;
    expect(await f.history.read("bob", { conversationId })).toEqual({
      ok: false,
    });
    expect(
      await f.history.rename("bob", {
        conversationId,
        revision: 0,
        title: "x",
      }),
    ).toEqual({ ok: false });
    expect(
      await f.history.create("alice", { text: "x", role: "admin" }),
    ).toEqual({ ok: false });
    expect(
      await f.history.rename("alice", {
        conversationId,
        revision: 0,
        title: "<script>",
      }),
    ).toEqual({ ok: false });
    f.revoke();
    expect(await f.history.read("alice", { conversationId })).toEqual({
      ok: false,
    });
  });

  it("expires each message at exactly 30 days without extending it on rename or append", async () => {
    const f = fixture();
    const made = await f.history.create("alice", { text: "primero" });
    if (!made.ok) throw new Error("creation failed");
    const conversationId = made.value.id;
    f.setNow("2026-01-30T00:00:00Z");
    expect(
      (
        await f.history.append("alice", {
          conversationId,
          revision: 0,
          text: "segundo",
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await f.history.rename("alice", {
          conversationId,
          revision: 0,
          title: "Personal",
        })
      ).ok,
    ).toBe(true);
    expect(
      await f.history.append("alice", {
        conversationId,
        revision: 0,
        text: "stale",
      }),
    ).toEqual({ ok: false });
    f.setNow("2026-01-31T00:00:00Z");
    const read = await f.history.read("alice", { conversationId });
    expect(
      read.ok && read.value.messages.map((message) => message.text),
    ).toEqual(["segundo"]);
    expect(read.ok && read.value.conversation.title).toBe("Personal");
    f.setNow("2026-03-01T00:00:00Z");
    expect(await f.history.read("alice", { conversationId })).toEqual({
      ok: false,
    });
    expect(await f.history.list("alice")).toEqual({ ok: true, value: [] });
    expect(
      await f.history.append("alice", {
        conversationId,
        revision: 1,
        text: "resurrect",
      }),
    ).toEqual({ ok: false });
  });

  it("deletes individual messages, conversations, and only the requesting user's history", async () => {
    const f = fixture();
    const a = await f.history.create("alice", { text: "uno" });
    const b = await f.history.create("bob", { text: "dos" });
    if (!a.ok || !b.ok) throw new Error("creation failed");
    const messageId = f.messages.find((m) => m.userId === "alice")!.id;
    expect(
      await f.history.removeMessage("bob", {
        conversationId: a.value.id,
        revision: 0,
        messageId,
      }),
    ).toEqual({ ok: false });
    expect(
      (
        await f.history.removeMessage("alice", {
          conversationId: a.value.id,
          revision: 0,
          messageId,
        })
      ).ok,
    ).toBe(true);
    expect(
      await f.history.read("alice", { conversationId: a.value.id }),
    ).toEqual({ ok: false });
    expect(
      (
        await f.history.removeConversation("alice", {
          conversationId: a.value.id,
          revision: 0,
        })
      ).ok,
    ).toBe(true);
    await f.history.create("alice", { text: "tres" });
    expect((await f.history.removeAll("alice")).ok).toBe(true);
    expect(
      (await f.history.read("bob", { conversationId: b.value.id })).ok,
    ).toBe(true);
    expect(f.messages.every((m) => m.userId === "bob")).toBe(true);
  });
});
