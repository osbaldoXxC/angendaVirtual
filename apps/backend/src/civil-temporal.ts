import { Prisma } from "@prisma/client";
import { z } from "zod";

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
