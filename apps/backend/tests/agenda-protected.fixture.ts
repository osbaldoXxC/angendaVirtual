import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import type { PrismaClient } from "@prisma/client";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { createCategory } from "../src/categories.js";
import { mutateCustomModality } from "../src/custom-modalities.js";

type Request = (
  path: string,
  status: number,
  body?: unknown,
  token?: string,
) => Promise<Record<string, unknown>>;
const versioned = (baseVersion: number) => ({
  requestKey: randomUUID(),
  baseVersion,
  confirmed: true,
});
const day = 86400000;

export async function exerciseAgenda(
  db: PrismaClient,
  scoped: PrismaClient,
  http: Request,
  foreignId: string,
) {
  const ownerId = randomUUID(),
    calendarId = randomUUID();
  await db.user.create({
    data: { id: ownerId, calendar: { create: { id: calendarId } } },
  });
  const issued = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, ownerId, null, new Date()),
  );
  assert(issued.status === "issued");
  const token = issued.accessToken;
  const request = (path: string, status: number, body?: unknown) =>
    http(path, status, body, token);
  const basics = {
    title: "Personal",
    reason: "Ensayo",
    place: "Local",
    modality: "VIRTUAL",
    priority: "NORMAL",
  };
  const now = Date.now();
  const create = (startsAt: Date) =>
    db.timedAppointment.create({
      data: {
        ...basics,
        ownerId,
        calendarId,
        timeZone: "UTC",
        visibility: "SHARED",
        id: randomUUID(),
        startsAt,
        createdAt: new Date(now - 10 * day),
      },
    });
  await request("/" + foreignId + "/delete", 404, versioned(2));
  await request("/" + foreignId + "/restore", 404, versioned(2));
  const past = await create(new Date(now - 4 * day));
  const completed = new Date(now - 3 * day);
  await db.timedAppointment.update({
    where: { id: past.id },
    data: { completedAt: completed, completionRevision: 1 },
  });
  const path = "/" + past.id;
  const extraneous = { overlapConfirmation: "e".repeat(64) };
  await request(path + "/delete", 400, { ...versioned(1), ...extraneous });
  await request(path + "/delete", 200, versioned(1));
  const list = await request("/deleted", 200);
  assert.deepEqual(
    (list.items as { id: string }[]).map((x) => x.id),
    [past.id],
  );
  await request(path + "/restore", 412, { ...versioned(2), ...extraneous });
  await request(path + "/restore", 200, versioned(2));
  const correction = {
    ...versioned(3),
    baseHistoricalRevision: 0,
    title: "Histórica",
    reason: "Corregido",
    place: "Local",
    justification: "Corrección del titular",
  };
  assert.deepEqual(
    await request(path + "/historical-corrections", 200, correction),
    { historicalRevision: 1 },
  );
  await request(path + "/historical-corrections", 412, {
    ...correction,
    requestKey: randomUUID(),
  });
  console.log("AGENDA_HISTORY_OK");

  const when = new Date(now + 4 * day);
  const target = await create(when);
  const collision = await create(when);
  await request("/" + target.id + "/delete", 200, versioned(1));
  const restore = "/" + target.id + "/restore",
    input = versioned(2);
  const conflict = await request(restore, 409, input);
  assert.equal(conflict.code, "OVERLAP_CONFIRMATION_REQUIRED");
  await db.timedAppointment.update({
    where: { id: collision.id },
    data: { version: 2 },
  });
  const changed = await request(restore, 409, {
    ...input,
    overlapConfirmation: conflict.confirmationToken,
  });
  assert.notEqual(changed.confirmationToken, conflict.confirmationToken);
  assert.deepEqual(
    await request(restore, 200, {
      ...input,
      overlapConfirmation: changed.confirmationToken,
    }),
    { version: 3 },
  );
  await request(restore, 409, input);
  console.log("AGENDA_COLLISION_OK");

  const expiring = await create(new Date(now + 6 * day));
  await db.timedAppointment.update({
    where: { id: expiring.id },
    data: { deletedAt: new Date(now - day), visibility: "PRIVATE" },
  });
  let waiting: Promise<unknown> | undefined;
  await db.$transaction(async (tx) => {
    const [locker] = await tx.$queryRaw<
      Array<{ pid: number }>
    >`SELECT pg_backend_pid() AS pid FROM timed_appointments WHERE id=${expiring.id}::uuid FOR UPDATE`;
    waiting = request("/" + expiring.id + "/restore", 503, versioned(1));
    void waiting.catch(() => undefined);
    let blocked = false;
    for (let i = 0; i < 80; i++) {
      const [row] = await db.$queryRaw<
        Array<{ waiting: boolean }>
      >`SELECT EXISTS(SELECT FROM pg_stat_activity WHERE ${locker.pid}::int=ANY(pg_blocking_pids(pid))) AS waiting`;
      if (row.waiting) {
        blocked = true;
        break;
      }
      await pause(15);
    }
    assert(
      blocked,
      "The restore must wait on the tombstone row before the retention deadline is moved",
    );
    await tx.timedAppointment.update({
      where: { id: expiring.id },
      data: { deletedAt: new Date(now - 90 * day) },
    });
  });
  await waiting;
  assert.equal(
    (
      await db.timedAppointment.findUniqueOrThrow({
        where: { id: expiring.id },
      })
    ).version,
    1,
  );
  await request("/" + randomUUID() + "/restore", 404, versioned(1));
  console.log("AGENDA_RETENTION_LOCK_OK");

  const personal = await create(new Date(now + 8 * day));
  const preview = "/" + personal.id + "/privatization-preview",
    privatize = "/" + personal.id + "/privatize";
  const first = await request(preview, 200);
  const requester = randomUUID(),
    proposal = randomUUID();
  await db.user.create({ data: { id: requester } });
  await db.$executeRaw`INSERT INTO owner_assistant_links(id,owner_id,assistant_id,status,revision) VALUES (${randomUUID()}::uuid,${ownerId}::uuid,${requester}::uuid,'ACTIVE',1)`;
  await db.$executeRaw`INSERT INTO appointment_change_requests(id,owner_id,appointment_id,requester_id,link_revision,base_version,request_key,payload_digest,patch,status,created_at,expires_at)
 VALUES (${proposal}::uuid,${ownerId}::uuid,${personal.id}::uuid,${requester}::uuid,1,1,${randomUUID()}::uuid,repeat('a',64),'{}','PENDING',current_timestamp,current_timestamp+interval '168 hours')`;
  const stale = await request(privatize, 409, {
    ...versioned(1),
    impactToken: first.impactToken,
  });
  assert.equal(stale.code, "IMPACT_CHANGED");
  const fresh = await request(preview, 200);
  const confirmation = { ...versioned(1), impactToken: fresh.impactToken };
  await request(privatize, 200, confirmation);
  await request(privatize, 200, confirmation);
  await request("/" + personal.id + "/share", 200, versioned(2));
  console.log("AGENDA_PRIVACY_OK");

  const category = await createCategory(
    scoped,
    token,
    { requestKey: randomUUID(), name: "Trabajo", color: "#102030" },
    () => new Date(),
  );
  assert.equal(category.status, "created");
  const modality = await mutateCustomModality(
    scoped,
    token,
    null,
    null,
    "CREATE",
    { requestKey: randomUUID(), name: "Enlace local" },
    () => new Date(),
  );
  assert.equal(modality.status, "applied");
  const civil = {
    ...basics,
    calendarId,
    requestKey: randomUUID(),
    visibility: "PRIVATE",
    type: "DATE_ONLY",
    startDate: new Date(now + 20 * day).toISOString().slice(0, 10),
  };
  const { id } = await request("/civil", 201, civil);
  const civilPath = "/civil/" + id;
  await request(civilPath + "/edit", 200, {
    ...basics,
    ...versioned(1),
    title: "Laboral",
  });
  await request(civilPath + "/share", 200, versioned(2));
  await request(civilPath + "/delete", 400, { ...versioned(3), ...extraneous });
  await request(civilPath + "/delete", 200, versioned(3));
  await request(civilPath + "/restore", 412, {
    ...versioned(4),
    ...extraneous,
  });
  const otherCivil = { ...civil, requestKey: randomUUID() };
  await request("/civil", 201, otherCivil);
  const revive = versioned(4);
  const warning = await request(civilPath + "/restore", 409, revive);
  assert.equal(warning.code, "OVERLAP_CONFIRMATION_REQUIRED");
  await request(civilPath + "/restore", 200, {
    ...revive,
    overlapConfirmation: warning.confirmationToken,
  });
  const old = await request("/civil", 201, {
    ...civil,
    requestKey: randomUUID(),
    startDate: new Date(now - 4 * day).toISOString().slice(0, 10),
  });
  await request("/civil/" + old.id + "/historical-corrections", 200, {
    ...correction,
    ...versioned(1),
  });
  console.log("AGENDA_CIVIL_OK");

  async function verify(database: PrismaClient) {
    const history = await database.timedAppointment.findUniqueOrThrow({
      where: { id: past.id },
    });
    assert.equal(history.completedAt?.getTime(), completed.getTime());
    assert.equal(history.completionRevision, 1);
    assert.equal(history.historicalRevision, 1);
    assert.equal(history.visibility, "PRIVATE");
    assert.equal(history.title, "Histórica");
    const [row] = await database.$queryRaw<
      Array<{ status: string; actor: string; audits: number }>
    >`SELECT r.status,r.resolved_by::text AS actor,
    (SELECT count(*)::int FROM appointment_change_request_audit a WHERE a.request_id=r.id AND a.actor_id=r.owner_id AND a.operation='CANCEL_PRIVACY') AS audits
    FROM appointment_change_requests r WHERE r.id=${proposal}::uuid`;
    assert.deepEqual(row, {
      status: "CANCELLED_PRIVACY",
      actor: ownerId,
      audits: 1,
    });
    const [restored] = await database.$queryRaw<
      Array<{ visibility: string; version: number; deleted_at: Date | null }>
    >`SELECT visibility,version,deleted_at FROM civil_appointments WHERE id=${id}::uuid`;
    assert.deepEqual(restored, {
      visibility: "PRIVATE",
      version: 5,
      deleted_at: null,
    });
    const [audit] = await database.$queryRaw<
      Array<{ n: number }>
    >`SELECT count(*)::int AS n FROM timed_appointment_historical_corrections WHERE appointment_id=${past.id}::uuid AND actor_id=${ownerId}::uuid`;
    assert.equal(audit.n, 1);
  }
  await verify(db);
  return verify;
}
