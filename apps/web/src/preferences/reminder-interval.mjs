// Preliminary client-side range check only. The server remains authoritative.
// Seconds are an internal measurement, not a choice of UI units or precision.
export function isReminderIntervalInRange(seconds) {
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 60 && seconds <= 365 * 24 * 60 * 60;
}
