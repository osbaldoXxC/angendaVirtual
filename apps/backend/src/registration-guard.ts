import type { Prisma, PrismaClient } from "@prisma/client";
import {
  withExperimentalJournalGuard,
  type ExperimentalJournalOptions,
} from "./durable-experimental-closure.js";

/** Acquire the journal and generation locks before any registration row lock. */
export async function guardedRegistrationTransaction<T>(
  prisma: PrismaClient,
  journal: ExperimentalJournalOptions | undefined,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (!journal || journal.prisma !== prisma)
    throw new Error("Journal authority unavailable");
  let workError: unknown;
  let failed = false;
  const result = await withExperimentalJournalGuard({
    ...journal,
    work: async (tx) => {
      try {
        return await work(tx);
      } catch (error) {
        failed = true;
        workError = error;
        throw error;
      }
    },
  });
  if (result.status === "ok") return result.value;
  if (failed) throw workError;
  throw new Error("Journal authority unavailable or commit indeterminate");
}
