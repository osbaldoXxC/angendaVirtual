import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

const id = z.uuid().transform((value) => value.toLowerCase());
const bodySchema = z.strictObject({ requestKey: id, baseVersion: z.number().int().positive(), confirmed: z.literal(true) });
type CompletionResult =
  | { status: "completed" | "replayed"; version: number; completionRevision: number }
  | { status: "invalid" | "unauthorized" | "not-found" | "unavailable" | "version-conflict" | "state-conflict" | "idempotency-conflict" };

/** Explicit owner-only completion when there are no current assignees. */
export async function completeUnassignedAppointment(
  prisma: PrismaClient, accessToken: unknown, appointmentId: string, body: unknown, clock: () => Date,
): Promise<CompletionResult> {
  const appointment = id.safeParse(appointmentId), parsed = bodySchema.safeParse(body);
  if (!appointment.success || !parsed.success) return { status: "invalid" };
  const { requestKey, baseVersion } = parsed.data;
  const digest = createHash("sha256").update(JSON.stringify({ appointmentId: appointment.data, operation: "COMPLETE", ...parsed.data })).digest("hex");
  return prisma.$transaction(async (tx): Promise<CompletionResult> => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" };
    const [row] = await tx.$queryRaw<Array<{ version: number; cancelled_at: Date | null; deleted_at: Date | null; completed_at: Date | null; completion_revision: number }>>`
      SELECT version, cancelled_at, deleted_at, completed_at, completion_revision FROM timed_appointments
      WHERE id = ${appointment.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!row) return { status: "not-found" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const [prior] = await tx.$queryRaw<Array<{ operation: string; payload_digest: string; result_version: number }>>`
      SELECT operation, payload_digest, result_version FROM timed_appointment_mutation_receipts
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${requestKey}::uuid
    `;
    if (prior) {
      const current = await authenticateAccessToken(tx, accessToken, clock);
      if (!current || current.sessionId !== actor.sessionId) return { status: "unauthorized" };
      return prior.operation === "COMPLETE" && prior.payload_digest === digest
        ? { status: "replayed", version: prior.result_version, completionRevision: row.completion_revision }
        : { status: "idempotency-conflict" };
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
    if (!current || current.sessionId !== actor.sessionId) return { status: "unauthorized" };
    if (row.version !== baseVersion) return { status: "version-conflict" };
    if (row.deleted_at || row.cancelled_at || row.completed_at) return { status: "state-conflict" };
    const now = clock();
    // The effect on pending requests is unresolved; do not silently decide it.
    if (assignments.length || pending.some(request => request.expires_at > now)) return { status: "unavailable" };
    // A provider attempt may have succeeded without acknowledgement. Do not
    // mark its outbox entry cancelled until the result is reconciled.
    const [uncertain] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
      WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointment.data}::uuid
        AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL AND o.delivery_attempted_at IS NOT NULL
      LIMIT 1
    `;
    if (uncertain) return { status: "unavailable" };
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
