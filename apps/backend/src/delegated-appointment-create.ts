import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";
import {
  instantMatchesZone,
  timedAppointmentInputSchema,
  type CreationBinding,
  type CreateTimedResult,
} from "./timed-appointment-service.js";

const delegatedSchema = timedAppointmentInputSchema.omit({
  calendarId: true,
  visibility: true,
});

/** The owner is an untrusted selection. Only a current link may create a new
 * shared appointment; private records never become visible through this path. */
export async function createDelegatedAppointment(
  prisma: PrismaClient,
  token: unknown,
  ownerId: string,
  body: unknown,
  clock: () => Date,
  binding?: CreationBinding,
): Promise<CreateTimedResult> {
  const owner = z
      .uuid()
      .transform((v) => v.toLowerCase())
      .safeParse(ownerId),
    parsed = delegatedSchema.safeParse(body);
  if (!owner.success || !parsed.success) return { status: "invalid" };
  const input = parsed.data;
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
  const { overlapConfirmation, ...operation } = input;
  const start = new Date(input.startsAt),
    end = input.endsAt ? new Date(input.endsAt) : null;
  return prisma.$transaction(async (tx): Promise<CreateTimedResult> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    if (owner.data === actor.userId) return { status: "calendar-not-found" };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${owner.data}::uuid FOR UPDATE`;
    if (!calendar) return { status: "calendar-not-found" };
    const [link] = await tx.$queryRaw<
      Array<{ status: string; revision: number }>
    >`
      SELECT status::text AS status, revision FROM owner_assistant_links
      WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!link || link.status !== "ACTIVE")
      return { status: "calendar-not-found" };
    if (binding && !binding(actor, calendar.id, link.revision, clock()))
      return { status: "unauthorized" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const digest = createHash("sha256")
      .update(
        JSON.stringify({
          ownerId: owner.data,
          assistantId: actor.userId,
          linkRevision: link.revision,
          operation,
        }),
      )
      .digest("hex");
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (binding && !binding(current, calendar.id, link.revision, clock()))
      return { status: "unauthorized" };
    const [prior] = await tx.$queryRaw<
      Array<{
        payload_digest: string;
        appointment_id: string;
        link_revision: number;
      }>
    >`
      SELECT payload_digest, appointment_id, link_revision FROM delegated_appointment_requests
      WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid
    `;
    if (prior) {
      if (prior.link_revision !== link.revision)
        return { status: "calendar-not-found" };
      return prior.payload_digest === digest
        ? { status: "replayed", appointmentId: prior.appointment_id }
        : { status: "idempotency-conflict" };
    }
    let customName: string | null = null;
    if (input.customModalityId) {
      const [custom] = await tx.$queryRaw<
        Array<{ name: string }>
      >`SELECT name FROM custom_modalities WHERE id = ${input.customModalityId}::uuid AND owner_id = ${owner.data}::uuid AND retired_at IS NULL FOR UPDATE`;
      if (!custom) return { status: "category-not-found" };
      customName = custom.name;
    }
    for (const categoryId of input.categoryIds ?? []) {
      const [category] = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM categories WHERE id = ${categoryId}::uuid AND owner_id = ${owner.data}::uuid AND retired_at IS NULL FOR UPDATE`;
      if (!category) return { status: "category-not-found" };
    }
    const overlaps = await tx.$queryRaw<Array<{ id: string; version: number }>>`
      SELECT id, version FROM timed_appointments WHERE owner_id = ${owner.data}::uuid AND deleted_at IS NULL AND cancelled_at IS NULL AND (
        (ends_at IS NULL AND ${end}::timestamptz IS NULL AND starts_at = ${start}) OR
        (ends_at IS NULL AND ${end}::timestamptz IS NOT NULL AND starts_at >= ${start} AND starts_at < ${end}) OR
        (ends_at IS NOT NULL AND ${end}::timestamptz IS NULL AND ${start} >= starts_at AND ${start} < ends_at) OR
        (ends_at IS NOT NULL AND ${end}::timestamptz IS NOT NULL AND starts_at < ${end} AND ends_at > ${start})
      ) ORDER BY id
    `;
    if (binding) {
      const fresh = await authenticateAccessToken(tx, token, clock);
      if (!fresh || !binding(fresh, calendar.id, link.revision, clock()))
        return { status: "unauthorized" };
      if (overlapConfirmation && !overlaps.length) return { status: "invalid" };
    }
    if (overlaps.length) {
      const confirmationToken = createHash("sha256")
        .update(JSON.stringify({ digest, overlaps }))
        .digest("hex");
      if (overlapConfirmation !== confirmationToken)
        return { status: "overlap", confirmationToken };
    }
    const finalActor = await authenticateAccessToken(tx, token, clock);
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (binding && !binding(finalActor, calendar.id, link.revision, clock()))
      return { status: "unauthorized" };
    const id = randomUUID(),
      now = clock();
    await tx.$executeRaw`
      INSERT INTO timed_appointments (id, owner_id, calendar_id, title, reason, place, address, modality, custom_modality_id, custom_modality_name, meeting_link, phone_number, priority, visibility, time_zone, starts_at, ends_at, version, created_at)
      VALUES (${id}::uuid, ${owner.data}::uuid, ${calendar.id}::uuid, ${input.title}, ${input.reason}, ${input.place}, ${input.address ?? null},
        ${input.modality}, ${input.customModalityId ?? null}::uuid, ${customName}, ${input.meetingLink ?? null}, ${input.phoneNumber ?? null}, ${input.priority}, 'SHARED', ${input.timeZone}, ${start}, ${end}, 1, ${now})
    `;
    await tx.$executeRaw`INSERT INTO delegated_appointment_requests (owner_id, assistant_id, request_key, link_revision, payload_digest, appointment_id)
      VALUES (${owner.data}::uuid, ${actor.userId}::uuid, ${input.requestKey}::uuid, ${link.revision}, ${digest}, ${id}::uuid)`;
    await tx.$executeRaw`INSERT INTO timed_appointment_category_sets (appointment_id, owner_id, revision) VALUES (${id}::uuid, ${owner.data}::uuid, 1)`;
    for (const categoryId of input.categoryIds ?? []) {
      await tx.$executeRaw`INSERT INTO timed_appointment_categories (appointment_id, owner_id, category_id) VALUES (${id}::uuid, ${owner.data}::uuid, ${categoryId}::uuid)`;
      await tx.$executeRaw`INSERT INTO timed_appointment_category_revisions (appointment_id, owner_id, revision, category_id) VALUES (${id}::uuid, ${owner.data}::uuid, 1, ${categoryId}::uuid)`;
    }
    await tx.$executeRaw`INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at)
      VALUES (${randomUUID()}::uuid, ${id}::uuid, ${owner.data}::uuid, ${actor.userId}::uuid, 'CREATE', ${now})`;
    await tx.$executeRaw`INSERT INTO timed_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'CREATE', ${now}, to_jsonb(a) FROM timed_appointments a WHERE id = ${id}::uuid AND owner_id = ${owner.data}::uuid`;
    return { status: "created", appointmentId: id };
  });
}
