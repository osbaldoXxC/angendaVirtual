import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

const text = z.string().trim().min(1).max(4096);
const schema = z.strictObject({ requestKey: z.uuid().transform(value => value.toLowerCase()), baseVersion: z.number().int().positive().max(2147483646),
  title: text, reason: text, place: text, address: text.optional(), modality: z.enum(["IN_PERSON", "VIRTUAL", "PHONE"]),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]), confirmed: z.literal(true) });
type Result = { status: "invalid" | "unauthorized" | "not-found" | "unavailable" | "version-conflict" | "idempotency-conflict" }
  | { status: "applied" | "replayed"; version: number };

/** Owner-only content edit. Date, visibility and categories are not modified. */
export async function editOwnedCivilAppointment(prisma: PrismaClient, token: unknown, appointmentId: string, body: unknown, clock: () => Date): Promise<Result> {
  const target = z.uuid().transform(value => value.toLowerCase()).safeParse(appointmentId), parsed = schema.safeParse(body);
  if (!target.success || !parsed.success) return { status: "invalid" };
  const input = parsed.data;
  if (input.modality === "IN_PERSON" && !input.address) return { status: "invalid" };
  const digest = createHash("sha256").update(JSON.stringify({ appointmentId: target.data, input })).digest("hex");
  return prisma.$transaction(async (tx): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" };
    const [appointment] = await tx.$queryRaw<Array<{ version: number; start_date: string }>>`
      SELECT version, to_char(start_date, 'YYYY-MM-DD') AS start_date FROM civil_appointments
      WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!appointment) return { status: "not-found" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId) return { status: "unauthorized" };
    const [prior] = await tx.$queryRaw<Array<{ appointment_id: string; payload_digest: string; result_version: number }>>`
      SELECT appointment_id, payload_digest, result_version FROM civil_appointment_mutation_receipts
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid
    `;
    if (prior) return prior.appointment_id === target.data && prior.payload_digest === digest
      ? { status: "replayed", version: prior.result_version } : { status: "idempotency-conflict" };
    if (appointment.version !== input.baseVersion) return { status: "version-conflict" };
    // No effective civil zone is stored yet. Only accept a date that remains in
    // the future even in UTC+14; never decide the unresolved current-day boundary.
    const now = clock(), maximumLocalDate = new Date(now.getTime() + 14 * 60 * 60_000).toISOString().slice(0, 10);
    if (appointment.start_date <= maximumLocalDate) return { status: "unavailable" };
    const version = appointment.version + 1;
    await tx.$executeRaw`UPDATE civil_appointments SET title = ${input.title}, reason = ${input.reason}, place = ${input.place},
      address = ${input.address ?? null}, modality = ${input.modality}, priority = ${input.priority}, version = ${version}
      WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_mutation_receipts (owner_id, request_key, appointment_id, payload_digest, result_version)
      VALUES (${actor.userId}::uuid, ${input.requestKey}::uuid, ${target.data}::uuid, ${digest}, ${version})`;
    await tx.$executeRaw`INSERT INTO civil_appointment_category_sets (appointment_id, owner_id, revision) VALUES (${target.data}::uuid, ${actor.userId}::uuid, ${version})`;
    await tx.$executeRaw`INSERT INTO civil_appointment_category_revisions (appointment_id, owner_id, revision, category_id)
      SELECT appointment_id, owner_id, ${version}, category_id FROM civil_appointment_categories WHERE appointment_id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'EDIT', ${now}, to_jsonb(a) FROM civil_appointments a WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    return { status: "applied", version };
  });
}
