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
    const rows = await tx.$queryRaw<Array<{ version: number; starts_at: Date; cancelled_at: Date | null; deleted_at: Date | null; completed_at: Date | null; visibility: string; custom_modality_id: string | null; custom_modality_name: string | null; meeting_link: string | null; phone_number: string | null }>>`
      SELECT version, starts_at, cancelled_at, deleted_at, completed_at, visibility, custom_modality_id, custom_modality_name, meeting_link, phone_number FROM timed_appointments
      WHERE id = ${appointmentId}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!rows[0]) return { status: "not-found" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    if (operation === "EDIT") {
      const [terminalAssignment] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${appointmentId}::uuid AND removed_at IS NULL AND completed_at IS NOT NULL
        LIMIT 1 FOR UPDATE
      `;
      if (terminalAssignment) return { status: "unavailable" };
    }
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId) return { status: "unauthorized" };
    const prior = await tx.$queryRaw<Array<{ payload_digest: string; result_version: number }>>`
      SELECT payload_digest, result_version FROM timed_appointment_mutation_receipts
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid
    `;
    if (prior.length) return prior[0].payload_digest === digest
      ? { status: "replayed", version: prior[0].result_version }
      : { status: "idempotency-conflict" };
    if (rows[0].version !== input.baseVersion) return { status: "version-conflict" };
    const now = clock();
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
      await tx.$executeRaw`
        UPDATE timed_appointments SET title = ${edit.title}, reason = ${edit.reason}, place = ${edit.place},
          address = ${edit.address ?? null}, modality = ${edit.modality}, custom_modality_id = ${edit.customModalityId ?? null}::uuid, custom_modality_name = ${customName}, meeting_link = ${meetingLink}, phone_number = ${phoneNumber}, priority = ${edit.priority},
          visibility = ${edit.visibility}, time_zone = ${edit.timeZone}, starts_at = ${start}, ends_at = ${end},
          version = version + 1 WHERE id = ${appointmentId}::uuid AND owner_id = ${actor.userId}::uuid
      `;
    } else {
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


