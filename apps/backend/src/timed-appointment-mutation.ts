import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { instantMatchesZone, type VerifyRecoverableRpo } from "./timed-appointment-service.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

const text = z.string().trim().min(1).max(4096);
const instant = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/);
const common = { requestKey: z.uuid(), baseVersion: z.number().int().positive().max(2147483646) };
const cancelSchema = z.strictObject({ ...common, confirmed: z.literal(true) });
const editSchema = z.strictObject({
  ...common, title: text, reason: text, place: text, address: text.optional(),
  modality: z.enum(["IN_PERSON", "VIRTUAL", "PHONE", "CUSTOM"]), customModalityId: z.uuid().transform(value => value.toLowerCase()).optional(), meetingLink: text.nullable().optional(), phoneNumber: text.nullable().optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
  visibility: z.enum(["PRIVATE", "SHARED"]), timeZone: text,
  startsAt: instant, endsAt: instant.optional(),
  discardReminders: z.literal(true).optional(),
  overlapConfirmation: z.string().regex(/^[0-9a-f]{64}$/).optional(),
});

type MutationResult =
  | { status: "invalid" | "unauthorized" | "not-found" | "unavailable" | "version-conflict" | "state-conflict" | "idempotency-conflict" }
  | { status: "overlap"; confirmationToken: string }
  | { status: "applied" | "replayed"; version: number };

/** Owner-only mutation. Calendar locking serializes conflict detection for this service. */
export async function mutateOwnedTimedAppointment(
  database: PrismaClient, accessToken: unknown, appointmentId: string, operation: "EDIT" | "CANCEL",
  body: unknown, clock: () => Date, _verifyRecoverableRpo?: VerifyRecoverableRpo,
): Promise<MutationResult> {
  if (!z.uuid().safeParse(appointmentId).success) return { status: "invalid" };
  const parsed = operation === "EDIT" ? editSchema.safeParse(body) : cancelSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const input = parsed.data;
  const edit = operation === "EDIT" ? editSchema.parse(body) : null;
  if (edit && (((edit.modality === "CUSTOM") !== !!edit.customModalityId) || (edit.modality === "IN_PERSON" && !edit.address) ||
    !instantMatchesZone(edit.startsAt, edit.timeZone) ||
    (edit.endsAt !== undefined && (!instantMatchesZone(edit.endsAt, edit.timeZone) ||
      Date.parse(edit.endsAt) <= Date.parse(edit.startsAt))))) return { status: "invalid" };
  const { overlapConfirmation: _confirmation, ...canonicalEdit } = edit ?? { overlapConfirmation: undefined };
  const digest = createHash("sha256").update(JSON.stringify({ appointmentId, operation, input: edit ? canonicalEdit : input })).digest("hex");

  return database.$transaction(async (tx): Promise<MutationResult> => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    await tx.$queryRaw`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    const rows = await tx.$queryRaw<Array<{ version: number; starts_at: Date; ends_at: Date | null; time_zone: string; title: string; reason: string; place: string; address: string | null; modality: string; priority: string; cancelled_at: Date | null; deleted_at: Date | null; completed_at: Date | null; visibility: string; custom_modality_id: string | null; custom_modality_name: string | null; meeting_link: string | null; phone_number: string | null }>>`
      SELECT version, starts_at, ends_at, time_zone, title, reason, place, address, modality, priority, cancelled_at, deleted_at, completed_at, visibility, custom_modality_id, custom_modality_name, meeting_link, phone_number FROM timed_appointments
      WHERE id = ${appointmentId}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!rows[0]) return { status: "not-found" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId) return { status: "unauthorized" };
    const prior = await tx.$queryRaw<Array<{ payload_digest: string; result_version: number }>>`
      SELECT payload_digest, result_version FROM timed_appointment_mutation_receipts
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid
    `;
    if (prior.length) return prior[0].payload_digest === digest
      ? { status: "replayed", version: prior[0].result_version }
      : { status: "idempotency-conflict" };
    if (operation === "EDIT") {
      const [terminalAssignment] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${appointmentId}::uuid AND removed_at IS NULL AND completed_at IS NOT NULL
        LIMIT 1 FOR UPDATE
      `;
      if (terminalAssignment) return { status: "unavailable" };
    }
    if (rows[0].version !== input.baseVersion) return { status: "version-conflict" };
    let now = clock();
    if (rows[0].deleted_at || rows[0].cancelled_at || rows[0].completed_at || rows[0].starts_at <= now ||
      (edit && (new Date(edit.startsAt) <= now || edit.visibility !== rows[0].visibility))) return { status: "state-conflict" };
    if (edit) {
      const meetingLink = edit.meetingLink === undefined ? rows[0].meeting_link : edit.meetingLink, phoneNumber = edit.phoneNumber === undefined ? rows[0].phone_number : edit.phoneNumber;
      if ((meetingLink && edit.modality !== "VIRTUAL") || (phoneNumber && edit.modality !== "PHONE")) return { status: "invalid" };
      let customName: string | null = null;
      if (edit.customModalityId) {
        if (edit.customModalityId === rows[0].custom_modality_id) customName = rows[0].custom_modality_name;
        else { const [custom] = await tx.$queryRaw<Array<{ name: string }>>`SELECT name FROM custom_modalities WHERE id = ${edit.customModalityId}::uuid AND owner_id = ${actor.userId}::uuid AND retired_at IS NULL FOR UPDATE`; if (!custom) return { status: "not-found" }; customName = custom.name; }
        if (!customName) return { status: "unavailable" };
      }
      const start = new Date(edit.startsAt);
      const end = edit.endsAt ? new Date(edit.endsAt) : null;
      if (rows[0].title === edit.title && rows[0].reason === edit.reason && rows[0].place === edit.place &&
          rows[0].address === (edit.address ?? null) && rows[0].modality === edit.modality &&
          rows[0].custom_modality_id === (edit.customModalityId ?? null) && rows[0].meeting_link === meetingLink &&
          rows[0].phone_number === phoneNumber && rows[0].priority === edit.priority && rows[0].time_zone === edit.timeZone &&
          rows[0].starts_at.getTime() === start.getTime() && (rows[0].ends_at?.getTime() ?? null) === (end?.getTime() ?? null)) return { status: "state-conflict" };
      const assignments = await tx.$queryRaw<Array<{ assignee_id: string; link_revision: number | null; status: string | null; revision: number | null }>>`
        SELECT x.assignee_id, x.link_revision, l.status::text AS status, l.revision FROM appointment_assignments x
        LEFT JOIN owner_assistant_links l ON l.owner_id = x.owner_id AND l.assistant_id = x.assignee_id
        WHERE x.owner_id = ${actor.userId}::uuid AND x.appointment_id = ${appointmentId}::uuid AND x.removed_at IS NULL
        ORDER BY x.id FOR UPDATE OF x
      `;
      if (assignments.some(a => a.assignee_id !== actor.userId && (rows[0].visibility !== "SHARED" || a.status !== "ACTIVE" || a.revision !== a.link_revision))) return { status: "unavailable" };
      const requests = await tx.$queryRaw<Array<{ expires_at: Date }>>`
        SELECT expires_at FROM appointment_change_requests WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${appointmentId}::uuid AND status = 'PENDING' ORDER BY id FOR UPDATE
      `;
      await tx.$queryRaw`
        SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
        WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointmentId}::uuid
          AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL ORDER BY o.id FOR UPDATE OF o
      `;
      const pendingReminders = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${appointmentId}::uuid
          AND cancelled_at IS NULL AND processed_at IS NULL ORDER BY id FOR UPDATE
      `;
      const [uncertain] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
        WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointmentId}::uuid
          AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL AND o.delivery_attempted_at IS NOT NULL LIMIT 1
      `;
      if (uncertain || (pendingReminders.length > 0 && edit.discardReminders !== true)) return { status: "unavailable" };
      const overlaps = await tx.$queryRaw<Array<{ id: string; version: number }>>`
        SELECT id, version FROM timed_appointments WHERE owner_id = ${actor.userId}::uuid
          AND id <> ${appointmentId}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL AND (
            (ends_at IS NULL AND ${end}::timestamptz IS NULL AND starts_at = ${start}) OR
            (ends_at IS NULL AND ${end}::timestamptz IS NOT NULL AND starts_at >= ${start} AND starts_at < ${end}) OR
            (ends_at IS NOT NULL AND ${end}::timestamptz IS NULL AND ${start} >= starts_at AND ${start} < ends_at) OR
            (ends_at IS NOT NULL AND ${end}::timestamptz IS NOT NULL AND starts_at < ${end} AND ends_at > ${start})
          ) ORDER BY id
      `;
      if (overlaps.length) {
        const confirmationToken = createHash("sha256").update(JSON.stringify({ digest, overlaps })).digest("hex");
        if (edit.overlapConfirmation !== confirmationToken) return { status: "overlap", confirmationToken };
      }
      const finalActor = await authenticateAccessToken(tx, accessToken, clock);
      now = clock();
      if (!finalActor || finalActor.sessionId !== actor.sessionId) return { status: "unauthorized" };
      if (rows[0].starts_at <= now || start <= now) return { status: "state-conflict" };
      if (requests.some(request => request.expires_at > now)) return { status: "unavailable" };
      await tx.$executeRaw`
        UPDATE reminder_outbox o SET cancelled_at = ${now} FROM scheduled_reminders r
        WHERE o.reminder_id = r.id AND r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointmentId}::uuid
          AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL
      `;
      await tx.$executeRaw`
        UPDATE scheduled_reminders SET cancelled_at = ${now} WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${appointmentId}::uuid AND processed_at IS NULL AND cancelled_at IS NULL
      `;
      await tx.$executeRaw`
        UPDATE timed_appointments SET title = ${edit.title}, reason = ${edit.reason}, place = ${edit.place},
          address = ${edit.address ?? null}, modality = ${edit.modality}, custom_modality_id = ${edit.customModalityId ?? null}::uuid, custom_modality_name = ${customName}, meeting_link = ${meetingLink}, phone_number = ${phoneNumber}, priority = ${edit.priority},
          visibility = ${edit.visibility}, time_zone = ${edit.timeZone}, starts_at = ${start}, ends_at = ${end},
          version = version + 1 WHERE id = ${appointmentId}::uuid AND owner_id = ${actor.userId}::uuid
      `;
    } else {
      const assignments = await tx.$queryRaw<Array<{ completed_at: Date | null }>>`
        SELECT completed_at FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${appointmentId}::uuid AND removed_at IS NULL ORDER BY id FOR UPDATE
      `;
      const requests = await tx.$queryRaw<Array<{ expires_at: Date }>>`
        SELECT expires_at FROM appointment_change_requests WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${appointmentId}::uuid AND status = 'PENDING' ORDER BY id FOR UPDATE
      `;
      await tx.$queryRaw`
        SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
        WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointmentId}::uuid
          AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL ORDER BY o.id FOR UPDATE OF o
      `;
      await tx.$queryRaw`
        SELECT id FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${appointmentId}::uuid AND cancelled_at IS NULL AND processed_at IS NULL ORDER BY id FOR UPDATE
      `;
      const [uncertain] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT o.id FROM reminder_outbox o JOIN scheduled_reminders r ON r.id = o.reminder_id
        WHERE r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointmentId}::uuid
          AND o.cancelled_at IS NULL AND o.dispatched_at IS NULL AND o.delivery_attempted_at IS NOT NULL LIMIT 1
      `;
      const finalActor = await authenticateAccessToken(tx, accessToken, clock);
      now = clock();
      if (!finalActor || finalActor.sessionId !== actor.sessionId) return { status: "unauthorized" };
      if (rows[0].starts_at <= now) return { status: "state-conflict" };
      if (uncertain || assignments.some(item => item.completed_at !== null) || requests.some(request => request.expires_at > now)) return { status: "unavailable" };
      // Cancellation never recreates delivery; history of responsibilities remains intact.
      await tx.$executeRaw`
        UPDATE reminder_outbox o SET cancelled_at = ${now} FROM scheduled_reminders r
        WHERE o.reminder_id = r.id AND r.owner_id = ${actor.userId}::uuid AND r.appointment_id = ${appointmentId}::uuid
          AND o.dispatched_at IS NULL AND o.cancelled_at IS NULL
      `;
      await tx.$executeRaw`
        UPDATE scheduled_reminders SET cancelled_at = ${now} WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${appointmentId}::uuid AND processed_at IS NULL AND cancelled_at IS NULL
      `;
      await tx.$executeRaw`
        UPDATE timed_appointments SET cancelled_at = ${now}, version = version + 1
        WHERE id = ${appointmentId}::uuid AND owner_id = ${actor.userId}::uuid
      `;
    }
    const version = input.baseVersion + 1;
    if (operation === "EDIT") {
      // A semantic edit leaves older acknowledgments historical and requires
      // a fresh acknowledgment for each current assignment.
      await tx.$executeRaw`
        INSERT INTO appointment_acknowledgments (assignment_id, revision, created_at)
        SELECT id, ${version}, ${now} FROM appointment_assignments
        WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${appointmentId}::uuid AND removed_at IS NULL
      `;
    }
    await tx.$executeRaw`
      INSERT INTO timed_appointment_mutation_receipts (owner_id, request_key, appointment_id, operation, payload_digest, result_version)
      VALUES (${actor.userId}::uuid, ${input.requestKey}::uuid, ${appointmentId}::uuid, ${operation}, ${digest}, ${version})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${appointmentId}::uuid, ${actor.userId}::uuid, ${actor.userId}::uuid, ${operation}, ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, ${operation}, ${now}, to_jsonb(a)
      FROM timed_appointments a WHERE id = ${appointmentId}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    return { status: "applied", version };
  });
}


