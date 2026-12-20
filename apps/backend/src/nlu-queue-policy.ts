/** Pure experiment for ML08 queue policy. A caller must serialize real transitions. */

const MAX_PENDING = 20;
const MAX_PENDING_PER_ACCOUNT = 5;
const WAIT_MS = 60_000;
const RUN_MS = 60_000;

type PendingJob = Readonly<{ id: string; account: string; admittedAt: number }>;
type QueueSnapshot = Readonly<{
  pending: readonly PendingJob[];
  active: Readonly<{ id: string; startedAt: number; retried?: true }> | null;
  terminalIds: ReadonlySet<string>;
  lastAccount?: string;
  rotation?: readonly string[];
}>;

export function projectNluQueue(
  snapshot: QueueSnapshot,
  now: number,
  policy: "fifo" | "rotate-account",
) {
  if (!Number.isFinite(now)) throw new RangeError("Invalid clock");
  const pending: PendingJob[] = [];
  const expired: PendingJob[] = [];
  const seen = new Set<string>();
  if (snapshot.active) seen.add(snapshot.active.id);
  for (const job of snapshot.pending) {
    if (snapshot.terminalIds.has(job.id)) continue;
    if (seen.has(job.id)) throw new RangeError("Duplicate job ID");
    seen.add(job.id);
    if (!Number.isFinite(job.admittedAt) || job.admittedAt > now)
      throw new RangeError("Invalid admission time");
    if (now - job.admittedAt >= WAIT_MS) expired.push(job);
    else pending.push(job);
  }
  const ordered = [...pending].sort(
    (left, right) => left.admittedAt - right.admittedAt,
  );
  const accounts = new Set(ordered.map((job) => job.account));
  const rotation = new Set(
    snapshot.rotation?.filter((account) => accounts.has(account)),
  );
  for (const account of accounts) rotation.add(account);
  if (
    snapshot.lastAccount !== undefined &&
    rotation.delete(snapshot.lastAccount)
  )
    rotation.add(snapshot.lastAccount);

  const firstAccount = rotation.values().next().value;
  const preferred =
    policy === "rotate-account"
      ? ordered.find((job) => job.account === firstAccount)
      : ordered[0];
  return {
    pending,
    expired,
    rotation: [...rotation],
    // A timed-out worker may still be executing. Its slot remains occupied.
    activeTimedOut:
      snapshot.active !== null && now >= snapshot.active.startedAt + RUN_MS,
    next: snapshot.active === null ? (preferred ?? null) : null,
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

/** Simulate one serialized scheduling decision, with no I/O or worker launch.
 * Cancellation here only applies to pending jobs. A running slot must be
 * explicitly cleared by the fixture after the worker actually stops.
 */
export function simulateNluDispatch(
  snapshot: QueueSnapshot,
  now: number,
  policy: "fifo" | "rotate-account",
  cancelledPending: ReadonlySet<string> = new Set(),
): QueueSnapshot {
  const terminalIds = new Set(snapshot.terminalIds);
  for (const job of snapshot.pending) {
    if (cancelledPending.has(job.id) && job.id !== snapshot.active?.id)
      terminalIds.add(job.id);
  }
  const { pending, expired, rotation, next } = projectNluQueue(
    { ...snapshot, terminalIds },
    now,
    policy,
  );
  for (const job of expired) terminalIds.add(job.id);
  if (!next) return { ...snapshot, pending, terminalIds, rotation };
  return {
    pending: pending.filter((job) => job.id !== next.id),
    active: { id: next.id, startedAt: now },
    terminalIds,
    lastAccount: next.account,
    rotation,
  };
}

/** Only the trusted inference adapter can report this outcome after closure. */
export const nluStoppedBeforeInference = Symbol("nluStoppedBeforeInference");

export type SafeRetryEvidence = Readonly<{
  cause: "safe-transient" | "permanent" | "cancelled" | "interrupted";
  previousAttemptStopped: boolean;
  authorizationCurrent: boolean;
  effectsExcluded: boolean;
  inputStillAvailable: boolean;
}>;

type RetryEvidence = SafeRetryEvidence &
  Readonly<{
    id: string;
    startedAt: number;
  }>;

export function hasSafeRetryEvidence(evidence: SafeRetryEvidence): boolean {
  return (
    evidence.cause === "safe-transient" &&
    evidence.previousAttemptStopped === true &&
    evidence.authorizationCurrent === true &&
    evidence.effectsExcluded === true &&
    evidence.inputStillAvailable === true
  );
}

/** Simulate a retry in the same slot. A refusal never frees the worker.
 * The fixture supplies the decision about the failure and available input.
 * No task is reconstructed from persisted state or after a restart.
 */
export function simulateNluRetry(
  snapshot: QueueSnapshot,
  now: number,
  evidence: RetryEvidence,
): QueueSnapshot | null {
  const job = snapshot.active;
  if (
    !job ||
    job.id !== evidence.id ||
    job.startedAt !== evidence.startedAt ||
    job.retried ||
    snapshot.terminalIds.has(job.id) ||
    !Number.isFinite(now) ||
    !Number.isFinite(job.startedAt) ||
    now < job.startedAt ||
    now - job.startedAt >= RUN_MS ||
    !hasSafeRetryEvidence(evidence)
  )
    return null;
  return { ...snapshot, active: { ...job, retried: true } };
}
