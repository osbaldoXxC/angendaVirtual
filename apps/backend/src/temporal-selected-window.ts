import { annualCivilOccurrences, monthlyCivilOccurrences, simpleCivilOccurrences, type CivilDate } from './temporal-calculations.ts';
import { matchesExplicitInstant } from './temporal-instant-choice.ts';

type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
type SelectedOccurrence = { civil: string; instant: string };

/**
 * Preflight a bounded civil window using a separately selected instant for every
 * occurrence. No choices are inferred and no partial result is returned. The
 * caller's work budget is not a substitute for the pending product limits.
 */
export function preflightSelectedOccurrences(input: {
  start: CivilDate;
  through: CivilDate;
  frequency: Frequency;
  time: string;
  timeZone: string;
  maxOccurrences: number;
  selections: readonly string[];
}): SelectedOccurrence[] {
  const { start, through, frequency, time, timeZone, maxOccurrences, selections } = input;
  if (!Number.isSafeInteger(maxOccurrences) || maxOccurrences < 1 || !Array.isArray(selections)) {
    throw new RangeError('A positive work budget and explicit selections are required');
  }
  if (selections.length > maxOccurrences) throw new RangeError('Work budget exceeded');
  if (typeof time !== 'string' || !/^\d{2}:\d{2}:\d{2}\.\d{3}$/.test(time)) {
    throw new RangeError('Expected a civil time with millisecond precision');
  }
  // Validate the time and zone even when the civil window is empty.
  matchesExplicitInstant(`2000-01-01T${time}`, timeZone, '2000-01-01T00:00:00.000Z');
  // One extra date detects a missing selection without truncating the window.
  const probeCount = selections.length + 1;
  let dates: CivilDate[];
  if (frequency === 'monthly') {
    dates = monthlyCivilOccurrences(start, through, probeCount);
  } else if (frequency === 'yearly') {
    dates = annualCivilOccurrences(start, through, probeCount);
  } else if (frequency === 'daily' || frequency === 'weekly') {
    dates = [...simpleCivilOccurrences(start, through, probeCount, frequency)];
  } else {
    throw new RangeError('Unsupported frequency');
  }
  if (dates.length > maxOccurrences) throw new RangeError('Work budget exceeded');
  if (dates.length !== selections.length) throw new RangeError('Every occurrence requires an explicit selection');
  return dates.map((date, index) => {
    const civil = `${String(date.year).padStart(4, '0')}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}T${time}`;
    const instant = selections[index]!;
    if (!matchesExplicitInstant(civil, timeZone, instant)) {
      throw new RangeError('Selected instant does not match its civil occurrence and zone');
    }
    return { civil, instant };
  });
}
