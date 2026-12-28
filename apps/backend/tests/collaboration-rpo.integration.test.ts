import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { mutateCollaboration } from "../src/collaboration-mutation.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";
import { createApprovalChallengeService } from "../src/approval-challenges.js";
import { applyApprovedChange } from "../src/approval-text-mutation.js";
import {
  acknowledgeOwnAssignment,
  listAppointmentAssignments,
} from "../src/assignment-acknowledgments.js";
import { completeOwnAssignment } from "../src/assignment-completion.js";
import {
  confirmAssignmentReminders,
  listAssignmentReminderConfirmations,
} from "../src/assignment-reminder-confirmation.js";
import { createInitialReminderBatch } from "../src/initial-reminder-batch.js";
import {
  replaceGeneralReminderPreferences,
  getGeneralReminderPreferences,
} from "../src/general-reminder-preferences.js";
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
  assessUncertainReminderRetry,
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
    "approval",
    async () => ({
      status: await createApprovalChallengeService({
        prisma: db,
        clock,
        hmacKey: randomBytes(32),
        admit: async () => false,
        provider: async () => {
          throw new Error("Unexpected mail");
        },
        apply: applyApprovedChange,
      }).approve(owner, requestId, randomUUID(), randomUUID(), ""),
    }),
  ],
  [
    "general reminder preferences",
    () =>
      replaceGeneralReminderPreferences(
        db,
        assistant,
        { offsetsMs: [60000] },
        clock,
      ),
  ],
  [
    "initial batch",
    () =>
      createInitialReminderBatch(
        db,
        owner,
        {
          requestKey: randomUUID(),
          appointmentId,
          revision: 1,
          recipientIds: [ownerId],
          observedRecipientIds: [ownerId],
          customOffsetMs: [60000],
          confirmed: true,
        },
        clock,
      ),
  ],
  [
    "assignment reminder decision",
    () =>
      confirmAssignmentReminders(
        db,
        owner,
        {
          requestKey: randomUUID(),
          assignmentId: randomUUID(),
          revision: 1,
          mode: "NONE",
          customOffsetMs: [],
          confirmed: true,
        },
        clock,
      ),
  ],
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

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "withdraws only the selected push consent and never retries uncertain delivery",
  async () => {
    const deviceId = randomUUID(),
      id = randomUUID(),
      work = randomUUID();
    const input = {
      deviceId,
      token: "ExpoPushToken[synthetic]",
      requestKey: randomUUID(),
      consent: true,
    };
    const where = { sessionId };
    await db.scheduledReminder.create({
      data: {
        id,
        ownerId,
        appointmentId,
        recipientId: ownerId,
        revision: 1,
        createdAt,
        confirmedAt: createdAt,
        dueAt: at(1750),
        outbox: { create: { id: work, createdAt } },
      },
    });
    try {
      await withSyntheticCustody(async (guarded) => {
        let seconds = 60;
        const now = () => at(seconds);
        const service = createPushDeviceService({
          prisma: guarded,
          clock: now,
          encryptionKey: randomBytes(32),
          digestKey: randomBytes(32),
        });
        expect(
          await service.register(owner, { ...input, consent: false }),
        ).toEqual({ status: "invalid" });
        expect(await db.pushDevice.count({ where })).toBe(0);
        expect(await service.register(null, input)).toEqual({
          status: "unauthorized",
        });
        expect(await service.revoke(null, { deviceId })).toEqual({
          status: "unauthorized",
        });
        expect(await service.revoke(owner, { deviceId: "" })).toEqual({
          status: "invalid",
        });
        expect(await service.register(owner, input)).toEqual({
          status: "registered",
        });
        expect(await service.register(owner, input)).toEqual({
          status: "replayed",
        });
        expect(
          await service.register(owner, { ...input, deviceId: randomUUID() }),
        ).toEqual({ status: "idempotency-conflict" });
        expect(
          await service.register(owner, { ...input, requestKey: randomUUID() }),
        ).toEqual({ status: "state-conflict" });
        const original = await db.pushDevice.findFirstOrThrow({
          where,
          select: { id: true },
        });
        const other = {
          ...input,
          deviceId: randomUUID(),
          requestKey: randomUUID(),
          token: "ExpoPushToken[second]",
        };
        expect(await service.register(owner, other)).toEqual({
          status: "registered",
        });
        const second = await db.pushDevice.findFirstOrThrow({
          where: { sessionId, deviceId: other.deviceId },
          select: { id: true },
        });
        seconds++;
        const reserve = () =>
          reserveReminder(guarded, work, sessionId, at(120), now);
        expect(
          await reserveReminder(guarded, work, sessionId, new Date(NaN), now),
        ).toBeNull();
        expect(
          await reserveReminder(guarded, work, randomUUID(), at(120), now),
        ).toBeNull();
        expect(
          await reserveReminder(guarded, work, sessionId, at(1751), now),
        ).toBeNull();
        expect(
          await revalidateReminderReservation(
            guarded,
            work,
            sessionId,
            generateOpaqueToken(),
            now,
            { kind: "push", registrationId: original.id },
          ),
        ).toBe("denied");
        const first = await reserve();
        if (!first) throw new Error("Expected an active reservation");
        expect(await reserve()).toBeNull();
        const check = (registrationId?: string) =>
          revalidateReminderReservation(
            guarded,
            work,
            sessionId,
            first.reservation,
            now,
            registrationId === undefined
              ? { kind: "internal" }
              : { kind: "push", registrationId },
          );
        expect(await check(original.id)).toBe("dispatch-unavailable");
        expect(await check("")).toBe("denied");
        expect(
          await revalidateReminderReservation(
            guarded,
            work,
            sessionId,
            "bad",
            now,
          ),
        ).toBe("denied");
        expect(
          await revalidateReminderReservation(
            guarded,
            work,
            sessionId,
            generateOpaqueToken(),
            now,
          ),
        ).toBe("denied");
        expect(await check(randomUUID())).toBe("denied");
        seconds++;
        expect(await service.revoke(owner, { deviceId })).toEqual({
          status: "revoked",
        });
        expect(await service.revoke(owner, { deviceId })).toEqual({
          status: "revoked",
        });
        expect(await check(original.id)).toBe("denied");
        expect(await check(second.id)).toBe("dispatch-unavailable");
        expect(await check()).toBe("dispatch-unavailable");
        expect(
          await db.pushDevice.findUnique({ where: { id: original.id } }),
        ).toMatchObject({
          revokedAt: now(),
          tokenDigest: null,
          tokenCiphertext: null,
          tokenNonce: null,
          tokenTag: null,
        });
        expect(
          await db.pushDeviceAudit.count({
            where: { pushDeviceId: original.id, operation: "REVOKE" },
          }),
        ).toBe(1);
        expect(await service.register(owner, input)).toEqual({
          status: "state-conflict",
        });
        expect(
          await service.register(owner, { ...input, requestKey: randomUUID() }),
        ).toEqual({ status: "registered" });
        const replacement = await db.pushDevice.findFirstOrThrow({
          where: { deviceId, sessionId, revokedAt: null },
          select: { id: true },
        });
        expect(await check(replacement.id)).toBe("denied");
        expect(await check(original.id)).toBe("denied");
        type Evidence = Parameters<typeof assessUncertainReminderRetry>[6];
        const attempt: Evidence["attempt"] = {
          outcome: "uncertain" as const,
          outboxId: work,
          registrationId: second.id,
          attemptedAt: now(),
          providerScope: "synthetic-provider/account",
          idempotencyKey: randomUUID(),
        };
        const guarantee: NonNullable<Evidence["guarantee"]> = {
          providerScope: attempt.providerScope,
          idempotencyKey: attempt.idempotencyKey,
          deduplicates: true,
          validFrom: at(61),
          validUntil: at(100),
        };
        const retry = (
          contract: typeof guarantee | null = guarantee,
          record = attempt,
          target = second.id,
        ) =>
          assessUncertainReminderRetry(
            guarded,
            work,
            sessionId,
            first.reservation,
            now,
            target,
            { attempt: record, guarantee: contract },
          );
        expect(await retry()).toBe("denied");
        await db.reminderOutbox.update({
          where: { id: work },
          data: { deliveryAttemptedAt: now() },
        });
        expect(await check(second.id)).toBe("denied");
        expect(await retry(null)).toBe("denied");
        expect(await retry()).toBe("denied");
        await db.reminderDeliveryAttempt.create({ data: attempt });
        const otherKey = randomUUID();
        await expect(
          db.reminderDeliveryAttempt.create({
            data: { ...attempt, idempotencyKey: otherKey },
          }),
        ).rejects.toMatchObject({ code: "P2002" });
        expect(
          await retry(
            { ...guarantee, idempotencyKey: otherKey },
            { ...attempt, idempotencyKey: otherKey },
          ),
        ).toBe("denied");
        expect(await retry()).toBe("retry-eligible");
        for (const mismatch of [
          { deduplicates: false },
          { idempotencyKey: randomUUID() },
          { providerScope: "another-provider" },
          { validFrom: at(63) },
          { validUntil: now() },
          { validUntil: new Date(NaN) },
        ])
          expect(await retry({ ...guarantee, ...mismatch })).toBe("denied");
        for (const mismatch of [
          { attemptedAt: at(61) },
          { outboxId: randomUUID() },
          { registrationId: original.id },
        ])
          expect(await retry(guarantee, { ...attempt, ...mismatch })).toBe(
            "denied",
          );
        expect(
          await retry(
            { ...guarantee, idempotencyKey: "" },
            { ...attempt, idempotencyKey: "" },
          ),
        ).toBe("denied");
        expect(
          await retry(
            guarantee,
            { ...attempt, registrationId: original.id },
            original.id,
          ),
        ).toBe("denied");
        seconds = 99;
        expect(await retry()).toBe("retry-eligible");
        seconds = 100;
        expect(await retry()).toBe("denied");
        const longGuarantee = { ...guarantee, validUntil: at(2000) };
        expect(await retry(longGuarantee)).toBe("retry-eligible");
        const keyWhere = { idempotencyKey: attempt.idempotencyKey };
        await db.reminderDeliveryAttempt.update({
          where: keyWhere,
          data: { outcome: "accepted" },
        });
        expect(await retry(longGuarantee)).toBe("denied");
        await db.reminderDeliveryAttempt.update({
          where: keyWhere,
          data: { outcome: "uncertain" },
        });
        await db.reminderOutbox.update({
          where: { id: work },
          data: { cancelledAt: now() },
        });
        expect(await retry(longGuarantee)).toBe("denied");
        await db.reminderOutbox.update({
          where: { id: work },
          data: { cancelledAt: null },
        });
        seconds = 121;
        expect(await retry(longGuarantee)).toBe("denied");
        expect(
          await reserveReminder(guarded, work, sessionId, at(160), now),
        ).toBeNull();
        expect(
          await db.reminderOutbox.findUnique({ where: { id: work } }),
        ).toMatchObject({
          deliveryAttemptedAt: at(62),
          dispatchedAt: null,
          reservedUntil: at(120),
        });
        seconds = 1751;
        expect(await retry(longGuarantee)).toBe("denied");
      });
    } finally {
      await db.reminderDeliveryAttempt.deleteMany({
        where: { outboxId: work },
      });
      await db.pushDeviceAudit.deleteMany({ where: { pushDevice: where } });
      await db.pushDeviceReceipt.deleteMany({ where });
      await db.pushDevice.deleteMany({ where });
      await db.reminderOutbox.deleteMany({ where: { id: work } });
      await db.scheduledReminder.deleteMany({ where: { id } });
    }
  },
);

async function withAssignment(
  run: (id: string) => Promise<void>,
  target = appointmentId,
) {
  const id = randomUUID();
  await db.appointmentAssignment.create({
    data: {
      id,
      ownerId,
      appointmentId: target,
      assigneeId: assistantId,
      linkRevision: 1,
      createdAt,
      acknowledgments: { create: { revision: 1, createdAt } },
    },
  });
  const where = { assignmentId: id };
  try {
    await run(id);
  } finally {
    await db.internalNotificationOutbox.deleteMany({
      where: { notification: where },
    });
    await db.internalNotification.deleteMany({ where });
    await db.appointmentAssignmentAudit.deleteMany({ where });
    await db.appointmentAcknowledgment.deleteMany({ where });
    await db.assignmentReminderConfirmation.deleteMany({ where });
    await db.appointmentAssignment.delete({ where: { id } });
  }
}

it
  .runIf(process.env.AGENDA_TEST_PREPARED === "1")
  .each(["batch", "CONFIGURE", "NONE", "KEEP"])(
  "keeps %s scheduling idempotent and cancels outstanding work on completion",
  async (mode) => {
    const target = randomUUID();
    const where = { appointmentId: target };
    await db.timedAppointment.create({
      data: {
        ...sample,
        id: target,
        ownerId,
        calendarId,
        visibility: "SHARED",
        timeZone: "UTC",
        startsAt: at(7200),
        createdAt,
      },
    });
    try {
      await withAssignment(async (assignmentId) => {
        await withSyntheticCustody(async (guarded) => {
          const offsetsMs = [60000];
          const replace = (values: number[]) =>
            replaceGeneralReminderPreferences(
              guarded,
              assistant,
              { offsetsMs: values },
              clock,
            );
          expect(await replace([60000, 60000])).toEqual({
            status: "ok",
            offsetsMs,
          });
          expect(
            await getGeneralReminderPreferences(db, assistant, clock),
          ).toEqual({ status: "ok", offsetsMs });
          const list = () =>
            listAppointmentAssignments(db, assistant, target, null, clock);
          expect(await list()).toMatchObject({
            status: "ok",
            items: [{ id: assignmentId, acknowledgment: "pending" }],
          });
          const complete = () =>
            completeOwnAssignment(
              guarded,
              assistant,
              assignmentId,
              { revision: 1, confirmed: true },
              clock,
            );
          expect(await complete()).toEqual({ status: "unavailable" });
          const recipientIds = [ownerId, assistantId];
          const batch = {
            ...where,
            requestKey: randomUUID(),
            recipientIds,
            observedRecipientIds: recipientIds,
            revision: 1,
            customOffsetMs: offsetsMs,
            confirmed: true,
          };
          const schedule = (input: unknown) =>
            createInitialReminderBatch(guarded, owner, input, clock);
          if (mode === "batch") {
            expect(
              await schedule({ ...batch, observedRecipientIds: [ownerId] }),
            ).toEqual({ status: "version-conflict" });
            expect(await schedule(batch)).toEqual({ status: "created" });
            expect(await schedule(batch)).toEqual({ status: "replayed" });
            expect(await schedule({ ...batch, customOffsetMs: [] })).toEqual({
              status: "idempotency-conflict",
            });
          } else {
            await db.assignmentReminderConfirmation.create({
              data: { ...where, assignmentId, ownerId, createdAt },
            });
            const pending = () =>
              listAssignmentReminderConfirmations(db, owner, target, clock);
            expect(await pending()).toMatchObject({
              status: "ok",
              items: [{ assignmentId, reminders: [] }],
            });
            expect(await schedule(batch)).toEqual({ status: "unavailable" });
            expect(await db.scheduledReminder.count({ where })).toBe(0);
            const existing = randomUUID();
            if (mode === "KEEP") {
              await db.scheduledReminder.create({
                data: {
                  ...where,
                  ownerId,
                  id: existing,
                  recipientId: assistantId,
                  revision: 1,
                  dueAt: at(7140),
                  confirmedAt: createdAt,
                  createdAt,
                  outbox: { create: { id: randomUUID(), createdAt } },
                },
              });
              expect(await pending()).toMatchObject({
                items: [
                  {
                    assignmentId,
                    reminders: [{ id: existing, dueAt: at(7140) }],
                  },
                ],
              });
            }
            const input = {
              assignmentId,
              mode,
              revision: 1,
              requestKey: randomUUID(),
              customOffsetMs: mode === "CONFIGURE" ? offsetsMs : [],
              ...(mode === "KEEP"
                ? {
                    observedReminders: [
                      { id: existing, dueAt: at(7140).toISOString() },
                    ],
                  }
                : {}),
              confirmed: true,
            };
            const confirm = (body: unknown) =>
              confirmAssignmentReminders(guarded, owner, body, clock);
            expect(await confirm({ ...input, revision: 2 })).toEqual({
              status: "version-conflict",
            });
            if (mode === "KEEP") {
              expect(
                await confirm({
                  ...input,
                  observedReminders: [
                    { id: existing, dueAt: at(7141).toISOString() },
                  ],
                }),
              ).toEqual({ status: "version-conflict" });
              expect(
                await confirm({
                  ...input,
                  mode: "NONE",
                  observedReminders: [],
                }),
              ).toEqual({ status: "already-configured" });
            }
            expect(await confirm(input)).toEqual({ status: "created", mode });
            expect(await confirm(input)).toEqual({ status: "replayed", mode });
            expect(
              await confirm({ ...input, requestKey: randomUUID() }),
            ).toEqual({ status: "already-configured" });
            expect(await pending()).toMatchObject({ status: "ok", items: [] });
          }
          const expected =
            mode === "batch"
              ? recipientIds
              : mode === "NONE"
                ? []
                : [assistantId];
          const reminders = await db.scheduledReminder.findMany({ where });
          expect(reminders.map((row) => row.recipientId).sort()).toEqual(
            [...expected].sort(),
          );
          for (const reminder of reminders)
            expect(reminder.dueAt).toEqual(at(7140));
          expect(await replace(offsetsMs)).toEqual({ status: "ok", offsetsMs });
          if (expected.length)
            expect(await replace([])).toEqual({ status: "pending-reminders" });
          expect(
            await acknowledgeOwnAssignment(
              guarded,
              assistant,
              assignmentId,
              { revision: 1 },
              clock,
            ),
          ).toMatchObject({ status: "acknowledged" });
          expect(await list()).toMatchObject({
            status: "ok",
            items: [{ acknowledgment: "acknowledged", completedAt: null }],
          });
          expect(await complete()).toMatchObject({
            status: "completed",
            appointmentCompleted: true,
          });
          expect(await complete()).toMatchObject({
            status: "replayed",
            appointmentCompleted: true,
          });
          expect(await list()).toMatchObject({
            status: "ok",
            items: [{ completedAt: clock() }],
          });
          expect(await db.timedAppointmentAudit.count({ where })).toBe(1);
          expect(
            await db.scheduledReminder.count({
              where: { ...where, cancelledAt: clock() },
            }),
          ).toBe(expected.length);
          expect(
            await db.reminderOutbox.count({
              where: {
                reminder: where,
                cancelledAt: clock(),
                dispatchedAt: null,
              },
            }),
          ).toBe(expected.length);
          expect(await replace([])).toEqual({ status: "ok", offsetsMs: [] });
        });
      }, target);
    } finally {
      await db.reminderOutbox.deleteMany({ where: { reminder: where } });
      await db.scheduledReminder.deleteMany({ where });
      await db.appointmentReminderPreference.deleteMany({ where });
      await db.initialReminderBatch.deleteMany({ where });
      await db.generalReminderPreference.deleteMany({
        where: { userId: assistantId },
      });
      await db.timedAppointmentAudit.deleteMany({ where });
      await db.timedAppointment.delete({ where: { id: target } });
    }
  },
);
it("rolls back a denied acknowledgment and personal completion", async () => {
  await withAssignment(async (id) => {
    expect(
      await acknowledgeOwnAssignment(db, assistant, id, { revision: 1 }, clock),
    ).toEqual({ status: "unavailable" });
    await unchanged();
    expect(
      await completeOwnAssignment(
        db,
        assistant,
        id,
        { revision: 1, confirmed: true },
        clock,
      ),
    ).toEqual({ status: "unavailable" });
    await unchanged();
    expect(
      await db.appointmentAcknowledgment.findFirst({
        where: { assignmentId: id },
      }),
    ).toMatchObject({ acknowledgedAt: null });
    expect(
      await db.appointmentAssignmentAudit.count({
        where: { assignmentId: id },
      }),
    ).toBe(0);
  });
});

it.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "admits one acknowledgment per revision with synthetic custody, without completing a pending change",
  async () => {
    await withAssignment(async (id) => {
      await withSyntheticCustody(async (guarded) => {
        expect(
          await acknowledgeOwnAssignment(
            guarded,
            owner,
            id,
            { revision: 1 },
            clock,
          ),
        ).toEqual({ status: "not-found" });
        expect(
          await acknowledgeOwnAssignment(
            guarded,
            assistant,
            id,
            { revision: 2 },
            clock,
          ),
        ).toEqual({ status: "version-conflict" });
        await unchanged();
        for (const second of [60, 61]) {
          expect(
            await acknowledgeOwnAssignment(
              guarded,
              assistant,
              id,
              { revision: 1 },
              () => at(second),
            ),
          ).toEqual({
            status: "acknowledged",
            revision: 1,
            acknowledgedAt: clock(),
          });
        }
        const where = { assignmentId: id };
        expect(await db.appointmentAssignmentAudit.count({ where })).toBe(1);
        expect(
          await db.internalNotification.findMany({
            where,
            include: { outbox: true },
          }),
        ).toMatchObject([
          {
            kind: "ASSIGNMENT_ACKNOWLEDGED",
            recipientId: ownerId,
            appointmentRevision: 1,
            outbox: { createdAt: clock() },
          },
        ]);
        expect(
          await completeOwnAssignment(
            guarded,
            assistant,
            id,
            { revision: 1, confirmed: true },
            () => at(62),
          ),
        ).toEqual({ status: "unavailable" });
        expect(
          await db.appointmentAssignment.findUnique({ where: { id } }),
        ).toMatchObject({ completedAt: null });
        expect(
          await db.authSession.findFirst({ where: { userId: assistantId } }),
        ).toMatchObject({ lastActivityAt: at(61) });
      });
    });
  },
);

it
  .runIf(process.env.AGENDA_TEST_PREPARED === "1")
  .each([
    "valid",
    "expired",
    "locked",
    "revoked",
    "approval-first",
    "withdrawal-first",
  ])(
  "protects the owner's approval and receipt with a %s challenge",
  async (scenario) => {
    const appointment = randomUUID(),
      request = randomUUID(),
      key = randomUUID();
    const source = await db.appointmentChangeRequest.findUniqueOrThrow({
      where: { id: requestId },
    });
    const requesterId = scenario === "revoked" ? randomUUID() : assistantId;
    await db.timedAppointment.create({
      data: {
        ...sample,
        id: appointment,
        ownerId,
        calendarId,
        visibility: "SHARED",
        timeZone: "UTC",
        startsAt: at(7200),
        createdAt: requestCreatedAt,
      },
    });
    try {
      if (scenario === "revoked") {
        await db.user.create({ data: { id: requesterId } });
        await db.ownerAssistantLink.create({
          data: {
            id: randomUUID(),
            ownerId,
            assistantId: requesterId,
            status: "ACTIVE",
            revision: 1,
          },
        });
      }
      await db.appointmentChangeRequest.create({
        data: {
          ...source,
          requesterId,
          id: request,
          createdAt,
          expiresAt: at(7 * 24 * 3600),
          appointmentId: appointment,
          requestKey: randomUUID(),
          patch: { title: "Nuevo" },
        },
      });
      await withSyntheticCustody(async (guarded, onNextPrepared) => {
        let code = "",
          second = 60;
        const service = createApprovalChallengeService({
          prisma: guarded,
          clock: () => at(second),
          hmacKey: randomBytes(32),
          admit: async () => true,
          provider: async (mail) => {
            code = mail.code;
            return "accepted";
          },
          apply: applyApprovedChange,
        });
        const challenge = await service.start(owner, request, randomUUID());
        if (challenge?.status !== "created" || !code)
          throw new Error("Missing synthetic challenge");
        const challengeId = challenge.challengeId;
        const approve = (token: string, value: string) =>
          service.approve(token, request, challengeId, key, value);
        const wrong = (code[0] === "A" ? "B" : "A") + code.slice(1);
        expect(await approve(assistant, code)).toBe("denied");
        expect(await approve(owner, wrong)).toBe("denied");
        expect(
          await db.approvalChallenge.findUnique({ where: { id: challengeId } }),
        ).toMatchObject({ attemptCount: 1, invalidatedAt: null });
        expect(
          await db.timedAppointment.findUnique({ where: { id: appointment } }),
        ).toMatchObject({ version: 1, title: sample.title });
        if (scenario === "locked") {
          for (let i = 1; i < 5; i++)
            expect(await approve(owner, wrong)).toBe("denied");
          expect(
            await db.approvalChallenge.findUnique({
              where: { id: challengeId },
            }),
          ).toMatchObject({ attemptCount: 5 });
        }
        if (scenario === "revoked") {
          await db.ownerAssistantLink.update({
            where: {
              ownerId_assistantId: { ownerId, assistantId: requesterId },
            },
            data: { revision: 2, status: "REVOKED" },
          });
        }
        second = scenario === "expired" ? 240 : 239;
        const withdraw = () =>
          resolveAppointmentChangeRequest(
            guarded,
            assistant,
            "WITHDRAW",
            { requestId: request },
            () => at(second),
          );
        const expectSingleResolution = async (recipientId: string) => {
          expect(
            await db.internalNotification.findMany({
              where: { changeRequestId: request },
              select: { recipientId: true },
            }),
          ).toEqual([{ recipientId }]);
          expect(
            await db.internalNotificationOutbox.count({
              where: { notification: { changeRequestId: request } },
            }),
          ).toBe(1);
        };
        if (scenario === "withdrawal-first") {
          onNextPrepared(async () => {
            await expect(approve(owner, code)).rejects.toThrow(
              "Local recovery protection unavailable",
            );
          });
          expect(await withdraw()).toEqual({ status: "resolved" });
          expect(await approve(owner, code)).toBe("denied");
          expect(await withdraw()).toEqual({ status: "resolution-replayed" });
          expect(
            await db.appointmentChangeRequest.findUniqueOrThrow({
              where: { id: request },
            }),
          ).toMatchObject({ status: "WITHDRAWN", resolvedBy: assistantId });
          expect(
            await db.approvalReceipt.count({ where: { requestId: request } }),
          ).toBe(0);
          expect(
            await db.timedAppointment.findUniqueOrThrow({
              where: { id: appointment },
            }),
          ).toMatchObject({ version: 1, title: sample.title });
          await expectSingleResolution(ownerId);
          return;
        }
        if (scenario === "approval-first") {
          onNextPrepared(async () => {
            await expect(withdraw()).rejects.toThrow(
              "Local recovery protection unavailable",
            );
          });
        } else if (scenario !== "valid") {
          expect(await approve(owner, code)).toBe("denied");
          expect(
            await db.approvalReceipt.count({ where: { requestId: request } }),
          ).toBe(0);
          expect(
            await db.timedAppointment.findUnique({
              where: { id: appointment },
            }),
          ).toMatchObject({ version: 1, title: sample.title });
          expect(
            await db.appointmentChangeRequest.findUnique({
              where: { id: request },
            }),
          ).toMatchObject({ status: "PENDING" });
          return;
        }
        expect(await approve(owner, code)).toBe("applied");
        if (scenario === "approval-first") {
          expect(await withdraw()).toEqual({ status: "state-conflict" });
          await expectSingleResolution(assistantId);
        }
        expect(await approve(owner, code)).toBe("replayed");
        expect(await approve(owner, wrong)).toBe("idempotency-conflict");
        expect(
          await db.approvalReceipt.count({ where: { requestId: request } }),
        ).toBe(1);
        expect(
          await db.timedAppointment.findUnique({ where: { id: appointment } }),
        ).toMatchObject({ version: 2, title: "Nuevo" });
        expect(
          await db.appointmentChangeRequest.findUnique({
            where: { id: request },
          }),
        ).toMatchObject({ status: "APPLIED", resolvedBy: ownerId });
        expect(
          await db.internalNotification.count({
            where: { changeRequestId: request, recipientId: assistantId },
          }),
        ).toBe(1);
      });
    } finally {
      const where = { requestId: request };
      await db.approvalReceipt.deleteMany({ where });
      await db.approvalStartReceipt.deleteMany({ where });
      await db.approvalChallenge.deleteMany({ where });
      await db.internalNotificationOutbox.deleteMany({
        where: { notification: { changeRequestId: request } },
      });
      await db.internalNotification.deleteMany({
        where: { changeRequestId: request },
      });
      await db.appointmentChangeRequestAudit.deleteMany({ where });
      await db.appointmentChangeRequest.deleteMany({ where: { id: request } });
      if (scenario === "revoked") {
        await db.ownerAssistantLink.deleteMany({
          where: { ownerId, assistantId: requesterId },
        });
        await db.user.deleteMany({ where: { id: requesterId } });
      }
      await db.timedAppointmentRevision.deleteMany({
        where: { appointmentId: appointment },
      });
      await db.timedAppointmentAudit.deleteMany({
        where: { appointmentId: appointment },
      });
      await db.timedAppointment.delete({ where: { id: appointment } });
    }
  },
);

it
  .runIf(process.env.AGENDA_TEST_PREPARED === "1")
  .each(["valid", "overlap", "stale", "revoked"])(
  "applies a proposed schedule with owner approval: %s",
  async (scenario) => {
    const appointment = randomUUID(),
      reminder = randomUUID(),
      conflict = randomUUID();
    const proposed = {
      startsAt: at(10800).toISOString(),
      endsAt: at(14400).toISOString(),
      timeZone: "UTC",
    };
    await db.timedAppointment.create({
      data: {
        ...sample,
        id: appointment,
        ownerId,
        calendarId,
        visibility: "SHARED",
        timeZone: "UTC",
        startsAt: at(7200),
        createdAt,
      },
    });
    let request = randomUUID();
    try {
      await withAssignment(async (assignmentId) => {
        await db.scheduledReminder.create({
          data: {
            id: reminder,
            ownerId,
            appointmentId: appointment,
            recipientId: ownerId,
            revision: 1,
            createdAt,
            confirmedAt: createdAt,
            dueAt: at(1800),
            outbox: { create: { id: randomUUID(), createdAt } },
          },
        });
        await withSyntheticCustody(async (guarded) => {
          const created = await createAppointmentChangeRequest(
            guarded,
            assistant,
            {
              appointmentId: appointment,
              baseVersion: 1,
              requestKey: randomUUID(),
              patch: { schedule: proposed },
            },
            clock,
          );
          if (created.status !== "created") throw Error(created.status);
          request = created.requestId;
          const detail = await queryOwnChangeRequests(guarded, owner, clock, {
            kind: "detail",
            id: request,
          });
          expect(detail).toMatchObject({
            status: "ok",
            items: [
              {
                patch: { schedule: proposed },
                current: { startsAt: at(7200), endsAt: null, timeZone: "UTC" },
                versionMatches: true,
              },
            ],
          });
          let code = "";
          const service = createApprovalChallengeService({
            prisma: guarded,
            clock,
            hmacKey: randomBytes(32),
            admit: async () => true,
            provider: async (mail) => {
              code = mail.code;
              return "accepted";
            },
            apply: applyApprovedChange,
          });
          const challenge = await service.start(owner, request, randomUUID());
          if (challenge.status !== "created") throw Error(challenge.status);
          if (scenario === "overlap")
            await db.timedAppointment.create({
              data: {
                ...sample,
                id: conflict,
                ownerId,
                calendarId,
                visibility: "PRIVATE",
                timeZone: "UTC",
                startsAt: at(12000),
                createdAt,
              },
            });
          if (scenario === "stale")
            await db.timedAppointment.update({
              where: { id: appointment },
              data: { version: 2 },
            });
          if (scenario === "revoked")
            await db.ownerAssistantLink.update({
              where: { ownerId_assistantId: { ownerId, assistantId } },
              data: { status: "REVOKED", revision: 2 },
            });
          const key = randomUUID();
          expect(
            await service.approve(
              assistant,
              request,
              challenge.challengeId,
              key,
              code,
            ),
          ).toBe("denied");
          const result = await service.approve(
            owner,
            request,
            challenge.challengeId,
            key,
            code,
          );
          expect(result).toBe(scenario === "valid" ? "applied" : "denied");
          const saved = await db.timedAppointment.findUniqueOrThrow({
            where: { id: appointment },
          });
          expect(saved.startsAt).toEqual(
            scenario === "valid" ? at(10800) : at(7200),
          );
          const savedReminder = await db.scheduledReminder.findUniqueOrThrow({
            where: { id: reminder },
            include: { outbox: true },
          });
          expect(!!savedReminder.cancelledAt).toBe(scenario === "valid");
          expect(!!savedReminder.outbox?.cancelledAt).toBe(
            scenario === "valid",
          );
          const ack = await db.appointmentAcknowledgment.findUnique({
            where: { assignmentId_revision: { assignmentId, revision: 2 } },
          });
          expect(!!ack).toBe(scenario === "valid");
          if (scenario === "valid")
            expect(
              await service.approve(
                owner,
                request,
                challenge.challengeId,
                key,
                code,
              ),
            ).toBe("replayed");
        });
      }, appointment);
    } finally {
      if (scenario === "revoked")
        await db.ownerAssistantLink.updateMany({
          where: { ownerId, assistantId, status: "REVOKED" },
          data: { status: "ACTIVE", revision: { increment: 1 } },
        });
      await db.reminderOutbox.deleteMany({ where: { reminderId: reminder } });
      await db.scheduledReminder.deleteMany({ where: { id: reminder } });
      await db.approvalReceipt.deleteMany({ where: { requestId: request } });
      await db.approvalStartReceipt.deleteMany({
        where: { requestId: request },
      });
      await db.approvalChallenge.deleteMany({ where: { requestId: request } });
      await db.internalNotificationOutbox.deleteMany({
        where: { notification: { changeRequestId: request } },
      });
      await db.internalNotification.deleteMany({
        where: { changeRequestId: request },
      });
      await db.appointmentChangeRequestAudit.deleteMany({
        where: { requestId: request },
      });
      await db.appointmentChangeRequest.deleteMany({
        where: { id: request || "00000000-0000-4000-8000-000000000000" },
      });
      await db.timedAppointmentRevision.deleteMany({
        where: { appointmentId: appointment },
      });
      await db.timedAppointmentAudit.deleteMany({
        where: { appointmentId: appointment },
      });
      await db.timedAppointment.deleteMany({
        where: { id: { in: [appointment, conflict] } },
      });
    }
  },
  30000,
);
