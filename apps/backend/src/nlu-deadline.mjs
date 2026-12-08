// Pure deadline calculation only: timestamps must come from the coordinator's
// trusted server clock. This does not authorize, dispatch, cancel or free work.
const LIMIT_MS = 60_000;

/** Classify one phase using its original admission or effective start time. */
export function classifyNluPhaseDeadline(phase, startedAtMs, nowMs) {
  if (
    (phase !== "waiting" && phase !== "active") ||
    !Number.isSafeInteger(startedAtMs) ||
    !Number.isSafeInteger(nowMs) ||
    startedAtMs < 0 ||
    nowMs < startedAtMs
  ) {
    return "unverifiable";
  }
  return nowMs - startedAtMs >= LIMIT_MS ? "expired" : "within-limit";
}
