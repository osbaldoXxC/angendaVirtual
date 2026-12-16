import { strict as assert } from "node:assert";
import { generateKeyPairSync, randomUUID, sign, verify } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { verifyLocalRpoEvidence } from "../../../apps/backend/src/rpo-evidence.ts";

const platform = process.argv[2];
assert(
  platform === "linux/amd64" || platform === "linux/arm64",
  "Expected linux/amd64 or linux/arm64",
);
const architecture = platform === "linux/amd64" ? "x86_64" : "aarch64";
const probe = fileURLToPath(
  new URL("./replay-stale-authority.sh", import.meta.url),
);
const image =
  "postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a";

const runId = randomUUID();
const prefix = "agenda-t032-" + runId;
const volumeLabel = "agenda.rpo.probe=" + runId;
const fixture = {
  RPO_FIXTURE_OWNER: randomUUID(),
  RPO_FIXTURE_TARGET: randomUUID(),
  RPO_FIXTURE_CONTROL: randomUUID(),
  RPO_FIXTURE_LINK: randomUUID(),
  RPO_FIXTURE_ASSISTANT: randomUUID(),
  RPO_FIXTURE_CONTROL_LINK: randomUUID(),
  RPO_FIXTURE_CONTROL_ASSISTANT: randomUUID(),
};
const volumeNames = [];
let sourceId;
const common = [
  "--label",
  "agenda.ticket=T-032",
  "--label",
  volumeLabel,
  "--platform",
  platform,
  "--pull",
  "never",
  "--network",
  "none",
];
const fixtureEnv = Object.entries(fixture).flatMap(([key, value]) => [
  "--env",
  key + "=" + value,
]);
const shell = 'set -o pipefail; tr -d "\\r" </replay.sh | bash -s -- "$1"';

function docker(args, input) {
  const result = spawnSync("docker", args, { encoding: "utf8", input });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function createVolume(suffix) {
  const name = prefix + "-" + suffix;
  assert.equal(
    docker(["volume", "create", "--label", volumeLabel, name]),
    name,
  );
  volumeNames.push(name);
  return name;
}

function bindMigration(folder, target) {
  const path = fileURLToPath(
    new URL(
      "../../../apps/backend/prisma/migrations/" + folder + "/migration.sql",
      import.meta.url,
    ),
  );
  return [
    "--mount",
    "type=bind,source=" + path + ",target=" + target + ",readonly",
  ];
}

function marker(output, name) {
  const lines = output
    .split(/\r?\n/)
    .filter((line) => line.startsWith(name + " "));
  assert.equal(lines.length, 1, "Expected one " + name + " result");
  return lines[0].split(" ").slice(1);
}

function removeSource() {
  const label = docker([
    "container",
    "inspect",
    "--format",
    '{{index .Config.Labels "agenda.rpo.probe"}}',
    sourceId,
  ]);
  assert.equal(label, runId);
  docker(["container", "rm", sourceId]);
  sourceId = undefined;
}

function removeVolumes() {
  for (const name of volumeNames) {
    const label = docker([
      "volume",
      "inspect",
      "--format",
      '{{index .Labels "agenda.rpo.probe"}}',
      name,
    ]);
    assert.equal(label, runId);
    docker(["volume", "rm", name]);
  }
}

function verifyJournal(raw, expected, publicKey) {
  const envelope = JSON.parse(raw);
  assert(
    verify(
      null,
      Buffer.from(JSON.stringify(envelope.record)),
      publicKey,
      Buffer.from(envelope.signature, "base64url"),
    ),
    "Invalid revocation journal signature",
  );
  assert.deepEqual(
    envelope.record,
    expected,
    "Revocation journal scope mismatch",
  );
  return envelope.record;
}

function verifyOldEvidence(source, restored, privateKey, publicKey) {
  const oldIdentity = {
    deploymentId: "authority-recovery-test",
    databaseName: "agenda_test",
    systemIdentifier: source.systemIdentifier,
    timeline: Number.parseInt(source.timeline, 16),
    repositoryId: "local-vault",
    issuer: "ephemeral-issuer",
    keyId: "ephemeral-key",
    epoch: randomUUID(),
  };
  const payload = {
    policy: "agenda-rpo-local-v1",
    environment: "local-test",
    identity: oldIdentity,
    generation: source.previousGeneration,
    sequence: "1",
    baseManifestSha256: source.manifestHash,
    walChainSha256: source.walHash,
    recoverableLsn: source.restoreLsn,
    recoverableAtMs: Number(source.recoverableAt),
    observedAtMs: Number(source.recoverableAt),
    expiresAtMs: Number(source.recoverableAt) + 8 * 60_000,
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
  const serverTimeMs = Number(restored.at);
  const oldScope = verifyLocalRpoEvidence(
    evidence,
    { identity: oldIdentity, publicKey },
    serverTimeMs,
  );
  assert.equal(oldScope?.generation, BigInt(restored.generation));
  const newEpoch = randomUUID();
  const newTimeline = Number.parseInt(restored.timeline, 16);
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
}

try {
  const evidence = createVolume("backup");
  const journal = createVolume("journal");
  const archiveMount = "type=volume,source=" + evidence + ",target=/evidence";
  const journalMount = "type=volume,source=" + journal + ",target=/journal";
  const postgresProbe = [
    "--tmpfs",
    "/work:rw,size=950m,mode=1777",
    "--mount",
    "type=bind,source=" + probe + ",target=/replay.sh,readonly",
    ...fixtureEnv,
    "--entrypoint",
    "bash",
  ];

  sourceId = docker([
    "create",
    ...common,
    ...postgresProbe,
    "--mount",
    archiveMount,
    ...bindMigration("20261122065711_initial_users_calendars", "/users.sql"),
    ...bindMigration("20261204000300_auth_sessions", "/sessions.sql"),
    ...bindMigration("20261204000100_owner_assistant_links", "/links.sql"),
    ...bindMigration("20261211000400_rpo_write_authority", "/authority.sql"),
    image,
    "-ec",
    'chown postgres:postgres /evidence; chmod 700 /evidence; install -d -o postgres -g postgres -m 700 /evidence/wal; exec gosu postgres bash -ec "$1" _ source',
    "_",
    shell,
  ]);
  assert.match(sourceId, /^[0-9a-f]{64}$/);
  const sourceMarker = marker(
    docker(["start", "--attach", sourceId]),
    "AUTHORITY_SOURCE",
  );
  assert.equal(sourceMarker.length, 11);
  const [
    sourceArchitecture,
    systemIdentifier,
    timeline,
    previousGeneration,
    restoreLsn,
    restoreSegment,
    recoverableAt,
    revokedGeneration,
    revokedAt,
    linkRevision,
    hashes,
  ] = sourceMarker;
  assert.equal(sourceArchitecture, architecture);
  assert.match(systemIdentifier, /^[0-9]{1,20}$/);
  assert.match(timeline, /^[0-9A-F]{8}$/);
  assert.match(restoreSegment, /^[0-9A-F]{24}$/);
  assert.match(hashes, /^[0-9a-f]{64}\/[0-9a-f]{64}$/);
  assert.equal(BigInt(revokedGeneration), BigInt(previousGeneration) + 1n);
  assert(Number(recoverableAt) <= Number(revokedAt));
  assert.equal(linkRevision, "2");
  const [manifestHash, walHash] = hashes.split("/");
  const source = {
    systemIdentifier,
    timeline,
    previousGeneration,
    restoreLsn,
    recoverableAt,
    manifestHash,
    walHash,
  };

  const { privateKey: journalKey, publicKey: journalPublicKey } =
    generateKeyPairSync("ed25519");
  const record = {
    version: 2,
    runId,
    systemIdentifier,
    timeline,
    ownerId: fixture.RPO_FIXTURE_OWNER,
    sessionId: fixture.RPO_FIXTURE_TARGET,
    linkId: fixture.RPO_FIXTURE_LINK,
    assistantId: fixture.RPO_FIXTURE_ASSISTANT,
    linkRevision,
    generation: revokedGeneration,
    revokedAt,
  };
  const signature = sign(
    null,
    Buffer.from(JSON.stringify(record)),
    journalKey,
  ).toString("base64url");
  docker(
    [
      "run",
      "--rm",
      "-i",
      ...common,
      "--mount",
      journalMount,
      "--entrypoint",
      "bash",
      image,
      "-ec",
      "umask 077; set -o noclobber; cat >/journal/revocation.json; sync -f /journal/revocation.json",
    ],
    JSON.stringify({ record, signature }),
  );
  removeSource();
  const stored = docker([
    "run",
    "--rm",
    ...common,
    "--mount",
    journalMount + ",readonly",
    "--entrypoint",
    "cat",
    image,
    "/journal/revocation.json",
  ]);
  const revoked = verifyJournal(stored, record, journalPublicKey);
  const tampered = JSON.parse(stored);
  tampered.record.linkId = fixture.RPO_FIXTURE_CONTROL_LINK;
  assert.throws(
    () => verifyJournal(JSON.stringify(tampered), record, journalPublicKey),
    /Invalid revocation journal signature/,
  );
  assert.throws(
    () =>
      verifyJournal(
        stored,
        { ...record, runId: randomUUID() },
        journalPublicKey,
      ),
    /Revocation journal scope mismatch/,
  );

  const output = docker([
    "run",
    "--rm",
    ...common,
    "--user",
    "postgres",
    ...postgresProbe,
    "--mount",
    archiveMount + ",readonly",
    "--env",
    "RPO_FIXTURE_SYSTEM_ID=" + revoked.systemIdentifier,
    "--env",
    "RPO_FIXTURE_SOURCE_TIMELINE=" + revoked.timeline,
    "--env",
    "RPO_FIXTURE_REVOKED_GENERATION=" + revoked.generation,
    "--env",
    "RPO_FIXTURE_REVOKED_AT=" + revoked.revokedAt,
    "--env",
    "RPO_FIXTURE_REVOKED_LINK_REVISION=" + revoked.linkRevision,
    "--env",
    "RPO_FIXTURE_RESTORE_SEGMENT=" + restoreSegment,
    "--env",
    "RPO_FIXTURE_MANIFEST_HASH=" + manifestHash,
    "--env",
    "RPO_FIXTURE_WAL_HASH=" + walHash,
    image,
    "-ec",
    shell,
    "_",
    "recover",
  ]);
  const fields = marker(output, "AUTHORITY_PITR");
  assert.equal(fields.length, 5);
  const [
    restoredArchitecture,
    restoredId,
    restoredTimeline,
    restoredGeneration,
    replayedAt,
  ] = fields;
  assert.equal(restoredArchitecture, architecture);
  assert.equal(restoredId, revoked.systemIdentifier);
  assert.notEqual(restoredTimeline, revoked.timeline);
  assert.equal(restoredGeneration, previousGeneration);
  assert(Number(revoked.revokedAt) <= Number(replayedAt));

  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  verifyOldEvidence(
    source,
    {
      timeline: restoredTimeline,
      generation: restoredGeneration,
      at: replayedAt,
    },
    privateKey,
    publicKey,
  );
  console.log(
    "AUTHORITY_PITR_STALE_PROOF_REJECTED",
    platform,
    "lsn=" + restoreLsn,
    "timeline=" + timeline + "->" + restoredTimeline,
    "restored_generation=" + restoredGeneration,
    "outside_generation=" + revoked.generation,
  );
  console.log("AUTHORITY_JOURNAL_SURVIVED_SOURCE_REMOVAL", platform);
  assert.deepEqual(marker(output, "AUTHORITY_SESSION_RECONCILED"), [
    "target=revoked",
    "unchanged=active",
    "replay=0",
  ]);
  console.log(
    "AUTHORITY_SESSION_RECONCILED",
    platform,
    "target=revoked unchanged=active replay=0",
  );
  const linkResult = [
    "target=revoked:2",
    "unchanged=active:1",
    "mismatch=denied",
    "replay=0",
  ];
  assert.deepEqual(marker(output, "AUTHORITY_LINK_RECONCILED"), linkResult);
  console.log("AUTHORITY_LINK_RECONCILED", platform, ...linkResult);
} finally {
  if (sourceId) removeSource();
  removeVolumes();
}
