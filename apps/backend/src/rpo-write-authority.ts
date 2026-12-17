import type { KeyObject } from "node:crypto";

import type { Prisma } from "@prisma/client";

import {
  verifyLocalRpoCustodyReceipt,
  verifyLocalRpoEvidenceAdvance,
  type LocalRpoEvidenceTrust,
} from "./rpo-evidence.js";

type LocalRpoEvidencePublication = Readonly<{
  envelope: unknown;
  trust: LocalRpoEvidenceTrust;
  receipt: unknown;
  custodyKey: KeyObject;
}>;

/**
 * Record evidence independently acknowledged by the isolated repository.
 * All business writes remain denied.
 */
export async function recordLocalRpoEvidence(
  tx: Prisma.TransactionClient,
  publication: LocalRpoEvidencePublication,
): Promise<boolean> {
  const { envelope, trust, receipt, custodyKey } = publication;
  const custody = verifyLocalRpoCustodyReceipt(
    receipt,
    custodyKey,
    trust.publicKey,
  );
  if (!custody) return false;

  const [authority] = await tx.$queryRaw<
    Array<{
      generation: bigint;
      epoch: string | null;
      sequence: bigint | null;
      recoverableAtMs: bigint | null;
      digest: string | null;
    }>
  >`
    SELECT generation, evidence_epoch AS epoch, evidence_sequence AS sequence,
           evidence_recoverable_at_ms AS "recoverableAtMs", evidence_digest AS digest
    FROM rpo_write_authority WHERE singleton = TRUE FOR UPDATE
  `;
  if (!authority) return false;
  if (
    authority.sequence === custody.previous.sequence &&
    authority.digest !== custody.previous.digest
  ) {
    return false;
  }

  const [server] = await tx.$queryRaw<
    Array<{
      databaseName: string;
      systemIdentifier: string;
      timelineHex: string;
      nowMs: bigint;
    }>
  >`
    SELECT current_database()::text AS "databaseName",
           system_identifier::text AS "systemIdentifier",
           left(pg_walfile_name(pg_current_wal_insert_lsn()), 8) AS "timelineHex",
           floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS "nowMs"
    FROM pg_control_system()
  `;
  if (
    !server ||
    server.databaseName !== trust.identity.databaseName ||
    server.systemIdentifier !== trust.identity.systemIdentifier ||
    Number.parseInt(server.timelineHex, 16) !== trust.identity.timeline
  ) {
    return false;
  }

  // PostgreSQL requires the cursor columns to be either all null or all set.
  const database =
    authority.epoch !== null &&
    authority.sequence !== null &&
    authority.recoverableAtMs !== null
      ? {
          epoch: authority.epoch,
          sequence: authority.sequence,
          recoverableAtMs: Number(authority.recoverableAtMs),
        }
      : null;
  const evidence = verifyLocalRpoEvidenceAdvance(
    envelope,
    trust,
    Number(server.nowMs),
    { generation: authority.generation, database, external: custody.previous },
  );
  if (!evidence || custody.attestationDigest !== evidence.digest) return false;

  const updated = await tx.$executeRaw`
    UPDATE rpo_write_authority
    SET evidence_epoch = ${custody.previous.epoch}, evidence_sequence = ${evidence.sequence},
        evidence_recoverable_at_ms = ${BigInt(evidence.recoverableAtMs)},
        evidence_digest = ${evidence.digest}, evidence_deadline_ms = ${BigInt(evidence.deadlineMs)}
    WHERE singleton = TRUE
      AND floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint < ${BigInt(evidence.deadlineMs)}
      AND (
        evidence_deadline_ms IS NULL OR
        floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint < evidence_deadline_ms
      )
      AND pg_current_wal_flush_lsn() >= ${evidence.recoverableLsn}::pg_lsn
  `;
  return updated === 1;
}

/**
 * Hold the shared authority lock until the caller's transaction ends. The
 * exclusive revocation lock therefore waits for previously admitted writes.
 * Admission stays closed until the caller uses the verified write
 * confirmation protocol throughout its transaction and recovery workflow.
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
