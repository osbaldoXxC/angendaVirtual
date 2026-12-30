import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";
const uuid = z.uuid().transform((v) => v.toLowerCase());
const schema = z.strictObject({
  requestKey: uuid,
  baseVersion: z.number().int().positive().max(2147483647),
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
/** Owner closes one civil appointment; this model has no civil assignees yet. */
export async function completeCivil(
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
      .update(
        JSON.stringify({
          appointmentId: id.data,
          operation: "COMPLETE",
          input,
        }),
      )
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
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`SELECT version, deleted_at, cancelled_at, completed_at FROM civil_appointments WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!row) return { status: "not-found" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const [prior] = await tx.$queryRaw<
      Array<{
        appointment_id: string;
        payload_digest: string;
        appointment_version: number;
      }>
    >`SELECT appointment_id, payload_digest, appointment_version FROM civil_appointment_completions WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (prior)
      return prior.appointment_id === id.data && prior.payload_digest === digest
        ? { status: "replayed", version: prior.appointment_version }
        : { status: "idempotency-conflict" };
    const [other] = await tx.$queryRaw<
      Array<{ present: boolean }>
    >`SELECT EXISTS(SELECT 1 FROM civil_appointment_mutation_receipts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid) OR EXISTS(SELECT 1 FROM civil_appointment_deletion_receipts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid) AS present`;
    if (!other || other.present) return { status: "idempotency-conflict" };
    if (row.version !== input.baseVersion)
      return { status: "version-conflict" };
    if (row.deleted_at || row.cancelled_at || row.completed_at)
      return { status: "state-conflict" };
    const finalActor = await authenticateAccessToken(tx, token, clock),
      now = clock();
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    await tx.$executeRaw`UPDATE civil_appointments SET completed_at = ${now} WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_completions (appointment_id, owner_id, actor_id, request_key, payload_digest, appointment_version, completed_at) VALUES (${id.data}::uuid, ${actor.userId}::uuid, ${actor.userId}::uuid, ${input.requestKey}::uuid, ${digest}, ${row.version}, ${now})`;
    return { status: "applied", version: row.version };
  });
}
