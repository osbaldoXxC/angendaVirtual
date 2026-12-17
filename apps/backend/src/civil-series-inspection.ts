import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { civilAppointmentInputSchema } from "./civil-appointment-service.js";
import { civilRecurrenceRuleSchema } from "./civil-recurrence.js";

const identifier = z.uuid().transform((value) => value.toLowerCase());
type Issue =
  | "INVALID_DRAFT"
  | "CATEGORY_UNAVAILABLE"
  | "MODALITY_UNAVAILABLE"
  | "START_NOT_UNAMBIGUOUSLY_FUTURE";

/**
 * Read-only inspection of an owner's inert draft. The result is advisory, not
 * an activation proof: future activation must lock and revalidate everything,
 * enforce RPO, conflicts, occurrence identity, and the approved series rules.
 */
export async function inspectCivilSeriesDraft(
  prisma: PrismaClient,
  token: unknown,
  id: string,
  clock: () => Date,
) {
  const parsedId = identifier.safeParse(id);
  if (!parsedId.success) return { status: "invalid" as const };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, token, clock);
    if (!actor) return { status: "unauthorized" as const };
    const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM calendars WHERE owner_id = ${actor.userId}::uuid FOR SHARE
    `;
    if (!calendar) return { status: "not-found" as const };
    const [row] = await tx.$queryRaw<
      Array<{
        calendar_id: string;
        template: unknown;
        rule: unknown;
        version: number;
      }>
    >`
      SELECT calendar_id, template, rule, version FROM civil_series_drafts
      WHERE id = ${parsedId.data}::uuid AND owner_id = ${actor.userId}::uuid AND discarded_at IS NULL AND NOT EXISTS (SELECT 1 FROM civil_recurrence_series s WHERE s.id = civil_series_drafts.id AND s.owner_id = civil_series_drafts.owner_id) FOR SHARE
    `;
    if (!row) return { status: "not-found" as const };
    const template = civilAppointmentInputSchema.safeParse(row.template),
      rule = civilRecurrenceRuleSchema.safeParse(row.rule);
    const issues: Issue[] = [];
    if (!template.success || !rule.success) issues.push("INVALID_DRAFT");
    else {
      const item = template.data;
      if (
        item.calendarId.toLowerCase() !== row.calendar_id.toLowerCase() ||
        row.calendar_id.toLowerCase() !== calendar.id.toLowerCase() ||
        rule.data.startDate !== item.startDate ||
        (item.modality === "CUSTOM") !== !!item.customModalityId ||
        (!!item.meetingLink && item.modality !== "VIRTUAL") ||
        (!!item.phoneNumber && item.modality !== "PHONE") ||
        (item.modality === "IN_PERSON" && !item.address) ||
        (item.type === "ALL_DAY" && item.endDate <= item.startDate)
      )
        issues.push("INVALID_DRAFT");
      if (item.customModalityId) {
        const [modality] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM custom_modalities WHERE id = ${item.customModalityId}::uuid
            AND owner_id = ${actor.userId}::uuid AND retired_at IS NULL FOR SHARE
        `;
        if (!modality) issues.push("MODALITY_UNAVAILABLE");
      }
      for (const categoryId of item.categoryIds ?? []) {
        const [category] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM categories WHERE id = ${categoryId}::uuid
            AND owner_id = ${actor.userId}::uuid AND retired_at IS NULL FOR SHARE
        `;
        if (!category) {
          issues.push("CATEGORY_UNAVAILABLE");
          break;
        }
      }
      // Civil dates have no effective zone yet. The whole UTC+14 day must
      // have passed before this conservative check regards the start as future.
      const now = clock();
      if (
        !(now instanceof Date) ||
        !Number.isFinite(now.getTime()) ||
        item.startDate <=
          new Date(now.getTime() + 14 * 60 * 60_000).toISOString().slice(0, 10)
      )
        issues.push("START_NOT_UNAMBIGUOUSLY_FUTURE");
    }
    const current = await authenticateAccessToken(tx, token, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    return {
      status: "ok" as const,
      inspection: {
        id: parsedId.data,
        version: row.version,
        issues,
        activationAvailable: false as const,
      },
    };
  });
}
