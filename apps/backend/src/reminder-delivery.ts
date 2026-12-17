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
function registered(device: Device, transport: ReminderDeliveryProvider) {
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
  const devices = await tx.$queryRaw<Device[]>`
    SELECT d.user_id,d.session_id,d.device_id,r.payload_digest,d.token_digest,
           d.token_ciphertext,d.token_nonce,d.token_tag
    FROM push_devices d JOIN push_device_receipts r
      ON r.push_device_id=d.id AND r.user_id=d.user_id AND r.session_id=d.session_id
    WHERE d.id=${registrationId}::uuid AND d.session_id=${job.sessionId}::uuid
      AND d.revoked_at IS NULL AND d.consented_at<=${row.consentBy}
      AND octet_length(d.token_ciphertext) BETWEEN 1 AND 275
    LIMIT 2 FOR UPDATE OF d FOR SHARE OF r
  `;
  return devices.length === 1 ? { ...row, device: devices[0] } : null;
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
      const outcome = ticketOutcome(
        await sendRegistered(row.device, transport),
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

/** One lab receipt lookup after the accepted attempt commits. Pending or
 * unavailable receipts do not roll back transport acceptance or cause a retry.
 * A provider receipt is not a read acknowledgement. No durable ticket store. */
export async function deliverExpoReminderInLab(
  db: PrismaClient,
  input: unknown,
  schedule: LiveSchedule,
  destination: Omit<ReminderDeliveryProvider, "send">,
  expo: ReturnType<typeof createExpoPushTransport>,
) {
  let ticketId: string | undefined;
  const attempt = await deliverLiveReminderInLab(db, input, schedule, {
    ...destination,
    async send(address, reference) {
      const ticket = await expo.send(address, reference);
      if (ticket.status === "accepted") ticketId = ticket.ticketId;
      return ticket;
    },
  });
  if (attempt !== "accepted" || !ticketId) return { attempt, receipt: null };
  try {
    const receipt = await expo.receipt(ticketId);
    return { attempt, receipt: receipt.status };
  } catch {
    return { attempt, receipt: "uncertain" as const };
  }
}
