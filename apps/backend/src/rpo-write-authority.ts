import type { Prisma } from "@prisma/client";

/**
 * Hold the shared authority lock until the caller's transaction ends. The
 * exclusive revocation lock therefore waits for previously admitted writes.
 * Admission stays closed until the evidence and durable commit bound can
 * both be verified inside the guarded workflow.
 */
export async function holdRpoWriteAuthority(
  tx: Prisma.TransactionClient,
): Promise<boolean> {
  await tx.$queryRaw`SELECT singleton FROM rpo_write_authority WHERE singleton = TRUE FOR SHARE`;
  return false;
}

/** Fail-closed containment. This operation can never grant write authority. */
export async function revokeRpoWriteAuthority(
  tx: Prisma.TransactionClient,
): Promise<void> {
  const revoked = await tx.$executeRaw`
    UPDATE rpo_write_authority
    SET generation = generation + 1, revoked_at = clock_timestamp(),
        evidence_digest = NULL, evidence_deadline_ms = NULL
    WHERE singleton = (
      SELECT singleton FROM rpo_write_authority WHERE singleton = TRUE FOR UPDATE
    )
  `;
  if (revoked !== 1) {
    throw new Error("RPO write authority revocation could not be confirmed");
  }
}
