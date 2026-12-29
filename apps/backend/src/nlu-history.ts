import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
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

type AuthorizedHistoryScope =
  | {
      status: "ok";
      actorId: string;
      sessionId: string;
      linkRevision: number | null;
    }
  | { status: "unauthorized" | "not-found" };

async function authorizeHistoryScope(
  tx: Prisma.TransactionClient,
  accessToken: unknown,
  ownerId: string,
  clock: () => Date,
): Promise<AuthorizedHistoryScope> {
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
  return {
    status: "ok",
    actorId: actor.userId,
    sessionId: actor.sessionId,
    linkRevision,
  };
}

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
    const scope = await authorizeHistoryScope(tx, accessToken, ownerId, clock);
    if (scope.status !== "ok") return scope;
    const { actorId, linkRevision } = scope;

    const rows = await tx.$queryRaw<
      Array<PrivateHistoryMessage & { title: string | null; revision: number }>
    >`
      SELECT message.id, message.role, message.content, message.created_at AS "createdAt",
        conversation.title, conversation.revision
      FROM nlu_history_messages message
      JOIN nlu_history_conversations conversation ON conversation.id = message.conversation_id
      WHERE conversation.id = ${conversationId}::uuid
        AND conversation.actor_id = ${actorId}::uuid
        AND conversation.owner_id = ${ownerId}::uuid
        AND conversation.link_revision IS NOT DISTINCT FROM ${linkRevision}::int
        AND message.created_at <= statement_timestamp()
        AND message.expires_at > statement_timestamp()
      ORDER BY message.created_at, CASE WHEN message.role = 'user' THEN 0 ELSE 1 END, message.id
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
const historyIntent = z.enum([
  "CREATE_EVENT",
  "CANCEL_EVENT",
  "COMPLETE_EVENT",
  "CHECK_AVAILABILITY",
  "QUERY_EVENTS",
]);
const titlesByIntent = {
  CREATE_EVENT: "Propuesta de creación",
  CANCEL_EVENT: "Propuesta de cancelación",
  COMPLETE_EVENT: "Propuesta de realización",
  CHECK_AVAILABILITY: "Consulta de disponibilidad",
  QUERY_EVENTS: "Consulta de agenda",
} satisfies Record<z.infer<typeof historyIntent>, string>;
const historyTurn = z.strictObject({
  intent: historyIntent.optional(),
  messages: z
    .array(
      z.strictObject({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(4096),
      }),
    )
    .min(1)
    .max(2),
});

type HistoryTurnScope = HistoryScope & {
  sessionId: string;
  linkRevision: number | null;
};

/** Store a completed, authorized turn. A continuation can only append to a
 * still-live conversation in the same captured scope. It cannot recreate one. */
export async function recordPrivateHistoryTurn(
  db: PrismaClient,
  accessToken: string,
  expected: HistoryTurnScope,
  continuation: string | undefined,
  payload: unknown,
  clock: () => Date,
  limitChats = false,
) {
  const parsed = historyTurn.safeParse(payload);
  if (
    !parsed.success ||
    (continuation && !historyId.safeParse(continuation).success)
  )
    return { status: "invalid" as const };
  return runAgendaMutation(db, async (tx, admit) => {
    const scope = await authorizeHistoryScope(
      tx,
      accessToken,
      expected.ownerId,
      clock,
    );
    if (scope.status !== "ok") return scope;
    if (
      scope.actorId !== expected.actorId ||
      scope.sessionId !== expected.sessionId ||
      scope.linkRevision !== expected.linkRevision
    )
      return { status: "not-found" as const };
    // Serialize the quota check and insertion even across application instances.
    if (limitChats)
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${scope.actorId + ":" + expected.ownerId}::text,0))::text`;
    const id = continuation ?? randomUUID();
    if (continuation) {
      const [existing] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT conversation.id FROM nlu_history_conversations conversation
        WHERE conversation.id = ${id}::uuid
          AND conversation.actor_id = ${scope.actorId}::uuid
          AND conversation.owner_id = ${expected.ownerId}::uuid
          AND conversation.link_revision IS NOT DISTINCT FROM ${scope.linkRevision}::int
          AND EXISTS (
            SELECT 1 FROM nlu_history_messages message
            WHERE message.conversation_id = conversation.id
              AND message.expires_at > statement_timestamp()
          )
        FOR UPDATE OF conversation
      `;
      if (!existing) return { status: "not-found" as const };
    }
    await admit();
    if (!continuation)
      await tx.nluHistoryConversation.create({
        data: {
          id,
          actorId: scope.actorId,
          ownerId: expected.ownerId,
          linkRevision: scope.linkRevision,
          title: parsed.data.intent
            ? titlesByIntent[parsed.data.intent]
            : "Conversación de agenda",
        },
      });
    await tx.nluHistoryMessage.createMany({
      data: parsed.data.messages.map((message) => ({
        ...message,
        id: randomUUID(),
        conversationId: id,
      })),
    });
    if (limitChats && !continuation) {
      await tx.$executeRaw`
        DELETE FROM nlu_history_conversations
        WHERE id IN (
          SELECT c.id FROM nlu_history_conversations c
          JOIN nlu_history_messages m ON m.conversation_id=c.id
          WHERE c.actor_id=${scope.actorId}::uuid AND c.owner_id=${expected.ownerId}::uuid
            AND c.link_revision IS NOT DISTINCT FROM ${scope.linkRevision}::int
            AND m.expires_at>statement_timestamp() AND m.created_at<=statement_timestamp()
          GROUP BY c.id ORDER BY (c.id=${id}::uuid) DESC, max(m.created_at) DESC,c.id DESC
          OFFSET 10
        )
      `;
    }
    return { status: "recorded" as const, conversationId: id };
  });
}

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
const historyIndex = z.strictObject({
  ownerId: historyId,
  after: historyId.optional(),
  recent: z.literal("1").optional(),
});
const historyRename = z.strictObject({
  ownerId: historyId,
  conversationId: historyId,
  revision: z.number().int().positive().max(2147483646),
  title: z.string().trim().min(1),
});

type HistoryIndexResult =
  | { status: "invalid" | "unauthorized" | "not-found" }
  | {
      status: "ok";
      conversations: Array<{
        id: string;
        title: string | null;
        revision: number;
      }>;
      nextCursor: string | null;
    };

export async function listPrivateHistory(
  db: PrismaClient,
  accessToken: unknown,
  request: unknown,
  clock: () => Date,
): Promise<HistoryIndexResult> {
  const parsed = historyIndex.safeParse(request);
  if (!parsed.success) return { status: "invalid" };
  const { ownerId, after = null } = parsed.data;
  return db.$transaction(async (tx): Promise<HistoryIndexResult> => {
    const scope = await authorizeHistoryScope(tx, accessToken, ownerId, clock);
    if (scope.status !== "ok") return scope;
    if (parsed.data.recent) {
      if (after) return { status: "invalid" };
      const conversations = await tx.$queryRaw<
        Array<{
          id: string;
          title: string | null;
          revision: number;
          lastUsed: Date;
        }>
      >`
        SELECT c.id,c.title,c.revision,max(m.created_at) AS "lastUsed"
        FROM nlu_history_conversations c JOIN nlu_history_messages m ON m.conversation_id=c.id
        WHERE c.actor_id=${scope.actorId}::uuid AND c.owner_id=${ownerId}::uuid
          AND c.link_revision IS NOT DISTINCT FROM ${scope.linkRevision}::int
          AND m.created_at<=statement_timestamp() AND m.expires_at>statement_timestamp()
        GROUP BY c.id ORDER BY max(m.created_at) DESC,c.id DESC LIMIT 10
      `;
      return { status: "ok", conversations, nextCursor: null };
    }
    const rows = await tx.$queryRaw<
      Array<{ id: string; title: string | null; revision: number }>
    >`
      SELECT conversation.id, conversation.title, conversation.revision
      FROM nlu_history_conversations conversation
      WHERE conversation.actor_id = ${scope.actorId}::uuid
        AND conversation.owner_id = ${ownerId}::uuid
        AND conversation.link_revision IS NOT DISTINCT FROM ${scope.linkRevision}::int
        AND (${after}::uuid IS NULL OR conversation.id > ${after}::uuid)
        AND EXISTS (
          SELECT 1 FROM nlu_history_messages message
          WHERE message.conversation_id = conversation.id
            AND message.created_at <= statement_timestamp()
            AND message.expires_at > statement_timestamp()
        )
      ORDER BY conversation.id
      LIMIT 51
    `;
    const conversations = rows.slice(0, 50);
    return {
      status: "ok",
      conversations,
      nextCursor: rows.length > 50 ? conversations[49].id : null,
    };
  });
}

type HistoryRenameResult =
  | {
      status:
        "invalid" | "unauthorized" | "not-found" | "conflict" | "unavailable";
    }
  | { status: "renamed"; revision: number };

export async function renamePrivateHistory(
  db: PrismaClient,
  accessToken: unknown,
  request: unknown,
  clock: () => Date,
): Promise<HistoryRenameResult> {
  const parsed = historyRename.safeParse(request);
  if (!parsed.success) return { status: "invalid" };
  const { ownerId, conversationId, revision, title } = parsed.data;

  const result = await runAgendaMutation<
    HistoryRenameResult | { status: "version-conflict" }
  >(db, async (tx, admit) => {
    const scope = await authorizeHistoryScope(tx, accessToken, ownerId, clock);
    if (scope.status !== "ok") return scope;
    const [conversation] = await tx.$queryRaw<Array<{ revision: number }>>`
      SELECT conversation.revision FROM nlu_history_conversations conversation
      WHERE conversation.id = ${conversationId}::uuid
        AND conversation.actor_id = ${scope.actorId}::uuid
        AND conversation.owner_id = ${ownerId}::uuid
        AND conversation.link_revision IS NOT DISTINCT FROM ${scope.linkRevision}::int
        AND EXISTS (
          SELECT 1 FROM nlu_history_messages message
          WHERE message.conversation_id = conversation.id
            AND message.created_at <= statement_timestamp()
            AND message.expires_at > statement_timestamp()
        )
      FOR UPDATE OF conversation
    `;
    if (!conversation) return { status: "not-found" };
    if (conversation.revision !== revision)
      return { status: "version-conflict" };

    await admit();
    const [renamed] = await tx.$queryRaw<Array<{ revision: number }>>`
      UPDATE nlu_history_conversations conversation
      SET title = ${title}, revision = conversation.revision + 1
      WHERE conversation.id = ${conversationId}::uuid AND conversation.revision = ${revision}::int
        AND EXISTS (
          SELECT 1 FROM nlu_history_messages message
          WHERE message.conversation_id = conversation.id
            AND message.created_at <= statement_timestamp()
            AND message.expires_at > statement_timestamp()
        )
      RETURNING conversation.revision
    `;
    return renamed
      ? { status: "renamed", revision: renamed.revision }
      : { status: "not-found" };
  });
  return result.status === "version-conflict" ? { status: "conflict" } : result;
}

const RETENTION_MS = MESSAGE_RETENTION_MS;
const id = z.string().min(1).max(128);
const text = z
  .string()
  .min(1)
  .max(1024)
  .refine((value) => value.trim().length > 0);
const title = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !/[<>\u0000-\u001f\u007f]/u.test(value));
const intent = z.enum([
  "CREATE_EVENT",
  "CHECK_AVAILABILITY",
  "QUERY_EVENTS",
  "CANCEL_EVENT",
  "COMPLETE_EVENT",
]);
const titles: Record<z.infer<typeof intent>, string> = {
  CREATE_EVENT: "Crear cita",
  CHECK_AVAILABILITY: "Consultar disponibilidad",
  QUERY_EVENTS: "Consultar citas",
  CANCEL_EVENT: "Cancelar cita",
  COMPLETE_EVENT: "Completar cita",
};

export interface HistoryConversation {
  id: string;
  userId: string;
  title: string;
  revision: number;
}
export interface HistoryMessage {
  id: string;
  conversationId: string;
  userId: string;
  text: string;
  createdAt: Date;
}

/** All operations execute in one transaction. The host must lock the authenticated
 * session and conversation rows against revocation and concurrent modifications,
 * and serialize deleteAll against writes for the same user. IDs are host-generated. */
export interface HistoryTransaction {
  authenticate(
    token: unknown,
  ): Promise<{ userId: string; sessionId: string } | null>;
  conversation(id: string): Promise<HistoryConversation | null>;
  conversations(userId: string): Promise<HistoryConversation[]>;
  messages(conversationId: string): Promise<HistoryMessage[]>;
  createConversation(
    userId: string,
    title: string,
  ): Promise<HistoryConversation>;
  createMessage(
    userId: string,
    conversationId: string,
    text: string,
    createdAt: Date,
  ): Promise<HistoryMessage>;
  updateTitle(
    conversationId: string,
    expectedRevision: number,
    title: string,
  ): Promise<boolean>;
  deleteMessage(conversationId: string, messageId: string): Promise<void>;
  deleteConversation(conversationId: string): Promise<void>;
  deleteAll(userId: string): Promise<void>;
}
export interface HistoryHost {
  transaction<T>(operation: (tx: HistoryTransaction) => Promise<T>): Promise<T>;
  now(): Date;
}

export type HistoryResult<T> = { ok: true; value: T } | { ok: false };
const denied = { ok: false } as const;
const accepted = <T>(value: T): HistoryResult<T> => ({ ok: true, value });
const live = (message: HistoryMessage, now: number) => {
  const created = message.createdAt.getTime();
  return (
    Number.isFinite(created) && created <= now && now - created < RETENTION_MS
  );
};

/** Private history only. It never supplies active context, action authorization,
 * training material or feedback. No endpoint or persistence adapter is included. */
export class NluHistory {
  constructor(private readonly host: HistoryHost) {}

  private async scope<T>(
    token: unknown,
    operation: (
      tx: HistoryTransaction,
      userId: string,
      now: number,
    ) => Promise<HistoryResult<T>>,
  ): Promise<HistoryResult<T>> {
    return this.host.transaction(async (tx) => {
      const actor = await tx.authenticate(token);
      const now = this.host.now().getTime();
      if (
        !actor ||
        !id.safeParse(actor.userId).success ||
        !id.safeParse(actor.sessionId).success ||
        !Number.isFinite(now)
      )
        return denied;
      return operation(tx, actor.userId, now);
    });
  }

  /** confirmedIntent is supplied only by the trusted host after confirmation;
   * unknown, multiple and unconfirmed turns omit it. Never map an HTTP field to it. */
  async create(
    token: unknown,
    input: unknown,
    confirmedIntent?: z.infer<typeof intent>,
  ): Promise<HistoryResult<HistoryConversation>> {
    const parsed = z.strictObject({ text }).safeParse(input);
    const parsedIntent = intent.optional().safeParse(confirmedIntent);
    if (!parsedIntent.success) return denied;
    if (!parsed.success) return denied;
    return this.scope(token, async (tx, userId, now) => {
      const conversation = await tx.createConversation(
        userId,
        parsedIntent.data ? titles[parsedIntent.data] : "Conversación",
      );
      await tx.createMessage(
        userId,
        conversation.id,
        parsed.data.text,
        new Date(now),
      );
      return accepted(conversation);
    });
  }

  async append(
    token: unknown,
    input: unknown,
  ): Promise<HistoryResult<HistoryMessage>> {
    const parsed = z
      .strictObject({
        conversationId: id,
        revision: z.int().nonnegative(),
        text,
      })
      .safeParse(input);
    if (!parsed.success) return denied;
    return this.scope(token, async (tx, userId, now) => {
      const conversation = await tx.conversation(parsed.data.conversationId);
      if (
        !conversation ||
        conversation.userId !== userId ||
        conversation.revision !== parsed.data.revision
      )
        return denied;
      // Expired conversations cannot be revived from their historical metadata.
      const messages = await tx.messages(conversation.id);
      if (
        !messages.some(
          (message) =>
            message.userId === userId &&
            message.conversationId === conversation.id &&
            live(message, now),
        )
      )
        return denied;
      return accepted(
        await tx.createMessage(
          userId,
          conversation.id,
          parsed.data.text,
          new Date(now),
        ),
      );
    });
  }

  async list(token: unknown): Promise<HistoryResult<HistoryConversation[]>> {
    return this.scope(token, async (tx, userId, now) => {
      const candidates = await tx.conversations(userId);
      const visible: HistoryConversation[] = [];
      for (const conversation of candidates) {
        if (conversation.userId !== userId) continue;
        const messages = await tx.messages(conversation.id);
        if (
          messages.some(
            (message) =>
              message.userId === userId &&
              message.conversationId === conversation.id &&
              live(message, now),
          )
        )
          visible.push(conversation);
      }
      return accepted(visible);
    });
  }

  async read(
    token: unknown,
    input: unknown,
  ): Promise<
    HistoryResult<{
      conversation: HistoryConversation;
      messages: HistoryMessage[];
    }>
  > {
    const parsed = z.strictObject({ conversationId: id }).safeParse(input);
    if (!parsed.success) return denied;
    return this.scope(token, async (tx, userId, now) => {
      const conversation = await tx.conversation(parsed.data.conversationId);
      if (!conversation || conversation.userId !== userId) return denied;
      const messages = (await tx.messages(conversation.id)).filter(
        (message) =>
          message.userId === userId &&
          message.conversationId === conversation.id &&
          live(message, now),
      );
      return messages.length ? accepted({ conversation, messages }) : denied;
    });
  }

  async rename(token: unknown, input: unknown): Promise<HistoryResult<null>> {
    const parsed = z
      .strictObject({
        conversationId: id,
        revision: z.int().nonnegative(),
        title,
      })
      .safeParse(input);
    if (!parsed.success) return denied;
    return this.scope(token, async (tx, userId, now) => {
      const conversation = await tx.conversation(parsed.data.conversationId);
      if (
        !conversation ||
        conversation.userId !== userId ||
        conversation.revision !== parsed.data.revision
      )
        return denied;
      const messages = await tx.messages(conversation.id);
      if (
        !messages.some(
          (message) =>
            message.userId === userId &&
            message.conversationId === conversation.id &&
            live(message, now),
        )
      )
        return denied;
      return (await tx.updateTitle(
        conversation.id,
        conversation.revision,
        parsed.data.title,
      ))
        ? accepted(null)
        : denied;
    });
  }

  async removeMessage(
    token: unknown,
    input: unknown,
  ): Promise<HistoryResult<null>> {
    const parsed = z
      .strictObject({
        conversationId: id,
        revision: z.int().nonnegative(),
        messageId: id,
      })
      .safeParse(input);
    if (!parsed.success) return denied;
    return this.scope(token, async (tx, userId) => {
      const conversation = await tx.conversation(parsed.data.conversationId);
      if (
        !conversation ||
        conversation.userId !== userId ||
        conversation.revision !== parsed.data.revision
      )
        return denied;
      const messages = await tx.messages(conversation.id);
      if (
        !messages.some(
          (message) =>
            message.id === parsed.data.messageId &&
            message.userId === userId &&
            message.conversationId === conversation.id,
        )
      )
        return denied;
      await tx.deleteMessage(conversation.id, parsed.data.messageId);
      return accepted(null);
    });
  }

  async removeConversation(
    token: unknown,
    input: unknown,
  ): Promise<HistoryResult<null>> {
    const parsed = z
      .strictObject({ conversationId: id, revision: z.int().nonnegative() })
      .safeParse(input);
    if (!parsed.success) return denied;
    return this.scope(token, async (tx, userId) => {
      const conversation = await tx.conversation(parsed.data.conversationId);
      if (
        !conversation ||
        conversation.userId !== userId ||
        conversation.revision !== parsed.data.revision
      )
        return denied;
      await tx.deleteConversation(conversation.id);
      return accepted(null);
    });
  }

  async removeAll(token: unknown): Promise<HistoryResult<null>> {
    return this.scope(token, async (tx, userId) => {
      await tx.deleteAll(userId);
      return accepted(null);
    });
  }
}
