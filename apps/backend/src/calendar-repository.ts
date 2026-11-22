import type { PrismaClient } from "@prisma/client";

/** The caller must derive ownerId from authenticated server-side context. */
export function findOwnedCalendar(
  database: PrismaClient,
  ownerId: string,
  calendarId: string,
) {
  return database.calendar.findFirst({ where: { id: calendarId, ownerId } });
}
