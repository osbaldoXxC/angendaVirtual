import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";
import { civilDate } from "./civil-temporal.js";

const text = z.string().trim().min(1).max(4096);
const categoryIds = z
  .array(z.uuid().transform((value) => value.toLowerCase()))
  .max(10)
  .refine((ids) => new Set(ids).size === ids.length)
  .transform((ids) => [...ids].sort());
const common = {
  calendarId: z.uuid(),
  requestKey: z.uuid(),
  title: text,
  reason: text,
  place: text,
  address: text.optional(),
  modality: z
    .enum(["IN_PERSON", "VIRTUAL", "PHONE", "CUSTOM"])
    .default("IN_PERSON"),
  customModalityId: z
    .uuid()
    .transform((value) => value.toLowerCase())
    .optional(),
  meetingLink: text.nullable().optional(),
  phoneNumber: text.nullable().optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  visibility: z.enum(["PRIVATE", "SHARED"]),
  startDate: civilDate,
  categoryIds: categoryIds.optional(),
};
export const civilAppointmentInputSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...common, type: z.literal("DATE_ONLY") }),
  z.strictObject({
    ...common,
    type: z.literal("ALL_DAY"),
    endDate: civilDate,
    busy: z.boolean().default(true),
  }),
]);
export const delegatedCivilSchema = z.discriminatedUnion("type", [
  z
    .strictObject({ ...common, type: z.literal("DATE_ONLY") })
    .omit({ calendarId: true, visibility: true }),
  z
    .strictObject({
      ...common,
      type: z.literal("ALL_DAY"),
      endDate: civilDate,
      busy: z.boolean().default(true),
    })
    .omit({ calendarId: true, visibility: true }),
]);

type Result =
  | {
      status:
        | "invalid"
        | "unauthorized"
        | "calendar-not-found"
        | "category-not-found"
        | "unavailable"
        | "idempotency-conflict";
    }
  | { status: "created" | "replayed"; appointmentId: string };

/** Internal proposal constraint, never accepted as request data or as authorization. */
type CivilBinding = (
  actor: { userId: string; sessionId: string },
  calendarId: string,
  now: Date,
) => boolean;

export async function createOwnedCivilAppointment(
  database: PrismaClient,
  token: unknown,
  body: unknown,
  clock: () => Date,
  binding?: CivilBinding,
): Promise<Result> {
  const parsed = civilAppointmentInputSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const input = parsed.data;
  if (
    (input.modality === "CUSTOM") !== !!input.customModalityId ||
    (!!input.meetingLink && input.modality !== "VIRTUAL") ||
    (!!input.phoneNumber && input.modality !== "PHONE") ||
    (input.modality === "IN_PERSON" && !input.address) ||
    (input.type === "ALL_DAY" && input.endDate <= input.startDate)
  )
    return { status: "invalid" };
  const digest = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  return database.$transaction(async (tx): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    const calendars = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE id = ${input.calendarId}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (calendars.length !== 1) return { status: "calendar-not-found" };
    if (binding && !binding(actor, calendars[0].id, clock()))
      return { status: "unauthorized" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (binding && !binding(current, calendars[0].id, clock()))
      return { status: "unauthorized" };
    const prior = await tx.$queryRaw<
      Array<{ payload_digest: string; appointment_id: string }>
    >`
      SELECT payload_digest, appointment_id FROM civil_appointment_requests
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid
    `;
    if (prior.length)
      return prior[0].payload_digest === digest
        ? { status: "replayed", appointmentId: prior[0].appointment_id }
        : { status: "idempotency-conflict" };
    let customName: string | null = null;
    if (input.customModalityId) {
      const [custom] = await tx.$queryRaw<
        Array<{ name: string }>
      >`SELECT name FROM custom_modalities WHERE id = ${input.customModalityId}::uuid AND owner_id = ${actor.userId}::uuid AND retired_at IS NULL FOR UPDATE`;
      if (!custom) return { status: "category-not-found" };
      customName = custom.name;
    }
    for (const categoryId of input.categoryIds ?? []) {
      const [category] = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM categories WHERE id = ${categoryId}::uuid AND owner_id = ${actor.userId}::uuid AND retired_at IS NULL FOR UPDATE`;
      if (!category) return { status: "category-not-found" };
    }
    const finalActor = await authenticateAccessToken(tx, token, clock);
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const id = randomUUID();
    const now = clock();
    if (binding && !binding(finalActor, calendars[0].id, now))
      return { status: "unauthorized" };
    const endDate = input.type === "ALL_DAY" ? input.endDate : null;
    const busy = input.type === "ALL_DAY" ? input.busy : null;
    await tx.$executeRaw`
      INSERT INTO civil_appointments (id, owner_id, calendar_id, temporal_type, title, reason, place, address,
        modality, custom_modality_id, custom_modality_name, meeting_link, phone_number, priority, visibility, start_date, end_date, busy, created_at)
      VALUES (${id}::uuid, ${actor.userId}::uuid, ${input.calendarId}::uuid, ${input.type}, ${input.title},
        ${input.reason}, ${input.place}, ${input.address ?? null}, ${input.modality}, ${input.customModalityId ?? null}::uuid, ${customName}, ${input.meetingLink ?? null}, ${input.phoneNumber ?? null}, ${input.priority},
        ${input.visibility}, ${input.startDate}::date, ${endDate}::date, ${busy}, ${now})
    `;
    await tx.$executeRaw`
      INSERT INTO civil_appointment_requests (owner_id, request_key, payload_digest, appointment_id)
      VALUES (${actor.userId}::uuid, ${input.requestKey}::uuid, ${digest}, ${id}::uuid)
    `;
    await tx.$executeRaw`INSERT INTO civil_appointment_category_sets (appointment_id, owner_id, revision) VALUES (${id}::uuid, ${actor.userId}::uuid, 1)`;
    for (const categoryId of input.categoryIds ?? []) {
      await tx.$executeRaw`INSERT INTO civil_appointment_categories (appointment_id, owner_id, category_id) VALUES (${id}::uuid, ${actor.userId}::uuid, ${categoryId}::uuid)`;
      await tx.$executeRaw`INSERT INTO civil_appointment_category_revisions (appointment_id, owner_id, revision, category_id) VALUES (${id}::uuid, ${actor.userId}::uuid, 1, ${categoryId}::uuid)`;
    }
    await tx.$executeRaw`
      INSERT INTO civil_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'CREATE', ${now}, to_jsonb(a)
      FROM civil_appointments a WHERE id = ${id}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    return { status: "created", appointmentId: id };
  });
}
