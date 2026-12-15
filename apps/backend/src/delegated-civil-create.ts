import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { delegatedCivilSchema } from "./civil-appointment-service.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";

type Result =
  | {
      status:
        | "invalid"
        | "unauthorized"
        | "not-found"
        | "unavailable"
        | "idempotency-conflict";
    }
  | { status: "created" | "replayed"; appointmentId: string };
export async function createDelegatedCivilAppointment(
  prisma: PrismaClient,
  token: unknown,
  ownerId: string,
  body: unknown,
  clock: () => Date,
): Promise<Result> {
  const owner = z
      .uuid()
      .transform((value) => value.toLowerCase())
      .safeParse(ownerId),
    parsed = delegatedCivilSchema.safeParse(body);
  if (!owner.success || !parsed.success) return { status: "invalid" };
  const input = parsed.data;
  if (
    (input.modality === "CUSTOM") !== !!input.customModalityId ||
    (!!input.meetingLink && input.modality !== "VIRTUAL") ||
    (!!input.phoneNumber && input.modality !== "PHONE") ||
    (input.modality === "IN_PERSON" && !input.address) ||
    (input.type === "ALL_DAY" && input.endDate <= input.startDate)
  )
    return { status: "invalid" };
  return prisma.$transaction(async (tx): Promise<Result> => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" };
    if (actor.userId === owner.data) return { status: "not-found" };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${owner.data}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" };
    const [link] = await tx.$queryRaw<
      Array<{ status: string; revision: number }>
    >`
      SELECT status::text AS status, revision FROM owner_assistant_links WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!link || link.status !== "ACTIVE") return { status: "not-found" };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" };
    const digest = createHash("sha256")
      .update(
        JSON.stringify({
          ownerId: owner.data,
          assistantId: actor.userId,
          linkRevision: link.revision,
          input,
        }),
      )
      .digest("hex");
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const [prior] = await tx.$queryRaw<
      Array<{
        link_revision: number;
        payload_digest: string;
        appointment_id: string;
      }>
    >`
      SELECT link_revision, payload_digest, appointment_id FROM delegated_civil_appointment_requests
      WHERE owner_id = ${owner.data}::uuid AND assistant_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid
    `;
    if (prior) {
      if (prior.link_revision !== link.revision) return { status: "not-found" };
      return prior.payload_digest === digest
        ? { status: "replayed", appointmentId: prior.appointment_id }
        : { status: "idempotency-conflict" };
    }
    let customName: string | null = null;
    if (input.customModalityId) {
      const [custom] = await tx.$queryRaw<
        Array<{ name: string }>
      >`SELECT name FROM custom_modalities WHERE id = ${input.customModalityId}::uuid AND owner_id = ${owner.data}::uuid AND retired_at IS NULL FOR UPDATE`;
      if (!custom) return { status: "not-found" };
      customName = custom.name;
    }
    for (const categoryId of input.categoryIds ?? []) {
      const [category] = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM categories WHERE id = ${categoryId}::uuid AND owner_id = ${owner.data}::uuid AND retired_at IS NULL FOR UPDATE`;
      if (!category) return { status: "not-found" };
    }
    const finalActor = await authenticateAccessToken(tx, token, clock);
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const id = randomUUID(),
      now = clock();
    const endDate = input.type === "ALL_DAY" ? input.endDate : null;
    const busy = input.type === "ALL_DAY" ? input.busy : null;
    await tx.$executeRaw`
      INSERT INTO civil_appointments (id, owner_id, calendar_id, temporal_type, title, reason, place, address, modality, custom_modality_id, custom_modality_name, meeting_link, phone_number, priority, visibility, start_date, end_date, busy, created_at)
      VALUES (${id}::uuid, ${owner.data}::uuid, ${calendar.id}::uuid, ${input.type}, ${input.title}, ${input.reason}, ${input.place}, ${input.address ?? null},
        ${input.modality}, ${input.customModalityId ?? null}::uuid, ${customName}, ${input.meetingLink ?? null}, ${input.phoneNumber ?? null}, ${input.priority}, 'SHARED', ${input.startDate}::date, ${endDate}::date, ${busy}, ${now})
    `;
    await tx.$executeRaw`INSERT INTO delegated_civil_appointment_requests (owner_id, assistant_id, request_key, link_revision, payload_digest, appointment_id)
      VALUES (${owner.data}::uuid, ${actor.userId}::uuid, ${input.requestKey}::uuid, ${link.revision}, ${digest}, ${id}::uuid)`;
    await tx.$executeRaw`INSERT INTO civil_appointment_category_sets (appointment_id, owner_id, revision) VALUES (${id}::uuid, ${owner.data}::uuid, 1)`;
    for (const categoryId of input.categoryIds ?? []) {
      await tx.$executeRaw`INSERT INTO civil_appointment_categories (appointment_id, owner_id, category_id) VALUES (${id}::uuid, ${owner.data}::uuid, ${categoryId}::uuid)`;
      await tx.$executeRaw`INSERT INTO civil_appointment_category_revisions (appointment_id, owner_id, revision, category_id) VALUES (${id}::uuid, ${owner.data}::uuid, 1, ${categoryId}::uuid)`;
    }
    await tx.$executeRaw`INSERT INTO civil_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'CREATE', ${now}, to_jsonb(a) FROM civil_appointments a WHERE id = ${id}::uuid AND owner_id = ${owner.data}::uuid`;
    return { status: "created", appointmentId: id };
  });
}
