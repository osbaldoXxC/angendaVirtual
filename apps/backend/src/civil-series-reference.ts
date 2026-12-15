import { civilAppointmentInputSchema } from "./civil-appointment-service.js";
import {
  civilRecurrenceRuleSchema,
  dateForOrdinal,
} from "./civil-recurrence.js";

const DAY_MS = 86_400_000;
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

/**
 * Conservative retirement guard, never an activation or availability decision.
 * Revisions may still govern later ordinals until the series change contract
 * is complete. Unknown or unbounded rules therefore remain blocking. Only a
 * finite rule whose last possible occurrence is wholly before every possible
 * current civil date can be treated as historical. The comparison is a bound,
 * not a timezone assigned to a date-only appointment.
 */
export function civilSeriesReferenceMightBeActive(
  templateInput: unknown,
  ruleInput: unknown,
  checkedAt: Date,
): boolean {
  if (!(checkedAt instanceof Date) || !Number.isFinite(checkedAt.getTime()))
    return true;
  const template = civilAppointmentInputSchema.safeParse(templateInput);
  const rule = civilRecurrenceRuleSchema.safeParse(ruleInput);
  if (
    !template.success ||
    !rule.success ||
    template.data.startDate !== rule.data.startDate
  )
    return true;
  if (rule.data.end.type === "NEVER") return true;
  const lastStart =
    rule.data.end.type === "UNTIL"
      ? rule.data.end.date
      : dateForOrdinal(rule.data, rule.data.end.count - 1);
  if (!lastStart) return true;
  const earliestTime = checkedAt.getTime() - 14 * 60 * 60_000;
  if (!Number.isFinite(earliestTime)) return true;
  const earliestDate = new Date(earliestTime).toISOString().slice(0, 10);
  if (template.data.type === "DATE_ONLY") return lastStart >= earliestDate;
  const duration =
    civilTime(template.data.endDate) - civilTime(template.data.startDate);
  if (
    !Number.isSafeInteger(duration) ||
    duration <= 0 ||
    duration % DAY_MS !== 0
  )
    return true;
  const lastEndTime = civilTime(lastStart) + duration;
  if (
    !Number.isFinite(lastEndTime) ||
    lastEndTime >= civilTime("9999-12-31") + DAY_MS
  )
    return true;
  return lastEndTime > civilTime(earliestDate);
}
