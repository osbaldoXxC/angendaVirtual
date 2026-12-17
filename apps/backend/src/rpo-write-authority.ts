import { randomUUID, type KeyObject } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  verifyLocalRpoCustodyReceipt,
  verifyLocalRpoEvidence,
  verifyLocalRpoWriteConfirmation,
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
 * A publication alone never admits a business write.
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
  const admission = preparing.get(tx);
  if (admission) {
    admission.checked = (await databaseTime(tx)) < admission.deadline;
    return admission.checked;
  }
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

const preparing = new WeakMap<
  Prisma.TransactionClient,
  { deadline: number; checked: boolean }
>();

async function databaseTime(tx: Prisma.TransactionClient) {
  const [row] = await tx.$queryRaw<Array<{ ms: bigint }>>`
    SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS ms
  `;
  return Number(row.ms);
}

type LocalPreparation = Readonly<{
  runId: string;
  systemIdentifier: string;
  timeline: string;
  gid: string;
  xid: string;
  generation: string;
  deadlineMs: number;
  preparedLsn: string;
}>;

type LocalCoordinator = LocalRpoEvidencePublication & {
  decisionKey: KeyObject;
  publish: (
    write: LocalPreparation,
  ) => Promise<{ archiveDigest: string; receipt: unknown }>;
};

function unavailable(): never {
  throw new Error("Local recovery protection unavailable");
}

/**
 * Dedicated transactional entry for the isolated agenda_test host. Only the
 * exact interactive transaction holding the cursor lock gets an admission.
 * A missing/ambiguous receipt must leave the preparation for reconciliation.
 */
export async function runLocalRpoAgendaTransaction<Result>(
  database: PrismaClient,
  coordinator: LocalCoordinator,
  operation: (tx: Prisma.TransactionClient) => Promise<Result>,
): Promise<Result> {
  const { trust, envelope, receipt, decisionKey, custodyKey } = coordinator;
  const identity = { ...trust.identity };
  const custody = verifyLocalRpoCustodyReceipt(
    receipt,
    custodyKey,
    trust.publicKey,
  );
  if (
    !custody ||
    identity.databaseName !== "agenda_test" ||
    !/^[a-f0-9]{32}$/.test(identity.epoch)
  )
    unavailable();

  // No user-controlled input enters a transaction-control statement.
  const gid = "agenda-" + randomUUID();
  const rejected = new Error("Agenda operation declined");
  let declined: Result;
  const prepared = await database
    .$transaction(async (tx) => {
      const [lock] = await tx.$queryRaw<Array<{ acquired: boolean }>>`
      SELECT pg_try_advisory_xact_lock(320009) AS acquired
    `;
      if (!lock?.acquired) unavailable();
      const [row] = await tx.$queryRaw<
        Array<{
          generation: bigint;
          digest: string | null;
          sequence: bigint | null;
          deadline: bigint | null;
          epoch: string | null;
          system: string;
          timeline: string;
        }>
      >`
      SELECT generation, evidence_digest AS digest, evidence_epoch AS epoch,
             evidence_sequence AS sequence, evidence_deadline_ms AS deadline,
             (SELECT system_identifier::text FROM pg_control_system()) AS system,
             left(pg_walfile_name(pg_current_wal_insert_lsn()), 8) AS timeline
      FROM rpo_write_authority WHERE singleton AND current_database() = 'agenda_test'
        AND NOT EXISTS (SELECT 1 FROM pg_prepared_xacts WHERE database = current_database())
      FOR UPDATE NOWAIT
    `;
      const admittedAt = await databaseTime(tx);
      const evidence = verifyLocalRpoEvidence(envelope, trust, admittedAt);
      if (
        !row ||
        !evidence ||
        row.epoch !== identity.epoch ||
        row.system !== identity.systemIdentifier ||
        Number.parseInt(row.timeline, 16) !== identity.timeline ||
        row.generation !== evidence.generation ||
        row.digest !== evidence.digest ||
        row.sequence !== evidence.sequence ||
        row.deadline !== BigInt(evidence.deadlineMs) ||
        custody.attestationDigest !== evidence.digest ||
        custody.previous.epoch !== row.epoch ||
        custody.previous.generation !== row.generation ||
        custody.previous.sequence >= row.sequence
      )
        unavailable();

      const admission = { deadline: evidence.deadlineMs, checked: false };
      preparing.set(tx, admission);
      let result: Result;
      try {
        result = await operation(tx);
      } finally {
        preparing.delete(tx);
      }
      // A rejected request may have touched session activity before admission.
      // Roll that work back and preserve the service's existing HTTP outcome.
      if (
        result &&
        typeof result === "object" &&
        "status" in result &&
        typeof result.status === "string" &&
        [
          "invalid",
          "unauthorized",
          "not-found",
          "calendar-not-found",
          "category-not-found",
          "overlap",
          "version-conflict",
          "state-conflict",
          "idempotency-conflict",
          "unavailable",
        ].includes(result.status)
      ) {
        declined = result;
        throw rejected;
      }
      const now = await databaseTime(tx);
      if (!admission.checked || now < admittedAt || now >= evidence.deadlineMs)
        unavailable();
      const [transaction] = await tx.$queryRaw<Array<{ xid: string }>>`
      SELECT pg_current_xact_id()::text AS xid
    `;
      // PREPARE ends this transaction. Prisma's final COMMIT has no active
      // transaction left and cannot make the prepared rows visible.
      await tx.$executeRawUnsafe("PREPARE TRANSACTION '" + gid + "'");
      return {
        result,
        evidence,
        xid: transaction.xid,
        timeline: row.timeline,
        now,
      };
    })
    .catch((error: unknown) => {
      if (error !== rejected) throw error;
      return null;
    });
  if (!prepared) return declined!;

  const [pending] = await database.$queryRaw<Array<{ lsn: string }>>`
    SELECT pg_current_wal_flush_lsn()::text AS lsn FROM pg_prepared_xacts
    WHERE gid = ${gid} AND transaction::text = ${prepared.xid}
      AND database = current_database() AND owner = current_user
  `;
  if (!pending) unavailable();
  const write = Object.freeze({
    gid,
    xid: prepared.xid,
    preparedLsn: pending.lsn,
    systemIdentifier: identity.systemIdentifier,
    timeline: prepared.timeline,
    runId: identity.epoch,
    generation: String(prepared.evidence.generation),
    deadlineMs: prepared.evidence.deadlineMs,
  });
  const publication = await coordinator.publish(write);
  const confirmed = async () => {
    const serverTimeMs = await databaseTime(database);
    return (
      serverTimeMs >= prepared.now &&
      serverTimeMs < write.deadlineMs &&
      verifyLocalRpoWriteConfirmation(publication.receipt, {
        expected: { ...write, archiveDigest: publication.archiveDigest },
        decisionKey,
        custodyKey,
        serverTimeMs,
      })
    );
  };
  if (!(await confirmed())) unavailable();
  await database.$executeRawUnsafe("COMMIT PREPARED '" + gid + "'");
  const [outcome] = await database.$queryRaw<Array<{ status: string }>>`
    SELECT pg_xact_status(${prepared.xid}::xid8) AS status
  `;
  if (outcome?.status !== "committed" || !(await confirmed())) unavailable();
  return prepared.result;
}
