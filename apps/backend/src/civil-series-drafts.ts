import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { runAgendaMutation } from "./calendar-repository.js";
import { civilAppointmentInputSchema } from "./civil-appointment-service.js";
import { civilRecurrenceRuleSchema } from "./civil-recurrence.js";

const inputSchema = z.strictObject({
  template: civilAppointmentInputSchema,
  rule: civilRecurrenceRuleSchema,
});
const uuid = z.uuid().transform((value) => value.toLowerCase());

type DraftRow = {
  id: string;
  template: unknown;
  rule: unknown;
  created_at: Date;
  version: number;
};
type CreateResult =
  | {
      status:
        | "invalid"
        | "unauthorized"
        | "not-found"
        | "unavailable"
        | "idempotency-conflict";
    }
  | { status: "created" | "replayed"; id: string };

/** Save an inert owner-only draft. A draft is not an appointment or active series. */
export async function saveCivilSeriesDraft(
  prisma: PrismaClient,
  token: unknown,
  body: unknown,
  clock: () => Date,
): Promise<CreateResult> {
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const input = parsed.data,
    template = input.template;
  if (
    input.rule.startDate !== template.startDate ||
    (template.modality === "CUSTOM") !== !!template.customModalityId ||
    (!!template.meetingLink && template.modality !== "VIRTUAL") ||
    (!!template.phoneNumber && template.modality !== "PHONE") ||
    (template.modality === "IN_PERSON" && !template.address) ||
    (template.type === "ALL_DAY" && template.endDate <= template.startDate)
  )
    return { status: "invalid" };
  const digest = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  return runAgendaMutation(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE id = ${template.calendarId}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!calendar) return { status: "not-found" as const };
    await admit();
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const [existing] = await tx.$queryRaw<
      Array<{ id: string; payload_digest: string; discarded_at: Date | null }>
    >`
      SELECT id, payload_digest, discarded_at FROM civil_series_drafts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${template.requestKey}::uuid
    `;
    if (
      existing?.discarded_at ||
      (existing &&
        (await tx.civilRecurrenceSeries.findFirst({
          where: { id: existing.id, ownerId: actor.userId },
          select: { id: true },
        })))
    )
      return { status: "idempotency-conflict" as const };
    if (existing)
      return existing.payload_digest === digest
        ? { status: "replayed" as const, id: existing.id }
        : { status: "idempotency-conflict" as const };
    const id = randomUUID(),
      now = clock();
    await tx.$executeRaw`
      INSERT INTO civil_series_drafts (id, owner_id, calendar_id, request_key, payload_digest, template, rule, created_at)
      VALUES (${id}::uuid, ${actor.userId}::uuid, ${template.calendarId}::uuid, ${template.requestKey}::uuid,
        ${digest}, ${JSON.stringify(template)}::jsonb, ${JSON.stringify(input.rule)}::jsonb, ${now})
    `;
    return { status: "created" as const, id };
  });
}

/** Owner/session-scoped draft reads do not expose other owners or activate work. */
export async function readCivilSeriesDraft(
  prisma: PrismaClient,
  token: unknown,
  id: string,
  clock: () => Date,
) {
  const parsed = uuid.safeParse(id);
  if (!parsed.success) return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    await tx.$queryRaw`SELECT id FROM calendars WHERE owner_id=${actor.userId}::uuid FOR SHARE`;
    const [row] = await tx.$queryRaw<
      DraftRow[]
    >`SELECT id, template, rule, created_at, version FROM civil_series_drafts WHERE id = ${parsed.data}::uuid AND owner_id = ${actor.userId}::uuid AND discarded_at IS NULL AND NOT EXISTS (SELECT 1 FROM civil_recurrence_series s WHERE s.id = civil_series_drafts.id AND s.owner_id = civil_series_drafts.owner_id) FOR SHARE`;
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    if (!row) return { status: "not-found" as const };
    return {
      status: "ok" as const,
      draft: {
        id: row.id,
        version: row.version,
        template: row.template,
        rule: row.rule,
        createdAt: row.created_at,
        state: "DRAFT" as const,
      },
    };
  });
}

export async function listCivilSeriesDrafts(
  prisma: PrismaClient,
  token: unknown,
  cursor: string | undefined,
  clock: () => Date,
) {
  const parsed = cursor === undefined ? undefined : uuid.safeParse(cursor);
  if (parsed && !parsed.success) return { status: "invalid" as const };
  const anchor = parsed?.success ? parsed.data : null;
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    await tx.$queryRaw`SELECT id FROM calendars WHERE owner_id=${actor.userId}::uuid FOR SHARE`;
    if (anchor) {
      const [row] = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM civil_series_drafts WHERE owner_id = ${actor.userId}::uuid AND id = ${anchor}::uuid AND discarded_at IS NULL AND NOT EXISTS (SELECT 1 FROM civil_recurrence_series s WHERE s.id = civil_series_drafts.id AND s.owner_id = civil_series_drafts.owner_id)`;
      if (!row) return { status: "invalid" as const };
    }
    const rows = await tx.$queryRaw<DraftRow[]>`
      SELECT id, template, rule, created_at, version FROM civil_series_drafts WHERE owner_id = ${actor.userId}::uuid AND discarded_at IS NULL AND NOT EXISTS (SELECT 1 FROM civil_recurrence_series s WHERE s.id = civil_series_drafts.id AND s.owner_id = civil_series_drafts.owner_id)
        AND (${anchor}::uuid IS NULL OR id > ${anchor}::uuid) ORDER BY id LIMIT 51 FOR SHARE
    `;
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const page = rows.slice(0, 50);
    return {
      status: "ok" as const,
      items: page.map((row) => ({
        id: row.id,
        version: row.version,
        template: row.template,
        rule: row.rule,
        createdAt: row.created_at,
        state: "DRAFT" as const,
      })),
      nextCursor: rows.length > 50 ? page[page.length - 1].id : null,
    };
  });
}

/** Replace an inactive draft with optimistic concurrency and durable request replay. */
export async function editCivilSeriesDraft(
  prisma: PrismaClient,
  token: unknown,
  draftId: string,
  body: unknown,
  clock: () => Date,
) {
  const id = uuid.safeParse(draftId);
  const parsed = z
    .strictObject({
      requestKey: uuid,
      baseVersion: z.number().int().min(1).max(2147483646),
      template: civilAppointmentInputSchema,
      rule: civilRecurrenceRuleSchema,
    })
    .safeParse(body);
  if (!id.success || !parsed.success) return { status: "invalid" as const };
  const input = parsed.data,
    template = input.template;
  if (
    input.rule.startDate !== template.startDate ||
    (template.modality === "CUSTOM") !== !!template.customModalityId ||
    (!!template.meetingLink && template.modality !== "VIRTUAL") ||
    (!!template.phoneNumber && template.modality !== "PHONE") ||
    (template.modality === "IN_PERSON" && !template.address) ||
    (template.type === "ALL_DAY" && template.endDate <= template.startDate)
  )
    return { status: "invalid" as const };
  const digest = createHash("sha256")
    .update(JSON.stringify({ id: id.data, ...input }))
    .digest("hex");
  return runAgendaMutation(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE id = ${template.calendarId}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" as const };
    await admit();
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const [draft] = await tx.$queryRaw<
      Array<{
        version: number;
        calendar_id: string;
        request_key: string;
        discarded_at: Date | null;
      }>
    >`
      SELECT version, calendar_id, request_key, discarded_at FROM civil_series_drafts
      WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid AND NOT EXISTS (SELECT 1 FROM civil_recurrence_series s WHERE s.id = civil_series_drafts.id AND s.owner_id = civil_series_drafts.owner_id) FOR UPDATE`;
    if (
      !draft ||
      draft.discarded_at ||
      draft.calendar_id !== template.calendarId.toLowerCase() ||
      draft.request_key !== template.requestKey.toLowerCase()
    )
      return { status: "not-found" as const };
    const [prior] = await tx.$queryRaw<
      Array<{
        draft_id: string;
        payload_digest: string;
        result_version: number;
      }>
    >`
      SELECT draft_id, payload_digest, result_version FROM civil_series_draft_edit_receipts
      WHERE owner_id = ${actor.userId}::uuid AND request_key = ${input.requestKey}::uuid`;
    if (prior)
      return prior.draft_id === id.data && prior.payload_digest === digest
        ? { status: "replayed" as const, version: prior.result_version }
        : { status: "idempotency-conflict" as const };
    if (draft.version !== input.baseVersion)
      return { status: "version-conflict" as const };
    const finalActor = await authenticateAccessToken(tx, token, clock);
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const version = input.baseVersion + 1;
    const inserted = await tx.$queryRaw<Array<{ result_version: number }>>`
      INSERT INTO civil_series_draft_edit_receipts (owner_id, request_key, draft_id, payload_digest, result_version)
      VALUES (${actor.userId}::uuid, ${input.requestKey}::uuid, ${id.data}::uuid, ${digest}, ${version})
      ON CONFLICT (owner_id, request_key) DO NOTHING RETURNING result_version`;
    if (!inserted.length) return { status: "idempotency-conflict" as const };
    await tx.$executeRaw`UPDATE civil_series_drafts SET template = ${JSON.stringify(template)}::jsonb, rule = ${JSON.stringify(input.rule)}::jsonb, version = ${version}
      WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    return { status: "updated" as const, version };
  });
}

/** Confirmed owner discard; remove content while retaining a replay tombstone. */
export async function discardCivilSeriesDraft(
  prisma: PrismaClient,
  token: unknown,
  draftId: string,
  body: unknown,
  clock: () => Date,
) {
  const id = uuid.safeParse(draftId),
    input = z
      .strictObject({
        requestKey: uuid,
        baseVersion: z.number().int().min(1).max(2147483647),
        confirmed: z.literal(true),
      })
      .safeParse(body);
  if (!id.success || !input.success) return { status: "invalid" as const };
  return runAgendaMutation(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [calendar] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" as const };
    await admit();
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const [prior] = await tx.$queryRaw<
      Array<{ id: string; version: number }>
    >`SELECT id, version FROM civil_series_drafts WHERE owner_id = ${actor.userId}::uuid AND discard_key = ${input.data.requestKey}::uuid FOR UPDATE`;
    if (prior)
      return prior.id === id.data && prior.version === input.data.baseVersion
        ? { status: "discarded" as const }
        : { status: "idempotency-conflict" as const };
    const [draft] = await tx.$queryRaw<
      Array<{ discarded_at: Date | null; version: number }>
    >`SELECT discarded_at, version FROM civil_series_drafts WHERE owner_id = ${actor.userId}::uuid AND id = ${id.data}::uuid AND NOT EXISTS (SELECT 1 FROM civil_recurrence_series s WHERE s.id = civil_series_drafts.id AND s.owner_id = civil_series_drafts.owner_id) FOR UPDATE`;
    if (!draft || draft.discarded_at) return { status: "not-found" as const };
    if (draft.version !== input.data.baseVersion)
      return { status: "version-conflict" as const };
    const finalActor = await authenticateAccessToken(tx, token, clock);
    if (!finalActor || finalActor.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    await tx.$executeRaw`UPDATE civil_series_drafts SET template = '{}'::jsonb, rule = '{}'::jsonb, discarded_at = ${clock()}, discard_key = ${input.data.requestKey}::uuid WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    return { status: "discarded" as const };
  });
}
