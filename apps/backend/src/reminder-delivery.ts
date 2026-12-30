import {
  createDecipheriv,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { mutateCollaboration } from "./collaboration-mutation.js";
import type { createExpoPushTransport } from "./expo-push.js";
import { lockCivilDelivery } from "./reminder-civil.js";
import {
  lockTimedDelivery,
  lockTimedReceipt,
  type ReminderDeliveryProvider,
} from "./reminder-worker.js";

const uuid = z.uuid().transform((id) => id.toLowerCase());
const source = z.union([
  z.strictObject({ outboxId: uuid, reservation: z.string(), sessionId: uuid }),
  z.strictObject({ civilReminderId: uuid, sessionId: uuid }),
]);
const receiptSource = z.union([
  z.strictObject({ outboxId: uuid, sessionId: uuid }),
  z.strictObject({ civilReminderId: uuid, sessionId: uuid }),
]);
const scope = "expo-lab";
const denied = { status: "denied" } as const;
type Outcome = "accepted" | "rejected" | "uncertain";
type ReceiptStatus = "pending" | "uncertain" | "provider-accepted" | "rejected";
type Destination = Omit<ReminderDeliveryProvider, "send">;
const ticketPattern = /^[A-Za-z0-9_-]{1,256}$/;

function labEnabled() {
  return (
    process.env.NODE_ENV === "test" &&
    process.env.AGENDA_ALLOW_SYNTHETIC_DB === "1" &&
    process.env.AGENDA_TEST_PREPARED === "1"
  );
}

type Device = {
  user_id: string;
  session_id: string;
  device_id: string;
  payload_digest: string;
  token_digest: string;
  token_ciphertext: Uint8Array;
  token_nonce: Uint8Array;
  token_tag: Uint8Array;
};

// The AAD and both MACs are the push-device-v1 contract in push-devices.ts.
// Verify the registration receipt as well as the address, even if two devices
// belong to the same session. Never recover the address from a job or client.
function registered(device: Device, transport: Destination) {
  const { encryptionKey, digestKey } = transport;
  if (
    !(encryptionKey instanceof Uint8Array) ||
    encryptionKey.length !== 32 ||
    !(digestKey instanceof Uint8Array) ||
    digestKey.length < 32 ||
    (digestKey.length === 32 && timingSafeEqual(encryptionKey, digestKey))
  )
    return false;
  const expected = createHmac("sha256", digestKey)
    .update(
      JSON.stringify([
        "push-device-v1",
        "register",
        device.user_id,
        device.session_id,
        device.device_id,
        device.token_digest,
      ]),
    )
    .digest("hex");
  return (
    /^[a-f0-9]{64}$/.test(device.payload_digest) &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(device.payload_digest))
  );
}

// Only called with the consent row locked and admission rechecked. Clear
// even unauthenticated output if final() rejects the GCM tag.
function sendRegistered(device: Device, transport: ReminderDeliveryProvider) {
  const cipher = createDecipheriv(
    "aes-256-gcm",
    transport.encryptionKey,
    device.token_nonce,
  );
  cipher.setAAD(
    Buffer.from(
      JSON.stringify([
        "push-device-v1",
        device.user_id,
        device.session_id,
        device.device_id,
      ]),
    ),
  );
  cipher.setAuthTag(device.token_tag);
  const plaintext = cipher.update(device.token_ciphertext);
  try {
    if (cipher.final().length !== 0) return null;
    const token = plaintext.toString("utf8");
    if (
      !/^(?:ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{1,256}\]$/.test(
        token,
      )
    )
      return null;
    const digest = createHmac("sha256", transport.digestKey)
      .update(JSON.stringify(["push-device-v1", "token", token]))
      .digest("hex");
    if (!timingSafeEqual(Buffer.from(digest), Buffer.from(device.token_digest)))
      return null;
    return transport.send(token, randomUUID());
  } finally {
    plaintext.fill(0);
  }
}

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
  const device = await lockDevice(
    tx,
    job.sessionId,
    registrationId,
    row.consentBy,
  );
  return device ? { ...row, device } : null;
}

async function lockDevice(
  tx: Prisma.TransactionClient,
  sessionId: string,
  registrationId: string,
  consentBy: Date,
) {
  const devices = await tx.$queryRaw<Device[]>`
    SELECT d.user_id,d.session_id,d.device_id,r.payload_digest,d.token_digest,
           d.token_ciphertext,d.token_nonce,d.token_tag
    FROM push_devices d JOIN push_device_receipts r
      ON r.push_device_id=d.id AND r.user_id=d.user_id AND r.session_id=d.session_id
    WHERE d.id=${registrationId}::uuid AND d.session_id=${sessionId}::uuid
      AND d.revoked_at IS NULL AND d.consented_at<=${consentBy}
      AND octet_length(d.token_ciphertext) BETWEEN 1 AND 275
    LIMIT 2 FOR UPDATE OF d FOR SHARE OF r
  `;
  return devices.length === 1 ? devices[0] : null;
}

function ticketOutcome(
  ticket: unknown,
):
  | { outcome: "accepted"; ticketId: string }
  | { outcome: Exclude<Outcome, "accepted"> } {
  if (ticket && typeof ticket === "object" && "status" in ticket) {
    if (ticket.status === "rejected") return { outcome: "rejected" };
    if (
      ticket.status === "accepted" &&
      "ticketId" in ticket &&
      typeof ticket.ticketId === "string" &&
      ticketPattern.test(ticket.ticketId)
    )
      return { outcome: "accepted", ticketId: ticket.ticketId };
  }
  return { outcome: "uncertain" };
}

/** Synthetic lab only. No startup binding, provider defaults or recovery path.
 * A ticket means acceptance by the transport, never receipt or human reading. */
export async function deliverLiveReminderInLab(
  db: PrismaClient,
  input: unknown,
  schedule: LiveSchedule,
  transport: ReminderDeliveryProvider,
): Promise<Outcome | "denied"> {
  if (!labEnabled()) return "denied";
  const parsed = source.safeParse(input);
  const registration = uuid.safeParse(transport.registrationId);
  if (!parsed.success || !registration.success) return "denied";
  const job = parsed.data,
    registrationId = registration.data;
  const identity =
    "outboxId" in job
      ? { outboxId: job.outboxId }
      : { civilReminderId: job.civilReminderId };
  const lock = async (tx: Prisma.TransactionClient) => {
    const row = await lockSource(tx, job, registrationId, schedule.now());
    return row && registered(row.device, transport) ? row : null;
  };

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
    return {
      status: "armed" as const,
      dueMs: row.dueAt.getTime(),
      receipt: row.device.payload_digest,
    };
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
      row.device.payload_digest !== armed.receipt ||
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
        row.device.payload_digest !== armed.receipt ||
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
      const ticket = ticketOutcome(await sendRegistered(row.device, transport));
      const { outcome } = ticket;
      if (outcome === "uncertain") return denied;
      await tx.reminderDeliveryAttempt.update({
        where: { idempotencyKey },
        data:
          ticket.outcome === "accepted"
            ? {
                outcome,
                providerTicketId: ticket.ticketId,
                receiptStatus: "pending",
              }
            : { outcome },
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

async function lockReceiptAttempt(
  tx: Prisma.TransactionClient,
  job: z.infer<typeof receiptSource>,
  registrationId: string,
  destination: Destination,
  now: Date,
) {
  if (!Number.isFinite(now.getTime())) return null;
  const timed = "outboxId" in job;
  const row = timed
    ? await lockTimedReceipt(tx, job.outboxId, job.sessionId, now)
    : await lockCivilDelivery(tx, job.civilReminderId, job.sessionId, now);
  if (!row) return null;
  const device = await lockDevice(
    tx,
    job.sessionId,
    registrationId,
    row.consentBy,
  );
  if (!device || !registered(device, destination)) return null;
  const [attempt] = await tx.$queryRaw<
    Array<{
      idempotency_key: string;
      provider_ticket_id: string;
      receipt_status: ReceiptStatus;
    }>
  >`
    SELECT idempotency_key, provider_ticket_id, receipt_status
    FROM reminder_delivery_attempts
    WHERE registration_id=${registrationId}::uuid AND provider_scope=${scope}
      AND outcome='accepted' AND provider_ticket_id IS NOT NULL
      AND attempted_at<=${now} AND (receipt_checked_at IS NULL OR receipt_checked_at<=${now})
      AND outbox_id IS NOT DISTINCT FROM ${timed ? job.outboxId : null}::uuid
      AND civil_reminder_id IS NOT DISTINCT FROM ${timed ? null : job.civilReminderId}::uuid
    FOR UPDATE
  `;
  return attempt ?? null;
}

function finalReceipt(status: ReceiptStatus) {
  return status === "provider-accepted" || status === "rejected";
}

/** Resolve the recorded ticket without reconstructing a send or its reservation.
 * Authorization is checked again before persisting or returning the result. */
export async function checkExpoReminderReceiptInLab(
  db: PrismaClient,
  input: unknown,
  clock: () => Date,
  destination: Destination,
  expo: Pick<ReturnType<typeof createExpoPushTransport>, "receipt">,
): Promise<ReceiptStatus | null> {
  if (!labEnabled()) return null;
  const parsed = receiptSource.safeParse(input);
  const registration = uuid.safeParse(destination.registrationId);
  if (!parsed.success || !registration.success) return null;
  const lock = (tx: Prisma.TransactionClient) =>
    lockReceiptAttempt(
      tx,
      parsed.data,
      registration.data,
      destination,
      clock(),
    );
  const attempt = await db.$transaction(lock);
  if (!attempt) return null;
  if (finalReceipt(attempt.receipt_status)) return attempt.receipt_status;

  let receiptStatus: ReceiptStatus = "uncertain";
  try {
    const receipt = await expo.receipt(attempt.provider_ticket_id);
    receiptStatus = receipt.status;
  } catch {
    // An absent confirmation cannot reopen the original send.
  }
  const stored = await mutateCollaboration(db, async (tx, admit) => {
    const current = await lock(tx);
    if (
      !current ||
      current.idempotency_key !== attempt.idempotency_key ||
      current.provider_ticket_id !== attempt.provider_ticket_id
    )
      return denied;
    await admit();
    if (finalReceipt(current.receipt_status))
      return { status: "ok" as const, receiptStatus: current.receipt_status };
    await tx.reminderDeliveryAttempt.update({
      where: { idempotencyKey: current.idempotency_key },
      data: { receiptStatus, receiptCheckedAt: clock() },
    });
    return { status: "ok" as const, receiptStatus };
  });
  return stored.status === "ok" ? stored.receiptStatus : null;
}

/** A provider receipt is separate from transport acceptance and never a read acknowledgement. */
export async function deliverExpoReminderInLab(
  db: PrismaClient,
  input: unknown,
  schedule: LiveSchedule,
  destination: Destination,
  expo: ReturnType<typeof createExpoPushTransport>,
) {
  const attempt = await deliverLiveReminderInLab(db, input, schedule, {
    ...destination,
    send: expo.send,
  });
  if (attempt !== "accepted") return { attempt, receipt: null };
  const parsed = source.safeParse(input);
  if (!parsed.success) return { attempt, receipt: null };
  const { sessionId } = parsed.data;
  const job =
    "outboxId" in parsed.data
      ? { sessionId, outboxId: parsed.data.outboxId }
      : { sessionId, civilReminderId: parsed.data.civilReminderId };
  try {
    const receipt = await checkExpoReminderReceiptInLab(
      db,
      job,
      () => schedule.now(),
      destination,
      expo,
    );
    return { attempt, receipt };
  } catch {
    return { attempt, receipt: "uncertain" as const };
  }
}
