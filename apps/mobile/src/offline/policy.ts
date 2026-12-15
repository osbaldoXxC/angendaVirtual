/** Pure policy only: this module does not establish trusted time or grant access. */
export const OFFLINE_LEASE_MS = 168 * 60 * 60 * 1000;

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
