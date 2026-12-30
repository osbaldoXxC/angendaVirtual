import { randomUUID } from "node:crypto";
import { it, expect } from "vitest";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import {
  listPrivateHistory,
  recordPrivateHistoryTurn,
  readPrivateHistory,
} from "../src/nlu-history.js";

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "keeps the ten most recently messaged chats and restores ordered turns without renewing history on read",
  async () => {
    await withSyntheticCustody(async (db) => {
      const actorId = randomUUID(),
        clock = () => new Date();
      const session = await db.$transaction(async (tx) => {
        await tx.user.create({ data: { id: actorId } });
        return issueAuthenticatedSession(tx, actorId, null, clock());
      });
      try {
        if (session.status !== "issued")
          throw Error("Synthetic session unavailable");
        const scope = {
          actorId,
          ownerId: actorId,
          linkRevision: null,
          sessionId: session.sessionId,
        };
        const record = async (n: number, id?: string) => {
          const saved = await recordPrivateHistoryTurn(
            db,
            session.accessToken,
            scope,
            id,
            {
              messages: [
                { role: "user", content: "Mensaje " + n },
                { role: "assistant", content: "Respuesta " + n },
              ],
            },
            clock,
            true,
          );
          if (saved.status !== "recorded") throw Error(saved.status);
          return saved.conversationId;
        };
        const read = (conversationId: string) =>
          readPrivateHistory(
            db,
            session.accessToken,
            { ownerId: actorId, conversationId },
            clock,
          );
        const ids: string[] = [];
        for (let n = 0; n < 10; n++) ids.push(await record(n));
        expect(await record(10, ids[0])).toBe(ids[0]);
        await read(ids[1]);
        const newest = await record(11);
        const index = await listPrivateHistory(
          db,
          session.accessToken,
          { ownerId: actorId, recent: "1" },
          clock,
        );
        if (index.status !== "ok") throw Error(index.status);
        expect(index.conversations.map((c) => c.id)).toEqual([
          newest,
          ids[0],
          ...ids.slice(2).reverse(),
        ]);
        expect(
          await db.nluHistoryConversation.count({ where: { actorId } }),
        ).toBe(10);
        expect(await read(ids[1])).toEqual({ status: "not-found" });
        const restored = await read(ids[0]);
        if (restored.status !== "ok") throw Error(restored.status);
        expect(restored.messages.map((m) => m.content)).toEqual([
          "Mensaje 0",
          "Respuesta 0",
          "Mensaje 10",
          "Respuesta 10",
        ]);
      } finally {
        await db.$transaction([
          db.nluHistoryConversation.deleteMany({ where: { actorId } }),
          db.refreshToken.deleteMany({
            where: { session: { userId: actorId } },
          }),
          db.authSession.deleteMany({ where: { userId: actorId } }),
          db.user.deleteMany({ where: { id: actorId } }),
        ]);
      }
    });
  },
  30000,
);
