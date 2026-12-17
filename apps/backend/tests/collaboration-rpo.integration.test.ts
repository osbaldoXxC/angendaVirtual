import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { mutateCollaboration } from "../src/collaboration-mutation.js";
import { queryOwnChangeRequests } from "../src/collaboration-queries.js";
import { assignAppointment } from "../src/appointment-assignments.js";
import { removeAppointmentAssignment } from "../src/appointment-assignment-removal.js";
import {
  createAppointmentChangeRequest,
  resolveAppointmentChangeRequest,
} from "../src/appointment-change-requests.js";
import { mutateAppointmentComment } from "../src/appointment-comments.js";
import { completeUnassignedAppointment } from "../src/appointment-completion.js";
import { createDelegatedAppointment } from "../src/delegated-appointment-create.js";
import { createDelegatedCivilAppointment } from "../src/delegated-civil-create.js";
import { createPushDeviceService } from "../src/push-devices.js";
import {
  createConfirmedReminders,
  cancelOwnedReminder,
} from "../src/reminder-service.js";
import {
  reserveReminder,
  revalidateReminderReservation,
} from "../src/reminder-worker.js";
import { hashPasswordBytes } from "../src/password-hash.js";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";

const url = process.env.DATABASE_URL;
if (
  !url ||
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  new URL(url).hostname !== "127.0.0.1" ||
  new URL(url).pathname !== "/agenda_test"
) {
  throw new Error(
    "Requires isolated local agenda_test and synthetic database consent",
  );
}
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const ownerId = randomUUID(),
  assistantId = randomUUID(),
  calendarId = randomUUID(),
  appointmentId = randomUUID();
const requestId = randomUUID(),
  reminderId = randomUUID(),
  outboxId = randomUUID();
const users = { in: [ownerId, assistantId] };
const createdAt = new Date("2026-12-17T12:00:00Z");
const at = (sec: number) => new Date(createdAt.getTime() + sec * 1000);
const clock = () => at(60);
// The request predates the current sessions and expires two minutes after the first read.
const requestCreatedAt = at(180 - 7 * 24 * 3600);
const sample = {
  title: "Cita ficticia",
  reason: "Prueba",
  place: "Local",
  modality: "VIRTUAL",
  priority: "NORMAL",
};
let owner: string, assistant: string, sessionId: string;
async function issue(userId: string) {
  const s = await db.$transaction((tx) =>
    issueAuthenticatedSession(tx, userId, null, createdAt),
  );
  if (s.status !== "issued") throw new Error("Expected a synthetic session");
  return s;
}
beforeAll(async () => {
  await db.user.create({
    data: { id: ownerId, calendar: { create: { id: calendarId } } },
  });
  await db.user.create({ data: { id: assistantId } });
  await db.userCredential.create({
    data: {
      userId: ownerId,
      localPart: ownerId,
      domainAscii: "example.invalid",
      passwordHash: await hashPasswordBytes(randomBytes(32)),
      verifiedAt: createdAt,
    },
  });
  const s = await issue(ownerId);
  owner = s.accessToken;
  sessionId = s.sessionId;
  assistant = (await issue(assistantId)).accessToken;
  await db.ownerAssistantLink.create({
    data: {
      id: randomUUID(),
      ownerId,
      assistantId,
      status: "ACTIVE",
      revision: 1,
    },
  });
  await db.timedAppointment.create({
    data: {
      ...sample,
      id: appointmentId,
      ownerId,
      calendarId,
      visibility: "SHARED",
      timeZone: "UTC",
      startsAt: at(3600),
      createdAt: requestCreatedAt,
    },
  });
  await db.scheduledReminder.create({
    data: {
      id: reminderId,
      ownerId,
      appointmentId,
      recipientId: ownerId,
      revision: 1,
      createdAt,
      confirmedAt: createdAt,
      dueAt: at(1800),
      outbox: { create: { id: outboxId, createdAt } },
    },
  });
  await db.appointmentChangeRequest.create({
    data: {
      id: requestId,
      ownerId,
      appointmentId,
      requesterId: assistantId,
      linkRevision: 1,
      baseVersion: 1,
      requestKey: randomUUID(),
      payloadDigest: "a".repeat(64),
      patch: { title: "Nuevo" },
      status: "PENDING",
      createdAt: requestCreatedAt,
      expiresAt: at(180),
    },
  });
});
beforeEach(async () => {
  await db.authSession.updateMany({
    where: { userId: users },
    data: { lastActivityAt: createdAt },
  });
});
afterAll(async () => {
  try {
    await db.reminderOutbox.deleteMany({ where: { id: outboxId } });
    await db.scheduledReminder.deleteMany({ where: { ownerId } });
    await db.appointmentChangeRequest.deleteMany({ where: { ownerId } });
    await db.timedAppointment.deleteMany({ where: { ownerId } });
    await db.ownerAssistantLink.deleteMany({ where: { ownerId } });
    await db.refreshToken.deleteMany({ where: { session: { userId: users } } });
    await db.authSession.deleteMany({ where: { userId: users } });
    await db.userCredential.deleteMany({ where: { userId: ownerId } });
    await db.calendar.deleteMany({ where: { ownerId } });
    await db.user.deleteMany({ where: { id: users } });
  } finally {
    await db.$disconnect();
  }
});

const confirmed = () => ({
  requestKey: randomUUID(),
  baseVersion: 1,
  confirmed: true,
});
const attempts: [string, () => Promise<{ status: string }>][] = [
  [
    "assign",
    () =>
      assignAppointment(
        db,
        owner,
        appointmentId,
        { requestKey: randomUUID(), baseVersion: 1, assigneeId: assistantId },
        clock,
      ),
  ],
  [
    "remove",
    () =>
      removeAppointmentAssignment(
        db,
        owner,
        appointmentId,
        randomUUID(),
        confirmed(),
        clock,
      ),
  ],
  [
    "request",
    () =>
      createAppointmentChangeRequest(
        db,
        assistant,
        {
          appointmentId,
          requestKey: randomUUID(),
          baseVersion: 1,
          patch: { title: "Cambio" },
        },
        clock,
      ),
  ],
  [
    "reject",
    () =>
      resolveAppointmentChangeRequest(
        db,
        owner,
        "REJECT",
        { requestId },
        clock,
      ),
  ],
  [
    "withdraw",
    () =>
      resolveAppointmentChangeRequest(
        db,
        assistant,
        "WITHDRAW",
        { requestId },
        clock,
      ),
  ],
  [
    "complete",
    () =>
      completeUnassignedAppointment(
        db,
        owner,
        appointmentId,
        confirmed(),
        clock,
      ),
  ],
  [
    "comment",
    () =>
      mutateAppointmentComment(
        db,
        assistant,
        appointmentId,
        "CREATE",
        null,
        { requestKey: randomUUID(), appointmentVersion: 1, text: "Comentario" },
        clock,
      ),
  ],
  [
    "delegate timed",
    () =>
      createDelegatedAppointment(
        db,
        assistant,
        ownerId,
        {
          ...sample,
          requestKey: randomUUID(),
          timeZone: "UTC",
          startsAt: at(7200).toISOString(),
        },
        clock,
      ),
  ],
  [
    "delegate civil",
    () =>
      createDelegatedCivilAppointment(
        db,
        assistant,
        ownerId,
        {
          ...sample,
          requestKey: randomUUID(),
          type: "DATE_ONLY",
          startDate: "2026-12-18",
        },
        clock,
      ),
  ],
  [
    "create reminder",
    () =>
      createConfirmedReminders(
        db,
        owner,
        {
          appointmentId,
          recipientId: ownerId,
          customOffsetMs: [1800000],
          revision: 1,
          confirmed: true,
        },
        clock,
      ),
  ],
  [
    "cancel reminder",
    () => cancelOwnedReminder(db, owner, { reminderId }, clock),
  ],
  [
    "register device",
    () =>
      createPushDeviceService({
        prisma: db,
        clock,
        encryptionKey: randomBytes(32),
        digestKey: randomBytes(32),
      }).register(owner, {
        requestKey: randomUUID(),
        deviceId: randomUUID(),
        token: "ExpoPushToken[synthetic]",
        consent: true,
      }),
  ],
];
async function unchanged() {
  const sessions = await db.authSession.findMany({
    where: { userId: users },
    select: { lastActivityAt: true },
  });
  expect(sessions).toEqual([
    { lastActivityAt: createdAt },
    { lastActivityAt: createdAt },
  ]);
  expect(
    await db.timedAppointment.findUnique({ where: { id: appointmentId } }),
  ).toMatchObject({ version: 1, completedAt: null, title: sample.title });
  expect(
    await db.appointmentChangeRequest.findUnique({ where: { id: requestId } }),
  ).toMatchObject({ status: "PENDING", expiresAt: at(180) });
  expect(
    await db.scheduledReminder.findUnique({ where: { id: reminderId } }),
  ).toMatchObject({ processedAt: null, cancelledAt: null });
  expect(
    await db.reminderOutbox.findUnique({ where: { id: outboxId } }),
  ).toMatchObject({
    reservationDigest: null,
    reservationSessionId: null,
    deliveryAttemptedAt: null,
    dispatchedAt: null,
    cancelledAt: null,
  });
}
it.each(attempts)(
  "rolls back session activity on RPO denial for %s",
  async (_name, attempt) => {
    expect(await attempt()).toEqual({ status: "unavailable" });
    await unchanged();
  },
);
it("does not touch activity or disclose the target on unauthorized operations", async () => {
  expect(
    await completeUnassignedAppointment(
      db,
      assistant,
      appointmentId,
      confirmed(),
      clock,
    ),
  ).toEqual({ status: "not-found" });
  expect(
    await resolveAppointmentChangeRequest(
      db,
      owner,
      "WITHDRAW",
      { requestId },
      clock,
    ),
  ).toEqual({ status: "not-found" });
  await unchanged();
});
it("rolls back a missing admission and propagates unrelated failures", async () => {
  const touch = () =>
    mutateCollaboration(db, async (tx) => {
      await tx.authSession.update({
        where: { id: sessionId },
        data: { lastActivityAt: clock() },
      });
      return { status: "created" as const };
    });
  expect(await touch()).toEqual({ status: "unavailable" });
  const failure = new Error("Synthetic failure");
  await expect(
    mutateCollaboration(db, async (tx) => {
      await tx.authSession.update({
        where: { id: sessionId },
        data: { lastActivityAt: clock() },
      });
      throw failure;
    }),
  ).rejects.toThrow("Synthetic failure");
  await unchanged();
});

it("expires an unresolved request at exactly seven days even without a background job", async () => {
  for (const token of [owner, assistant]) {
    for (const [seconds, status] of [
      [179, "PENDING"],
      [180, "EXPIRED"],
      [181, "EXPIRED"],
    ] as const) {
      const detail = await queryOwnChangeRequests(
        db,
        token,
        () => at(seconds),
        { kind: "detail", id: requestId },
      );
      expect(detail).toMatchObject({
        status: "ok",
        items: [{ id: requestId, status, expiresAt: at(180) }],
      });
    }
  }
  expect(
    await db.appointmentChangeRequest.findUnique({ where: { id: requestId } }),
  ).toMatchObject({ status: "PENDING", expiresAt: at(180), resolvedAt: null });
});

it("cannot reserve or publish a reminder without verified write authority", async () => {
  const attempts = await Promise.all(
    [1, 2].map(() => reserveReminder(db, outboxId, sessionId, at(120), clock)),
  );
  expect(attempts).toEqual([null, null]);
  expect(
    await revalidateReminderReservation(
      db,
      outboxId,
      sessionId,
      generateOpaqueToken(),
      clock,
    ),
  ).toBe("denied");
  await unchanged();
});
