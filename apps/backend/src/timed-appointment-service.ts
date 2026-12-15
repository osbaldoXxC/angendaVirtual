import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

const nonempty = z.string().trim().min(1).max(4096);
const instant = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/,
  );
const categoryIds = z
  .array(z.uuid().transform((value) => value.toLowerCase()))
  .max(10)
  .refine((ids) => new Set(ids).size === ids.length)
  .transform((ids) => [...ids].sort());
export const timedAppointmentInputSchema = z.strictObject({
  calendarId: z.uuid(),
  requestKey: z.uuid(),
  title: nonempty,
  reason: nonempty,
  place: nonempty,
  address: nonempty.optional(),
  modality: z
    .enum(["IN_PERSON", "VIRTUAL", "PHONE", "CUSTOM"])
    .default("IN_PERSON"),
  customModalityId: z
    .uuid()
    .transform((value) => value.toLowerCase())
    .optional(),
  meetingLink: nonempty.nullable().optional(),
  phoneNumber: nonempty.nullable().optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  visibility: z.enum(["PRIVATE", "SHARED"]),
  timeZone: nonempty,
  startsAt: instant,
  endsAt: instant.optional(),
  overlapConfirmation: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  categoryIds: categoryIds.optional(),
});

type Input = z.infer<typeof timedAppointmentInputSchema>;

/** The explicit offset must be a valid representation in the selected IANA zone. */
export function instantMatchesZone(value: string, zone: string): boolean {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return false;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const part = (name: string) =>
      parts.find((item) => item.type === name)?.value;
    return (
      `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}` ===
      value.slice(0, 19)
    );
  } catch {
    return false;
  }
}

/** Legacy parameter type retained for callers; it cannot authorize writes. */
export type VerifyRecoverableRpo = (
  tx: Prisma.TransactionClient,
) => Promise<boolean>;
/** Optional server-side constraint. It can only reject an otherwise valid operation. */
export type CreationBinding = (
  actor: { userId: string; sessionId: string },
  calendarId: string,
  linkRevision: number | null,
  now: Date,
) => boolean;
export type CreateTimedResult =
  | {
      status:
        | "invalid"
        | "unauthorized"
        | "unavailable"
        | "calendar-not-found"
        | "category-not-found"
        | "idempotency-conflict";
    }
  | { status: "overlap"; confirmationToken: string }
  | { status: "created" | "replayed"; appointmentId: string };

/**
 * Owner-only creation. The durable RPO authority currently denies all writes;
 * the legacy callback is ignored and cannot override that authority.
 */
export async function createOwnedTimedAppointment(
  database: PrismaClient,
  accessToken: unknown,
  body: unknown,
  clock: () => Date,
  _verifyRecoverableRpo?: VerifyRecoverableRpo,
  binding?: CreationBinding,
): Promise<CreateTimedResult> {
  const parsed = timedAppointmentInputSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const input: Input = parsed.data;
  if (
    (input.modality === "CUSTOM") !== !!input.customModalityId ||
    (!!input.meetingLink && input.modality !== "VIRTUAL") ||
    (!!input.phoneNumber && input.modality !== "PHONE") ||
    (input.modality === "IN_PERSON" && !input.address) ||
    !instantMatchesZone(input.startsAt, input.timeZone) ||
    (input.endsAt !== undefined &&
      (!instantMatchesZone(input.endsAt, input.timeZone) ||
        Date.parse(input.endsAt) <= Date.parse(input.startsAt)))
  )
    return { status: "invalid" };
  const {
    overlapConfirmation,
    categoryIds: selectedCategories,
    ...baseOperation
  } = input;
  // Preserve the existing digest for a request without categories; an explicit
  // empty set has identical semantics. Category order is not meaningful.
  const operation = selectedCategories?.length
    ? { ...baseOperation, categoryIds: selectedCategories }
    : baseOperation;
  const digest = createHash("sha256")
    .update(JSON.stringify(operation))
    .digest("hex");
  const start = new Date(input.startsAt);
  const end = input.endsAt ? new Date(input.endsAt) : null;

  return database.$transaction(async (tx): Promise<CreateTimedResult> => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const calendars = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE id = ${input.calendarId}::uuid
        AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (calendars.length !== 1) return { status: "calendar-not-found" };
    if (binding && !binding(actor, calendars[0].id, null, clock()))
      return { status: "unauthorized" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };

    if (binding && !binding(current, calendars[0].id, null, clock()))
      return { status: "unauthorized" };
    const prior = await tx.$queryRaw<
      Array<{ payload_digest: string; appointment_id: string }>
    >`
      SELECT payload_digest, appointment_id FROM timed_appointment_requests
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
    for (const categoryId of selectedCategories ?? []) {
      const [category] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM categories WHERE id = ${categoryId}::uuid AND owner_id = ${actor.userId}::uuid AND retired_at IS NULL FOR UPDATE
      `;
      if (!category) return { status: "category-not-found" };
    }
    const finalActor = await authenticateAccessToken(tx, accessToken, clock);
    if (
      !finalActor ||
      finalActor.sessionId !== actor.sessionId ||
      finalActor.userId !== actor.userId
    )
      return { status: "unauthorized" };

    const overlaps = await tx.$queryRaw<Array<{ id: string; version: number }>>`
        SELECT id, version FROM timed_appointments WHERE owner_id = ${actor.userId}::uuid
          AND deleted_at IS NULL AND cancelled_at IS NULL AND (
            (ends_at IS NULL AND ${end}::timestamptz IS NULL AND starts_at = ${start}) OR
            (ends_at IS NULL AND ${end}::timestamptz IS NOT NULL AND starts_at >= ${start} AND starts_at < ${end}) OR
            (ends_at IS NOT NULL AND ${end}::timestamptz IS NULL AND ${start} >= starts_at AND ${start} < ends_at) OR
            (ends_at IS NOT NULL AND ${end}::timestamptz IS NOT NULL AND starts_at < ${end} AND ends_at > ${start})
          )
        ORDER BY id
    `;
    if (binding) {
      const fresh = await authenticateAccessToken(tx, accessToken, clock);
      if (!fresh || !binding(fresh, calendars[0].id, null, clock()))
        return { status: "unauthorized" };
      if (overlapConfirmation && !overlaps.length) return { status: "invalid" };
    }
    if (overlaps.length > 0) {
      const confirmationToken = createHash("sha256")
        .update(JSON.stringify({ digest, overlaps }))
        .digest("hex");
      if (overlapConfirmation !== confirmationToken)
        return { status: "overlap", confirmationToken };
    }
    const appointmentId = randomUUID();
    await tx.$executeRaw`
      INSERT INTO timed_appointments (id, owner_id, calendar_id, title, reason, place, address,
        modality, custom_modality_id, custom_modality_name, meeting_link, phone_number, priority, visibility, time_zone, starts_at, ends_at, version, created_at)
      VALUES (${appointmentId}::uuid, ${actor.userId}::uuid, ${input.calendarId}::uuid,
        ${input.title}, ${input.reason}, ${input.place}, ${input.address ?? null}, ${input.modality}, ${input.customModalityId ?? null}::uuid, ${customName}, ${input.meetingLink ?? null}, ${input.phoneNumber ?? null},
        ${input.priority}, ${input.visibility}, ${input.timeZone}, ${start}, ${end}, 1, ${clock()})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_requests (owner_id, request_key, payload_digest, appointment_id)
      VALUES (${actor.userId}::uuid, ${input.requestKey}::uuid, ${digest}, ${appointmentId}::uuid)
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_category_sets (appointment_id, owner_id, revision)
      VALUES (${appointmentId}::uuid, ${actor.userId}::uuid, 1)
    `;
    for (const categoryId of selectedCategories ?? []) {
      await tx.$executeRaw`
        INSERT INTO timed_appointment_categories (appointment_id, owner_id, category_id)
        VALUES (${appointmentId}::uuid, ${actor.userId}::uuid, ${categoryId}::uuid)
      `;
      await tx.$executeRaw`
        INSERT INTO timed_appointment_category_revisions (appointment_id, owner_id, revision, category_id)
        VALUES (${appointmentId}::uuid, ${actor.userId}::uuid, 1, ${categoryId}::uuid)
      `;
    }
    await tx.$executeRaw`
      INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${appointmentId}::uuid, ${actor.userId}::uuid,
        ${actor.userId}::uuid, 'CREATE', ${clock()})
    `;
    await tx.$executeRaw`
      INSERT INTO timed_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'CREATE', ${clock()}, to_jsonb(a)
      FROM timed_appointments a WHERE id = ${appointmentId}::uuid AND owner_id = ${actor.userId}::uuid
    `;
    return { status: "created", appointmentId };
  });
}
