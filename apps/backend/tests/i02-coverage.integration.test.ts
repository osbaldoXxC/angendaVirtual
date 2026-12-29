import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { PrismaClient } from "@prisma/client";
import { expect, it } from "vitest";
import { createApplicationHttpApp } from "../src/application-http.js";
import { operateCivilSeries } from "../src/civil-series-operations.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { hashPasswordBytes } from "../src/password-hash.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "I02 confirms civil series activation, extension and a single-occurrence edit",
  async () => {
    await withSyntheticCustody(async (db) => {
      const ownerId = randomUUID();
      const calendarId = randomUUID();
      const id = randomUUID();
      const clock = () => new Date("2027-12-01T12:00:00.000Z");
      const title = "Serie civil ficticia";
      try {
        const session = await db.$transaction(async (tx) => {
          await tx.calendar.create({
            data: { id: calendarId, owner: { create: { id: ownerId } } },
          });
          return issueAuthenticatedSession(tx, ownerId, null, clock());
        });
        if (session.status !== "issued")
          throw new Error("Synthetic session required");
        await db.civilSeriesDraft.create({
          data: {
            id,
            ownerId,
            calendarId,
            createdAt: clock(),
            requestKey: randomUUID(),
            payloadDigest: "0".repeat(64),
            template: {
              calendarId,
              requestKey: randomUUID(),
              type: "ALL_DAY",
              startDate: "2028-01-31",
              endDate: "2028-02-02",
              title,
              reason: "Ensayo",
              place: "Local",
              modality: "VIRTUAL",
              visibility: "PRIVATE",
              busy: true,
            },
            rule: {
              startDate: "2028-01-31",
              timeZone: "UTC",
              frequency: "MONTHLY",
              interval: 1,
              end: { type: "COUNT", count: 3 },
            },
          },
        });
        const run = (payload: object) =>
          operateCivilSeries(db, session.accessToken, id, payload, clock);
        const confirm = async (
          payload: object,
          affected: number,
          revision: number,
        ) => {
          const preview = await run(payload);
          expect(preview).toMatchObject({
            status: "overlap",
            affected,
            collisions: 0,
          });
          if (preview.status !== "overlap")
            throw new Error("Expected a fresh preview");
          const confirmed = {
            ...payload,
            confirmationToken: preview.confirmationToken,
          };
          await expect(run(confirmed)).resolves.toEqual({
            status: "applied",
            revision,
          });
          await expect(run(confirmed)).resolves.toEqual({
            status: "replayed",
            revision,
          });
          return confirmed;
        };
        const activation = {
          operation: "ACTIVATE",
          requestKey: randomUUID(),
          confirmed: true,
          baseVersion: 1,
          untilExclusive: "2028-02-15",
          limit: 5,
        };
        await expect(run({ ...activation, confirmed: false })).resolves.toEqual(
          { status: "invalid" },
        );
        const confirmed = await confirm(activation, 1, 1);
        await expect(run({ ...confirmed, limit: 4 })).resolves.toEqual({
          status: "idempotency-conflict",
        });
        const extend = {
          operation: "EXTEND",
          requestKey: randomUUID(),
          confirmed: true,
          baseVersion: 1,
          untilExclusive: "2028-04-15",
          limit: 5,
        };
        await confirm(extend, 2, 2);
        const editedTitle = "Segunda ocurrencia editada";
        const edit = {
          operation: "EDIT",
          requestKey: randomUUID(),
          confirmed: true,
          baseVersion: 2,
          scope: { kind: "ONE", ordinal: 1 },
          changes: { title: editedTitle },
        };
        await expect(run({ ...edit, baseVersion: 1 })).resolves.toEqual({
          status: "version-conflict",
        });
        await confirm(edit, 1, 3);
        const occurrences = await db.civilRecurrenceOccurrence.findMany({
          where: { seriesId: id, ownerId },
          orderBy: { ordinal: "asc" },
          select: {
            ordinal: true,
            sourceRevision: true,
            nominalDate: true,
            appointment: { select: { title: true, version: true } },
          },
        });
        expect(occurrences).toEqual([
          {
            ordinal: 0,
            sourceRevision: 1,
            nominalDate: new Date("2028-01-31"),
            appointment: { title, version: 1 },
          },
          {
            ordinal: 1,
            sourceRevision: 3,
            nominalDate: new Date("2028-02-29"),
            appointment: { title: editedTitle, version: 2 },
          },
          {
            ordinal: 2,
            sourceRevision: 2,
            nominalDate: new Date("2028-03-31"),
            appointment: { title, version: 1 },
          },
        ]);
        await expect(
          db.civilAppointmentRevision.count({
            where: { ownerId, operation: "EDIT" },
          }),
        ).resolves.toBe(1);

        let now = new Date("2028-02-28T23:59:00.000Z");
        const currentSession = await db.$transaction((tx) =>
          issueAuthenticatedSession(tx, ownerId, null, now),
        );
        if (currentSession.status !== "issued")
          throw new Error("Synthetic session required at date boundary");
        const runAtBoundary = (payload: object) =>
          operateCivilSeries(
            db,
            currentSession.accessToken,
            id,
            payload,
            () => now,
          );
        const editRemaining = {
          ...edit,
          requestKey: randomUUID(),
          baseVersion: 3,
          scope: { kind: "FROM", ordinal: 1 },
          changes: { place: "Sala de ensayo actualizada" },
        };
        const beforeMidnight = await runAtBoundary(editRemaining);
        expect(beforeMidnight).toMatchObject({
          status: "overlap",
          affected: 2,
          preserved: 0,
          first: 1,
        });
        if (beforeMidnight.status !== "overlap")
          throw new Error("Expected a preview before midnight");
        now = new Date("2028-02-29T00:01:00.000Z");
        const afterMidnight = await runAtBoundary({
          ...editRemaining,
          confirmationToken: beforeMidnight.confirmationToken,
        });
        expect(afterMidnight).toMatchObject({
          status: "overlap",
          affected: 1,
          preserved: 1,
          first: 2,
        });
        if (afterMidnight.status !== "overlap")
          throw new Error("Expected a fresh preview after midnight");
        expect(afterMidnight.confirmationToken).not.toBe(
          beforeMidnight.confirmationToken,
        );
        const listPlaces = () =>
          db.civilRecurrenceOccurrence.findMany({
            where: { seriesId: id, ownerId },
            orderBy: { ordinal: "asc" },
            select: {
              ordinal: true,
              sourceRevision: true,
              appointment: {
                select: { place: true, version: true },
              },
            },
          });
        const before = await listPlaces();
        expect(before.map((row) => row.appointment.place)).toEqual([
          "Local",
          "Local",
          "Local",
        ]);
        await expect(
          runAtBoundary({
            ...editRemaining,
            confirmationToken: afterMidnight.confirmationToken,
          }),
        ).resolves.toEqual({ status: "applied", revision: 4 });
        expect(await listPlaces()).toEqual([
          before[0],
          before[1],
          {
            ordinal: 2,
            sourceRevision: 4,
            appointment: {
              place: editRemaining.changes.place,
              version: 2,
            },
          },
        ]);
      } finally {
        await db.$transaction([
          db.civilRecurrenceOccurrence.deleteMany({ where: { ownerId } }),
          db.civilRecurrenceRevision.deleteMany({ where: { ownerId } }),
          db.civilRecurrenceSeries.deleteMany({ where: { ownerId } }),
          db.civilAppointmentMutationReceipt.deleteMany({ where: { ownerId } }),
          db.civilAppointmentRevision.deleteMany({ where: { ownerId } }),
          db.civilAppointmentCategorySet.deleteMany({ where: { ownerId } }),
          db.civilAppointment.deleteMany({ where: { ownerId } }),
          db.civilSeriesDraft.deleteMany({ where: { ownerId } }),
          db.refreshToken.deleteMany({
            where: { session: { userId: ownerId } },
          }),
          db.authSession.deleteMany({ where: { userId: ownerId } }),
          db.calendar.deleteMany({ where: { ownerId } }),
          db.user.deleteMany({ where: { id: ownerId } }),
        ]);
      }
    });
  },
);

async function verifyInitialReminders(
  db: PrismaClient,
  base: string,
  request: (path: string, input?: object) => Promise<Response>,
  foreignHeaders: Record<string, string>,
  appointment: { id: string; ownerId: string; startsAt: Date; title: string },
) {
  const reminders = base + "/api/v1/reminders";
  const initial = reminders + "/initial";
  const mine = reminders + "/mine";
  const detail = reminders + "/appointment/" + appointment.id;
  const recipients = [appointment.ownerId];
  const offsets = [60_000, 120_000];
  const input = {
    appointmentId: appointment.id,
    requestKey: randomUUID(),
    revision: 4,
    recipientIds: recipients,
    observedRecipientIds: recipients,
    customOffsetMs: offsets,
    confirmed: true,
  };
  await expect(
    request(initial, { ...input, revision: 3 }),
  ).resolves.toMatchObject({ status: 412 });
  await expect(
    request(initial, { ...input, confirmed: false }),
  ).resolves.toMatchObject({ status: 400 });
  for (const customOffsetMs of [offsets, [...offsets].reverse()]) {
    const response = await request(initial, { ...input, customOffsetMs });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "scheduled" });
  }
  const conflicts = [
    [{ ...input, customOffsetMs: [60_000] }, "IDEMPOTENCY_CONFLICT"],
    [{ ...input, requestKey: randomUUID() }, "ALREADY_CONFIGURED"],
  ] as const;
  for (const [payload, code] of conflicts) {
    const response = await request(initial, payload);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code });
  }
  const listed = await request(mine);
  expect(listed.status).toBe(200);
  const { items, nextCursor } = (await listed.json()) as {
    items: {
      id: string;
      dueAt: string;
      title: string;
      startsAt: string;
      appointmentId: string;
      revision: number;
    }[];
    nextCursor: string | null;
  };
  expect(items).toEqual(
    expect.arrayContaining(
      offsets.map((offset) => ({
        id: expect.any(String),
        title: appointment.title,
        startsAt: appointment.startsAt.toISOString(),
        dueAt: new Date(appointment.startsAt.getTime() - offset).toISOString(),
        appointmentId: appointment.id,
        revision: 4,
      })),
    ),
  );
  expect(items).toHaveLength(2);
  expect(nextCursor).toBeNull();
  const stored = await db.scheduledReminder.findMany({
    where: { appointmentId: appointment.id },
    orderBy: { id: "asc" },
    include: { outbox: true },
  });
  expect(stored).toMatchObject(
    items.map(({ id }) => ({
      id,
      processedAt: null,
      outbox: { dispatchedAt: null, deliveryAttemptedAt: null },
    })),
  );
  const summary = await request(detail);
  expect(summary.status).toBe(200);
  expect(await summary.json()).toMatchObject({
    items: items.map(({ id, dueAt }) => ({
      id,
      recipientId: appointment.ownerId,
      dueAt,
      revision: 4,
      processedAt: null,
    })),
  });
  await expect(
    fetch(detail, { headers: foreignHeaders }),
  ).resolves.toMatchObject({
    status: 404,
  });
  await expect(
    fetch(mine + "/page/" + items[0].id, { headers: foreignHeaders }),
  ).resolves.toMatchObject({ status: 400 });
  await expect(
    request(reminders + "/cancel", { reminderId: items[0].id }),
  ).resolves.toMatchObject({ status: 204 });
  await expect(
    db.reminderOutbox.findUnique({ where: { reminderId: items[0].id } }),
  ).resolves.toMatchObject({
    cancelledAt: expect.any(Date),
    dispatchedAt: null,
  });
  const afterCancel = await request(mine);
  expect(afterCancel.status).toBe(200);
  expect(await afterCancel.json()).toEqual({
    items: [items[1]],
    nextCursor: null,
  });
  const history = detail + "/history";
  const historyPage = await request(history);
  expect(historyPage.status).toBe(200);
  const cancelled = await db.scheduledReminder.findUniqueOrThrow({
    where: { id: items[0].id },
  });
  expect(cancelled.cancelledAt).toBeInstanceOf(Date);
  expect(await historyPage.json()).toEqual({
    items: [
      {
        id: items[0].id,
        recipientId: appointment.ownerId,
        dueAt: items[0].dueAt,
        revision: items[0].revision,
        cancelledAt: cancelled.cancelledAt?.toISOString(),
        processedAt: null,
      },
    ],
    nextCursor: null,
  });
  const afterHistoryItem = await request(history + "/page/" + items[0].id);
  expect(afterHistoryItem.status).toBe(200);
  expect(await afterHistoryItem.json()).toEqual({
    items: [],
    nextCursor: null,
  });
  await expect(
    request(history + "/page/" + items[1].id),
  ).resolves.toMatchObject({ status: 400 });
  await expect(
    fetch(history, { headers: foreignHeaders }),
  ).resolves.toMatchObject({ status: 404 });
}

async function verifyAssignmentReminderDecision(
  db: PrismaClient,
  base: string,
  request: (path: string, input?: object) => Promise<Response>,
  assistantHeaders: Record<string, string>,
  assignment: { appointmentId: string; ownerId: string; assigneeId: string },
) {
  const reminders = base + "/api/v1/reminders";
  const detail = reminders + "/appointment/" + assignment.appointmentId;
  const pendingPath = detail + "/pending-assignment-confirmations";
  const pending = await request(pendingPath);
  expect(pending.status).toBe(200);
  const decision = await db.appointmentAssignment.findFirstOrThrow({
    where: assignment,
  });
  expect(await pending.json()).toEqual({
    revision: 3,
    items: [
      {
        assignmentId: decision.id,
        assigneeId: assignment.assigneeId,
        reminders: [],
      },
    ],
  });
  const recipients = await request(detail + "/recipients");
  expect(recipients.status).toBe(200);
  expect(await recipients.json()).toEqual({
    ownerId: assignment.ownerId,
    revision: 3,
    items: [{ id: decision.id, assigneeId: assignment.assigneeId }],
    nextCursor: null,
  });
  await expect(
    fetch(pendingPath, { headers: assistantHeaders }),
  ).resolves.toMatchObject({ status: 404 });

  const confirmPath = reminders + "/confirm-assignment";
  const input = {
    requestKey: randomUUID(),
    assignmentId: decision.id,
    revision: 3,
    mode: "NONE",
    customOffsetMs: [],
    confirmed: true,
  };
  await expect(
    fetch(confirmPath, {
      method: "POST",
      headers: {
        ...assistantHeaders,
        "Content-Type": "application/json",
        "X-Agenda-CSRF": "1",
      },
      body: JSON.stringify(input),
    }),
  ).resolves.toMatchObject({ status: 404 });
  await expect(
    request(confirmPath, { ...input, revision: 2 }),
  ).resolves.toMatchObject({ status: 412 });
  await expect(
    request(confirmPath, { ...input, confirmed: false }),
  ).resolves.toMatchObject({ status: 400 });
  for (let attempt = 0; attempt < 2; attempt++) {
    const confirmed = await request(confirmPath, input);
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toEqual({ status: "without-reminders" });
  }
  const configured = await request(confirmPath, {
    ...input,
    requestKey: randomUUID(),
  });
  expect(configured.status).toBe(409);
  expect(await configured.json()).toEqual({ code: "ALREADY_CONFIGURED" });
  const conflicting = await request(confirmPath, {
    ...input,
    mode: "CONFIGURE",
    customOffsetMs: [60_000],
  });
  expect(conflicting.status).toBe(409);
  expect(await conflicting.json()).toEqual({ code: "IDEMPOTENCY_CONFLICT" });
  const resolved = await request(pendingPath);
  expect(resolved.status).toBe(200);
  expect(await resolved.json()).toEqual({ revision: 3, items: [] });
  expect(
    await db.scheduledReminder.count({
      where: { appointmentId: assignment.appointmentId },
    }),
  ).toBe(0);
}

async function verifySharedCivilAgenda({
  db,
  base,
  ownerId,
  calendarId,
  linkId,
  createdAt,
  ownerHeaders,
  assistantHeaders,
}: {
  db: PrismaClient;
  base: string;
  ownerId: string;
  calendarId: string;
  linkId: string;
  createdAt: Date;
  ownerHeaders: Record<string, string>;
  assistantHeaders: Record<string, string>;
}) {
  const shared = base + `/api/v1/shared-agendas/${ownerId}/civil`;
  const firstDate = "2040-06-10";
  const exclusiveEnd = "2040-06-13";
  const listPath = `${shared}/${firstDate}/${exclusiveEnd}`;
  const itemPath = (id: string) => `${shared}/item/${id}`;
  const date = (value: string) => new Date(value + "T00:00:00Z");
  const defaults = {
    ownerId,
    calendarId,
    createdAt,
    temporalType: "DATE_ONLY",
    title: "Cita civil compartida I02",
    reason: "Ensayo sintético",
    place: "Local",
    address: "Dirección ficticia I02",
    modality: "IN_PERSON",
    priority: "NORMAL",
    visibility: "SHARED",
    startDate: date(firstDate),
  };
  const ids = Array.from({ length: 51 }, () => randomUUID()).sort();
  const allDay = {
    ...defaults,
    id: ids[0],
    temporalType: "ALL_DAY",
    startDate: date("2040-06-09"),
    endDate: date("2040-06-11"),
    busy: true,
  };
  const hidden = [
    { ...defaults, id: randomUUID(), visibility: "PRIVATE" },
    { ...defaults, id: randomUUID(), deletedAt: createdAt },
    { ...defaults, id: randomUUID(), startDate: date(exclusiveEnd) },
    { ...allDay, id: randomUUID(), endDate: date(firstDate) },
  ];
  await db.civilAppointment.createMany({
    data: [
      allDay,
      ...ids.slice(1).map((id) => ({ ...defaults, id })),
      ...hidden,
    ],
  });

  const getShared = (path: string, headers = assistantHeaders) =>
    fetch(path, { headers });
  const first = await getShared(listPath);
  expect(first.status).toBe(200);
  expect(await first.json()).toMatchObject({
    items: ids.slice(0, 50).map((id) => ({ id })),
    nextCursor: ids[49],
  });
  const second = await getShared(`${listPath}/${ids[49]}`);
  expect(second.status).toBe(200);
  expect(await second.json()).toMatchObject({
    items: [{ id: ids[50], type: "DATE_ONLY", startDate: firstDate }],
    nextCursor: null,
  });
  const detail = await getShared(itemPath(allDay.id));
  expect(detail.status).toBe(200);
  expect(await detail.json()).toMatchObject({
    id: allDay.id,
    type: "ALL_DAY",
    startDate: "2040-06-09",
    endDate: "2040-06-11",
    busy: true,
  });
  const dateOnly = await getShared(itemPath(ids[50]));
  expect(dateOnly.status).toBe(200);
  const dateOnlyBody = await dateOnly.json();
  expect(dateOnlyBody).toMatchObject({
    type: "DATE_ONLY",
    startDate: firstDate,
  });
  expect(dateOnlyBody).not.toHaveProperty("endDate");
  expect(dateOnlyBody).not.toHaveProperty("busy");
  for (const excluded of hidden) {
    await expect(
      getShared(`${listPath}/${excluded.id}`),
    ).resolves.toMatchObject({
      status: 400,
    });
  }
  for (const excluded of hidden.slice(0, 2)) {
    await expect(getShared(itemPath(excluded.id))).resolves.toMatchObject({
      status: 404,
    });
  }
  await expect(
    getShared(`${shared}/${exclusiveEnd}/${firstDate}`),
  ).resolves.toMatchObject({ status: 400 });
  await expect(getShared(itemPath("invalid"))).resolves.toMatchObject({
    status: 400,
  });
  for (const path of [listPath, itemPath(allDay.id)]) {
    await expect(
      getShared(path, { Origin: assistantHeaders.Origin }),
    ).resolves.toMatchObject({ status: 401 });
    await expect(getShared(path, ownerHeaders)).resolves.toMatchObject({
      status: 404,
    });
  }
  await db.ownerAssistantLink.update({
    where: { id: linkId },
    data: { status: "REVOKED", revision: { increment: 1 } },
  });
  for (const path of [listPath, itemPath(allDay.id)])
    await expect(getShared(path)).resolves.toMatchObject({ status: 404 });
}

async function verifyCategoryHistory(
  request: (path: string, input?: object) => Promise<Response>,
  categories: string,
  appointmentId: string,
) {
  const first = {
    requestKey: randomUUID(),
    name: "Categoría de archivo I02",
    color: "#346EA8",
  };
  const created = await request(categories + "/", first);
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const editPath = categories + "/" + id + "/edit";
  const edit = {
    requestKey: randomUUID(),
    baseVersion: 1,
    confirmed: true,
    name: "Categoría revisada I02",
    color: "#145A32",
  };
  await expect(
    request(categories + "/", { ...first, requestKey: randomUUID() }),
  ).resolves.toMatchObject({ status: 409 });
  for (let attempt = 0; attempt < 2; attempt++) {
    const edited = await request(editPath, edit);
    expect(edited.status).toBe(200);
    expect(await edited.json()).toEqual({ version: 2 });
  }
  const alteredReplay = await request(editPath, {
    ...edit,
    color: first.color,
  });
  expect(alteredReplay.status).toBe(409);
  expect(await alteredReplay.json()).toEqual({ code: "IDEMPOTENCY_CONFLICT" });
  await expect(
    request(editPath, { ...edit, requestKey: randomUUID() }),
  ).resolves.toMatchObject({ status: 412 });

  const path = categories + "/appointments/" + appointmentId;
  const attach = {
    requestKey: randomUUID(),
    baseVersion: 1,
    categoryIds: [id],
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const attached = await request(path, attach);
    expect(attached.status).toBe(200);
    expect(await attached.json()).toEqual({ version: 2 });
  }
  const view = await request(path);
  expect(view.status).toBe(200);
  expect(await view.json()).toEqual({
    version: 2,
    items: [{ id, name: edit.name, color: edit.color, retired: false }],
  });
  const linked = {
    ...edit,
    requestKey: randomUUID(),
    baseVersion: 2,
    name: first.name,
  };
  await expect(request(editPath, linked)).resolves.toMatchObject({
    status: 503,
  });
  const retire = { requestKey: randomUUID(), baseVersion: 2, confirmed: true };
  const retirePath = categories + "/" + id + "/retire";
  await expect(request(retirePath, retire)).resolves.toMatchObject({
    status: 503,
  });
  const detach = await request(path, {
    requestKey: randomUUID(),
    baseVersion: 2,
    categoryIds: [],
  });
  expect(detach.status).toBe(200);
  expect(await detach.json()).toEqual({ version: 3 });
  await expect(request(editPath, linked)).resolves.toMatchObject({
    status: 503,
  });
  const retired = await request(retirePath, retire);
  expect(retired.status).toBe(200);
  expect(await retired.json()).toEqual({ version: 3 });
  const empty = await request(path);
  expect(empty.status).toBe(200);
  expect(await empty.json()).toEqual({ version: 3, items: [] });
}

async function verifyCivilDraft(
  request: (path: string, input?: object) => Promise<Response>,
  foreignRead: (path: string) => Promise<Response>,
  drafts: string,
  calendarId: string,
  foreignCalendarId: string,
) {
  const template = {
    calendarId,
    requestKey: randomUUID(),
    type: "ALL_DAY",
    startDate: "2028-01-31",
    endDate: "2028-02-02",
    title: "Serie mensual sintética",
    reason: "Ensayo",
    place: "Local",
    modality: "VIRTUAL",
    visibility: "PRIVATE",
    busy: true,
  };
  const rule = {
    startDate: template.startDate,
    frequency: "MONTHLY",
    interval: 1,
    end: { type: "COUNT", count: 3 },
  };
  const input = { template, rule };
  await expect(
    request(drafts + "/", {
      ...input,
      template: { ...template, calendarId: foreignCalendarId },
    }),
  ).resolves.toMatchObject({ status: 404 });
  await expect(
    request(drafts + "/", {
      ...input,
      rule: { ...rule, startDate: "2028-02-01" },
    }),
  ).resolves.toMatchObject({ status: 400 });
  const created = await request(drafts + "/", input);
  expect(created.status).toBe(201);
  const receipt = await created.json();
  expect(receipt).toEqual({ id: expect.any(String), state: "DRAFT" });
  const replay = await request(drafts + "/", input);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(receipt);
  const path = drafts + "/" + receipt.id;
  await expect(foreignRead(path)).resolves.toMatchObject({ status: 404 });
  const listing = await request(drafts + "/list");
  expect(listing.status).toBe(200);
  expect(await listing.json()).toMatchObject({
    items: [{ ...receipt, version: 1, template, rule }],
    nextCursor: null,
  });
  await expect(
    request(drafts + "/list/" + randomUUID()),
  ).resolves.toMatchObject({ status: 400 });

  const window = {
    start: "2028-02-01",
    end: "2028-03-01",
    nextOrdinal: 0,
    maxOccurrences: 1,
    maxScanned: 10,
  };
  const first = await request(path + "/window", window);
  expect(first.status).toBe(200);
  expect(await first.json()).toEqual({
    occurrences: [
      {
        ordinal: 0,
        type: "ALL_DAY",
        startDate: "2028-01-31",
        endDate: "2028-02-02",
        busy: true,
      },
    ],
    nextOrdinal: 1,
    version: 1,
    state: "DRAFT",
  });
  const second = await request(path + "/window", {
    ...window,
    nextOrdinal: 1,
    maxOccurrences: 2,
  });
  expect(second.status).toBe(200);
  expect(await second.json()).toEqual({
    occurrences: [
      {
        ordinal: 1,
        type: "ALL_DAY",
        startDate: "2028-02-29",
        endDate: "2028-03-02",
        busy: true,
      },
    ],
    nextOrdinal: null,
    version: 1,
    state: "DRAFT",
  });

  const edit = {
    requestKey: randomUUID(),
    baseVersion: 1,
    rule,
    template: { ...template, title: "Serie editada" },
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const edited = await request(path + "/edit", edit);
    expect(edited.status).toBe(200);
    expect(await edited.json()).toEqual({ version: 2, state: "DRAFT" });
  }
  const stale = await request(path + "/edit", {
    ...edit,
    requestKey: randomUUID(),
  });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({ code: "VERSION_CONFLICT" });
  const discard = { requestKey: randomUUID(), baseVersion: 2, confirmed: true };
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(request(path + "/discard", discard)).resolves.toMatchObject({
      status: 204,
    });
  }
  await expect(request(path)).resolves.toMatchObject({ status: 404 });
  await expect(request(path + "/window", window)).resolves.toMatchObject({
    status: 404,
  });
  await expect(request(drafts + "/", input)).resolves.toMatchObject({
    status: 409,
  });
  return String(receipt.id);
}

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "I02 isolates reads, timed lifecycle writes and revision pages by owner and session",
  async () => {
    await withSyntheticCustody(async (db) => {
      const origin = "https://agenda.example.invalid";
      const identity = {
        channel: { kind: "web", origin },
      } as Parameters<typeof createApplicationHttpApp>[0]["identity"];
      const clock = () => new Date();
      const app = createApplicationHttpApp({
        identity,
        appointments: { prisma: db, clock },
      });
      const listener = app.listen(0, "127.0.0.1");
      const owners = [randomUUID(), randomUUID()];
      try {
        await once(listener, "listening");
        const address = listener.address();
        if (!address || typeof address === "string")
          throw new Error("Synthetic listener required");
        const base = "http://127.0.0.1:" + address.port;
        const records = await db.$transaction(async (tx) => {
          const created = [];
          for (const id of owners) {
            const now = clock();
            const calendar = await tx.calendar.create({
              data: { id: randomUUID(), owner: { create: { id } } },
            });
            const appointment = await tx.timedAppointment.create({
              data: {
                id: randomUUID(),
                ownerId: id,
                calendarId: calendar.id,
                createdAt: now,
                startsAt: new Date(now.getTime() + 86_400_000),
                timeZone: "UTC",
                title: "Cita ficticia I02",
                reason: "Ensayo",
                place: "Local",
                modality: "VIRTUAL",
                priority: "NORMAL",
                visibility: "PRIVATE",
              },
            });
            const session = await issueAuthenticatedSession(tx, id, null, now);
            if (session.status !== "issued")
              throw new Error("Synthetic session required");
            created.push({
              ownerId: id,
              calendarId: calendar.id,
              appointmentId: appointment.id,
              session,
            });
          }
          return created;
        });

        const verifyRevocation: Array<() => Promise<void>> = [];
        for (const { ownerId, calendarId, appointmentId, session } of records) {
          const auth = {
            Origin: origin,
            Cookie: "__Host-agenda_access=" + session.accessToken,
          };
          const mine = base + "/api/v1/appointments/mine";
          const owned = await fetch(mine, { headers: auth });
          expect(owned.status).toBe(200);
          expect(await owned.json()).toMatchObject({ calendarId });
          const tag = owned.headers.get("etag");
          if (!tag) throw new Error("Owned calendar must supply a validator");
          const conditional = { ...auth, "If-None-Match": tag };
          await expect(
            fetch(mine, { headers: conditional }),
          ).resolves.toMatchObject({ status: 304 });
          const search = (route: string, payload: object, csrf = "1") =>
            fetch(base + "/api/v1/appointment-search/" + route, {
              method: "POST",
              headers: {
                ...auth,
                "Content-Type": "application/json",
                "X-Agenda-CSRF": csrf,
              },
              body: JSON.stringify(payload),
            });
          for (const [route, payload] of [
            ["", { type: "TIMED", text: "ficticia" }],
            ["tolerant/", { type: "TIMED", text: "fictcia", maxEdits: 1 }],
          ] as const) {
            const response = await search(route, payload);
            expect(response.status).toBe(200);
            expect(await response.json()).toMatchObject({
              items: [{ id: appointmentId }],
            });
          }
          await expect(
            search("", { type: "TIMED", text: "I02" }, "wrong"),
          ).resolves.toMatchObject({ status: 403 });
          await expect(
            search("tolerant/", { type: "TIMED", text: "I02", maxEdits: 3 }),
          ).resolves.toMatchObject({ status: 400 });
          const appointments = base + "/api/v1/appointments/";
          const detail = appointments + appointmentId;
          const request = (path: string, input?: object) =>
            fetch(path, {
              method: input ? "POST" : "GET",
              headers: {
                ...auth,
                ...(input
                  ? { "Content-Type": "application/json", "X-Agenda-CSRF": "1" }
                  : {}),
              },
              ...(input ? { body: JSON.stringify(input) } : {}),
            });
          const foreign = records.find(
            (entry) => entry.appointmentId !== appointmentId,
          );
          if (!foreign) throw new Error("Second synthetic owner required");
          await expect(
            request(appointments + foreign.appointmentId),
          ).resolves.toMatchObject({ status: 404 });
          await expect(
            request(appointments + foreign.appointmentId + "/cancel", {
              requestKey: randomUUID(),
              baseVersion: 1,
              confirmed: true,
            }),
          ).resolves.toMatchObject({ status: 404 });

          const original = await request(detail);
          expect(original.status).toBe(200);
          expect(await original.json()).toMatchObject({
            id: appointmentId,
            version: 1,
            cancelledAt: null,
          });
          const detailTag = original.headers.get("etag");
          if (!detailTag) throw new Error("Detail must supply a validator");
          const conditionalDetail = { ...auth, "If-None-Match": detailTag };
          await expect(
            fetch(detail, { headers: conditionalDetail }),
          ).resolves.toMatchObject({ status: 304 });

          const cancel = {
            requestKey: randomUUID(),
            baseVersion: 1,
            confirmed: true,
          };
          await expect(
            request(detail + "/cancel", { ...cancel, confirmed: false }),
          ).resolves.toMatchObject({ status: 400 });
          await expect(
            request(detail + "/cancel", { ...cancel, baseVersion: 2 }),
          ).resolves.toMatchObject({ status: 412 });
          for (let attempt = 0; attempt < 2; attempt++) {
            const cancelled = await request(detail + "/cancel", cancel);
            expect(cancelled.status).toBe(200);
            expect(await cancelled.json()).toEqual({ version: 2 });
          }
          const changed = await fetch(detail, { headers: conditionalDetail });
          expect(changed.status).toBe(200);
          expect(changed.headers.get("etag")).not.toBe(detailTag);
          expect(await changed.json()).toMatchObject({
            id: appointmentId,
            version: 2,
            cancelledAt: expect.any(String),
          });

          const preview = await request(detail + "/deletion-preview");
          expect(preview.status).toBe(200);
          const impact = await preview.json();
          expect(impact).toMatchObject({
            version: 2,
            assignments: [],
            impactToken: expect.stringMatching(/^[0-9a-f]{64}$/),
          });
          const deletion = await request(detail + "/delete", {
            requestKey: randomUUID(),
            baseVersion: 2,
            confirmed: true,
            impactToken: impact.impactToken,
          });
          expect(deletion.status).toBe(200);
          expect(await deletion.json()).toEqual({ version: 3 });
          await expect(request(detail)).resolves.toMatchObject({ status: 404 });
          const deleted = await request(appointments + "deleted");
          expect(deleted.status).toBe(200);
          expect(await deleted.json()).toMatchObject({
            items: [{ id: appointmentId, version: 3 }],
          });
          const restored = await request(detail + "/restore", {
            requestKey: randomUUID(),
            baseVersion: 3,
            confirmed: true,
          });
          expect(restored.status).toBe(200);
          expect(await restored.json()).toEqual({ version: 4 });
          const history = await request(detail + "/revisions");
          expect(history.status).toBe(200);
          expect(await history.json()).toMatchObject({
            items: [
              { version: 4, operation: "RESTORE" },
              { version: 3, operation: "DELETE" },
              { version: 2, operation: "CANCEL" },
            ],
            nextCursor: null,
          });
          const timedPage = await request(detail + "/revisions/page/4");
          expect(timedPage.status).toBe(200);
          expect(await timedPage.json()).toMatchObject({
            items: [{ version: 3 }, { version: 2 }],
            nextCursor: null,
          });
          const civil = await request(appointments + "civil", {
            calendarId,
            requestKey: randomUUID(),
            type: "DATE_ONLY",
            startDate: new Date(clock().getTime() + 604_800_000)
              .toISOString()
              .slice(0, 10),
            title: "Cita civil sintética",
            reason: "Ensayo",
            place: "Local",
            modality: "VIRTUAL",
            visibility: "PRIVATE",
          });
          expect(civil.status).toBe(201);
          const civilId: string = (await civil.json()).id;
          const civilDetail = appointments + "civil/" + civilId;
          const civilHistory = await request(civilDetail + "/revisions");
          expect(civilHistory.status).toBe(200);
          expect(await civilHistory.json()).toMatchObject({
            items: [{ version: 1, operation: "CREATE" }],
            nextCursor: null,
          });
          for (const empty of [
            civilDetail + "/revisions/page/1",
            civilDetail + "/historical-corrections/history",
            detail + "/historical-corrections/history",
          ]) {
            const response = await request(empty);
            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({
              items: [],
              nextCursor: null,
            });
          }
          for (const invalid of [
            detail + "/revisions/page/2147483648",
            civilDetail + "/revisions/page/2147483648",
            civilDetail + "/historical-corrections/history/page/2147483648",
            detail + "/historical-corrections/history/page/2147483648",
          ])
            await expect(request(invalid)).resolves.toMatchObject({
              status: 400,
            });

          const categories = base + "/api/v1/categories";
          const categoryInput = {
            requestKey: randomUUID(),
            name: "Ensayo de catálogo I02",
            color: "#346EA8",
          };
          const category = await request(categories + "/", categoryInput);
          expect(category.status).toBe(201);
          const savedCategory = await category.json();
          expect(savedCategory).toMatchObject({ version: 1 });
          const categoryReplay = await request(categories + "/", categoryInput);
          expect(categoryReplay.status).toBe(200);
          expect(await categoryReplay.json()).toEqual(savedCategory);
          await expect(
            request(categories + "/", {
              ...categoryInput,
              name: "Otro nombre",
            }),
          ).resolves.toMatchObject({ status: 409 });
          const catalog = await request(categories + "/");
          expect(catalog.status).toBe(200);
          expect(await catalog.json()).toEqual({
            items: [
              {
                ...savedCategory,
                name: categoryInput.name,
                color: categoryInput.color,
              },
            ],
            nextCursor: null,
          });
          await expect(
            request(categories + "/page/" + randomUUID()),
          ).resolves.toMatchObject({ status: 400 });
          await expect(
            request(categories + "/appointments/" + foreign.appointmentId),
          ).resolves.toMatchObject({ status: 404 });
          const retire = {
            requestKey: randomUUID(),
            baseVersion: 1,
            confirmed: true,
          };
          const categoryRetired = await request(
            categories + "/" + savedCategory.id + "/retire",
            retire,
          );
          expect(categoryRetired.status).toBe(200);
          expect(await categoryRetired.json()).toEqual({ version: 2 });
          const activeCategories = await request(categories + "/");
          expect(await activeCategories.json()).toEqual({
            items: [],
            nextCursor: null,
          });
          const categoryAppointment = await db.timedAppointment.create({
            data: {
              id: randomUUID(),
              ownerId,
              calendarId,
              createdAt: clock(),
              startsAt: new Date(clock().getTime() + 172_800_000),
              timeZone: "UTC",
              title: "Cita sintética de catálogo I02",
              reason: "Ensayo",
              place: "Local",
              modality: "VIRTUAL",
              priority: "NORMAL",
              visibility: "PRIVATE",
            },
          });
          await verifyCategoryHistory(
            request,
            categories,
            categoryAppointment.id,
          );

          const modalities = base + "/api/v1/custom-modalities/me";
          const modalityInput = {
            requestKey: randomUUID(),
            name: "Modalidad I02",
          };
          const modality = await request(modalities + "/create", modalityInput);
          expect(modality.status).toBe(201);
          const savedModality = await modality.json();
          const createReplay = await request(
            modalities + "/create",
            modalityInput,
          );
          expect(createReplay.status).toBe(200);
          expect(await createReplay.json()).toEqual(savedModality);
          await expect(
            request(modalities + "/create", {
              ...modalityInput,
              requestKey: randomUUID(),
              name: "modalidad i02",
            }),
          ).resolves.toMatchObject({ status: 409 });
          const modalityPath = modalities + "/" + savedModality.id;
          const editInput = {
            ...retire,
            requestKey: randomUUID(),
            name: "Modalidad editada I02",
          };
          const editModality = await request(modalityPath + "/edit", editInput);
          expect(editModality.status).toBe(200);
          expect(await editModality.json()).toEqual({
            id: savedModality.id,
            version: 2,
          });
          const editReplay = await request(modalityPath + "/edit", editInput);
          expect(editReplay.status).toBe(200);
          expect(await editReplay.json()).toEqual({
            id: savedModality.id,
            version: 2,
          });
          await expect(
            request(modalityPath + "/edit", {
              ...editInput,
              name: "Otro nombre",
            }),
          ).resolves.toMatchObject({ status: 409 });
          await expect(
            fetch(modalityPath + "/history", {
              headers: {
                Origin: origin,
                Cookie: "__Host-agenda_access=" + foreign.session.accessToken,
              },
            }),
          ).resolves.toMatchObject({ status: 404 });
          const modalityHistory = await request(modalityPath + "/history");
          expect(modalityHistory.status).toBe(200);
          expect(await modalityHistory.json()).toMatchObject({
            items: [
              { version: 2, name: "Modalidad editada I02" },
              { version: 1, name: modalityInput.name },
            ],
            nextCursor: null,
          });
          const olderModalityRevisions = await request(
            modalityPath + "/history/page/2",
          );
          expect(olderModalityRevisions.status).toBe(200);
          expect(await olderModalityRevisions.json()).toMatchObject({
            items: [{ version: 1, name: modalityInput.name }],
            nextCursor: null,
          });
          await expect(
            request(modalityPath + "/history/page/3"),
          ).resolves.toMatchObject({ status: 400 });
          await expect(
            request(modalityPath + "/retire", retire),
          ).resolves.toMatchObject({ status: 412 });
          const retireModalityInput = {
            ...retire,
            requestKey: randomUUID(),
            baseVersion: 2,
          };
          const modalityRetired = await request(
            modalityPath + "/retire",
            retireModalityInput,
          );
          expect(modalityRetired.status).toBe(200);
          const retireReplay = await request(
            modalityPath + "/retire",
            retireModalityInput,
          );
          expect(retireReplay.status).toBe(200);
          expect(await retireReplay.json()).toEqual({
            id: savedModality.id,
            version: 3,
          });
          await expect(
            request(modalityPath + "/edit", {
              ...editInput,
              requestKey: randomUUID(),
              baseVersion: 3,
            }),
          ).resolves.toMatchObject({ status: 409 });
          const activeModalities = await request(modalities);
          expect(await activeModalities.json()).toEqual({
            items: [],
            nextCursor: null,
          });
          const retiredModalities = await request(modalities + "/retired");
          expect(await retiredModalities.json()).toMatchObject({
            items: [{ id: savedModality.id, name: "Modalidad editada I02" }],
            nextCursor: null,
          });
          const retiredHistory = await request(modalityPath + "/history");
          expect(retiredHistory.status).toBe(200);
          expect(await retiredHistory.json()).toMatchObject({
            items: [
              { version: 3, operation: "RETIRE", name: editInput.name },
              { version: 2, operation: "EDIT", name: editInput.name },
              { version: 1, operation: "CREATE", name: modalityInput.name },
            ],
            nextCursor: null,
          });

          const draftId = await verifyCivilDraft(
            request,
            (path) =>
              fetch(path, {
                headers: {
                  Origin: origin,
                  Cookie: "__Host-agenda_access=" + foreign.session.accessToken,
                },
              }),
            base + "/api/v1/civil-series-drafts",
            calendarId,
            foreign.calendarId,
          );
          expect(
            await db.civilSeriesDraft.findUnique({ where: { id: draftId } }),
          ).toMatchObject({
            template: {},
            rule: {},
            discardedAt: expect.any(Date),
          });
          expect(
            await db.civilRecurrenceSeries.count({ where: { id: draftId } }),
          ).toBe(0);
          expect(
            await db.civilAppointment.count({ where: { calendarId } }),
          ).toBe(1);

          if (ownerId === owners[0]) {
            const [fixture, link] = await db.$transaction([
              db.timedAppointment.create({
                data: {
                  id: randomUUID(),
                  ownerId,
                  calendarId,
                  createdAt: clock(),
                  startsAt: new Date(clock().getTime() + 172_800_000),
                  timeZone: "UTC",
                  title: "Contenido privado al revocar la cita compartida",
                  reason: "Ensayo",
                  place: "Local",
                  modality: "VIRTUAL",
                  priority: "NORMAL",
                  visibility: "PRIVATE",
                },
              }),
              db.ownerAssistantLink.create({
                data: {
                  id: randomUUID(),
                  ownerId,
                  assistantId: foreign.ownerId,
                  status: "ACTIVE",
                  revision: 1,
                },
              }),
            ]);
            await db.userCredential.create({
              data: {
                userId: foreign.ownerId,
                localPart: foreign.ownerId,
                domainAscii: "example.invalid",
                passwordHash: await hashPasswordBytes(randomBytes(32)),
                verifiedAt: clock(),
              },
            });
            const target = appointments + fixture.id;
            const sharedPath =
              base +
              `/api/v1/shared-agendas/${ownerId}/appointments/${fixture.id}`;
            const otherAuth = {
              Origin: origin,
              Cookie: "__Host-agenda_access=" + foreign.session.accessToken,
            };
            const previewPath = target + "/privatization-preview";
            const privatize = target + "/privatize";
            await expect(request(previewPath)).resolves.toMatchObject({
              status: 409,
            });
            const share = await request(target + "/share", {
              requestKey: randomUUID(),
              baseVersion: 1,
              confirmed: true,
            });
            expect(share.status).toBe(200);
            expect(await share.json()).toEqual({ version: 2 });
            const beforeAssignment = await request(previewPath);
            expect(beforeAssignment.status).toBe(200);
            const oldImpact = await beforeAssignment.json();
            expect(oldImpact.removedAssignments).toEqual([]);
            const assign = await request(target + "/assign", {
              requestKey: randomUUID(),
              baseVersion: 2,
              assigneeId: foreign.ownerId,
            });
            expect(assign.status).toBe(200);
            expect(await assign.json()).toEqual({ version: 3 });
            await verifyAssignmentReminderDecision(
              db,
              base,
              request,
              otherAuth,
              {
                appointmentId: fixture.id,
                ownerId,
                assigneeId: foreign.ownerId,
              },
            );
            const delegated = await fetch(sharedPath, { headers: otherAuth });
            expect(delegated.status).toBe(200);
            expect(await delegated.json()).toMatchObject({
              id: fixture.id,
              title: fixture.title,
            });
            const confirmation = {
              requestKey: randomUUID(),
              baseVersion: 3,
              confirmed: true,
            };
            const stale = await request(privatize, {
              ...confirmation,
              impactToken: oldImpact.impactToken,
            });
            expect(stale.status).toBe(409);
            expect(await stale.json()).toEqual({ code: "IMPACT_CHANGED" });
            const currentPreview = await request(previewPath);
            expect(currentPreview.status).toBe(200);
            const currentImpact = await currentPreview.json();
            expect(currentImpact).toMatchObject({
              version: 3,
              removedAssignments: [
                { id: expect.any(String), assigneeId: foreign.ownerId },
              ],
            });
            expect(currentImpact.impactToken).not.toBe(oldImpact.impactToken);
            const input = {
              ...confirmation,
              impactToken: currentImpact.impactToken,
            };
            for (let attempt = 0; attempt < 2; attempt++) {
              const changed = await request(privatize, input);
              expect(changed.status).toBe(200);
              expect(await changed.json()).toEqual({ version: 4 });
            }
            const isolated = await fetch(sharedPath, { headers: otherAuth });
            expect(isolated.status).toBe(404);
            expect(await isolated.text()).not.toContain(fixture.title);
            const ownerDetail = await request(target);
            expect(await ownerDetail.json()).toMatchObject({
              visibility: "PRIVATE",
              version: 4,
            });
            expect(
              await db.appointmentAssignment.findFirstOrThrow({
                where: { appointmentId: fixture.id },
              }),
            ).toMatchObject({ removedAt: expect.any(Date) });
            expect(
              await db.ownerAssistantLink.findUnique({
                where: { id: link.id },
              }),
            ).toMatchObject({ status: "ACTIVE", revision: 1 });
            expect(
              await db.timedAppointmentRevision.count({
                where: { appointmentId: fixture.id, operation: "PRIVATIZE" },
              }),
            ).toBe(1);
            await verifySharedCivilAgenda({
              db,
              base,
              ownerId,
              calendarId,
              linkId: link.id,
              createdAt: clock(),
              ownerHeaders: auth,
              assistantHeaders: otherAuth,
            });
            await verifyInitialReminders(db, base, request, otherAuth, fixture);
          }

          verifyRevocation.push(async () => {
            await db.authSession.update({
              where: { id: session.sessionId },
              data: { revokedAt: clock() },
            });
            await expect(
              fetch(mine, { headers: conditional }),
            ).resolves.toMatchObject({ status: 401 });
            await expect(
              search("", { type: "TIMED", text: "I02" }),
            ).resolves.toMatchObject({ status: 401 });
          });
        }
        for (const verify of verifyRevocation) await verify();
      } finally {
        listener.closeAllConnections();
        await new Promise<void>((resolve) => listener.close(() => resolve()));
        await db.$transaction([
          db.internalNotificationOutbox.deleteMany({
            where: { notification: { recipientId: { in: owners } } },
          }),
          db.internalNotification.deleteMany({
            where: { recipientId: { in: owners } },
          }),
          db.assignmentReminderConfirmation.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.reminderOutbox.deleteMany({
            where: { reminder: { ownerId: { in: owners } } },
          }),
          db.scheduledReminder.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.appointmentReminderPreference.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.initialReminderBatch.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.appointmentAcknowledgment.deleteMany({
            where: { assignment: { ownerId: { in: owners } } },
          }),
          db.appointmentAssignmentAudit.deleteMany({
            where: { assignment: { ownerId: { in: owners } } },
          }),
          db.appointmentAssignment.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.ownerAssistantLink.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.userCredential.deleteMany({ where: { userId: { in: owners } } }),
          db.civilSeriesDraftEditReceipt.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.civilSeriesDraft.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.customModalityReceipt.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.customModalityRevision.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.customModality.deleteMany({ where: { ownerId: { in: owners } } }),
          db.categoryReceipt.deleteMany({ where: { ownerId: { in: owners } } }),
          db.categoryRevision.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.timedAppointmentCategory.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.timedAppointmentCategoryRevision.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.timedAppointmentCategorySet.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.category.deleteMany({ where: { ownerId: { in: owners } } }),
          db.civilAppointmentRevision.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.civilAppointmentRequest.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.civilAppointmentCategorySet.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.civilAppointment.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.timedAppointmentMutationReceipt.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.timedAppointmentRevision.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.timedAppointmentAudit.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.timedAppointment.deleteMany({
            where: { ownerId: { in: owners } },
          }),
          db.refreshToken.deleteMany({
            where: { session: { userId: { in: owners } } },
          }),
          db.authSession.deleteMany({ where: { userId: { in: owners } } }),
          db.calendar.deleteMany({ where: { ownerId: { in: owners } } }),
          db.user.deleteMany({ where: { id: { in: owners } } }),
        ]);
      }
    });
  },
  15_000,
);
