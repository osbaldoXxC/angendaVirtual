import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { expect, it } from "vitest";
import {
  admitMlJob,
  cancelMlJob,
  finishStoppedMlGrant,
  getMlJobStatus,
  promoteMlJob,
} from "../src/ml-coordinator.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

it.skipIf(process.env.AGENDA_TEST_PREPARED !== "1")(
  "writes admission and cancellation under prepared recovery authority",
  async () => {
    await withSyntheticCustody(async (db) => {
      // An isolated coordinator and jobs table avoids changing the singleton
      // used by other suites in the same synthetic cluster.
      const [current] = await db.$queryRaw<Array<{ name: string }>>`
        SELECT current_schema()::text AS name
      `;
      if (!current || !/^a06_[a-f0-9]{32}$/.test(current.name))
        throw new Error("Private custody fixture schema required");
      const schema = Prisma.raw(current.name);
      const ownerId = randomUUID();
      const calendarId = randomUUID();
      const clock = () => new Date();
      try {
        await db.$executeRaw`CREATE TABLE ${schema}.ml_coordinator (LIKE public.ml_coordinator INCLUDING ALL)`;
        await db.$executeRaw`CREATE TABLE ${schema}.ml_jobs (LIKE public.ml_jobs INCLUDING ALL)`;
        await db.$executeRaw`INSERT INTO ${schema}.ml_coordinator (singleton) VALUES (TRUE)`;
        const session = await db.$transaction(async (tx) => {
          await tx.user.create({ data: { id: ownerId } });
          await tx.calendar.create({ data: { id: calendarId, ownerId } });
          return issueAuthenticatedSession(tx, ownerId, null, clock());
        });
        if (session.status !== "issued")
          throw new Error("Synthetic session required");

        // A different client wrapper cannot inherit the custody authorization.
        const unguarded = new Proxy(db, {});
        await expect(
          admitMlJob(
            unguarded,
            session.accessToken,
            { ownerId, kind: "NLU" },
            clock,
          ),
        ).resolves.toEqual({
          status: "unavailable",
        });
        await expect(db.mlJob.count({ where: { ownerId } })).resolves.toBe(0);

        const result = await admitMlJob(
          db,
          session.accessToken,
          { ownerId, kind: "NLU" },
          clock,
        );
        expect(result.status).toBe("admitted");
        if (result.status !== "admitted")
          throw new Error("Expected guarded admission");
        await expect(
          getMlJobStatus(db, session.accessToken, result.jobId, clock),
        ).resolves.toEqual({
          status: "WAITING",
        });
        await expect(
          cancelMlJob(unguarded, session.accessToken, result.jobId, clock),
        ).resolves.toEqual({
          status: "unavailable",
        });
        await expect(
          cancelMlJob(db, session.accessToken, result.jobId, clock),
        ).resolves.toEqual({
          status: "cancelled",
        });
        await expect(
          getMlJobStatus(db, session.accessToken, result.jobId, clock),
        ).resolves.toEqual({
          status: "CANCELLED",
        });
        await expect(
          cancelMlJob(db, session.accessToken, result.jobId, clock),
        ).resolves.toEqual({ status: "cancelled" });
        for (let queued = 0; queued < 5; queued++) {
          await expect(
            admitMlJob(
              db,
              session.accessToken,
              { ownerId, kind: "NLU" },
              clock,
            ),
          ).resolves.toMatchObject({ status: "admitted" });
        }
        await expect(
          admitMlJob(db, session.accessToken, { ownerId, kind: "NLU" }, clock),
        ).resolves.toEqual({ status: "saturated" });

        const pending = await db.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM ${schema}.ml_jobs
          WHERE owner_id = ${ownerId}::uuid AND status = 'WAITING'
          ORDER BY admitted_at, id
        `;
        expect(pending).toHaveLength(5);
        const grant = {
          jobId: pending[0].id,
          grantId: randomUUID(),
          deadlineMs: clock().getTime() + 60_000,
          accessToken: session.accessToken,
          linkRevision: null,
          signal: new AbortController().signal,
          isCoordinatorCurrent: async () => true,
        };
        await expect(promoteMlJob(unguarded, grant, clock)).resolves.toEqual({
          status: "unavailable",
        });
        await expect(
          promoteMlJob(
            db,
            { ...grant, isCoordinatorCurrent: async () => false },
            clock,
          ),
        ).resolves.toEqual({ status: "unavailable" });
        const running = await promoteMlJob(db, grant, clock);
        expect(running.status).toBe("running");
        if (running.status !== "running")
          throw new Error("Grant not projected");
        await expect(
          getMlJobStatus(db, session.accessToken, grant.jobId, clock),
        ).resolves.toEqual({ status: "RUNNING" });
        await expect(
          promoteMlJob(
            db,
            { ...grant, jobId: pending[1].id, grantId: randomUUID() },
            clock,
          ),
        ).resolves.toEqual({ status: "unavailable" });
        await expect(
          cancelMlJob(db, session.accessToken, grant.jobId, clock),
        ).resolves.toEqual({ status: "cancellation-pending" });
        await expect(
          finishStoppedMlGrant(
            db,
            { ...running.dispatch, executionToken: generateOpaqueToken() },
            "succeeded",
            clock,
          ),
        ).resolves.toEqual({ status: "stale" });
        await expect(
          finishStoppedMlGrant(unguarded, running.dispatch, "succeeded", clock),
        ).resolves.toEqual({ status: "unavailable" });
        await expect(
          getMlJobStatus(db, session.accessToken, grant.jobId, clock),
        ).resolves.toEqual({ status: "CANCEL_REQUESTED" });
        for (let attempt = 0; attempt < 2; attempt++) {
          await expect(
            finishStoppedMlGrant(db, running.dispatch, "succeeded", clock),
          ).resolves.toEqual({ status: "finished" });
        }
        await expect(
          getMlJobStatus(db, session.accessToken, grant.jobId, clock),
        ).resolves.toEqual({ status: "CANCELLED" });
      } finally {
        await db.$transaction([
          db.refreshToken.deleteMany({
            where: { session: { userId: ownerId } },
          }),
          db.authSession.deleteMany({ where: { userId: ownerId } }),
          db.calendar.deleteMany({ where: { id: calendarId } }),
          db.user.deleteMany({ where: { id: ownerId } }),
        ]);
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.ml_jobs`;
        await db.$executeRaw`DROP TABLE IF EXISTS ${schema}.ml_coordinator`;
      }
    });
  },
);
