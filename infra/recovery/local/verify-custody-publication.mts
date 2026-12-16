import { strict as assert } from "node:assert";
import { createPublicKey } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import type { LocalRpoEvidenceTrust } from "./src/rpo-evidence.ts";
import {
  holdRpoWriteAuthority,
  recordLocalRpoEvidence,
} from "./src/rpo-write-authority.ts";

function required(name: string): string {
  const value = process.env[name];
  assert(value, "Missing fixture value " + name);
  return value;
}

function pinnedKey(name: string) {
  return createPublicKey({
    key: Buffer.from(required(name), "base64"),
    format: "der",
    type: "spki",
  });
}

async function readPublication(path: string) {
  return JSON.parse(await readFile(path, "utf8")) as {
    evidence: unknown;
    receipt: { payload: unknown; signature: string };
  };
}

// The runner mounts custody read-only and supplies trust separately.
const { evidence, receipt } = await readPublication(
  "/journal/publication.json",
);
const sequence = BigInt(required("RPO_FIXTURE_CUSTODY_SEQUENCE"));
assert(sequence === 2n || sequence === 3n);
const publication = {
  envelope: evidence,
  receipt,
  trust: {
    identity: JSON.parse(
      required("RPO_FIXTURE_CUSTODY_IDENTITY"),
    ) as LocalRpoEvidenceTrust["identity"],
    publicKey: pinnedKey("RPO_FIXTURE_ISSUER_PUBLIC_KEY"),
  },
  custodyKey: pinnedKey("RPO_FIXTURE_CUSTODY_PUBLIC_KEY"),
};
const prisma = new PrismaClient({
  adapter: new PrismaPg({
    host: "/custody-socket",
    port: 55432,
    database: "agenda_test",
    user: "rpo_fixture_operator",
    password: required("RPO_FIXTURE_CUSTODY_PASSWORD"),
    max: 1,
  }),
});

function readStatus() {
  return prisma.$queryRaw<
    Array<{
      generation: bigint;
      revokedAt: Date;
      sequence: bigint;
      digest: string | null;
      deadline: bigint | null;
    }>
  >`
    SELECT generation, revoked_at AS "revokedAt", evidence_sequence AS sequence,
           evidence_digest AS digest, evidence_deadline_ms AS deadline
    FROM rpo_write_authority WHERE singleton = TRUE
  `;
}

try {
  const [initial] = await readStatus();
  assert(initial && initial.sequence === sequence - 1n);
  const altered = {
    ...publication,
    receipt: { ...receipt, signature: "A".repeat(86) },
  };
  assert.equal(
    await prisma.$transaction((tx) => recordLocalRpoEvidence(tx, altered)),
    false,
  );
  assert.deepEqual(await readStatus(), [initial]);
  assert.equal(
    await prisma.$transaction((tx) => recordLocalRpoEvidence(tx, publication)),
    true,
  );
  const [recorded] = await readStatus();
  assert(recorded && recorded.digest && recorded.deadline);
  assert.equal(recorded.sequence, sequence);
  if (initial.deadline !== null) assert(recorded.deadline > initial.deadline);
  assert.equal(recorded.generation, initial.generation);
  assert.deepEqual(recorded.revokedAt, initial.revokedAt);
  assert.equal(
    await prisma.$transaction((tx) => recordLocalRpoEvidence(tx, publication)),
    false,
  );
  assert.deepEqual(await readStatus(), [recorded]);
  assert.equal(await prisma.$transaction(holdRpoWriteAuthority), false);
  let archivedResult = "";
  if (sequence === 3n) {
    const archived = await readPublication("/journal/publication-2.json");
    assert.equal(
      await prisma.$transaction((tx) =>
        recordLocalRpoEvidence(tx, {
          ...publication,
          envelope: archived.evidence,
          receipt: archived.receipt,
        }),
      ),
      false,
    );
    assert.deepEqual(await readStatus(), [recorded]);
    archivedResult = " superseded=denied";
  }
  console.log(
    "AUTHORITY_CUSTODY_PUBLICATION stored=" +
      sequence +
      " duplicate=denied altered=denied business=denied" +
      archivedResult,
  );
} finally {
  await prisma.$disconnect();
}
