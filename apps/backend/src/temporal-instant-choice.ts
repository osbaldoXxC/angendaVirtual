/** Validate a caller-selected UTC instant against a civil date/time and zone.
 * This does not discover choices or determine whether a civil time is ambiguous.
 * Inputs use exact millisecond precision and years 1000–9999.
 */
export function matchesExplicitInstant(civil: string, timeZone: string, instant: string): boolean {
  const civilPattern = /^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}$/;
  if (typeof civil !== 'string' || !civilPattern.test(civil) ||
      typeof instant !== 'string' || !civilPattern.test(instant.slice(0, -1)) || !instant.endsWith('Z')) {
    throw new RangeError('Expected civil and UTC timestamps with millisecond precision');
  }
  // ISO round trips reject invalid dates and Date's automatic normalization.
  for (const value of [civil + 'Z', instant]) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime()) || date.toISOString() !== value) {
      throw new RangeError('Invalid date or time');
    }
  }
  // Reject offset strings even on runtimes that accept them as Intl time zones.
  if (typeof timeZone !== 'string' || !/^[A-Za-z_][A-Za-z0-9_+.-]*(?:\/[A-Za-z0-9_+.-]+)*$/.test(timeZone)) {
    throw new RangeError('Expected a named time zone');
  }
  const formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3,
    hourCycle: 'h23', era: 'short',
  });
  const parts = formatter.formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes): string | undefined =>
    parts.find((item) => item.type === type)?.value;
  // Reject missing or unexpected parts rather than accepting incomplete output.
  if (part('era') !== 'AD') return false;
  const actual = `${part('year')?.padStart(4, '0')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:${part('second')}.${part('fractionalSecond')}`;
  return actual === civil;
}
