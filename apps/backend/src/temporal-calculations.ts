/** Pure calendar calculations; callers must retain the original nominal day. */
export function monthlyNominalDay(year: number, month: number, nominalDay: number): number {
  if (!Number.isInteger(year) || year < 1 || year > 9999 ||
      !Number.isInteger(month) || month < 1 || month > 12 ||
      !Number.isInteger(nominalDay) || nominalDay < 1 || nominalDay > 31) {
    throw new RangeError('Invalid civil date components');
  }
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return Math.min(nominalDay, days[month - 1]!);
}

/** Compare two nonempty intervals with inclusive start and exclusive end. */
export function intervalsOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  if (![startA, endA, startB, endB].every(Number.isFinite) || startA >= endA || startB >= endB) {
    throw new RangeError('Intervals must have finite, ordered endpoints');
  }
  return startA < endB && startB < endA;
}

export type CivilDate = { year: number; month: number; day: number };

function validateCivilDate(date: CivilDate): void {
  if (!date || monthlyNominalDay(date.year, date.month, date.day) !== date.day) {
    throw new RangeError('Invalid civil date');
  }
}

function compareCivilDates(a: CivilDate, b: CivilDate): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

/**
 * Generate monthly civil dates from start (inclusive), up to both the inclusive
 * caller-supplied horizon and the maximum number of generated occurrences.
 * This calculation does not apply exceptions or define global query limits.
 */
export function monthlyCivilOccurrences(
  start: CivilDate,
  through: CivilDate,
  maxOccurrences: number,
): CivilDate[] {
  validateCivilDate(start);
  validateCivilDate(through);
  if (!Number.isSafeInteger(maxOccurrences) || maxOccurrences < 1) {
    throw new RangeError('Maximum occurrences must be a positive safe integer');
  }

  const result: CivilDate[] = [];
  let year = start.year;
  let month = start.month;
  while (year <= 9999 && result.length < maxOccurrences) {
    const occurrence = { year, month, day: monthlyNominalDay(year, month, start.day) };
    if (compareCivilDates(occurrence, through) > 0) break;
    result.push(occurrence);
    if (month === 12) {
      year += 1;
      month = 1;
    } else {
      month += 1;
    }
  }
  return result;
}

/**
 * Generate annual civil dates within caller-supplied bounds. The policy for a
 * February 29 anniversary in a non-leap year is not defined, so reject the
 * entire expansion rather than silently moving or skipping that occurrence.
 */
export function annualCivilOccurrences(
  start: CivilDate,
  through: CivilDate,
  maxOccurrences: number,
): CivilDate[] {
  validateCivilDate(start);
  validateCivilDate(through);
  if (!Number.isSafeInteger(maxOccurrences) || maxOccurrences < 1) {
    throw new RangeError('Maximum occurrences must be a positive safe integer');
  }

  const result: CivilDate[] = [];
  for (let year = start.year; year <= through.year && result.length < maxOccurrences; year++) {
    const occurrence = { year, month: start.month, day: start.day };
    if (compareCivilDates(occurrence, through) > 0) break;
    if (monthlyNominalDay(year, start.month, start.day) !== start.day) {
      throw new RangeError('Annual occurrence requires a policy for an invalid civil date');
    }
    result.push(occurrence);
  }
  return result;
}

/**
 * Lazily generate simple daily or weekly civil dates, bounded by the caller's
 * inclusive horizon and occurrence count. No time zone or exceptions apply.
 */
export function* simpleCivilOccurrences(
  start: CivilDate,
  through: CivilDate,
  maxOccurrences: number,
  frequency: 'daily' | 'weekly',
): Generator<CivilDate> {
  validateCivilDate(start);
  validateCivilDate(through);
  if (!Number.isSafeInteger(maxOccurrences) || maxOccurrences < 1) {
    throw new RangeError('Maximum occurrences must be a positive safe integer');
  }
  if (frequency !== 'daily' && frequency !== 'weekly') {
    throw new RangeError('Unsupported frequency');
  }

  let current = { ...start };
  const step = frequency === 'daily' ? 1 : 7;
  for (let count = 0; count < maxOccurrences && compareCivilDates(current, through) <= 0; count++) {
    yield { ...current };
    if (count + 1 === maxOccurrences) return;
    for (let day = 0; day < step; day++) {
      if (current.day < monthlyNominalDay(current.year, current.month, 31)) {
        current.day++;
      } else if (current.month < 12) {
        current.month++;
        current.day = 1;
      } else if (current.year < 9999) {
        current.year++;
        current.month = 1;
        current.day = 1;
      } else {
        return;
      }
    }
  }
}
