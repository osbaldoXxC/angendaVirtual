import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { mutateCollaboration } from "./collaboration-mutation.js";

const id = z.uuid().transform((value) => value.toLowerCase());
const inputSchema = z.strictObject({
  requestKey: id,
  appointmentId: id,
  revision: z.number().int().positive().max(2147483647),
  recipientIds: z
    .array(id)
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length)
    .transform((ids) => [...ids].sort()),
  observedRecipientIds: z
    .array(id)
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length)
    .transform((ids) => [...ids].sort()),
  customOffsetMs: z
    .array(z.number().int().min(60000).max(31536000000))
    .max(20)
    .refine((values) => new Set(values).size === values.length)
    .transform((values) => [...values].sort((a, b) => a - b)),
  confirmed: z.literal(true),
});
type Result = {
  status:
    | "created"
    | "replayed"
    | "invalid"
    | "unauthorized"
    | "not-found"
    | "unavailable"
    | "version-conflict"
    | "idempotency-conflict"
    | "too-many"
    | "already-configured";
};

/** All selected recipients are scheduled atomically. This does not send notifications. */
export async function createInitialReminderBatch(
  prisma: PrismaClient,
  token: unknown,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const input = parsed.data,
    digest = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return mutateCollaboration(prisma, async (tx, admit): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" };
    await admit();
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const [prior] = await tx.$queryRaw<
      Array<{ payload_digest: string }>
    >`SELECT payload_digest FROM initial_reminder_batches WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (prior)
      return {
        status:
          prior.payload_digest === digest ? "replayed" : "idempotency-conflict",
      };
    const [batch] = await tx.$queryRaw<
      Array<{ request_key: string }>
    >`SELECT request_key FROM initial_reminder_batches WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${input.appointmentId}::uuid AND revision = ${input.revision}`;
    if (batch) return { status: "already-configured" };
    const links = new Map<string, number>();
    for (const recipient of input.recipientIds)
      if (recipient !== actor.userId.toLowerCase()) {
        const [link] = await tx.$queryRaw<
          Array<{ revision: number; status: string }>
        >`SELECT revision, status::text AS status FROM owner_assistant_links WHERE owner_id = ${actor.userId}::uuid AND assistant_id = ${recipient}::uuid FOR UPDATE`;
        if (!link || link.status !== "ACTIVE") return { status: "not-found" };
        links.set(recipient, link.revision);
      }
    const [appointment] = await tx.$queryRaw<
      Array<{
        version: number;
        starts_at: Date;
        visibility: string;
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`
      SELECT version, starts_at, visibility, deleted_at, cancelled_at, completed_at FROM timed_appointments
      WHERE id = ${input.appointmentId}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!appointment) return { status: "not-found" };
    if (appointment.version !== input.revision)
      return { status: "version-conflict" };
    if (
      appointment.deleted_at ||
      appointment.cancelled_at ||
      appointment.completed_at
    )
      return { status: "unavailable" };
    const eligible = await tx.$queryRaw<Array<{ assignee_id: string }>>`
      SELECT x.assignee_id FROM appointment_assignments x JOIN owner_assistant_links l
        ON l.owner_id = x.owner_id AND l.assistant_id = x.assignee_id
      WHERE x.owner_id = ${actor.userId}::uuid AND x.appointment_id = ${input.appointmentId}::uuid
        AND x.assignee_id <> ${actor.userId}::uuid AND x.removed_at IS NULL AND x.completed_at IS NULL
        AND l.status = 'ACTIVE' AND l.revision = x.link_revision AND ${appointment.visibility} = 'SHARED' AND EXISTS (SELECT 1 FROM timed_appointments a WHERE a.id = x.appointment_id AND agenda_viewer_allowed(a.viewer_links, a.owner_id, x.assignee_id))
      ORDER BY x.assignee_id FOR UPDATE OF x, l`;
    const actual = [
      ...new Set([
        actor.userId.toLowerCase(),
        ...eligible.map((row) => row.assignee_id.toLowerCase()),
      ]),
    ].sort();
    if (
      actual.join(",") !== input.observedRecipientIds.join(",") ||
      input.recipientIds.some((recipient) => !actual.includes(recipient))
    )
      return { status: "version-conflict" };
    for (const [recipient, revision] of links) {
      const [assignment] = await tx.$queryRaw<
        Array<{ link_revision: number | null; completed_at: Date | null }>
      >`
        SELECT link_revision, completed_at FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${input.appointmentId}::uuid AND assignee_id = ${recipient}::uuid AND removed_at IS NULL FOR UPDATE`;
      if (
        !assignment ||
        assignment.completed_at ||
        assignment.link_revision !== revision ||
        appointment.visibility !== "SHARED"
      )
        return { status: "not-found" };
      const [pendingConfirmation] = await tx.$queryRaw<
        Array<{ assignment_id: string }>
      >`
        SELECT p.assignment_id FROM assignment_reminder_confirmations p JOIN appointment_assignments x ON x.id = p.assignment_id
        WHERE p.owner_id = ${actor.userId}::uuid AND p.appointment_id = ${input.appointmentId}::uuid
          AND x.assignee_id = ${recipient}::uuid AND x.removed_at IS NULL FOR UPDATE OF p
      `;
      if (pendingConfirmation) return { status: "unavailable" };
    }
    if (input.recipientIds.includes(actor.userId.toLowerCase())) {
      const [pendingOwner] = await tx.$queryRaw<
        Array<{ assignment_id: string }>
      >`
        SELECT p.assignment_id FROM assignment_reminder_confirmations p JOIN appointment_assignments x ON x.id = p.assignment_id
        WHERE p.owner_id = ${actor.userId}::uuid AND p.appointment_id = ${input.appointmentId}::uuid
          AND x.assignee_id = ${actor.userId}::uuid AND x.removed_at IS NULL FOR UPDATE OF p
      `;
      if (pendingOwner) return { status: "unavailable" };
    }
    // Existing per-recipient configurations cannot be merged without an approved change policy.
    const [existing] = await tx.$queryRaw<
      Array<{ found: number }>
    >`SELECT 1 AS found FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${input.appointmentId}::uuid LIMIT 1`;
    const [existingPrefs] = await tx.$queryRaw<
      Array<{ found: number }>
    >`SELECT 1 AS found FROM appointment_reminder_preferences WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${input.appointmentId}::uuid LIMIT 1`;
    if (existing || existingPrefs) return { status: "already-configured" };
    // Recipient locks are acquired in canonical order to serialize preference changes.
    for (const recipient of input.recipientIds)
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${recipient}::uuid FOR UPDATE`;
    const plans: Array<{ recipient: string; instants: Date[] }> = [];
    const now = clock();
    if (appointment.starts_at <= now) return { status: "unavailable" };
    for (const recipient of input.recipientIds) {
      const rows = await tx.$queryRaw<
        Array<{ offset_ms: bigint }>
      >`SELECT offset_ms FROM general_reminder_preferences WHERE user_id = ${recipient}::uuid ORDER BY offset_ms`;
      const offsets = [
        ...new Set([
          ...rows.map((row) => Number(row.offset_ms)),
          ...input.customOffsetMs,
        ]),
      ];
      if (offsets.length > 20) return { status: "too-many" };
      const instants = offsets.map(
        (offset) => new Date(appointment.starts_at.getTime() - offset),
      );
      if (instants.some((due) => due <= now)) return { status: "unavailable" };
      plans.push({ recipient, instants });
    }
    const finalActor = await authenticateAccessToken(tx, token, clock),
      committedAt = clock();
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (
      appointment.starts_at <= committedAt ||
      plans.some((plan) => plan.instants.some((due) => due <= committedAt))
    )
      return { status: "unavailable" };
    for (const plan of plans) {
      for (const offset of input.customOffsetMs)
        await tx.$executeRaw`INSERT INTO appointment_reminder_preferences (owner_id, appointment_id, recipient_id, offset_ms, confirmed_at) VALUES (${actor.userId}::uuid, ${input.appointmentId}::uuid, ${plan.recipient}::uuid, ${BigInt(offset)}, ${committedAt})`;
      for (const due of plan.instants) {
        const reminder = randomUUID();
        await tx.$executeRaw`INSERT INTO scheduled_reminders (id, owner_id, appointment_id, revision, recipient_id, due_at, created_at, confirmed_at) VALUES (${reminder}::uuid, ${actor.userId}::uuid, ${input.appointmentId}::uuid, ${input.revision}, ${plan.recipient}::uuid, ${due}, ${committedAt}, ${committedAt})`;
        await tx.$executeRaw`INSERT INTO reminder_outbox (id, reminder_id, created_at) VALUES (${randomUUID()}::uuid, ${reminder}::uuid, ${committedAt})`;
      }
    }
    await tx.$executeRaw`INSERT INTO initial_reminder_batches (owner_id, request_key, appointment_id, revision, payload_digest, recipients, created_at) VALUES (${actor.userId}::uuid, ${input.requestKey}::uuid, ${input.appointmentId}::uuid, ${input.revision}, ${digest}, ${JSON.stringify(input.recipientIds)}::jsonb, ${committedAt})`;
    return { status: "created" };
  });
}
