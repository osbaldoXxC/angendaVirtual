import type { PrismaClient } from "@prisma/client";
import { digestOpaqueToken } from "./opaque-token.js";
import {
  discardAdmittedText,
  prepareAdmittedText,
  type AdmittedTextJob,
} from "./nlu-text-turn.js";
import type { TextInference } from "./nlu-python-worker.js";

export interface Dispatch {
  jobId: string;
  generation: bigint;
  executionToken: string;
  signal: AbortSignal;
  actorId: string;
  sessionId: string;
  ownerId: string;
  linkRevision: number | null;
  isCoordinatorCurrent?: () => Promise<boolean>;
}

const unavailable = { status: "unavailable" } as const;

/** Private, volatile dispatch from the coordinator. Construct once at handoff.
 * This never promotes, recovers or releases a job. No execution secret is
 * forwarded to the model. Distributed fencing remains the coordinator's job. */
export function bindRunningExecution<T>(
  db: PrismaClient,
  dispatch: Dispatch,
  kind: "NLU" | "STT",
  run: (job: AdmittedTextJob) => Promise<T>,
  discard?: (result: T) => void,
) {
  const {
    jobId,
    generation,
    executionToken,
    signal,
    actorId,
    sessionId,
    ownerId,
    linkRevision,
    isCoordinatorCurrent,
  } = dispatch;
  let consumed = false;
  return async () => {
    if (consumed || signal.aborted) return unavailable;
    consumed = true;
    try {
      const digest = digestOpaqueToken(executionToken);
      async function readDeadline() {
        if (isCoordinatorCurrent && !(await isCoordinatorCurrent()))
          return undefined;
        const rows = await db.$queryRaw<Array<{ execution_until_ms: bigint }>>`
          SELECT (extract(epoch FROM j.execution_until) * 1000)::bigint AS execution_until_ms
          FROM ml_coordinator c
          JOIN ml_jobs j ON j.id=c.active_job_id AND j.generation=c.generation
          JOIN auth_sessions s ON s.id=j.session_id AND s.user_id=j.user_id
          WHERE c.singleton=TRUE AND j.id=${jobId}::uuid AND j.generation=${generation}
            AND j.kind=${kind} AND j.status='RUNNING' AND j.execution_digest=${digest}
            AND j.user_id=${actorId}::uuid AND j.session_id=${sessionId}::uuid AND j.owner_id=${ownerId}::uuid
            AND j.started_at>=j.admitted_at AND j.started_at<j.wait_until
            AND j.started_at<=clock_timestamp() AND j.execution_until>clock_timestamp()
            AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND s.access_expires_at>clock_timestamp()
            AND (
              (j.user_id=j.owner_id AND ${linkRevision}::int IS NULL)
              OR (j.user_id<>j.owner_id AND EXISTS (
                SELECT 1 FROM owner_assistant_links link
                WHERE link.owner_id=j.owner_id AND link.assistant_id=j.user_id
                  AND link.status='ACTIVE' AND link.revision=${linkRevision}::int
              ))
            )
        `;
        return rows.length === 1
          ? Number(rows[0].execution_until_ms)
          : undefined;
      }
      const deadline = await readDeadline();
      if (deadline === undefined || signal.aborted) return unavailable;
      const result = await run({
        actorId,
        sessionId,
        ownerId,
        linkRevision,
        signal,
        deadline,
        isCurrent: async () =>
          !signal.aborted &&
          (await readDeadline()) === deadline &&
          !signal.aborted,
      });
      // A worker can return after the coordinator revoked its grant. Keep the
      // final delivery bound to the same execution, even if a worker stopped
      // checking isCurrent as it finished.
      let delivered = false;
      try {
        if (
          signal.aborted ||
          (await readDeadline()) !== deadline ||
          signal.aborted
        )
          return unavailable;
        delivered = true;
        return result;
      } finally {
        if (!delivered) discard?.(result);
      }
    } catch {
      return unavailable;
    }
  };
}

export function bindRunningText(
  db: PrismaClient,
  dispatch: Dispatch,
  accessToken: string,
  text: string,
  controls: readonly unknown[],
  infer: TextInference,
  clock: () => Date,
  continuationId?: string | null,
) {
  const options = structuredClone(controls);
  return bindRunningExecution(
    db,
    dispatch,
    "NLU",
    (job) =>
      prepareAdmittedText(
        db,
        accessToken,
        job,
        text,
        options,
        infer,
        clock,
        continuationId,
      ),
    (result) => discardAdmittedText(db, dispatch.sessionId, result),
  );
}
