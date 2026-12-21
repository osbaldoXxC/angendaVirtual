import { expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { holdRpoWriteAuthority } from "../src/rpo-write-authority.js";
vi.mock("../src/rpo-write-authority.js", () => ({
  holdRpoWriteAuthority: vi.fn(),
}));
const actor = "00000000-0000-4000-8000-000000000001",
  owner = "00000000-0000-4000-8000-000000000002",
  sid = "00000000-0000-4000-8000-000000000003",
  token = "A".repeat(43);
const now = Date.parse("2026-06-01T12:00:00Z"),
  clock = () => new Date(now);
function synthetic(mode: string, ...sets: unknown[][]) {
  vi.mocked(holdRpoWriteAuthority)
    .mockReset()
    .mockResolvedValue(mode !== "denied");
  let checks = 0;
  const query = vi.fn(
    async (parts: TemplateStringsArray, ...values: unknown[]) => {
      const sql = parts.join("?").trim();
      if (sql.startsWith("SELECT id FROM auth_sessions"))
        return mode === "expired" ? [] : [{ id: sid }];
      if (sql.startsWith("UPDATE auth_sessions")) {
        checks++;
        return checks > 1 && mode === "revoked"
          ? []
          : [{ user_id: actor, id: sid }];
      }
      if (!sets.length)
        throw Error(
          "unexpected query " +
            sql.slice(0, 60) +
            " with " +
            values.length +
            " parameters",
        );
      return sets.shift();
    },
  );
  const write = vi.fn(
    async (_parts: TemplateStringsArray, ..._values: unknown[]) => 1,
  );
  const records = {
    create: vi.fn(),
    createMany: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
    findUnique: vi.fn(),
  };
  const tx = {
    nluHistoryConversation: records,
    nluHistoryMessage: records,
    nluFeedback: records,
    $queryRaw: query,
    $executeRaw: write,
  };
  const db = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => work(tx),
  } as unknown as PrismaClient;
  return {
    records,
    query,
    write,
    db,
    done: () => {
      expect(sets).toEqual([]);
      if (mode === "revoked") expect(checks).toBe(2);
    },
  };
}
import traces from "../../../docs/operacion/evidencias/I02/T-030d/history.json";
import {
  recordPrivateHistoryTurn,
  readPrivateHistory,
  listPrivateHistory,
  erasePrivateHistory,
  renamePrivateHistory,
  purgeExpiredPrivateHistory,
} from "../src/nlu-history.js";
import {
  recordNluFeedback,
  purgeExpiredNluFeedback,
} from "../src/nlu-feedback.js";
for (const [name, trace] of Object.entries(traces))
  for (const delegated of [false, true]) {
    if (!delegated && ["Inactive", "LinkChanged", "StaleLink"].includes(name))
      continue;
    it(name + (delegated ? " assisted" : " own"), async () => {
      const scope = {
        actorId: actor,
        ownerId: delegated ? owner : actor,
        sessionId: sid,
        linkRevision: delegated ? 2 : null,
      };
      const messages = [
        { role: "user", content: "Consulta" },
        { role: "assistant", content: "Respuesta" },
      ];
      let conversationId = "";
      for (const [, s] of trace) {
        const access = delegated
          ? [
              [
                {
                  status: s === "inactive" ? "REVOKED" : "ACTIVE",
                  revision: s === "linkChanged" || s === "staleLink" ? 3 : 2,
                },
              ],
            ]
          : [];
        const conversation = {
            id: conversationId,
            title: "Consulta de agenda",
            revision: 1,
          },
          key = { conversationId, ownerId: scope.ownerId };
        if (!conversationId || s === "appended") {
          const { db, done, records } = synthetic(
            s,
            ...(s === "invalid" || s === "expired" ? [] : access),
            ...(s === "appended"
              ? [[conversation]]
              : s === "missing"
                ? [[]]
                : []),
          );
          const result = await recordPrivateHistoryTurn(
            db,
            token,
            scope,
            s === "missing" ? owner : conversationId || undefined,
            {
              intent: "QUERY_EVENTS",
              messages: s === "invalid" ? [] : messages,
            },
            clock,
          );
          done();
          if (s === "recorded" || s === "appended") {
            if (result.status !== "recorded") throw Error(result.status);
            if (conversationId) {
              expect(result.conversationId).toBe(conversationId);
              expect(records.create).not.toHaveBeenCalled();
            } else {
              conversationId = result.conversationId;
              expect(records.create).toHaveBeenCalledWith({
                data: {
                  ...scopeForStorage(scope),
                  id: conversationId,
                  title: "Consulta de agenda",
                },
              });
            }
            expect(records.createMany.mock.calls[0][0].data).toMatchObject(
              messages.map((m) => ({ ...m, conversationId })),
            );
          } else {
            expect(result.status).toBe(
              s === "invalid"
                ? "invalid"
                : s === "expired" || s === "revoked"
                  ? "unauthorized"
                  : s === "denied"
                    ? "unavailable"
                    : "not-found",
            );
            expect(records.create).not.toHaveBeenCalled();
            expect(records.createMany).not.toHaveBeenCalled();
          }
        } else if (s === "list") {
          const rows = Array.from({ length: 51 }, (_, i) => ({
            ...conversation,
            id: owner.slice(0, -2) + String(i).padStart(2, "0"),
          }));
          const { db, done } = synthetic(s, ...access, rows);
          expect(
            await listPrivateHistory(
              db,
              token,
              { ownerId: scope.ownerId },
              clock,
            ),
          ).toEqual({
            status: "ok",
            conversations: rows.slice(0, 50),
            nextCursor: rows[49].id,
          });
          done();
        } else if (s === "read" || s === "empty") {
          const data = messages.map((m, i) => ({
            ...m,
            id: i ? owner : actor,
            createdAt: clock(),
          }));
          const { db, done } = synthetic(
            s,
            ...access,
            s === "empty" ? [] : data.map((m) => ({ ...conversation, ...m })),
          );
          expect(await readPrivateHistory(db, token, key, clock)).toEqual(
            s === "empty"
              ? { status: "not-found" }
              : {
                  status: "ok",
                  title: conversation.title,
                  revision: 1,
                  messages: data,
                },
          );
          done();
        } else if (s === "rename" || s === "stale") {
          const { db, done, query } = synthetic(
            s,
            ...access,
            [conversation],
            ...(s === "rename" ? [[{ revision: 2 }]] : []),
          );
          expect(
            await renamePrivateHistory(
              db,
              token,
              { ...key, title: "  Agenda  ", revision: s === "rename" ? 1 : 2 },
              clock,
            ),
          ).toEqual(
            s === "rename"
              ? { status: "renamed", revision: 2 }
              : { status: "conflict" },
          );
          done();
          if (s === "rename") expect(query.mock.lastCall).toContain("Agenda");
        } else if (s.startsWith("delete")) {
          const { db, done, records } = synthetic(
            s,
            ...(s === "deleteAll"
              ? []
              : s === "deleteOne"
                ? [[conversation]]
                : [[conversation], [{ id: actor }]]),
          );
          const body =
            s === "deleteAll"
              ? { scope: "all" }
              : s === "deleteOne"
                ? { scope: "conversation", conversationId }
                : { scope: "message", conversationId, messageId: actor };
          expect(await erasePrivateHistory(db, token, body, clock)).toEqual({
            status: "deleted",
          });
          done();
          if (s === "deleteOne")
            expect(records.delete).toHaveBeenCalledWith({
              where: { id: conversationId },
            });
          else if (s === "deleteAll")
            expect(records.deleteMany).toHaveBeenCalledWith({
              where: { actorId: actor },
            });
          else {
            expect(records.delete).toHaveBeenCalledWith({
              where: { id: actor },
            });
            expect(records.deleteMany).toHaveBeenCalledWith({
              where: { id: conversationId, messages: { none: {} } },
            });
          }
        } else if (s === "purged") {
          const { db, done, write } = synthetic(s, [
            { conversationId },
            { conversationId },
          ]);
          expect(await purgeExpiredPrivateHistory(db)).toEqual({
            status: "purged",
            messages: 2,
          });
          expect(await purgeExpiredNluFeedback(db)).toEqual({
            status: "purged",
            deleted: 1,
          });
          expect(write).toHaveBeenCalledTimes(2);
          done();
        } else {
          const { db, done, write, records } = synthetic(
            s === "lost" ? "revoked" : s,
            ...access,
            ...(s === "staleLink"
              ? []
              : [
                  s === "removed"
                    ? []
                    : [
                        {
                          terminal_at: new Date(
                            now +
                              (s === "old" ? -900000 : s === "future" ? 1 : 0),
                          ),
                        },
                      ],
                ]),
          );
          if (s === "duplicate" || s === "conflict") {
            write.mockResolvedValueOnce(0);
            records.findUnique.mockResolvedValue({
              rating: "positive",
              reason: null,
            });
          }
          const result = await recordNluFeedback(
            db,
            token,
            scope,
            conversationId,
            { rating: s === "conflict" ? "negative" : "positive" },
            clock,
            900000,
            () => s !== "obsolete",
          );
          expect(result.status).toBe(
            s === "rating" || s === "duplicate"
              ? "recorded"
              : s === "conflict"
                ? "conflict"
                : s === "lost"
                  ? "unauthorized"
                  : "not-found",
          );
          done();
          if (s === "rating")
            expect(write.mock.lastCall?.slice(1)).toEqual([
              conversationId,
              actor,
              "positive",
              null,
            ]);
          if (s === "lost" || result.status === "not-found")
            expect(write).not.toHaveBeenCalled();
        }
      }
    });
  }
function scopeForStorage({
  ownerId,
  actorId,
  linkRevision,
}: {
  ownerId: string;
  actorId: string;
  linkRevision: number | null;
}) {
  return { ownerId, actorId, linkRevision };
}
