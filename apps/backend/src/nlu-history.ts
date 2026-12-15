import { z } from "zod";

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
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
