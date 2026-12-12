import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";
import { civilAppointmentInputSchema } from "./civil-appointment-service.js";
import { civilRecurrenceRuleSchema } from "./civil-recurrence.js";

const inputSchema = z.strictObject({ template: civilAppointmentInputSchema, rule: civilRecurrenceRuleSchema });
const uuid = z.uuid().transform(value => value.toLowerCase());

type DraftRow = { id: string; template: unknown; rule: unknown; created_at: Date };
type CreateResult = { status: "invalid" | "unauthorized" | "not-found" | "unavailable" | "idempotency-conflict" } | { status: "created" | "replayed"; id: string };

/** Save an inert owner-only draft. A draft is not an appointment or active series. */
export async function saveCivilSeriesDraft(prisma: PrismaClient, token: unknown, body: unknown, clock: () => Date): Promise<CreateResult> {
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const input = parsed.data, template = input.template;
  if (input.rule.startDate !== template.startDate || (template.modality === "CUSTOM") !== !!template.customModalityId ||
      (!!template.meetingLink && template.modality !== "VIRTUAL") || (!!template.phoneNumber && template.modality !== "PHONE") ||
      (template.modality === "IN_PERSON" && !template.address) || (template.type === "ALL_DAY" && template.endDate <= template.startDate)) return { status: "invalid" };
  const digest = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return prisma.$transaction(async tx => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE id = ${template.calendarId}::uuid AND owner_id = ${actor.userId}::uuid FOR UPDATE
    `;
    if (!calendar) return { status: "not-found" as const };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" as const };
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId) return { status: "unauthorized" as const };
    const [existing] = await tx.$queryRaw<Array<{ id: string; payload_digest: string; discarded_at: Date | null }>>`
      SELECT id, payload_digest, discarded_at FROM civil_series_drafts WHERE owner_id = ${actor.userId}::uuid AND request_key = ${template.requestKey}::uuid
    `;
    if (existing?.discarded_at) return { status: "idempotency-conflict" as const };
    if (existing) return existing.payload_digest === digest ? { status: "replayed" as const, id: existing.id } : { status: "idempotency-conflict" as const };
    const id = randomUUID(), now = clock();
    await tx.$executeRaw`
      INSERT INTO civil_series_drafts (id, owner_id, calendar_id, request_key, payload_digest, template, rule, created_at)
      VALUES (${id}::uuid, ${actor.userId}::uuid, ${template.calendarId}::uuid, ${template.requestKey}::uuid,
        ${digest}, ${JSON.stringify(template)}::jsonb, ${JSON.stringify(input.rule)}::jsonb, ${now})
    `;
    return { status: "created" as const, id };
  });
}

/** Owner/session-scoped draft reads do not expose other owners or activate work. */
export async function readCivilSeriesDraft(prisma: PrismaClient, token: unknown, id: string, clock: () => Date) {
  const parsed = uuid.safeParse(id);
  if (!parsed.success) return { status: "invalid" as const };
  return prisma.$transaction(async tx => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [row] = await tx.$queryRaw<DraftRow[]>`SELECT id, template, rule, created_at FROM civil_series_drafts WHERE id = ${parsed.data}::uuid AND owner_id = ${actor.userId}::uuid AND discarded_at IS NULL FOR SHARE`;
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId) return { status: "unauthorized" as const };
    if (!row) return { status: "not-found" as const };
    return { status: "ok" as const, draft: { id: row.id, template: row.template, rule: row.rule, createdAt: row.created_at, state: "DRAFT" as const } };
  });
}

export async function listCivilSeriesDrafts(prisma: PrismaClient, token: unknown, cursor: string | undefined, clock: () => Date) {
  const parsed = cursor === undefined ? undefined : uuid.safeParse(cursor);
  if (parsed && !parsed.success) return { status: "invalid" as const };
  const anchor = parsed?.success ? parsed.data : null;
  return prisma.$transaction(async tx => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    if (anchor) {
      const [row] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM civil_series_drafts WHERE owner_id = ${actor.userId}::uuid AND id = ${anchor}::uuid AND discarded_at IS NULL`;
      if (!row) return { status: "invalid" as const };
    }
    const rows = await tx.$queryRaw<DraftRow[]>`
      SELECT id, template, rule, created_at FROM civil_series_drafts WHERE owner_id = ${actor.userId}::uuid AND discarded_at IS NULL
        AND (${anchor}::uuid IS NULL OR id > ${anchor}::uuid) ORDER BY id LIMIT 51 FOR SHARE
    `;
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId) return { status: "unauthorized" as const };
    const page = rows.slice(0, 50);
    return { status: "ok" as const, items: page.map(row => ({ id: row.id, template: row.template, rule: row.rule, createdAt: row.created_at, state: "DRAFT" as const })), nextCursor: rows.length > 50 ? page[page.length - 1].id : null };
  });
}

/** Confirmed owner discard; remove content while retaining a replay tombstone. */
export async function discardCivilSeriesDraft(prisma: PrismaClient, token: unknown, draftId: string, body: unknown, clock: () => Date) {
  const id = uuid.safeParse(draftId), input = z.strictObject({ requestKey: uuid, confirmed: z.literal(true) }).safeParse(body);
  if (!id.success || !input.success) return { status: "invalid" as const };
  return prisma.$transaction(async tx => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR UPDATE`;
    if (!calendar) return { status: "not-found" as const };
    if (!(await holdRpoWriteAuthority(tx))) return { status: "unavailable" as const };
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId) return { status: "unauthorized" as const };
    const [prior] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM civil_series_drafts WHERE owner_id = ${actor.userId}::uuid AND discard_key = ${input.data.requestKey}::uuid FOR UPDATE`;
    if (prior) return prior.id === id.data ? { status: "discarded" as const } : { status: "idempotency-conflict" as const };
    const [draft] = await tx.$queryRaw<Array<{ discarded_at: Date | null }>>`SELECT discarded_at FROM civil_series_drafts WHERE owner_id = ${actor.userId}::uuid AND id = ${id.data}::uuid FOR UPDATE`;
    if (!draft || draft.discarded_at) return { status: "not-found" as const };
    const finalActor = await authenticateAccessToken(tx, token, clock);
    if (!finalActor || finalActor.sessionId !== actor.sessionId) return { status: "unauthorized" as const };
    await tx.$executeRaw`UPDATE civil_series_drafts SET template = '{}'::jsonb, rule = '{}'::jsonb, discarded_at = ${clock()}, discard_key = ${input.data.requestKey}::uuid WHERE id = ${id.data}::uuid AND owner_id = ${actor.userId}::uuid`;
    return { status: "discarded" as const };
  });
}
