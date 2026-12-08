import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { createManualAgendaService } from "../src/manual-agenda.js";
import { createAgendaCatalogService } from "../src/agenda-catalog.js";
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

  it("normalizes and combines search filters before applying deterministic pagination and access", async () => {
    const ownerId = randomUUID();
    const assistantId = randomUUID();
    const calendarId = randomUUID();
    const linkId = randomUUID();
    const [ownerToken, assistantToken] = await prisma.$transaction(
      async (tx) => {
        await tx.user.createMany({
          data: [{ id: ownerId }, { id: assistantId }],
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
          [ownerId, assistantId].map((userId) =>
            issueAuthenticatedSession(tx, userId, null, now),
          ),
        );
        return sessions.map((session) => {
          if (session.status !== "issued")
            throw new Error("Synthetic login failed");
          return session.accessToken;
        });
      },
    );
    const service = createManualAgendaService({
      prisma,
      clock: () => now,
      isWriteProtected: async () => true,
      conflictConfirmationKey: randomBytes(32),
    });
    try {
      await prisma.event.createMany({
        data: Array.from({ length: 27 }, (_, index) => ({
          id: randomUUID(),
          calendarId,
          createdById: ownerId,
          title: "  CONSULTA   Médica  ",
          reason: "Revisión anual",
          location: "Clínica Norte",
          address: "Prueba",
          visibility: index === 0 ? "PRIVATE" : "SHARED",
          priority: "NORMAL",
          modality: "IN_PERSON",
          timeKind: "DATE_ONLY",
          civilDate: new Date("2026-12-07"),
          timeZone: "America/Mexico_City",
        })),
      });
      const filters = {
        title: "consulta medica",
        reason: "REVISION  anual",
        location: "clinica norte",
        date: "2026-12-07",
        priority: "NORMAL",
      };
      const first = await service.search(ownerToken, calendarId, filters);
      const second = await service.search(ownerToken, calendarId, {
        ...filters,
        page: "2",
      });
      expect(first.status).toBe("ok");
      expect(second.status).toBe("ok");
      if (first.status !== "ok" || second.status !== "ok")
        throw new Error("Search failed");
      expect(first.events).toHaveLength(25);
      expect(second.events).toHaveLength(2);
      const ids = [...first.events, ...second.events].map(({ id }) => id);
      expect(ids).toEqual([...ids].sort());
      expect(new Set(ids).size).toBe(27);
      const assistantResults = await service.search(
        assistantToken,
        calendarId,
        { text: "mEdIcA", pageSize: "100" },
      );
      expect(assistantResults.status).toBe("ok");
      if (assistantResults.status !== "ok")
        throw new Error("Assistant search failed");
      expect(assistantResults.events).toHaveLength(26);
      expect(
        assistantResults.events.every(
          ({ visibility }) => visibility === "SHARED",
        ),
      ).toBe(true);
      expect(
        await service.search(ownerToken, calendarId, {
          title: "medica",
          reason: "ausente",
        }),
      ).toMatchObject({ status: "ok", events: [] });
      const literalId = assistantResults.events[0].id;
      await prisma.event.update({
        where: { id: literalId },
        data: { title: "Oferta 100%_Real\\ Archivo", reason: "Revisión anual" },
      });
      for (const literal of ["%", "_", "\\"]) {
        const result = await service.search(ownerToken, calendarId, {
          title: literal,
        });
        expect(result.status).toBe("ok");
        if (result.status !== "ok") throw new Error("Literal search failed");
        expect(result.events.map(({ id }) => id)).toEqual([literalId]);
      }
      const accent = await service.search(ownerToken, calendarId, {
        reason: "revisio\u0301n",
      });
      expect(accent.status).toBe("ok");
      if (accent.status !== "ok") throw new Error("Accent search failed");
      expect(accent.events).toHaveLength(25);

      let reading: ReturnType<typeof service.search> | undefined;
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM calendars WHERE id = ${calendarId}::uuid FOR UPDATE`;
        await tx.event.update({
          where: { id: literalId },
          data: { visibility: "PRIVATE" },
        });
        reading = service.search(assistantToken, calendarId, {
          pageSize: "100",
        });
        let blocked = false;
        for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
          await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
          const rows = await tx.$queryRaw<Array<{ blocked: boolean }>>`
            SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
                AND wait_event_type = 'Lock'
                AND query LIKE '%SELECT owner_id FROM calendars%'
            ) AS blocked
          `;
          blocked = rows[0].blocked;
          if (!blocked) await tx.$executeRaw`SELECT pg_sleep(0.02)`;
        }
        expect(blocked).toBe(true);
      });
      const afterPrivacyChange = await reading;
      expect(afterPrivacyChange?.status).toBe("ok");
      if (!afterPrivacyChange || afterPrivacyChange.status !== "ok")
        throw new Error("Concurrent search failed");
      expect(afterPrivacyChange.events).toHaveLength(25);
      expect(afterPrivacyChange.events.some(({ id }) => id === literalId)).toBe(
        false,
      );

      expect(
        await service.search(ownerToken, calendarId, { page: "0" }),
      ).toEqual({ status: "invalid" });
      expect(
        await service.search(ownerToken, calendarId, { pageSize: "101" }),
      ).toEqual({ status: "invalid" });
    } finally {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          DELETE FROM event_history_access
          WHERE event_id IN (SELECT id FROM events WHERE calendar_id = ${calendarId}::uuid)
        `;
        await tx.event.deleteMany({ where: { calendarId } });
      });
      await prisma.ownerAssistantLink.delete({ where: { id: linkId } });
      await prisma.calendar.delete({ where: { id: calendarId } });
      const userId = { in: [ownerId, assistantId] };
      await prisma.refreshToken.deleteMany({ where: { session: { userId } } });
      await prisma.authSession.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
  });
});

it("authorizes category changes and protects cross-calendar references", async () => {
  const [
    ownerId,
    assistantId,
    otherId,
    calendarId,
    otherCalendarId,
    eventId,
    categoryId,
    foreignId,
  ] = Array.from({ length: 8 }, () => randomUUID());
  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.createMany({
      data: [ownerId, assistantId, otherId].map((id) => ({ id })),
    });
    await tx.calendar.createMany({
      data: [
        { id: calendarId, ownerId },
        { id: otherCalendarId, ownerId: otherId },
      ],
    });
    await tx.ownerAssistantLink.create({
      data: {
        id: randomUUID(),
        ownerId,
        assistantId,
        status: "ACTIVE",
        revision: 1,
      },
    });
    await tx.event.create({
      data: {
        id: eventId,
        calendarId,
        createdById: ownerId,
        title: "Cita",
        reason: "Motivo",
        location: "Lugar",
        address: "Dirección",
        visibility: "SHARED",
        timeKind: "DATE_ONLY",
        civilDate: now,
        timeZone: "America/Mexico_City",
      },
    });
    await tx.agendaCatalogEntry.createMany({
      data: [
        {
          id: categoryId,
          calendarId,
          kind: "CATEGORY",
          name: "Propia",
          color: "blue",
        },
        {
          id: foreignId,
          calendarId: otherCalendarId,
          kind: "CATEGORY",
          name: "Ajena",
          color: "red",
        },
      ],
    });
    const results = await Promise.all(
      [ownerId, assistantId].map((id) =>
        issueAuthenticatedSession(tx, id, null, now),
      ),
    );
    return results.map((result) => {
      if (result.status !== "issued") throw new Error("Session failed");
      return result.accessToken;
    });
  });
  let writeProtected = true;
  const service = createManualAgendaService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => writeProtected,
    conflictConfirmationKey: randomBytes(32),
  });
  const target = { eventId, revision: 1 };
  expect(
    await service.setCategories(tokens[1], calendarId, target, {
      categoryIds: [categoryId],
    }),
  ).toEqual({ status: "not-found" });
  expect(
    await service.setCategories(tokens[0], calendarId, target, {
      categoryIds: [foreignId],
    }),
  ).toEqual({ status: "invalid" });
  await expect(
    prisma.eventCategory.create({
      data: {
        eventId,
        calendarId,
        categoryId: foreignId,
      },
    }),
  ).rejects.toThrow();
  expect(
    await service.setCategories(tokens[0], calendarId, target, {
      categoryIds: [categoryId, categoryId],
    }),
  ).toEqual({ status: "invalid" });
  writeProtected = false;
  expect(
    await service.setCategories(tokens[0], calendarId, target, {
      categoryIds: [categoryId],
    }),
  ).toEqual({ status: "write-unavailable" });
  writeProtected = true;
  expect(
    await service.setCategories(tokens[0], calendarId, target, {
      categoryIds: [categoryId],
    }),
  ).toMatchObject({ status: "ok", event: { revision: 2 } });
  expect(
    await service.setCategories(tokens[0], calendarId, target, {
      categoryIds: [],
    }),
  ).toEqual({ status: "stale-revision" });
  expect(
    await service.search(tokens[0], calendarId, { category: categoryId }),
  ).toMatchObject({
    status: "ok",
    events: [{ id: eventId, categoryIds: [categoryId] }],
  });
  expect(
    await service.search(tokens[1], calendarId, { text: "propia" }),
  ).toMatchObject({
    status: "ok",
    events: [{ id: eventId }],
  });
  expect(
    await prisma.eventRevisionSnapshot.findUnique({
      where: { eventId_revision: { eventId, revision: 1 } },
    }),
  ).toMatchObject({ content: { categoryIds: [] } });
  expect(
    await service.create(tokens[1], calendarId, {
      ...fields,
      visibility: "SHARED",
      civilDate: "2026-12-09",
      startsAt: "2026-12-09T09:00:00-06:00",
      endsAt: "2026-12-09T10:00:00-06:00",
      categoryIds: [categoryId],
    }),
  ).toMatchObject({ status: "created" });
  const simultaneous = await Promise.all([
    service.setCategories(
      tokens[0],
      calendarId,
      { eventId, revision: 2 },
      { categoryIds: [] },
    ),
    service.setCategories(
      tokens[0],
      calendarId,
      { eventId, revision: 2 },
      { categoryIds: [categoryId] },
    ),
  ]);
  expect(simultaneous.map((result) => result.status).sort()).toEqual([
    "ok",
    "stale-revision",
  ]);
  expect(
    await prisma.eventRevisionSnapshot.findUnique({
      where: { eventId_revision: { eventId, revision: 2 } },
    }),
  ).toMatchObject({ content: { categoryIds: [categoryId] } });
  const beforeExpiry = await prisma.eventCategory.findMany({
    where: { eventId },
  });
  let clockReads = 0;
  const expiringService = createManualAgendaService({
    prisma,
    clock: () =>
      ++clockReads < 5 ? now : new Date(now.getTime() + 15 * 60 * 1000),
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
  });
  expect(
    await expiringService.setCategories(
      tokens[0],
      calendarId,
      { eventId, revision: 3 },
      { categoryIds: [] },
    ),
  ).toEqual({ status: "unauthorized" });
  expect(await prisma.eventCategory.findMany({ where: { eventId } })).toEqual(
    beforeExpiry,
  );
  expect(
    await prisma.event.findUnique({ where: { id: eventId } }),
  ).toMatchObject({ revision: 3 });
  expect(
    await prisma.eventRevisionSnapshot.findUnique({
      where: { eventId_revision: { eventId, revision: 3 } },
    }),
  ).toBeNull();
});

it("keeps assigned custom modality names historical and enforces ownership", async () => {
  const [ownerId, assistantId, otherId, calendarId, otherCalendarId] =
    Array.from({ length: 5 }, () => randomUUID());
  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.createMany({
      data: [ownerId, assistantId, otherId].map((id) => ({ id })),
    });
    await tx.calendar.createMany({
      data: [
        { id: calendarId, ownerId },
        { id: otherCalendarId, ownerId: otherId },
      ],
    });
    await tx.ownerAssistantLink.create({
      data: {
        id: randomUUID(),
        ownerId,
        assistantId,
        status: "ACTIVE",
        revision: 1,
      },
    });
    const sessions = await Promise.all(
      [ownerId, assistantId].map((id) =>
        issueAuthenticatedSession(tx, id, null, now),
      ),
    );
    return sessions.map((session) => {
      if (session.status !== "issued") throw new Error("session");
      return session.accessToken;
    });
  });
  const catalog = createAgendaCatalogService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    isCategoryColorAllowed: () => true,
  });
  const agenda = createManualAgendaService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
  });
  const custom = await catalog.create(tokens[0], calendarId, {
    kind: "MODALITY",
    name: "Original",
  });
  if (custom.status !== "created") throw new Error("fixture");
  const foreignModalityId = randomUUID();
  const foreignCategoryId = randomUUID();
  await prisma.agendaCatalogEntry.createMany({
    data: [
      {
        id: foreignModalityId,
        calendarId: otherCalendarId,
        kind: "MODALITY",
        name: "Ajena",
      },
      {
        id: foreignCategoryId,
        calendarId,
        kind: "CATEGORY",
        name: "Categoría",
        color: "blue",
      },
    ],
  });
  const body = {
    ...fields,
    visibility: "SHARED",
    modality: "CUSTOM",
    customModalityId: custom.entry.id,
    civilDate: "2026-12-09",
    startsAt: "2026-12-09T09:00:00-06:00",
    endsAt: "2026-12-09T10:00:00-06:00",
  };
  expect(await agenda.create(tokens[0], otherCalendarId, body)).toEqual({
    status: "not-found",
  });
  expect(
    await agenda.create(tokens[0], calendarId, {
      ...body,
      customModalityId: foreignModalityId,
    }),
  ).toEqual({ status: "invalid" });
  expect(
    await agenda.create(tokens[0], calendarId, {
      ...body,
      customModalityId: foreignCategoryId,
    }),
  ).toEqual({ status: "invalid" });
  expect(
    await agenda.create(tokens[0], calendarId, {
      ...body,
      modality: "VIRTUAL",
    }),
  ).toEqual({ status: "invalid" });
  const created = await agenda.create(tokens[1], calendarId, body);
  if (created.status !== "created") throw new Error("event fixture");
  await expect(prisma.$executeRaw`
    UPDATE events SET custom_modality_id = ${foreignModalityId}::uuid WHERE id = ${created.event.id}::uuid
  `).rejects.toThrow();
  await expect(prisma.$executeRaw`
    UPDATE events SET custom_modality_id = ${foreignCategoryId}::uuid WHERE id = ${created.event.id}::uuid
  `).rejects.toThrow();
  expect(created.event).toMatchObject({
    modality: "CUSTOM",
    customModalityId: custom.entry.id,
    customModalityName: "Original",
  });
  expect(
    await agenda.search(tokens[1], calendarId, {
      customModality: custom.entry.id,
    }),
  ).toMatchObject({
    status: "ok",
    events: [{ id: created.event.id, customModalityName: "Original" }],
  });
  expect(
    await catalog.changeRetirement(
      tokens[0],
      calendarId,
      custom.entry.id,
      "MODALITY",
      1,
      "retire",
    ),
  ).toEqual({ status: "active-associations" });
  expect(
    await catalog.renameModality(tokens[0], calendarId, custom.entry.id, {
      name: "Nuevo",
      revision: 1,
    }),
  ).toMatchObject({ status: "ok" });
  expect(
    await agenda.get(tokens[0], calendarId, created.event.id),
  ).toMatchObject({ status: "ok", event: { customModalityName: "Nuevo" } });
  expect(
    await agenda.edit(
      tokens[1],
      calendarId,
      { eventId: created.event.id, revision: 1 },
      body,
    ),
  ).toEqual({ status: "not-found" });
  const edited = await agenda.edit(
    tokens[0],
    calendarId,
    { eventId: created.event.id, revision: 1 },
    { ...body, title: "Cambiada" },
  );
  expect(edited).toMatchObject({
    status: "ok",
    event: { customModalityName: "Nuevo", revision: 2 },
  });
  expect(
    await prisma.eventRevisionSnapshot.findUnique({
      where: { eventId_revision: { eventId: created.event.id, revision: 1 } },
    }),
  ).toMatchObject({ content: { customModalityName: "Original" } });
  const baseEdit = await agenda.edit(
    tokens[0],
    calendarId,
    { eventId: created.event.id, revision: 2 },
    {
      ...fields,
      visibility: "SHARED",
      civilDate: "2026-12-09",
      startsAt: "2026-12-09T09:00:00-06:00",
      endsAt: "2026-12-09T10:00:00-06:00",
    },
  );
  expect(baseEdit).toMatchObject({
    status: "ok",
    event: {
      modality: "IN_PERSON",
      customModalityId: null,
      customModalityName: null,
    },
  });
  expect(
    await catalog.changeRetirement(
      tokens[0],
      calendarId,
      custom.entry.id,
      "MODALITY",
      2,
      "retire",
    ),
  ).toMatchObject({ status: "ok" });
  expect(
    await agenda.create(tokens[0], calendarId, {
      ...body,
      civilDate: "2026-12-10",
      startsAt: "2026-12-10T09:00:00-06:00",
      endsAt: "2026-12-10T10:00:00-06:00",
    }),
  ).toEqual({ status: "invalid" });
  const racingModality = await catalog.create(tokens[0], calendarId, {
    kind: "MODALITY",
    name: "Concurrente",
  });
  if (racingModality.status !== "created") throw new Error("race fixture");
  const [createdInRace, retiredInRace] = await Promise.all([
    agenda.create(tokens[0], calendarId, {
      ...body,
      customModalityId: racingModality.entry.id,
      civilDate: "2026-12-11",
      startsAt: "2026-12-11T09:00:00-06:00",
      endsAt: "2026-12-11T10:00:00-06:00",
    }),
    catalog.changeRetirement(
      tokens[0],
      calendarId,
      racingModality.entry.id,
      "MODALITY",
      1,
      "retire",
    ),
  ]);
  expect([createdInRace.status, retiredInRace.status]).toEqual(
    createdInRace.status === "created"
      ? ["created", "active-associations"]
      : ["invalid", "ok"],
  );
  const historicalModality = await catalog.create(tokens[0], calendarId, {
    kind: "MODALITY",
    name: "Nombre histórico",
  });
  if (historicalModality.status !== "created")
    throw new Error("history fixture");
  const historicalEvent = await agenda.create(tokens[0], calendarId, {
    ...body,
    customModalityId: historicalModality.entry.id,
    civilDate: "2026-12-01",
    startsAt: "2026-12-01T09:00:00-06:00",
    endsAt: "2026-12-01T10:00:00-06:00",
  });
  if (historicalEvent.status !== "created")
    throw new Error("event history fixture");
  expect(
    await catalog.renameModality(
      tokens[0],
      calendarId,
      historicalModality.entry.id,
      {
        name: "Nombre vigente",
        revision: 1,
      },
    ),
  ).toMatchObject({ status: "ok" });
  expect(
    await agenda.get(tokens[0], calendarId, historicalEvent.event.id),
  ).toMatchObject({
    status: "ok",
    event: { customModalityName: "Nombre vigente" },
  });
  expect(
    await catalog.changeRetirement(
      tokens[0],
      calendarId,
      historicalModality.entry.id,
      "MODALITY",
      2,
      "retire",
    ),
  ).toMatchObject({ status: "ok" });
  expect(
    await agenda.get(tokens[0], calendarId, historicalEvent.event.id),
  ).toMatchObject({
    status: "ok",
    event: { customModalityName: "Nombre histórico" },
  });
});

it("projects authorized availability without exposing private event details", async () => {
  const [ownerId, assistantId, otherId, calendarId, linkId] = Array.from(
    { length: 5 },
    () => randomUUID(),
  );
  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.createMany({
      data: [ownerId, assistantId, otherId].map((id) => ({ id })),
    });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    await tx.ownerAssistantLink.create({
      data: { id: linkId, ownerId, assistantId, status: "ACTIVE", revision: 1 },
    });
    const results = await Promise.all(
      [ownerId, assistantId, otherId].map((id) =>
        issueAuthenticatedSession(tx, id, null, now),
      ),
    );
    return results.map((result) => {
      if (result.status !== "issued") throw new Error("fixture session");
      return result.accessToken;
    });
  });
  const service = createManualAgendaService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
  });
  const privateTimed = await service.create(tokens[0], calendarId, {
    ...fields,
    startsAt: "2026-12-09T09:00:00-06:00",
    endsAt: "2026-12-09T10:00:00-06:00",
    civilDate: "2026-12-09",
  });
  expect(privateTimed.status).toBe("created");
  const point = await service.create(tokens[0], calendarId, {
    ...fields,
    startsAt: "2026-12-09T11:00:00-06:00",
    endsAt: undefined,
    civilDate: "2026-12-09",
  });
  expect(point.status).toBe("created");
  const dateOnly = await service.create(tokens[0], calendarId, {
    title: "Sin hora",
    reason: "Motivo",
    location: "Lugar",
    address: "Dirección",
    visibility: "PRIVATE",
    timeKind: "DATE_ONLY",
    civilDate: "2026-12-09",
    timeZone: "America/Mexico_City",
  });
  expect(dateOnly.status).toBe("created");
  const query = { start: "2026-12-09T00:00:00Z", end: "2026-12-10T00:00:00Z" };
  const result = await service.availability(tokens[1], calendarId, query);
  expect(result).toEqual({
    status: "ok",
    occupied: [
      {
        start: new Date("2026-12-09T15:00:00Z"),
        end: new Date("2026-12-09T16:00:00Z"),
      },
      { start: new Date("2026-12-09T17:00:00Z"), end: null },
    ],
  });
  expect(
    await service.availability(tokens[1], calendarId, {
      ...query,
      page: "2",
      pageSize: "1",
    }),
  ).toEqual({
    status: "ok",
    occupied: [{ start: new Date("2026-12-09T17:00:00Z"), end: null }],
  });
  for (const invalid of [
    { ...query, page: "0" },
    { ...query, pageSize: "101" },
    { ...query, extra: "unexpected" },
    { ...query, start: [query.start, query.start] },
  ])
    expect(await service.availability(tokens[1], calendarId, invalid)).toEqual({
      status: "invalid",
    });
  expect(await service.availability(tokens[2], calendarId, query)).toEqual({
    status: "not-found",
  });
  expect(
    await service.availability(tokens[0], calendarId, {
      ...query,
      end: query.start,
    }),
  ).toEqual({ status: "invalid" });
  const allDay = {
    title: "Completa",
    reason: "Motivo",
    location: "Lugar",
    address: "Dirección",
    visibility: "PRIVATE",
    timeKind: "ALL_DAY",
    civilDate: "2026-12-10",
    timeZone: "America/Mexico_City",
  };
  expect((await service.create(tokens[0], calendarId, allDay)).status).toBe(
    "created",
  );
  expect(
    (
      await service.create(tokens[0], calendarId, {
        ...allDay,
        allDayBusy: false,
      })
    ).status,
  ).toBe("created");
  expect(
    await service.availability(tokens[1], calendarId, {
      start: "2026-12-10T06:00:00Z",
      end: "2026-12-11T06:00:00Z",
    }),
  ).toEqual({
    status: "ok",
    occupied: [
      {
        start: new Date("2026-12-10T06:00:00Z"),
        end: new Date("2026-12-11T06:00:00Z"),
      },
    ],
  });
  let pending: ReturnType<typeof service.availability> | undefined;
  await prisma.$transaction(async (tx) => {
    await tx.ownerAssistantLink.update({
      where: { id: linkId },
      data: { status: "REVOKED", revision: 2 },
    });
    pending = service.availability(tokens[1], calendarId, query);
    let blocked = false;
    for (let attempt = 0; attempt < 100 && !blocked; attempt += 1) {
      await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
      const [row] = await tx.$queryRaw<Array<{ blocked: boolean }>>`
        SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
            AND wait_event_type = 'Lock'
            AND query LIKE '%SELECT id, revision FROM owner_assistant_links%'
        ) AS blocked
      `;
      blocked = row.blocked;
      if (!blocked) await tx.$executeRaw`SELECT pg_sleep(0.02)`;
    }
    expect(blocked).toBe(true);
  });
  expect(await pending).toEqual({ status: "not-found" });
});

it("searches related person and case only within authorized event scope and preserves omitted edits", async () => {
  const [ownerId, assistantId, outsiderId, calendarId, linkId] = Array.from(
    { length: 5 },
    () => randomUUID(),
  );
  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.createMany({
      data: [ownerId, assistantId, outsiderId].map((id) => ({ id })),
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
    const results = await Promise.all(
      [ownerId, assistantId, outsiderId].map((id) =>
        issueAuthenticatedSession(tx, id, null, now),
      ),
    );
    return results.map((result) => {
      if (result.status !== "issued") throw new Error("session");
      return result.accessToken;
    });
  });
  const agenda = createManualAgendaService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
  });
  const data = {
    ...fields,
    visibility: "SHARED",
    personName: "  Ána   López  ",
    caseReference: "EXP-2026",
    civilDate: "2026-12-12",
    startsAt: "2026-12-12T09:00:00-06:00",
    endsAt: "2026-12-12T10:00:00-06:00",
  };
  const created = await agenda.create(tokens[0], calendarId, data);
  if (created.status !== "created") throw new Error("event fixture");
  expect(
    await agenda.create(tokens[0], calendarId, { ...data, personName: "\0" }),
  ).toEqual({ status: "invalid" });
  expect(
    await agenda.search(tokens[0], calendarId, { caseReference: "\0" }),
  ).toEqual({ status: "invalid" });
  expect(
    (
      await agenda.create(tokens[0], calendarId, {
        ...data,
        visibility: "PRIVATE",
        civilDate: "2026-12-13",
        startsAt: "2026-12-13T09:00:00-06:00",
        endsAt: "2026-12-13T10:00:00-06:00",
      })
    ).status,
  ).toBe("created");
  expect(
    await agenda.search(tokens[1], calendarId, {
      personName: "ana lopez",
      caseReference: "exp-2026",
      title: "consulta",
    }),
  ).toMatchObject({
    status: "ok",
    events: [
      {
        id: created.event.id,
        personName: data.personName,
        caseReference: data.caseReference,
      },
    ],
  });
  expect(
    await agenda.search(tokens[1], calendarId, { text: "ANA   LOPEZ" }),
  ).toMatchObject({ status: "ok", events: [{ id: created.event.id }] });
  expect(
    await agenda.search(tokens[2], calendarId, { text: "EXP-2026" }),
  ).toEqual({ status: "not-found" });
  const { personName, caseReference, ...legacy } = data;
  const edited = await agenda.edit(
    tokens[0],
    calendarId,
    { eventId: created.event.id, revision: 1 },
    { ...legacy, title: "Editada" },
  );
  expect(edited).toMatchObject({
    status: "ok",
    event: { personName, caseReference },
  });
  expect(
    await prisma.eventRevisionSnapshot.findUnique({
      where: { eventId_revision: { eventId: created.event.id, revision: 1 } },
    }),
  ).toMatchObject({
    content: { personName: data.personName, caseReference: data.caseReference },
  });
  expect(
    await agenda.edit(
      tokens[1],
      calendarId,
      { eventId: created.event.id, revision: 2 },
      { ...legacy, personName: "Ajeno" },
    ),
  ).toEqual({ status: "not-found" });
  const cleared = await agenda.edit(
    tokens[0],
    calendarId,
    { eventId: created.event.id, revision: 2 },
    { ...legacy, personName: null, caseReference: null },
  );
  expect(cleared).toMatchObject({
    status: "ok",
    event: { personName: null, caseReference: null },
  });
  expect(
    await agenda.search(tokens[1], calendarId, { text: "EXP-2026" }),
  ).toEqual({ status: "ok", events: [] });
  await prisma.ownerAssistantLink.update({
    where: { id: linkId },
    data: { status: "REVOKED", revision: 2 },
  });
  expect(
    await agenda.search(tokens[1], calendarId, { text: "ANA LOPEZ" }),
  ).toEqual({ status: "not-found" });
});

it("only the owner completes and corrects a completed event without reopening it", async () => {
  const [ownerId, assistantId, calendarId, linkId] = Array.from(
    { length: 4 },
    () => randomUUID(),
  );
  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.createMany({ data: [{ id: ownerId }, { id: assistantId }] });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    await tx.ownerAssistantLink.create({
      data: { id: linkId, ownerId, assistantId, status: "ACTIVE", revision: 1 },
    });
    const sessions = await Promise.all(
      [ownerId, assistantId].map((id) =>
        issueAuthenticatedSession(tx, id, null, now),
      ),
    );
    return sessions.map((session) => {
      if (session.status !== "issued") throw new Error("session");
      return session.accessToken;
    });
  });
  let writeProtected = true;
  const agenda = createManualAgendaService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => writeProtected,
    conflictConfirmationKey: randomBytes(32),
  });
  const catalog = createAgendaCatalogService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => writeProtected,
    isCategoryColorAllowed: () => true,
  });
  const oldCategory = await catalog.create(tokens[0], calendarId, {
    kind: "CATEGORY",
    name: "Original",
    color: "fixture-color",
  });
  const newCategory = await catalog.create(tokens[0], calendarId, {
    kind: "CATEGORY",
    name: "Corrección",
    color: "fixture-color",
  });
  if (oldCategory.status !== "created" || newCategory.status !== "created")
    throw new Error("category fixture");
  const body = {
    ...fields,
    visibility: "SHARED",
    civilDate: "2026-12-19",
    startsAt: "2026-12-19T09:00:00-06:00",
    endsAt: "2026-12-19T10:00:00-06:00",
  };
  const created = await agenda.create(tokens[0], calendarId, {
    ...body,
    categoryIds: [oldCategory.entry.id],
  });
  if (created.status !== "created") throw new Error("event fixture");
  const eventId = created.event.id;
  await prisma.eventRevisionSnapshot.create({
    data: {
      eventId,
      revision: 1,
      content: { categoryIds: [oldCategory.entry.id] },
    },
  });
  expect(
    await agenda.complete(tokens[1], calendarId, { eventId, revision: 1 }),
  ).toEqual({ status: "not-found" });
  expect(
    await agenda.correctHistory(
      tokens[0],
      calendarId,
      { eventId, revision: 1 },
      body,
    ),
  ).toEqual({ status: "invalid-state" });
  writeProtected = false;
  expect(
    await agenda.complete(tokens[0], calendarId, { eventId, revision: 1 }),
  ).toEqual({ status: "write-unavailable" });
  writeProtected = true;
  const [first, second] = await Promise.all([
    agenda.complete(tokens[0], calendarId, { eventId, revision: 1 }),
    agenda.complete(tokens[0], calendarId, { eventId, revision: 1 }),
  ]);
  expect(first).toMatchObject({
    status: "ok",
    event: { completedAt: now, completedById: ownerId, revision: 2 },
  });
  expect(second).toMatchObject({
    status: "ok",
    event: { completedAt: now, revision: 2 },
  });
  expect(
    await catalog.renameCategory(tokens[0], calendarId, oldCategory.entry.id, {
      name: "Intermedia",
      revision: 1,
    }),
  ).toMatchObject({ status: "ok" });
  expect(
    await prisma.eventChange.count({
      where: { eventId, operation: "COMPLETED" },
    }),
  ).toBe(1);
  expect(
    await agenda.edit(tokens[0], calendarId, { eventId, revision: 2 }, body),
  ).toEqual({ status: "invalid-state" });
  expect(
    await agenda.correctHistory(
      tokens[1],
      calendarId,
      { eventId, revision: 2 },
      { ...body, title: "Denegada" },
    ),
  ).toEqual({ status: "not-found" });
  expect(
    await agenda.correctHistory(
      tokens[0],
      calendarId,
      { eventId, revision: 2 },
      { ...body, visibility: "PRIVATE" },
    ),
  ).toEqual({ status: "invalid-state" });
  expect(
    await agenda.correctHistory(
      tokens[0],
      calendarId,
      { eventId, revision: 2 },
      { ...body, categoryIds: [randomUUID()] },
    ),
  ).toEqual({ status: "invalid" });
  writeProtected = false;
  expect(
    await agenda.correctHistory(
      tokens[0],
      calendarId,
      { eventId, revision: 2 },
      { ...body, categoryIds: [newCategory.entry.id] },
    ),
  ).toEqual({ status: "write-unavailable" });
  expect(await agenda.get(tokens[0], calendarId, eventId)).toMatchObject({
    status: "ok",
    event: { categoryIds: [oldCategory.entry.id], revision: 2 },
  });
  writeProtected = true;
  const corrected = await agenda.correctHistory(
    tokens[0],
    calendarId,
    { eventId, revision: 2 },
    {
      ...body,
      title: "Corrección",
      personName: "Nombre ficticio",
      categoryIds: [newCategory.entry.id],
    },
  );
  expect(corrected).toMatchObject({
    status: "ok",
    event: {
      title: "Corrección",
      completedAt: now,
      completedById: ownerId,
      revision: 3,
      categoryIds: [newCategory.entry.id],
    },
  });
  expect(
    await prisma.eventChange.findUnique({
      where: { eventId_revision: { eventId, revision: 3 } },
    }),
  ).toMatchObject({ operation: "HISTORICAL_CORRECTED", actorId: ownerId });
  expect(
    await prisma.eventRevisionSnapshot.findUnique({
      where: { eventId_revision: { eventId, revision: 2 } },
    }),
  ).toMatchObject({
    content: {
      title: body.title,
      completedById: ownerId,
      categoryIds: [oldCategory.entry.id],
      categoryNames: [
        { id: oldCategory.entry.id, name: "Original", revision: 1 },
      ],
    },
  });
  expect(
    await catalog.renameCategory(tokens[0], calendarId, oldCategory.entry.id, {
      name: "Renombrada",
      revision: 2,
    }),
  ).toMatchObject({ status: "ok" });
  for (const token of tokens) {
    expect(await agenda.history(token, calendarId, eventId, {})).toMatchObject({
      status: "ok",
      history: expect.arrayContaining([
        {
          revision: 2,
          content: expect.objectContaining({
            categoryNames: [
              { id: oldCategory.entry.id, name: "Original", revision: 1 },
            ],
          }),
        },
      ]),
    });
  }
  expect(
    await prisma.eventRevisionSnapshot.findUnique({
      where: { eventId_revision: { eventId, revision: 1 } },
    }),
  ).toMatchObject({ content: { categoryIds: [oldCategory.entry.id] } });
  const legacy = await prisma.eventRevisionSnapshot.findUniqueOrThrow({
    where: { eventId_revision: { eventId, revision: 1 } },
  });
  expect(legacy.content).not.toHaveProperty("categoryNames");
  expect(await agenda.get(tokens[0], calendarId, eventId)).toMatchObject({
    status: "ok",
    event: { categoryIds: [newCategory.entry.id] },
  });
  expect(
    await agenda.cancel(tokens[0], calendarId, { eventId, revision: 3 }),
  ).toEqual({ status: "invalid-state" });
});

it("rolls back completion and audit when the session expires before commit", async () => {
  const ownerId = randomUUID(),
    calendarId = randomUUID();
  const token = await prisma.$transaction(async (tx) => {
    await tx.user.create({ data: { id: ownerId } });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    const session = await issueAuthenticatedSession(tx, ownerId, null, now);
    if (session.status !== "issued") throw new Error("session");
    return session.accessToken;
  });
  const stable = createManualAgendaService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
  });
  const created = await stable.create(token, calendarId, fields);
  if (created.status !== "created") throw new Error("event fixture");
  let reads = 0;
  const expiring = createManualAgendaService({
    prisma,
    clock: () => (++reads < 7 ? now : new Date(now.getTime() + 15 * 60 * 1000)),
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
  });
  expect(
    await expiring.complete(token, calendarId, {
      eventId: created.event.id,
      revision: 1,
    }),
  ).toEqual({ status: "unauthorized" });
  expect(
    await prisma.event.findUnique({ where: { id: created.event.id } }),
  ).toMatchObject({ revision: 1, completedAt: null, completedById: null });
  expect(
    await prisma.eventChange.count({
      where: { eventId: created.event.id, operation: "COMPLETED" },
    }),
  ).toBe(0);
});

it("privatizes only after a verified preview and atomically revokes synthetic effects", async () => {
  const [ownerId, assistantId, calendarId, linkId] = Array.from(
    { length: 4 },
    () => randomUUID(),
  );
  const tokens = await prisma.$transaction(async (tx) => {
    await tx.user.createMany({ data: [{ id: ownerId }, { id: assistantId }] });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    await tx.ownerAssistantLink.create({
      data: { id: linkId, ownerId, assistantId, status: "ACTIVE", revision: 1 },
    });
    const results = await Promise.all(
      [ownerId, assistantId].map((id) =>
        issueAuthenticatedSession(tx, id, null, now),
      ),
    );
    return results.map((result) => {
      if (result.status !== "issued") throw new Error("session");
      return result.accessToken;
    });
  });
  await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS synthetic_privatization_effects (event_id UUID PRIMARY KEY, fingerprint TEXT NOT NULL, active BOOLEAN NOT NULL)`;
  const adapter = {
    inspect: async (
      tx: Prisma.TransactionClient,
      scope: { eventId: string },
    ) => {
      const [row] = await tx.$queryRaw<
        Array<{ fingerprint: string; active: boolean }>
      >`SELECT fingerprint, active FROM synthetic_privatization_effects WHERE event_id = ${scope.eventId}::uuid FOR UPDATE`;
      if (!row) return null;
      return {
        fingerprint: row.fingerprint,
        assignments: row.active ? 1 : 0,
        requests: 0,
        reminders: row.active ? 1 : 0,
      };
    },
    revoke: async (
      tx: Prisma.TransactionClient,
      scope: { eventId: string },
      fingerprint: string,
    ) =>
      (await tx.$executeRaw`UPDATE synthetic_privatization_effects SET active = false WHERE event_id = ${scope.eventId}::uuid AND fingerprint = ${fingerprint}`) ===
      1,
  };
  const agenda = createManualAgendaService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
    privatizationEffects: adapter,
  });
  const withoutAdapter = createManualAgendaService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
  });
  const body = {
    ...fields,
    visibility: "SHARED",
    civilDate: "2026-12-22",
    startsAt: "2026-12-22T09:00:00-06:00",
    endsAt: "2026-12-22T10:00:00-06:00",
  };
  const created = await agenda.create(tokens[0], calendarId, body);
  if (created.status !== "created") throw new Error("fixture");
  const eventId = created.event.id,
    target = { eventId, revision: 1 };
  await prisma.$executeRaw`INSERT INTO synthetic_privatization_effects (event_id, fingerprint, active) VALUES (${eventId}::uuid, ${"a".repeat(64)}, true)`;
  expect(
    await withoutAdapter.previewPrivatization(tokens[0], calendarId, target),
  ).toEqual({ status: "write-unavailable" });
  expect(
    await agenda.previewPrivatization(tokens[1], calendarId, target),
  ).toEqual({ status: "not-found" });
  const failing = createManualAgendaService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
    privatizationEffects: {
      inspect: adapter.inspect,
      revoke: async (tx, scope) => {
        await tx.$executeRaw`UPDATE synthetic_privatization_effects SET active = false WHERE event_id = ${scope.eventId}::uuid`;
        return false;
      },
    },
  });
  const failingPreview = await failing.previewPrivatization(
    tokens[0],
    calendarId,
    target,
  );
  if (failingPreview.status !== "preview") throw new Error("preview");
  expect(
    await failing.confirmPrivatization(
      tokens[0],
      calendarId,
      target,
      failingPreview.confirmation,
    ),
  ).toEqual({ status: "conflict-changed" });
  expect(
    await prisma.$queryRaw<
      Array<{ active: boolean }>
    >`SELECT active FROM synthetic_privatization_effects WHERE event_id = ${eventId}::uuid`,
  ).toEqual([{ active: true }]);
  expect(
    await prisma.event.findUnique({ where: { id: eventId } }),
  ).toMatchObject({ visibility: "SHARED", revision: 1 });
  let armed = false;
  let clockReads = 0;
  const expiring = createManualAgendaService({
    prisma,
    clock: () =>
      !armed || ++clockReads < 7
        ? now
        : new Date(now.getTime() + 15 * 60 * 1000),
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
    privatizationEffects: adapter,
  });
  const expiringPreview = await expiring.previewPrivatization(
    tokens[0],
    calendarId,
    target,
  );
  if (expiringPreview.status !== "preview") throw new Error("preview");
  armed = true;
  expect(
    await expiring.confirmPrivatization(
      tokens[0],
      calendarId,
      target,
      expiringPreview.confirmation,
    ),
  ).toEqual({ status: "unauthorized" });
  expect(
    await prisma.$queryRaw<
      Array<{ active: boolean }>
    >`SELECT active FROM synthetic_privatization_effects WHERE event_id = ${eventId}::uuid`,
  ).toEqual([{ active: true }]);
  expect(
    await prisma.event.findUnique({ where: { id: eventId } }),
  ).toMatchObject({ visibility: "SHARED", revision: 1 });
  const preview = await agenda.previewPrivatization(
    tokens[0],
    calendarId,
    target,
  );
  if (preview.status !== "preview") throw new Error("preview");
  expect(preview.effects).toEqual({
    assignments: 1,
    requests: 0,
    reminders: 1,
  });
  await prisma.$executeRaw`UPDATE synthetic_privatization_effects SET fingerprint = ${"b".repeat(64)} WHERE event_id = ${eventId}::uuid`;
  expect(
    await agenda.confirmPrivatization(
      tokens[0],
      calendarId,
      target,
      preview.confirmation,
    ),
  ).toEqual({ status: "conflict-changed" });
  const next = await agenda.previewPrivatization(tokens[0], calendarId, target);
  if (next.status !== "preview") throw new Error("preview");
  expect(
    await agenda.confirmPrivatization(
      tokens[0],
      calendarId,
      target,
      next.confirmation,
    ),
  ).toMatchObject({
    status: "ok",
    event: { visibility: "PRIVATE", revision: 2 },
  });
  expect(
    await prisma.$queryRaw<
      Array<{ active: boolean }>
    >`SELECT active FROM synthetic_privatization_effects WHERE event_id = ${eventId}::uuid`,
  ).toEqual([{ active: false }]);
  expect(
    await prisma.eventChange.findUnique({
      where: { eventId_revision: { eventId, revision: 2 } },
    }),
  ).toMatchObject({ operation: "PRIVATIZED" });
  expect(
    await prisma.eventRevisionSnapshot.findUnique({
      where: { eventId_revision: { eventId, revision: 1 } },
    }),
  ).toMatchObject({ content: { visibility: "SHARED" } });
  expect(await agenda.get(tokens[1], calendarId, eventId)).toEqual({
    status: "not-found",
  });
  expect(
    await agenda.confirmPrivatization(
      tokens[0],
      calendarId,
      target,
      next.confirmation,
    ),
  ).toEqual({ status: "stale-revision" });
  expect(
    await agenda.edit(tokens[0], calendarId, { eventId, revision: 2 }, body),
  ).toMatchObject({
    status: "ok",
    event: { visibility: "SHARED", revision: 3 },
  });
  expect(await agenda.get(tokens[1], calendarId, eventId)).toMatchObject({
    status: "ok",
  });
  expect(await agenda.history(tokens[1], calendarId, eventId, {})).toEqual({
    status: "ok",
    history: [],
  });
});

it("treats a timed event without end as past only after its local date", async () => {
  const ownerId = randomUUID();
  const calendarId = randomUUID();
  const token = await prisma.$transaction(async (tx) => {
    await tx.user.create({ data: { id: ownerId } });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    const session = await issueAuthenticatedSession(tx, ownerId, null, now);
    if (session.status !== "issued") throw new Error("session fixture");
    return session.accessToken;
  });
  const agenda = createManualAgendaService({
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
    conflictConfirmationKey: randomBytes(32),
  });
  const body = {
    ...fields,
    civilDate: "2026-12-06",
    startsAt: "2026-12-06T23:00:00-06:00",
    endsAt: undefined,
  };
  const event = await agenda.create(token, calendarId, body);
  if (event.status !== "created") throw new Error("event fixture");
  const mutation = { eventId: event.event.id, revision: 1 };
  expect(await agenda.edit(token, calendarId, mutation, body)).toEqual({
    status: "invalid-state",
  });
  expect(
    await agenda.setCategories(token, calendarId, mutation, {
      categoryIds: [],
    }),
  ).toEqual({ status: "invalid-state" });
  expect(
    await agenda.correctHistory(token, calendarId, mutation, body),
  ).toMatchObject({ status: "ok", event: { completedAt: null, revision: 2 } });
  const today = { ...fields, endsAt: undefined };
  const current = await agenda.create(token, calendarId, today);
  if (current.status !== "created") throw new Error("current event fixture");
  expect(
    await agenda.correctHistory(
      token,
      calendarId,
      { eventId: current.event.id, revision: 1 },
      today,
    ),
  ).toEqual({ status: "invalid-state" });
});

it("preserves the category name from an event revision created before a rename", async () => {
  const ownerId = randomUUID();
  const calendarId = randomUUID();
  const token = await prisma.$transaction(async (tx) => {
    await tx.user.create({ data: { id: ownerId } });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    const session = await issueAuthenticatedSession(tx, ownerId, null, now);
    if (session.status !== "issued") throw new Error("session fixture");
    return session.accessToken;
  });
  const options = {
    prisma,
    clock: () => now,
    isWriteProtected: async () => true,
  };
  const catalog = createAgendaCatalogService({
    ...options,
    isCategoryColorAllowed: () => true,
  });
  const agenda = createManualAgendaService({
    ...options,
    conflictConfirmationKey: randomBytes(32),
  });
  const category = await catalog.create(token, calendarId, {
    kind: "CATEGORY",
    name: "Original",
    color: "fixture",
  });
  if (category.status !== "created") throw new Error("category fixture");
  const event = await agenda.create(token, calendarId, {
    ...fields,
    categoryIds: [category.entry.id],
  });
  if (event.status !== "created") throw new Error("event fixture");
  expect(
    await catalog.renameCategory(token, calendarId, category.entry.id, {
      name: "Renombrada",
      revision: 1,
    }),
  ).toMatchObject({ status: "ok" });
  expect(
    await agenda.edit(
      token,
      calendarId,
      { eventId: event.event.id, revision: 1 },
      { ...fields, title: "Actualizada" },
    ),
  ).toMatchObject({ status: "ok" });
  const snapshot = await prisma.eventRevisionSnapshot.findUniqueOrThrow({
    where: { eventId_revision: { eventId: event.event.id, revision: 1 } },
  });
  expect(snapshot.content).toMatchObject({
    categoryIds: [category.entry.id],
    categoryNames: [{ id: category.entry.id, name: "Original", revision: 1 }],
  });
  const legacyFields = {
    ...fields,
    civilDate: "2026-12-08",
    startsAt: "2026-12-08T09:00:00-06:00",
    endsAt: "2026-12-08T10:00:00-06:00",
  };
  const legacy = await agenda.create(token, calendarId, {
    ...legacyFields,
    categoryIds: [category.entry.id],
  });
  if (legacy.status !== "created") throw new Error("legacy event fixture");
  await prisma.eventCategory.update({
    where: {
      eventId_categoryId: {
        eventId: legacy.event.id,
        categoryId: category.entry.id,
      },
    },
    data: { nameAtRevision: null, catalogRevisionAtRevision: null },
  });
  expect(
    await agenda.edit(
      token,
      calendarId,
      { eventId: legacy.event.id, revision: 1 },
      { ...legacyFields, title: "Corregida" },
    ),
  ).toMatchObject({ status: "ok" });
  const legacySnapshot = await prisma.eventRevisionSnapshot.findUniqueOrThrow({
    where: { eventId_revision: { eventId: legacy.event.id, revision: 1 } },
  });
  expect(legacySnapshot.content).toMatchObject({
    categoryIds: [category.entry.id],
    categoryNames: null,
  });
});
