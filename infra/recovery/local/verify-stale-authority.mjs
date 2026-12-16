import { strict as assert } from "node:assert";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { verifyLocalRpoEvidence } from "../../../apps/backend/src/rpo-evidence.ts";

const platform = process.argv[2];
assert(
  platform === "linux/amd64" || platform === "linux/arm64",
  "Expected linux/amd64 or linux/arm64",
);
const probe = fileURLToPath(
  new URL("./replay-stale-authority.sh", import.meta.url),
);
const migration = fileURLToPath(
  new URL(
    "../../../apps/backend/prisma/migrations/20261211000400_rpo_write_authority/migration.sql",
    import.meta.url,
  ),
);
const image =
  "postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a";
const result = spawnSync(
  "docker",
  [
    "run",
    "--rm",
    "--label",
    "agenda.ticket=T-032",
    "--platform",
    platform,
    "--pull",
    "never",
    "--network",
    "none",
    "--user",
    "postgres",
    "--tmpfs",
    "/work:rw,size=950m,mode=1777",
    "--mount",
    "type=bind,source=" + probe + ",target=/replay.sh,readonly",
    "--mount",
    "type=bind,source=" + migration + ",target=/authority.sql,readonly",
    "--entrypoint",
    "bash",
    image,
    "-ec",
    'set -o pipefail; tr -d "\\r" </replay.sh | bash',
  ],
  { encoding: "utf8" },
);
if (result.error) throw result.error;
assert.equal(result.status, 0, result.stderr || result.stdout);
const markers = result.stdout
  .split(/\r?\n/)
  .filter((line) => line.startsWith("AUTHORITY_PITR "));
assert.equal(markers.length, 1, result.stdout);
const [
  ,
  architecture,
  systemIdentifier,
  previousTimeline,
  recoveredTimeline,
  previousGeneration,
  recoveredGeneration,
  revokedGeneration,
  recoverableLsn,
  recoveredAt,
  revokedAt,
  replayedAt,
  hashes,
] = markers[0].split(" ");
assert.equal(architecture, platform === "linux/amd64" ? "x86_64" : "aarch64");
assert.equal(previousGeneration, recoveredGeneration);
assert.equal(BigInt(revokedGeneration), BigInt(recoveredGeneration) + 1n);
assert.notEqual(previousTimeline, recoveredTimeline);
assert(Number(recoveredAt) <= Number(revokedAt));
assert(Number(revokedAt) <= Number(replayedAt));
const [baseManifestSha256, walChainSha256] = hashes.split("/");
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const oldIdentity = {
  deploymentId: "authority-recovery-test",
  databaseName: "agenda_test",
  systemIdentifier,
  timeline: Number.parseInt(previousTimeline, 16),
  repositoryId: "local-vault",
  issuer: "ephemeral-issuer",
  keyId: "ephemeral-key",
  epoch: randomUUID(),
};
const serverTimeMs = Number(replayedAt);
const payload = {
  policy: "agenda-rpo-local-v1",
  environment: "local-test",
  identity: oldIdentity,
  generation: previousGeneration,
  sequence: "1",
  baseManifestSha256,
  walChainSha256,
  recoverableLsn,
  recoverableAtMs: Number(recoveredAt),
  observedAtMs: Number(recoveredAt),
  expiresAtMs: Number(recoveredAt) + 120_000,
  restoreProofId: "fixture-restore-point",
};
const fields = [
  payload.policy,
  payload.environment,
  oldIdentity.deploymentId,
  oldIdentity.databaseName,
  oldIdentity.systemIdentifier,
  oldIdentity.timeline,
  oldIdentity.repositoryId,
  oldIdentity.issuer,
  oldIdentity.keyId,
  oldIdentity.epoch,
  payload.generation,
  payload.sequence,
  payload.baseManifestSha256,
  payload.walChainSha256,
  payload.recoverableLsn,
  payload.recoverableAtMs,
  payload.observedAtMs,
  payload.expiresAtMs,
  payload.restoreProofId,
];
const signature = sign(
  null,
  Buffer.from(JSON.stringify(fields)),
  privateKey,
).toString("base64url");
const evidence = { payload, signature };
const oldScope = verifyLocalRpoEvidence(
  evidence,
  { identity: oldIdentity, publicKey },
  serverTimeMs,
);
assert.equal(oldScope?.generation, BigInt(recoveredGeneration));
const newEpoch = randomUUID();
const newTimeline = Number.parseInt(recoveredTimeline, 16);
for (const scope of [
  { timeline: newTimeline },
  { epoch: newEpoch },
  { timeline: newTimeline, epoch: newEpoch },
]) {
  assert.equal(
    verifyLocalRpoEvidence(
      evidence,
      { identity: { ...oldIdentity, ...scope }, publicKey },
      serverTimeMs,
    ),
    null,
  );
}
console.log(
  "AUTHORITY_PITR_STALE_PROOF_REJECTED",
  platform,
  "lsn=" + recoverableLsn,
  "timeline=" + previousTimeline + "->" + recoveredTimeline,
  "restored_generation=" + recoveredGeneration,
  "outside_generation=" + revokedGeneration,
);
