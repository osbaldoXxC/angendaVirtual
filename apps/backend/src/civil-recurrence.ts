import { z } from "zod";
import { civilDate, civilTimeZone } from "./civil-temporal.js";

const maxOrdinal = 2_147_483_647;

/** Calendar-only recurrence. Ordinal zero is the original occurrence. */
export const civilRecurrenceRuleSchema = z
  .strictObject({
    startDate: civilDate,
    timeZone: civilTimeZone.optional(),
    frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]),
    interval: z.number().int().min(1).max(10000),
    end: z.discriminatedUnion("type", [
      z.strictObject({ type: z.literal("NEVER") }),
      z.strictObject({ type: z.literal("UNTIL"), date: civilDate }),
      z.strictObject({
        type: z.literal("COUNT"),
        count: z.number().int().positive().max(maxOrdinal),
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
    nextOrdinal: z.number().int().min(0).max(maxOrdinal),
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

function formatCivilDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const civilMonthSelection = z.strictObject({
  year: z.number().int().min(1).max(9999),
  month: z.number().int().min(1).max(12),
  nominalDays: z.array(z.number().int().min(1).max(31)).min(1),
  isoWeekdays: z.array(z.number().int().min(1).max(7)).min(1).optional(),
});

/** Resolve one civil month before applying a recurrence's count. */
export function resolveCivilMonthDates(
  selection: z.input<typeof civilMonthSelection>,
): string[] {
  const { year, month, nominalDays, isoWeekdays } =
    civilMonthSelection.parse(selection);
  const lastDay = daysInMonth(year, month);
  const allowedWeekdays = isoWeekdays && new Set(isoWeekdays);
  const days = new Set(nominalDays.map((day) => Math.min(day, lastDay)));

  return [...days]
    .sort((left, right) => left - right)
    .map((day) => formatCivilDate(year, month, day))
    .filter((date) => {
      if (!allowedWeekdays) return true;
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      return allowedWeekdays.has(weekday === 0 ? 7 : weekday);
    });
}

export function dateForOrdinal(
  rule: z.output<typeof civilRecurrenceRuleSchema>,
  ordinal: number,
): string | null {
  if (!Number.isInteger(ordinal) || ordinal < 0 || ordinal > maxOrdinal)
    return null;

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
  return formatCivilDate(resultYear, resultMonth, resultDay);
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
    if (ordinal === maxOrdinal) return { occurrences, nextOrdinal: null };
    ordinal++;
    scanned++;
  }
  return { occurrences, nextOrdinal: ordinal };
}
