import { createHash, verify, type KeyObject } from "node:crypto";
import { z } from "zod";

const localEvidencePolicy = "agenda-rpo-local-v1";
const maxObservationAgeMs = 10 * 60_000;
const maxRecoverableAgeMs = 45 * 60_000;

const identifier = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9._-]+$/);
const nonnegativeCounter = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,18})$/)
  .refine((value) => value.length < 19 || value <= "9223372036854775807");
const positiveCounter = nonnegativeCounter.refine((value) => value !== "0");
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const epochMillis = z.number().int().min(0).max(8_640_000_000_000_000);
const walPosition = z
  .string()
  .regex(/^(?:0|[1-9A-F][0-9A-F]{0,7})\/(?:0|[1-9A-F][0-9A-F]{0,7})$/);
const signature = z.string().regex(/^[A-Za-z0-9_-]{86}$/);

const evidenceIdentity = z.strictObject({
  deploymentId: identifier,
  databaseName: identifier,
  systemIdentifier: z.string().regex(/^[1-9][0-9]{0,19}$/),
  timeline: z.number().int().min(1).max(0xffff_ffff),
  repositoryId: identifier,
  issuer: identifier,
  keyId: identifier,
  epoch: identifier,
});

const evidencePayload = z.strictObject({
  policy: z.literal(localEvidencePolicy),
  environment: z.literal("local-test"),
  identity: evidenceIdentity,
  generation: nonnegativeCounter,
  sequence: positiveCounter,
  baseManifestSha256: digest,
  walChainSha256: digest,
  recoverableLsn: walPosition,
  recoverableAtMs: epochMillis,
  observedAtMs: epochMillis,
  expiresAtMs: epochMillis,
  restoreProofId: identifier,
});

const evidenceEnvelope = z.strictObject({
  payload: evidencePayload,
  signature,
});

const custodyReceipt = z.strictObject({
  payload: z.strictObject({
    policy: z.literal("agenda-rpo-local-custody-v2"),
    previous: z.strictObject({
      epoch: identifier,
      generation: nonnegativeCounter,
      sequence: positiveCounter,
      recoverableAtMs: epochMillis,
      recoverableLsn: walPosition,
      digest: digest.nullable(),
    }),
    attestationDigest: digest,
  }),
  signature,
});

type EvidenceIdentity = z.infer<typeof evidenceIdentity>;
type EvidencePayload = z.infer<typeof evidencePayload>;

export type LocalRpoEvidenceTrust = Readonly<{
  identity: Readonly<EvidenceIdentity>;
  publicKey: KeyObject;
}>;

export type VerifiedLocalRpoEvidence = Readonly<{
  digest: string;
  generation: bigint;
  sequence: bigint;
  recoverableAtMs: number;
  recoverableLsn: string;
  deadlineMs: number;
}>;

type EvidenceCursor = Readonly<{
  epoch: string;
  sequence: bigint;
  recoverableAtMs: number;
}>;

type LocalRpoEvidenceCheckpoint = EvidenceCursor &
  Readonly<{
    generation: bigint;
    recoverableLsn: string;
  }>;

type EvidenceContinuity = Readonly<{
  generation: bigint;
  database: EvidenceCursor | null;
  external: LocalRpoEvidenceCheckpoint | null;
}>;

// The versioned array fixes field order for the isolated issuer and verifier.
function serializeEvidence(payload: EvidencePayload): string {
  const identity = payload.identity;
  return JSON.stringify([
    payload.policy,
    payload.environment,
    identity.deploymentId,
    identity.databaseName,
    identity.systemIdentifier,
    identity.timeline,
    identity.repositoryId,
    identity.issuer,
    identity.keyId,
    identity.epoch,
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
}

function isEd25519PublicKey(key: KeyObject): boolean {
  return key.type === "public" && key.asymmetricKeyType === "ed25519";
}

function verifiesSignature(
  message: string,
  signature: string,
  key: KeyObject,
): boolean {
  const bytes = Buffer.from(signature, "base64url");
  return (
    bytes.length === 64 &&
    bytes.toString("base64url") === signature &&
    verify(null, Buffer.from(message), key, bytes)
  );
}

/** Authenticate a publication receipt read from the isolated evidence repository. */
export function verifyLocalRpoCustodyReceipt(
  input: unknown,
  custodyKey: KeyObject,
  issuerKey: KeyObject,
): {
  previous: LocalRpoEvidenceCheckpoint & { digest: string | null };
  attestationDigest: string;
} | null {
  if (
    !isEd25519PublicKey(custodyKey) ||
    !isEd25519PublicKey(issuerKey) ||
    custodyKey.equals(issuerKey)
  ) {
    return null;
  }
  const result = custodyReceipt.safeParse(input);
  if (!result.success) return null;
  const { payload, signature } = result.data;
  const { previous, attestationDigest } = payload;
  const message = JSON.stringify([
    payload.policy,
    previous.epoch,
    previous.generation,
    previous.sequence,
    previous.recoverableAtMs,
    previous.recoverableLsn,
    previous.digest,
    attestationDigest,
  ]);
  if (!verifiesSignature(message, signature, custodyKey)) return null;
  return {
    previous: {
      ...previous,
      generation: BigInt(previous.generation),
      sequence: BigInt(previous.sequence),
    },
    attestationDigest,
  };
}

/** Verify evidence for the isolated test environment. The caller supplies trusted server time. */
export function verifyLocalRpoEvidence(
  input: unknown,
  trust: LocalRpoEvidenceTrust,
  serverTimeMs: number,
): VerifiedLocalRpoEvidence | null {
  if (
    !epochMillis.safeParse(serverTimeMs).success ||
    !isEd25519PublicKey(trust.publicKey)
  ) {
    return null;
  }

  const result = evidenceEnvelope.safeParse(input);
  if (!result.success) return null;

  const { payload, signature } = result.data;
  const identityMatches = Object.keys(evidenceIdentity.shape).every((key) => {
    const field = key as keyof EvidenceIdentity;
    return payload.identity[field] === trust.identity[field];
  });
  if (
    !identityMatches ||
    payload.recoverableAtMs > payload.observedAtMs ||
    payload.observedAtMs > serverTimeMs
  ) {
    return null;
  }

  const deadlineMs = Math.min(
    payload.expiresAtMs,
    payload.observedAtMs + maxObservationAgeMs,
    payload.recoverableAtMs + maxRecoverableAgeMs,
  );
  if (serverTimeMs >= deadlineMs) return null;

  const message = serializeEvidence(payload);
  if (!verifiesSignature(message, signature, trust.publicKey)) return null;

  return Object.freeze({
    digest: createHash("sha256").update(message).digest("hex"),
    generation: BigInt(payload.generation),
    sequence: BigInt(payload.sequence),
    recoverableAtMs: payload.recoverableAtMs,
    recoverableLsn: payload.recoverableLsn,
    deadlineMs,
  });
}

function walOffset(position: string): bigint {
  const [high, low] = position.split("/");
  return (BigInt("0x" + high) << 32n) + BigInt("0x" + low);
}

/** Verify a successor against an authenticated checkpoint held outside the database. */
export function verifyLocalRpoEvidenceAdvance(
  input: unknown,
  trust: LocalRpoEvidenceTrust,
  serverTimeMs: number,
  continuity: EvidenceContinuity,
): VerifiedLocalRpoEvidence | null {
  const { generation, database, external } = continuity;
  if (
    !external ||
    external.epoch !== trust.identity.epoch ||
    external.generation !== generation ||
    external.sequence < 1n ||
    !epochMillis.safeParse(external.recoverableAtMs).success ||
    external.recoverableAtMs > serverTimeMs ||
    !walPosition.safeParse(external.recoverableLsn).success
  ) {
    return null;
  }
  if (
    database &&
    (database.epoch !== external.epoch ||
      database.sequence < 1n ||
      database.sequence > external.sequence ||
      !epochMillis.safeParse(database.recoverableAtMs).success ||
      database.recoverableAtMs > external.recoverableAtMs ||
      (database.sequence === external.sequence &&
        database.recoverableAtMs !== external.recoverableAtMs))
  ) {
    return null;
  }
  const evidence = verifyLocalRpoEvidence(input, trust, serverTimeMs);
  if (
    !evidence ||
    evidence.generation !== generation ||
    evidence.sequence <= external.sequence ||
    evidence.recoverableAtMs < external.recoverableAtMs ||
    walOffset(evidence.recoverableLsn) < walOffset(external.recoverableLsn)
  ) {
    return null;
  }
  return evidence;
}

const preparedWriteContext = z.strictObject({
  runId: z.string().regex(/^[a-f0-9]{32}$/),
  systemIdentifier: evidenceIdentity.shape.systemIdentifier,
  timeline: z
    .string()
    .regex(/^[0-9A-F]{8}$/)
    .refine((value) => value !== "00000000"),
  preparedLsn: walPosition,
  archiveDigest: digest,
  gid: identifier,
  xid: nonnegativeCounter.refine((value) => value !== "0"),
  generation: nonnegativeCounter,
  deadlineMs: epochMillis,
});

const signedFile = z.strictObject({ message: z.string().max(1024), signature });
const preparedWriteReceipt = z.strictObject({
  decision: signedFile,
  custody: signedFile,
  recoverableAtMs: epochMillis,
  publishedAtMs: epochMillis,
});

type PreparedWriteContext = z.infer<typeof preparedWriteContext>;
type PreparedWriteTrust = {
  expected: PreparedWriteContext;
  decisionKey: KeyObject;
  custodyKey: KeyObject;
  serverTimeMs: number;
};

function serializedPreparedCommit(context: PreparedWriteContext): string {
  return [
    "agenda-rpo-local-prepared-v2",
    "pending",
    context.runId,
    context.systemIdentifier,
    context.timeline,
    context.preparedLsn,
    context.archiveDigest,
    "commit",
    context.gid,
    context.xid,
    context.generation,
    context.deadlineMs,
    "",
  ].join("\n");
}

/** Check two independently pinned signatures against the locally prepared write. */
export function verifyLocalRpoWriteConfirmation(
  input: unknown,
  trust: PreparedWriteTrust,
): boolean {
  const { decisionKey, custodyKey, serverTimeMs } = trust;
  const expected = preparedWriteContext.safeParse(trust.expected);
  const receipt = preparedWriteReceipt.safeParse(input);
  if (
    !expected.success ||
    !receipt.success ||
    !epochMillis.safeParse(serverTimeMs).success ||
    !isEd25519PublicKey(decisionKey) ||
    !isEd25519PublicKey(custodyKey) ||
    decisionKey.equals(custodyKey)
  ) {
    return false;
  }

  const { decision, custody, recoverableAtMs, publishedAtMs } = receipt.data;
  const confirmationDeadline = Math.min(
    expected.data.deadlineMs,
    recoverableAtMs + maxRecoverableAgeMs,
    publishedAtMs + maxObservationAgeMs,
  );
  if (
    recoverableAtMs > publishedAtMs ||
    publishedAtMs > serverTimeMs ||
    serverTimeMs >= confirmationDeadline ||
    decision.message !== serializedPreparedCommit(expected.data) ||
    !verifiesSignature(decision.message, decision.signature, decisionKey)
  ) {
    return false;
  }

  const decisionDigest = createHash("sha256")
    .update(decision.message)
    .update(decision.signature)
    .digest("hex");
  const expectedCustody = [
    "agenda-rpo-local-write-custody-v1",
    decisionDigest,
    recoverableAtMs,
    publishedAtMs,
    "",
  ].join("\n");
  return (
    custody.message === expectedCustody &&
    verifiesSignature(custody.message, custody.signature, custodyKey)
  );
}
