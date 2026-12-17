import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { mutateCollaboration } from "./collaboration-mutation.js";
import { lockCivilDelivery } from "./reminder-civil.js";
import {
  lockTimedDelivery,
  type ReminderDeliveryProvider,
} from "./reminder-worker.js";

const uuid = z.uuid().transform((id) => id.toLowerCase());
const source = z.union([
  z.strictObject({ outboxId: uuid, reservation: z.string(), sessionId: uuid }),
  z.strictObject({ civilReminderId: uuid, sessionId: uuid }),
]);
const scope = "expo-lab";
const denied = { status: "denied" } as const;
type Outcome = "accepted" | "rejected" | "uncertain";

type LiveSchedule = {
  now(): Date;
  // Arm a single live tick. Return null for a missed tick, abort on a
  // discontinuity or recovery. Never rebuild this signal from stored work.
  waitForDue(dueMs: number): Promise<AbortSignal | null>;
  // Explicit lab decision for this registration. Unknown must suppress push.
  isSilent(registrationId: string, dueMs: number): boolean | null;
};

async function lockSource(
  tx: Prisma.TransactionClient,
  job: z.infer<typeof source>,
  registrationId: string,
  now: Date,
) {
  if (!Number.isFinite(now.getTime())) return null;
  const row =
    "outboxId" in job
      ? await lockTimedDelivery(
          tx,
          job.outboxId,
          job.sessionId,
          job.reservation,
          now,
        )
      : await lockCivilDelivery(tx, job.civilReminderId, job.sessionId, now);
  if (!row) return null;
  const [device] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM push_devices WHERE id=${registrationId}::uuid
      AND session_id=${job.sessionId}::uuid AND revoked_at IS NULL
      AND consented_at<=${row.consentBy} FOR UPDATE
  `;
  return device ? row : null;
}

function ticketOutcome(ticket: unknown): Outcome {
  if (ticket && typeof ticket === "object" && "status" in ticket) {
    if (ticket.status === "rejected") return "rejected";
    if (
      ticket.status === "accepted" &&
      "ticketId" in ticket &&
      typeof ticket.ticketId === "string" &&
      /^[A-Za-z0-9_-]{1,256}$/.test(ticket.ticketId)
    )
      return "accepted";
  }
  return "uncertain";
}

/** Synthetic lab only. No startup binding, provider defaults or recovery path.
 * A ticket means acceptance by the transport, never receipt or human reading. */
export async function deliverLiveReminderInLab(
  db: PrismaClient,
  input: unknown,
  schedule: LiveSchedule,
  transport: ReminderDeliveryProvider,
): Promise<Outcome | "denied"> {
  if (
    process.env.NODE_ENV !== "test" ||
    process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
    process.env.AGENDA_TEST_PREPARED !== "1"
  )
    return "denied";
  const parsed = source.safeParse(input);
  const registration = uuid.safeParse(transport.registrationId);
  if (!parsed.success || !registration.success) return "denied";
  const job = parsed.data,
    registrationId = registration.data;
  const identity =
    "outboxId" in job
      ? { outboxId: job.outboxId }
      : { civilReminderId: job.civilReminderId };
  const lock = (tx: Prisma.TransactionClient) =>
    lockSource(tx, job, registrationId, schedule.now());

  // No transaction or lock is held while waiting. Starting at dueAt or
  // later is recovery and must never enter the live path, even on a restart.
  const armed = await mutateCollaboration(db, async (tx, admit) => {
    const row = await lock(tx);
    if (
      !row ||
      row.attemptedAt ||
      (await tx.reminderDeliveryAttempt.count({ where: identity }))
    )
      return denied;
    await admit();
    if (!(schedule.now() < row.dueAt)) return denied;
    return { status: "armed" as const, dueMs: row.dueAt.getTime() };
  });
  if (armed.status !== "armed") return "denied";
  const { dueMs } = armed;
  const signal = await schedule.waitForDue(dueMs);
  if (!signal || signal.aborted) return "denied";
  const live = (now: Date, until: number) =>
    now.getTime() >= dueMs &&
    now.getTime() < until &&
    schedule.isSilent(registrationId, dueMs) === false &&
    !signal.aborted;

  // Commit uncertainty before any possible effect. A crash here must
  // suppress another first attempt, including after the reservation expires.
  const idempotencyKey = randomUUID();
  const claim = await mutateCollaboration(db, async (tx, admit) => {
    const row = await lock(tx);
    if (
      !row ||
      row.dueAt.getTime() !== dueMs ||
      row.attemptedAt ||
      (await tx.reminderDeliveryAttempt.count({ where: identity }))
    )
      return denied;
    await admit();
    const attemptedAt = schedule.now();
    if (!live(attemptedAt, row.validUntil)) return denied;
    await tx.reminderDeliveryAttempt.create({
      data: {
        ...identity,
        registrationId,
        idempotencyKey,
        providerScope: scope,
        attemptedAt,
        outcome: "uncertain",
      },
    });
    if ("outboxId" in job)
      await tx.reminderOutbox.update({
        where: { id: job.outboxId },
        data: { deliveryAttemptedAt: attemptedAt },
      });
    return { status: "registered" as const, attemptedAt };
  });
  if (claim.status !== "registered") return "denied";

  // Only this invocation has the freshly committed key. Reacquire the
  // revocation locks, validate the exact attempt and admit again. No retry.
  try {
    const result = await mutateCollaboration(db, async (tx, admit) => {
      const row = await lock(tx);
      if (
        !row ||
        row.dueAt.getTime() !== dueMs ||
        ("outboxId" in job &&
          row.attemptedAt?.getTime() !== claim.attemptedAt.getTime())
      )
        return denied;
      const [original] = await tx.$queryRaw<Array<{ idempotency_key: string }>>`
        SELECT idempotency_key FROM reminder_delivery_attempts
        WHERE idempotency_key=${idempotencyKey}::uuid AND registration_id=${registrationId}::uuid
          AND provider_scope=${scope} AND outcome='uncertain' AND attempted_at=${claim.attemptedAt}
          AND outbox_id IS NOT DISTINCT FROM ${"outboxId" in job ? job.outboxId : null}::uuid
          AND civil_reminder_id IS NOT DISTINCT FROM ${"civilReminderId" in job ? job.civilReminderId : null}::uuid
        FOR UPDATE`;
      if (!original) return denied;
      await admit();
      const now = schedule.now();
      if (
        !live(now, row.validUntil) ||
        now < claim.attemptedAt ||
        transport.registrationId !== registrationId
      )
        return denied;
      const outcome = ticketOutcome(
        await transport.send({ opaqueReference: randomUUID(), idempotencyKey }),
      );
      if (outcome === "uncertain") return denied;
      await tx.reminderDeliveryAttempt.update({
        where: { idempotencyKey },
        data: { outcome },
      });
      if (outcome === "accepted" && "outboxId" in job)
        await tx.reminderOutbox.update({
          where: { id: job.outboxId },
          data: { dispatchedAt: now },
        });
      return { status: "ok" as const, outcome };
    });
    return result.status === "ok" ? result.outcome : "uncertain";
  } catch {
    // Exceptions or lost confirmations cannot authorize another send.
    return "uncertain";
  }
}
