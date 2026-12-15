import { z } from "zod";

// Experimental validation only: the operator must perform every currentness and
// ownership check together in one transaction. It must not persist feedback.
export type FeedbackScope = { actorId: string; sessionId: string };
export type FeedbackOperator = (
  scope: FeedbackScope,
  responseId: string,
) => Promise<boolean>;

const feedbackSchema = z.strictObject({
  responseId: z.string().min(1),
  voluntary: z.literal(true),
  rating: z.enum(["positive", "negative"]),
  reason: z.string().optional(),
});

/** No persistence, technical reads, training or delivery are enabled here. */
export async function validateFeedbackCandidate(
  scope: FeedbackScope,
  input: unknown,
  checkInTransaction: FeedbackOperator,
): Promise<{ status: "accepted" } | { status: "rejected" }> {
  const rejected = { status: "rejected" } as const;
  const parsed = feedbackSchema.safeParse(input);
  if (!parsed.success || !scope.actorId || !scope.sessionId) return rejected;
  try {
    return (await checkInTransaction(scope, parsed.data.responseId)) === true
      ? { status: "accepted" }
      : rejected;
  } catch {
    return rejected;
  }
}

const retentionMs = 30 * 24 * 60 * 60 * 1000;

/** Candidate server-creation anchor; access cannot modify either timestamp. */
export function isFeedbackExpired(createdAtMs: number, nowMs: number): boolean {
  if (
    !Number.isSafeInteger(createdAtMs) ||
    !Number.isSafeInteger(nowMs) ||
    createdAtMs < 0 ||
    nowMs < createdAtMs
  )
    return true;
  return nowMs - createdAtMs >= retentionMs;
}
