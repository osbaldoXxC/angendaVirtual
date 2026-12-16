/** Pure policy only: this module does not establish trusted time or grant access. */
export const OFFLINE_LEASE_MS = 168 * 60 * 60 * 1000;
const daysBeforeToday = 30;
const daysAfterToday = 90;

export type LeaseAssessment =
  | { state: "unverifiable" }
  | { state: "expired"; purgeRequired: true }
  | {
      state: "valid";
      remainingMs: number;
      warningsDueHours: readonly number[];
    };

/**
 * The caller must obtain elapsed time from an independently validated trusted
 * clock bound to the last successful server validation of this exact scope.
 * A wall clock, unlock, refresh or failed request is not such a validation.
 */
export function assessOfflineLease(
  elapsedSinceScopeValidationMs: number | null,
): LeaseAssessment {
  if (
    elapsedSinceScopeValidationMs === null ||
    !Number.isFinite(elapsedSinceScopeValidationMs) ||
    elapsedSinceScopeValidationMs < 0
  ) {
    return { state: "unverifiable" };
  }

  const remainingMs = OFFLINE_LEASE_MS - elapsedSinceScopeValidationMs;
  if (remainingMs <= 0) return { state: "expired", purgeRequired: true };

  return {
    state: "valid",
    remainingMs,
    warningsDueHours: [48, 24, 1].filter(
      (hours) => remainingMs <= hours * 60 * 60 * 1000,
    ),
  };
}

/** Derive civil bounds from today's date in the effective zone. */
export function offlineCivilWindow(today: string): {
  startInclusive: string;
  endExclusive: string;
} | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || today.startsWith("0000")) {
    return null;
  }
  // The UTC fields act only as a Gregorian calendar for date arithmetic.
  const start = new Date(`${today}T00:00:00Z`);
  if (
    !Number.isFinite(start.valueOf()) ||
    start.toISOString().slice(0, 10) !== today
  ) {
    return null;
  }
  const end = new Date(start);
  start.setUTCDate(start.getUTCDate() - daysBeforeToday);
  end.setUTCDate(end.getUTCDate() + daysAfterToday + 1);
  if (start.getUTCFullYear() < 1 || end.getUTCFullYear() > 9999) return null;
  return {
    startInclusive: start.toISOString().slice(0, 10),
    endExclusive: end.toISOString().slice(0, 10),
  };
}

/** All endpoints are instants already derived from the approved civil-time policy. */
export function overlapsOfflineWindow(
  eventStartMs: number,
  eventEndMs: number,
  windowStartMs: number,
  windowEndMs: number,
): boolean {
  if (
    ![eventStartMs, eventEndMs, windowStartMs, windowEndMs].every(
      Number.isFinite,
    ) ||
    eventStartMs >= eventEndMs ||
    windowStartMs >= windowEndMs
  )
    return false;

  return eventStartMs < windowEndMs && eventEndMs > windowStartMs;
}
