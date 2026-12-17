import { strict as assert } from "node:assert";
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
  verify,
} from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  verifyLocalRpoEvidence,
  verifyLocalRpoEvidenceAdvance,
} from "../../../apps/backend/src/rpo-evidence.ts";

const platform = process.argv[2];
const appImage = process.argv[3];
if (appImage) {
  assert.match(
    appImage,
    /^sha256:[0-9a-f]{64}$/,
    "Pass the immutable local verifier image ID",
  );
}
assert(
  platform === "linux/amd64" || platform === "linux/arm64",
  "Expected linux/amd64 or linux/arm64",
);
const appPlatform = appImage
  ? docker([
      "image",
      "inspect",
      "--format",
      "{{.Os}}/{{.Architecture}}",
      appImage,
    ])
  : null;
if (appPlatform) assert.match(appPlatform, /^linux\/(?:amd64|arm64)$/);
const architecture = platform === "linux/amd64" ? "x86_64" : "aarch64";
const probe = fileURLToPath(
  new URL("./replay-stale-authority.sh", import.meta.url),
);
const image =
  "postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a";

const appProbe = fileURLToPath(
  new URL("./verify-restored-routes.mts", import.meta.url),
);
const custodyProbe = fileURLToPath(
  new URL("./verify-custody-publication.mts", import.meta.url),
);
const custodyPublisher = fileURLToPath(
  new URL("./publish-custody-evidence.sh", import.meta.url),
);
const backendSrc = fileURLToPath(
  new URL("../../../apps/backend/src", import.meta.url),
);
const migrations = fileURLToPath(
  new URL("../../../apps/backend/prisma/migrations", import.meta.url),
);
const tokens = {
  target: randomBytes(32),
  control: randomBytes(32),
  assistant: randomBytes(32),
  controlAssistant: randomBytes(32),
};
const tokenDigest = (token) => createHash("sha256").update(token).digest("hex");
const routePassword = randomBytes(24).toString("hex");
const custodyPassword = randomBytes(24).toString("hex");
const sourcePassword = randomBytes(24).toString("hex");
const reminderSql = fileURLToPath(
  new URL("./reconcile-restored-reminders.sql", import.meta.url),
);
const pushDeviceSql = fileURLToPath(
  new URL("./reconcile-restored-push-device.sql", import.meta.url),
);
const appointmentSql = fileURLToPath(
  new URL("./reconcile-restored-appointment.sql", import.meta.url),
);
const appointmentMount =
  "type=bind,source=" +
  appointmentSql +
  ",target=/reconcile-appointment.sql,readonly";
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
  RPO_FIXTURE_CALENDAR: randomUUID(),
  RPO_FIXTURE_APPOINTMENT: randomUUID(),
  RPO_FIXTURE_DELETED_APPOINTMENT: randomUUID(),
  RPO_FIXTURE_DELETED_ASSIGNMENT: randomUUID(),
  RPO_FIXTURE_DELETED_REMINDER: randomUUID(),
  RPO_FIXTURE_DELETION_AUDIT: randomUUID(),
  RPO_FIXTURE_DELETION_ASSIGNMENT_AUDIT: randomUUID(),
  RPO_FIXTURE_DELETION_REQUEST: randomUUID(),
  RPO_FIXTURE_ASSISTANT_SESSION: randomUUID(),
  RPO_FIXTURE_CONTROL_ASSISTANT_SESSION: randomUUID(),
  RPO_FIXTURE_EXPIRED_REMINDER: randomUUID(),
  RPO_FIXTURE_UNCERTAIN_REMINDER: randomUUID(),
  RPO_FIXTURE_FUTURE_REMINDER: randomUUID(),
  RPO_FIXTURE_PUSH_DEVICE: randomUUID(),
  RPO_FIXTURE_PUSH_REMOVED: randomUUID(),
  RPO_FIXTURE_PUSH_EXPLICIT: randomUUID(),
  RPO_FIXTURE_PUSH_CONTROL: randomUUID(),
  RPO_FIXTURE_PUSH_AUDIT: randomUUID(),
  RPO_FIXTURE_RECOVERY_MARKER: randomUUID(),
  RPO_FIXTURE_NEWER_MARKER: randomUUID(),
  RPO_FIXTURE_RENEWAL_MARKER: randomUUID(),
  RPO_FIXTURE_EVIDENCE_EPOCH: randomUUID(),
  RPO_FIXTURE_TARGET_DIGEST: tokenDigest(tokens.target),
  RPO_FIXTURE_CONTROL_DIGEST: tokenDigest(tokens.control),
  RPO_FIXTURE_ASSISTANT_DIGEST: tokenDigest(tokens.assistant),
  RPO_FIXTURE_CONTROL_ASSISTANT_DIGEST: tokenDigest(tokens.controlAssistant),
};
const deletionImpact = createHash("sha256")
  .update(
    JSON.stringify({
      ownerId: fixture.RPO_FIXTURE_OWNER,
      appointmentId: fixture.RPO_FIXTURE_DELETED_APPOINTMENT,
      version: 1,
      assignments: [
        [
          fixture.RPO_FIXTURE_DELETED_ASSIGNMENT,
          fixture.RPO_FIXTURE_CONTROL_ASSISTANT,
          null,
        ],
      ],
    }),
  )
  .digest("hex");
fixture.RPO_FIXTURE_DELETION_DIGEST = createHash("sha256")
  .update(
    JSON.stringify({
      appointmentId: fixture.RPO_FIXTURE_DELETED_APPOINTMENT,
      action: "DELETE",
      requestKey: fixture.RPO_FIXTURE_DELETION_REQUEST,
      baseVersion: 1,
      confirmed: true,
      impactToken: deletionImpact,
    }),
  )
  .digest("hex");
const volumeNames = [];
let sourceId;
let recoveryId;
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

function containerState(id) {
  const info = JSON.parse(docker(["container", "inspect", id]))[0];
  assert.equal(info.Config.Labels["agenda.rpo.probe"], runId);
  assert.equal(info.HostConfig.NetworkMode, "none");
  return info.State.Status;
}

function removeRecovery() {
  if (containerState(recoveryId) === "running") {
    docker(["container", "stop", "-t", "12", recoveryId]);
  }
  docker(["container", "rm", recoveryId]);
  recoveryId = undefined;
}

async function waitForProbe(container, ready) {
  const until = performance.now() + 240_000;
  while (performance.now() < until) {
    const running = containerState(container) === "running";
    const logs = spawnSync("docker", ["logs", container], {
      encoding: "utf8",
    });
    if (logs.error) throw logs.error;
    assert(running && logs.status === 0, logs.stderr || logs.stdout);
    if (
      logs.stdout.split(/\r?\n/).some((line) => line.split(" ")[0] === ready)
    ) {
      return logs.stdout;
    }
    await setTimeout(500);
  }
  throw new Error("Fixture did not reach " + ready);
}

function runRouteProbe(socketMount, replayedAt) {
  const routeEnvironment = {
    RPO_FIXTURE_ROUTE_PASSWORD: routePassword,
    RPO_FIXTURE_ROUTE_CLOCK_MS: replayedAt,
    RPO_FIXTURE_OWNER: fixture.RPO_FIXTURE_OWNER,
    RPO_FIXTURE_APPOINTMENT: fixture.RPO_FIXTURE_APPOINTMENT,
    RPO_FIXTURE_DELETED_APPOINTMENT: fixture.RPO_FIXTURE_DELETED_APPOINTMENT,
    RPO_FIXTURE_TARGET_TOKEN: tokens.target.toString("base64url"),
    RPO_FIXTURE_CONTROL_TOKEN: tokens.control.toString("base64url"),
    RPO_FIXTURE_ASSISTANT_TOKEN: tokens.assistant.toString("base64url"),
    RPO_FIXTURE_CONTROL_ASSISTANT_TOKEN:
      tokens.controlAssistant.toString("base64url"),
    RPO_FIXTURE_PUSH_DEVICE: fixture.RPO_FIXTURE_PUSH_DEVICE,
    RPO_FIXTURE_PUSH_EXPLICIT: fixture.RPO_FIXTURE_PUSH_EXPLICIT,
    RPO_FIXTURE_PUSH_CONTROL: fixture.RPO_FIXTURE_PUSH_CONTROL,
  };
  return runAppProbe(appProbe, "verify-restored-routes.mts", routeEnvironment, [
    "--mount",
    socketMount + ",readonly",
  ]);
}

function runAppProbe(probePath, filename, env, mounts) {
  assert(appPlatform);
  const environment = Object.entries(env).flatMap(([key, value]) => [
    "--env",
    key + "=" + value,
  ]);
  return docker([
    "run",
    "--rm",
    "--network",
    "none",
    "--pull",
    "never",
    "--label",
    "agenda.ticket=T-032",
    "--label",
    volumeLabel,
    "--platform",
    appPlatform,
    "--workdir",
    "/workspace/apps/backend",
    ...mounts,
    "--mount",
    "type=bind,source=" +
      backendSrc +
      ",target=/workspace/apps/backend/src,readonly",
    "--mount",
    "type=bind,source=" +
      probePath +
      ",target=/workspace/apps/backend/" +
      filename +
      ",readonly",
    ...environment,
    "--entrypoint",
    "node",
    appImage,
    "--import",
    "tsx",
    filename,
  ]);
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
  if (containerState(sourceId) === "running") {
    docker(["container", "stop", "-t", "12", sourceId]);
  }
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

function fixtureIdentity(systemIdentifier, timeline) {
  return {
    deploymentId: "authority-recovery-test",
    databaseName: "agenda_test",
    systemIdentifier,
    timeline: Number.parseInt(timeline, 16),
    repositoryId: "local-vault",
    issuer: "ephemeral-issuer",
    keyId: "ephemeral-key",
    epoch: fixture.RPO_FIXTURE_EVIDENCE_EPOCH,
  };
}

function signAttestation(payload, privateKey) {
  const identity = payload.identity;
  const fields = [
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
  ];
  return {
    payload,
    signature: sign(
      null,
      Buffer.from(JSON.stringify(fields)),
      privateKey,
    ).toString("base64url"),
  };
}

function publishCustody(journalMount, previous, sequence, publication) {
  docker(
    [
      "run",
      "--rm",
      "-i",
      ...common,
      "--mount",
      journalMount,
      "--mount",
      "type=bind,source=" + custodyPublisher + ",target=/publisher.sh,readonly",
      "--entrypoint",
      "bash",
      image,
      "-ec",
      'bash <(tr -d "\\r" </publisher.sh) "$@"',
      "_",
      previous,
      sequence,
    ],
    JSON.stringify(publication),
  );
}

function runCustodyProbe(
  sourceLog,
  socketMount,
  journalMount,
  sequence,
  issuer,
  custody,
  predecessor,
) {
  const fields = marker(sourceLog, "AUTHORITY_CUSTODY_READY_" + sequence);
  assert.equal(fields.length, 10);
  const [
    systemIdentifier,
    timeline,
    generation,
    previousLsn,
    previousAt,
    recoverableLsn,
    recoveredAt,
    observedAt,
    baseManifestSha256,
    walChainSha256,
  ] = fields;
  const identity = fixtureIdentity(systemIdentifier, timeline);
  if (predecessor) {
    assert.equal(predecessor.recoverableLsn, previousLsn);
    assert.equal(predecessor.recoverableAtMs, Number(previousAt));
  }
  const observedAtMs = Number(observedAt);
  const evidence = signAttestation(
    {
      policy: "agenda-rpo-local-v1",
      environment: "local-test",
      identity,
      generation,
      sequence,
      baseManifestSha256,
      walChainSha256,
      recoverableLsn,
      recoverableAtMs: Number(recoveredAt),
      observedAtMs,
      expiresAtMs: observedAtMs + 8 * 60_000,
      restoreProofId: fixture.RPO_FIXTURE_RECOVERY_MARKER,
    },
    issuer.privateKey,
  );
  const verified = verifyLocalRpoEvidence(
    evidence,
    { identity, publicKey: issuer.publicKey },
    observedAtMs,
  );
  assert(verified);
  const previous = {
    epoch: identity.epoch,
    generation,
    sequence: String(BigInt(sequence) - 1n),
    recoverableAtMs: Number(previousAt),
    recoverableLsn: previousLsn,
    digest: predecessor?.digest ?? null,
  };
  const payload = {
    policy: "agenda-rpo-local-custody-v2",
    previous,
    attestationDigest: verified.digest,
  };
  const receipt = {
    payload,
    signature: sign(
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
    ).toString("base64url"),
  };

  const publication = { evidence, receipt };
  publishCustody(journalMount, previous.sequence, sequence, publication);
  assert.throws(
    () =>
      publishCustody(journalMount, previous.sequence, sequence, publication),
    /RPO_CUSTODY_PREDECESSOR_CHANGED/,
  );
  const output = runAppProbe(
    custodyProbe,
    "verify-custody-publication.mts",
    {
      RPO_FIXTURE_CUSTODY_PASSWORD: custodyPassword,
      RPO_FIXTURE_CUSTODY_IDENTITY: JSON.stringify(identity),
      RPO_FIXTURE_CUSTODY_SEQUENCE: sequence,
      RPO_FIXTURE_ISSUER_PUBLIC_KEY: issuer.publicKey
        .export({ format: "der", type: "spki" })
        .toString("base64"),
      RPO_FIXTURE_CUSTODY_PUBLIC_KEY: custody.publicKey
        .export({ format: "der", type: "spki" })
        .toString("base64"),
    },
    [
      "--mount",
      socketMount + ",readonly",
      "--mount",
      journalMount + ",readonly",
    ],
  );
  const recorded = marker(output, "AUTHORITY_CUSTODY_PUBLICATION");
  assert.deepEqual(recorded, [
    "stored=" + sequence,
    "duplicate=denied",
    "altered=denied",
    "business=denied",
    ...(predecessor ? ["superseded=denied"] : []),
  ]);
  console.log(
    "AUTHORITY_CUSTODY_PUBLICATION",
    platform,
    "lsn=" + recoverableLsn,
    ...recorded,
  );
  return verified;
}

function verifyOldEvidence(source, restored, external, privateKey, publicKey) {
  const oldIdentity = fixtureIdentity(source.systemIdentifier, source.timeline);
  const evidence = signAttestation(
    {
      policy: "agenda-rpo-local-v1",
      environment: "local-test",
      identity: oldIdentity,
      generation: source.previousGeneration,
      // An old recovery point reissued while an external checkpoint already exists.
      sequence: external.sequence,
      baseManifestSha256: source.manifestHash,
      walChainSha256: source.walHash,
      recoverableLsn: source.restoreLsn,
      recoverableAtMs: Number(source.recoverableAt),
      observedAtMs: Number(source.recoverableAt),
      expiresAtMs: Number(source.recoverableAt) + 8 * 60_000,
      restoreProofId: fixture.RPO_FIXTURE_RECOVERY_MARKER,
    },
    privateKey,
  );
  const serverTimeMs = Number(restored.at);
  const oldTrust = { identity: oldIdentity, publicKey };
  const oldScope = verifyLocalRpoEvidence(evidence, oldTrust, serverTimeMs);
  assert.equal(oldScope?.generation, BigInt(restored.generation));
  const continuity = {
    generation: BigInt(restored.generation),
    database: restored.cursor,
    external: {
      epoch: external.epoch,
      generation: BigInt(external.generation),
      sequence: BigInt(external.sequence),
      recoverableAtMs: Number(external.recoverableAtMs),
      recoverableLsn: external.recoverableLsn,
    },
  };
  assert.equal(
    verifyLocalRpoEvidenceAdvance(evidence, oldTrust, serverTimeMs, {
      ...continuity,
      external: {
        ...restored.cursor,
        generation: continuity.generation,
        recoverableLsn: source.restoreLsn,
      },
    })?.sequence,
    BigInt(external.sequence),
  );
  assert.equal(
    verifyLocalRpoEvidenceAdvance(evidence, oldTrust, serverTimeMs, continuity),
    null,
  );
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
  const custodySocketMount = appImage
    ? "type=volume,source=" +
      createVolume("custody-socket") +
      ",target=/custody-socket"
    : null;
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
    ...bindMigration(
      "20261216000100_rpo_evidence_cursor",
      "/evidence-cursor.sql",
    ),
    ...(custodySocketMount
      ? [
          "--mount",
          custodySocketMount,
          "--env",
          "RPO_FIXTURE_SOURCE_PASSWORD=" + sourcePassword,
          "--env",
          "RPO_FIXTURE_CUSTODY_PASSWORD=" + custodyPassword,
          "--mount",
          "type=bind,source=" + migrations + ",target=/migrations,readonly",
          "--mount",
          "type=bind,source=" +
            pushDeviceSql +
            ",target=/reconcile-push-device.sql,readonly",
          "--mount",
          appointmentMount,
        ]
      : []),
    image,
    "-ec",
    'chown postgres:postgres /evidence; chmod 700 /evidence; install -d -o postgres -g postgres -m 700 /evidence/wal; if [ -d /custody-socket ]; then chown postgres:postgres /custody-socket; chmod 755 /custody-socket; fi; exec gosu postgres bash -ec "$1" _ source',
    "_",
    shell,
  ]);
  assert.match(sourceId, /^[0-9a-f]{64}$/);
  let sourceOutput;
  let custodyHead;
  if (custodySocketMount) {
    docker(["start", sourceId]);
    const issuer = generateKeyPairSync("ed25519");
    const custody = generateKeyPairSync("ed25519");
    for (const sequence of ["2", "3"]) {
      const sourceLog = await waitForProbe(
        sourceId,
        "AUTHORITY_CUSTODY_READY_" + sequence,
      );
      custodyHead = runCustodyProbe(
        sourceLog,
        custodySocketMount,
        journalMount,
        sequence,
        issuer,
        custody,
        custodyHead,
      );
      docker([
        "exec",
        sourceId,
        "touch",
        "/work/custody-probe." + sequence + ".finished",
      ]);
    }
    assert.equal(docker(["wait", sourceId]), "0", docker(["logs", sourceId]));
    sourceOutput = docker(["logs", sourceId]);
  } else {
    sourceOutput = docker(["start", "--attach", sourceId]);
  }
  const sourceMarker = marker(sourceOutput, "AUTHORITY_SOURCE");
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
  assert.match(restoreLsn, /^[0-9A-F]{1,8}\/[0-9A-F]{1,8}$/);
  assert.match(restoreSegment, /^[0-9A-F]{24}$/);
  assert.match(hashes, /^[0-9a-f]{64}\/[0-9a-f]{64}$/);
  assert.equal(BigInt(revokedGeneration), BigInt(previousGeneration) + 1n);
  assert(Number(recoverableAt) <= Number(revokedAt));
  const [newerAt, ...originMarkerChecks] = marker(
    sourceOutput,
    "AUTHORITY_MARKER_ORIGIN",
  );
  assert.match(recoverableAt, /^[0-9]{13}$/);
  assert.match(newerAt, /^[0-9]{13}$/);
  assert(Number(newerAt) > Number(recoverableAt));
  assert(Number(newerAt) <= Number(revokedAt));
  assert.deepEqual(originMarkerChecks, ["confirmed=1", "newer=outside"]);
  const externalCursorFields = marker(
    sourceOutput,
    "AUTHORITY_EXTERNAL_CURSOR",
  );
  assert.equal(externalCursorFields.length, 5);
  const [epoch, cursorGeneration, cursorSequence, cursorTime, cursorLsn] =
    externalCursorFields;
  assert.deepEqual(externalCursorFields.slice(0, 4), [
    fixture.RPO_FIXTURE_EVIDENCE_EPOCH,
    previousGeneration,
    custodyHead ? String(custodyHead.sequence) : "2",
    custodyHead ? String(custodyHead.recoverableAtMs) : newerAt,
  ]);
  assert.match(cursorLsn, /^[0-9A-F]{1,8}\/[0-9A-F]{1,8}$/);
  if (custodyHead) assert.equal(cursorLsn, custodyHead.recoverableLsn);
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
  let reminders = null;
  let pushDevice = null;
  let appointmentDeletion = null;
  if (appImage) {
    const [expiredDueMs, attemptedMs, extra] = marker(
      sourceOutput,
      "AUTHORITY_REMINDER_EVENTS",
    );
    assert(
      !extra && /^\d{13}$/.test(expiredDueMs) && /^\d{13}$/.test(attemptedMs),
    );
    assert(Number(expiredDueMs) > Number(recoverableAt));
    assert(Number(attemptedMs) >= Number(recoverableAt));
    reminders = {
      appointmentId: fixture.RPO_FIXTURE_APPOINTMENT,
      expiredId: fixture.RPO_FIXTURE_EXPIRED_REMINDER,
      uncertainId: fixture.RPO_FIXTURE_UNCERTAIN_REMINDER,
      expiredDueMs,
      attemptedMs,
    };
    const pushEvent = marker(sourceOutput, "AUTHORITY_PUSH_EVENT");
    assert.equal(pushEvent.length, 1);
    const [revokedMs] = pushEvent;
    assert.match(revokedMs, /^\d{13}$/);
    assert(Number(revokedMs) >= Number(revokedAt));
    pushDevice = {
      rowId: fixture.RPO_FIXTURE_PUSH_EXPLICIT,
      deviceId: fixture.RPO_FIXTURE_PUSH_DEVICE,
      sessionId: fixture.RPO_FIXTURE_CONTROL,
      auditId: fixture.RPO_FIXTURE_PUSH_AUDIT,
      revokedMs,
    };
    const [deletedAt, ...extraFields] = marker(
      sourceOutput,
      "AUTHORITY_APPOINTMENT_DELETE_EVENT",
    );
    assert(/^\d{13}$/.test(deletedAt) && extraFields.length === 0);
    assert(Number(deletedAt) > Number(recoverableAt));
    appointmentDeletion = {
      appointmentId: fixture.RPO_FIXTURE_DELETED_APPOINTMENT,
      assignmentId: fixture.RPO_FIXTURE_DELETED_ASSIGNMENT,
      reminderId: fixture.RPO_FIXTURE_DELETED_REMINDER,
      auditId: fixture.RPO_FIXTURE_DELETION_AUDIT,
      assignmentAuditId: fixture.RPO_FIXTURE_DELETION_ASSIGNMENT_AUDIT,
      requestKey: fixture.RPO_FIXTURE_DELETION_REQUEST,
      requestDigest: fixture.RPO_FIXTURE_DELETION_DIGEST,
      baseVersion: 1,
      deletedAt,
    };
  }
  const record = {
    version: 6,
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
    evidenceCursor: {
      epoch,
      generation: cursorGeneration,
      sequence: cursorSequence,
      recoverableAtMs: cursorTime,
      recoverableLsn: cursorLsn,
    },
    reminders,
    pushDevice,
    appointmentDeletion,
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
  const modifiedCursor = JSON.parse(stored);
  modifiedCursor.record.evidenceCursor.sequence = "1";
  assert.throws(
    () =>
      verifyJournal(JSON.stringify(modifiedCursor), record, journalPublicKey),
    /Invalid revocation journal signature/,
  );
  if (pushDevice) {
    const modifiedDevice = JSON.parse(stored);
    modifiedDevice.record.pushDevice.rowId = fixture.RPO_FIXTURE_PUSH_CONTROL;
    assert.throws(
      () =>
        verifyJournal(JSON.stringify(modifiedDevice), record, journalPublicKey),
      /Invalid revocation journal signature/,
    );
  }
  if (appointmentDeletion) {
    const modifiedDeletion = JSON.parse(stored);
    modifiedDeletion.record.appointmentDeletion.appointmentId =
      fixture.RPO_FIXTURE_APPOINTMENT;
    assert.throws(
      () =>
        verifyJournal(
          JSON.stringify(modifiedDeletion),
          record,
          journalPublicKey,
        ),
      /Invalid revocation journal signature/,
    );
  }
  assert.throws(
    () =>
      verifyJournal(
        stored,
        { ...record, runId: randomUUID() },
        journalPublicKey,
      ),
    /Revocation journal scope mismatch/,
  );

  const recoveryArgs = [
    ...common,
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
    "RPO_FIXTURE_RESTORE_LSN=" + restoreLsn,
    "--env",
    "RPO_FIXTURE_RECOVERABLE_AT=" + recoverableAt,
    "--env",
    "RPO_FIXTURE_MANIFEST_HASH=" + manifestHash,
    "--env",
    "RPO_FIXTURE_WAL_HASH=" + walHash,
  ];
  let output;
  if (appImage) {
    assert(
      revoked.reminders && revoked.pushDevice && revoked.appointmentDeletion,
    );
    const deletion = revoked.appointmentDeletion;
    const socket = createVolume("route-socket");
    const socketMount =
      "type=volume,source=" + socket + ",target=/route-socket";
    recoveryId = docker([
      "create",
      ...recoveryArgs,
      "--mount",
      socketMount,
      "--env",
      "RPO_FIXTURE_ROUTE_PASSWORD=" + routePassword,
      "--env",
      "RPO_FIXTURE_SOURCE_PASSWORD=" + sourcePassword,
      "--env",
      "RPO_FIXTURE_EXPIRED_DUE_MS=" + revoked.reminders.expiredDueMs,
      "--env",
      "RPO_FIXTURE_REMINDER_ATTEMPTED_MS=" + revoked.reminders.attemptedMs,
      "--env",
      "RPO_FIXTURE_PUSH_REVOKED_MS=" + revoked.pushDevice.revokedMs,
      "--env",
      "RPO_FIXTURE_DELETED_AT=" + deletion.deletedAt,
      "--env",
      "RPO_FIXTURE_DELETED_APPOINTMENT=" + deletion.appointmentId,
      "--env",
      "RPO_FIXTURE_DELETED_ASSIGNMENT=" + deletion.assignmentId,
      "--env",
      "RPO_FIXTURE_DELETED_REMINDER=" + deletion.reminderId,
      "--env",
      "RPO_FIXTURE_DELETION_AUDIT=" + deletion.auditId,
      "--env",
      "RPO_FIXTURE_DELETION_ASSIGNMENT_AUDIT=" + deletion.assignmentAuditId,
      "--env",
      "RPO_FIXTURE_DELETION_REQUEST=" + deletion.requestKey,
      "--env",
      "RPO_FIXTURE_DELETION_DIGEST=" + deletion.requestDigest,
      "--env",
      "RPO_FIXTURE_DELETION_BASE_VERSION=" + deletion.baseVersion,
      "--mount",
      appointmentMount,
      "--mount",
      "type=bind,source=" +
        reminderSql +
        ",target=/reconcile-reminders.sql,readonly",
      "--mount",
      "type=bind,source=" +
        pushDeviceSql +
        ",target=/reconcile-push-device.sql,readonly",
      image,
      "-ec",
      'chown postgres:postgres /route-socket; chmod 755 /route-socket; exec gosu postgres bash -ec "$1" _ recover-routes',
      "_",
      shell,
    ]);
    assert.match(recoveryId, /^[0-9a-f]{64}$/);
    docker(["start", recoveryId]);
    output = await waitForProbe(recoveryId, "AUTHORITY_ROUTE_SOCKET_READY");
    const [confirmedXid, ...archivedCommit] = marker(
      sourceOutput,
      "AUTHORITY_APPOINTMENT_CONFIRMED",
    );
    assert.match(confirmedXid, /^xid=\d+$/);
    assert.deepEqual(archivedCommit, ["commit_in_archive=1"]);
    const recoveredAppointment = [
      confirmedXid,
      "appointment=1",
      "request=1",
      "audit=1",
      "revision=1",
      "assignments=2",
    ];
    assert.deepEqual(
      marker(output, "AUTHORITY_APPOINTMENT_RECOVERED"),
      recoveredAppointment,
    );
    console.log(
      "AUTHORITY_APPOINTMENT_RECOVERED",
      platform,
      ...recoveredAppointment,
    );
    const replayedAt = marker(output, "AUTHORITY_PITR")[4];
    assert.match(replayedAt, /^[0-9]{13}$/);
    const reminderResult = [
      "expired=cancelled",
      "uncertain=attempted",
      "future=eligible",
      "replay=0",
    ];
    assert.deepEqual(
      marker(output, "AUTHORITY_REMINDERS_RECONCILED"),
      reminderResult,
    );
    console.log("AUTHORITY_REMINDERS_RECONCILED", platform, ...reminderResult);
    const pushResult = [
      "session=cleared",
      "explicit=cleared",
      "control=active",
      "mismatch=denied",
      "replay=0",
    ];
    assert.deepEqual(marker(output, "AUTHORITY_PUSH_RECONCILED"), pushResult);
    console.log("AUTHORITY_PUSH_RECONCILED", platform, ...pushResult);
    const deletionResult = [
      "version=2",
      "assignment=removed",
      "reminder=cancelled",
      "mismatch=denied",
      "replay=0",
    ];
    assert.deepEqual(
      marker(output, "AUTHORITY_APPOINTMENT_DELETION_RECONCILED"),
      deletionResult,
    );
    console.log(
      "AUTHORITY_APPOINTMENT_DELETION_RECONCILED",
      platform,
      ...deletionResult,
    );
    const routes = runRouteProbe(socketMount, replayedAt);
    const deletedRoutes = ["appointment=404", "list=excluded", "control=200"];
    assert.deepEqual(
      marker(routes, "AUTHORITY_RECOVERED_DELETION_ROUTES"),
      deletedRoutes,
    );
    console.log(
      "AUTHORITY_RECOVERED_DELETION_ROUTES",
      platform,
      ...deletedRoutes,
    );
    assert(
      routes
        .split(/\r?\n/)
        .includes(
          "AUTHORITY_RECOVERED_ROUTES_DENIED session=401 link=404 controls=200",
        ),
    );
    console.log(
      "AUTHORITY_RECOVERED_ROUTES_DENIED",
      platform,
      "session=401 link=404 controls=200",
    );
    const pushRoutesResult = [
      "revoked_session=401",
      "repeat=204",
      "control=active",
      "audit=1",
    ];
    assert.deepEqual(
      marker(routes, "AUTHORITY_RECOVERED_PUSH_ROUTES"),
      pushRoutesResult,
    );
    console.log(
      "AUTHORITY_RECOVERED_PUSH_ROUTES",
      platform,
      ...pushRoutesResult,
    );
    docker([
      "exec",
      "--user",
      "postgres",
      recoveryId,
      "touch",
      "/work/route-probe.finished",
    ]);
    assert.equal(docker(["wait", recoveryId]), "0");
    removeRecovery();
  } else {
    output = docker([
      "run",
      "--rm",
      "--user",
      "postgres",
      ...recoveryArgs,
      image,
      "-ec",
      shell,
      "_",
      "recover",
    ]);
  }
  const [chainLength, ...chainChecks] = marker(output, "AUTHORITY_WAL_CHAIN");
  assert.match(chainLength, /^segments=(?:[3-9]|1[0-6])$/);
  assert.deepEqual(chainChecks, [
    "missing=denied",
    "corrupt=denied",
    "marker=unchanged",
  ]);
  console.log("AUTHORITY_WAL_CHAIN", platform, chainLength, ...chainChecks);
  assert.deepEqual(marker(output, "AUTHORITY_MARKER_RECOVERED"), [
    recoverableAt,
    "confirmed=1",
    "newer=unavailable",
  ]);
  console.log(
    "AUTHORITY_RECOVERABLE_MARKER",
    platform,
    "confirmed=1 newer=outside",
  );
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
  const cursorFields = marker(output, "AUTHORITY_RESTORED_CURSOR");
  assert.deepEqual(cursorFields, [
    fixture.RPO_FIXTURE_EVIDENCE_EPOCH,
    restoredGeneration,
    "1",
    recoverableAt,
  ]);

  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  verifyOldEvidence(
    source,
    {
      timeline: restoredTimeline,
      generation: restoredGeneration,
      at: replayedAt,
      cursor: {
        epoch: cursorFields[0],
        sequence: BigInt(cursorFields[2]),
        recoverableAtMs: Number(cursorFields[3]),
      },
    },
    revoked.evidenceCursor,
    privateKey,
    publicKey,
  );
  console.log(
    "AUTHORITY_EXTERNAL_CURSOR_REPLAY_DENIED",
    platform,
    "restored_sequence=1 external_sequence=" + revoked.evidenceCursor.sequence,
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
  if (recoveryId) removeRecovery();
  if (sourceId) removeSource();
  removeVolumes();
}
