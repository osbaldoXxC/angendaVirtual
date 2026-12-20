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
export type OfflineSnapshotItem = {
  id: string;
  title: string;
  version: number;
  type: "TIMED" | "DATE_ONLY" | "ALL_DAY";
  starts: string;
  ends: string | null;
};

const appointmentTypes = ["TIMED", "DATE_ONLY", "ALL_DAY"] as const;
const appointmentIdentifier =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseSnapshotItem(value: unknown): OfflineSnapshotItem | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const kind = row.type;
  if (
    typeof row.id !== "string" ||
    !appointmentIdentifier.test(row.id) ||
    typeof row.title !== "string" ||
    typeof row.version !== "number" ||
    !Number.isSafeInteger(row.version) ||
    row.version < 1 ||
    (kind !== "TIMED" && kind !== "DATE_ONLY" && kind !== "ALL_DAY")
  )
    return null;
  if (kind === "TIMED") {
    const { startsAt, endsAt } = row;
    if (
      typeof startsAt !== "string" ||
      !Number.isFinite(Date.parse(startsAt)) ||
      (endsAt !== null &&
        (typeof endsAt !== "string" ||
          !Number.isFinite(Date.parse(endsAt)) ||
          Date.parse(endsAt) <= Date.parse(startsAt)))
    )
      return null;
    return {
      id: row.id,
      title: row.title,
      version: row.version,
      type: kind,
      starts: startsAt,
      ends: endsAt,
    };
  }

  const start = row.startDate;
  const end = kind === "ALL_DAY" ? row.endDate : null;
  if (
    typeof start !== "string" ||
    !offlineCivilWindow(start) ||
    (kind === "ALL_DAY" &&
      (typeof end !== "string" || !offlineCivilWindow(end) || end <= start))
  )
    return null;
  return {
    id: row.id,
    title: row.title,
    version: row.version,
    type: kind,
    starts: start,
    ends: typeof end === "string" ? end : null,
  };
}

function localMidnight(isoDate: string): string {
  // This is a civil-window boundary in the mobile calendar's effective local
  // zone. The lease itself is measured independently by the monotonic clock.
  return new Date(isoDate + "T00:00:00").toISOString();
}

/** Read all three server-authorized own-agenda windows before replacing a snapshot. */
export async function loadOwnAgendaSnapshot(
  read: (body: Record<string, unknown>) => Promise<Response | null>,
  today: string,
): Promise<OfflineSnapshotItem[] | null> {
  const window = offlineCivilWindow(today);
  if (!window) return null;
  const { startInclusive, endExclusive } = window;
  const items: OfflineSnapshotItem[] = [];
  for (const type of appointmentTypes) {
    const bounds =
      type === "TIMED"
        ? {
            rangeStart: localMidnight(startInclusive),
            rangeEnd: localMidnight(endExclusive),
          }
        : { startDate: startInclusive, endDate: endExclusive };
    const seenCursors = new Set<string>();
    const seenItems = new Set<string>();
    let cursor: string | null = null;
    do {
      const response = await read({
        type,
        ...bounds,
        ...(cursor ? { cursor } : {}),
      });
      if (!response?.ok) return null;
      const data: unknown = await response.json();
      if (!data || typeof data !== "object") return null;
      const page = data as { items?: unknown; nextCursor?: unknown };
      const next = page.nextCursor;
      if (
        !Array.isArray(page.items) ||
        (next !== null &&
          (typeof next !== "string" ||
            !next ||
            seenCursors.has(next) ||
            !page.items.length))
      )
        return null;
      for (const value of page.items) {
        const item = parseSnapshotItem(value);
        if (!item || item.type !== type || seenItems.has(item.id)) return null;
        seenItems.add(item.id);
        items.push(item);
      }
      cursor = next;
      if (cursor) seenCursors.add(cursor);
    } while (cursor);
  }
  return items;
}
