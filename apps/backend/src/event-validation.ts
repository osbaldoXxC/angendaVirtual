/** Domain checks only. Callers must separately authorize all referenced objects. */
export function hasRequiredEventText(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/** TIMED events have an instant and an optional, strictly later end. */
export function hasValidTimedInterval(start: unknown, end: unknown): boolean {
  if (!(start instanceof Date) || !Number.isFinite(start.getTime())) return false;
  if (end === undefined || end === null) return true;
  return (
    end instanceof Date &&
    Number.isFinite(end.getTime()) &&
    end.getTime() > start.getTime()
  );
}

/** Checks the resulting set's size, not ownership or active catalog status. */
export function hasValidCategoryCount(categoryIds: readonly string[]): boolean {
  return new Set(categoryIds).size <= 10;
}

export type EventPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

export function isEventPriority(value: unknown): value is EventPriority {
  return (
    value === "LOW" ||
    value === "NORMAL" ||
    value === "HIGH" ||
    value === "URGENT"
  );
}

/** Apply only on creation; an invalid supplied priority must not become NORMAL. */
export function newEventPriority(value: unknown): EventPriority | undefined {
  if (value === undefined) return "NORMAL";
  return isEventPriority(value) ? value : undefined;
}

/** Validate a civil date without converting it to an instant or changing zones. */
export function isCivilDate(value: unknown): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (year === 0 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const lengths = [
    31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
  ];
  return day <= lengths[month - 1]!;
}

/** ALL_DAY uses a civil, start-inclusive and end-exclusive range. */
export function hasValidAllDayRange(start: unknown, end: unknown): boolean {
  return (
    isCivilDate(start) &&
    isCivilDate(end) &&
    (start as string) < (end as string)
  );
}

/**
 * Detect a TIMED conflict without inventing an end for a point event.
 * Undefined means invalid input, not that there is no conflict. Callers must
 * separately select authorized events and revalidate any confirmation.
 */
export function timedEventsConflict(
  firstStart: unknown,
  firstEnd: unknown,
  secondStart: unknown,
  secondEnd: unknown,
): boolean | undefined {
  if (
    !hasValidTimedInterval(firstStart, firstEnd) ||
    !hasValidTimedInterval(secondStart, secondEnd)
  ) return undefined;

  const a = (firstStart as Date).getTime();
  const b = (secondStart as Date).getTime();
  const aEnd = firstEnd == null ? undefined : (firstEnd as Date).getTime();
  const bEnd = secondEnd == null ? undefined : (secondEnd as Date).getTime();
  if (aEnd === undefined && bEnd === undefined) return a === b;
  if (aEnd === undefined) return a >= b && a < bEnd!;
  if (bEnd === undefined) return b >= a && b < aEnd;
  return a < bEnd && b < aEnd;
}

/** For a known in-person modality, an address is required separately from place. */
export function hasValidEventLocation(
  place: unknown,
  isInPerson: boolean,
  address: unknown,
): boolean {
  return (
    hasRequiredEventText(place) && (!isInPerson || hasRequiredEventText(address))
  );
}
