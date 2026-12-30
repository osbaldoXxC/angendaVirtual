import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { runAgendaMutation } from "./calendar-repository.js";
import { authenticateAccessToken } from "./session-tokens.js";

export const nluFeedbackInput = z.strictObject({
  rating: z.enum(["positive", "negative"]),
  reason: z.enum(["accuracy", "completeness", "clarity"]).optional(),
});

/** Record an explicit rating while the original response and scope are current. */
export async function recordNluFeedback(
  db: PrismaClient,
  accessToken: string,
  scope:
    | {
        actorId: string;
        ownerId: string;
        sessionId: string;
        linkRevision: number | null;
      }
    | undefined,
  jobId: string,
  input: z.infer<typeof nluFeedbackInput>,
  clock: () => Date,
  visibilityMs: number,
  resultIsCurrent: () => boolean,
) {
  return runAgendaMutation(db, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" as const };
    if (
      !scope ||
      actor.userId !== scope.actorId ||
      actor.sessionId !== scope.sessionId
    )
      return { status: "not-found" as const };
    if (scope.linkRevision !== null) {
      const [link] = await tx.$queryRaw<Array<{ revision: number }>>`
        SELECT revision FROM owner_assistant_links
        WHERE owner_id = ${scope.ownerId}::uuid AND assistant_id = ${actor.userId}::uuid
          AND status = 'ACTIVE' FOR SHARE
      `;
      if (link?.revision !== scope.linkRevision)
        return { status: "not-found" as const };
    } else if (scope.ownerId !== actor.userId) {
      return { status: "not-found" as const };
    }
    const [job] = await tx.$queryRaw<Array<{ terminal_at: Date }>>`
      SELECT terminal_at FROM ml_jobs WHERE id = ${jobId}::uuid
        AND user_id = ${actor.userId}::uuid AND owner_id = ${scope.ownerId}::uuid
        AND session_id = ${actor.sessionId}::uuid AND kind = 'NLU' AND status = 'SUCCEEDED'
      FOR SHARE
    `;
    if (!job || !resultIsCurrent()) return { status: "not-found" as const };
    await admit();
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" as const };
    const age = clock().getTime() - job.terminal_at.getTime();
    if (!resultIsCurrent() || !(age >= 0 && age < visibilityMs))
      return { status: "not-found" as const };
    const reason = input.reason ?? null;
    // This UUID only deduplicates a rating. Feedback outlives the job row.
    const inserted = await tx.$executeRaw`
      INSERT INTO nlu_feedback (job_id, actor_id, rating, reason)
      VALUES (${jobId}::uuid, ${actor.userId}::uuid, ${input.rating}, ${reason})
      ON CONFLICT (job_id) DO NOTHING
    `;
    if (inserted === 1) return { status: "recorded" as const };
    const prior = await tx.nluFeedback.findUnique({
      where: { jobId, actorId: actor.userId, expiresAt: { gt: clock() } },
      select: { rating: true, reason: true },
    });
    return {
      status:
        prior?.rating === input.rating && prior.reason === reason
          ? ("recorded" as const)
          : ("conflict" as const),
    };
  });
}

export function purgeExpiredNluFeedback(db: PrismaClient) {
  return runAgendaMutation(db, async (tx, admit) => {
    await admit();
    const deleted = await tx.$executeRaw`
      WITH expired AS (
        SELECT job_id FROM nlu_feedback
        WHERE expires_at <= statement_timestamp()
        ORDER BY expires_at, job_id LIMIT 100 FOR UPDATE SKIP LOCKED
      )
      DELETE FROM nlu_feedback feedback USING expired WHERE feedback.job_id = expired.job_id
    `;
    return { status: "purged" as const, deleted };
  });
}
