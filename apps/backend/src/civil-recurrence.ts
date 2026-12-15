import { z } from "zod";
import { civilDate } from "./civil-temporal.js";

/** Calendar-only recurrence. Ordinal zero is the original occurrence. */
export const civilRecurrenceRuleSchema = z
  .strictObject({
    startDate: civilDate,
    frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]),
    interval: z.number().int().min(1).max(10000),
    end: z.discriminatedUnion("type", [
      z.strictObject({ type: z.literal("NEVER") }),
      z.strictObject({ type: z.literal("UNTIL"), date: civilDate }),
      z.strictObject({
        type: z.literal("COUNT"),
        count: z.number().int().positive().max(2147483647),
      }),
    ]),
  })
  .refine(
    (rule) => rule.end.type !== "UNTIL" || rule.end.date >= rule.startDate,
  );

export const civilRecurrenceWindowSchema = z
  .strictObject({
    start: civilDate,
    end: civilDate,
    nextOrdinal: z.number().int().min(0).max(2147483647),
    // Both limits are supplied by the caller; no product horizon is invented here.
    maxOccurrences: z.number().int().min(1).max(1000),
    maxScanned: z.number().int().min(1).max(10000),
  })
  .refine((window) => window.start < window.end);

export type CivilRecurrenceRule = z.input<typeof civilRecurrenceRuleSchema>;
export type CivilRecurrenceWindow = z.input<typeof civilRecurrenceWindowSchema>;
export type CivilOccurrence = { ordinal: number; date: string };

function daysInMonth(year: number, month: number): number {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][
    month - 1
  ];
}

export function dateForOrdinal(
  rule: z.output<typeof civilRecurrenceRuleSchema>,
  ordinal: number,
): string | null {
  const year = Number(rule.startDate.slice(0, 4));
  const month = Number(rule.startDate.slice(5, 7));
  const day = Number(rule.startDate.slice(8, 10));
  const offset = ordinal * rule.interval;
  if (!Number.isSafeInteger(offset)) return null;
  let resultYear: number, resultMonth: number, resultDay: number;
  if (rule.frequency === "MONTHLY" || rule.frequency === "YEARLY") {
    const monthIndex =
      (year - 1) * 12 +
      month -
      1 +
      offset * (rule.frequency === "YEARLY" ? 12 : 1);
    if (!Number.isSafeInteger(monthIndex) || monthIndex >= 9999 * 12)
      return null;
    resultYear = Math.floor(monthIndex / 12) + 1;
    resultMonth = (monthIndex % 12) + 1;
    // Always use the original nominal day, never the previously clamped one.
    resultDay = Math.min(day, daysInMonth(resultYear, resultMonth));
  } else {
    const days = offset * (rule.frequency === "WEEKLY" ? 7 : 1);
    if (!Number.isSafeInteger(days) || days > 3652058) return null;
    const value = new Date(0);
    value.setUTCHours(0, 0, 0, 0);
    value.setUTCFullYear(year, month - 1, day + days);
    resultYear = value.getUTCFullYear();
    resultMonth = value.getUTCMonth() + 1;
    resultDay = value.getUTCDate();
    if (resultYear > 9999 || resultYear < 1) return null;
  }
  return `${String(resultYear).padStart(4, "0")}-${String(resultMonth).padStart(2, "0")}-${String(resultDay).padStart(2, "0")}`;
}

/**
 * Bounded, resumable expansion for civil dates only. A page can be empty with
 * a continuation when maxScanned is reached before the requested window.
 * Does not apply exceptions, alter appointments, resolve time zones, or grant access.
 */
export function expandCivilRecurrence(
  ruleInput: CivilRecurrenceRule,
  windowInput: CivilRecurrenceWindow,
): {
  occurrences: CivilOccurrence[];
  nextOrdinal: number | null;
} {
  const rule = civilRecurrenceRuleSchema.parse(ruleInput);
  const window = civilRecurrenceWindowSchema.parse(windowInput);
  const occurrences: CivilOccurrence[] = [];
  let ordinal = window.nextOrdinal;
  let scanned = 0;
  while (
    scanned < window.maxScanned &&
    occurrences.length < window.maxOccurrences
  ) {
    if (rule.end.type === "COUNT" && ordinal >= rule.end.count)
      return { occurrences, nextOrdinal: null };
    const date = dateForOrdinal(rule, ordinal);
    if (
      date === null ||
      date >= window.end ||
      (rule.end.type === "UNTIL" && date > rule.end.date)
    ) {
      return { occurrences, nextOrdinal: null };
    }
    if (date >= window.start) occurrences.push({ ordinal, date });
    if (ordinal === 2147483647) return { occurrences, nextOrdinal: null };
    ordinal++;
    scanned++;
  }
  return { occurrences, nextOrdinal: ordinal };
}
