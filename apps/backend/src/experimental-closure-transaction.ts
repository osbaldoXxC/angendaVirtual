import type { Prisma, PrismaClient } from "@prisma/client";
import {
  lockExperimentalGeneration,
  type ExperimentalGenerationIdentity,
} from "./experimental-generation-fence.js";
import {
  ClosureIntentJournal,
  type AuthorizedClosureIntent,
  type ClosureIntent,
  type ClosureJournalCoordinator,
} from "./closure-intent-journal.js";

type ExperimentalResult =
  | { status: "committed"; intent: ClosureIntent }
  | { status: "declined" }
  | { status: "unavailable" }
  | { status: "indeterminate" };

/** Experimental primitive only. No application boundary is wired to this.
 * Callers must not treat it as protection without a global interlock and ID
 * deduplication. All participants must use the same database and lock key. */
export async function experimentalClosureTransaction(options: {
  prisma: PrismaClient;
  directory: string;
  expectedStoreId: string;
  expectedDbEpoch: string;
  generation: ExperimentalGenerationIdentity;
  authorize: (
    tx: Prisma.TransactionClient,
  ) => Promise<AuthorizedClosureIntent | null>;
  apply: (tx: Prisma.TransactionClient, intent: ClosureIntent) => Promise<void>;
}): Promise<ExperimentalResult> {
  let transaction: Prisma.TransactionClient | undefined;
  let attemptedPublication = false;
  const coordinator: ClosureJournalCoordinator = {
    async withExclusiveLock(fn) {
      return options.prisma.$transaction(
        async (tx) => {
          // Transaction-scoped lock remains held through COMMIT or ROLLBACK.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(1094927428, 1129074515)`;
          if (
            !options.generation ||
            options.generation.storeId !== options.expectedStoreId ||
            options.generation.dbEpoch !== options.expectedDbEpoch ||
            !(await lockExperimentalGeneration(tx, options.generation))
          )
            throw new Error("Generation unavailable");
          transaction = tx;
          try {
            return await fn({
              async isIntentCommitted() {
                return false;
              },
            });
          } finally {
            transaction = undefined;
          }
        },
        { timeout: 30000 },
      );
    },
  };
  const opened = await ClosureIntentJournal.openExisting({
    directory: options.directory,
    expectedStoreId: options.expectedStoreId,
    expectedDbEpoch: options.expectedDbEpoch,
    coordinator,
  });
  if (opened.status !== "ok") return { status: "unavailable" };
  try {
    return await opened.value.withExclusivePublisher(
      async ({ scan, publish }) => {
        const tx = transaction;
        if (!tx) throw new Error("Missing transaction");
        if ((await scan()).status !== "clear")
          throw new Error("Journal is not clear");
        const authorized = await options.authorize(tx);
        if (!authorized) return { status: "declined" } as const;
        attemptedPublication = true;
        const result = await publish(authorized);
        if (result.status !== "ok")
          throw new Error("Publication not confirmed");
        await options.apply(tx, result.value);
        return { status: "committed", intent: result.value } as const;
      },
    );
  } catch {
    // A commit failure can be ambiguous. Never delete the published intent.
    return attemptedPublication
      ? { status: "indeterminate" }
      : { status: "unavailable" };
  }
}
