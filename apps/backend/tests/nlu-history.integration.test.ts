import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@prisma/client";
import { expect, it, vi } from "vitest";
import { startMlRetentionMaintenance } from "../src/ml-coordinator.js";
import { purgeExpiredNluFeedback } from "../src/nlu-feedback.js";
import {
  erasePrivateHistory,
  listPrivateHistory,
  renamePrivateHistory,
  purgeExpiredPrivateHistory,
  readPrivateHistory,
  recordPrivateHistoryTurn,
} from "../src/nlu-history.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";

function connectToSyntheticDatabase(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1")
    throw new Error("Requires an isolated synthetic agenda_test database");
  const url = new URL(connectionString);
  if (
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/agenda_test" ||
    !["", "?schema=public"].includes(url.search)
  )
    throw new Error("Requires an isolated synthetic agenda_test database");

  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

const retentionMs = 30 * 24 * 60 * 60 * 1000;

const restoredFeedbackFixture = process.env.AGENDA_SYNTHETIC_FEEDBACK_RESTORE;
it.runIf(process.env.AGENDA_TEST_PREPARED === "1" && !!restoredFeedbackFixture)(
  "purges expired ratings restored from a synthetic backup",
  async () => {
    const [expiredId, currentId, ...rest] = (
      restoredFeedbackFixture ?? ""
    ).split(",");
    const uuid =
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
    if (
      rest.length ||
      !uuid.test(expiredId) ||
      !uuid.test(currentId) ||
      expiredId === currentId
    )
      throw new Error("Expected two distinct synthetic backup row IDs");

    await withSyntheticCustody(async (db) => {
      const where = { jobId: { in: [expiredId, currentId] } };
      const [expired, current] = await Promise.all([
        db.nluFeedback.findUniqueOrThrow({ where: { jobId: expiredId } }),
        db.nluFeedback.findUniqueOrThrow({ where: { jobId: currentId } }),
      ]);
      const [server] = await db.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AS now
    `;
      expect(expired.expiresAt.getTime()).toBeLessThanOrEqual(
        server.now.getTime(),
      );
      expect(current.expiresAt.getTime()).toBeGreaterThan(server.now.getTime());
      for (const row of [expired, current]) {
        expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(
          retentionMs,
        );
      }

      await expect(purgeExpiredNluFeedback(db)).resolves.toEqual({
        status: "purged",
        deleted: 1,
      });
      await expect(db.nluFeedback.findMany({ where })).resolves.toEqual([
        current,
      ]);
      await expect(purgeExpiredNluFeedback(db)).resolves.toEqual({
        status: "purged",
        deleted: 0,
      });
    });
  },
);

it("keeps a server expiry per message independently of conversation edits, even across DST", async () => {
  const db = connectToSyntheticDatabase();
  const actorId = randomUUID();
  const conversationId = randomUUID();
  const msg = { conversationId, role: "user", content: "Turno ficticio" };
  try {
    await db.user.create({ data: { id: actorId } });
    await db.nluHistoryConversation.create({
      data: { id: conversationId, actorId, ownerId: actorId },
    });
    const generated = await db.nluHistoryMessage.create({
      data: { ...msg, id: randomUUID() },
    });
    expect(generated.expiresAt.getTime() - generated.createdAt.getTime()).toBe(
      retentionMs,
    );

    // Use UTC instants on both sides of the transition in a non-UTC database
    // session to distinguish 720 elapsed hours from 30 civil days.
    const createdAt = new Date("2026-03-06T12:00:00.000Z");
    const boundary = new Date(createdAt.getTime() + retentionMs);
    const olderId = randomUUID();
    const newerId = randomUUID();
    const newerAt = new Date(createdAt.getTime() + 1);
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'America/New_York'`;
      // Bind explicit offsets in the fixture so the PostgreSQL check sees
      // these instants regardless of Prisma's timestamp parameter encoding.
      const newerExpiry = new Date(boundary.getTime() + 1);
      await tx.$executeRaw`
        INSERT INTO nlu_history_messages(id, conversation_id, role, content, created_at, expires_at)
        VALUES
          (${olderId}::uuid, ${conversationId}::uuid, ${msg.role}, ${msg.content},
            ${createdAt.toISOString()}::timestamptz, ${boundary.toISOString()}::timestamptz),
          (${newerId}::uuid, ${conversationId}::uuid, ${msg.role}, ${msg.content},
            ${newerAt.toISOString()}::timestamptz, ${newerExpiry.toISOString()}::timestamptz)
      `;
    });
    await db.nluHistoryConversation.update({
      where: { id: conversationId },
      data: { title: "Título ficticio editado", revision: { increment: 1 } },
    });
    const boundaryIso = boundary.toISOString();
    const visible = await db.$queryRaw<Array<{ id: string }>>`
      SELECT message.id
      FROM nlu_history_messages message
      JOIN nlu_history_conversations conversation ON conversation.id = message.conversation_id
      WHERE conversation.id = ${conversationId}::uuid
        AND conversation.actor_id = ${actorId}::uuid AND conversation.owner_id = ${actorId}::uuid
        AND message.created_at <= ${boundaryIso}::timestamptz
        AND message.expires_at > ${boundaryIso}::timestamptz
    `;
    expect(visible).toEqual([{ id: newerId }]);
    const invalidExpiry = new Date(boundary.getTime() + 1).toISOString();
    await expect(
      db.$executeRaw`
        INSERT INTO nlu_history_messages(id, conversation_id, role, content, created_at, expires_at)
        VALUES (${randomUUID()}::uuid, ${conversationId}::uuid, ${msg.role}, ${msg.content},
          ${createdAt.toISOString()}::timestamptz, ${invalidExpiry}::timestamptz)
      `,
    ).rejects.toThrow(/nlu_history_messages_retention_check/);
  } finally {
    await db.nluHistoryConversation.deleteMany({
      where: { id: conversationId },
    });
    await db.user.deleteMany({ where: { id: actorId } });
    await db.$disconnect();
  }
});

it("purges messages on conversation removal without affecting another actor in the same scope", async () => {
  const db = connectToSyntheticDatabase();
  const ownerId = randomUUID();
  const assistantId = randomUUID();
  const ownerConversation = randomUUID();
  const assistantConversation = randomUUID();
  const ids = [ownerConversation, assistantConversation];
  try {
    await db.user.createMany({ data: [{ id: ownerId }, { id: assistantId }] });
    await db.nluHistoryConversation.createMany({
      data: [
        { id: ownerConversation, actorId: ownerId, ownerId },
        {
          id: assistantConversation,
          actorId: assistantId,
          ownerId,
          linkRevision: 1,
        },
      ],
    });
    await db.nluHistoryMessage.createMany({
      data: ids.map((conversationId) => ({
        id: randomUUID(),
        conversationId,
        role: "assistant",
        content: "Respuesta ficticia",
      })),
    });

    const deleted = await db.nluHistoryConversation.deleteMany({
      where: { id: ownerConversation, actorId: assistantId, ownerId },
    });
    expect(deleted.count).toBe(0);
    await db.nluHistoryConversation.deleteMany({
      where: {
        id: assistantConversation,
        actorId: assistantId,
        ownerId,
        linkRevision: 1,
      },
    });
    const remaining = await db.nluHistoryMessage.findMany({
      where: { conversationId: { in: ids } },
      select: { conversationId: true },
    });
    expect(remaining).toEqual([{ conversationId: ownerConversation }]);
  } finally {
    await db.nluHistoryConversation.deleteMany({ where: { id: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: [ownerId, assistantId] } } });
    await db.$disconnect();
  }
});
it("reads only the authenticated actor's history under the original active delegation", async () => {
  const db = connectToSyntheticDatabase();
  const ownerId = randomUUID();
  const actorId = randomUUID();
  const linkId = randomUUID();
  const conversationId = randomUUID();
  const userIds = { in: [ownerId, actorId] };
  const request = { ownerId, conversationId };
  const clock = () => new Date();
  try {
    const [owner, actor] = await db.$transaction(async (tx) => {
      await tx.user.createMany({ data: [{ id: ownerId }, { id: actorId }] });
      await tx.ownerAssistantLink.create({
        data: {
          id: linkId,
          ownerId,
          assistantId: actorId,
          revision: 1,
          status: "ACTIVE",
        },
      });
      await tx.nluHistoryConversation.create({
        data: { id: conversationId, actorId, ownerId, linkRevision: 1 },
      });
      await tx.nluHistoryMessage.create({
        data: {
          id: randomUUID(),
          conversationId,
          role: "user",
          content: "Consulta ficticia",
        },
      });
      return [
        await issueAuthenticatedSession(tx, ownerId, null, clock()),
        await issueAuthenticatedSession(tx, actorId, null, clock()),
      ];
    });
    if (owner.status !== "issued" || actor.status !== "issued")
      throw new Error("Synthetic sessions required");
    await expect(
      readPrivateHistory(db, owner.accessToken, request, clock),
    ).resolves.toEqual({
      status: "not-found",
    });
    await expect(
      readPrivateHistory(db, actor.accessToken, request, clock),
    ).resolves.toMatchObject({
      status: "ok",
      messages: [{ role: "user", content: "Consulta ficticia" }],
    });
    await expect(
      listPrivateHistory(db, owner.accessToken, { ownerId }, clock),
    ).resolves.toEqual({ status: "ok", conversations: [], nextCursor: null });
    await expect(
      listPrivateHistory(db, actor.accessToken, { ownerId }, clock),
    ).resolves.toEqual({
      status: "ok",
      conversations: [{ id: conversationId, title: null, revision: 1 }],
      nextCursor: null,
    });
    await db.ownerAssistantLink.update({
      where: { id: linkId },
      data: { revision: 2 },
    });
    await expect(
      readPrivateHistory(db, actor.accessToken, request, clock),
    ).resolves.toEqual({
      status: "not-found",
    });
  } finally {
    try {
      await db.$transaction([
        db.refreshToken.deleteMany({ where: { session: { userId: userIds } } }),
        db.authSession.deleteMany({ where: { userId: userIds } }),
        db.nluHistoryConversation.deleteMany({ where: { id: conversationId } }),
        db.ownerAssistantLink.deleteMany({ where: { id: linkId } }),
        db.user.deleteMany({ where: { id: userIds } }),
      ]);
    } finally {
      await db.$disconnect();
    }
  }
});
it.skipIf(process.env.AGENDA_TEST_PREPARED !== "1")(
  "erases only the actor's chosen message or history through prepared recovery authority",
  async () => {
    await withSyntheticCustody(async (db) => {
      const ownerId = randomUUID();
      const otherId = randomUUID();
      const conversationId = randomUUID();
      const otherConversation = randomUUID();
      const messageId = randomUUID();
      const userIds = { in: [ownerId, otherId] };
      const clock = () => new Date();
      const request = { scope: "message", conversationId, messageId };
      try {
        const [owner, other] = await db.$transaction(async (tx) => {
          await tx.user.createMany({
            data: [{ id: ownerId }, { id: otherId }],
          });
          await tx.nluHistoryConversation.createMany({
            data: [
              { id: conversationId, actorId: ownerId, ownerId },
              {
                id: otherConversation,
                actorId: otherId,
                ownerId,
                linkRevision: 1,
              },
            ],
          });
          await tx.nluHistoryMessage.createMany({
            data: [
              {
                id: messageId,
                conversationId,
                role: "user",
                content: "Turno ficticio",
              },
              {
                id: randomUUID(),
                conversationId,
                role: "assistant",
                content: "Respuesta ficticia",
              },
              {
                id: randomUUID(),
                conversationId: otherConversation,
                role: "user",
                content: "Otro actor ficticio",
              },
            ],
          });
          return [
            await issueAuthenticatedSession(tx, ownerId, null, clock()),
            await issueAuthenticatedSession(tx, otherId, null, clock()),
          ];
        });
        if (owner.status !== "issued" || other.status !== "issued")
          throw new Error("Synthetic sessions required");

        await expect(
          erasePrivateHistory(db, other.accessToken, request, clock),
        ).resolves.toEqual({
          status: "not-found",
        });
        const before = await db.nluHistoryMessage.findUniqueOrThrow({
          where: { id: messageId },
          select: { createdAt: true, expiresAt: true },
        });
        const titleChange = {
          ownerId,
          conversationId,
          revision: 1,
          title: "Agenda ficticia",
        };
        await expect(
          renamePrivateHistory(db, owner.accessToken, titleChange, clock),
        ).resolves.toEqual({
          status: "renamed",
          revision: 2,
        });
        await expect(
          renamePrivateHistory(db, owner.accessToken, titleChange, clock),
        ).resolves.toEqual({
          status: "conflict",
        });
        await expect(
          db.nluHistoryMessage.findUniqueOrThrow({
            where: { id: messageId },
            select: { createdAt: true, expiresAt: true },
          }),
        ).resolves.toEqual(before);
        const unguarded = new Proxy(db, {});
        await expect(
          erasePrivateHistory(unguarded, owner.accessToken, request, clock),
        ).resolves.toEqual({
          status: "unavailable",
        });
        await expect(
          db.nluHistoryMessage.count({ where: { conversationId } }),
        ).resolves.toBe(2);

        await expect(
          erasePrivateHistory(db, owner.accessToken, request, clock),
        ).resolves.toEqual({
          status: "deleted",
        });
        await expect(
          db.nluHistoryMessage.count({ where: { conversationId } }),
        ).resolves.toBe(1);
        await expect(
          erasePrivateHistory(db, owner.accessToken, { scope: "all" }, clock),
        ).resolves.toEqual({
          status: "deleted",
        });
        await expect(
          db.nluHistoryConversation.count({ where: { id: conversationId } }),
        ).resolves.toBe(0);
        await expect(
          db.nluHistoryMessage.count({
            where: { conversationId: otherConversation },
          }),
        ).resolves.toBe(1);
      } finally {
        await db.$transaction([
          db.refreshToken.deleteMany({
            where: { session: { userId: userIds } },
          }),
          db.authSession.deleteMany({ where: { userId: userIds } }),
          db.nluHistoryConversation.deleteMany({
            where: { id: { in: [conversationId, otherConversation] } },
          }),
          db.user.deleteMany({ where: { id: userIds } }),
        ]);
      }
    });
  },
);
it.skipIf(process.env.AGENDA_TEST_PREPARED !== "1")(
  "physically purges expired messages and only removes conversations that become empty",
  async () => {
    await withSyntheticCustody(async (db) => {
      const [fixture] = await db.$queryRaw<Array<{ name: string }>>`
        SELECT current_schema()::text AS name
      `;
      if (!fixture || !/^a06_[a-f0-9]{32}$/.test(fixture.name))
        throw new Error("Private custody fixture schema required");
      const schema = Prisma.raw(fixture.name);
      const actorId = randomUUID();
      const mixedConversation = randomUUID();
      const oldConversation = randomUUID();
      const freshId = randomUUID();
      try {
        await db.$executeRaw`CREATE TABLE ${schema}.nlu_history_conversations (LIKE public.nlu_history_conversations INCLUDING ALL)`;
        await db.$executeRaw`CREATE TABLE ${schema}.nlu_history_messages (LIKE public.nlu_history_messages INCLUDING ALL)`;
        await db.$executeRaw`
          INSERT INTO nlu_history_conversations (id, actor_id, owner_id)
          VALUES (${mixedConversation}::uuid, ${actorId}::uuid, ${actorId}::uuid),
            (${oldConversation}::uuid, ${actorId}::uuid, ${actorId}::uuid)
        `;
        await db.$executeRaw`
          INSERT INTO nlu_history_messages (id, conversation_id, role, content, created_at, expires_at)
          SELECT fixture.id, fixture.conversation_id, 'user', 'Turno ficticio',
            statement_timestamp() - INTERVAL '721 hours', statement_timestamp() - INTERVAL '1 hour'
          FROM (VALUES (${randomUUID()}::uuid, ${mixedConversation}::uuid),
            (${randomUUID()}::uuid, ${oldConversation}::uuid)) AS fixture(id, conversation_id)
        `;
        await db.$executeRaw`
          INSERT INTO nlu_history_messages (id, conversation_id, role, content)
          VALUES (${freshId}::uuid, ${mixedConversation}::uuid, 'user', 'Turno reciente ficticio')
        `;
        await expect(purgeExpiredPrivateHistory(db)).resolves.toEqual({
          status: "purged",
          messages: 2,
        });
        await expect(
          db.$queryRaw`SELECT id FROM nlu_history_conversations`,
        ).resolves.toEqual([{ id: mixedConversation }]);
        await expect(
          db.$queryRaw`SELECT id FROM nlu_history_messages`,
        ).resolves.toEqual([{ id: freshId }]);
      } finally {
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.nlu_history_messages`;
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.nlu_history_conversations`;
      }
    });
  },
);

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "sweeps terminal metadata and private history on an idle host across multiple passes",
  async () => {
    await withSyntheticCustody(async (db) => {
      const [fixture] = await db.$queryRaw<Array<{ name: string }>>`
        SELECT current_schema()::text AS name
      `;
      if (!fixture || !/^a06_[a-f0-9]{32}$/.test(fixture.name))
        throw new Error("Private custody fixture schema required");
      const schema = Prisma.raw(fixture.name);
      const actorId = randomUUID();
      const sessionId = randomUUID();
      let stop: ReturnType<typeof startMlRetentionMaintenance> | undefined;
      try {
        await db.$executeRaw`CREATE TABLE ${schema}.ml_coordinator (LIKE public.ml_coordinator INCLUDING ALL)`;
        await db.$executeRaw`CREATE TABLE ${schema}.ml_jobs (LIKE public.ml_jobs INCLUDING ALL)`;
        await db.$executeRaw`CREATE TABLE ${schema}.nlu_feedback (LIKE public.nlu_feedback INCLUDING ALL)`;
        await db.$executeRaw`CREATE TABLE ${schema}.nlu_history_conversations (LIKE public.nlu_history_conversations INCLUDING ALL)`;
        await db.$executeRaw`CREATE TABLE ${schema}.nlu_history_messages (LIKE public.nlu_history_messages INCLUDING ALL)`;
        await db.$executeRaw`INSERT INTO ${schema}.ml_coordinator (singleton) VALUES (TRUE)`;

        async function seedExpired() {
          const jobId = randomUUID();
          const conversationId = randomUUID();
          await db.$transaction(async (tx) => {
            await tx.$executeRaw`
              INSERT INTO ${schema}.ml_jobs (id, user_id, owner_id, session_id, kind, status, admitted_at, wait_until, terminal_at)
              VALUES (${jobId}::uuid, ${actorId}::uuid, ${actorId}::uuid, ${sessionId}::uuid,
                'NLU', 'EXPIRED', statement_timestamp() - INTERVAL '20 minutes',
                statement_timestamp() - INTERVAL '19 minutes', statement_timestamp() - INTERVAL '19 minutes')
            `;
            await tx.$executeRaw`
              INSERT INTO ${schema}.nlu_history_conversations (id, actor_id, owner_id)
              VALUES (${conversationId}::uuid, ${actorId}::uuid, ${actorId}::uuid)
            `;
            await tx.$executeRaw`
              INSERT INTO ${schema}.nlu_history_messages (id, conversation_id, role, content, created_at, expires_at)
              VALUES (${randomUUID()}::uuid, ${conversationId}::uuid, 'user', 'Turno sintético vencido',
                statement_timestamp() - INTERVAL '721 hours', statement_timestamp() - INTERVAL '1 hour')
            `;
            await tx.$executeRaw`
              INSERT INTO ${schema}.nlu_feedback(job_id, actor_id, rating, created_at, expires_at)
              VALUES (${jobId}::uuid, ${actorId}::uuid, 'positive',
                statement_timestamp() - INTERVAL '721 hours', statement_timestamp() - INTERVAL '1 hour')
            `;
          });
          return { jobId, conversationId };
        }
        async function verifyExpired({
          jobId,
          conversationId,
        }: Awaited<ReturnType<typeof seedExpired>>) {
          await vi.waitFor(
            async () => {
              const [counts] = await db.$queryRaw<
                Array<{ jobs: bigint; messages: bigint; conversations: bigint }>
              >`
              SELECT (SELECT count(*) FROM ${schema}.ml_jobs WHERE id = ${jobId}::uuid) AS jobs,
                     (SELECT count(*) FROM ${schema}.nlu_history_messages WHERE conversation_id = ${conversationId}::uuid) AS messages,
                     (SELECT count(*) FROM ${schema}.nlu_history_conversations WHERE id = ${conversationId}::uuid) AS conversations
            `;
              expect(counts).toEqual({
                jobs: 0n,
                messages: 0n,
                conversations: 0n,
              });
            },
            { timeout: 5000, interval: 100 },
          );
        }
        const initial = await seedExpired();
        const unexpiredFeedback = randomUUID();
        await db.$executeRaw`
          INSERT INTO ${schema}.nlu_feedback(job_id, actor_id, rating)
          VALUES (${unexpiredFeedback}::uuid, ${actorId}::uuid, 'negative')
        `;
        stop = startMlRetentionMaintenance(db, () => new Date(), 1000);
        await verifyExpired(initial);
        await vi.waitFor(async () => {
          await expect(db.$queryRaw`
            SELECT job_id FROM ${schema}.nlu_feedback WHERE job_id = ${initial.jobId}::uuid
          `).resolves.toEqual([]);
        });
        await expect(db.$queryRaw`
          SELECT job_id AS id FROM ${schema}.nlu_feedback WHERE job_id = ${unexpiredFeedback}::uuid
        `).resolves.toEqual([{ id: unexpiredFeedback }]);
        const later = await seedExpired();
        await verifyExpired(later);
        await stop();
        const afterStop = await seedExpired();
        await pause(1200);
        await expect(
          db.$queryRaw`SELECT id FROM ${schema}.ml_jobs WHERE id = ${afterStop.jobId}::uuid`,
        ).resolves.toEqual([{ id: afterStop.jobId }]);
        await expect(
          db.$queryRaw`SELECT id FROM ${schema}.nlu_history_conversations WHERE id = ${afterStop.conversationId}::uuid`,
        ).resolves.toEqual([{ id: afterStop.conversationId }]);
      } finally {
        await stop?.();
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.nlu_feedback`;
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.nlu_history_messages`;
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.nlu_history_conversations`;
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.ml_coordinator`;
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.ml_jobs`;
      }
    });
  },
);

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "records authorized turns and never recreates an erased continuation",
  async () => {
    await withSyntheticCustody(async (db) => {
      const actorId = randomUUID();
      const clock = () => new Date();
      const message = {
        messages: [{ role: "user", content: "Consulta ficticia" }],
      };
      const session = await db.$transaction(async (tx) => {
        await tx.user.create({ data: { id: actorId } });
        return issueAuthenticatedSession(tx, actorId, null, clock());
      });
      try {
        if (session.status !== "issued")
          throw new Error("Synthetic session required");
        const scope = {
          actorId,
          ownerId: actorId,
          sessionId: session.sessionId,
          linkRevision: null,
        };
        const record = (conversationId?: string, intent = "CREATE_EVENT") =>
          recordPrivateHistoryTurn(
            db,
            session.accessToken,
            scope,
            conversationId,
            { ...message, intent },
            clock,
          );
        await expect(
          recordPrivateHistoryTurn(
            db,
            session.accessToken,
            { ...scope, sessionId: randomUUID() },
            undefined,
            message,
            clock,
          ),
        ).resolves.toEqual({ status: "not-found" });
        const created = await record();
        expect(created.status).toBe("recorded");
        if (created.status !== "recorded")
          throw new Error("Synthetic history required");
        const conversationId = created.conversationId;
        const target = { ownerId: actorId, conversationId };
        await expect(
          readPrivateHistory(db, session.accessToken, target, clock),
        ).resolves.toMatchObject({
          status: "ok",
          title: "Propuesta de creación",
          revision: 1,
        });
        await expect(
          renamePrivateHistory(
            db,
            session.accessToken,
            { ...target, revision: 1, title: "Título manual ficticio" },
            clock,
          ),
        ).resolves.toEqual({ status: "renamed", revision: 2 });
        await expect(record(conversationId, "QUERY_EVENTS")).resolves.toEqual(
          created,
        );
        const history = await readPrivateHistory(
          db,
          session.accessToken,
          target,
          clock,
        );
        expect(history).toMatchObject({
          status: "ok",
          title: "Título manual ficticio",
          revision: 2,
          messages: [message.messages[0], message.messages[0]],
        });
        await expect(
          erasePrivateHistory(
            db,
            session.accessToken,
            { scope: "conversation", conversationId },
            clock,
          ),
        ).resolves.toEqual({ status: "deleted" });
        await expect(record(conversationId)).resolves.toEqual({
          status: "not-found",
        });
        await expect(
          readPrivateHistory(db, session.accessToken, target, clock),
        ).resolves.toEqual({ status: "not-found" });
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
);
