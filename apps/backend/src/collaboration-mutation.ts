import type { Prisma, PrismaClient } from "@prisma/client";
import { runAgendaMutation } from "./calendar-repository.js";

// Only these A06 outcomes can commit. In particular, a refusal before
// admission must also roll back authenticateAccessToken's activity update.
const accepted = new Set([
  "acknowledged",
  "accepted", // Invitation issued or explicitly consumed.
  "ok", // General reminder preferences.
  "assigned",
  "removed",
  "created",
  "resolved",
  "completed",
  "applied",
  "approval-attempt-recorded",
  "registered",
  "cancelled",
  "reserved",
  "replayed",
  "resolution-replayed",
]);

export async function mutateCollaboration<Result extends { status: string }>(
  database: PrismaClient,
  mutate: (
    tx: Prisma.TransactionClient,
    admit: () => Promise<void>,
  ) => Promise<Result>,
): Promise<Result | { status: "unavailable" }> {
  const rollback = new Error("Collaboration operation declined");
  let declined: Result | undefined;
  try {
    return await runAgendaMutation(database, async (tx, admit) => {
      let admitted = false;
      const result = await mutate(tx, async () => {
        await admit();
        admitted = true;
      });
      if (!accepted.has(result.status)) {
        declined = result;
        throw rollback;
      }
      if (!admitted) throw rollback;
      return result;
    });
  } catch (error) {
    if (error === rollback)
      return declined ?? { status: "unavailable" as const };
    throw error;
  }
}
