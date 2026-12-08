import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createManualAgendaPurge } from "../src/manual-agenda-purge.js";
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

const deletedAt = new Date("2026-09-08T12:00:00.000Z");
const deadline = new Date("2026-12-07T12:00:00.000Z");

async function fixture() {
  const ownerId = randomUUID();
  const operatorId = randomUUID();
  const calendarId = randomUUID();
  const eventId = randomUUID();
  await prisma.$transaction(async (tx) => {
    await tx.user.createMany({ data: [{ id: ownerId }, { id: operatorId }] });
    await tx.calendar.create({ data: { id: calendarId, ownerId } });
    await tx.event.create({
      data: {
        id: eventId,
        calendarId,
        createdById: ownerId,
        title: "Cita ficticia",
        reason: "Seguimiento ficticio",
        location: "Consulta virtual",
        modality: "VIRTUAL",
        visibility: "PRIVATE",
        timeKind: "DATE_ONLY",
        civilDate: new Date("2026-09-08"),
        timeZone: "America/Mexico_City",
        revision: 2,
        deletedAt,
      },
    });
    await tx.eventRevisionSnapshot.create({
      data: { eventId, revision: 1, content: { title: "Título anterior" } },
    });
    const categoryId = randomUUID();
    await tx.agendaCatalogEntry.create({
      data: {
        id: categoryId,
        calendarId,
        kind: "CATEGORY",
        name: "Categoría ficticia",
        color: "blue",
      },
    });
    await tx.eventCategory.create({
      data: { eventId, calendarId, categoryId },
    });
    await tx.eventChange.create({
      data: {
        eventId,
        revision: 2,
        operation: "DELETED",
        actorId: ownerId,
        occurredAt: deletedAt,
      },
    });
  });
  return {
    ownerId,
    operatorId,
    target: { calendarId, eventId, revision: 2, mode: "execute" },
  };
}

describe("controlled manual agenda purge", () => {
  it("enforces eligibility and protections, deletes content atomically and retains audit", async () => {
    const { target, ownerId, operatorId } = await fixture();
    const unrelated = await fixture();
    let now = new Date(deadline.getTime() - 1);
    let protectedWrite = true;
    let authorized = true;
    const authorizePurge = vi.fn(async () =>
      authorized ? { operatorId } : null,
    );
    const purge = createManualAgendaPurge({
      prisma,
      clock: () => now,
      isWriteProtected: async () => protectedWrite,
      authorizePurge,
    });
    const where = { id: target.eventId };

    expect(await purge(target)).toEqual({ status: "not-eligible" });
    now = deadline;
    await prisma.event.update({
      where: { id: unrelated.target.eventId },
      data: { deletedAt: null, cancelledAt: deletedAt },
    });
    expect(await purge(unrelated.target)).toEqual({ status: "not-eligible" });
    expect(await purge({ ...target, revision: 1 })).toEqual({
      status: "not-eligible",
    });
    expect(
      await purge({ ...target, calendarId: unrelated.target.calendarId }),
    ).toEqual({
      status: "not-eligible",
    });
    expect(await purge({ ...target, mode: "preview" })).toEqual({
      status: "eligible",
    });
    expect(authorizePurge).toHaveBeenLastCalledWith(expect.anything(), {
      ...target,
      ownerId,
      deletedAt,
      mode: "preview",
    });
    expect(await prisma.event.count({ where })).toBe(1);
    authorized = false;
    const denied = await purge({ ...target, eventId: randomUUID() });
    expect(denied).toEqual({ status: "not-eligible" });
    expect(await purge(target)).toEqual(denied);
    expect(await purge({ ...target, mode: "preview" })).toEqual(denied);
    authorized = true;
    protectedWrite = false;
    expect(await purge(target)).toEqual({ status: "write-unavailable" });
    protectedWrite = true;

    const maxRevision = 2_147_483_647;
    await prisma.event.update({ where, data: { revision: maxRevision } });
    expect(await purge({ ...target, revision: maxRevision })).toEqual({
      status: "not-eligible",
    });
    expect(
      await purge({ ...target, revision: maxRevision, mode: "preview" }),
    ).toEqual({
      status: "not-eligible",
    });
    expect(await prisma.event.findUnique({ where })).toMatchObject({
      revision: maxRevision,
      deletedAt,
    });
    await prisma.event.update({ where, data: { revision: target.revision } });

    // Force an audit INSERT failure after the two content deletes.
    const eventIdRevision = { eventId: target.eventId, revision: 3 };
    await prisma.eventChange.create({
      data: {
        ...eventIdRevision,
        operation: "DELETED",
        actorId: ownerId,
        occurredAt: deletedAt,
      },
    });
    await expect(purge(target)).rejects.toMatchObject({ code: "P2002" });
    expect(await prisma.event.count({ where })).toBe(1);
    expect(
      await prisma.eventCategory.count({ where: { eventId: target.eventId } }),
    ).toBe(1);
    expect(
      await prisma.eventRevisionSnapshot.count({
        where: { eventId: target.eventId },
      }),
    ).toBe(1);
    await prisma.eventChange.delete({
      where: { eventId_revision: eventIdRevision },
    });

    expect(await purge(target)).toEqual({ status: "purged" });
    expect(await purge(target)).toEqual({ status: "not-eligible" });
    expect(await prisma.event.count({ where })).toBe(0);
    expect(
      await prisma.eventCategory.count({ where: { eventId: target.eventId } }),
    ).toBe(0);
    expect(
      await prisma.eventRevisionSnapshot.count({
        where: { eventId: target.eventId },
      }),
    ).toBe(0);
    expect(
      await prisma.event.count({ where: { id: unrelated.target.eventId } }),
    ).toBe(1);
    expect(
      await prisma.eventChange.findMany({
        where: { eventId: target.eventId },
        select: {
          operation: true,
          actorId: true,
          revision: true,
          occurredAt: true,
        },
        orderBy: { revision: "asc" },
      }),
    ).toEqual([
      {
        operation: "DELETED",
        actorId: ownerId,
        revision: 2,
        occurredAt: deletedAt,
      },
      {
        operation: "PURGED",
        actorId: operatorId,
        revision: 3,
        occurredAt: deadline,
      },
    ]);
  });

  it("serializes with a restoration that owns the calendar lock", async () => {
    const { target, ownerId, operatorId } = await fixture();
    const beforeDeadline = new Date(deadline.getTime() - 1);
    const session = await prisma.$transaction((tx) =>
      issueAuthenticatedSession(tx, ownerId, null, beforeDeadline),
    );
    if (session.status !== "issued")
      throw new Error("Synthetic session issuance failed");
    const locked = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const agenda = createManualAgendaService({
      prisma,
      clock: () => beforeDeadline,
      isWriteProtected: async () => {
        locked.resolve();
        await release.promise;
        return true;
      },
      conflictConfirmationKey: randomBytes(32),
    });
    const purge = createManualAgendaPurge({
      prisma,
      clock: () => deadline,
      isWriteProtected: async () => true,
      authorizePurge: async () => ({ operatorId }),
    });
    const restoration = agenda.restore(session.accessToken, target.calendarId, {
      eventId: target.eventId,
      revision: target.revision,
    });

    let deletion: Promise<unknown> | undefined;
    try {
      await Promise.race([
        locked.promise,
        restoration.then((result) => {
          throw new Error(
            `Restoration finished without holding the calendar: ${result.status}`,
          );
        }),
      ]);
      deletion = purge(target);
      await vi.waitFor(async () => {
        const [row] = await prisma.$queryRaw<Array<{ waiting: boolean }>>`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity
            WHERE wait_event_type = 'Lock' AND query LIKE '%SELECT owner_id FROM calendars%'
          ) AS waiting
        `;
        expect(row.waiting).toBe(true);
      });
      release.resolve();
      expect(await restoration).toMatchObject({ status: "ok" });
      expect(await deletion).toEqual({ status: "not-eligible" });
      expect(
        await prisma.event.findUnique({ where: { id: target.eventId } }),
      ).toMatchObject({
        revision: 3,
        deletedAt: null,
      });
    } finally {
      release.resolve();
      await Promise.allSettled([restoration, deletion]);
    }
  });
});
