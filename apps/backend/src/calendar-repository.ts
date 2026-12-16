import type { Prisma, PrismaClient } from "@prisma/client";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

/** The caller must derive ownerId from authenticated server-side context. */
export function findOwnedCalendar(
  database: PrismaClient,
  ownerId: string,
  calendarId: string,
) {
  return database.calendar.findFirst({ where: { id: calendarId, ownerId } });
}

/** A denied admission rolls back preliminary writes, including session activity. */
export async function runAgendaMutation<Result>(
  database: PrismaClient,
  mutate: (
    tx: Prisma.TransactionClient,
    admit: () => Promise<void>,
  ) => Promise<Result>,
): Promise<Result | { status: "unavailable" }> {
  const denied = new Error("Agenda write authority denied");
  try {
    return await database.$transaction((tx) =>
      mutate(tx, async () => {
        if (!(await holdRpoWriteAuthority(tx))) throw denied;
      }),
    );
  } catch (error) {
    if (error !== denied) throw error;
    return { status: "unavailable" };
  }
}
