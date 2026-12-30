import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { type Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findOwnedCalendar } from "../src/calendar-repository.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error(
    "DATABASE_URL and explicit synthetic database consent are required",
  );
}
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test") {
  throw new Error(
    "Integration tests require the isolated local agenda_test database",
  );
}
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const owners = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const calendars = [
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
];

async function createSeries(
  tx: Prisma.TransactionClient,
  id: string,
  ownerId: string,
) {
  const calendarId = randomUUID();
  await tx.user.create({
    data: { id: ownerId, calendar: { create: { id: calendarId } } },
  });
  const createdAt = new Date();
  await tx.civilRecurrenceSeries.create({
    data: {
      id,
      ownerId,
      calendarId,
      currentRevision: 1,
      createdBy: ownerId,
      createdAt,
    },
  });
  await tx.civilRecurrenceRevision.create({
    data: {
      seriesId: id,
      ownerId,
      revision: 1,
      effectiveFromOrdinal: 0,
      template: {},
      rule: {},
      actorId: ownerId,
      createdAt,
    },
  });
  await tx.$executeRaw`SET CONSTRAINTS civil_series_current_revision_fkey IMMEDIATE`;
}

beforeAll(async () => {
  await prisma.user.createMany({ data: owners.map((id) => ({ id })) });
});
afterAll(async () => {
  await prisma.calendar.deleteMany({ where: { id: { in: calendars } } });
  await prisma.user.deleteMany({ where: { id: { in: owners } } });
  await prisma.$disconnect();
});

describe("PostgreSQL persistence constraints", () => {
  it("permits one calendar per owner even with concurrent requests", async () => {
    const outcomes = await Promise.allSettled([
      prisma.calendar.create({
        data: { id: calendars[0], ownerId: owners[0] },
      }),
      prisma.calendar.create({
        data: { id: calendars[1], ownerId: owners[0] },
      }),
    ]);
    expect(
      outcomes.filter((outcome) => outcome.status === "fulfilled"),
    ).toHaveLength(1);
    const rejected = outcomes.filter(
      (outcome) => outcome.status === "rejected",
    );
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({ reason: { code: "P2002" } });
    expect(await prisma.calendar.count({ where: { ownerId: owners[0] } })).toBe(
      1,
    );
  });

  it("uses the unique owner index for scoped calendar lookup", async () => {
    await prisma.$transaction(async (tx) => {
      // A one-row table can favor scanning the covering (id, owner_id) index.
      // Give the planner distinct owners across multiple pages for this lookup.
      await tx.$executeRaw`SAVEPOINT lookup_sample`;
      await tx.$executeRaw`
        WITH sample AS (
          INSERT INTO users (id)
          SELECT gen_random_uuid() FROM generate_series(1, 2048)
          RETURNING id
        )
        INSERT INTO calendars (id, owner_id)
        SELECT gen_random_uuid(), id FROM sample
      `;
      // The planner may still have statistics from earlier fixtures. Measure
      // this sample before inspecting the plan.
      await tx.$executeRaw`ANALYZE calendars`;
      await tx.$executeRaw`SET LOCAL enable_seqscan = off`;
      const plan = await tx.$queryRaw`
        EXPLAIN (FORMAT JSON)
        SELECT id FROM calendars WHERE owner_id = ${owners[0]}::uuid
      `;
      expect(JSON.stringify(plan)).toContain("calendars_owner_id_key");
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT lookup_sample`;
      // The row estimate in pg_class survives rollback to the savepoint.
      await tx.$executeRaw`ANALYZE calendars`;
    });
  });

  it("filters calendar lookup by the trusted owner scope", async () => {
    await prisma.calendar.create({
      data: { id: calendars[3], ownerId: owners[2] },
    });
    expect(
      await findOwnedCalendar(prisma, owners[2], calendars[3]),
    ).not.toBeNull();
    expect(await findOwnedCalendar(prisma, owners[1], calendars[3])).toBeNull();
  });

  it("restricts deleting an owner while a calendar references it", async () => {
    await prisma.calendar.create({
      data: { id: calendars[4], ownerId: owners[3] },
    });
    await expect(
      prisma.user.delete({ where: { id: owners[3] } }),
    ).rejects.toMatchObject({
      code: "P2003",
    });
    expect(
      await prisma.user.findUnique({ where: { id: owners[3] } }),
    ).not.toBeNull();
  });

  it("rejects a calendar referencing a missing owner", async () => {
    await expect(
      prisma.calendar.create({
        data: { id: calendars[2], ownerId: randomUUID() },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("rejects a series on another owner's calendar before commit", async () => {
    const calendarId = randomUUID();
    const ownerId = randomUUID();
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.user.create({
          data: { id: randomUUID(), calendar: { create: { id: calendarId } } },
        });
        await tx.user.create({ data: { id: ownerId } });
        await expect(
          tx.civilRecurrenceSeries.create({
            data: {
              id: randomUUID(),
              ownerId,
              calendarId,
              currentRevision: 1,
              createdBy: ownerId,
              createdAt: new Date(),
            },
          }),
        ).rejects.toMatchObject({ code: "P2003" });
        throw new Error("rollback foreign series");
      }),
    ).rejects.toThrow("rollback foreign series");
    expect(
      await prisma.calendar.findUnique({ where: { id: calendarId } }),
    ).toBeNull();
  });

  it("resolves the deferred current revision within the same owner scope", async () => {
    const ownerId = randomUUID();
    const id = randomUUID();
    await expect(
      prisma.$transaction(async (tx) => {
        await createSeries(tx, id, ownerId);
        const series = await tx.civilRecurrenceSeries.findUniqueOrThrow({
          where: { id },
          select: {
            calendar: { select: { ownerId: true } },
            current: {
              select: { seriesId: true, ownerId: true, revision: true },
            },
          },
        });
        expect(series).toEqual({
          calendar: { ownerId },
          current: { seriesId: id, ownerId, revision: 1 },
        });
        throw new Error("rollback synthetic series");
      }),
    ).rejects.toThrow("rollback synthetic series");
    expect(
      await prisma.civilRecurrenceSeries.findUnique({ where: { id } }),
    ).toBeNull();
  });

  it("keeps categories from another owner out of a series revision", async () => {
    const id = randomUUID();
    const ownerId = randomUUID();
    const otherId = randomUUID();
    await expect(
      prisma.$transaction(async (tx) => {
        await createSeries(tx, id, ownerId);
        await tx.user.create({ data: { id: otherId } });
        const revision = { seriesId: id, ownerId, revision: 1 };
        const [own, foreign] = [randomUUID(), randomUUID()];
        const category = {
          name: "Synthetic",
          color: "#123456",
          createdAt: new Date(),
        };
        await tx.category.createMany({
          data: [
            { ...category, id: own, ownerId },
            { ...category, id: foreign, ownerId: otherId },
          ],
        });
        await tx.civilRecurrenceRevisionCategory.create({
          data: { ...revision, categoryId: own },
        });
        await expect(
          tx.civilRecurrenceRevisionCategory.create({
            data: { ...revision, categoryId: foreign },
          }),
        ).rejects.toMatchObject({ code: "P2003" });
        throw new Error("rollback foreign category");
      }),
    ).rejects.toThrow("rollback foreign category");
    expect(
      await prisma.category.count({
        where: { ownerId: { in: [ownerId, otherId] } },
      }),
    ).toBe(0);
  });

  it("rolls back a transaction completely after an error", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.calendar.create({
          data: { id: calendars[2], ownerId: owners[1] },
        });
        throw new Error("synthetic rollback");
      }),
    ).rejects.toThrow("synthetic rollback");
    expect(
      await prisma.calendar.findUnique({ where: { id: calendars[2] } }),
    ).toBeNull();
  });
});
