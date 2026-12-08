// Pure calculation only: callers must independently verify the time source,
// session, scope, integrity and device unlock before accessing offline data.
export const OFFLINE_LIMIT_MS = 168 * 60 * 60 * 1000;
const WARNING_HOURS = [48, 24, 1];

export function offlineDeadline(elapsedMs) {
  if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0) {
    return { status: 'unverifiable', remainingMs: null, warnings: [] };
  }
  if (elapsedMs >= OFFLINE_LIMIT_MS) {
    return { status: 'expired', remainingMs: 0, warnings: [] };
  }
  const remainingMs = OFFLINE_LIMIT_MS - elapsedMs;
  return {
    status: 'within-limit',
    remainingMs,
    warnings: WARNING_HOURS.filter((hours) => remainingMs <= hours * 60 * 60 * 1000),
  };
}
