import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createExpoPushTransport } from "../src/expo-push.js";
import { hashPasswordBytes } from "../src/password-hash.js";
import { createPushDeviceService } from "../src/push-devices.js";
import {
  changeCivilReminders,
  expireCivilReminders,
} from "../src/reminder-civil.js";
import { deliverLiveReminderInLab } from "../src/reminder-delivery.js";
import { createConfirmedReminders } from "../src/reminder-service.js";
import {
  reserveReminder,
  type ReminderDeliveryProvider,
} from "../src/reminder-worker.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

const url = process.env.DATABASE_URL;
if (
  !url ||
  process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
  new URL(url).hostname !== "127.0.0.1" ||
  new URL(url).pathname !== "/agenda_test" ||
  !["postgresql:", "postgres:"].includes(new URL(url).protocol) ||
  !["", "?schema=public"].includes(new URL(url).search)
)
  throw new Error("Requires isolated synthetic agenda_test");

describe.runIf(process.env.AGENDA_TEST_PREPARED === "1")(
  "live reminder lab",
  () => {
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    });
    const ownerId = randomUUID(),
      calendarId = randomUUID();
    const createdAt = new Date("2026-12-17T11:58:00Z");
    const dueAt = new Date("2026-12-17T12:00:00Z");
    const dueMs = dueAt.getTime();
    const startsAt = new Date(dueMs + 60000);
    const sample = {
      ownerId,
      calendarId,
      title: "Privada",
      place: "Local",
      reason: "Ficticio",
      modality: "VIRTUAL",
      priority: "NORMAL",
      visibility: "PRIVATE",
      createdAt,
    };
    const token = "ExpoPushToken[synthetic_delivery]";
    const deviceId = randomUUID();
    let sessionId: string, accessToken: string, registrationId: string;
    const keyPair = {
      encryptionKey: randomBytes(32),
      digestKey: randomBytes(32),
    };
    beforeAll(async () => {
      await db.user.create({
        data: { id: ownerId, calendar: { create: { id: calendarId } } },
      });
      await db.userCredential.create({
        data: {
          userId: ownerId,
          localPart: ownerId,
          domainAscii: "example.invalid",
          passwordHash: await hashPasswordBytes(randomBytes(32)),
          verifiedAt: createdAt,
        },
      });
      const auth = await db.$transaction((tx) =>
        issueAuthenticatedSession(tx, ownerId, null, createdAt),
      );
      if (auth.status !== "issued")
        throw new Error("Synthetic session unavailable");
      ({ sessionId, accessToken } = auth);
      await withSyntheticCustody(async (prisma) => {
        const service = createPushDeviceService({
          prisma,
          clock: () => createdAt,
          ...keyPair,
        });
        expect(
          await service.register(accessToken, {
            token,
            deviceId,
            requestKey: randomUUID(),
            consent: true,
          }),
        ).toEqual({ status: "registered" });
        registrationId = (
          await db.pushDevice.findFirstOrThrow({
            where: { sessionId, deviceId },
          })
        ).id;
      });
    });
    afterAll(async () => {
      try {
        await db.reminderDeliveryAttempt.deleteMany({
          where: { registration: { userId: ownerId } },
        });
        await db.pushDeviceAudit.deleteMany({ where: { actorId: ownerId } });
        await db.pushDeviceReceipt.deleteMany({ where: { userId: ownerId } });
        await db.pushDevice.deleteMany({ where: { userId: ownerId } });
        await db.reminderOutbox.deleteMany({
          where: { reminder: { ownerId } },
        });
        await db.scheduledReminder.deleteMany({ where: { ownerId } });
        await db.appointmentReminderPreference.deleteMany({
          where: { ownerId },
        });
        await db.generalReminderPreference.deleteMany({
          where: { userId: ownerId },
        });
        await db.timedAppointment.deleteMany({ where: { ownerId } });
        await db.civilReminder.deleteMany({ where: { ownerId } });
        await db.civilAppointment.deleteMany({ where: { ownerId } });
        await db.refreshToken.deleteMany({
          where: { session: { userId: ownerId } },
        });
        await db.authSession.deleteMany({ where: { userId: ownerId } });
        await db.userCredential.deleteMany({ where: { userId: ownerId } });
        await db.calendar.deleteMany({ where: { ownerId } });
        await db.user.deleteMany({ where: { id: ownerId } });
      } finally {
        await db.$disconnect();
      }
    });
    async function timed(prisma: PrismaClient) {
      const appointmentId = randomUUID();
      await db.timedAppointment.create({
        data: { ...sample, id: appointmentId, timeZone: "UTC", startsAt },
      });
      expect(
        await createConfirmedReminders(
          prisma,
          accessToken,
          {
            appointmentId,
            recipientId: ownerId,
            revision: 1,
            confirmed: true,
            customOffsetMs: [60000, 60000],
          },
          () => createdAt,
        ),
      ).toEqual({ status: "created" });
      const rows = await db.reminderOutbox.findMany({
        where: { reminder: { appointmentId } },
      });
      expect(rows).toHaveLength(1);
      const outboxId = rows[0].id;
      const reserved = await reserveReminder(
        prisma,
        outboxId,
        sessionId,
        dueAt,
        () => createdAt,
      );
      if (!reserved) throw new Error("Expected reservation");
      return { appointmentId, job: { outboxId, sessionId, ...reserved } };
    }
    async function civil(prisma: PrismaClient) {
      const appointmentId = randomUUID();
      await db.civilAppointment.create({
        data: {
          ...sample,
          id: appointmentId,
          temporalType: "DATE_ONLY",
          startDate: new Date("2026-12-17T00:00:00Z"),
        },
      });
      expect(
        await changeCivilReminders(
          prisma,
          accessToken,
          "create",
          {
            appointmentId,
            revision: 1,
            confirmed: true,
            timeZone: "UTC",
            anchors: [dueAt.toISOString()],
          },
          () => createdAt,
        ),
      ).toEqual({ status: "created" });
      const row = await db.civilReminder.findFirstOrThrow({
        where: { appointmentId },
      });
      return { civilReminderId: row.id, sessionId };
    }
    function schedule(atTick?: () => Promise<void>) {
      let time = dueMs - 1;
      const controller = new AbortController();
      return {
        controller,
        now: () => new Date(time),
        waitForDue: async (ms: number) => {
          expect(ms).toBe(dueMs);
          await atTick?.();
          time = ms;
          return controller.signal;
        },
        isSilent: () => false,
      };
    }
    function provider(send: ReminderDeliveryProvider["send"] = vi.fn()) {
      return { registrationId, send };
    }

    it("commits the attempt before Expo and sends only a neutral reference once", async () => {
      await withSyntheticCustody(async (prisma, onNextPrepared) => {
        const { job } = await timed(prisma);
        const fetchStub = vi.fn(async (_url: unknown, _init?: RequestInit) =>
          Response.json({ data: { status: "ok", id: "synthetic_ticket" } }),
        );
        vi.stubGlobal("fetch", fetchStub);
        const expo = createExpoPushTransport({
          accessToken: "synthetic",
          timeoutMs: 1000,
        });
        let visible: unknown;
        const send = vi.fn<ReminderDeliveryProvider["send"]>(async (input) => {
          visible = await db.reminderDeliveryAttempt.findUnique({
            where: { idempotencyKey: input.idempotencyKey },
          });
          return expo.send(token, input.opaqueReference);
        });
        try {
          const transport = provider(send);
          let prepared = false;
          onNextPrepared(async () => {
            prepared = true;
            expect(send).not.toHaveBeenCalled();
          });
          expect(
            await deliverLiveReminderInLab(prisma, job, schedule(), transport),
          ).toBe("accepted");
          expect(prepared).toBe(true);
          expect(visible).toMatchObject({
            outboxId: job.outboxId,
            registrationId,
            outcome: "uncertain",
            attemptedAt: dueAt,
          });
          expect(fetchStub).toHaveBeenCalledTimes(1);
          expect(JSON.parse(String(fetchStub.mock.calls[0][1]?.body))).toEqual({
            to: token,
            body: "Tienes un aviso nuevo.",
            data: { reference: send.mock.calls[0][0].opaqueReference },
          });
          expect(
            await db.reminderOutbox.findUnique({ where: { id: job.outboxId } }),
          ).toMatchObject({ dispatchedAt: dueAt, deliveryAttemptedAt: dueAt });
          expect(
            await db.reminderDeliveryAttempt.findUnique({
              where: { idempotencyKey: send.mock.calls[0][0].idempotencyKey },
            }),
          ).toMatchObject({ outcome: "accepted" });
          expect(
            await deliverLiveReminderInLab(prisma, job, schedule(), transport),
          ).toBe("denied");
          expect(send).toHaveBeenCalledTimes(1);
        } finally {
          vi.unstubAllGlobals();
        }
      });
    });

    it("does not arm recovery, deliver early, bypass custody or defer silent push", async () => {
      await withSyntheticCustody(async (prisma) => {
        const { job } = await timed(prisma);
        const transport = provider();
        const tick = schedule();
        expect(await deliverLiveReminderInLab(db, job, tick, transport)).toBe(
          "denied",
        );
        expect(
          await deliverLiveReminderInLab(
            prisma,
            { ...job, reservation: "invalid" },
            tick,
            transport,
          ),
        ).toBe("denied");
        expect(
          await deliverLiveReminderInLab(prisma, job, tick, {
            ...transport,
            registrationId: randomUUID(),
          }),
        ).toBe("denied");
        for (const changes of [
          { now: () => dueAt },
          { now: () => new Date(dueMs + 1) },
          { waitForDue: async () => null },
          { waitForDue: async () => new AbortController().signal },
          { isSilent: () => true },
          { isSilent: () => null },
        ])
          expect(
            await deliverLiveReminderInLab(
              prisma,
              job,
              { ...schedule(), ...changes },
              transport,
            ),
          ).toBe("denied");
        expect(transport.send).not.toHaveBeenCalled();
        expect(
          await db.reminderDeliveryAttempt.count({
            where: { outboxId: job.outboxId },
          }),
        ).toBe(0);
      });
    });

    it("lets only one of two armed workers deliver the same notice", async () => {
      await withSyntheticCustody(async (prisma) => {
        const { job } = await timed(prisma);
        const transport = provider(
          vi.fn(async () => ({ status: "accepted", ticketId: "local" })),
        );
        const first = schedule(async () => {
          // The second worker completes after the first preflight but
          // before that worker reacquires its locks.
          expect(
            await deliverLiveReminderInLab(prisma, job, schedule(), transport),
          ).toBe("accepted");
        });
        expect(
          await deliverLiveReminderInLab(prisma, job, first, transport),
        ).toBe("denied");
        expect(transport.send).toHaveBeenCalledTimes(1);
        expect(
          await db.reminderDeliveryAttempt.count({
            where: { outboxId: job.outboxId },
          }),
        ).toBe(1);
      });
    });

    it("honors a session revoked during the wait without affecting another session", async () => {
      await withSyntheticCustody(async (prisma) => {
        const job = await civil(prisma);
        const second = await db.$transaction((tx) =>
          issueAuthenticatedSession(tx, ownerId, null, createdAt),
        );
        if (second.status !== "issued")
          throw new Error("Second synthetic session unavailable");
        const otherDevice = randomUUID();
        const service = createPushDeviceService({
          prisma,
          clock: () => createdAt,
          ...keyPair,
        });
        expect(
          await service.register(second.accessToken, {
            token: "ExpoPushToken[synthetic_other]",
            deviceId: otherDevice,
            requestKey: randomUUID(),
            consent: true,
          }),
        ).toEqual({ status: "registered" });
        const other = await db.pushDevice.findFirstOrThrow({
          where: { sessionId: second.sessionId, deviceId: otherDevice },
        });
        const transport = { ...provider(), registrationId: other.id };
        const tick = schedule(async () => {
          await db.authSession.update({
            where: { id: second.sessionId },
            data: { revokedAt: dueAt },
          });
        });
        expect(
          await deliverLiveReminderInLab(
            prisma,
            { ...job, sessionId: second.sessionId },
            tick,
            transport,
          ),
        ).toBe("denied");
        expect(transport.send).not.toHaveBeenCalled();
        expect(
          await db.pushDevice.findUnique({
            where: { id: registrationId },
            select: { revokedAt: true },
          }),
        ).toEqual({ revokedAt: null });
      });
    });

    it("rechecks preferences, cancellation and revision after arming", async () => {
      await withSyntheticCustody(async (prisma) => {
        const transport = provider();
        for (const change of ["removed", "cancelled", "edited"]) {
          const { appointmentId, job } = await timed(prisma);
          const tick = schedule(async () => {
            if (change === "removed")
              await db.appointmentReminderPreference.deleteMany({
                where: { appointmentId },
              });
            else
              await db.timedAppointment.update({
                where: { id: appointmentId },
                data:
                  change === "cancelled"
                    ? { cancelledAt: dueAt }
                    : { version: 2 },
              });
          });
          expect(
            await deliverLiveReminderInLab(prisma, job, tick, transport),
          ).toBe("denied");
        }
        expect(transport.send).not.toHaveBeenCalled();
      });
    });

    it("persists rejection and uncertainty without retrying a civil or timed delivery", async () => {
      await withSyntheticCustody(async (prisma) => {
        for (const mode of ["rejected", "exception", "invalid"]) {
          const job =
            mode === "rejected"
              ? await civil(prisma)
              : (await timed(prisma)).job;
          const send = vi.fn(async () => {
            if (mode === "exception") throw new Error("synthetic failure");
            return mode === "invalid"
              ? { status: "accepted" }
              : { status: "rejected", error: "other" };
          });
          const outcome = mode === "rejected" ? "rejected" : "uncertain";
          expect(
            await deliverLiveReminderInLab(
              prisma,
              job,
              schedule(),
              provider(send),
            ),
          ).toBe(outcome);
          const where =
            "outboxId" in job
              ? { outboxId: job.outboxId }
              : { civilReminderId: job.civilReminderId };
          expect(
            await db.reminderDeliveryAttempt.findMany({
              where,
              select: { outcome: true },
            }),
          ).toEqual([{ outcome }]);
          expect(
            await deliverLiveReminderInLab(
              prisma,
              job,
              schedule(),
              provider(send),
            ),
          ).toBe("denied");
          expect(send).toHaveBeenCalledTimes(1);
        }
      });
    });

    it("never replays a civil reminder expired at recovery or a tick interrupted after PREPARE", async () => {
      await withSyntheticCustody(async (prisma, onNextPrepared) => {
        const job = await civil(prisma);
        const transport = provider();
        expect(
          await deliverLiveReminderInLab(
            prisma,
            job,
            schedule(async () => {
              await expireCivilReminders(prisma, () => dueAt);
            }),
            transport,
          ),
        ).toBe("denied");
        const pending = await civil(prisma);
        const tick = schedule();
        onNextPrepared(async () => tick.controller.abort());
        expect(
          await deliverLiveReminderInLab(prisma, pending, tick, transport),
        ).toBe("uncertain");
        expect(
          await deliverLiveReminderInLab(
            prisma,
            pending,
            schedule(),
            transport,
          ),
        ).toBe("denied");
        expect(transport.send).not.toHaveBeenCalled();
      });
    });

    it("honors withdrawal between arming and delivery", async () => {
      await withSyntheticCustody(async (prisma) => {
        const { job } = await timed(prisma);
        const transport = provider();
        const service = createPushDeviceService({
          prisma,
          clock: () => dueAt,
          ...keyPair,
        });
        const tick = schedule(async () => {
          expect(await service.revoke(accessToken, { deviceId })).toEqual({
            status: "revoked",
          });
        });
        expect(
          await deliverLiveReminderInLab(prisma, job, tick, transport),
        ).toBe("denied");
        expect(transport.send).not.toHaveBeenCalled();
        expect(
          await db.scheduledReminder.count({
            where: {
              outbox: { id: job.outboxId },
              cancelledAt: null,
              processedAt: null,
            },
          }),
        ).toBe(1);
      });
    });
  },
);
