import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

const text = z.string().trim().min(1).max(4096);
const uuid = z.uuid().transform((value) => value.toLowerCase());
const schema = z.strictObject({
  requestKey: uuid,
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

/** Correct unequivocally past civil content without changing appointment state or semantic version. */
export async function correctPastCivil(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const id = uuid.safeParse(appointmentId),
    parsed = schema.safeParse(body);
  if (!id.success || !parsed.success) return { status: "invalid" };
  const input = parsed.data,
    digest = createHash("sha256")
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
        temporal_type: string;
        start_date: string;
        end_date: string | null;
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`
      SELECT version, historical_revision, title, reason, place, address, modality, meeting_link, phone_number, temporal_type, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date, deleted_at, cancelled_at, completed_at FROM civil_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE`;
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
    >`SELECT appointment_id, payload_digest, revision FROM civil_appointment_historical_corrections WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (prior)
      return prior.appointment_id === id.data && prior.payload_digest === digest
        ? { status: "replayed", historicalRevision: prior.revision }
        : { status: "idempotency-conflict" };
    if (
      row.version !== input.baseVersion ||
      row.historical_revision !== input.baseHistoricalRevision
    )
      return { status: "version-conflict" };
    if (row.deleted_at || row.cancelled_at) return { status: "state-conflict" };
    const finalActor = await authenticateAccessToken(tx, token, clock),
      now = clock();
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const earliestDate = new Date(now.getTime() - 14 * 60 * 60_000)
      .toISOString()
      .slice(0, 10);
    const definitelyPast =
      row.temporal_type === "DATE_ONLY"
        ? row.start_date < earliestDate
        : row.temporal_type === "ALL_DAY" &&
          row.end_date !== null &&
          row.end_date <= earliestDate;
    if (!row.completed_at && !definitelyPast)
      return { status: "state-conflict" };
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
    await tx.$executeRaw`UPDATE civil_appointments SET title = ${input.title}, reason = ${input.reason}, place = ${input.place}, address = ${address}, meeting_link = ${meetingLink}, phone_number = ${phoneNumber}, historical_revision = ${revision} WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_historical_corrections (appointment_id, owner_id, revision, actor_id, request_key, payload_digest, occurred_at, previous_content, corrected_content, justification) VALUES (${id.data}::uuid, ${actor.userId}::uuid, ${revision}, ${actor.userId}::uuid, ${input.requestKey}::uuid, ${digest}, ${now}, ${previous}::jsonb, ${corrected}::jsonb, ${input.justification})`;
    return { status: "applied", historicalRevision: revision };
  });
}
