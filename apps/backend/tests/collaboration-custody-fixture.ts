import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@prisma/client";
import { localAgendaClient } from "../src/calendar-repository.js";
import { recordLocalRpoEvidence } from "../src/rpo-write-authority.js";

const signature = (message: string, key: KeyObject) =>
  sign(null, Buffer.from(message), key).toString("base64url");
const digest = (message: string) =>
  createHash("sha256").update(message).digest("hex");

// Exercise real prepared transactions with synthetic local signatures. No WAL
// archive, external custodian, recovery guarantee or application entry point.
export async function withSyntheticCustody(
  run: (
    guarded: PrismaClient,
    onNextPrepared: (action: () => Promise<void>) => void,
  ) => Promise<void>,
  evidenceTtlMs = 60_000,
) {
  if (
    !Number.isSafeInteger(evidenceTtlMs) ||
    evidenceTtlMs < 1 ||
    evidenceTtlMs > 540_000
  )
    throw new RangeError("Invalid isolated fixture lifetime");
  const url = process.env.DATABASE_URL;
  if (
    !url ||
    process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
    process.env.AGENDA_TEST_PREPARED !== "1" ||
    new URL(url).hostname !== "127.0.0.1" ||
    new URL(url).pathname !== "/agenda_test" ||
    new URL(url).search
  )
    throw new Error(
      "Requires an isolated synthetic cluster with prepared transactions",
    );
  const epoch = randomBytes(16).toString("hex");
  const schema = "a06_" + epoch;
  const id = Prisma.raw(schema);
  const database = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: url,
      options: "-c search_path=" + schema + ",public",
    }),
  });
  const issuer = generateKeyPairSync("ed25519"),
    custody = generateKeyPairSync("ed25519"),
    decision = generateKeyPairSync("ed25519");
  let created = false;
  const pending = new Set<string>();
  let beforeConfirmation: (() => Promise<void>) | undefined;
  try {
    await database.$executeRaw`CREATE SCHEMA ${id}`;
    created = true;
    await database.$executeRaw`CREATE TABLE ${id}.rpo_write_authority (LIKE public.rpo_write_authority INCLUDING ALL)`;
    await database.$executeRaw`INSERT INTO ${id}.rpo_write_authority (singleton) VALUES (TRUE)`;
    const [row] = await database.$queryRaw<
      Array<{
        system: string;
        timeline: string;
        lsn: string;
        now: bigint;
        generation: bigint;
        scope: string;
      }>
    >`
 SELECT system_identifier::text AS system,left(pg_walfile_name(pg_current_wal_insert_lsn()),8) AS timeline,
 pg_current_wal_flush_lsn()::text AS lsn, floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now,
 generation,current_schema()::text AS scope FROM pg_control_system(),rpo_write_authority WHERE singleton
 `;
    if (row?.scope !== schema)
      throw new Error("Fixture must use its own authority cursor");
    const identity = {
      deploymentId: "a06-tests",
      databaseName: "agenda_test",
      systemIdentifier: row.system,
      timeline: parseInt(row.timeline, 16),
      repositoryId: "fixture-vault",
      issuer: "fixture-issuer",
      keyId: "fixture-key",
      epoch,
    };
    const now = Number(row.now);
    const payload = {
      policy: "agenda-rpo-local-v1",
      environment: "local-test",
      identity,
      generation: String(row.generation),
      sequence: "2",
      baseManifestSha256: digest("fixture-base"),
      walChainSha256: digest("fixture-wal"),
      recoverableLsn: row.lsn,
      recoverableAtMs: now,
      observedAtMs: now,
      expiresAtMs: now + evidenceTtlMs,
      restoreProofId: "synthetic-a06",
    };
    const message = JSON.stringify([
      payload.policy,
      payload.environment,
      ...Object.values(identity),
      ...Object.values(payload).slice(3),
    ]);
    const previous = {
      epoch,
      generation: payload.generation,
      sequence: "1",
      recoverableAtMs: now - 1,
      recoverableLsn: "0/1",
      digest: null,
    };
    const anchor = {
      policy: "agenda-rpo-local-custody-v2",
      previous,
      attestationDigest: digest(message),
    };
    const publication = {
      trust: { identity, publicKey: issuer.publicKey },
      custodyKey: custody.publicKey,
      envelope: { payload, signature: signature(message, issuer.privateKey) },
      receipt: {
        payload: anchor,
        signature: signature(
          JSON.stringify([
            anchor.policy,
            ...Object.values(previous),
            anchor.attestationDigest,
          ]),
          custody.privateKey,
        ),
      },
    };
    if (
      !(await database.$transaction((tx) =>
        recordLocalRpoEvidence(tx, publication),
      ))
    )
      throw new Error("Synthetic publication rejected");
    const guarded = localAgendaClient(database, {
      ...publication,
      decisionKey: decision.publicKey,
      async publish(write) {
        pending.add(write.gid);
        // Hold the prepared write while a second real transaction competes.
        const action = beforeConfirmation;
        beforeConfirmation = undefined;
        await action?.();
        const archiveDigest = digest("fixture-" + write.gid);
        const decisionMessage = [
          "agenda-rpo-local-prepared-v2",
          "pending",
          write.runId,
          write.systemIdentifier,
          write.timeline,
          write.preparedLsn,
          archiveDigest,
          "commit",
          write.gid,
          write.xid,
          write.generation,
          write.deadlineMs,
          "",
        ].join("\n");
        const signed = signature(decisionMessage, decision.privateKey);
        const [time] = await database.$queryRaw<
          Array<{ ms: bigint }>
        >`SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS ms`;
        const publishedAtMs = Number(time.ms);
        const proof = [
          "agenda-rpo-local-write-custody-v1",
          digest(decisionMessage + signed),
          now,
          publishedAtMs,
          "",
        ].join("\n");
        return {
          archiveDigest,
          receipt: {
            decision: { message: decisionMessage, signature: signed },
            custody: {
              message: proof,
              signature: signature(proof, custody.privateKey),
            },
            recoverableAtMs: now,
            publishedAtMs,
          },
        };
      },
    });
    await run(guarded, (action) => {
      beforeConfirmation = action;
    });
    if (beforeConfirmation) throw new Error("Expected a prepared write");
  } finally {
    try {
      for (const gid of pending) {
        const rows = await database.$queryRaw<
          unknown[]
        >`SELECT gid FROM pg_prepared_xacts WHERE database=current_database() AND owner=current_user AND gid=${gid}`;
        if (rows.length && /^agenda-[a-f0-9-]{36}$/.test(gid))
          await database.$executeRawUnsafe("ROLLBACK PREPARED '" + gid + "'");
      }
      if (created) {
        await database.$executeRaw`DROP TABLE IF EXISTS ${id}.rpo_write_authority`;
        await database.$executeRaw`DROP SCHEMA ${id}`;
      }
    } finally {
      await database.$disconnect();
    }
  }
}
