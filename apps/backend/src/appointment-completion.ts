import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";
import {
  prepareNluProposal,
  matchesNluConfirmation,
  type NluProposal,
} from "./nlu-proposal-confirmation.js";

const id = z.uuid().transform((value) => value.toLowerCase());
const bodySchema = z.strictObject({
  requestKey: id,
  baseVersion: z.number().int().positive(),
  confirmed: z.literal(true),
});
type CompletionResult =
  | {
      status: "completed" | "replayed";
      version: number;
      completionRevision: number;
    }
  | {
      status:
        | "invalid"
        | "unauthorized"
        | "not-found"
        | "unavailable"
        | "version-conflict"
        | "state-conflict"
        | "idempotency-conflict";
    };

/** Explicit owner-only completion when there are no current assignees. */
export async function completeUnassignedAppointment(
  prisma: PrismaClient,
  accessToken: unknown,
  appointmentId: string,
  body: unknown,
  clock: () => Date,
): Promise<CompletionResult> {
  return complete(prisma, accessToken, appointmentId, body, clock);
}

type Binding = {
  proposal: NluProposal;
  title: string;
  calendarId: string;
  completionRevision: number;
  valid: () => boolean;
  answer: unknown;
};

function matches(
  binding: Binding,
  actor: { userId: string; sessionId: string },
  now: Date,
) {
  return (
    binding.valid() &&
    matchesNluConfirmation(
      binding.proposal,
      {
        actorId: actor.userId,
        sessionId: actor.sessionId,
        ownerId: actor.userId,
      },
      binding.answer,
      now,
    )
  );
}

async function complete(
  prisma: PrismaClient,
  accessToken: unknown,
  appointmentId: string,
  body: unknown,
  clock: () => Date,
  binding?: Binding,
): Promise<CompletionResult> {
  const appointment = id.safeParse(appointmentId),
    parsed = bodySchema.safeParse(body);
  if (!appointment.success || !parsed.success) return { status: "invalid" };
  const { requestKey, baseVersion } = parsed.data;
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        appointmentId: appointment.data,
        operation: "COMPLETE",
        ...parsed.data,
      }),
    )
    .digest("hex");
  return prisma.$transaction(async (tx): Promise<CompletionResult> => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor || (binding && !matches(binding, actor, clock())))
      return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar || (binding && binding.calendarId !== calendar.id))
      return { status: "not-found" };
    const [row] = await tx.$queryRaw<
      Array<{
        version: number;
        cancelled_at: Date | null;
        deleted_at: Date | null;
        completed_at: Date | null;
        completion_revision: number;
      }>
    >`
      SELECT version, cancelled_at, deleted_at, completed_at, completion_revision FROM timed_appointments
      WHERE id = ${appointment.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!row) return { status: "not-found" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const [prior] = await tx.$queryRaw<
      Array<{
        operation: string;
        payload_digest: string;
        result_version: number;
      }>
    >`
      SELECT operation, payload_digest, result_version FROM timed_appointment_mutation_receipts
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${requestKey}::uuid
    `;
    if (prior) {
      const current = await authenticateAccessToken(tx, accessToken, clock);
      if (
        !current ||
        current.sessionId !== actor.sessionId ||
        (binding && !matches(binding, current, clock()))
      )
        return { status: "unauthorized" };
      return prior.operation === "COMPLETE" && prior.payload_digest === digest
        ? {
            status: "replayed",
            version: prior.result_version,
            completionRevision: row.completion_revision,
          }
        : { status: "idempotency-conflict" };
    }
    if (binding) {
      const target = await uniqueTarget(tx, actor.userId, binding.title);
      if (
        target?.id !== appointment.data ||
        row.completion_revision !== binding.completionRevision
      ) {
        return { status: "state-conflict" };
      }
    }
    const assignments = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${appointment.data}::uuid AND removed_at IS NULL ORDER BY id FOR UPDATE
    `;
    const pending = await tx.$queryRaw<Array<{ id: string; expires_at: Date }>>`
      SELECT id, expires_at FROM appointment_change_requests WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${appointment.data}::uuid AND status = 'PENDING' ORDER BY id FOR UPDATE
    `;
    await tx.$queryRaw`
      SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointment.data}::uuid
        AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL ORDER BY o.id FOR UPDATE OF o
    `;
    await tx.$queryRaw`
      SELECT id FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${appointment.data}::uuid
        AND cancelled_at IS NULL AND processed_at IS NULL ORDER BY id FOR UPDATE
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (row.version !== baseVersion) return { status: "version-conflict" };
    if (row.deleted_at || row.cancelled_at || row.completed_at)
      return { status: "state-conflict" };
    const now = clock();
    // The effect on pending requests is unresolved; do not silently decide it.
    if (
      assignments.length ||
      pending.some((request) => request.expires_at > now)
    )
      return { status: "unavailable" };
    // A provider attempt may have succeeded without acknowledgement. Do not
    // mark its outbox entry cancelled until the result is reconciled.
    const [uncertain] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointment.data}::uuid
        AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL AND o.delivery_attempted_at IS NOT NULL
      LIMIT 1
    `;
    if (uncertain) return { status: "unavailable" };
    if (binding) {
      const fresh = await authenticateAccessToken(tx, accessToken, clock);
      if (!fresh || !matches(binding, fresh, clock()))
        return { status: "unauthorized" };
    }
    await tx.$executeRaw`
      UPDATE reminder_outbox o SET cancelled_at = ${now} FROM scheduled_reminders r
      WHERE o.reminder_id = r.id AND r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointment.data}::uuid
        AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE scheduled_reminders SET cancelled_at = ${now} WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${appointment.data}::uuid AND processed_at IS NULL AND cancelled_at IS NULL
    `;
    await tx.$executeRaw`
      UPDATE timed_appointments SET completed_at = ${now}, completion_revision = 1
      WHERE id = ${appointment.data}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_mutation_receipts (owner_id, request_key, appointment_id, operation, payload_digest, result_version)
      VALUES (${actor.userId}::uuid, ${requestKey}::uuid, ${appointment.data}::uuid, 'COMPLETE', ${digest}, ${row.version})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${appointment.data}::uuid, ${actor.userId}::uuid, ${actor.userId}::uuid, 'COMPLETE', ${now})
    `;
    return { status: "completed", version: row.version, completionRevision: 1 };
  });
}

type Target = {
  id: string;
  title: string;
  starts_at: Date;
  time_zone: string;
  version: number;
  completion_revision: number;
};

// The calendar lock is held by the caller. A civil event with the same title
// also makes the reference ambiguous, even though this action is timed only.
async function uniqueTarget(
  tx: Prisma.TransactionClient,
  owner: string,
  title: string,
) {
  const civil = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM civil_appointments WHERE owner_id = ${owner}::uuid AND title = ${title}
      AND deleted_at IS NULL AND cancelled_at IS NULL AND completed_at IS NULL LIMIT 1 FOR SHARE
  `;
  if (civil.length) return null;
  const rows = await tx.$queryRaw<Target[]>`
    SELECT id, title, starts_at, time_zone, version, completion_revision FROM timed_appointments
    WHERE owner_id = ${owner}::uuid AND title = ${title}
      AND deleted_at IS NULL AND cancelled_at IS NULL AND completed_at IS NULL ORDER BY id LIMIT 2 FOR SHARE
  `;
  return rows.length === 1 && rows[0].title === title ? rows[0] : null;
}

const completion = z.strictObject({
  intent: z.literal("COMPLETE_EVENT"),
  title: z.string().min(1).max(512),
});
const instruction =
  /^(?:por favor,?\s+)?(?:marca\s+como\s+(?:realizada|completada)|da\s+por\s+realizada|completa)\s+(?:(?:la|mi)\s+(?:cita|reunión)\s+)?(?:«([^«»"“”\r\n;]+)»|"([^«»"“”\r\n;]+)"|“([^«»"“”\r\n;]+)”)\s*[.!]?$/iu;

export async function prepareQuotedCompletion(
  db: PrismaClient,
  token: unknown,
  text: string,
  candidate: unknown,
  clock: () => Date,
) {
  const parsed = completion.safeParse(candidate);
  if (
    !parsed.success ||
    typeof text !== "string" ||
    text.length > 1024 ||
    Array.from(text).length > 512 ||
    /[\r\n]/.test(text)
  )
    return null;
  const literal = instruction.exec(text.trim());
  const { title } = parsed.data;
  if (
    !literal ||
    (literal[1] ?? literal[2] ?? literal[3]) !== title ||
    !title.trim() ||
    title.trim() !== title
  )
    return null;
  const prepared = await db.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return null;
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR SHARE
    `;
    if (!calendar) return null;
    const row = await uniqueTarget(tx, actor.userId, title);
    if (!row || !Number.isSafeInteger(row.version) || row.version < 1)
      return null;
    const [blocked] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${row.id}::uuid AND removed_at IS NULL
      UNION ALL SELECT id FROM appointment_change_requests WHERE owner_id = ${actor.userId}::uuid
        AND appointment_id = ${row.id}::uuid AND status = 'PENDING' AND expires_at > ${clock()}
      UNION ALL SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
        WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${row.id}::uuid
          AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL AND o.delivery_attempted_at IS NOT NULL
      LIMIT 1
    `;
    if (blocked) return null;
    const current = await authenticateAccessToken(tx, token, clock);
    if (
      !current ||
      current.sessionId !== actor.sessionId ||
      current.userId !== actor.userId
    )
      return null;
    const representation = createHash("sha256")
      .update(
        JSON.stringify({
          action: "COMPLETE_EVENT",
          calendarId: calendar.id,
          appointmentId: row.id,
          revision: row.completion_revision,
        }),
      )
      .digest("hex");
    const proposal = prepareNluProposal(
      {
        actorId: actor.userId,
        sessionId: actor.sessionId,
        ownerId: actor.userId,
      },
      { representation, version: String(row.version) },
      clock(),
    );
    return proposal && { proposal, row, calendarId: calendar.id };
  });
  return prepared && pendingCompletion(db, clock, prepared);
}

function pendingCompletion(
  db: PrismaClient,
  clock: () => Date,
  {
    proposal,
    row,
    calendarId,
  }: { proposal: NluProposal; row: Target; calendarId: string },
) {
  let valid = true,
    busy = false;
  const discard = () => {
    valid = false;
  };
  return Object.freeze({
    view: Object.freeze({
      proposalId: proposal.id,
      expiresAt: proposal.expiresAt,
      operation: proposal.operation,
      title: row.title,
      startsAt: row.starts_at.toISOString(),
      timeZone: row.time_zone,
    }),
    discard,
    async confirmButton(
      token: unknown,
      input: unknown,
    ): Promise<CompletionResult> {
      const scope = {
        actorId: proposal.actorId,
        sessionId: proposal.sessionId,
        ownerId: proposal.ownerId,
      };
      if (
        busy ||
        !valid ||
        !matchesNluConfirmation(proposal, scope, input, clock())
      )
        return { status: "invalid" };
      const answer = {
        proposalId: proposal.id,
        confirmed: true,
        operation: proposal.operation,
      };
      busy = true;
      try {
        const result = await complete(
          db,
          token,
          row.id,
          {
            requestKey: proposal.id,
            baseVersion: row.version,
            confirmed: true,
          },
          clock,
          {
            proposal,
            answer,
            calendarId,
            title: row.title,
            completionRevision: row.completion_revision,
            valid: () => valid,
          },
        );
        if (result.status !== "unavailable") discard();
        return result;
      } finally {
        busy = false;
      }
    },
  });
}

export type PendingOwnedCompletion = NonNullable<
  Awaited<ReturnType<typeof prepareQuotedCompletion>>
>;
