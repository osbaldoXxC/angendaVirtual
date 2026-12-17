import { createHash, generateKeyPairSync, sign } from "node:crypto";

import { describe, expect, it } from "vitest";

import { verifyLocalRpoWriteConfirmation } from "../src/rpo-evidence.js";

const now = 1_800_000_000_000;
const decisionKeys = generateKeyPairSync("ed25519");
const custodyKeys = generateKeyPairSync("ed25519");
const expected = {
  runId: "a".repeat(32),
  systemIdentifier: "12345",
  timeline: "00000001",
  preparedLsn: "0/4000028",
  archiveDigest: "b".repeat(64),
  gid: "test-prepared",
  xid: "1080",
  generation: "3",
  deadlineMs: now + 1_000,
};
const trust = {
  expected,
  decisionKey: decisionKeys.publicKey,
  custodyKey: custodyKeys.publicKey,
  serverTimeMs: now,
};

function receipt(recoverableAtMs = now - 2, publishedAtMs = now - 1) {
  const message = [
    "agenda-rpo-local-prepared-v2",
    "pending",
    expected.runId,
    expected.systemIdentifier,
    expected.timeline,
    expected.preparedLsn,
    expected.archiveDigest,
    "commit",
    expected.gid,
    expected.xid,
    expected.generation,
    expected.deadlineMs,
    "",
  ].join("\n");
  const signature = sign(
    null,
    Buffer.from(message),
    decisionKeys.privateKey,
  ).toString("base64url");
  const signedDigest = createHash("sha256")
    .update(message)
    .update(signature)
    .digest("hex");
  const custody = [
    "agenda-rpo-local-write-custody-v1",
    signedDigest,
    recoverableAtMs,
    publishedAtMs,
    "",
  ].join("\n");
  return {
    decision: { message, signature },
    custody: {
      message: custody,
      signature: sign(
        null,
        Buffer.from(custody),
        custodyKeys.privateKey,
      ).toString("base64url"),
    },
    recoverableAtMs,
    publishedAtMs,
  };
}

describe("prepared write confirmation", () => {
  it("requires authenticated, distinct custody and decision signers", () => {
    const evidence = receipt();
    expect(verifyLocalRpoWriteConfirmation(evidence, trust)).toBe(true);
    expect(
      verifyLocalRpoWriteConfirmation({ decision: evidence.decision }, trust),
    ).toBe(false);
    expect(
      verifyLocalRpoWriteConfirmation(evidence, {
        ...trust,
        custodyKey: decisionKeys.publicKey,
      }),
    ).toBe(false);
  });

  it("binds the original prepared transaction and archive", () => {
    for (const scope of [
      { xid: "1081" },
      { archiveDigest: "c".repeat(64) },
      { generation: "4" },
      { timeline: "00000002" },
    ]) {
      expect(
        verifyLocalRpoWriteConfirmation(receipt(), {
          ...trust,
          expected: { ...expected, ...scope },
        }),
      ).toBe(false);
    }
  });

  it("rejects a correctly signed receipt for a mismatched time or stale WAL", () => {
    expect(
      verifyLocalRpoWriteConfirmation(receipt(now - 10, now + 1), trust),
    ).toBe(false);
    expect(
      verifyLocalRpoWriteConfirmation(receipt(now - 60 * 60_000), trust),
    ).toBe(false);
    expect(
      verifyLocalRpoWriteConfirmation(receipt(now - 45 * 60_000), trust),
    ).toBe(false);
    expect(
      verifyLocalRpoWriteConfirmation(receipt(now - 45 * 60_000 + 1), trust),
    ).toBe(true);
    expect(
      verifyLocalRpoWriteConfirmation(receipt(), {
        ...trust,
        serverTimeMs: expected.deadlineMs,
      }),
    ).toBe(false);
  });

  it("rejects an altered decision or custody receipt", () => {
    const evidence = receipt();
    expect(
      verifyLocalRpoWriteConfirmation(
        {
          ...evidence,
          decision: {
            ...evidence.decision,
            message: evidence.decision.message.replace("commit", "rollback"),
          },
        },
        trust,
      ),
    ).toBe(false);
    expect(
      verifyLocalRpoWriteConfirmation(
        { ...evidence, publishedAtMs: now },
        trust,
      ),
    ).toBe(false);
  });
});
