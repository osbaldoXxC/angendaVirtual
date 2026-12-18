import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, expect, it } from "vitest";

const url = process.env.DATABASE_URL;
if (
  !url ||
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  new URL(url).hostname !== "127.0.0.1" ||
  new URL(url).pathname !== "/agenda_test" ||
  !["postgresql:", "postgres:"].includes(new URL(url).protocol) ||
  !["", "?schema=public"].includes(new URL(url).search)
)
  throw new Error("Isolated synthetic agenda_test required");
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const ownerId = randomUUID(),
  other = randomUUID(),
  calendarId = randomUUID(),
  appointmentId = randomUUID();
const confirmedAt = new Date("2026-10-31T10:00:00Z");
const dueAt = new Date("2026-11-01T05:30:00Z");
const row = {
  ownerId,
  appointmentId,
  revision: 1,
  timeZone: "America/New_York",
  confirmedAt,
  dueAt,
};
beforeAll(async () => {
  await db.user.create({
    data: { id: ownerId, calendar: { create: { id: calendarId } } },
  });
  await db.user.create({ data: { id: other } });
  await db.civilAppointment.create({
    data: {
      id: appointmentId,
      calendarId,
      ownerId,
      temporalType: "DATE_ONLY",
      title: "Prueba",
      place: "Sala",
      reason: "Prueba",
      modality: "VIRTUAL",
      priority: "NORMAL",
      visibility: "PRIVATE",
      startDate: new Date("2026-11-01T00:00:00Z"),
      createdAt: confirmedAt,
    },
  });
});
afterAll(async () => {
  await db.civilReminder.deleteMany({ where: { appointmentId } });
  await db.civilAppointment.deleteMany({ where: { id: appointmentId } });
  await db.calendar.deleteMany({ where: { id: calendarId } });
  await db.user.deleteMany({ where: { id: { in: [ownerId, other] } } });
  await db.$disconnect();
});

it("binds a civil reminder to its actual owner", async () => {
  await expect(
    db.civilReminder.create({
      data: { ...row, id: randomUUID(), ownerId: other },
    }),
  ).rejects.toMatchObject({ code: "P2003" });
});
it("keeps distinct instants during the repeated hour and collapses concurrent duplicates", async () => {
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      db.civilReminder.create({ data: { ...row, id: randomUUID() } }),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(results.find((r) => r.status === "rejected")).toMatchObject({
    reason: { code: "P2002" },
  });
  const later = new Date("2026-11-01T06:30:00Z");
  await db.civilReminder.create({
    data: { ...row, id: randomUUID(), dueAt: later },
  });
  expect(
    await db.civilReminder.findMany({
      where: { appointmentId },
      orderBy: { dueAt: "asc" },
      select: { dueAt: true, timeZone: true },
    }),
  ).toEqual([dueAt, later].map((dueAt) => ({ dueAt, timeZone: row.timeZone })));
});
it("prevents premature expiry, contradictory terminal states and expired creation", async () => {
  const id = randomUUID();
  const data = { ...row, id, revision: 2 };
  await expect(
    db.civilReminder.create({ data: { ...data, confirmedAt: dueAt } }),
  ).rejects.toThrow();
  await db.civilReminder.create({ data });
  await expect(
    db.civilReminder.update({
      where: { id },
      data: { expiredAt: confirmedAt },
    }),
  ).rejects.toThrow();
  await db.civilReminder.update({ where: { id }, data: { expiredAt: dueAt } });
  await expect(
    db.civilReminder.update({
      where: { id },
      data: { cancelledAt: confirmedAt },
    }),
  ).rejects.toThrow();
  expect(
    (await db.civilReminder.findUniqueOrThrow({ where: { id } })).expiredAt,
  ).toEqual(dueAt);
});
