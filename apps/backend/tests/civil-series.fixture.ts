import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
type Http = (
  path: string,
  status: number,
  body: unknown,
  token?: string,
) => Promise<Record<string, unknown>>;

export async function exerciseSeries(db: PrismaClient, post: Http) {
  const ownerId = randomUUID(),
    calendarId = randomUUID();
  await db.user.create({
    data: { id: ownerId, calendar: { create: { id: calendarId } } },
  });
  const session = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, ownerId, null, new Date()),
  );
  assert(session.status === "issued");
  const url = "/api/v1/civil-series-drafts/";
  const year = new Date().getUTCFullYear() + 2;
  const startDate = year + "-01-31";
  const category = randomUUID(),
    customModalityId = randomUUID();
  await db.category.create({
    data: {
      id: category,
      ownerId,
      name: "Equipo",
      color: "#007788",
      createdAt: new Date(),
    },
  });
  await db.customModality.create({
    data: { id: customModalityId, ownerId, name: "Local" },
  });
  const draft = {
    template: {
      calendarId,
      requestKey: randomUUID(),
      title: "Equipo",
      reason: "Revisión",
      place: "Local",
      modality: "CUSTOM",
      customModalityId,
      categoryIds: [category],
      visibility: "PRIVATE",
      type: "ALL_DAY",
      startDate,
      endDate: year + "-02-02",
    },
    rule: {
      frequency: "MONTHLY",
      interval: 1,
      startDate,
      timeZone: "America/Mexico_City",
      end: { type: "COUNT", count: 5 },
    },
  };
  const { id } = await post(url, 201, draft, session.accessToken);
  assert.equal(typeof id, "string");
  const endpoint = url + id + "/series";
  const request = (status: number, body: unknown) =>
    post(endpoint, status, body, session.accessToken);
  const action = (operation: string, baseVersion: number) => ({
    operation,
    baseVersion,
    requestKey: randomUUID(),
    confirmed: true,
  });
  const window = { untilExclusive: year + "-07-01", limit: 3 };
  const activate = { ...action("ACTIVATE", 1), ...window };
  await post(endpoint, 404, activate);
  await request(400, { ...activate, limit: 1001 });
  await request(400, { ...activate, confirmed: false });
  await request(412, { ...activate, baseVersion: 2 });
  const preview = await request(409, activate);
  assert.equal(preview.code, "SERIES_CONFIRMATION_REQUIRED");
  assert.equal(preview.affected, 3);
  assert.equal(await db.civilAppointment.count({ where: { ownerId } }), 0);
  const collision = randomUUID();
  await db.civilAppointment.create({
    data: {
      id: collision,
      ownerId,
      calendarId,
      temporalType: "DATE_ONLY",
      startDate: new Date(startDate),
      title: "Cruce",
      reason: "Prueba",
      place: "Local",
      modality: "VIRTUAL",
      priority: "NORMAL",
      visibility: "PRIVATE",
      createdAt: new Date(),
    },
  });
  const fresh = await request(409, {
    ...activate,
    confirmationToken: preview.confirmationToken,
  });
  assert.equal(fresh.collisions, 1);
  assert.notEqual(fresh.confirmationToken, preview.confirmationToken);
  const apply = { ...activate, confirmationToken: fresh.confirmationToken };
  assert.deepEqual(await request(200, apply), { revision: 1 });
  assert.deepEqual(await request(200, apply), { revision: 1 });
  await request(409, { ...apply, limit: 2 });
  await request(409, { ...activate, requestKey: randomUUID() });
  // The original key may only replay activation. It cannot revive the draft.
  await post(url, 409, draft, session.accessToken);
  await post(url + id, 404, undefined, session.accessToken);
  await post(url + id + "/inspection", 404, undefined, session.accessToken);
  assert.deepEqual(
    await post(url + "list", 200, undefined, session.accessToken),
    { items: [], nextCursor: null },
  );
  await post(
    url + id + "/edit",
    404,
    { ...draft, requestKey: randomUUID(), baseVersion: 1 },
    session.accessToken,
  );
  await post(
    url + id + "/discard",
    404,
    { requestKey: randomUUID(), baseVersion: 1, confirmed: true },
    session.accessToken,
  );
  const rows = (client: PrismaClient) =>
    client.civilRecurrenceOccurrence.findMany({
      where: { ownerId },
      orderBy: { ordinal: "asc" },
      include: { appointment: true },
    });
  const initial = await rows(db);
  assert.equal(initial.length, 3);
  assert.equal(
    initial[1].nominalDate.toISOString().slice(0, 10),
    year + "-02-" + (year % 4 === 0 ? "29" : "28"),
  );
  assert.equal(
    initial[2].nominalDate.toISOString().slice(0, 10),
    year + "-03-31",
  );
  assert(
    initial.every(
      (r) => r.appointment.busy && r.appointment.visibility === "PRIVATE",
    ),
  );
  // Independent historical fixtures. Neither an already started occurrence
  // nor a completed one may be reopened by a whole-series change.
  const begun = new Date(Date.now() - 4 * 86400000);
  await db.civilAppointment.update({
    where: { id: initial[0].appointmentId },
    data: {
      startDate: begun,
      endDate: new Date(begun.getTime() + 2 * 86400000),
    },
  });
  await db.civilAppointment.update({
    where: { id: initial[1].appointmentId },
    data: { completedAt: new Date() },
  });
  async function confirm(
    body: Record<string, unknown>,
    revision: number,
    affected: number,
    preserved = 0,
  ) {
    const prompt = await request(409, body);
    assert.equal(prompt.code, "SERIES_CONFIRMATION_REQUIRED");
    assert.equal(prompt.affected, affected);
    assert.equal(prompt.preserved, preserved);
    const input = { ...body, confirmationToken: prompt.confirmationToken };
    assert.deepEqual(await request(200, input), { revision });
    return input;
  }
  const all = {
    ...action("EDIT", 1),
    scope: { kind: "ALL" },
    changes: { title: "Grupo" },
  };
  const edit = await confirm(all, 2, 1, 2);
  assert.deepEqual(await request(200, edit), { revision: 2 });
  await request(412, { ...all, requestKey: randomUUID() });
  await confirm({ ...action("EXTEND", 2), ...window }, 3, 2);
  await request(409, { ...action("EXTEND", 3), ...window });
  await confirm(
    {
      ...action("EDIT", 3),
      scope: { kind: "ONE", ordinal: 2 },
      changes: { title: "Excepción" },
    },
    4,
    1,
  );
  await confirm(
    {
      ...action("EDIT", 4),
      scope: { kind: "FROM", ordinal: 3 },
      changes: { title: "Futuras" },
    },
    5,
    2,
  );
  await request(409, {
    ...action("EDIT", 5),
    scope: { kind: "ONE", ordinal: 1 },
    changes: { title: "Reabrir" },
  });
  const single = {
    requestKey: randomUUID(),
    baseVersion: 3,
    confirmed: true,
    type: "ALL_DAY",
    busy: true,
    startDate: year + "-03-20",
    endDate: year + "-03-22",
  };
  const dates = "/civil/" + initial[2].appointmentId + "/dates";
  assert.deepEqual(await post(dates, 200, single, session.accessToken), {
    version: 4,
  });
  assert.deepEqual(await post(dates, 200, single, session.accessToken), {
    version: 4,
  });
  const spare = {
    ...draft,
    template: { ...draft.template, requestKey: randomUUID() },
  };
  const second = await post(url, 201, spare, session.accessToken);
  await post(
    url + second.id + "/edit",
    200,
    { ...spare, requestKey: randomUUID(), baseVersion: 1 },
    session.accessToken,
  );
  await post(
    url + second.id + "/discard",
    204,
    { requestKey: randomUUID(), confirmed: true, baseVersion: 2 },
    session.accessToken,
  );
  await post(
    url + second.id + "/series",
    404,
    { ...activate, requestKey: randomUUID(), baseVersion: 2 },
    session.accessToken,
  );
  const expected = await rows(db);
  assert.equal(
    expected[2].nominalDate.toISOString().slice(0, 10),
    year + "-03-31",
  );
  assert.equal(
    expected[2].appointment.startDate.toISOString().slice(0, 10),
    single.startDate,
  );
  assert(expected.every((r) => r.appointment.customModalityName === "Local"));
  assert.deepEqual(
    expected.map((r) => r.appointment.title),
    ["Equipo", "Equipo", "Excepción", "Futuras", "Futuras"],
  );
  assert.deepEqual(
    expected.map((r) => r.appointment.version),
    [1, 1, 4, 2, 2],
  );
  assert.deepEqual(
    expected.map((r) => r.sourceRevision),
    [1, 1, 4, 5, 5],
  );
  assert(expected[1].appointment.completedAt);
  async function verify(client: PrismaClient) {
    assert.deepEqual(await rows(client), expected);
    assert.equal(
      await client.civilRecurrenceRevision.count({ where: { ownerId } }),
      5,
    );
    assert.equal(
      await client.civilAppointmentRevision.count({ where: { ownerId } }),
      10,
    );
    assert.equal(
      await client.civilAppointmentCategoryRevision.count({
        where: { ownerId },
      }),
      10,
    );
    assert.equal(
      await client.civilAppointmentMutationReceipt.count({
        where: { ownerId },
      }),
      6,
    );
    console.log(
      "SERIES_VERIFIED revisions=5 occurrences=5 history=10 receipts=6",
    );
  }
  await verify(db);
  return verify;
}
