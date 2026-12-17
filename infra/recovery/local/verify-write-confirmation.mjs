import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, createPublicKey, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { fileURLToPath } from "node:url";

import { verifyLocalRpoWriteConfirmation } from "../../../apps/backend/src/rpo-evidence.ts";

const platform = process.argv[2];
assert(["linux/amd64", "linux/arm64"].includes(platform));
const image =
  "postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a";
const probe = fileURLToPath(
  new URL("./verify-prepared-recovery.sh", import.meta.url),
);
const runId = randomUUID().replaceAll("-", "");
const prefix = "agenda-t032-confirm-" + runId;
const baseArgs = [
  "run",
  "--rm",
  "--pull",
  "never",
  "--platform",
  platform,
  "--network",
  "none",
  "--label",
  "agenda.ticket=T-032",
  "--tmpfs",
  "/work:rw,size=640m,mode=1777",
  "--mount",
  "type=bind,source=" + probe + ",target=/probe.sh,readonly",
  "--env",
  "RPO_PREPARE_MODE=pending",
  "--env",
  "RPO_PREPARE_RUN_ID=" + runId,
  "--entrypoint",
  "bash",
];
const shell = 'set -o pipefail; tr -d "\\r" </probe.sh | bash -s -- "$1"';
const volumes = [];

function docker(args) {
  return execFileSync("docker", args, {
    encoding: "utf8",
    timeout: 240_000,
    maxBuffer: 2 * 1024 * 1024,
  }).trim();
}

function volume(role) {
  const name = prefix + "-" + role;
  assert.equal(
    docker(["volume", "create", "--label", "agenda.rpo.probe=" + runId, name]),
    name,
  );
  volumes.push(name);
  return name;
}

function mount(name, target, readonly = true) {
  return [
    "--mount",
    "type=volume,source=" +
      name +
      ",target=/" +
      target +
      (readonly ? ",readonly" : ""),
  ];
}

function run(args, stage, writableDirectory) {
  if (!writableDirectory)
    return docker([
      ...baseArgs,
      ...args,
      "--user",
      "postgres",
      image,
      "-ec",
      shell,
      "_",
      stage,
    ]);
  return docker([
    ...baseArgs,
    ...args,
    image,
    "-ec",
    'chown postgres:postgres "$2"; chmod 700 "$2"; exec gosu postgres bash -ec "$1" _ "$3"',
    "_",
    shell,
    writableDirectory,
    stage,
  ]);
}

function marker(output, name, fieldCount) {
  const lines = output
    .split(/\r?\n/)
    .filter((line) => line.startsWith(name + " "));
  assert.equal(lines.length, 1, output);
  const fields = lines[0].split(" ").slice(1);
  assert.equal(fields.length, fieldCount);
  return fields;
}

function unpackEvidence(output, name) {
  const [message, signature, pem] = marker(output, name, 3);
  return {
    signed: {
      message: Buffer.from(message, "base64url").toString("utf8"),
      signature,
    },
    publicKey: Buffer.from(pem, "base64url"),
  };
}

function getStatus(port) {
  return new Promise((resolve, reject) => {
    const client = request(
      {
        agent: false,
        hostname: "127.0.0.1",
        port,
        method: "POST",
        path: "/confirm",
      },
      (response) => {
        response.once("error", reject);
        response.resume();
        response.once("end", () => resolve(response.statusCode));
      },
    );
    client.once("error", reject);
    client.end();
  });
}

let proof;
let trust;
let restored = false;
// The disposable route exercises the confirmation boundary, not agenda CRUD.
const server = createServer((_incoming, response) => {
  const allowed =
    restored && trust && verifyLocalRpoWriteConfirmation(proof, trust);
  response.writeHead(allowed ? 201 : 503).end();
});
server.listen(0, "127.0.0.1");
try {
  await once(server, "listening");
  const { port } = server.address();
  assert.equal(await getStatus(port), 503);

  const vault = volume("wal");
  const decisions = volume("decision");
  const confirmation = volume("custody");
  const origin = run(mount(vault, "vault", false), "source", "/vault");
  const [systemIdentifier, timeline, preparedLsn, archiveDigest, xid] = marker(
    origin,
    "RPO_WRITE_ORIGIN",
    5,
  );
  assert.match(origin, /source_outcomes=pending,pending/);
  const deadlineMs = Date.now() + 5 * 60_000;
  const grant = [
    "--env",
    "RPO_PREPARE_GRANT_GENERATION=1",
    "--env",
    "RPO_PREPARE_GRANT_DEADLINE=" + deadlineMs,
  ];

  const signed = run(
    [
      ...mount(vault, "vault"),
      ...mount(decisions, "decisions", false),
      ...grant,
    ],
    "sign",
    "/decisions",
  );
  const [decisionKeyDigest] = marker(signed, "RPO_PREPARE_TRUSTED_KEY", 1);
  const [publication] = marker(signed, "RPO_PREPARE_TRUSTED_PUBLICATION", 1);
  assert.equal(await getStatus(port), 503);

  const protectedInputs = [
    ...mount(vault, "vault"),
    ...mount(decisions, "decisions"),
    ...grant,
    "--env",
    "RPO_PREPARE_TRUSTED_KEY=" + decisionKeyDigest,
    "--env",
    "RPO_PREPARE_TRUSTED_PUBLICATION=" + publication,
  ];
  const confirmed = run(
    [...protectedInputs, ...mount(confirmation, "confirmation", false)],
    "custody",
    "/confirmation",
  );
  const [recoverableAtMs, publishedAtMs] = marker(
    confirmed,
    "RPO_WRITE_RECOVERABLE",
    2,
  ).map(Number);
  const decision = unpackEvidence(confirmed, "RPO_WRITE_DECISION");
  const custody = unpackEvidence(confirmed, "RPO_WRITE_CUSTODY");
  assert.equal(
    createHash("sha256").update(decision.publicKey).digest("hex"),
    decisionKeyDigest,
  );
  const good = {
    decision: decision.signed,
    custody: custody.signed,
    recoverableAtMs,
    publishedAtMs,
  };
  const expected = {
    runId,
    systemIdentifier,
    timeline,
    preparedLsn,
    archiveDigest,
    xid,
    gid: "rpo-pitr-commit",
    generation: "1",
    deadlineMs,
  };
  const verified = {
    expected,
    decisionKey: createPublicKey(decision.publicKey),
    custodyKey: createPublicKey(custody.publicKey),
    serverTimeMs: Date.now(),
  };
  proof = good;
  trust = verified;
  assert.equal(await getStatus(port), 503);

  const custodyKeyDigest = createHash("sha256")
    .update(custody.publicKey)
    .digest("hex");
  const certifiedInputs = [
    ...protectedInputs,
    ...mount(confirmation, "confirmation"),
    "--env",
    "RPO_WRITE_CUSTODY_KEY=" + custodyKeyDigest,
  ];
  const recovery = run(certifiedInputs, "restore-certified");
  assert.match(
    recovery,
    /RPO_PREPARE_ADJUDICATED .* committed=1 rolled_back=1 receipts=1 outbox=1/,
  );
  restored = true;
  proof = { ...good, custody: undefined };
  assert.equal(await getStatus(port), 503);
  proof = {
    ...good,
    decision: { ...good.decision, message: good.decision.message + "altered" },
  };
  assert.equal(await getStatus(port), 503);
  proof = good;
  trust = { ...verified, expected: { ...expected, generation: "2" } };
  assert.equal(await getStatus(port), 503);
  trust = { ...verified, serverTimeMs: Date.now() + 60 * 60_000 };
  assert.equal(await getStatus(port), 503);
  trust = { ...verified, serverTimeMs: Date.now() };
  assert.equal(await getStatus(port), 201);
  const lateRecovery = run(
    [
      ...certifiedInputs,
      "--env",
      "RPO_WRITE_RECOVERY_OBSERVED_MS=" + (deadlineMs + 60_000),
    ],
    "restore-certified",
  );
  assert.match(
    lateRecovery,
    /RPO_WRITE_LATE_RECOVERY certified_before_expiry=1 new_authorization=0/,
  );
  assert.match(
    lateRecovery,
    /RPO_PREPARE_ADJUDICATED .* committed=1 rolled_back=1 receipts=1 outbox=1/,
  );
  trust = { ...verified, serverTimeMs: deadlineMs + 60_000 };
  assert.equal(await getStatus(port), 503);
  console.log(
    "RPO_HTTP_CONFIRMED",
    platform,
    "early=503 missing=503 altered=503 generation=503 expired=503 verified=201 recovered=1 late_recovery=1 late_success=503",
  );
} finally {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  for (const name of volumes.reverse()) {
    assert.equal(
      docker([
        "volume",
        "inspect",
        "--format",
        '{{index .Labels "agenda.rpo.probe"}}',
        name,
      ]),
      runId,
    );
    docker(["volume", "rm", name]);
  }
}
