import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { civilDate } from "./civil-temporal.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";
const uuid = z.uuid().transform((value) => value.toLowerCase());
const common = {
  requestKey: uuid,
  baseVersion: z.number().int().positive().max(2147483646),
  confirmed: z.literal(true),
  startDate: civilDate,
};
const schema = z.discriminatedUnion("type", [
  z.strictObject({ ...common, type: z.literal("DATE_ONLY") }),
  z.strictObject({
    ...common,
    type: z.literal("ALL_DAY"),
    endDate: civilDate,
    busy: z.boolean(),
  }),
]);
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
  | { status: "applied" | "replayed"; version: number };
/** Change civil dates or explicitly choose the other civil type without assigning a time zone. */
export async function changeCivilDates(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const id = uuid.safeParse(appointmentId),
    parsed = schema.safeParse(body);
  if (!id.success || !parsed.success) return { status: "invalid" };
  const input = parsed.data;
  if (input.type === "ALL_DAY" && input.endDate <= input.startDate)
    return { status: "invalid" };
  const digest = createHash("sha256")
      .update(
        JSON.stringify({ appointmentId: id.data, operation: "DATES", input }),
      )
      .digest("hex"),
    endDate = input.type === "ALL_DAY" ? input.endDate : null;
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
        temporal_type: string;
        start_date: string;
        end_date: string | null;
        busy: boolean | null;
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`
   SELECT version, temporal_type, to_char(start_date,'YYYY-MM-DD') AS start_date, to_char(end_date,'YYYY-MM-DD') AS end_date, busy, deleted_at, cancelled_at, completed_at FROM civil_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!row) return { status: "not-found" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const [prior] = await tx.$queryRaw<
      Array<{
        appointment_id: string;
        payload_digest: string;
        result_version: number;
      }>
    >`SELECT appointment_id, payload_digest, result_version FROM civil_appointment_mutation_receipts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (prior)
      return prior.appointment_id === id.data && prior.payload_digest === digest
        ? { status: "replayed", version: prior.result_version }
        : { status: "idempotency-conflict" };
    const [other] = await tx.$queryRaw<
      Array<{ present: boolean }>
    >`SELECT EXISTS(SELECT 1 FROM civil_appointment_deletion_receipts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid) OR EXISTS(SELECT 1 FROM civil_appointment_completions WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid) AS present`;
    if (!other || other.present) return { status: "idempotency-conflict" };
    if (row.version !== input.baseVersion)
      return { status: "version-conflict" };
    if (row.deleted_at || row.cancelled_at || row.completed_at)
      return { status: "state-conflict" };
    if (row.temporal_type !== input.type) {
      // Converting a materialized occurrence would change its series semantics;
      // those rules remain unavailable until occurrence exceptions are integrated.
      const [occurrence] = await tx.$queryRaw<
        Array<{ appointment_id: string }>
      >`SELECT appointment_id FROM civil_recurrence_occurrences WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${id.data}::uuid FOR SHARE`;
      if (occurrence) return { status: "unavailable" };
    }
    if (
      row.temporal_type === input.type &&
      row.start_date === input.startDate &&
      row.end_date === endDate &&
      (input.type === "DATE_ONLY" || row.busy === input.busy)
    )
      return { status: "state-conflict" };
    const now = clock(),
      maxDate = new Date(now.getTime() + 14 * 60 * 60_000)
        .toISOString()
        .slice(0, 10);
    if (row.start_date <= maxDate || input.startDate <= maxDate)
      return { status: "unavailable" };
    // Civil overlap policy is unresolved. Only change when the target envelope is unambiguous.
    const [conflict] = await tx.$queryRaw<
      Array<{ present: boolean }>
    >`SELECT EXISTS (
    SELECT 1 FROM civil_appointments c WHERE c.owner_id = ${actor.userId}::uuid AND c.id <> ${id.data}::uuid AND c.deleted_at IS NULL AND c.cancelled_at IS NULL
      AND c.start_date < COALESCE(${endDate}::date, ${input.startDate}::date + 1) AND COALESCE(c.end_date, c.start_date + 1) > ${input.startDate}::date
   ) OR EXISTS (
    SELECT 1 FROM timed_appointments t WHERE t.owner_id = ${actor.userId}::uuid AND t.deleted_at IS NULL AND t.cancelled_at IS NULL
      AND t.starts_at < ((COALESCE(${endDate}::date, ${input.startDate}::date + 1)::timestamp + interval '14 hours') AT TIME ZONE 'UTC')
      AND ((t.ends_at IS NULL AND t.starts_at >= ((${input.startDate}::date::timestamp - interval '14 hours') AT TIME ZONE 'UTC')) OR t.ends_at > ((${input.startDate}::date::timestamp - interval '14 hours') AT TIME ZONE 'UTC'))
   ) AS present`;
    if (!conflict || conflict.present) return { status: "unavailable" };
    const finalActor = await authenticateAccessToken(tx, token, clock),
      commitTime = clock();
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const finalMax = new Date(commitTime.getTime() + 14 * 60 * 60_000)
      .toISOString()
      .slice(0, 10);
    if (row.start_date <= finalMax || input.startDate <= finalMax)
      return { status: "unavailable" };
    const version = row.version + 1,
      busy = input.type === "ALL_DAY" ? input.busy : null;
    await tx.$executeRaw`UPDATE civil_appointments SET temporal_type = ${input.type}, start_date = ${input.startDate}::date, end_date = ${endDate}::date, busy = ${busy}, version = ${version} WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_mutation_receipts (owner_id, request_key, appointment_id, payload_digest, result_version) VALUES (${actor.userId}::uuid, ${input.requestKey}::uuid, ${id.data}::uuid, ${digest}, ${version})`;
    await tx.$executeRaw`INSERT INTO civil_appointment_category_sets (appointment_id, owner_id, revision) VALUES (${id.data}::uuid, ${actor.userId}::uuid, ${version})`;
    await tx.$executeRaw`INSERT INTO civil_appointment_category_revisions (appointment_id, owner_id, revision, category_id) SELECT appointment_id, owner_id, ${version}, category_id FROM civil_appointment_categories WHERE appointment_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot) SELECT id, owner_id, version, ${actor.userId}::uuid, 'EDIT', ${commitTime}, to_jsonb(a) FROM civil_appointments a WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    return { status: "applied", version };
  });
}
