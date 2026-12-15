import type { Prisma } from "@prisma/client";

/**
 * Hold the shared authority lock until the caller's transaction ends. The
 * exclusive revocation lock therefore waits for previously admitted writes.
 * No evidence verifier or freshness policy is approved yet, so no persisted
 * value or caller-supplied boolean can grant write authority.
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
  await tx.$queryRaw`SELECT singleton FROM rpo_write_authority WHERE singleton = TRUE FOR UPDATE`;
  await tx.$executeRaw`
    UPDATE rpo_write_authority SET generation = generation + 1, revoked_at = clock_timestamp()
    WHERE singleton = TRUE
  `;
}
