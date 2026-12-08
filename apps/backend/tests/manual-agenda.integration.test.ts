import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { createManualAgendaService } from "../src/manual-agenda.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("A synthetic database is required");
}
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
afterAll(() => prisma.$disconnect());

const now = new Date("2026-12-07T12:00:00Z");
const fields = {
  title: "Consulta ficticia",
  reason: "Seguimiento",
  location: "Sala de pruebas",
  address: "Dirección ficticia",
  visibility: "PRIVATE",
  civilDate: "2026-12-07",
  timeZone: "America/Mexico_City",
  timeKind: "TIMED",
  startsAt: "2026-12-07T09:00:00-06:00",
  endsAt: "2026-12-07T10:00:00-06:00",
};

describe("manual agenda", () => {
  it("enforces write protection, calendar membership, privacy and current conflict confirmation", async () => {
    const [ownerId, assistantId, unrelatedId] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ];
    const calendarId = randomUUID();
    const linkId = randomUUID();
    const tokens = await prisma.$transaction(async (tx) => {
      await tx.user.createMany({
        data: [ownerId, assistantId, unrelatedId].map((id) => ({ id })),
      });
      await tx.calendar.create({ data: { id: calendarId, ownerId } });
      await tx.ownerAssistantLink.create({
        data: {
          id: linkId,
          ownerId,
          assistantId,
          status: "ACTIVE",
          revision: 1,
        },
      });
      const sessions = await Promise.all(
        [ownerId, assistantId, unrelatedId].map((userId) =>
          issueAuthenticatedSession(tx, userId, null, now),
        ),
      );
      return sessions.map((session) => {
        if (session.status !== "issued")
          throw new Error("Synthetic session issuance failed");
        return session.accessToken;
      });
    });
    const [ownerToken, assistantToken, unrelatedToken] = tokens;
    let protectedWrite = false;
    let failAudit = false;
    let afterClockRead: (() => void) | undefined;
    let currentTime = now;
    const service = createManualAgendaService({
      prisma,
      clock: () => {
        const observed = currentTime;
        afterClockRead?.();
        return observed;
      },
      isWriteProtected: async (tx) => {
        if (failAudit) {
          await tx.$queryRaw`SELECT set_config('agenda.test_fail_audit', 'true', true)`;
        }
        return protectedWrite;
      },
      conflictConfirmationKey: randomBytes(32),
    });

    try {
      expect(await service.create(ownerToken, calendarId, fields)).toEqual({
        status: "write-unavailable",
      });
      protectedWrite = true;
      expect(
        await service.create(ownerToken, calendarId, {
          ...fields,
          address: undefined,
        }),
      ).toEqual({ status: "invalid" });
      expect(
        await service.create(ownerToken, calendarId, {
          ...fields,
          startsAt: "2026-12-07T09:00:00-05:00",
        }),
      ).toEqual({ status: "invalid" });
      expect(await service.create(assistantToken, calendarId, fields)).toEqual({
        status: "not-found",
      });
      expect(
        await service.create(ownerToken, calendarId, fields),
      ).toMatchObject({
        status: "created",
        event: { priority: "NORMAL", modality: "IN_PERSON" },
      });
      expect(await service.list(unrelatedToken, calendarId)).toEqual({
        status: "not-found",
      });
      afterClockRead = () => {
        currentTime = new Date(now.getTime() + 15 * 60 * 1000);
      };
      expect(await service.list(unrelatedToken, calendarId)).toEqual({
        status: "unauthorized",
      });
      currentTime = now;
      expect(await service.create(unrelatedToken, calendarId, fields)).toEqual({
        status: "unauthorized",
      });
      currentTime = now;
      expect(
        await service.delete(unrelatedToken, calendarId, {
          eventId: randomUUID(),
          revision: 1,
        }),
      ).toEqual({ status: "unauthorized" });
      afterClockRead = undefined;
      currentTime = now;
      expect(await service.list(assistantToken, calendarId)).toEqual({
        status: "ok",
        events: [],
      });
      let clockReads = 0;
      afterClockRead = () => {
        clockReads += 1;
        if (clockReads === 2) {
          currentTime = new Date(now.getTime() + 15 * 60 * 1000);
        }
      };
      expect(await service.list(ownerToken, calendarId)).toEqual({
        status: "unauthorized",
      });
      afterClockRead = undefined;
      currentTime = now;

      const shared = {
        ...fields,
        visibility: "SHARED",
        startsAt: "2026-12-07T09:30:00-06:00",
      };
      const warning = await service.create(assistantToken, calendarId, shared);
      expect(warning).toEqual({
        status: "conflict",
        confirmation: expect.any(String),
        occupied: [
          {
            start: new Date("2026-12-07T15:00:00Z"),
            end: new Date("2026-12-07T16:00:00Z"),
          },
        ],
      });
      if (warning.status !== "conflict") throw new Error("Expected a conflict");
      expect(
        await service.create(
          assistantToken,
          calendarId,
          shared,
          warning.confirmation,
        ),
      ).toMatchObject({ status: "created", event: { visibility: "SHARED" } });
      expect(
        await service.create(
          assistantToken,
          calendarId,
          shared,
          warning.confirmation,
        ),
      ).toMatchObject({ status: "conflict" });
      expect(await prisma.event.count({ where: { calendarId } })).toBe(2);
      const privateEvent = await prisma.event.findFirstOrThrow({
        where: { calendarId, visibility: "PRIVATE" },
      });
      const mutation = { eventId: privateEvent.id, revision: 1 };
      expect(
        await prisma.eventChange.findUnique({
          where: {
            eventId_revision: { eventId: privateEvent.id, revision: 1 },
          },
        }),
      ).toMatchObject({ operation: "CREATED", actorId: ownerId });

      const unoccupied = {
        ...shared,
        startsAt: "2026-12-07T11:00:00-06:00",
        endsAt: "2026-12-07T12:00:00-06:00",
      };
      const requests = [
        { body: shared },
        { body: unoccupied, confirmation: warning.confirmation },
        { body: unoccupied },
      ];
      protectedWrite = false;
      for (const request of requests) {
        const acquired = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        const blocking = prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM calendars WHERE id = ${calendarId}::uuid FOR UPDATE`;
          acquired.resolve();
          await release.promise;
        });
        let waiting: ReturnType<typeof service.create> | undefined;
        try {
          await acquired.promise;
          const authenticated = Promise.withResolvers<void>();
          afterClockRead = authenticated.resolve;
          waiting = service.create(
            assistantToken,
            calendarId,
            request.body,
            request.confirmation,
          );
          await authenticated.promise;
          currentTime = new Date(now.getTime() + 15 * 60 * 1000);
          release.resolve();
          expect(await waiting).toEqual({ status: "unauthorized" });
        } finally {
          release.resolve();
          await Promise.allSettled([blocking, waiting]);
          afterClockRead = undefined;
          currentTime = now;
        }
      }

      protectedWrite = true;

      await prisma.$executeRaw`
        CREATE FUNCTION agenda_test_event_change_failure() RETURNS trigger
        LANGUAGE plpgsql AS $body$
        BEGIN
          IF current_setting('agenda.test_fail_audit', true) = 'true' THEN
            RAISE EXCEPTION 'Synthetic audit failure';
          END IF;
          RETURN NEW;
        END;
        $body$
      `;
      try {
        await prisma.$executeRaw`
          CREATE TRIGGER agenda_test_event_change_failure BEFORE INSERT ON event_changes
          FOR EACH ROW EXECUTE FUNCTION agenda_test_event_change_failure()
        `;
        failAudit = true;
        const otherSlot = {
          ...fields,
          startsAt: "2026-12-07T11:00:00-06:00",
          endsAt: "2026-12-07T12:00:00-06:00",
        };
        await expect(
          service.create(ownerToken, calendarId, otherSlot),
        ).rejects.toThrow("Synthetic audit failure");
        expect(await prisma.event.count({ where: { calendarId } })).toBe(2);
      } finally {
        failAudit = false;
        await prisma.$executeRaw`DROP TRIGGER IF EXISTS agenda_test_event_change_failure ON event_changes`;
        await prisma.$executeRaw`DROP FUNCTION agenda_test_event_change_failure()`;
      }

      expect(
        await service.search(assistantToken, calendarId, { text: "CONSULTA" }),
      ).toMatchObject({ status: "ok", events: [{ visibility: "SHARED" }] });
      expect(
        await service.delete(assistantToken, calendarId, mutation),
      ).toEqual({ status: "not-found" });
      expect(
        await service.edit(ownerToken, calendarId, mutation, {
          ...fields,
          title: "Consulta corregida",
          startsAt: "2026-12-07T08:00:00-06:00",
          endsAt: "2026-12-07T09:00:00-06:00",
        }),
      ).toMatchObject({ status: "ok", event: { revision: 2 } });
      expect(await service.cancel(ownerToken, calendarId, mutation)).toEqual({
        status: "stale-revision",
      });
      expect(
        await service.cancel(ownerToken, calendarId, {
          ...mutation,
          revision: 2,
        }),
      ).toMatchObject({
        status: "ok",
        event: { revision: 3, cancelledAt: now, deletedAt: null },
      });
      expect(
        await service.delete(ownerToken, calendarId, {
          ...mutation,
          revision: 3,
        }),
      ).toMatchObject({ status: "ok", event: { revision: 4, deletedAt: now } });
      expect(
        await service.search(ownerToken, calendarId, { text: "corregida" }),
      ).toEqual({ status: "ok", events: [] });
      expect(
        await service.restore(unrelatedToken, calendarId, {
          ...mutation,
          revision: 4,
        }),
      ).toEqual({ status: "not-found" });
      expect(
        await service.restore(ownerToken, calendarId, {
          ...mutation,
          revision: 4,
        }),
      ).toMatchObject({
        status: "ok",
        event: { revision: 5, deletedAt: null, cancelledAt: now },
      });
      expect(
        await prisma.eventChange.findMany({
          where: { eventId: privateEvent.id },
          orderBy: { revision: "asc" },
          select: { operation: true },
        }),
      ).toMatchObject([
        { operation: "CREATED" },
        { operation: "EDITED" },
        { operation: "CANCELLED" },
        { operation: "DELETED" },
        { operation: "RESTORED" },
      ]);

      expect(
        await prisma.eventRevisionSnapshot.findUnique({
          where: {
            eventId_revision: { eventId: privateEvent.id, revision: 1 },
          },
        }),
      ).toMatchObject({ content: { title: fields.title } });

      const workEvent = await prisma.event.findFirstOrThrow({
        where: { calendarId, visibility: "SHARED" },
      });
      const workTarget = { eventId: workEvent.id, revision: 1 };
      expect(
        await service.edit(ownerToken, calendarId, workTarget, fields),
      ).toEqual({
        status: "privatization-required",
      });
      expect(
        await prisma.event.findUnique({ where: { id: workTarget.eventId } }),
      ).toMatchObject({ visibility: "SHARED", revision: 1 });
      expect(
        await prisma.eventChange.count({
          where: { eventId: workTarget.eventId },
        }),
      ).toBe(1);
      expect(
        await service.delete(ownerToken, calendarId, workTarget),
      ).toMatchObject({ status: "ok", event: { revision: 2 } });
      expect(
        await service.create(ownerToken, calendarId, fields),
      ).toMatchObject({ status: "created" });
      const restoreTarget = { ...workTarget, revision: 2 };
      const restoreWarning = await service.restore(
        ownerToken,
        calendarId,
        restoreTarget,
      );
      expect(restoreWarning).toMatchObject({
        status: "conflict",
        confirmation: expect.any(String),
      });
      if (restoreWarning.status !== "conflict")
        throw new Error("Expected a restore conflict");
      expect(
        await service.restore(
          ownerToken,
          calendarId,
          restoreTarget,
          restoreWarning.confirmation,
        ),
      ).toMatchObject({
        status: "ok",
        event: { revision: 3, deletedAt: null },
      });
      expect(
        await service.delete(ownerToken, calendarId, {
          ...workTarget,
          revision: 3,
        }),
      ).toMatchObject({ status: "ok", event: { revision: 4 } });
      currentTime = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
      const laterSession = await prisma.$transaction((tx) =>
        issueAuthenticatedSession(tx, ownerId, null, currentTime),
      );
      if (laterSession.status !== "issued")
        throw new Error("Synthetic login failed");
      expect(
        await service.restore(laterSession.accessToken, calendarId, {
          ...workTarget,
          revision: 4,
        }),
      ).toEqual({ status: "not-restorable" });
      currentTime = now;

      await prisma.ownerAssistantLink.update({
        where: { id: linkId },
        data: { status: "REVOKED", revision: 2 },
      });
      expect(await service.list(assistantToken, calendarId)).toEqual({
        status: "not-found",
      });
    } finally {
      await prisma.$transaction(async (tx) => {
        const eventIds = await tx.event.findMany({
          where: { calendarId },
          select: { id: true },
        });
        await tx.eventChange.deleteMany({
          where: { eventId: { in: eventIds.map(({ id }) => id) } },
        });
        await tx.eventRevisionSnapshot.deleteMany({
          where: { event: { calendarId } },
        });
        await tx.event.deleteMany({ where: { calendarId } });
        await tx.ownerAssistantLink.delete({ where: { id: linkId } });
        await tx.calendar.delete({ where: { id: calendarId } });
        const userId = { in: [ownerId, assistantId, unrelatedId] };
        await tx.refreshToken.deleteMany({ where: { session: { userId } } });
        await tx.authSession.deleteMany({ where: { userId } });
        await tx.user.deleteMany({ where: { id: userId } });
      });
    }
  });
});
