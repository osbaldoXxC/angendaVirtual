import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

const text = z.string().trim().min(1).max(4096);
const schema = z.strictObject({
  requestKey: z.uuid().transform((v) => v.toLowerCase()),
  baseVersion: z.number().int().positive().max(2147483647),
  baseHistoricalRevision: z.number().int().min(0).max(2147483646),
  title: text,
  reason: text,
  place: text,
  address: text.nullable().optional(),
  meetingLink: text.nullable().optional(),
  phoneNumber: text.nullable().optional(),
  justification: text,
  confirmed: z.literal(true),
});
type Result =
  | {
      status:
        | "invalid"
        | "unauthorized"
        | "not-found"
        | "unavailable"
        | "version-conflict"
        | "state-conflict"
        | "idempotency-conflict";
    }
  | { status: "applied" | "replayed"; historicalRevision: number };

/** Explicit owner-only correction of a completed or definitively ended TIMED appointment.
 * Completion, acknowledgments, assignments and reminders are never changed. */
export async function correctCompletedAppointment(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const id = z
      .uuid()
      .transform((v) => v.toLowerCase())
      .safeParse(appointmentId),
    parsed = schema.safeParse(body);
  if (!id.success || !parsed.success) return { status: "invalid" };
  const input = parsed.data;
  const digest = createHash("sha256")
    .update(JSON.stringify({ appointmentId: id.data, input }))
    .digest("hex");
  return prisma.$transaction(async (tx): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" };
    const [row] = await tx.$queryRaw<
      Array<{
        version: number;
        historical_revision: number;
        title: string;
        reason: string;
        place: string;
        address: string | null;
        modality: string;
        meeting_link: string | null;
        phone_number: string | null;
        ends_at: Date | null;
        completed_at: Date | null;
        cancelled_at: Date | null;
        deleted_at: Date | null;
      }>
    >`
      SELECT version, historical_revision, title, reason, place, address, modality, meeting_link, phone_number, ends_at, completed_at, cancelled_at, deleted_at
      FROM timed_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!row) return { status: "not-found" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const [prior] = await tx.$queryRaw<
      Array<{
        appointment_id: string;
        payload_digest: string;
        revision: number;
      }>
    >`
      SELECT appointment_id, payload_digest, revision FROM timed_appointment_historical_corrections
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid
    `;
    if (prior)
      return prior.appointment_id === id.data && prior.payload_digest === digest
        ? { status: "replayed", historicalRevision: prior.revision }
        : { status: "idempotency-conflict" };
    if (
      row.version !== input.baseVersion ||
      row.historical_revision !== input.baseHistoricalRevision
    )
      return { status: "version-conflict" };
    const now = clock();
    // Without an end instant, do not invent a past boundary or duration.
    const definitelyEnded = row.ends_at !== null && row.ends_at < now;
    if (
      (!row.completed_at && !definitelyEnded) ||
      row.cancelled_at ||
      row.deleted_at
    )
      return { status: "state-conflict" };
    // Existing acknowledgments refer to the appointment version, which must be
    // preserved for history. Until a separate content/acknowledgment contract
    // exists, don't let unfinished assignees act on changed content under an
    // earlier acknowledgment, or leave an outstanding proposal based on it.
    if (!row.completed_at) {
      const assignments = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${id.data}::uuid AND removed_at IS NULL ORDER BY id FOR UPDATE
      `;
      const pending = await tx.$queryRaw<
        Array<{ id: string; expires_at: Date }>
      >`
        SELECT id, expires_at FROM appointment_change_requests WHERE owner_id = ${actor.userId}::uuid
          AND appointment_id = ${id.data}::uuid AND status = 'PENDING' ORDER BY id FOR UPDATE
      `;
      if (
        assignments.length ||
        pending.some((request) => request.expires_at > clock())
      )
        return { status: "unavailable" };
    }
    const finalActor = await authenticateAccessToken(tx, token, clock);
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const address = input.address === undefined ? row.address : input.address;
    const meetingLink =
      input.meetingLink === undefined ? row.meeting_link : input.meetingLink;
    const phoneNumber =
      input.phoneNumber === undefined ? row.phone_number : input.phoneNumber;
    if (
      (row.modality === "IN_PERSON" && !address) ||
      (meetingLink && row.modality !== "VIRTUAL") ||
      (phoneNumber && row.modality !== "PHONE")
    )
      return { status: "invalid" };
    const previous = JSON.stringify({
      title: row.title,
      reason: row.reason,
      place: row.place,
      address: row.address,
      meetingLink: row.meeting_link,
      phoneNumber: row.phone_number,
    });
    const corrected = JSON.stringify({
      title: input.title,
      reason: input.reason,
      place: input.place,
      address,
      meetingLink,
      phoneNumber,
    });
    if (previous === corrected) return { status: "invalid" };
    const revision = row.historical_revision + 1;
    await tx.$executeRaw`UPDATE timed_appointments SET title = ${input.title}, reason = ${input.reason}, place = ${input.place}, address = ${address}, meeting_link = ${meetingLink}, phone_number = ${phoneNumber}, historical_revision = ${revision}
      WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_historical_corrections (appointment_id, owner_id, revision, actor_id, request_key, payload_digest, occurred_at, previous_content, corrected_content, justification)
      VALUES (${id.data}::uuid, ${actor.userId}::uuid, ${revision}, ${actor.userId}::uuid, ${input.requestKey}::uuid, ${digest}, ${now}, ${previous}::jsonb, ${corrected}::jsonb, ${input.justification})
    `;
    return { status: "applied", historicalRevision: revision };
  });
}
