import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  verifyLocalRpoEvidence,
  verifyLocalRpoEvidenceAdvance,
  type LocalRpoEvidenceTrust,
} from "../src/rpo-evidence.js";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const now = 1_800_000_000_000;
const identity = {
  deploymentId: "agenda-test",
  databaseName: "agenda_test",
  systemIdentifier: "7719765049148850303",
  timeline: 1,
  repositoryId: "local-vault",
  issuer: "local-issuer",
  keyId: "test-ed25519-1",
  epoch: "local-test-epoch-1",
};
const trust: LocalRpoEvidenceTrust = { identity, publicKey };
const payload = {
  policy: "agenda-rpo-local-v1",
  environment: "local-test",
  identity,
  generation: "0",
  sequence: "2",
  baseManifestSha256: "4".repeat(64),
  walChainSha256: "a".repeat(64),
  recoverableLsn: "0/4004EE0",
  recoverableAtMs: now - 3_000,
  observedAtMs: now - 1_000,
  expiresAtMs: now + 30_000,
  restoreProofId: "restore-1",
};

function signedEvidence(overrides: Partial<typeof payload> = {}) {
  const data = { ...payload, ...overrides };
  const scope = data.identity;
  const bytes = JSON.stringify([
    data.policy,
    data.environment,
    scope.deploymentId,
    scope.databaseName,
    scope.systemIdentifier,
    scope.timeline,
    scope.repositoryId,
    scope.issuer,
    scope.keyId,
    scope.epoch,
    data.generation,
    data.sequence,
    data.baseManifestSha256,
    data.walChainSha256,
    data.recoverableLsn,
    data.recoverableAtMs,
    data.observedAtMs,
    data.expiresAtMs,
    data.restoreProofId,
  ]);
  const signature = sign(null, Buffer.from(bytes), privateKey).toString(
    "base64url",
  );
  return { payload: data, signature };
}

describe("local RPO evidence verification", () => {
  it("checks the signature over the versioned identity and recovery proof", () => {
    const evidence = signedEvidence();
    const verified = verifyLocalRpoEvidence(evidence, trust, now);
    expect(verified).toEqual({
      digest: expect.stringMatching(/^[a-f0-9]{64}$/),
      generation: 0n,
      sequence: 2n,
      recoverableAtMs: payload.recoverableAtMs,
      recoverableLsn: payload.recoverableLsn,
      deadlineMs: payload.expiresAtMs,
    });
    expect(
      verifyLocalRpoEvidence(
        {
          ...evidence,
          payload: { ...evidence.payload, walChainSha256: "b".repeat(64) },
        },
        trust,
        now,
      ),
    ).toBeNull();
    expect(
      verifyLocalRpoEvidence(
        evidence,
        { ...trust, publicKey: generateKeyPairSync("ed25519").publicKey },
        now,
      ),
    ).toBeNull();
  });

  it.each([
    { epoch: "different-epoch" },
    { timeline: 2 },
    { deploymentId: "different-deployment" },
    { databaseName: "different_database" },
    { systemIdentifier: "123" },
    { repositoryId: "different-repository" },
    { issuer: "different-issuer" },
    { keyId: "different-key" },
  ])("denies a signed proof for another identity (%j)", (scope) => {
    const evidence = signedEvidence({ identity: { ...identity, ...scope } });
    expect(verifyLocalRpoEvidence(evidence, trust, now)).toBeNull();
  });

  it.each([
    { generation: "" },
    { generation: "9e9" },
    { generation: "9223372036854775808" },
    { sequence: "0" },
    { sequence: "02" },
    { recoverableLsn: "0/00004000" },
    { baseManifestSha256: "unverified" },
    { observedAtMs: now + 1 },
    { observedAtMs: payload.recoverableAtMs - 1 },
    { environment: "production" },
  ])("rejects invalid signed evidence (%j)", (patch) => {
    expect(
      verifyLocalRpoEvidence(signedEvidence(patch), trust, now),
    ).toBeNull();
  });

  it("uses the earliest deadline and denies at the exact boundary", () => {
    const deadlines = [
      signedEvidence({ expiresAtMs: now }),
      signedEvidence({
        recoverableAtMs: now - 12 * 60_000,
        observedAtMs: now - 10 * 60_000,
      }),
      signedEvidence({ recoverableAtMs: now - 45 * 60_000 }),
    ];
    for (const evidence of deadlines) {
      expect(verifyLocalRpoEvidence(evidence, trust, now - 1)).toMatchObject({
        deadlineMs: now,
      });
      expect(verifyLocalRpoEvidence(evidence, trust, now)).toBeNull();
    }
    expect(
      verifyLocalRpoEvidence(signedEvidence(), trust, Number.NaN),
    ).toBeNull();
  });

  it("rejects the private key and unsigned additions to the envelope", () => {
    const evidence = signedEvidence();
    expect(
      verifyLocalRpoEvidence(
        evidence,
        { ...trust, publicKey: privateKey },
        now,
      ),
    ).toBeNull();
    expect(
      verifyLocalRpoEvidence({ ...evidence, authorized: true }, trust, now),
    ).toBeNull();
  });
});

describe("continuity of local RPO evidence", () => {
  const database = {
    epoch: identity.epoch,
    sequence: 1n,
    recoverableAtMs: payload.recoverableAtMs - 1,
  };
  const external = {
    ...database,
    generation: 0n,
    sequence: 2n,
    recoverableAtMs: payload.recoverableAtMs,
    recoverableLsn: "0/FFFFFFFF",
  };
  const continuity = { generation: 0n, database, external };
  const successor = { sequence: "3", recoverableLsn: "1/0" };

  it("accepts a successor even after the database cursor regresses in a restore", () => {
    expect(
      verifyLocalRpoEvidenceAdvance(
        signedEvidence(successor),
        trust,
        now,
        continuity,
      ),
    ).toMatchObject({ sequence: 3n, recoverableLsn: "1/0" });
  });

  it.each([
    { sequence: "1" },
    { sequence: "2", expiresAtMs: now + 60_000 },
    { ...successor, generation: "1" },
    { ...successor, recoverableLsn: "0/FFFFFFFE" },
    { ...successor, recoverableAtMs: payload.recoverableAtMs - 1 },
    { ...successor, expiresAtMs: now },
  ])(
    "rejects a signed candidate that does not advance safely (%j)",
    (change) => {
      expect(
        verifyLocalRpoEvidenceAdvance(
          signedEvidence(change),
          trust,
          now,
          continuity,
        ),
      ).toBeNull();
    },
  );

  it("fails closed without a matching, consistent external checkpoint", () => {
    const evidence = signedEvidence(successor);
    for (const state of [
      { ...continuity, external: null },
      { ...continuity, external: { ...external, epoch: "different" } },
      { ...continuity, external: { ...external, generation: 1n } },
      { ...continuity, external: { ...external, recoverableLsn: "invalid" } },
      { ...continuity, external: { ...external, recoverableAtMs: now + 1 } },
      { ...continuity, database: { ...database, sequence: 3n } },
      { ...continuity, database: { ...database, sequence: external.sequence } },
    ]) {
      expect(
        verifyLocalRpoEvidenceAdvance(evidence, trust, now, state),
      ).toBeNull();
    }
  });
});
