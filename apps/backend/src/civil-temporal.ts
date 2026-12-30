import { Prisma } from "@prisma/client";
import { z } from "zod";
import { instantMatchesZone } from "./timed-appointment-service.js";

/** Civil dates are calendar values, not instants in any time zone. */
export const civilDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const year = Number(value.slice(0, 4));
    const month = Number(value.slice(5, 7));
    const day = Number(value.slice(8, 10));
    if (year < 1 || month < 1 || month > 12 || day < 1) return false;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return day <= days[month - 1];
  });

/** Both bounds are civil dates; the upper bound is exclusive. */
export const civilRange = z
  .strictObject({ start: civilDate, end: civilDate })
  .refine(({ start, end }) => start < end);

/** Use only with validated civilRange bounds and the civil_appointments table. */
export function civilAppointmentInRange(
  start: string,
  end: string,
): Prisma.Sql {
  return Prisma.sql`start_date < ${end}::date AND
    ((temporal_type = 'DATE_ONLY' AND start_date >= ${start}::date) OR
     (temporal_type = 'ALL_DAY' AND end_date > ${start}::date))`;
}

/** No host default: the caller supplies the saved appointment zone. */
export const civilTimeZone = z
  .string()
  .max(100)
  .regex(/^[A-Za-z_]+(?:\/[A-Za-z0-9_.+-]+)*$/)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  });

export function currentCivilDay(now: Date, timeZone?: string) {
  if (!Number.isFinite(now.getTime())) return null;
  if (timeZone === undefined) {
    const upper = new Date(now.getTime() + 14 * 3600000);
    return Number.isFinite(upper.getTime())
      ? upper.toISOString().slice(0, 10)
      : null;
  }
  if (!civilTimeZone.safeParse(timeZone).success) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"]
    .map((key) => parts.find((part) => part.type === key)?.value)
    .join("-");
}

// Each civil reminder needs its own explicitly chosen local time and offset.
// This resolves a proposed anchor only. Delivery and retry belong to A06.
export function civilReminderAnchor(input: unknown, now: Date) {
  const parsed = z
    .strictObject({
      date: civilDate,
      timeZone: civilTimeZone,
      anchor: z.iso.datetime({ offset: true }),
    })
    .safeParse(input);
  if (!parsed.success || !Number.isFinite(now.getTime()))
    return { status: "choice-required" as const };
  const { date, timeZone, anchor } = parsed.data;
  if (anchor.slice(0, 10) !== date || !instantMatchesZone(anchor, timeZone))
    return { status: "choice-required" as const };
  const instant = new Date(anchor);
  return {
    status: instant <= now ? ("expired" as const) : ("ready" as const),
    instant,
  };
}
