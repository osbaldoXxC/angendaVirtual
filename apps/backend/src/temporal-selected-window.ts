import { annualCivilOccurrences, monthlyCivilOccurrences, simpleCivilOccurrences, type CivilDate } from './temporal-calculations.ts';
import { matchesExplicitInstant } from './temporal-instant-choice.ts';

type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
type SelectedOccurrence = { civil: string; instant: string };
type ExplicitOccurrenceChoice = { time: string; instant: string };

/**
 * Preflight a bounded window with an explicit civil time and instant for each
 * occurrence. A caller may supply a different valid time for an occurrence
 * whose original time does not exist. No time or instant is chosen here.
 * This is a pure calculation, not a contract for persisting a series.
 */
export function preflightOccurrenceChoices(input: {
  start: CivilDate;
  through: CivilDate;
  frequency: Frequency;
  timeZone: string;
  maxOccurrences: number;
  choices: readonly ExplicitOccurrenceChoice[];
}): SelectedOccurrence[] {
  const { start, through, frequency, timeZone, maxOccurrences, choices } = input;
  if (!Number.isSafeInteger(maxOccurrences) || maxOccurrences < 1 || !Array.isArray(choices)) {
    throw new RangeError('A positive work budget and explicit choices are required');
  }
  if (choices.length > maxOccurrences) throw new RangeError('Work budget exceeded');
  // Validate the zone even when the civil window is empty.
  matchesExplicitInstant('2000-01-01T00:00:00.000', timeZone, '2000-01-01T00:00:00.000Z');
  const probeCount = choices.length + 1;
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
  if (dates.length !== choices.length) throw new RangeError('Every occurrence requires an explicit choice');
  return dates.map((date, index) => {
    const choice = choices[index];
    if (!choice || typeof choice.time !== 'string' || !/^\d{2}:\d{2}:\d{2}\.\d{3}$/.test(choice.time)) {
      throw new RangeError('Expected a civil time with millisecond precision');
    }
    const civil = `${String(date.year).padStart(4, '0')}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}T${choice.time}`;
    if (!matchesExplicitInstant(civil, timeZone, choice.instant)) {
      throw new RangeError('Selected instant does not match its civil occurrence and zone');
    }
    return { civil, instant: choice.instant };
  });
}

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
  return preflightOccurrenceChoices({
    start, through, frequency, timeZone, maxOccurrences,
    choices: selections.map((instant) => ({ time, instant })),
  });
}
