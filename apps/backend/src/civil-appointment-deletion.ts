import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { runAgendaMutation } from "./calendar-repository.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const schema = z.strictObject({
  requestKey: uuid,
  baseVersion: z.number().int().positive().max(2147483646),
  confirmed: z.literal(true),
  overlapConfirmation: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});
const retentionMs = 90 * 24 * 60 * 60_000;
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
  | { status: "applied" | "replayed"; version: number }
  | { status: "overlap"; confirmationToken: string };

/** Owner-only soft delete/restore. Shared appointments are deleted as private; no physical purge. */
export async function changeCivilDeletion(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  operation: "DELETE" | "RESTORE",
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const id = uuid.safeParse(appointmentId),
    parsed = schema.safeParse(body);
  if (!id.success || !parsed.success) return { status: "invalid" };
  if (operation === "DELETE" && parsed.data.overlapConfirmation)
    return { status: "invalid" };
  const input = parsed.data,
    digest = createHash("sha256")
      .update(JSON.stringify({ appointmentId: id.data, operation, input }))
      .digest("hex");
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
        start_date: string;
        visibility: string;
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`
      SELECT version, to_char(start_date, 'YYYY-MM-DD') AS start_date, visibility, deleted_at, cancelled_at, completed_at FROM civil_appointments
      WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!row) return { status: "not-found" };
    await admit();
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const [prior] = await tx.$queryRaw<
      Array<{
        appointment_id: string;
        operation: string;
        payload_digest: string;
        result_version: number;
      }>
    >`
      SELECT appointment_id, operation, payload_digest, result_version FROM civil_appointment_deletion_receipts
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid
    `;
    if (prior)
      return prior.appointment_id === id.data &&
        prior.operation === operation &&
        prior.payload_digest === digest
        ? { status: "replayed", version: prior.result_version }
        : { status: "idempotency-conflict" };
    const [otherReceipt] = await tx.$queryRaw<
      Array<{ found: number }>
    >`SELECT 1 AS found FROM civil_appointment_mutation_receipts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (otherReceipt) return { status: "idempotency-conflict" };
    const [completionReceipt] = await tx.$queryRaw<
      Array<{ found: number }>
    >`SELECT 1 AS found FROM civil_appointment_completions WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (completionReceipt) return { status: "idempotency-conflict" };
    if (row.version !== input.baseVersion)
      return { status: "version-conflict" };
    const now = clock();
    if (operation === "RESTORE" && row.visibility !== "PRIVATE")
      return { status: "unavailable" };
    if (operation === "DELETE" && row.deleted_at !== null)
      return { status: "state-conflict" };
    if (operation === "RESTORE") {
      if (!row.deleted_at) return { status: "state-conflict" };
      const age = now.getTime() - row.deleted_at.getTime();
      if (age < 0 || age >= retentionMs) return { status: "unavailable" };
      // Ask the owner to confirm potential collisions in the civil envelope.
      // The UTC envelope uses +/-14 h only as a conservative bound, not as an
      // appointment time or an inferred duration for a DATE_ONLY event.
      const overlaps = await tx.$queryRaw<
        Array<{ kind: string; id: string; version: number }>
      >`
          SELECT 'civil' AS kind, candidate.id,candidate.version FROM civil_appointments candidate JOIN civil_appointments target ON target.id = ${id.data}::uuid AND target.owner_id = ${actor.userId}::uuid
          WHERE candidate.owner_id = target.owner_id AND candidate.id <> target.id AND candidate.deleted_at IS NULL AND candidate.cancelled_at IS NULL
            AND candidate.start_date < COALESCE(target.end_date, target.start_date + 1)
            AND COALESCE(candidate.end_date, candidate.start_date + 1) > target.start_date
        UNION ALL
          SELECT 'timed' AS kind, candidate.id,candidate.version FROM timed_appointments candidate JOIN civil_appointments target ON target.id = ${id.data}::uuid AND target.owner_id = ${actor.userId}::uuid
          WHERE candidate.owner_id = target.owner_id AND candidate.deleted_at IS NULL AND candidate.cancelled_at IS NULL
            AND candidate.starts_at < ((COALESCE(target.end_date, target.start_date + 1)::timestamp + interval '14 hours') AT TIME ZONE 'UTC')
            AND ((candidate.ends_at IS NULL AND candidate.starts_at >= ((target.start_date::timestamp - interval '14 hours') AT TIME ZONE 'UTC'))
              OR candidate.ends_at > ((target.start_date::timestamp - interval '14 hours') AT TIME ZONE 'UTC'))
        ORDER BY kind,id
      `;
      if (!row.completed_at && !row.cancelled_at && overlaps.length) {
        const confirmationToken = createHash("sha256")
          .update(
            JSON.stringify([
              "restore-civil-v1",
              actor.userId,
              id.data,
              input.requestKey,
              input.baseVersion,
              overlaps,
            ]),
          )
          .digest("hex");
        if (input.overlapConfirmation !== confirmationToken)
          return { status: "overlap", confirmationToken };
      } else if (input.overlapConfirmation)
        return { status: "version-conflict" };
    }
    const finalActor = await authenticateAccessToken(tx, token, clock),
      commitTime = clock();
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (
      operation === "RESTORE" &&
      row.deleted_at &&
      (commitTime.getTime() < row.deleted_at.getTime() ||
        commitTime.getTime() - row.deleted_at.getTime() >= retentionMs)
    )
      return { status: "unavailable" };
    const version = row.version + 1,
      deletedAt = operation === "DELETE" ? commitTime : null;
    await tx.$executeRaw`UPDATE civil_appointments SET deleted_at = ${deletedAt}, visibility = ${operation === "DELETE" ? "PRIVATE" : row.visibility}, version = ${version} WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_deletion_receipts (owner_id, request_key, appointment_id, operation, payload_digest, result_version)
      VALUES (${actor.userId}::uuid, ${input.requestKey}::uuid, ${id.data}::uuid, ${operation}, ${digest}, ${version})`;
    await tx.$executeRaw`INSERT INTO civil_appointment_category_sets (appointment_id, owner_id, revision) VALUES (${id.data}::uuid, ${actor.userId}::uuid, ${version})`;
    await tx.$executeRaw`INSERT INTO civil_appointment_category_revisions (appointment_id, owner_id, revision, category_id)
      SELECT appointment_id, owner_id, ${version}, category_id FROM civil_appointment_categories WHERE appointment_id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, ${operation}, ${commitTime}, to_jsonb(a) FROM civil_appointments a WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    return { status: "applied", version };
  });
}
