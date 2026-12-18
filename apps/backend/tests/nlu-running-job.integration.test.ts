import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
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
    new URL(url).search
  )
    throw new Error("Requires an isolated synthetic agenda_test database");

  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const actorId = randomUUID();
  const ownerId = randomUUID();
  const linkId = randomUUID();
  const jobId = randomUUID();
  const executionToken = generateOpaqueToken();
  const userIds = { in: [actorId, ownerId] };
  const now = new Date();
  try {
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
      const slot = await tx.mlCoordinator.findUniqueOrThrow({
        where: { singleton: true },
      });
      const generation = slot.generation + 1n;
      const deadline = new Date(now.getTime() + 60_000);
      await tx.mlJob.create({
        data: {
          id: jobId,
          userId: actorId,
          ownerId,
          sessionId: session.sessionId,
          kind: "NLU",
          status: "RUNNING",
          admittedAt: now,
          waitUntil: deadline,
          startedAt: now,
          executionUntil: deadline,
          generation,
          executionDigest: digestOpaqueToken(executionToken),
        },
      });
      const claim = await tx.mlCoordinator.updateMany({
        where: {
          singleton: true,
          activeJobId: null,
          generation: slot.generation,
        },
        data: { activeJobId: jobId, generation },
      });
      if (claim.count !== 1) throw new Error("Synthetic slot already occupied");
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
        db,
        { ...dispatch, linkRevision: 2 },
        "NLU",
        wrongRevision,
      )(),
    ).resolves.toEqual({ status: "unavailable" });
    expect(wrongRevision).not.toHaveBeenCalled();

    const run = bindRunningExecution(db, dispatch, "NLU", async (job) => {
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
      await db.$transaction([
        db.mlCoordinator.updateMany({
          where: { singleton: true, activeJobId: jobId },
          data: { activeJobId: null },
        }),
        db.mlJob.deleteMany({ where: { id: jobId } }),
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
