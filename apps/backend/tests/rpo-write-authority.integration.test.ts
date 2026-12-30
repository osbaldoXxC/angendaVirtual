import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { setTimeout } from "node:timers/promises";

import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  holdRpoWriteAuthority,
  recordLocalRpoEvidence,
  revokeRpoWriteAuthority,
} from "../src/rpo-write-authority.js";

import {
  verifyLocalRpoEvidence,
  type VerifiedLocalRpoEvidence,
} from "../src/rpo-evidence.js";

const url = process.env.DATABASE_URL;
if (!url || process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1") {
  throw new Error("Synthetic database consent and DATABASE_URL are required");
}
const endpoint = new URL(url);
if (endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/agenda_test") {
  throw new Error("RPO tests require the isolated local agenda_test database");
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url, max: 3 }),
});
const fixtureSchema = "rpo_fixture_" + randomBytes(8).toString("hex");
const schemaIdentifier = Prisma.raw(fixtureSchema);
const lockTimeoutMs = 8_000;

beforeAll(async () => {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`CREATE SCHEMA ${schemaIdentifier}`;
    await tx.$executeRaw`
      CREATE TABLE ${schemaIdentifier}.rpo_write_authority
      (LIKE public.rpo_write_authority INCLUDING ALL)
    `;
    await tx.$executeRaw`
      INSERT INTO ${schemaIdentifier}.rpo_write_authority (singleton)
      VALUES (TRUE)
    `;
  });
});

afterAll(async () => {
  try {
    await prisma.$executeRaw`DROP TABLE IF EXISTS ${schemaIdentifier}.rpo_write_authority`;
    await prisma.$executeRaw`DROP SCHEMA IF EXISTS ${schemaIdentifier}`;
  } finally {
    await prisma.$disconnect();
  }
});

async function fixtureConnection(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`
    SELECT set_config('search_path', ${fixtureSchema}, TRUE),
           set_config('lock_timeout', ${String(lockTimeoutMs)}, TRUE)
  `;
  const [backend] = await tx.$queryRaw<Array<{ pid: number }>>`
    SELECT pg_backend_pid() AS pid
  `;
  if (!backend) throw new Error("Missing PostgreSQL backend");
  return backend.pid;
}

async function waitForBlock(waiter: number, holder: number) {
  const deadline = performance.now() + 3_000;
  while (performance.now() < deadline) {
    const [state] = await prisma.$queryRaw<Array<{ blocked: boolean }>>`
      SELECT ${holder}::int = ANY(pg_blocking_pids(${waiter}::int)) AS blocked
    `;
    if (state?.blocked) return;
    await setTimeout(10);
  }
  throw new Error("Expected PostgreSQL row-lock wait did not occur");
}

async function currentGeneration(tx: Prisma.TransactionClient) {
  const [row] = await tx.$queryRaw<Array<{ generation: bigint }>>`
    SELECT generation FROM ${schemaIdentifier}.rpo_write_authority
    WHERE singleton = TRUE
  `;
  if (!row) throw new Error("Missing isolated authority row");
  return row.generation;
}

async function databaseClock(tx: Prisma.TransactionClient) {
  const [row] = await tx.$queryRaw<
    Array<{ currentMs: bigint; transactionMs: bigint }>
  >`
    SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS "currentMs",
           floor(extract(epoch FROM transaction_timestamp()) * 1000)::bigint AS "transactionMs"
  `;
  if (!row) throw new Error("Missing PostgreSQL clock");
  return {
    currentMs: Number(row.currentMs),
    transactionMs: Number(row.transactionMs),
  };
}

async function clearFixtureEvidence() {
  await prisma.$executeRaw`
    UPDATE ${schemaIdentifier}.rpo_write_authority
    SET evidence_epoch = NULL, evidence_sequence = NULL, evidence_recoverable_at_ms = NULL,
        evidence_digest = NULL, evidence_deadline_ms = NULL
    WHERE singleton = TRUE
  `;
}

function signFixtureEvidence(
  generation: bigint,
  observedAtMs: number,
  expiresAtMs: number,
  overrides?: {
    systemIdentifier: string;
    timeline: number;
    sequence: string;
    recoverableLsn: string;
  },
) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const identity = {
    deploymentId: "authority-lock-test",
    databaseName: "agenda_test",
    systemIdentifier: overrides?.systemIdentifier ?? "123",
    timeline: overrides?.timeline ?? 1,
    repositoryId: "fixture-vault",
    issuer: "fixture-issuer",
    keyId: "fixture-key",
    epoch: "fixture-epoch",
  };
  const payload = {
    policy: "agenda-rpo-local-v1",
    environment: "local-test",
    identity,
    generation: String(generation),
    sequence: overrides?.sequence ?? "1",
    baseManifestSha256: "a".repeat(64),
    walChainSha256: "b".repeat(64),
    recoverableLsn: overrides?.recoverableLsn ?? "0/1",
    recoverableAtMs: observedAtMs,
    observedAtMs,
    expiresAtMs,
    restoreProofId: "fixture-restore",
  };
  const message = JSON.stringify([
    payload.policy,
    payload.environment,
    ...Object.values(identity),
    payload.generation,
    payload.sequence,
    payload.baseManifestSha256,
    payload.walChainSha256,
    payload.recoverableLsn,
    payload.recoverableAtMs,
    payload.observedAtMs,
    payload.expiresAtMs,
    payload.restoreProofId,
  ]);
  const signature = sign(null, Buffer.from(message), privateKey).toString(
    "base64url",
  );
  return {
    evidence: { payload, signature },
    trust: { identity, publicKey },
    issuerKey: privateKey,
  };
}

async function createFixturePublication({
  maximumAgeMs = 30_000,
  observedAtMs,
  attestationDigest,
  reuseIssuerKey = false,
  predecessor,
  overrides,
}: {
  maximumAgeMs?: number;
  observedAtMs?: number;
  attestationDigest?: string;
  reuseIssuerKey?: boolean;
  predecessor?: VerifiedLocalRpoEvidence;
  overrides?: { systemIdentifier?: string; recoverableLsn?: string };
} = {}) {
  const generation = await currentGeneration(prisma);
  const [server] = await prisma.$queryRaw<
    Array<{ systemIdentifier: string; timelineHex: string; flushLsn: string }>
  >`
    SELECT system_identifier::text AS "systemIdentifier",
           left(pg_walfile_name(pg_current_wal_insert_lsn()), 8) AS "timelineHex",
           pg_current_wal_flush_lsn()::text AS "flushLsn"
    FROM pg_control_system()
  `;
  if (!server) throw new Error("Missing isolated cluster identity");
  const { currentMs } = await databaseClock(prisma);
  const { evidence, trust, issuerKey } = signFixtureEvidence(
    generation,
    observedAtMs ?? currentMs,
    currentMs + maximumAgeMs,
    {
      sequence: String((predecessor?.sequence ?? 1n) + 1n),
      systemIdentifier: overrides?.systemIdentifier ?? server.systemIdentifier,
      timeline: Number.parseInt(server.timelineHex, 16),
      recoverableLsn: overrides?.recoverableLsn ?? server.flushLsn,
    },
  );
  const verified = verifyLocalRpoEvidence(evidence, trust, currentMs);
  if (!verified) throw new Error("Could not sign an isolated attestation");
  const previous = {
    epoch: trust.identity.epoch,
    generation: String(generation),
    sequence: String(predecessor?.sequence ?? 1n),
    recoverableAtMs:
      predecessor?.recoverableAtMs ?? verified.recoverableAtMs - 1,
    recoverableLsn: predecessor?.recoverableLsn ?? "0/1",
    digest: predecessor?.digest ?? null,
  };
  const payload = {
    policy: "agenda-rpo-local-custody-v2",
    previous,
    attestationDigest: attestationDigest ?? verified.digest,
  };
  const custody = reuseIssuerKey
    ? { privateKey: issuerKey, publicKey: trust.publicKey }
    : generateKeyPairSync("ed25519");
  const signature = sign(
    null,
    Buffer.from(
      JSON.stringify([
        payload.policy,
        previous.epoch,
        previous.generation,
        previous.sequence,
        previous.recoverableAtMs,
        previous.recoverableLsn,
        previous.digest,
        payload.attestationDigest,
      ]),
    ),
    custody.privateKey,
  ).toString("base64url");
  return {
    envelope: evidence,
    trust,
    receipt: { payload, signature },
    custodyKey: custody.publicKey,
    published: { ...verified, epoch: previous.epoch },
  };
}

describe("RPO authority serialization in PostgreSQL", () => {
  it.each([
    { holderRevokes: false, waiterRevokes: true },
    { holderRevokes: true, waiterRevokes: false },
    { holderRevokes: true, waiterRevokes: true },
  ])(
    "serializes authority operations (holder revokes: $holderRevokes, waiter revokes: $waiterRevokes)",
    async ({ holderRevokes, waiterRevokes }) => {
      const before = await currentGeneration(prisma);
      const firstPid = Promise.withResolvers<number>();
      const secondPid = Promise.withResolvers<number>();
      const release = Promise.withResolvers<void>();
      const options = { timeout: lockTimeoutMs, maxWait: 3_000 };

      const first = prisma.$transaction(async (tx) => {
        const pid = await fixtureConnection(tx);
        if (holderRevokes) await revokeRpoWriteAuthority(tx);
        else expect(await holdRpoWriteAuthority(tx)).toBe(false);
        firstPid.resolve(pid);
        await release.promise;
      }, options);
      void first.catch(firstPid.reject);

      const second = prisma.$transaction(async (tx) => {
        await firstPid.promise;
        secondPid.resolve(await fixtureConnection(tx));
        if (waiterRevokes) await revokeRpoWriteAuthority(tx);
        else expect(await holdRpoWriteAuthority(tx)).toBe(false);
        return currentGeneration(tx);
      }, options);
      void second.catch(secondPid.reject);

      try {
        await waitForBlock(await secondPid.promise, await firstPid.promise);
        expect(await currentGeneration(prisma)).toBe(before);
        release.resolve();
        await first;
        const revokedGeneration =
          before + BigInt(Number(holderRevokes) + Number(waiterRevokes));
        expect(await second).toBe(revokedGeneration);
        expect(await currentGeneration(prisma)).toBe(revokedGeneration);
      } finally {
        release.resolve();
        await Promise.allSettled([first, second]);
      }
    },
    12_000,
  );

  it("rejects evidence that expires while PostgreSQL waits for the authority row", async () => {
    const generation = await currentGeneration(prisma);
    const holderPid = Promise.withResolvers<number>();
    const contender = Promise.withResolvers<{
      pid: number;
      deadline: number;
    }>();
    const release = Promise.withResolvers<void>();
    const options = { timeout: lockTimeoutMs, maxWait: 3_000 };

    const holder = prisma.$transaction(async (tx) => {
      const pid = await fixtureConnection(tx);
      await tx.$queryRaw`
        SELECT singleton FROM rpo_write_authority WHERE singleton = TRUE FOR UPDATE
      `;
      holderPid.resolve(pid);
      await release.promise;
    }, options);
    void holder.catch(holderPid.reject);

    const waiting = prisma.$transaction(async (tx) => {
      await holderPid.promise;
      const pid = await fixtureConnection(tx);
      const before = await databaseClock(tx);
      const publication = await createFixturePublication({
        maximumAgeMs: 1_500,
        observedAtMs: before.transactionMs,
      });
      const { envelope: evidence, trust, published } = publication;
      const deadline = published.deadlineMs;
      expect(
        verifyLocalRpoEvidence(evidence, trust, before.currentMs),
      ).toMatchObject({
        generation,
        deadlineMs: deadline,
      });
      contender.resolve({ pid, deadline });

      expect(await recordLocalRpoEvidence(tx, publication)).toBe(false);
      const after = await databaseClock(tx);
      expect(after.transactionMs).toBe(before.transactionMs);
      expect(after.currentMs).toBeGreaterThanOrEqual(deadline);
      expect(
        verifyLocalRpoEvidence(evidence, trust, after.transactionMs),
      ).toMatchObject({ generation });
      expect(
        verifyLocalRpoEvidence(evidence, trust, after.currentMs),
      ).toBeNull();
      expect(await currentGeneration(tx)).toBe(generation);
    }, options);
    void waiting.catch(contender.reject);

    try {
      const { pid, deadline } = await contender.promise;
      await waitForBlock(pid, await holderPid.promise);
      await prisma.$queryRaw`
        SELECT 1 AS waited FROM pg_sleep(
          GREATEST(0, ${deadline}::double precision / 1000 - extract(epoch FROM clock_timestamp())) + 0.01
        )
      `;
      await waitForBlock(pid, await holderPid.promise);
      release.resolve();
      await Promise.all([holder, waiting]);
    } finally {
      release.resolve();
      await Promise.allSettled([holder, waiting]);
    }
  }, 12_000);

  it("keeps admission closed and reports a failed revocation when the authority row is missing", async () => {
    const previousGeneration = await currentGeneration(prisma);

    await expect(
      prisma.$transaction(async (tx) => {
        await fixtureConnection(tx);
        const deleted = await tx.$executeRaw`
          DELETE FROM rpo_write_authority WHERE singleton = TRUE
        `;
        expect(deleted).toBe(1);
        expect(await holdRpoWriteAuthority(tx)).toBe(false);
        await revokeRpoWriteAuthority(tx);
        // Preserve the fixture on the failing implementation as well.
        throw new Error("Revocation unexpectedly reported success");
      }),
    ).rejects.toThrow("RPO write authority revocation could not be confirmed");

    expect(await currentGeneration(prisma)).toBe(previousGeneration);
  });

  it("records an independently published cursor once and keeps business writes closed", async () => {
    const publication = await createFixturePublication();
    const { published } = publication;
    const wrongCluster = await createFixturePublication({
      overrides: { systemIdentifier: "1" },
    });
    const futureWal = await createFixturePublication({
      overrides: { recoverableLsn: "FFFFFFFF/FFFFFFFF" },
    });
    const wrongDigest = await createFixturePublication({
      attestationDigest: "0".repeat(64),
    });
    const sameSigner = await createFixturePublication({ reuseIssuerKey: true });
    await prisma.$transaction(async (tx) => {
      await fixtureConnection(tx);
      expect(await recordLocalRpoEvidence(tx, wrongCluster)).toBe(false);
      expect(await recordLocalRpoEvidence(tx, futureWal)).toBe(false);
      expect(await recordLocalRpoEvidence(tx, wrongDigest)).toBe(false);
      expect(await recordLocalRpoEvidence(tx, sameSigner)).toBe(false);
      expect(
        await recordLocalRpoEvidence(tx, {
          ...publication,
          receipt: {
            ...publication.receipt,
            payload: {
              ...publication.receipt.payload,
              previous: {
                ...publication.receipt.payload.previous,
                sequence: "3",
              },
            },
          },
        }),
      ).toBe(false);
    });
    const results = await Promise.all(
      [publication, publication].map((record) =>
        prisma.$transaction(async (tx) => {
          await fixtureConnection(tx);
          return recordLocalRpoEvidence(tx, record);
        }),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    await prisma.$transaction(async (tx) => {
      await fixtureConnection(tx);
      expect(await holdRpoWriteAuthority(tx)).toBe(false);
      expect(
        await tx.$queryRaw`
          SELECT generation, evidence_epoch, evidence_sequence,
                 evidence_recoverable_at_ms, evidence_digest, evidence_deadline_ms
          FROM rpo_write_authority WHERE singleton = TRUE
        `,
      ).toEqual([
        {
          generation: published.generation,
          evidence_epoch: published.epoch,
          evidence_sequence: published.sequence,
          evidence_recoverable_at_ms: BigInt(published.recoverableAtMs),
          evidence_digest: published.digest,
          evidence_deadline_ms: BigInt(published.deadlineMs),
        },
      ]);
      await revokeRpoWriteAuthority(tx);
    });
    await prisma.$transaction(async (tx) => {
      await fixtureConnection(tx);
      expect(await recordLocalRpoEvidence(tx, publication)).toBe(false);
      expect(await currentGeneration(tx)).toBe(published.generation + 1n);
      expect(
        await tx.$queryRaw`
          SELECT evidence_sequence, evidence_digest, evidence_deadline_ms
          FROM rpo_write_authority WHERE singleton = TRUE
        `,
      ).toEqual([
        {
          evidence_sequence: published.sequence,
          evidence_digest: null,
          evidence_deadline_ms: null,
        },
      ]);
    });
  });

  it.each([true, false])(
    "orders custody renewal and revocation (renewal first: %s)",
    async (renewalFirst) => {
      await clearFixtureEvidence();
      const initial = await createFixturePublication();
      await prisma.$transaction(async (tx) => {
        await fixtureConnection(tx);
        expect(await recordLocalRpoEvidence(tx, initial)).toBe(true);
      });
      const renewal = await createFixturePublication({
        predecessor: initial.published,
      });
      const mismatched = await createFixturePublication({
        predecessor: { ...initial.published, digest: "0".repeat(64) },
      });
      await prisma.$transaction(async (tx) => {
        await fixtureConnection(tx);
        expect(await recordLocalRpoEvidence(tx, mismatched)).toBe(false);
      });
      const holderPid = Promise.withResolvers<number>();
      const waiterPid = Promise.withResolvers<number>();
      const release = Promise.withResolvers<void>();
      const options = { timeout: lockTimeoutMs, maxWait: 3_000 };
      const holder = prisma.$transaction(async (tx) => {
        const pid = await fixtureConnection(tx);
        if (renewalFirst)
          expect(await recordLocalRpoEvidence(tx, renewal)).toBe(true);
        else await revokeRpoWriteAuthority(tx);
        holderPid.resolve(pid);
        await release.promise;
      }, options);
      void holder.catch(holderPid.reject);
      const waiter = prisma.$transaction(async (tx) => {
        await holderPid.promise;
        waiterPid.resolve(await fixtureConnection(tx));
        if (renewalFirst) await revokeRpoWriteAuthority(tx);
        else expect(await recordLocalRpoEvidence(tx, renewal)).toBe(false);
      }, options);
      void waiter.catch(waiterPid.reject);
      try {
        await waitForBlock(await waiterPid.promise, await holderPid.promise);
        release.resolve();
        await Promise.all([holder, waiter]);
      } finally {
        release.resolve();
        await Promise.allSettled([holder, waiter]);
      }
      await prisma.$transaction(async (tx) => {
        await fixtureConnection(tx);
        expect(await recordLocalRpoEvidence(tx, renewal)).toBe(false);
        expect(await holdRpoWriteAuthority(tx)).toBe(false);
        expect(
          await tx.$queryRaw`
          SELECT generation, evidence_sequence, evidence_digest, evidence_deadline_ms
          FROM rpo_write_authority WHERE singleton = TRUE
        `,
        ).toEqual([
          {
            generation: initial.published.generation + 1n,
            evidence_sequence: renewalFirst ? 3n : 2n,
            evidence_digest: null,
            evidence_deadline_ms: null,
          },
        ]);
      });
    },
    12_000,
  );

  it("rejects renewal after the registered evidence has expired", async () => {
    await clearFixtureEvidence();
    const initial = await createFixturePublication({ maximumAgeMs: 1_500 });
    await prisma.$transaction(async (tx) => {
      await fixtureConnection(tx);
      expect(await recordLocalRpoEvidence(tx, initial)).toBe(true);
    });
    const renewal = await createFixturePublication({
      predecessor: initial.published,
    });
    await prisma.$queryRaw`
      SELECT 1 AS waited FROM pg_sleep_until(
        to_timestamp(${initial.published.deadlineMs}::double precision / 1000) + interval '10 milliseconds'
      )
    `;
    await prisma.$transaction(async (tx) => {
      await fixtureConnection(tx);
      const { currentMs } = await databaseClock(tx);
      expect(
        verifyLocalRpoEvidence(renewal.envelope, renewal.trust, currentMs),
      ).not.toBeNull();
      expect(await recordLocalRpoEvidence(tx, renewal)).toBe(false);
      expect(
        await tx.$queryRaw`
        SELECT evidence_sequence, evidence_digest, evidence_deadline_ms
        FROM rpo_write_authority WHERE singleton = TRUE
      `,
      ).toEqual([
        {
          evidence_sequence: initial.published.sequence,
          evidence_digest: initial.published.digest,
          evidence_deadline_ms: BigInt(initial.published.deadlineMs),
        },
      ]);
    });
  });

  it.each([
    ["missing sequence", "epoch-a", null, 1_000n, null, null],
    ["invalid epoch", "bad epoch", 7n, 1_000n, null, null],
    ["zero sequence", "epoch-a", 0n, 1_000n, null, null],
    ["negative recoverable time", "epoch-a", 7n, -1n, null, null],
    ["digest without deadline", "epoch-a", 7n, 1_000n, "a".repeat(64), null],
    ["deadline without cursor", null, null, null, "a".repeat(64), 2_000n],
    [
      "deadline at recoverable time",
      "epoch-a",
      7n,
      1_000n,
      "a".repeat(64),
      1_000n,
    ],
    ["invalid digest", "epoch-a", 7n, 1_000n, "z".repeat(64), 2_000n],
  ] as const)(
    "rejects invalid evidence state with %s",
    async (_name, epoch, sequence, recoverableAt, digest, deadline) => {
      await expect(prisma.$executeRaw`
      UPDATE ${schemaIdentifier}.rpo_write_authority
      SET evidence_epoch = ${epoch}, evidence_sequence = ${sequence},
          evidence_recoverable_at_ms = ${recoverableAt}, evidence_digest = ${digest},
          evidence_deadline_ms = ${deadline}
      WHERE singleton = TRUE
    `).rejects.toMatchObject({
        code: "P2010",
        meta: { driverAdapterError: { cause: { originalCode: "23514" } } },
      });
    },
  );

  it("invalidates the evidence while preserving the cursor during revocation", async () => {
    const initialGeneration = await currentGeneration(prisma);
    const epoch = "epoch-a";
    const sequence = 7n;
    const recoverableAt = 1_000n;
    const deadline = 2_000n;
    const digest = "a".repeat(64);
    await prisma.$transaction(async (tx) => {
      await fixtureConnection(tx);
      expect(
        await tx.$executeRaw`
        UPDATE rpo_write_authority
        SET evidence_epoch = ${epoch}, evidence_sequence = ${sequence},
            evidence_recoverable_at_ms = ${recoverableAt}, evidence_digest = ${digest},
            evidence_deadline_ms = ${deadline}
        WHERE singleton = TRUE
      `,
      ).toBe(1);
      expect(await holdRpoWriteAuthority(tx)).toBe(false);
      await revokeRpoWriteAuthority(tx);
    });
    const rows = await prisma.$queryRaw`
      SELECT generation, evidence_epoch, evidence_sequence,
             evidence_recoverable_at_ms, evidence_digest, evidence_deadline_ms
      FROM ${schemaIdentifier}.rpo_write_authority WHERE singleton = TRUE
    `;
    expect(rows).toEqual([
      {
        generation: initialGeneration + 1n,
        evidence_epoch: epoch,
        evidence_sequence: sequence,
        evidence_recoverable_at_ms: recoverableAt,
        evidence_digest: null,
        evidence_deadline_ms: null,
      },
    ]);
  });
});
