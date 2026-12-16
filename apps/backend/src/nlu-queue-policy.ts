/** Pure experiment for ML08 queue policy. A caller must serialize real transitions. */

const MAX_PENDING = 20;
const MAX_PENDING_PER_ACCOUNT = 5;
const WAIT_MS = 60_000;
const RUN_MS = 60_000;

type PendingJob = Readonly<{ id: string; account: string; admittedAt: number }>;
type QueueSnapshot = Readonly<{
  pending: readonly PendingJob[];
  active: Readonly<{ id: string; startedAt: number }> | null;
  terminalIds: ReadonlySet<string>;
  lastAccount?: string;
}>;

export function projectNluQueue(
  snapshot: QueueSnapshot,
  now: number,
  policy: "fifo" | "rotate-account",
) {
  if (!Number.isFinite(now)) throw new RangeError("Invalid clock");
  const pending = snapshot.pending.filter(
    (job) => now < job.admittedAt + WAIT_MS,
  );
  const expired = snapshot.pending.filter(
    (job) => now >= job.admittedAt + WAIT_MS,
  );
  const ordered = [...pending].sort(
    (left, right) => left.admittedAt - right.admittedAt,
  );
  const available = ordered.filter((job) => !snapshot.terminalIds.has(job.id));
  const preferred =
    policy === "rotate-account"
      ? available.find((job) => job.account !== snapshot.lastAccount)
      : undefined;
  return {
    pending,
    expired,
    // A timed-out worker may still be executing. Its slot remains occupied.
    activeTimedOut:
      snapshot.active !== null && now >= snapshot.active.startedAt + RUN_MS,
    next: snapshot.active === null ? (preferred ?? available[0] ?? null) : null,
  };
}

export function assessNluAdmission(
  snapshot: QueueSnapshot,
  request: Pick<PendingJob, "id" | "account">,
  now: number,
) {
  const { pending } = projectNluQueue(snapshot, now, "fifo");
  if (
    snapshot.active?.id === request.id ||
    snapshot.terminalIds.has(request.id) ||
    snapshot.pending.some((job) => job.id === request.id)
  ) {
    return "duplicate";
  }
  if (pending.length >= MAX_PENDING) return "global-limit";
  if (
    pending.filter((job) => job.account === request.account).length >=
    MAX_PENDING_PER_ACCOUNT
  ) {
    return "account-limit";
  }
  return "eligible";
}
