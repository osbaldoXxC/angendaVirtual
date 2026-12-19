import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { runAgendaMutation } from "./calendar-repository.js";
import { authenticateAccessToken } from "./session-tokens.js";

const MESSAGE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export type HistoryScope = Readonly<{ actorId: string; ownerId: string }>;

type HistoryRow = Readonly<{
  actorId: string;
  ownerId: string;
  conversationId: string;
  createdAt: Date;
  deletedAt: Date | null;
}>;

/**
 * Apply the retention and ownership predicate before exposing conversation data.
 * The caller supplies the authenticated current scope and a server timestamp.
 * Storage must also filter by that scope before retrieving private rows.
 */
export function isHistoryMessageVisible(
  row: HistoryRow,
  scope: HistoryScope,
  conversationId: string,
  now: Date,
): boolean {
  const age = now.getTime() - row.createdAt.getTime();
  return (
    row.actorId === scope.actorId &&
    row.ownerId === scope.ownerId &&
    row.conversationId === conversationId &&
    row.deletedAt === null &&
    age >= 0 &&
    age < MESSAGE_RETENTION_MS
  );
}
const historyRequest = z.strictObject({
  ownerId: z.uuid().transform((id) => id.toLowerCase()),
  conversationId: z.uuid().transform((id) => id.toLowerCase()),
});

type PrivateHistoryMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: Date;
};

type HistoryReadResult =
  | { status: "invalid" | "unauthorized" | "not-found" }
  | {
      status: "ok";
      title: string | null;
      revision: number;
      messages: PrivateHistoryMessage[];
    };

/**
 * Read a private conversation using an authenticated session and the current
 * owner scope. This does not open an active turn or recover a proposal.
 */
export async function readPrivateHistory(
  db: PrismaClient,
  accessToken: unknown,
  request: unknown,
  clock: () => Date,
): Promise<HistoryReadResult> {
  const parsed = historyRequest.safeParse(request);
  if (!parsed.success) return { status: "invalid" };
  const { ownerId, conversationId } = parsed.data;

  return db.$transaction(async (tx): Promise<HistoryReadResult> => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    let linkRevision: number | null = null;
    if (actor.userId !== ownerId) {
      const [link] = await tx.$queryRaw<
        Array<{ status: string; revision: number }>
      >`
        SELECT status::text AS status, revision FROM owner_assistant_links
        WHERE owner_id = ${ownerId}::uuid AND assistant_id = ${actor.userId}::uuid
        FOR SHARE
      `;
      if (link?.status !== "ACTIVE") return { status: "not-found" };
      linkRevision = link.revision;
    }
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };

    const rows = await tx.$queryRaw<
      Array<PrivateHistoryMessage & { title: string | null; revision: number }>
    >`
      SELECT message.id, message.role, message.content, message.created_at AS "createdAt",
        conversation.title, conversation.revision
      FROM nlu_history_messages message
      JOIN nlu_history_conversations conversation ON conversation.id = message.conversation_id
      WHERE conversation.id = ${conversationId}::uuid
        AND conversation.actor_id = ${actor.userId}::uuid
        AND conversation.owner_id = ${ownerId}::uuid
        AND conversation.link_revision IS NOT DISTINCT FROM ${linkRevision}::int
        AND message.created_at <= statement_timestamp()
        AND message.expires_at > statement_timestamp()
      ORDER BY message.created_at, message.id
    `;
    const first = rows[0];
    if (!first) return { status: "not-found" };
    return {
      status: "ok",
      title: first.title,
      revision: first.revision,
      messages: rows.map(({ id, role, content, createdAt }) => ({
        id,
        role,
        content,
        createdAt,
      })),
    };
  });
}
const historyId = z.uuid().transform((id) => id.toLowerCase());
const historyDeletion = z.discriminatedUnion("scope", [
  z.strictObject({ scope: z.literal("all") }),
  z.strictObject({
    scope: z.literal("conversation"),
    conversationId: historyId,
  }),
  z.strictObject({
    scope: z.literal("message"),
    conversationId: historyId,
    messageId: historyId,
  }),
]);

type HistoryDeletionResult = {
  status: "deleted" | "invalid" | "unauthorized" | "not-found" | "unavailable";
};

/**
 * Only an authenticated actor can erase their own audit-independent history.
 * Losing access to a delegated agenda does not take away the right to erase.
 */
export async function erasePrivateHistory(
  db: PrismaClient,
  accessToken: unknown,
  request: unknown,
  clock: () => Date,
): Promise<HistoryDeletionResult> {
  const parsed = historyDeletion.safeParse(request);
  if (!parsed.success) return { status: "invalid" };
  const target = parsed.data;

  return runAgendaMutation<HistoryDeletionResult>(db, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    if (target.scope === "all") {
      await admit();
      await tx.nluHistoryConversation.deleteMany({
        where: { actorId: actor.userId },
      });
      return { status: "deleted" };
    }

    const [conversation] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM nlu_history_conversations
      WHERE id = ${target.conversationId}::uuid AND actor_id = ${actor.userId}::uuid
      FOR UPDATE
    `;
    if (!conversation) return { status: "not-found" };
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };

    if (target.scope === "conversation") {
      await admit();
      await tx.nluHistoryConversation.delete({
        where: { id: conversation.id },
      });
      return { status: "deleted" };
    }

    const [message] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM nlu_history_messages
      WHERE id = ${target.messageId}::uuid AND conversation_id = ${conversation.id}::uuid
      FOR UPDATE
    `;
    if (!message) return { status: "not-found" };

    await admit();
    await tx.nluHistoryMessage.delete({ where: { id: message.id } });
    await tx.nluHistoryConversation.deleteMany({
      where: { id: conversation.id, messages: { none: {} } },
    });
    return { status: "deleted" };
  });
}
/** Maintenance entry point for the trusted host. Reads exclude expired rows
 * regardless of when this protected cleanup runs. */
export async function purgeExpiredPrivateHistory(db: PrismaClient) {
  return runAgendaMutation<{ status: "purged"; messages: number }>(
    db,
    async (tx, admit) => {
      await admit();
      const expired = await tx.$queryRaw<Array<{ conversationId: string }>>`
        WITH due_conversations AS (
          SELECT conversation.id
          FROM nlu_history_conversations conversation
          WHERE EXISTS (
            SELECT 1 FROM nlu_history_messages message
            WHERE message.conversation_id = conversation.id
              AND message.expires_at <= statement_timestamp()
          )
          ORDER BY conversation.id
          LIMIT 100
          FOR UPDATE OF conversation SKIP LOCKED
        )
        DELETE FROM nlu_history_messages message
        USING due_conversations
        WHERE message.conversation_id = due_conversations.id
          AND message.expires_at <= statement_timestamp()
        RETURNING message.conversation_id AS "conversationId"
      `;
      const conversationIds = [
        ...new Set(expired.map(({ conversationId }) => conversationId)),
      ];
      if (conversationIds.length > 0)
        await tx.$executeRaw`
          DELETE FROM nlu_history_conversations conversation
          WHERE conversation.id = ANY(${conversationIds}::uuid[])
            AND NOT EXISTS (
              SELECT 1 FROM nlu_history_messages message
              WHERE message.conversation_id = conversation.id
            )
        `;
      return { status: "purged", messages: expired.length };
    },
  );
}
