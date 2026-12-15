import { civilAppointmentInputSchema } from "./civil-appointment-service.js";
import {
  civilRecurrenceRuleSchema,
  civilRecurrenceWindowSchema,
  expandCivilRecurrence,
} from "./civil-recurrence.js";

const DAY = 86_400_000;
function civilTime(value: string): number {
  const result = new Date(0);
  result.setUTCHours(0, 0, 0, 0);
  result.setUTCFullYear(
    Number(value.slice(0, 4)),
    Number(value.slice(5, 7)) - 1,
    Number(value.slice(8, 10)),
  );
  return result.getTime();
}
const minimum = civilTime("0001-01-01"),
  maximum = civilTime("9999-12-31");
function civilText(time: number): string | null {
  if (!Number.isFinite(time) || time < minimum || time > maximum) return null;
  return new Date(time).toISOString().slice(0, 10);
}

/**
 * Expand a civil series window without creating appointments. A multi-day
 * occurrence that begins before the window is included if it overlaps it.
 * The final date remains exclusive and the original civil duration is retained.
 * The caller must load the template/rule through an authorized source.
 */
export function projectCivilSeriesWindow(
  templateInput: unknown,
  ruleInput: unknown,
  windowInput: unknown,
) {
  const template = civilAppointmentInputSchema.safeParse(templateInput);
  const rule = civilRecurrenceRuleSchema.safeParse(ruleInput);
  const window = civilRecurrenceWindowSchema.safeParse(windowInput);
  if (!template.success || !rule.success || !window.success)
    return { status: "invalid" as const };
  const item = template.data,
    bounds = window.data;
  if (
    item.startDate !== rule.data.startDate ||
    (item.type === "ALL_DAY" && item.endDate <= item.startDate)
  )
    return { status: "invalid" as const };
  const days =
    item.type === "ALL_DAY"
      ? (civilTime(item.endDate) - civilTime(item.startDate)) / DAY
      : 0;
  if (
    !Number.isSafeInteger(days) ||
    days < 0 ||
    (item.type === "ALL_DAY" && days === 0)
  )
    return { status: "invalid" as const };
  const earliest = civilText(
    Math.max(minimum, civilTime(bounds.start) - Math.max(0, days - 1) * DAY),
  );
  if (!earliest) return { status: "invalid" as const };
  const expanded = expandCivilRecurrence(rule.data, {
    ...bounds,
    start: earliest,
  });
  const occurrences: Array<{
    ordinal: number;
    type: "DATE_ONLY" | "ALL_DAY";
    startDate: string;
    endDate?: string;
    busy?: boolean;
  }> = [];
  for (const occurrence of expanded.occurrences) {
    if (item.type === "DATE_ONLY")
      occurrences.push({
        ordinal: occurrence.ordinal,
        type: "DATE_ONLY",
        startDate: occurrence.date,
      });
    else {
      const endDate = civilText(civilTime(occurrence.date) + days * DAY);
      if (endDate === null) return { status: "unrepresentable" as const };
      if (endDate > bounds.start)
        occurrences.push({
          ordinal: occurrence.ordinal,
          type: "ALL_DAY",
          startDate: occurrence.date,
          endDate,
          busy: item.busy,
        });
    }
  }
  return {
    status: "ok" as const,
    occurrences,
    nextOrdinal: expanded.nextOrdinal,
  };
}
