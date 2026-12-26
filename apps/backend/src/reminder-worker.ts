import type { Prisma, PrismaClient } from "@prisma/client";
import { digestOpaqueToken, generateOpaqueToken } from "./opaque-token.js";
import { mutateCollaboration } from "./collaboration-mutation.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Internal only. The transport receives the authenticated device address and
 * a neutral reference. Provider credentials remain inside the transport. */
export interface ReminderDeliveryProvider {
  readonly registrationId: string;
  readonly encryptionKey: Uint8Array;
  readonly digestKey: Uint8Array;
  send(deviceToken: string, opaqueReference: string): Promise<unknown>;
}

type Scope = { owner_id: string; recipient_id: string; appointment_id: string };
type Locked = {
  due_at: Date;
  confirmed_at: Date | null;
  reminder_cancelled: Date | null;
  processed_at: Date | null;
  revision: number;
  version: number;
  starts_at: Date;
  visibility: string;
  deleted_at: Date | null;
  cancelled_at: Date | null;
  completed_at: Date | null;
  outbox_cancelled: Date | null;
  dispatched_at: Date | null;
  delivery_attempted_at: Date | null;
  reservation_digest: string | null;
  reservation_session_id: string | null;
  reserved_at: Date | null;
  reserved_until: Date | null;
  session_expires: Date;
  session_revoked: Date | null;
  verified_at: Date;
};

/** The preliminary scope never authorizes access. Locks follow revocation's calendar/link order. */
async function lockWork(
  tx: Prisma.TransactionClient,
  outboxId: string,
  sessionId: string,
): Promise<Locked | null> {
  const [scope] = await tx.$queryRaw<Scope[]>`
    SELECT r.owner_id, r.recipient_id, r.appointment_id FROM reminder_outbox o
    JOIN scheduled_reminders r ON r.id = o.reminder_id WHERE o.id = ${outboxId}::uuid
  `;
  if (!scope) return null;
  const [session] = await tx.$queryRaw<
    Array<{ expires_at: Date; revoked_at: Date | null }>
  >`
    SELECT expires_at, revoked_at FROM auth_sessions
    WHERE id = ${sessionId}::uuid AND user_id = ${scope.recipient_id}::uuid FOR UPDATE
  `;
  if (!session) return null;
  const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM calendars WHERE owner_id = ${scope.owner_id}::uuid FOR UPDATE
  `;
  if (!calendar) return null;
  let recipientLinkRevision: number | null = null;
  if (scope.owner_id !== scope.recipient_id) {
    const [link] = await tx.$queryRaw<
      Array<{ status: string; revision: number }>
    >`
      SELECT status::text AS status, revision FROM owner_assistant_links
      WHERE owner_id = ${scope.owner_id}::uuid AND assistant_id = ${scope.recipient_id}::uuid FOR UPDATE
    `;
    if (!link || link.status !== "ACTIVE") return null;
    recipientLinkRevision = link.revision;
  }
  const [appointment] = await tx.$queryRaw<
    Array<{
      version: number;
      visibility: string;
      starts_at: Date;
      deleted_at: Date | null;
      cancelled_at: Date | null;
      completed_at: Date | null;
    }>
  >`
    SELECT version, visibility, starts_at, deleted_at, cancelled_at, completed_at FROM timed_appointments
    WHERE id = ${scope.appointment_id}::uuid AND owner_id = ${scope.owner_id}::uuid AND agenda_viewer_allowed(viewer_links, owner_id, ${scope.recipient_id}::uuid) FOR UPDATE
  `;
  if (!appointment) return null;
  if (scope.owner_id !== scope.recipient_id) {
    const [assignment] = await tx.$queryRaw<
      Array<{ completed_at: Date | null; link_revision: number | null }>
    >`
      SELECT completed_at, link_revision FROM appointment_assignments x WHERE owner_id = ${scope.owner_id}::uuid
        AND appointment_id = ${scope.appointment_id}::uuid AND assignee_id = ${scope.recipient_id}::uuid
        AND removed_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM assignment_reminder_confirmations p
          WHERE p.assignment_id = x.id AND p.confirmed_at IS NULL
        ) FOR UPDATE
    `;
    if (
      !assignment ||
      assignment.completed_at ||
      assignment.link_revision !== recipientLinkRevision ||
      appointment.visibility !== "SHARED"
    )
      return null;
  }
  const [reminder] = await tx.$queryRaw<
    Array<{
      revision: number;
      due_at: Date;
      confirmed_at: Date | null;
      cancelled_at: Date | null;
      processed_at: Date | null;
    }>
  >`
    SELECT revision, due_at, confirmed_at, cancelled_at, processed_at FROM scheduled_reminders
    WHERE owner_id = ${scope.owner_id}::uuid AND recipient_id = ${scope.recipient_id}::uuid
      AND appointment_id = ${scope.appointment_id}::uuid AND id = (SELECT reminder_id FROM reminder_outbox WHERE id = ${outboxId}::uuid) FOR UPDATE
  `;
  const [outbox] = await tx.$queryRaw<
    Array<{
      cancelled_at: Date | null;
      dispatched_at: Date | null;
      delivery_attempted_at: Date | null;
      reservation_digest: string | null;
      reservation_session_id: string | null;
      reserved_at: Date | null;
      reserved_until: Date | null;
    }>
  >`
    SELECT cancelled_at, dispatched_at, delivery_attempted_at, reservation_digest, reservation_session_id, reserved_at, reserved_until
    FROM reminder_outbox WHERE id = ${outboxId}::uuid FOR UPDATE
  `;
  const [credential] = await tx.$queryRaw<Array<{ verified_at: Date }>>`
    SELECT verified_at FROM user_credentials WHERE user_id = ${scope.recipient_id}::uuid FOR UPDATE
  `;
  if (!reminder || !outbox || !credential) return null;
  return {
    version: appointment.version,
    visibility: appointment.visibility,
    starts_at: appointment.starts_at,
    deleted_at: appointment.deleted_at,
    cancelled_at: appointment.cancelled_at,
    completed_at: appointment.completed_at,
    revision: reminder.revision,
    due_at: reminder.due_at,
    confirmed_at: reminder.confirmed_at,
    reminder_cancelled: reminder.cancelled_at,
    processed_at: reminder.processed_at,
    outbox_cancelled: outbox.cancelled_at,
    dispatched_at: outbox.dispatched_at,
    delivery_attempted_at: outbox.delivery_attempted_at,
    reservation_digest: outbox.reservation_digest,
    reservation_session_id: outbox.reservation_session_id,
    reserved_at: outbox.reserved_at,
    reserved_until: outbox.reserved_until,
    session_expires: session.expires_at,
    session_revoked: session.revoked_at,
    verified_at: credential.verified_at,
  };
}

function isAuthorized(
  work: Locked,
  now: Date,
  mode: "dispatch" | "receipt" = "dispatch",
): boolean {
  return (
    !work.session_revoked &&
    work.session_expires > now &&
    work.verified_at <= now &&
    work.confirmed_at !== null &&
    work.confirmed_at <= now &&
    !work.reminder_cancelled &&
    !work.outbox_cancelled &&
    !work.deleted_at &&
    !work.cancelled_at &&
    !work.completed_at &&
    work.revision === work.version &&
    work.due_at < work.starts_at &&
    (mode === "receipt"
      ? work.dispatched_at !== null && work.dispatched_at <= now
      : !work.processed_at && !work.dispatched_at && work.starts_at > now)
  );
}

function isCurrent(work: Locked, now: Date): boolean {
  return isAuthorized(work, now) && work.due_at > now;
}

/** Reserve future work only. Expired reservations can be reclaimed only while
 * no delivery attempt exists. No provider is invoked and no message is sent. */
export async function reserveReminder(
  prisma: PrismaClient,
  outboxId: string,
  sessionId: string,
  reservedUntil: Date,
  clock: () => Date,
): Promise<{ reservation: string } | null> {
  if (
    !UUID.test(outboxId) ||
    !UUID.test(sessionId) ||
    !(reservedUntil instanceof Date) ||
    !Number.isFinite(reservedUntil.getTime())
  )
    return null;
  const result = await mutateCollaboration(prisma, async (tx, admit) => {
    const work = await lockWork(tx, outboxId, sessionId);
    if (!work) return { status: "unavailable" as const };
    await admit();
    const now = clock();
    if (
      work.delivery_attempted_at !== null ||
      !isCurrent(work, now) ||
      reservedUntil <= now ||
      reservedUntil > work.due_at ||
      reservedUntil > work.session_expires ||
      (work.reserved_until !== null && work.reserved_until > now)
    )
      return { status: "unavailable" as const };
    const reservation = generateOpaqueToken();
    const count = await tx.$executeRaw`
      UPDATE reminder_outbox SET reservation_digest = ${digestOpaqueToken(reservation)},
        reservation_session_id = ${sessionId}::uuid, reserved_at = ${now}, reserved_until = ${reservedUntil}
      WHERE id = ${outboxId}::uuid
    `;
    if (count !== 1) return { status: "unavailable" as const };
    return { status: "reserved" as const, reservation };
  });
  return result.status === "reserved"
    ? { reservation: result.reservation }
    : null;
}

type Destination =
  { kind: "internal" } | { kind: "push"; registrationId: string };

// Trusted attempt evidence and provider contract only. A delivery timestamp,
// a ticket ID, or a client assertion alone cannot establish deduplication.
type RetryEvidence = Readonly<{
  attempt: {
    outcome: "uncertain";
    outboxId: string;
    registrationId: string;
    attemptedAt: Date;
    providerScope: string;
    idempotencyKey: string;
  };
  guarantee: {
    providerScope: string;
    idempotencyKey: string;
    deduplicates: boolean;
    validFrom: Date;
    validUntil: Date;
  } | null;
}>;

function sameProtectedAttempt(
  work: Locked,
  outboxId: string,
  destination: Destination,
  evidence: RetryEvidence,
  now: Date,
): boolean {
  const { attempt, guarantee } = evidence;
  const attemptedAt = work.delivery_attempted_at;
  return (
    destination.kind === "push" &&
    attemptedAt !== null &&
    work.reserved_at !== null &&
    attemptedAt >= work.reserved_at &&
    attemptedAt <= now &&
    attempt?.outcome === "uncertain" &&
    attempt.attemptedAt instanceof Date &&
    attempt.attemptedAt.getTime() === attemptedAt.getTime() &&
    attempt.outboxId === outboxId &&
    attempt.registrationId === destination.registrationId &&
    guarantee?.deduplicates === true &&
    typeof attempt.providerScope === "string" &&
    attempt.providerScope.trim().length > 0 &&
    guarantee.providerScope === attempt.providerScope &&
    typeof attempt.idempotencyKey === "string" &&
    attempt.idempotencyKey.trim().length > 0 &&
    guarantee.idempotencyKey === attempt.idempotencyKey &&
    guarantee.validFrom instanceof Date &&
    guarantee.validUntil instanceof Date &&
    guarantee.validFrom <= attemptedAt &&
    guarantee.validUntil > now
  );
}

/** A push destination is a single consent record, not a reusable device ID.
 * Internal notices remain independent of device permission. Neither path
 * grants permission to dispatch or returns a token to the caller. */
export async function revalidateReminderReservation(
  prisma: PrismaClient,
  outboxId: string,
  sessionId: string,
  reservation: unknown,
  clock: () => Date,
  destination: Destination = { kind: "internal" },
): Promise<"denied" | "dispatch-unavailable"> {
  const current = await checkReservation(
    prisma,
    outboxId,
    sessionId,
    reservation,
    clock,
    destination,
    null,
  );
  return current ? "dispatch-unavailable" : "denied";
}

/** OP06 preflight only. Eligibility cannot authorize a send or renew a reservation. */
export async function assessUncertainReminderRetry(
  prisma: PrismaClient,
  outboxId: string,
  sessionId: string,
  reservation: unknown,
  clock: () => Date,
  registrationId: string,
  evidence: RetryEvidence,
): Promise<"denied" | "retry-eligible"> {
  if (!evidence?.guarantee) return "denied";
  const result = await checkReservation(
    prisma,
    outboxId,
    sessionId,
    reservation,
    clock,
    { kind: "push", registrationId },
    structuredClone(evidence),
  );
  return result ? "retry-eligible" : "denied";
}

async function checkReservation(
  prisma: PrismaClient,
  outboxId: string,
  sessionId: string,
  reservation: unknown,
  clock: () => Date,
  destination: Destination,
  retry: RetryEvidence | null,
): Promise<boolean> {
  if (
    !UUID.test(outboxId) ||
    !UUID.test(sessionId) ||
    typeof reservation !== "string" ||
    (destination.kind !== "internal" &&
      (destination.kind !== "push" || !UUID.test(destination.registrationId)))
  )
    return false;
  let digest: string;
  try {
    digest = digestOpaqueToken(reservation);
  } catch {
    return false;
  }
  const result = await mutateCollaboration(prisma, async (tx, admit) => {
    const work = await lockWork(tx, outboxId, sessionId);
    if (!work) return { status: "denied" as const };
    await admit();
    if (destination.kind === "push") {
      if (!work.reserved_at) return { status: "denied" as const };
      // lockWork holds the recipient session lock. A later registration
      // must not revive a reservation issued before that consent existed.
      const [device] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM push_devices WHERE id = ${destination.registrationId}::uuid
          AND session_id = ${sessionId}::uuid AND revoked_at IS NULL
          AND consented_at <= ${work.reserved_at}
        FOR UPDATE
      `;
      if (!device) return { status: "denied" as const };
      if (retry) {
        const [original] = await tx.$queryRaw<
          Array<{
            idempotency_key: string;
            provider_scope: string;
            attempted_at: Date;
            outcome: string;
          }>
        >`
          SELECT idempotency_key, provider_scope, attempted_at, outcome
          FROM reminder_delivery_attempts WHERE outbox_id=${outboxId}::uuid
            AND registration_id=${destination.registrationId}::uuid FOR SHARE
        `;
        if (
          !original ||
          original.outcome !== "uncertain" ||
          original.idempotency_key !== retry.attempt?.idempotencyKey ||
          original.provider_scope !== retry.attempt.providerScope ||
          original.attempted_at.getTime() !==
            work.delivery_attempted_at?.getTime()
        )
          return { status: "denied" as const };
      }
    }
    const now = clock();
    if (
      !isCurrent(work, now) ||
      (retry === null
        ? work.delivery_attempted_at !== null
        : !sameProtectedAttempt(work, outboxId, destination, retry, now)) ||
      work.reservation_session_id !== sessionId.toLowerCase() ||
      work.reservation_digest !== digest ||
      !work.reserved_at ||
      work.reserved_at > now ||
      !work.reserved_until ||
      work.reserved_until > work.due_at ||
      work.reserved_until > work.session_expires ||
      work.reserved_until <= now
    )
      return { status: "denied" as const };
    // A preflight alone cannot dispatch.
    return { status: "reservation-current" as const };
  });
  return result.status === "reservation-current";
}

async function lockTimedPreference(
  tx: Prisma.TransactionClient,
  outboxId: string,
  work: Locked,
  now: Date,
) {
  const offset = BigInt(work.starts_at.getTime() - work.due_at.getTime());
  const [preference] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT r.id FROM scheduled_reminders r JOIN reminder_outbox o ON o.reminder_id=r.id
    WHERE o.id=${outboxId}::uuid AND (
      EXISTS (SELECT 1 FROM appointment_reminder_preferences p
        WHERE p.owner_id=r.owner_id AND p.appointment_id=r.appointment_id
          AND p.recipient_id=r.recipient_id AND p.offset_ms=${offset}
          AND p.confirmed_at<=${now} FOR SHARE)
      OR EXISTS (SELECT 1 FROM general_reminder_preferences g
        WHERE g.user_id=r.recipient_id AND g.offset_ms=${offset} FOR SHARE)
    )
  `;
  return Boolean(preference);
}

/** Revalidation for an already recorded attempt. It never renews a reservation. */
export async function lockTimedReceipt(
  tx: Prisma.TransactionClient,
  outboxId: string,
  sessionId: string,
  now: Date,
) {
  const work = await lockWork(tx, outboxId, sessionId);
  if (
    !work ||
    !isAuthorized(work, now, "receipt") ||
    work.reservation_session_id !== sessionId ||
    !work.reserved_at ||
    !(await lockTimedPreference(tx, outboxId, work, now))
  )
    return null;
  return { consentBy: work.reserved_at };
}

/** Recheck the whole timed source under lock. Only the live scheduler may
 * carry the original reservation across its due boundary. Its digest binds
 * the work, but does not grant authority to dispatch an expired reservation. */
export async function lockTimedDelivery(
  tx: Prisma.TransactionClient,
  outboxId: string,
  sessionId: string,
  reservation: string,
  now: Date,
) {
  let digest: string;
  try {
    digest = digestOpaqueToken(reservation);
  } catch {
    return null;
  }
  const work = await lockWork(tx, outboxId, sessionId);
  if (
    !work ||
    !isAuthorized(work, now) ||
    work.reservation_digest !== digest ||
    work.reservation_session_id !== sessionId ||
    !work.reserved_at ||
    work.reserved_at > now ||
    work.reserved_until?.getTime() !== work.due_at.getTime() ||
    work.session_expires <= work.due_at
  )
    return null;
  if (!(await lockTimedPreference(tx, outboxId, work, now))) return null;
  return {
    dueAt: work.due_at,
    consentBy: work.reserved_at,
    validUntil: Math.min(
      work.session_expires.getTime(),
      work.starts_at.getTime(),
    ),
    attemptedAt: work.delivery_attempted_at,
  };
}
