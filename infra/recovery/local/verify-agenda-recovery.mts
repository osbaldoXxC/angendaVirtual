import { localAgendaClient } from "../../../apps/backend/src/calendar-repository.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
  verify,
} from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createCivilSeriesDraftRouter } from "../../../apps/backend/src/civil-series-drafts-http.ts";
import { createTimedAppointmentRouter } from "../../../apps/backend/src/timed-appointment-http.ts";
import { issueAuthenticatedSession } from "../../../apps/backend/src/session-tokens.ts";
import {
  holdRpoWriteAuthority,
  recordLocalRpoEvidence,
  revokeRpoWriteAuthority,
  runLocalRpoAgendaTransaction,
} from "../../../apps/backend/src/rpo-write-authority.ts";
import { verifyLocalRpoWriteConfirmation } from "../../../apps/backend/src/rpo-evidence.ts";

const backend = createRequire(
  new URL("../../../apps/backend/package.json", import.meta.url),
);
const express = backend("express");
const { PrismaClient } = backend("@prisma/client");
const { PrismaPg } = backend("@prisma/adapter-pg");
const platform = process.env.VITEST ? "linux/amd64" : process.argv[2];
const order = process.env.VITEST ? "before" : (process.argv[3] ?? "before");
assert(["before", "after"].includes(order));
assert(["linux/amd64", "linux/arm64"].includes(platform));
const image =
  "postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a";
const epoch = randomBytes(16).toString("hex");
const label = "agenda.rpo.probe=" + epoch;
const password = randomBytes(32).toString("hex");
const issuer = generateKeyPairSync("ed25519");
const operator = generateKeyPairSync("ed25519");
const resources = [];
function docker(args, input = "") {
  const run = spawnSync("docker", args, {
    input,
    encoding: "utf8",
    timeout: 240000,
    env: { ...process.env, PGPASSWORD: password },
  });
  if (run.error) throw run.error;
  assert.equal(run.status, 0, run.stderr || run.stdout);
  return run.stdout.trim();
}
function volume(suffix) {
  const name = "agenda-" + epoch + "-" + suffix;
  assert.equal(docker(["volume", "create", "--label", label, name]), name);
  resources.push(["volume", name]);
  return name;
}
function remove(kind, id) {
  const field = kind === "volume" ? ".Labels" : ".Config.Labels";
  assert.equal(
    docker([
      kind,
      "inspect",
      "--format",
      "{{index " + field + ' "agenda.rpo.probe"}}',
      id,
    ]),
    epoch,
  );
  docker([kind, "rm", ...(kind === "container" ? ["-f"] : []), id]);
  resources.splice(
    resources.findIndex((x) => x[1] === id),
    1,
  );
}
const mount = (name, target, readonly = true) => [
  "--mount",
  "type=volume,source=" +
    name +
    ",target=/" +
    target +
    (readonly ? ",readonly" : ""),
];
const bind = (src, target) => [
  "--mount",
  "type=bind,source=" +
    fileURLToPath(new URL(src, import.meta.url)) +
    ",target=/" +
    target +
    ",readonly",
];
function start(args, cmd) {
  const id = docker([
    "run",
    "-d",
    "--pull",
    "never",
    "--label",
    label,
    "--platform",
    platform,
    ...args,
    "--entrypoint",
    "bash",
    image,
    "-ec",
    cmd,
  ]);
  assert.match(id, /^[0-9a-f]{64}$/);
  resources.push(["container", id]);
  return id;
}
const script = 'tr -d "\\r" < /script.sh > /tmp/probe.sh; ';
async function database(mode, storage, gid = "") {
  if (mode === "restore") assert.match(gid, /^agenda-[0-9a-f-]{36}$/);
  const id = start(
    [
      "--tmpfs",
      "/work:size=768m",
      "--env",
      "PGPASSWORD",
      "--publish",
      "127.0.0.1::5432",
      ...bind("agenda-postgres.sh", "script.sh"),
      ...storage,
    ],
    script + "exec bash /tmp/probe.sh " + mode + " " + gid,
  );
  const port = Number(docker(["port", id, "5432/tcp"]).split(":").at(-1));
  assert(port > 0);
  const db = new PrismaClient({
    adapter: new PrismaPg({
      user: "postgres",
      host: "127.0.0.1",
      database: "agenda_test",
      password,
      port,
      max: 5,
    }),
  });
  for (let i = 0; i < 240; i++) {
    const state = JSON.parse(
      docker(["inspect", "--format", "{{json .State}}", id]),
    );
    if (!state.Running) break;
    let status;
    try {
      status = docker([
        "exec",
        id,
        "bash",
        "-c",
        `psql -qAtX -U postgres -h /work -d postgres -c 'SELECT NOT pg_is_in_recovery()' 2>/dev/null || true`,
      ]);
    } catch {
      break;
    }
    if (status === "t") return { id, db };
    await pause(250);
  }
  const logs = spawnSync("docker", ["logs", "--tail", "18", id], {
    encoding: "utf8",
  });
  throw new Error(logs.stdout + logs.stderr);
}
const sha = (v) => createHash("sha256").update(v).digest("hex");
const signature = (v, key) =>
  sign(null, Buffer.from(v), key).toString("base64url");
const origin = "https://agenda.example.invalid";
const owner = randomUUID(),
  calendarId = randomUUID();
let db, server;
async function listen(client, token) {
  const app = express();
  const router = (prisma) =>
    createTimedAppointmentRouter({
      prisma,
      clock: () => new Date(),
      channel: { kind: "web", origin },
    });
  app.use(
    "/api/v1/civil-series-drafts",
    createCivilSeriesDraftRouter({
      prisma: client,
      clock: () => new Date(),
      channel: { kind: "web", origin },
      localSeries: true,
    }),
  );
  app.use(router(client));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  return async (path, status, body, access = token) => {
    const response = await fetch(url + path, {
      method: body ? "POST" : "GET",
      headers: {
        Origin: origin,
        Cookie: "__Host-agenda_access=" + access,
        ...(body
          ? { "X-Agenda-CSRF": "1", "Content-Type": "application/json" }
          : {}),
      },
      body: body && JSON.stringify(body),
    });
    const raw = await response.text();
    assert.equal(response.status, status, path);
    return raw ? JSON.parse(raw) : undefined;
  };
}
async function close() {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
    server = undefined;
  }
}
async function snapshot() {
  return db.$queryRaw`SELECT a.id::text,a.title,a.version,a.deleted_at IS NULL AS visible,
 (SELECT count(*)::int FROM timed_appointment_requests WHERE appointment_id=a.id) AS requests,
 (SELECT array_agg(operation ORDER BY result_version) FROM timed_appointment_mutation_receipts WHERE appointment_id=a.id) AS receipts,
 (SELECT array_agg(operation ORDER BY version) FROM timed_appointment_revisions WHERE appointment_id=a.id) AS revisions,
 (SELECT count(*)::int FROM timed_appointment_audit WHERE appointment_id=a.id) AS audits,
 (SELECT count(*)::int FROM appointment_assignments WHERE appointment_id=a.id AND removed_at IS NOT NULL) AS removed,
 (SELECT count(*)::int FROM appointment_assignments WHERE appointment_id=a.id AND removed_at IS NULL) AS active,
 (SELECT array_agg(k.revision) FROM appointment_acknowledgments k JOIN appointment_assignments x ON x.id=k.assignment_id WHERE x.appointment_id=a.id AND k.acknowledged_at IS NOT NULL) AS acknowledgments,
 (SELECT count(*)::int FROM scheduled_reminders r JOIN reminder_outbox o ON o.reminder_id=r.id WHERE r.appointment_id=a.id AND r.cancelled_at IS NOT NULL AND o.cancelled_at IS NOT NULL AND o.dispatched_at IS NULL) AS cancelled
 FROM timed_appointments a WHERE a.owner_id=${owner}::uuid`;
}
try {
  const staging = volume("staging"),
    vault = volume("vault"),
    destination = volume("restore");
  const keeper = start(
    [
      "--network",
      "none",
      ...mount(staging, "staging"),
      ...mount(vault, "vault", false),
      ...mount(destination, "export", false),
      ...bind("agenda-custody.sh", "script.sh"),
    ],
    script + "exec sleep infinity",
  );
  const custody = (args, input = "") =>
    docker(["exec", "-i", keeper, "bash", "/tmp/probe.sh", ...args], input);
  const source = await database("source", [
    ...mount(staging, "staging", false),
    ...bind("../../../apps/backend/prisma/migrations", "migrations"),
  ]);
  db = source.db;
  const pg = (...args) =>
    docker(["exec", source.id, "bash", "/tmp/probe.sh", ...args]);
  pg("migrate");
  await db.user.create({
    data: { id: owner, calendar: { create: { id: calendarId } } },
  });
  const session = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, owner, null, new Date()),
  );
  assert.equal(session.status, "issued");
  const [base] =
    await db.$queryRaw`SELECT system_identifier::text AS system, left(pg_walfile_name(pg_current_wal_insert_lsn()),8) AS timeline, floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS ms, pg_current_wal_flush_lsn()::text AS lsn FROM pg_control_system()`;
  const recoverableAtMs = Number(base.ms);
  await db.$executeRaw`UPDATE rpo_write_authority SET evidence_epoch=${epoch},evidence_sequence=1,evidence_recoverable_at_ms=${base.ms} WHERE singleton`;
  pg("backup");
  const custodyKey = createPublicKey(
    custody(
      ["init", epoch, base.system, base.timeline, "0"],
      operator.publicKey.export({ type: "spki", format: "pem" }),
    ),
  );
  const recoverableLsn = pg("seal", "agenda_anchor");
  const [baseManifestSha256, walChainSha256] = custody([
    "archive",
    recoverableLsn,
  ]).split(" ");
  const [clock] =
    await db.$queryRaw`SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS ms`;
  const observedAtMs = Number(clock.ms);
  const identity = {
    deploymentId: "agenda-local",
    databaseName: "agenda_test",
    systemIdentifier: base.system,
    timeline: parseInt(base.timeline, 16),
    repositoryId: "vault-" + epoch,
    issuer: "test",
    keyId: "test-key",
    epoch,
  };
  const payload = {
    policy: "agenda-rpo-local-v1",
    environment: "local-test",
    identity,
    generation: "0",
    sequence: "2",
    baseManifestSha256,
    walChainSha256,
    recoverableLsn,
    recoverableAtMs,
    observedAtMs,
    expiresAtMs: observedAtMs + 540000,
    restoreProofId: "agenda-" + epoch,
  };
  const message = JSON.stringify([
    payload.policy,
    payload.environment,
    ...Object.values(identity),
    ...Object.values(payload).slice(3),
  ]);
  const envelope = {
    payload,
    signature: signature(message, issuer.privateKey),
  };
  const previous = {
    epoch,
    generation: "0",
    sequence: "1",
    recoverableAtMs,
    recoverableLsn: base.lsn,
    digest: null,
  };
  const anchor = {
    policy: "agenda-rpo-local-custody-v2",
    previous,
    attestationDigest: sha(message),
  };
  const receipt = {
    payload: anchor,
    signature: custody(
      ["anchor"],
      JSON.stringify([
        anchor.policy,
        ...Object.values(previous),
        anchor.attestationDigest,
      ]),
    ),
  };
  const publication = {
    envelope,
    receipt,
    custodyKey,
    trust: { identity, publicKey: issuer.publicKey },
  };
  assert.equal(
    await db.$transaction((tx) => recordLocalRpoEvidence(tx, publication)),
    true,
  );
  assert.equal(await db.$transaction(holdRpoWriteAuthority), false);
  console.log("AGENDA_CUSTODY_READY", platform);
  const read = (gid) => {
    const [message, signature, ack, proof] = custody(["read", gid])
      .split(/\r?\n/)
      .map((v) => Buffer.from(v, "base64").toString());
    return {
      decision: { message, signature },
      custody: { message: ack, signature: proof },
      recoverableAtMs: Number(ack.split("\n")[2]),
      publishedAtMs: Number(ack.split("\n")[3]),
    };
  };
  const confirmed = [];
  let deniedWrite,
    rejectionObserved = false,
    corruptNext = false;
  let rejectNext = false,
    revocation,
    compete = false;
  async function revokeWhilePending() {
    let identify;
    const started = new Promise((resolve) => {
      identify = resolve;
    });
    revocation = db.$transaction(
      async (tx) => {
        const [process] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        identify(process.pid);
        await revokeRpoWriteAuthority(tx);
      },
      { timeout: 30000 },
    );
    const pid = await started;
    for (let n = 0; n < 100; n++) {
      const [row] =
        await db.$queryRaw`SELECT 0=ANY(pg_blocking_pids(${pid}::int)) AS blocked`;
      if (row.blocked) return;
      await pause(20);
    }
    assert.fail("Expected revoker blocked by prepared transaction");
  }
  const decisionKey = operator.publicKey;
  const coordinator = {
    ...publication,
    decisionKey,
    async publish(write) {
      const before = await snapshot();
      if (!confirmed.length) assert.deepEqual(before, []);
      pg("seal", write.gid);
      const [manifest, archiveDigest] = custody([
        "archive",
        write.preparedLsn,
        write.xid,
        write.gid,
      ]).split(" ");
      assert.equal(manifest, baseManifestSha256);
      const message = [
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
      const sig = signature(message, operator.privateKey);
      const outcome = custody(
        [
          ...(compete ? ["race", order] : ["decide"]),
          sig,
          String(recoverableAtMs),
        ],
        message,
      );
      if (compete) await revokeWhilePending();
      if (rejectNext) {
        assert.equal(outcome, "revoked");
        rejectionObserved = true;
        deniedWrite = write;
        return { archiveDigest, receipt: null };
      }
      assert.equal(outcome, "");
      const receipt = read(write.gid);
      assert.deepEqual(await snapshot(), before);
      confirmed.push({ ...write, archiveDigest });
      if (corruptNext)
        return {
          archiveDigest,
          receipt: {
            ...receipt,
            custody: { ...receipt.custody, signature: "A".repeat(86) },
          },
        };
      return { archiveDigest, receipt };
    },
  };
  const guarded = localAgendaClient(db, coordinator);
  const post = await listen(guarded, session.accessToken);
  const details = {
    title: "Prueba local",
    reason: "Ensayo",
    place: "Local",
    modality: "VIRTUAL",
    priority: "NORMAL",
    visibility: "SHARED",
    timeZone: "UTC",
    startsAt: new Date(Date.now() + 86400000).toISOString(),
  };
  const creation = { ...details, calendarId, requestKey: randomUUID() };
  const { id } = await post("/", 201, creation);
  await post("/", 404, { ...creation, calendarId: randomUUID() });
  assert.equal(confirmed.length, 1);
  corruptNext = true;
  await post("/", 503, creation);
  corruptNext = false;
  const interrupted = confirmed.at(-1);
  assert.equal(confirmed.length, 2);
  assert.deepEqual(
    await db.$queryRaw`SELECT gid, transaction::text AS xid FROM pg_prepared_xacts`,
    [{ gid: interrupted.gid, xid: interrupted.xid }],
  );
  const authentic = read(interrupted.gid);
  assert(
    verifyLocalRpoWriteConfirmation(authentic, {
      expected: interrupted,
      decisionKey,
      custodyKey,
      serverTimeMs: authentic.publishedAtMs,
    }),
  );
  assert.match(interrupted.gid, /^agenda-[0-9a-f-]{36}$/);
  await db.$executeRawUnsafe("COMMIT PREPARED '" + interrupted.gid + "'");
  assert.deepEqual(await post("/", 200, creation), { id });
  await post("/", 409, { ...creation, title: "Conflicto" });
  assert.equal(confirmed.length, 3);
  const edit = {
    ...details,
    title: "Actualizada",
    requestKey: randomUUID(),
    baseVersion: 1,
  };
  assert.deepEqual(await post("/" + id + "/edit", 200, edit), { version: 2 });
  console.log("AGENDA_HTTP_CREATE_EDIT", platform);

  const priorDecisions = confirmed.length;
  let verifyAgenda;
  if (process.argv[4] === "agenda" || process.env.VITEST) {
    const { exerciseAgenda } =
      await import("../../../apps/backend/tests/agenda-protected.fixture.ts");
    verifyAgenda = await exerciseAgenda(db, guarded, post, id);
  }
  let verifySeries;
  if (process.argv[4] === "series" || process.env.VITEST) {
    const { exerciseSeries } =
      await import("../../../apps/backend/tests/civil-series.fixture.ts");
    verifySeries = await exerciseSeries(db, post);
  }
  const agendaDecisions = confirmed.length - priorDecisions;
  const assistant = randomUUID(),
    reminder = randomUUID();
  await db.user.create({ data: { id: assistant } });
  await db.$executeRaw`INSERT INTO owner_assistant_links(id,owner_id,assistant_id,status,revision) VALUES (${randomUUID()}::uuid,${owner}::uuid,${assistant}::uuid,'ACTIVE',1)`;
  await db.$executeRaw`INSERT INTO appointment_assignments(id,appointment_id,owner_id,assignee_id,link_revision,created_at) VALUES (${randomUUID()}::uuid,${id}::uuid,${owner}::uuid,${assistant}::uuid,1,clock_timestamp())`;
  await db.$executeRaw`INSERT INTO appointment_acknowledgments(assignment_id,revision,created_at,acknowledged_at) SELECT id,2,current_timestamp,current_timestamp FROM appointment_assignments WHERE appointment_id=${id}::uuid`;
  await db.$executeRaw`INSERT INTO scheduled_reminders(id,owner_id,appointment_id,revision,recipient_id,due_at,created_at) VALUES (${reminder}::uuid,${owner}::uuid,${id}::uuid,1,${assistant}::uuid,clock_timestamp()+interval '2 hours',clock_timestamp())`;
  await db.$executeRaw`INSERT INTO reminder_outbox(id,reminder_id,created_at) VALUES (${reminder}::uuid,${reminder}::uuid,clock_timestamp())`;
  const preview = await post("/" + id + "/deletion-preview", 200);
  assert.equal(preview.assignments.length, 1);
  assert.deepEqual(
    await post("/" + id + "/delete", 200, {
      requestKey: randomUUID(),
      baseVersion: 2,
      confirmed: true,
      impactToken: preview.impactToken,
    }),
    { version: 3 },
  );
  await post("/" + id, 404);
  compete = order === "after";
  assert.deepEqual(
    await post("/" + id + "/restore", 200, {
      requestKey: randomUUID(),
      baseVersion: 3,
      confirmed: true,
    }),
    { version: 4 },
  );
  const expected = await snapshot();
  assert.deepEqual(expected, [
    {
      id,
      title: "Actualizada",
      version: 4,
      visible: true,
      requests: 1,
      receipts: ["EDIT", "DELETE", "RESTORE"],
      revisions: ["CREATE", "EDIT", "DELETE", "RESTORE"],
      audits: 4,
      removed: 1,
      active: 0,
      acknowledgments: [2],
      cancelled: 1,
    },
  ]);
  const original = await post("/" + id, 200);
  assert.equal(original.visibility, "PRIVATE");
  assert.equal(confirmed.length, 6 + agendaDecisions);
  const last = confirmed.at(-1);
  console.log("AGENDA_HTTP_RESTORED", platform);
  if (order === "before") {
    compete = true;
    rejectNext = true;
    await post("/", 503, {
      ...creation,
      requestKey: randomUUID(),
      startsAt: new Date(Date.now() + 172800000).toISOString(),
    });
    assert.deepEqual(await snapshot(), expected);
    assert(rejectionObserved);
    assert.deepEqual(await db.$queryRaw`SELECT gid FROM pg_prepared_xacts`, [
      { gid: deniedWrite.gid },
    ]);
    let secondEntered = false;
    await assert.rejects(
      runLocalRpoAgendaTransaction(db, coordinator, async () => {
        secondEntered = true;
      }),
      /protection unavailable/,
    );
    assert.equal(secondEntered, false);
    assert.deepEqual(await db.$queryRaw`SELECT gid FROM pg_prepared_xacts`, [
      { gid: deniedWrite.gid },
    ]);
    const rollback = [
      "agenda-abort-v1",
      epoch,
      base.system,
      base.timeline,
      "0",
      deniedWrite.gid,
      deniedWrite.xid,
      "",
    ].join("\n");
    const denial = custody(["abort", deniedWrite.gid, deniedWrite.xid]);
    assert(
      verify(
        null,
        Buffer.from(rollback),
        custodyKey,
        Buffer.from(denial, "base64url"),
      ),
    );
    assert.match(deniedWrite.gid, /^agenda-[0-9a-f-]{36}$/);
    await db.$executeRawUnsafe("ROLLBACK PREPARED '" + deniedWrite.gid + "'");
  }
  assert(revocation);
  await revocation;
  assert.deepEqual(
    await db.$queryRaw`SELECT generation,evidence_digest AS digest FROM rpo_write_authority`,
    [{ generation: 1n, digest: null }],
  );
  assert.deepEqual(await db.$queryRaw`SELECT gid FROM pg_prepared_xacts`, []);
  rejectNext = true;
  await post("/", 503, creation);
  assert.deepEqual(await snapshot(), expected);
  await close();
  await db.$disconnect();
  const incident = performance.now();
  const lastConfirmedAt = read(last.gid).publishedAtMs;
  const pointAgeMs = Date.now() - lastConfirmedAt;
  assert(pointAgeMs >= 0 && pointAgeMs < 3600000);
  remove("container", source.id);
  const [encoded, seal] = custody(["index"]).split(/\r?\n/);
  const index = Buffer.from(encoded, "base64");
  assert(verify(null, index, custodyKey, Buffer.from(seal, "base64url")));
  const entries = index.toString().trimEnd().split("\n");
  assert.deepEqual(
    entries,
    confirmed.map((item) => item.gid),
  );
  for (const gid of entries) {
    const write = confirmed.find((item) => item.gid === gid);
    const receipt = read(gid);
    assert(
      verifyLocalRpoWriteConfirmation(receipt, {
        expected: write,
        decisionKey,
        custodyKey,
        serverTimeMs: receipt.publishedAtMs,
      }),
    );
  }
  custody(["export", last.gid]);
  const recovered = await database(
    "restore",
    mount(destination, "vault"),
    last.gid,
  );
  db = recovered.db;
  assert.deepEqual(
    await db.$queryRaw`SELECT gid,transaction::text AS xid FROM pg_prepared_xacts`,
    [{ gid: last.gid, xid: last.xid }],
  );
  assert.equal((await snapshot())[0].version, 3);
  assert.equal((await snapshot())[0].visible, false);
  assert.match(last.gid, /^agenda-[0-9a-f-]{36}$/);
  await db.$executeRawUnsafe("COMMIT PREPARED '" + last.gid + "'");
  await db.$transaction(revokeRpoWriteAuthority);
  assert.deepEqual(await db.$queryRaw`SELECT gid FROM pg_prepared_xacts`, []);
  assert.deepEqual(await snapshot(), expected);
  if (verifyAgenda) await verifyAgenda(db);
  if (verifySeries) await verifySeries(db);
  const restored = await listen(db, session.accessToken);
  assert.deepEqual(await restored("/" + id, 200), original);
  await restored("/", 503, creation);
  assert.deepEqual(await snapshot(), expected);
  console.log(
    "AGENDA_PITR_PASS",
    platform,
    order,
    "point_age_ms=" + pointAgeMs,
    "confirmed_lost=0 revisions=4 receipts=3 removed=1 cancelled=1 replay=200 revoked=503 restored=200 elapsed_ms=" +
      Math.ceil(performance.now() - incident),
  );
} finally {
  await close();
  if (db) await db.$disconnect();
  for (const [kind, id] of resources.slice().reverse()) remove(kind, id);
}
