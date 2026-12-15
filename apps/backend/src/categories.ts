import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";
import { civilSeriesReferenceMightBeActive } from "./civil-series-reference.js";

const uuid = z.uuid().transform((value) => value.toLowerCase());
const createSchema = z.strictObject({
  requestKey: uuid,
  name: z.string().trim().min(1).max(4096),
  color: z.string().trim().min(1).max(4096),
});
const changeSchema = z.strictObject({
  requestKey: uuid,
  baseVersion: z.number().int().positive().max(2147483646),
  categoryIds: z
    .array(uuid)
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length),
});
const categoryMutationCommon = {
  requestKey: uuid,
  baseVersion: z.number().int().positive().max(2147483646),
  confirmed: z.literal(true),
};
const categoryEditSchema = z.strictObject({
  ...categoryMutationCommon,
  name: z.string().trim().min(1).max(4096),
  color: z.string().trim().min(1).max(4096),
});
const categoryRetireSchema = z.strictObject(categoryMutationCommon);

/** Editing linked categories remains restricted; retirement preserves all historical references. */
export async function mutateCategory(
  prisma: PrismaClient,
  token: unknown,
  categoryId: string,
  operation: "EDIT" | "RETIRE",
  body: unknown,
  clock: () => Date,
) {
  const target = uuid.safeParse(categoryId),
    parsed = (
      operation === "EDIT" ? categoryEditSchema : categoryRetireSchema
    ).safeParse(body);
  if (!target.success || !parsed.success) return { status: "invalid" as const };
  const input = parsed.data;
  const edit = operation === "EDIT" ? categoryEditSchema.safeParse(body) : null;
  if (edit && !edit.success) return { status: "invalid" as const };
  const digest = createHash("sha256")
    .update(JSON.stringify({ operation, categoryId: target.data, input }))
    .digest("hex");
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" as const };
    const [category] = await tx.$queryRaw<
      Array<{
        name: string;
        color: string;
        version: number;
        retired_at: Date | null;
      }>
    >`
      SELECT name, color, version, retired_at FROM categories WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!category) return { status: "not-found" as const };
    if (!(await holdRpoWriteAuthority(tx)))
      return { status: "unavailable" as const };
    const [prior] = await tx.$queryRaw<
      Array<{
        category_id: string;
        payload_digest: string;
        result_version: number;
      }>
    >`
      SELECT category_id, payload_digest, result_version FROM category_receipts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid
    `;
    if (prior) {
      const current = await authenticateAccessToken(tx, token, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      return prior.payload_digest === digest &&
        prior.category_id === target.data
        ? { status: "replayed" as const, version: prior.result_version }
        : { status: "idempotency-conflict" as const };
    }
    // Conservative bound: earlier than every possible civil current date.
    // It is a comparison bound, not an inferred appointment time zone.
    const checkedAt = clock(),
      earliestCivilDate = new Date(checkedAt.getTime() - 14 * 60 * 60_000)
        .toISOString()
        .slice(0, 10);
    const [linked] =
      operation === "EDIT"
        ? await tx.$queryRaw<Array<{ present: boolean }>>`
          SELECT EXISTS (SELECT 1 FROM timed_appointment_categories WHERE owner_id = ${actor.userId}::uuid AND category_id = ${target.data}::uuid)
            OR EXISTS (SELECT 1 FROM timed_appointment_category_revisions WHERE owner_id = ${actor.userId}::uuid AND category_id = ${target.data}::uuid)
            OR EXISTS (SELECT 1 FROM civil_appointment_categories WHERE owner_id = ${actor.userId}::uuid AND category_id = ${target.data}::uuid)
            OR EXISTS (SELECT 1 FROM civil_appointment_category_revisions WHERE owner_id = ${actor.userId}::uuid AND category_id = ${target.data}::uuid)
            OR EXISTS (SELECT 1 FROM civil_recurrence_revision_categories WHERE owner_id = ${actor.userId}::uuid AND category_id = ${target.data}::uuid) AS present
        `
        : await tx.$queryRaw<Array<{ present: boolean }>>`
          SELECT EXISTS (
            SELECT 1 FROM timed_appointment_categories ac JOIN timed_appointments a ON a.id = ac.appointment_id AND a.owner_id = ac.owner_id
            WHERE ac.owner_id = ${actor.userId}::uuid AND ac.category_id = ${target.data}::uuid
              AND a.deleted_at IS NULL AND a.cancelled_at IS NULL AND a.completed_at IS NULL
              AND (a.ends_at IS NULL OR a.ends_at > ${checkedAt})
          ) OR EXISTS (
            SELECT 1 FROM civil_appointment_categories ac JOIN civil_appointments a ON a.id = ac.appointment_id AND a.owner_id = ac.owner_id
            WHERE ac.owner_id = ${actor.userId}::uuid AND ac.category_id = ${target.data}::uuid AND a.deleted_at IS NULL AND a.cancelled_at IS NULL AND a.completed_at IS NULL
              AND ((a.temporal_type = 'DATE_ONLY' AND a.start_date >= ${earliestCivilDate}::date)
                OR (a.temporal_type = 'ALL_DAY' AND a.end_date > ${earliestCivilDate}::date))
          ) AS present
        `;
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    if (category.version !== input.baseVersion)
      return { status: "version-conflict" as const };
    if (category.retired_at) return { status: "state-conflict" as const };
    if (!linked || linked.present) return { status: "unavailable" as const };
    if (operation === "RETIRE") {
      // The owner calendar lock also serializes any future series activation.
      // Bound the scan: excessive or unverifiable history must fail closed.
      const series = await tx.$queryRaw<
        Array<{ template: unknown; rule: unknown }>
      >`
        SELECT r.template, r.rule FROM civil_recurrence_revision_categories c
        JOIN civil_recurrence_revisions r ON r.series_id = c.series_id AND r.owner_id = c.owner_id AND r.revision = c.revision
        WHERE c.owner_id = ${actor.userId}::uuid AND c.category_id = ${target.data}::uuid
        ORDER BY c.series_id, c.revision LIMIT 501 FOR SHARE OF c, r
      `;
      if (
        series.length > 500 ||
        series.some((row) =>
          civilSeriesReferenceMightBeActive(row.template, row.rule, checkedAt),
        )
      )
        return { status: "unavailable" as const };
    }
    if (edit?.success) {
      if (
        category.name === edit.data.name &&
        category.color === edit.data.color
      )
        return { status: "state-conflict" as const };
      const [duplicate] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM categories WHERE owner_id = ${actor.userId}::uuid AND id <> ${target.data}::uuid AND retired_at IS NULL AND lower(name) = lower(${edit.data.name})
      `;
      if (duplicate) return { status: "name-conflict" as const };
    }
    const now = clock(),
      version = input.baseVersion + 1;
    if (operation === "RETIRE" && now.getTime() < checkedAt.getTime())
      return { status: "unavailable" as const };
    if (edit?.success)
      await tx.$executeRaw`UPDATE categories SET name = ${edit.data.name}, color = ${edit.data.color}, version = ${version} WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    else
      await tx.$executeRaw`UPDATE categories SET retired_at = ${now}, version = ${version} WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO category_receipts (owner_id, request_key, category_id, payload_digest, result_version) VALUES (${actor.userId}::uuid, ${input.requestKey}::uuid, ${target.data}::uuid, ${digest}, ${version})`;
    await tx.$executeRaw`INSERT INTO category_revisions (category_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, ${operation}, ${now}, to_jsonb(c) FROM categories c WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    return { status: "applied" as const, version };
  });
}

export async function createCategory(
  prisma: PrismaClient,
  token: unknown,
  body: unknown,
  clock: () => Date,
) {
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" as const };
  const data = parsed.data,
    digest = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" as const };
    if (!(await holdRpoWriteAuthority(tx)))
      return { status: "unavailable" as const };
    const [prior] = await tx.$queryRaw<
      Array<{
        category_id: string;
        payload_digest: string;
        result_version: number;
      }>
    >`
      SELECT category_id, payload_digest, result_version FROM category_receipts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${data.requestKey}::uuid
    `;
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    if (prior)
      return prior.payload_digest === digest
        ? {
            status: "replayed" as const,
            id: prior.category_id,
            version: prior.result_version,
          }
        : { status: "idempotency-conflict" as const };
    const [duplicate] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM categories WHERE owner_id = ${actor.userId}::uuid AND retired_at IS NULL AND lower(name) = lower(${data.name})
    `;
    if (duplicate) return { status: "name-conflict" as const };
    const id = randomUUID(),
      now = clock();
    await tx.$executeRaw`INSERT INTO categories (id, owner_id, name, color, created_at) VALUES (${id}::uuid, ${actor.userId}::uuid, ${data.name}, ${data.color}, ${now})`;
    await tx.$executeRaw`INSERT INTO category_receipts (owner_id, request_key, category_id, payload_digest, result_version) VALUES (${actor.userId}::uuid, ${data.requestKey}::uuid, ${id}::uuid, ${digest}, 1)`;
    await tx.$executeRaw`INSERT INTO category_revisions (category_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'CREATE', ${now}, to_jsonb(c) FROM categories c WHERE id = ${id}::uuid`;
    return { status: "created" as const, id, version: 1 };
  });
}

export async function setTimedAppointmentCategories(
  prisma: PrismaClient,
  token: unknown,
  appointmentId: string,
  body: unknown,
  clock: () => Date,
) {
  const target = uuid.safeParse(appointmentId),
    parsed = changeSchema.safeParse(body);
  if (!target.success || !parsed.success) return { status: "invalid" as const };
  const data = {
    ...parsed.data,
    categoryIds: [...parsed.data.categoryIds].sort(),
  };
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        appointmentId: target.data,
        operation: "CATEGORIES",
        ...data,
      }),
    )
    .digest("hex");
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" as const };
    const [appointment] = await tx.$queryRaw<
      Array<{
        version: number;
        starts_at: Date;
        deleted_at: Date | null;
        cancelled_at: Date | null;
        completed_at: Date | null;
      }>
    >`
      SELECT version, starts_at, deleted_at, cancelled_at, completed_at FROM timed_appointments WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!appointment) return { status: "not-found" as const };
    if (!(await holdRpoWriteAuthority(tx)))
      return { status: "unavailable" as const };
    const [prior] = await tx.$queryRaw<
      Array<{
        operation: string;
        payload_digest: string;
        result_version: number;
      }>
    >`
      SELECT operation, payload_digest, result_version FROM timed_appointment_mutation_receipts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${data.requestKey}::uuid
    `;
    if (prior) {
      const current = await authenticateAccessToken(tx, token, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" as const };
      return prior.operation === "CATEGORIES" && prior.payload_digest === digest
        ? { status: "replayed" as const, version: prior.result_version }
        : { status: "idempotency-conflict" as const };
    }
    let categoryCount = 0;
    for (const categoryId of data.categoryIds) {
      const [category] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM categories WHERE owner_id = ${actor.userId}::uuid AND retired_at IS NULL AND id = ${categoryId}::uuid FOR UPDATE
      `;
      if (category) categoryCount++;
    }
    const existing = await tx.$queryRaw<
      Array<{ category_id: string; retired_at: Date | null }>
    >`
      SELECT ac.category_id, c.retired_at FROM timed_appointment_categories ac
      JOIN categories c ON c.id = ac.category_id AND c.owner_id = ac.owner_id
      WHERE ac.owner_id = ${actor.userId}::uuid AND ac.appointment_id = ${target.data}::uuid ORDER BY ac.category_id FOR UPDATE OF ac, c
    `;
    const [assignment] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM appointment_assignments WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${target.data}::uuid AND removed_at IS NULL LIMIT 1 FOR UPDATE`;
    const [reminder] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM scheduled_reminders WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${target.data}::uuid AND processed_at IS NULL AND cancelled_at IS NULL LIMIT 1 FOR UPDATE`;
    const pending = await tx.$queryRaw<
      Array<{ id: string; expires_at: Date }>
    >`SELECT id, expires_at FROM appointment_change_requests WHERE owner_id = ${actor.userId}::uuid AND appointment_id = ${target.data}::uuid AND status = 'PENDING' ORDER BY id FOR UPDATE`;
    const current = await authenticateAccessToken(tx, token, clock),
      now = clock();
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    if (appointment.version !== data.baseVersion)
      return { status: "version-conflict" as const };
    if (
      appointment.deleted_at ||
      appointment.cancelled_at ||
      appointment.completed_at ||
      appointment.starts_at <= now ||
      assignment ||
      reminder ||
      pending.some((request) => request.expires_at > now)
    )
      return { status: "unavailable" as const };
    // Preserve existing retired references until their mutation policy is defined.
    if (existing.some((row) => row.retired_at !== null))
      return { status: "unavailable" as const };
    if (categoryCount !== data.categoryIds.length)
      return { status: "not-found" as const };
    if (
      existing.map((row) => row.category_id).join() === data.categoryIds.join()
    )
      return { status: "state-conflict" as const };
    const version = data.baseVersion + 1;
    await tx.$executeRaw`INSERT INTO timed_appointment_category_sets (appointment_id, owner_id, revision) VALUES (${target.data}::uuid, ${actor.userId}::uuid, ${data.baseVersion}) ON CONFLICT DO NOTHING`;
    for (const old of existing)
      await tx.$executeRaw`INSERT INTO timed_appointment_category_revisions (appointment_id, owner_id, revision, category_id) VALUES (${target.data}::uuid, ${actor.userId}::uuid, ${data.baseVersion}, ${old.category_id}::uuid) ON CONFLICT DO NOTHING`;
    await tx.$executeRaw`DELETE FROM timed_appointment_categories WHERE appointment_id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO timed_appointment_category_sets (appointment_id, owner_id, revision) VALUES (${target.data}::uuid, ${actor.userId}::uuid, ${version})`;
    for (const categoryId of data.categoryIds) {
      await tx.$executeRaw`INSERT INTO timed_appointment_categories (appointment_id, owner_id, category_id) VALUES (${target.data}::uuid, ${actor.userId}::uuid, ${categoryId}::uuid)`;
      await tx.$executeRaw`INSERT INTO timed_appointment_category_revisions (appointment_id, owner_id, revision, category_id) VALUES (${target.data}::uuid, ${actor.userId}::uuid, ${version}, ${categoryId}::uuid)`;
    }
    await tx.$executeRaw`UPDATE timed_appointments SET version = ${version} WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    await tx.$executeRaw`INSERT INTO timed_appointment_mutation_receipts (owner_id, request_key, appointment_id, operation, payload_digest, result_version) VALUES (${actor.userId}::uuid, ${data.requestKey}::uuid, ${target.data}::uuid, 'CATEGORIES', ${digest}, ${version})`;
    await tx.$executeRaw`INSERT INTO timed_appointment_audit (id, appointment_id, owner_id, actor_id, operation, occurred_at) VALUES (${randomUUID()}::uuid, ${target.data}::uuid, ${actor.userId}::uuid, ${actor.userId}::uuid, 'CATEGORIES', ${now})`;
    await tx.$executeRaw`INSERT INTO timed_appointment_revisions (appointment_id, owner_id, version, actor_id, operation, occurred_at, snapshot)
      SELECT id, owner_id, version, ${actor.userId}::uuid, 'CATEGORIES', ${now}, to_jsonb(a) FROM timed_appointments a WHERE id = ${target.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    return { status: "applied" as const, version };
  });
}
