import type { Prisma, PrismaClient } from "@prisma/client";
import {
  holdRpoWriteAuthority,
  runLocalRpoAgendaTransaction,
} from "./rpo-write-authority.js";

type LocalCoordinator = Parameters<typeof runLocalRpoAgendaTransaction>[1];
const clients = new WeakMap<
  PrismaClient,
  { database: PrismaClient; coordinator: LocalCoordinator }
>();

/** Scope the local coordinator to agenda services without changing the shared
 * client's transactions, read paths, workers or ordinary application startup. */
export function localAgendaClient(
  database: PrismaClient,
  coordinator: LocalCoordinator,
) {
  const client = new Proxy(database, {});
  clients.set(client, { database, coordinator });
  return client;
}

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
    const operation = (tx: Prisma.TransactionClient) =>
      mutate(tx, async () => {
        if (!(await holdRpoWriteAuthority(tx))) throw denied;
      });
    const scoped = clients.get(database);
    return scoped
      ? await runLocalRpoAgendaTransaction(
          scoped.database,
          scoped.coordinator,
          operation,
        )
      : await database.$transaction(operation);
  } catch (error) {
    if (error !== denied) throw error;
    return { status: "unavailable" };
  }
}
