import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@prisma/client";
import { expect, it, vi } from "vitest";
import { bindRunningExecution } from "../src/nlu-running-job.js";
import { digestOpaqueToken, generateOpaqueToken } from "../src/opaque-token.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";

it("does not deliver a result after the bound relationship revision changes", async () => {
  const url = process.env.DATABASE_URL;
  if (
    !url ||
    process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
    new URL(url).hostname !== "127.0.0.1" ||
    new URL(url).pathname !== "/agenda_test" ||
    !["", "?schema=public"].includes(new URL(url).search)
  )
    throw new Error("Requires an isolated synthetic agenda_test database");

  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const actorId = randomUUID();
  const ownerId = randomUUID();
  const linkId = randomUUID();
  const jobId = randomUUID();
  const fixtureSchema = "nlu_worker_" + jobId.replaceAll("-", "");
  const schema = Prisma.raw(fixtureSchema);
  const scoped = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: url,
      options: "-c search_path=" + fixtureSchema + ",public",
    }),
  });
  let schemaCreated = false;
  const executionToken = generateOpaqueToken();
  const userIds = { in: [actorId, ownerId] };
  const now = new Date();
  try {
    // Give this case its own coordinator row. Other integration suites share
    // the local PostgreSQL process and may claim the public singleton.
    await db.$executeRaw`CREATE SCHEMA ${schema}`;
    schemaCreated = true;
    await db.$executeRaw`
      CREATE TABLE ${schema}.ml_coordinator
      (LIKE public.ml_coordinator INCLUDING ALL)
    `;
    await db.$executeRaw`
      CREATE TABLE ${schema}.ml_jobs
      (LIKE public.ml_jobs INCLUDING ALL)
    `;
    const lease = await db.$transaction(async (tx) => {
      await tx.user.createMany({ data: [{ id: actorId }, { id: ownerId }] });
      await tx.ownerAssistantLink.create({
        data: {
          id: linkId,
          assistantId: actorId,
          ownerId,
          status: "ACTIVE",
          revision: 1,
        },
      });
      const session = await issueAuthenticatedSession(tx, actorId, null, now);
      if (session.status !== "issued")
        throw new Error("Synthetic session required");
      const generation = 7n;
      const deadline = new Date(now.getTime() + 60_000);
      await tx.$executeRaw`
        INSERT INTO ${schema}.ml_jobs (
          id,user_id,session_id,owner_id,kind,status,admitted_at,wait_until,
          started_at,execution_until,generation,execution_digest
        ) VALUES (
          ${jobId}::uuid,${actorId}::uuid,${session.sessionId}::uuid,${ownerId}::uuid,'NLU','RUNNING',
          ${now},${deadline},${now},${deadline},${generation},${digestOpaqueToken(executionToken)}
        )
      `;
      await tx.$executeRaw`
        INSERT INTO ${schema}.ml_coordinator (singleton,generation,active_job_id)
        VALUES (TRUE,${generation},${jobId}::uuid)
      `;
      return { generation, sessionId: session.sessionId };
    });
    const dispatch = {
      ...lease,
      jobId,
      executionToken,
      actorId,
      ownerId,
      signal: new AbortController().signal,
      linkRevision: 1,
    };
    const wrongRevision = vi.fn(async () => ({ status: "ready" }));
    await expect(
      bindRunningExecution(
        scoped,
        { ...dispatch, linkRevision: 2 },
        "NLU",
        wrongRevision,
      )(),
    ).resolves.toEqual({ status: "unavailable" });
    expect(wrongRevision).not.toHaveBeenCalled();

    const run = bindRunningExecution(scoped, dispatch, "NLU", async (job) => {
      expect(await job.isCurrent()).toBe(true);
      await db.ownerAssistantLink.update({
        where: { id: linkId },
        data: { revision: 2 },
      });
      expect(await job.isCurrent()).toBe(false);
      return { status: "ready" };
    });
    await expect(run()).resolves.toEqual({ status: "unavailable" });
  } finally {
    try {
      await scoped.$disconnect();
      if (schemaCreated) {
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.ml_coordinator`;
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.ml_jobs`;
        await db.$executeRaw`DROP SCHEMA ${schema}`;
      }
      await db.$transaction([
        db.refreshToken.deleteMany({ where: { session: { userId: userIds } } }),
        db.authSession.deleteMany({ where: { userId: userIds } }),
        db.ownerAssistantLink.deleteMany({ where: { id: linkId } }),
        db.user.deleteMany({ where: { id: userIds } }),
      ]);
    } finally {
      await db.$disconnect();
    }
  }
});
