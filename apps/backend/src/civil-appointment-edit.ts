import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

const text = z.string().trim().min(1).max(4096);
const categoryIds = z
  .array(z.uuid().transform((value) => value.toLowerCase()))
  .max(10)
  .refine((ids) => new Set(ids).size === ids.length)
  .transform((ids) => [...ids].sort());
const schema = z.strictObject({
  requestKey: z.uuid().transform((value) => value.toLowerCase()),
  baseVersion: z.number().int().positive().max(2147483646),
  title: text,
  reason: text,
  place: text,
  address: text.optional(),
  modality: z.enum(["IN_PERSON", "VIRTUAL", "PHONE", "CUSTOM"]),
  customModalityId: z
    .uuid()
    .transform((value) => value.toLowerCase())
    .optional(),
  meetingLink: text.nullable().optional(),
  phoneNumber: text.nullable().optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
  categoryIds: categoryIds.optional(),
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
        | "idempotency-conflict";
    }
  | { status: "applied" | "replayed"; version: number };

/** Owner-only edit. Date and visibility are not modified. */
export async function editOwnedCivilAppointment(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const target = z
      .uuid()
      .transform((value) => value.toLowerCase())
      .safeParse(appointmentId),
    parsed = schema.safeParse(body);
  if (!target.success || !parsed.success) return { status: "invalid" };
  const input = parsed.data;
  if (
    (input.modality === "CUSTOM") !== !!input.customModalityId ||
    (input.modality === "IN_PERSON" && !input.address)
  )
    return { status: "invalid" };
  const digest = createHash("sha256")
    .update(JSON.stringify({ appointmentId: target.data, input }))
    .digest("hex");
  return prisma.$transaction(async (tx): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" };
    const [appointment] = await tx.$queryRaw<
      Array<{
        version: number;
        start_date: string;
        custom_modality_id: string | null;
        custom_modality_name: string | null;
        meeting_link: string | null;
        phone_number: string | null;
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`
      SELECT version, to_char(start_date, 'YYYY-MM-DD') AS start_date, custom_modality_id, custom_modality_name, meeting_link, phone_number, deleted_at, cancelled_at, completed_at FROM civil_appointments
      WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!appointment) return { status: "not-found" };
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
    >`
      SELECT appointment_id, payload_digest, result_version FROM civil_appointment_mutation_receipts
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid
    `;
    if (prior)
      return prior.appointment_id === target.data &&
        prior.payload_digest === digest
        ? { status: "replayed", version: prior.result_version }
        : { status: "idempotency-conflict" };
    // A confirmed receipt acknowledges the original edit even if a later
    // operation closed the appointment; a new edit still needs an active row.
    if (
      appointment.deleted_at ||
      appointment.cancelled_at ||
      appointment.completed_at
    )
      return { status: "not-found" };
    const [otherReceipt] = await tx.$queryRaw<
      Array<{ found: number }>
    >`SELECT 1 AS found FROM civil_appointment_deletion_receipts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (otherReceipt) return { status: "idempotency-conflict" };
    const [completionReceipt] = await tx.$queryRaw<
      Array<{ found: number }>
    >`SELECT 1 AS found FROM civil_appointment_completions WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (completionReceipt) return { status: "idempotency-conflict" };
    if (appointment.version !== input.baseVersion)
      return { status: "version-conflict" };
    // No effective civil zone is stored yet. Only accept a date that remains in
    // the future even in UTC+14; never decide the unresolved current-day boundary.
    const now = clock(),
      maximumLocalDate = new Date(now.getTime() + 14 * 60 * 60_000)
        .toISOString()
        .slice(0, 10);
    if (appointment.start_date <= maximumLocalDate)
      return { status: "unavailable" };
    const meetingLink =
        input.meetingLink === undefined
          ? appointment.meeting_link
          : input.meetingLink,
      phoneNumber =
        input.phoneNumber === undefined
          ? appointment.phone_number
          : input.phoneNumber;
    if (
      (meetingLink && input.modality !== "VIRTUAL") ||
      (phoneNumber && input.modality !== "PHONE")
    )
      return { status: "invalid" };
    let customName: string | null = null;
    if (input.customModalityId) {
      if (input.customModalityId === appointment.custom_modality_id)
        customName = appointment.custom_modality_name;
      else {
        const [custom] = await tx.$queryRaw<
          Array<{ name: string }>
        >`SELECT name FROM custom_modalities WHERE id = ${input.customModalityId}::uuid AND owner_id = ${actor.userId}::uuid AND retired_at IS NULL FOR UPDATE`;
        if (!custom) return { status: "not-found" };
        customName = custom.name;
      }
      if (!customName) return { status: "unavailable" };
    }
    const existing = await tx.$queryRaw<
      Array<{ category_id: string; retired_at: Date | null }>
    >`
      SELECT ac.category_id, c.retired_at FROM civil_appointment_categories ac
      JOIN categories c ON c.id = ac.category_id AND c.owner_id = ac.owner_id
      WHERE ac.appointment_id = ${target.data}::uuid AND ac.owner_id = ${actor.userId}::uuid ORDER BY ac.category_id FOR UPDATE OF ac, c
    `;
    const previousIds = existing.map((row) => row.category_id);
    const nextIds = input.categoryIds ?? previousIds;
    const categoriesChanged = previousIds.join(",") !== nextIds.join(",");
    // Retired references remain historical; the contract for changing a set
    // containing them is not settled, so preserve it unchanged.
    if (categoriesChanged && existing.some((row) => row.retired_at !== null))
      return { status: "unavailable" };
    if (categoriesChanged)
      for (const categoryId of nextIds) {
        const [category] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM categories WHERE id = ${categoryId}::uuid AND owner_id = ${actor.userId}::uuid AND retired_at IS NULL FOR UPDATE
      `;
        if (!category) return { status: "not-found" };
      }
    const finalActor = await authenticateAccessToken(tx, token, clock);
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const finalNow = clock(),
      finalMaximumLocalDate = new Date(finalNow.getTime() + 14 * 60 * 60_000)
        .toISOString()
        .slice(0, 10);
    if (appointment.start_date <= finalMaximumLocalDate)
      return { status: "unavailable" };
    const version = appointment.version + 1;
    await tx.$executeRaw`UPDATE civil_appointments SET title = ${input.title}, reason = ${input.reason}, place = ${input.place},
      address = ${input.address ?? null}, modality = ${input.modality}, custom_modality_id = ${input.customModalityId ?? null}::uuid, custom_modality_name = ${customName}, meeting_link = ${meetingLink}, phone_number = ${phoneNumber}, priority = ${input.priority}, version = ${version}
      WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_mutation_receipts (owner_id, request_key, appointment_id, payload_digest, result_version)
      VALUES (${actor.userId}::uuid, ${input.requestKey}::uuid, ${target.data}::uuid, ${digest}, ${version})`;
    if (categoriesChanged) {
      await tx.$executeRaw`DELETE FROM civil_appointment_categories WHERE appointment_id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
      for (const categoryId of nextIds)
        await tx.$executeRaw`INSERT INTO civil_appointment_categories (appointment_id, owner_id, category_id)
        VALUES (${target.data}::uuid, ${actor.userId}::uuid, ${categoryId}::uuid)`;
    }
    await tx.$executeRaw`INSERT INTO civil_appointment_category_sets (appointment_id, owner_id, revision) VALUES (${target.data}::uuid, ${actor.userId}::uuid, ${version})`;
    await tx.$executeRaw`INSERT INTO civil_appointment_category_revisions (appointment_id, owner_id, revision, category_id)
      SELECT appointment_id, owner_id, ${version}, category_id FROM civil_appointment_categories WHERE appointment_id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO civil_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'EDIT', ${finalNow}, to_jsonb(a) FROM civil_appointments a WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    return { status: "applied", version };
  });
}
