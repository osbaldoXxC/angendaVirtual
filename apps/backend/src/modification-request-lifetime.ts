/** Fixed server-side lifetime for modification requests; this does not authorize a decision. */
const REQUEST_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export function modificationRequestDeadline(createdAt: Date): Date {
  const created = createdAt.getTime();
  const deadline = new Date(created + REQUEST_LIFETIME_MS);
  if (!Number.isFinite(created) || !Number.isFinite(deadline.getTime())) {
    throw new RangeError("Invalid request creation time");
  }
  return deadline;
}

/** Call with trusted server timestamps during the locked decision transaction. */
export function isModificationRequestWithinLifetime(
  createdAt: Date,
  now: Date,
): boolean {
  const created = createdAt.getTime();
  const current = now.getTime();
  if (!Number.isFinite(created) || !Number.isFinite(current) || current < created) {
    return false;
  }
  try {
    return current < modificationRequestDeadline(createdAt).getTime();
  } catch {
    return false;
  }
}
