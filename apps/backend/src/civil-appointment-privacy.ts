import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { runAgendaMutation } from "./calendar-repository.js";
import { lockViewers, viewerSelection } from "./appointment-viewers.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const schema = z.strictObject({
  viewers: viewerSelection.optional(),
  requestKey: uuid,
  baseVersion: z.number().int().positive().max(2147483646),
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
  | { status: "applied" | "replayed"; version: number };

/** Owner-only visibility change for the current civil model, which has no assignments or reminders. */
export async function changeCivilVisibility(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  visibility: "PRIVATE" | "SHARED",
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const id = uuid.safeParse(appointmentId),
    parsed = schema.safeParse(body);
  if (!id.success || !parsed.success) return { status: "invalid" };
  const input = parsed.data,
    digest = createHash("sha256")
      .update(
        JSON.stringify({
          appointmentId: id.data,
          operation: "VISIBILITY",
          visibility,
          input,
        }),
      )
      .digest("hex");
  if (visibility === "PRIVATE" && input.viewers) return { status: "invalid" };
  return runAgendaMutation<Result>(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" };
    const [row] = await tx.$queryRaw<
      Array<{
        version: number;
        visibility: string;
        start_date: string;
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`
      SELECT version, visibility, to_char(start_date, 'YYYY-MM-DD') AS start_date, deleted_at, cancelled_at, completed_at FROM civil_appointments
      WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!row) return { status: "not-found" };
    await admit();
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const [prior] = await tx.$queryRaw<
      Array<{
        appointment_id: string;
        payload_digest: string;
        result_version: number;
      }>
    >`
      SELECT appointment_id, payload_digest, result_version FROM civil_appointment_mutation_receipts
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (prior)
      return prior.appointment_id === id.data && prior.payload_digest === digest
        ? { status: "replayed", version: prior.result_version }
        : { status: "idempotency-conflict" };
    const [other] = await tx.$queryRaw<
      Array<{ found: number }>
    >`SELECT 1 AS found FROM civil_appointment_deletion_receipts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (other) return { status: "idempotency-conflict" };
    const [completionReceipt] = await tx.$queryRaw<
      Array<{ found: number }>
    >`SELECT 1 AS found FROM civil_appointment_completions WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (completionReceipt) return { status: "idempotency-conflict" };
    if (row.version !== input.baseVersion)
      return { status: "version-conflict" };
    if (row.deleted_at || row.cancelled_at || row.completed_at)
      return { status: "not-found" };
    if (row.visibility === visibility) return { status: "state-conflict" };
    const viewers = await lockViewers(tx, actor.userId, input.viewers);
    if (viewers === false) return { status: "state-conflict" };
    const finalActor = await authenticateAccessToken(tx, token, clock),
      now = clock();
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (
      row.start_date <=
      new Date(now.getTime() + 14 * 60 * 60_000).toISOString().slice(0, 10)
    )
      return { status: "unavailable" };
    const version = row.version + 1;
    await tx.$executeRaw`UPDATE civil_appointments SET visibility = ${visibility}, viewer_links = ${viewers}::jsonb, version = ${version} WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_mutation_receipts (owner_id, request_key, appointment_id, payload_digest, result_version) VALUES (${actor.userId}::uuid, ${input.requestKey}::uuid, ${id.data}::uuid, ${digest}, ${version})`;
    await tx.$executeRaw`INSERT INTO civil_appointment_category_sets (appointment_id, owner_id, revision) VALUES (${id.data}::uuid, ${actor.userId}::uuid, ${version})`;
    await tx.$executeRaw`INSERT INTO civil_appointment_category_revisions (appointment_id, owner_id, revision, category_id) SELECT appointment_id, owner_id, ${version}, category_id FROM civil_appointment_categories WHERE appointment_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot) SELECT id, owner_id, version, ${actor.userId}::uuid, 'EDIT', ${now}, to_jsonb(a) FROM civil_appointments a WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    return { status: "applied", version };
  });
}
